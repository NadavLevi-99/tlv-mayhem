// Fists, bat, pistol, grenades, explosions and pickups.
import { angleTo, wrapAngle } from './geom.js';
import { lineClear, buildingAt, resolveCircle } from './map.js';
import { crime, emit } from './score.js';
import { damageVehicle } from './vehicle.js';
import { damageProp } from './props.js';
import { damageHeli } from './heli.js';
import { knockPed } from './ped.js';
import { GUNS, ZONE_MULT, EYE_Y, REGEN, magOf, magCap, falloff, spreadOf, applyRecoil, settleRecoil, castRay, dirOf, assistPick, pedZone, vehicleZone, stepLock, followLock } from './shoot.js';
import { rayFurniture, shootFurniture, meleeFurniture, blast } from './debris.js';
import { igniteAt, igniteCone } from './fire.js';

// a tiny freeze on strong hits (the main loop slows time while world.hitStop runs down)
export function hitStop(world, s) { world.hitStop = Math.max(world.hitStop || 0, s); }
export const COMBO_GAP = 0.9;   // punches closer together than this chain into a combo; the third knocks down

export const WEAPONS = {
  fist: { range: 1.5, dmg: 20, cooldown: 0.4 },
  bat: { range: 2, dmg: 50, cooldown: 0.6 },
  pistol: { range: 60, dmg: 36, cooldown: 0.3, gun: true },          // 3 body shots or 1 to the head drop a basic enemy (hp 100)
  rifle: { range: 70, dmg: 30, cooldown: 0.075, gun: true, burst: 3, burstGap: 0.34 },   // accurate three-round bursts
  shotgun: { range: 18, dmg: 150, cooldown: 0.8, gun: true, cone: 0.28 },   // hits everything in a cone, weaker with distance
  smg: { range: 45, dmg: 14, cooldown: 0.09, gun: true },
  minigun: { range: 50, dmg: 12, cooldown: 0.045, gun: true, spinUp: 0.6, carMult: 2.5 },   // spins up first; shreds cars
  flame: { range: 9, dmg: 12, cooldown: 0.06, gun: true, cone: 0.4 },      // flamethrower
  rocket: { cooldown: 1 },
};
export const TANK_RELOAD = 1.2;
export const ROCKET = { speed: 45, life: 1.6, radius: 9 };
export const ORDER = ['fist', 'bat', 'pistol', 'shotgun', 'smg', 'rifle', 'minigun', 'flame', 'rocket'];
const has = (p, w) => w === 'fist' || (w === 'bat' ? p.weapons.bat : p.weapons[w] > 0);
// the strongest thing you still have ammunition for, when the current weapon runs dry
const fallback = (p) => ['minigun', 'rifle', 'smg', 'shotgun', 'pistol'].find((w) => p.weapons[w] > 0) || (p.weapons.bat ? 'bat' : 'fist');
export const GRENADE = { fuse: 2, flight: 1, speed: 15, radius: 8, dmg: 150 };
// an enemy's grenade: it beeps while it lies there, a smaller blast, and it hurts you less than your own
export const ENEMY_NADE = { radius: 6, playerMul: 0.5, beep: 0.32 };
// the shop's upgrades for guns (world.gear.gunDmg, world.gear.gunMag: multipliers, 1 = none)
const gunDmg = (world) => (world.gear && world.gear.gunDmg) || 1;

export function damagePed(world, ped, amount, byPlayer, fromX, fromZ) {
  if (ped.state === 'dead') return;
  if (ped.safe) return;   // protected scenery (soldiers, parents with babies): never hurt (sim/ped.js makes them step away)
  if (ped.state === 'fight' || ped.hostile) ped.wasFighting = true;
  if (ped.hpMax === undefined) ped.hpMax = Math.max(ped.hp, 1);
  ped.hp -= amount;
  if (byPlayer) ped.hitT = world.t;
  if (byPlayer) emit(world, 'hitped', ped.x, ped.z, { kill: ped.hp <= 0 });
  if (ped.hp <= 0) {
    ped.state = 'dead';
    ped.deadT = 0;
    ped.burnT = 0;
    emit(world, 'die', ped.x, ped.z, { id: ped.id });
    // they fall over backwards, away from whatever hit them (stronger hits throw them further afterwards)
    if (!ped.air) {
      const dx = ped.x - (fromX ?? ped.x - Math.sin(ped.yaw)), dz = ped.z - (fromZ ?? ped.z - Math.cos(ped.yaw)), d = Math.hypot(dx, dz) || 1;
      knockPed(world, ped, (dx / d) * 2, 2.6, (dz / d) * 2);
    }
    if (byPlayer) {
      afterKill(world, ped);
      world.stats.kills++;
      if (ped.cop) world.stats.cops++;
      crime(world, ped.cop ? 40 : 15, ped.cop ? 30 : 10);
      emit(world, 'kill', ped.x, ped.z);
      if (world.rng() < 0.7) {
        world.pickups.push({ id: world.nextId++, kind: 'cash', x: ped.x, z: ped.z, amount: 20 + Math.floor(world.rng() * 81), born: world.t });
      }
    }
  } else if (!ped.cop && !ped.hostile) {
    // the tough ones always come back at you, people carrying something often, most people run
    const brave = ped.tough ? 1 : ped.arm ? 0.45 : 0.2;
    if (byPlayer && ped.state !== 'fight' && world.rng() < brave) {
      ped.state = 'fight';
      ped.pose = null; ped.seat = null;
      if (ped.tough || ped.arm) emit(world, 'shout', ped.x, ped.z, { id: ped.id, line: Math.floor(world.rng() * 1000), kind: 1 });
    } else if (ped.state !== 'fight') {
      if (ped.state !== 'flee' && world.rng() < 0.45) emit(world, 'shout', ped.x, ped.z, { id: ped.id, line: Math.floor(world.rng() * 1000), kind: 0 });
      if (ped.pose === 'lie' && !ped.air) { ped.upFrom = -Math.PI / 2; ped.rx = ped.upFrom; ped.upT = 0.4; ped.quickUp = true; }
      ped.state = 'flee';
      ped.pose = null; ped.seat = null;
      ped.fleeX = fromX ?? ped.x; ped.fleeZ = fromZ ?? ped.z; ped.fleeT = 6;
    }
  }
}

// someone who was fighting you went down: a few rounds for the gun in your hand (ammo should never be the problem),
// and when it was the last one of a fight, a moment of slow motion
export const SLOWMO = { last: 0.9, range: 45, fightGap: 20 };
export const isHostile = (q) => q.state !== 'dead' && (q.cop || q.hostile || q.state === 'fight');
function afterKill(world, ped) {
  const p = world.player;
  if (!(ped.cop || ped.tough || ped.wasFighting || ped.hostile)) return;
  const g = GUNS[p.weapon];
  if (g && g.mag !== Infinity && p.weapons[p.weapon] > 0) {
    const n = Math.max(1, Math.ceil(magCap(p, p.weapon) / 3));
    p.weapons[p.weapon] += n;
    emit(world, 'ammo', ped.x, ped.z, { n, w: p.weapon });
  }
  // an armed enemy drops their gun now and then (a rifle sometimes): fights keep you supplied
  if (ped.gun && !ped.cop && world.rng() < 0.35) world.pickups.push({ id: world.nextId++, kind: world.rng() < 0.4 ? 'rifle' : 'pistol', x: ped.x + 0.6, z: ped.z, born: world.t });
  const before = world.t - (p.fightKillT ?? -99) < SLOWMO.fightGap;
  p.fightKillT = world.t;
  const more = world.peds.some((q) => q !== ped && isHostile(q) && Math.abs(q.x - p.x) < SLOWMO.range && Math.abs(q.z - p.z) < SLOWMO.range);
  if (before && !more) { world.slowMo = SLOWMO.last; emit(world, 'lastenemy', ped.x, ped.z); }
}

// fromX/fromZ (optional): where it came from, for the red arrow on the screen; by (optional): who, for the
// "shot by ..." line when you go down ('cop', 'crew', 'tough', 'blast', ...)
export function damagePlayer(world, amount, fromX, fromZ, by) {
  const p = world.player;
  if (p.dead || amount <= 0) return;
  p.hp -= amount;
  p.hurtT = world.t;
  p.lastHitBy = by || (fromX === undefined ? 'fight' : 'shot'); p.lastHitT = world.t;
  emit(world, 'hurt', p.x, p.z, fromX !== undefined ? { fx: fromX, fz: fromZ, amount } : { amount });
}

export function prevWeapon(p) {
  p.reloadT = 0; p.burst = 0;
  let i = ORDER.indexOf(p.weapon);
  for (let n = 0; n < ORDER.length; n++) {
    i = (i - 1 + ORDER.length) % ORDER.length;
    if (has(p, ORDER[i])) { p.weapon = ORDER[i]; return; }
  }
}
export function nextWeapon(p) {
  p.reloadT = 0; p.burst = 0;
  let i = ORDER.indexOf(p.weapon);
  for (let n = 0; n < ORDER.length; n++) {
    i = (i + 1) % ORDER.length;
    if (has(p, ORDER[i])) { p.weapon = ORDER[i]; return; }
  }
}

export function attack(world) {
  const p = world.player;
  if (p.dead || p.cooldown > 0 || (p.downT > 0 && !p.inVehicle)) return;
  if (p.inVehicle && p.inVehicle.T.tank) {
    // the tank's cannon: no ammunition needed, aims where you look
    const v = p.inVehicle, yaw = world.camYaw;
    p.cooldown = TANK_RELOAD;
    world.projectiles.push({ id: world.nextId++, kind: 'rocket', owner: v.id, byPlayer: true, x: v.x + Math.sin(yaw) * 4.6, z: v.z + Math.cos(yaw) * 4.6, y: 2.1, t: 0, yaw,
      vx: Math.sin(yaw) * ROCKET.speed, vz: Math.cos(yaw) * ROCKET.speed });
    emit(world, 'rocket', v.x, v.z);
    crime(world, 6, 0);
    return;
  }
  if (!has(p, p.weapon)) p.weapon = fallback(p);
  // from a vehicle you can only shoot: a fist or a bat in your hand becomes the best gun you have
  if (p.inVehicle && !WEAPONS[p.weapon].gun) { const f = fallback(p); if (!WEAPONS[f].gun) return; p.weapon = f; }
  const w = WEAPONS[p.weapon];
  p.cooldown = w.cooldown;
  if (w.spinUp) {
    // the minigun has to spin up: slow at first, full rate after spinUp seconds of holding the trigger
    if (!(p.spin > 0)) emit(world, 'spinup', p.x, p.z);
    if ((p.spin || 0) < 0.25) { p.spin = Math.max(p.spin || 0, 0.01); return; }
    p.cooldown = w.cooldown / Math.max(0.25, p.spin);
  }
  if (w.burst) {
    // three-round bursts: two quick shots, then a short pause
    p.burstN = ((p.burstN || 0) + 1) % w.burst;
    if (p.burstN === 0) p.cooldown = w.burstGap;
  }
  p.attackT = world.t;

  if (p.weapon === 'rocket') {
    if (p.reloadT > 0) return;
    p.weapons.rocket--;
    magOf(p, 'rocket'); p.mag.rocket = 0;
    let yaw = world.camYaw, pitch = p.aimPitch || 0;
    // from the hip it finds the helicopter (or whatever is in front); aimed, it goes where you point
    const tgt = assistPick(world, [p.x, 1.4, p.z], yaw, pitch, p.aiming ? 0.03 : 0, !p.aiming, null, 70);
    if (tgt && tgt.kind === 'heli') { yaw = tgt.yaw; pitch = tgt.pitch; }
    else if (p.lock && !p.aiming) { yaw = p.lock.yaw; pitch = Math.max(-0.2, Math.min(0.3, p.lock.pitch)); }
    else if (tgt && !p.aiming) pitch = Math.max(-0.2, Math.min(0.3, tgt.pitch));
    p.yaw = yaw;
    const cp = Math.cos(pitch);
    world.projectiles.push({
      id: world.nextId++, kind: 'rocket', byPlayer: true, x: p.x + Math.sin(yaw) * 1.2, z: p.z + Math.cos(yaw) * 1.2, y: 1.4, t: 0, yaw, pitch,
      vx: Math.sin(yaw) * ROCKET.speed * cp, vz: Math.cos(yaw) * ROCKET.speed * cp, vy: Math.sin(pitch) * ROCKET.speed,
    });
    emit(world, 'rocket', p.x, p.z, { mine: true });
    applyRecoil(p, 'rocket');
    crime(world, 6, 0);
    if (p.weapons.rocket <= 0) p.weapon = fallback(p);
    else startReload(world);
    return;
  }

  if (!w.gun) {
    // the person nearest to where you look; people on the ground can be kicked
    let best = null, bs = Infinity, bd = 0;
    for (const ped of world.peds) {
      if (ped.state === 'dead') continue;
      const d = Math.hypot(ped.x - p.x, ped.z - p.z);
      if (d > w.range) continue;
      const off = Math.min(Math.abs(wrapAngle(angleTo(p.x, p.z, ped.x, ped.z) - world.camYaw)), Math.abs(wrapAngle(angleTo(p.x, p.z, ped.x, ped.z) - p.yaw)));
      const score = d + off * 0.5 + (ped.air ? 1 : 0);
      if (score < bs) { bs = score; best = ped; bd = d; }
    }
    if (best) {
      p.yaw = angleTo(p.x, p.z, best.x, best.z);
      crime(world, 3, 1);
      // punches close together make a combo: one, two, and the third knocks them flat
      p.combo = world.t - (p.comboT ?? -10) < COMBO_GAP && (p.combo || 0) < 3 ? (p.combo || 0) + 1 : 1;
      p.comboT = world.t;
      const ux = (best.x - p.x) / (bd || 1), uz = (best.z - p.z) / (bd || 1);
      const bat = p.weapon === 'bat', kick = best.lying, heavy = bat || p.combo === 3;
      emit(world, heavy ? 'whack' : 'punch', best.x, best.z, { combo: p.combo, kick, ux, uz });
      damagePed(world, best, w.dmg, true, p.x, p.z);
      if (kick) knockPed(world, best, ux * 3, 0, uz * 3);
      else if (bat) knockPed(world, best, ux * 10, 5.5, uz * 10);
      else if (heavy) knockPed(world, best, ux * 6.5, 4.2, uz * 6.5);
      else knockPed(world, best, ux * 2.6, 0, uz * 2.6);
      hitStop(world, heavy ? (bat ? 0.07 : 0.06) : 0.025);
      // step into the punch a little
      if (bd > 1) { const r = resolveCircle(world.map, p.x + ux * 0.25, p.z + uz * 0.25, 0.4); p.x = r.x; p.z = r.z; }
      return;
    }
    for (const v of world.vehicles) {
      if (v.dead) continue;
      if (Math.hypot(v.x - p.x, v.z - p.z) <= w.range + v.T.len / 2) {
        p.yaw = angleTo(p.x, p.z, v.x, v.z);
        emit(world, 'crash', v.x, v.z);
        damageVehicle(world, v, w.dmg * 0.3, true);
        crime(world, 2, 1);
        return;
      }
    }
    for (const g of world.props) {
      if (Math.hypot(g.x - p.x, g.z - p.z) <= w.range + 0.4) { p.yaw = angleTo(p.x, p.z, g.x, g.z); damageProp(world, g, w.dmg, true); emit(world, 'crash', g.x, g.z); return; }
    }
    // a café chair, a bin, a bench, a bus shelter's glass, a melon...
    if (meleeFurniture(world, p.x, p.z, world.camYaw, w.range + 0.3, p.weapon === 'bat' ? 60 : 20, true)) { emit(world, 'swing', p.x, p.z); return; }
    emit(world, 'swing', p.x, p.z);
    return;
  }

  // someone right in your face while you hold a gun from the hip: a quick strike with it instead of a shot
  if (!p.inVehicle && !p.aiming && BUTT.guns.includes(p.weapon) && gunButt(world)) return;
  // guns: magazines, reloads, spread, recoil and a real 3D bullet (sim/shoot.js); they also work from the driver's seat
  if (p.reloadT > 0) return;
  if (magOf(p, p.weapon) <= 0) { startReload(world); return; }
  p.weapons[p.weapon]--;
  if (GUNS[p.weapon].mag !== Infinity) p.mag[p.weapon]--;
  p.fireT = world.t;
  if (w.cone) { fireCone(world, w); }
  else fireBullet(world, w);
  applyRecoil(p, p.weapon);
  // an empty gun: on to the next one that is loaded
  if (p.weapons[p.weapon] <= 0) { const from = p.weapon; p.weapon = fallback(p); emit(world, 'gunempty', p.x, p.z, { from, to: p.weapon }); }
  else if (magOf(p, p.weapon) <= 0 && GUNS[p.weapon].mag !== Infinity) startReload(world);
}

export const BUTT = { range: 1.7, dmg: 45, cooldown: 0.45, guns: ['pistol', 'smg', 'rifle', 'minigun', 'rocket'] };
function gunButt(world) {
  const p = world.player;
  let best = null, bd = Infinity;
  for (const ped of world.peds) {
    if (ped.state === 'dead' || ped.safe || ped.protected || ped.kid || ped.soldier || ped.lying) continue;
    const d = Math.hypot(ped.x - p.x, ped.z - p.z);
    if (d > BUTT.range || d >= bd) continue;
    if (Math.abs(wrapAngle(angleTo(p.x, p.z, ped.x, ped.z) - world.camYaw)) > 1.1) continue;
    best = ped; bd = d;
  }
  if (!best) return false;
  const ux = (best.x - p.x) / (bd || 1), uz = (best.z - p.z) / (bd || 1);
  p.yaw = angleTo(p.x, p.z, best.x, best.z);
  p.cooldown = BUTT.cooldown;
  emit(world, 'whack', best.x, best.z, { butt: true, ux, uz });
  damagePed(world, best, BUTT.dmg, true, p.x, p.z);
  knockPed(world, best, ux * 6, 3.5, uz * 6);
  hitStop(world, 0.06);
  crime(world, 3, 1);
  return true;
}

// where your bullets start: chest height, or out of the car window
function muzzle(world) {
  const p = world.player, v = p.inVehicle;
  return [p.x, v ? (v.y || 0) + 1.35 : (p.y || 0) + EYE_Y, p.z];
}

// shotgun and flamethrower: everything in front of you inside a cone; the shotgun's pellets also mark the walls
function fireCone(world, w) {
  const p = world.player;
  const yaw0 = (p.lock && !p.aiming ? p.lock.yaw : world.camYaw) + (p.recoilY || 0), flame = p.weapon === 'flame';
  const inCone = (ent) => {
    const d = Math.hypot(ent.x - p.x, ent.z - p.z);
    if (d > w.range || d < 0.3) return -1;
    if (Math.abs(wrapAngle(angleTo(p.x, p.z, ent.x, ent.z) - yaw0)) > w.cone + 0.8 / d) return -1;
    return lineClear(world.map, p.x, p.z, ent.x, ent.z) ? d : -1;
  };
  let blasted = false;
  for (const ped of world.peds) {
    if (ped.state === 'dead' || ped.safe || ped.protected || ped.kid || ped.soldier) continue;
    const d = inCone(ped);
    if (d < 0) continue;
    const dmg = (flame ? w.dmg : w.dmg * (1 - (d / w.range) * 0.7)) * gunDmg(world), alive = ped.state !== 'dead';
    damagePed(world, ped, dmg, true, p.x, p.z);
    if (flame) { if (ped.state !== 'dead') { ped.burnT = 2.5; ped.burnBy = true; } continue; }
    if (alive) emit(world, 'dmg', ped.x, ped.z, { id: ped.id, n: Math.round(dmg), y: (ped.y || 0) + 1.9, kill: ped.state === 'dead' });
    // the blast throws them backwards, hardest up close
    const k = 1 - d / w.range, ux = (ped.x - p.x) / d, uz = (ped.z - p.z) / d;
    knockPed(world, ped, ux * (5 + 11 * k), 3 + 3 * k, uz * (5 + 11 * k));
    blasted = true;
  }
  if (blasted) hitStop(world, 0.05);
  for (const v of world.vehicles) {
    if (v.dead || v === p.inVehicle) continue;
    const d = inCone(v);
    if (d >= 0) damageVehicle(world, v, flame ? w.dmg * 0.5 : w.dmg * 0.3 * (1 - (d / w.range) * 0.7), true);
  }
  for (const g of world.props) {
    const d = inCone(g);
    if (d >= 0) damageProp(world, g, flame ? 3 : 999, true);
  }
  if (!p.inVehicle) p.yaw = yaw0;
  if (flame) {
    emit(world, 'flame', p.x, p.z, { yaw: yaw0 });
    crime(world, 0.6, 0);
    igniteCone(world, p.x, p.z, yaw0, w.range, w.cone);
    return;
  }
  // eight pellets: each one leaves its mark (walls, the street, furniture, loose things), the cone did the hurting
  const o = muzzle(world), pitch0 = (p.lock && !p.aiming ? p.lock.pitch : (p.aimPitch || 0)) + (p.recoilP || 0), g = GUNS.shotgun;
  for (let i = 0; i < 8; i++) {
    const a = world.rng() * Math.PI * 2, s = (p.aiming ? g.aim : g.hip) * 2.6 * Math.sqrt(world.rng());
    const d = dirOf(yaw0 + Math.cos(a) * s, pitch0 + Math.sin(a) * s);
    const hit = castRay(world, o, d, w.range * 1.6, p.inVehicle, rayFurniture);
    if (hit.kind === 'furn' || hit.kind === 'body') shootFurniture(world, hit, d, 30, true);
    if (hit.kind !== 'ped' && hit.kind !== 'none') impactEvent(world, hit, d, 'shotgun');
    world.shots.push({ ax: o[0], ay: o[1], az: o[2], bx: hit.x, by: hit.y, bz: hit.z, t: world.t, w: 'shotgun' });
  }
  emit(world, 'shotgun', p.x, p.z, { yaw: yaw0, pitch: pitch0 });
  crime(world, 5, 0);
}

// what a bullet leaves behind: sparks, dust, splinters, a splash, glass; holes in walls and cars
function impactEvent(world, hit, d, w) {
  const e = { y: hit.y, mat: hit.mat, kind: hit.kind, dx: d[0], dy: d[1], dz: d[2], w };
  if (hit.kind === 'wall') { e.nx = hit.nx; e.nz = hit.nz; e.hole = hit.mat !== 'wood' || true; }
  if (hit.kind === 'vehicle') e.vid = hit.ent.id;
  emit(world, 'impact', hit.x, hit.z, e);
}

function fireBullet(world, w) {
  const p = world.player, wname = p.weapon, g = GUNS[wname], veh = p.inVehicle;
  const o = muzzle(world);
  let yaw = world.camYaw + (p.recoilY || 0), pitch = (p.aimPitch || 0) + (p.recoilP || 0);
  const hip = !p.aiming, L = p.lock;
  if (hip && L && L.ent.state !== 'dead' && !L.ent.dead) {
    // the lock: straight at them (chest, or the head once it has tightened), the gun's spread and kick still count
    const q = L.ent, dh = Math.hypot(q.x - o[0], q.z - o[2]) || 1;
    yaw = Math.atan2(q.x - o[0], q.z - o[2]) + (p.recoilY || 0) * 0.5;
    pitch = Math.atan2(L.y - o[1], dh) + (p.recoilP || 0) * 0.3;
  } else {
    // the help: from the hip it locks on to the nearest thing in front (as always); aiming it only nudges
    const tgt = assistPick(world, o, yaw, pitch, hip ? 0 : p.touchAim ? AIM_ASSIST.touch : AIM_ASSIST.mouse, hip, veh, w.range);
    if (tgt) { yaw = tgt.yaw; pitch = tgt.pitch; }
  }
  // spread: blooms while you fire and move, tight when aimed
  const s = spreadOf(p, wname) * Math.sqrt(world.rng()), a = world.rng() * Math.PI * 2;
  yaw += (s * Math.cos(a)) / Math.max(0.3, Math.cos(pitch)); pitch += s * Math.sin(a);
  const d = dirOf(yaw, pitch);
  const hit = castRay(world, o, d, w.range, veh, rayFurniture);
  const dist = hit.t, fall = falloff(wname, dist);
  const power = w.dmg * gunDmg(world);
  if (hit.kind === 'ped') {
    const ped = hit.ent, zone = pedZone(ped, hit.y);
    // a bullet in the head always kills
    let dmg = power * fall * ZONE_MULT[zone];
    if (zone === 'head') dmg = Math.max(dmg, ped.hp + 1);
    const ux = d[0] / (Math.hypot(d[0], d[2]) || 1), uz = d[2] / (Math.hypot(d[0], d[2]) || 1);
    const alive = ped.state !== 'dead';
    damagePed(world, ped, dmg, true, p.x, p.z);
    if (alive) emit(world, 'bullethit', hit.x, hit.z, { y: hit.y, zone, kill: ped.state === 'dead', id: ped.id, ux, uz, w: wname });
    if (alive) emit(world, 'dmg', ped.x, ped.z, { id: ped.id, n: Math.round(zone === 'head' ? power * fall * ZONE_MULT.head : dmg), y: (ped.y || 0) + 1.9, head: zone === 'head', kill: ped.state === 'dead' });
    if (zone === 'head' && alive) { emit(world, 'headshot', ped.x, ped.z, { id: ped.id }); hitStop(world, 0.04); }
    // a hit throws an enemy's aim off: their shot (the red line) comes a moment later
    if (ped.state !== 'dead' && ped.tellT && ped.tellT > world.t) ped.tellT += 0.12;
    // a kill knocks them over backwards; a hit makes them stagger (a leg shot can drop them)
    const push = wname === 'pistol' ? 3.5 : wname === 'minigun' ? 5 : 3;
    if (ped.state === 'dead') { knockPed(world, ped, ux * push, 2.5, uz * push); if (alive) hitStop(world, 0.03); }
    else if (zone === 'legs' && world.rng() < 0.3) knockPed(world, ped, ux * 2, 1.6, uz * 2);
    else knockPed(world, ped, ux * 1.4, 0, uz * 1.4);
  } else if (hit.kind === 'vehicle') {
    shootVehicle(world, hit, d, power * fall * (w.carMult || 1));
    impactEvent(world, hit, d, wname);
  } else if (hit.kind === 'heli') { damageHeli(world, power * fall * 0.6, true); impactEvent(world, hit, d, wname); }
  else if (hit.kind === 'gas') { damageProp(world, hit.ent, power, true); impactEvent(world, hit, d, wname); }
  else if (hit.kind === 'furn' || hit.kind === 'body') { shootFurniture(world, hit, d, power * fall, true); impactEvent(world, hit, d, wname); }
  else if (hit.kind !== 'none') {
    impactEvent(world, hit, d, wname);
    if (hit.kind === 'ground') igniteAt(world, hit.x, hit.z, 0.7, 0.35);
  }
  if (!veh) p.yaw = yaw;
  world.shots.push({ ax: o[0], ay: o[1], az: o[2], bx: hit.x, by: hit.y, bz: hit.z, t: world.t, w: wname });
  emit(world, 'shot', p.x, p.z, { w: wname, yaw, pitch, mine: true });
  crime(world, wname === 'pistol' ? 4 : wname === 'smg' || wname === 'rifle' ? 1.5 : 0.8, 0);
}
export const AIM_ASSIST = { mouse: 0.02, touch: 0.06 };

// a bullet in a vehicle: tyres go flat, windows shatter, a hit fuel tank leaks, the body gets holes
export function shootVehicle(world, hit, d, dmg, byPlayer = true) {
  const v = hit.ent;
  const z = vehicleZone(v, hit.lx, hit.ly, hit.lz);
  if (!v.holes) v.holes = [];
  if (z.zone !== 'tyre') {
    v.holes.push([hit.lx, hit.ly - (v.y || 0), hit.lz, hit.axis]);
    if (v.holes.length > 24) v.holes.shift();
  }
  if (v.dead) return z;
  if (z.zone === 'tyre') {
    if (!v.flat) v.flat = [0, 0, 0, 0];
    if (!v.flat[z.i]) { v.flat[z.i] = 1; emit(world, 'tyre', hit.x, hit.z, { id: v.id, i: z.i }); if (byPlayer) crime(world, 1, 3); }
  } else if (z.zone === 'glass') {
    if (!v.glass) v.glass = [0, 0, 0, 0];
    if (!v.glass[z.side]) { v.glass[z.side] = 1; emit(world, 'glass', hit.x, hit.z, { id: v.id, side: z.side, y: hit.y }); }
  } else if (z.zone === 'fuel' && !v.leak && world.rng() < 0.5) { v.leak = 40; emit(world, 'leak', hit.x, hit.z, { id: v.id }); }
  damageVehicle(world, v, dmg * 0.4, byPlayer);
  return z;
}

// R: put a fresh magazine in (takes the gun's reload time; switching weapons cancels it)
export function startReload(world) {
  const p = world.player, g = GUNS[p.weapon];
  if (!g || g.mag === Infinity || p.reloadT > 0) return false;
  const have = p.weapons[p.weapon] || 0, loaded = magOf(p, p.weapon);
  if (loaded >= Math.min(magCap(p, p.weapon), have) || have <= loaded) return false;
  p.reloadT = g.reload * (p.inVehicle ? 1.3 : 1);
  p.reloadW = p.weapon; p.reloadMax = p.reloadT;
  emit(world, 'reload', p.x, p.z, { w: p.weapon });
  return true;
}

export function selectWeapon(p, w) {
  if (!ORDER.includes(w) || !has(p, w) || p.weapon === w) return false;
  p.weapon = w; p.reloadT = 0; p.burst = 0; p.burstN = 0;
  return true;
}

// once a step before attacking: aim mode, aim pitch, reloading, recoil settling, weapon keys, health creeping back
export function stepAim(world, input, dt) {
  const p = world.player;
  if (p.dead) { p.aiming = false; p.reloadT = 0; return; }
  const g = GUNS[p.weapon], tank = p.inVehicle && p.inVehicle.T.tank;
  p.aimPitch = Math.max(-1.1, Math.min(1.25, Number.isFinite(input.aimPitch) ? input.aimPitch : 0));
  p.touchAim = !!input.touchAim;
  p.aiming = !!input.aim && !!g && !tank && !(p.downT > 0) && p.weapon !== 'flame';
  p.magMult = (world.gear && world.gear.gunMag) || 1;
  if (input.weaponSlot) { const w = ORDER[input.weaponSlot - 1]; if (w) selectWeapon(p, w); }
  if (input.prevWeapon) prevWeapon(p);
  if (input.reload) startReload(world);
  if (p.reloadT > 0) {
    if (p.reloadW !== p.weapon) p.reloadT = 0;
    else {
      p.reloadT -= dt;
      if (p.reloadT <= 0) { p.reloadT = 0; p.mag[p.weapon] = Math.min(magCap(p, p.weapon), p.weapons[p.weapon]); emit(world, 'reloaded', p.x, p.z, { w: p.weapon }); }
    }
  }
  settleRecoil(p, dt, !!input.attack && !!g);
  p.spread = g ? spreadOf(p, p.weapon) : 0;
  // the minigun winds up while you hold the trigger and winds down when you let go
  if (p.weapon === 'minigun' && input.attack) p.spin = Math.min(1, (p.spin || 0) + dt / WEAPONS.minigun.spinUp);
  else p.spin = Math.max(0, (p.spin || 0) - dt / 0.8);
  if (!input.attack) p.burstN = 0;
  // the target lock (sim/shoot.js), and turning to face it while you fight (world.js reads p.faceYaw)
  // (the full search for targets every other step; in between the lock just follows its target: sim/shoot.js followLock)
  const L = ((p.lockTick = (p.lockTick || 0) + 1) & 1) === 0 && !input.lockNext && !input.lockPick ? followLock(world) : stepLock(world, input, dt);
  p.faceYaw = L && !p.inVehicle && !p.aiming && (input.attack || world.t - (p.fireT ?? -9) < 1.2) ? L.yaw : null;
  // health comes back slowly once nobody has hurt you for a while (falafel still heals more)
  if (p.hurtT !== undefined && world.t - p.hurtT > REGEN.wait && p.hp < REGEN.upTo) p.hp = Math.min(REGEN.upTo, p.hp + REGEN.rate * dt);
}

export function throwGrenade(world) {
  const p = world.player;
  if (p.dead || p.weapons.grenades <= 0 || world.t < (p.grenadeT || 0)) return;
  p.weapons.grenades--;
  p.grenadeT = world.t + 0.5;
  const yaw = p.inVehicle ? p.inVehicle.yaw : world.camYaw;
  if (!p.inVehicle) p.yaw = yaw;
  world.projectiles.push({
    id: world.nextId++, x: p.x, z: p.z, y: 1.5, t: 0,
    vx: Math.sin(yaw) * GRENADE.speed, vz: Math.cos(yaw) * GRENADE.speed,
  });
  emit(world, 'throw', p.x, p.z);
}

export function stepProjectiles(world, dt) {
  for (let i = world.projectiles.length - 1; i >= 0; i--) {
    const g = world.projectiles[i];
    g.t += dt;
    if (g.kind === 'rocket') {
      g.x += g.vx * dt; g.z += g.vz * dt;
      if (g.vy) g.y += g.vy * dt;
      const wall = buildingAt(world.map, g.x, g.z);
      let hit = g.t >= ROCKET.life || (!!wall && g.y < (wall.h || 99)) || g.y <= 0.1 || g.x < 2 || g.z < 2 || g.x > world.map.w - 2 || g.z > world.map.h - 2;
      if (!hit && g.y < 2.4) for (const ped of world.peds) if (ped.state !== 'dead' && Math.hypot(ped.x - g.x, ped.z - g.z) < 1) { hit = true; break; }
      if (!hit && g.y < 3.2) for (const v of world.vehicles) if (v.id !== g.owner && Math.hypot(v.x - g.x, v.z - g.z) < v.T.len / 2 + 0.3) { hit = true; break; }
      if (!hit) for (const gg of world.props) if (Math.hypot(gg.x - g.x, gg.z - g.z) < 0.8) { hit = true; break; }
      const hh = world.heli;
      if (!hit && hh && g.byPlayer && Math.hypot(hh.x - g.x, hh.z - g.z) < 6) {
        world.projectiles.splice(i, 1);
        world.explosions.push({ id: world.nextId++, x: hh.x, z: hh.z, radius: 4, t: world.t, y: hh.y });
        emit(world, 'explosion', hh.x, hh.z);
        damageHeli(world, 160, true);
        continue;
      }
      const pl = world.player;
      if (!hit && !g.byPlayer && !pl.dead && Math.hypot(pl.x - g.x, pl.z - g.z) < 1.2) hit = true;
      if (hit) { world.projectiles.splice(i, 1); explode(world, g.x, g.z, ROCKET.radius, !!g.byPlayer); }
      continue;
    }
    if (g.enemy && g.t >= GRENADE.flight && g.t - (g.beepT ?? 0) >= ENEMY_NADE.beep) { g.beepT = g.t; emit(world, 'nadebeep', g.x, g.z, { id: g.id }); }
    if (g.t < GRENADE.flight) {
      const nx = g.x + g.vx * dt, nz = g.z + g.vz * dt;
      if (buildingAt(world.map, nx, nz)) { g.vx = 0; g.vz = 0; } else { g.x = nx; g.z = nz; }
      const k = g.t / GRENADE.flight;
      g.y = 1.5 * (1 - k) + 5 * k * (1 - k) + 0.15;
    } else g.y = 0.15;
    if (g.t >= (g.fuse || GRENADE.fuse)) {
      world.projectiles.splice(i, 1);
      if (g.enemy) explode(world, g.x, g.z, ENEMY_NADE.radius, false, ENEMY_NADE.playerMul);
      else explode(world, g.x, g.z, GRENADE.radius, true);
    }
  }
}

// playerMul: how much of the blast reaches you (an enemy grenade is kinder than your own)
export function explode(world, x, z, radius = GRENADE.radius, byPlayer = false, playerMul = 1) {
  world.explosions.push({ id: world.nextId++, x, z, radius, t: world.t });
  emit(world, 'explosion', x, z, { radius });
  if (byPlayer) crime(world, 25, 5);
  const reach = radius * 1.4;
  for (const ped of world.peds) {
    const d = Math.hypot(ped.x - x, ped.z - z);
    if (d < radius) damagePed(world, ped, GRENADE.dmg * (1 - d / radius), byPlayer, x, z);
    if (d < (ped.state === 'dead' ? reach : radius * 0.95)) {
      // everyone close is thrown, the living and the dead (bodies from a little further)
      const k = 1 - d / reach, ux = d > 0.01 ? (ped.x - x) / d : Math.sin(ped.yaw), uz = d > 0.01 ? (ped.z - z) / d : Math.cos(ped.yaw);
      knockPed(world, ped, ux * (3 + 15 * k), 2 + 10 * k, uz * (3 + 15 * k));
    }
  }
  for (const v of world.vehicles) {
    if (v.dead) continue;
    if (v.driver === 'ai' && Math.hypot(v.x - x, v.z - z) < 30) v.panicT = 6;
    const d = Math.max(0, Math.hypot(v.x - x, v.z - z) - v.T.len / 4);
    if (d < radius) {
      const k = 1 - d / radius;
      const len = Math.hypot(v.x - x, v.z - z) || 1;
      // shoved sideways, and (vehicle.js does the rest) lifted and rolled: light things fly, a tank barely notices
      const light = Math.min(2, 1500 / v.T.mass);
      v.x += ((v.x - x) / len) * k * (0.8 + 1.4 * light); v.z += ((v.z - z) / len) * k * (0.8 + 1.4 * light);
      v.vy = (v.vy || 0) + 7 * k * light;
      const side = ((x - v.x) * Math.cos(v.yaw) - (z - v.z) * Math.sin(v.yaw)) >= 0 ? -1 : 1;
      v.rollV = (v.rollV || 0) + side * 4 * k * light;
      damageVehicle(world, v, GRENADE.dmg * 2.5 * k, byPlayer);
    }
  }
  for (const g of world.props) {
    const d = Math.hypot(g.x - x, g.z - z);
    if (d < radius) damageProp(world, g, 999, byPlayer);
  }
  blast(world, x, z, radius, byPlayer);   // street furniture flies (debris.js)
  igniteAt(world, x, z, radius * 0.8, 1);   // spilt fuel catches
  const p = world.player;
  const dp = Math.hypot(p.x - x, p.z - z);
  if (dp < 30) hitStop(world, 0.045);
  if (!p.dead && !p.inVehicle && dp < radius) {
    const k = 1 - dp / radius;
    damagePlayer(world, GRENADE.dmg * 0.6 * k * playerMul, x, z, 'blast');
    // knocked off your feet
    p.downT = 0.5 + k * 0.6;
    p.kvx = ((p.x - x) / (dp || 1)) * (4 + 8 * k); p.kvz = ((p.z - z) / (dp || 1)) * (4 + 8 * k);
  }
}

export function stepPickups(world) {
  const p = world.player;
  if (p.dead) return;
  const reach = p.inVehicle ? 2.8 : 1.5;
  for (let i = world.pickups.length - 1; i >= 0; i--) {
    const k = world.pickups[i];
    if (Math.hypot(k.x - p.x, k.z - p.z) > reach) continue;
    if (k.kind === 'bat') { p.weapons.bat = true; if (p.weapon === 'fist') p.weapon = 'bat'; }
    else if (k.kind === 'pistol') { p.weapons.pistol += 30; if (!WEAPONS[p.weapon].gun && p.weapon !== 'rocket') p.weapon = 'pistol'; }
    else if (k.kind === 'smg') { p.weapons.smg += 60; p.weapon = 'smg'; }
    else if (k.kind === 'rifle') { p.weapons.rifle = (p.weapons.rifle || 0) + 90; p.weapon = 'rifle'; }
    else if (k.kind === 'ammo') { const w = GUNS[p.weapon] && GUNS[p.weapon].mag !== Infinity ? p.weapon : 'pistol'; p.weapons[w] = (p.weapons[w] || 0) + Math.max(12, magCap(p, w)); }
    else if (k.kind === 'rocket') { p.weapons.rocket += 4; p.weapon = 'rocket'; }
    else if (k.kind === 'shotgun') { p.weapons.shotgun += 12; p.weapon = 'shotgun'; }
    else if (k.kind === 'minigun') { p.weapons.minigun += 200; p.weapon = 'minigun'; }
    else if (k.kind === 'flame') { p.weapons.flame += 150; p.weapon = 'flame'; }
    else if (k.kind === 'grenades') p.weapons.grenades += 5;
    else if (k.kind === 'cash') world.money += k.amount;
    else if (k.kind === 'health') p.hp = Math.min(100, p.hp + 50);
    // a gun you had run dry of comes loaded again
    if (GUNS[k.kind] && p.mag && p.mag[k.kind] === 0) p.mag[k.kind] = undefined;
    emit(world, 'pickup', k.x, k.z, { kind: k.kind });
    world.pickups.splice(i, 1);
  }
}
