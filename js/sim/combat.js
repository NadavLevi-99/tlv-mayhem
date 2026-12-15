// Fists, bat, pistol, grenades, explosions and pickups.
import { angleTo, wrapAngle } from './geom.js';
import { lineClear, buildingAt, resolveCircle } from './map.js';
import { crime, emit } from './score.js';
import { damageVehicle } from './vehicle.js';
import { damageProp } from './props.js';
import { damageHeli } from './heli.js';
import { knockPed } from './ped.js';

// a tiny freeze on strong hits (the main loop slows time while world.hitStop runs down)
export function hitStop(world, s) { world.hitStop = Math.max(world.hitStop || 0, s); }
export const COMBO_GAP = 0.9;   // punches closer together than this chain into a combo; the third knocks down

export const WEAPONS = {
  fist: { range: 1.5, dmg: 20, cooldown: 0.4 },
  bat: { range: 2, dmg: 50, cooldown: 0.6 },
  pistol: { range: 60, dmg: 40, cooldown: 0.3, gun: true },
  shotgun: { range: 18, dmg: 150, cooldown: 0.8, gun: true, cone: 0.28 },   // hits everything in a cone, weaker with distance
  smg: { range: 45, dmg: 14, cooldown: 0.09, gun: true },
  minigun: { range: 50, dmg: 12, cooldown: 0.045, gun: true },
  flame: { range: 9, dmg: 12, cooldown: 0.06, gun: true, cone: 0.4 },      // flamethrower
  rocket: { cooldown: 1 },
};
export const TANK_RELOAD = 1.2;
export const ROCKET = { speed: 45, life: 1.6, radius: 9 };
const ORDER = ['fist', 'bat', 'pistol', 'shotgun', 'smg', 'minigun', 'flame', 'rocket'];
const has = (p, w) => w === 'fist' || (w === 'bat' ? p.weapons.bat : p.weapons[w] > 0);
// the strongest thing you still have ammunition for, when the current weapon runs dry
const fallback = (p) => ['minigun', 'smg', 'shotgun', 'pistol'].find((w) => p.weapons[w] > 0) || (p.weapons.bat ? 'bat' : 'fist');
export const GRENADE = { fuse: 2, flight: 1, speed: 15, radius: 8, dmg: 150 };

export function damagePed(world, ped, amount, byPlayer, fromX, fromZ) {
  if (ped.state === 'dead') return;
  ped.hp -= amount;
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
      world.stats.kills++;
      if (ped.cop) world.stats.cops++;
      crime(world, ped.cop ? 40 : 15, ped.cop ? 30 : 10);
      emit(world, 'kill', ped.x, ped.z);
      if (world.rng() < 0.7) {
        world.pickups.push({ id: world.nextId++, kind: 'cash', x: ped.x, z: ped.z, amount: 20 + Math.floor(world.rng() * 81), born: world.t });
      }
    }
  } else if (!ped.cop) {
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

export function damagePlayer(world, amount) {
  const p = world.player;
  if (p.dead || amount <= 0) return;
  p.hp -= amount;
  emit(world, 'hurt', p.x, p.z);
}

export function nextWeapon(p) {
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
  const w = WEAPONS[p.weapon];
  if (p.inVehicle && !w.gun) return;   // from a vehicle you can only shoot
  p.cooldown = w.cooldown;
  p.attackT = world.t;

  if (p.weapon === 'rocket') {
    p.weapons.rocket--;
    const yaw = world.camYaw;
    p.yaw = yaw;
    world.projectiles.push({
      id: world.nextId++, kind: 'rocket', byPlayer: true, x: p.x + Math.sin(yaw) * 1.2, z: p.z + Math.cos(yaw) * 1.2, y: 1.4, t: 0, yaw,
      vx: Math.sin(yaw) * ROCKET.speed, vz: Math.cos(yaw) * ROCKET.speed,
    });
    emit(world, 'rocket', p.x, p.z);
    crime(world, 6, 0);
    if (p.weapons.rocket <= 0) p.weapon = fallback(p);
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
    emit(world, 'swing', p.x, p.z);
    return;
  }

  // guns aim where the camera looks, with a little help; they also work from the driver's seat
  p.weapons[p.weapon]--;
  if (w.cone) {
    // shotgun and flamethrower: everything in front of you, inside a cone
    const yaw0 = world.camYaw, flame = p.weapon === 'flame';
    const inCone = (ent) => {
      const d = Math.hypot(ent.x - p.x, ent.z - p.z);
      if (d > w.range || d < 0.3) return -1;
      if (Math.abs(wrapAngle(angleTo(p.x, p.z, ent.x, ent.z) - yaw0)) > w.cone + 0.8 / d) return -1;
      return lineClear(world.map, p.x, p.z, ent.x, ent.z) ? d : -1;
    };
    let blasted = false;
    for (const ped of world.peds) {
      if (ped.state === 'dead') continue;
      const d = inCone(ped);
      if (d < 0) continue;
      damagePed(world, ped, flame ? w.dmg : w.dmg * (1 - (d / w.range) * 0.7), true, p.x, p.z);
      if (flame) { if (ped.state !== 'dead') { ped.burnT = 2.5; ped.burnBy = true; } continue; }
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
    if (flame) { emit(world, 'flame', p.x, p.z, { yaw: yaw0 }); crime(world, 0.6, 0); }
    else {
      for (const a of [-0.2, 0, 0.2]) world.shots.push({ ax: p.x, az: p.z, bx: p.x + Math.sin(yaw0 + a) * w.range, bz: p.z + Math.cos(yaw0 + a) * w.range, t: world.t });
      emit(world, 'shotgun', p.x, p.z); crime(world, 5, 0);
    }
    if (p.weapons[p.weapon] <= 0) p.weapon = fallback(p);
    return;
  }
  let yaw = world.camYaw, target = null, td = w.range;
  const consider = (ent, cone, isVehicle) => {
    const d = Math.hypot(ent.x - p.x, ent.z - p.z);
    if (d > td || d < 0.3) return;
    if (Math.abs(wrapAngle(angleTo(p.x, p.z, ent.x, ent.z) - world.camYaw)) > cone + 1 / d) return;
    if (!lineClear(world.map, p.x, p.z, ent.x, ent.z)) return;
    td = d; target = { ent, isVehicle };
  };
  for (const ped of world.peds) if (ped.state !== 'dead') consider(ped, 0.2, false);
  for (const v of world.vehicles) if (!v.dead && v !== p.inVehicle) consider(v, 0.15, true);
  for (const g of world.props) consider(g, 0.12, false);
  // the helicopter is up in the air: no wall is in the way, and it is easy to aim at from below
  const h = world.heli;
  if (h && !target) {
    const d = Math.hypot(h.x - p.x, h.z - p.z);
    if (d < w.range + 25 && Math.abs(wrapAngle(angleTo(p.x, p.z, h.x, h.z) - world.camYaw)) < 0.35) target = { ent: h, heli: true };
  }
  let ex, ez;
  if (target) {
    yaw = angleTo(p.x, p.z, target.ent.x, target.ent.z);
    ex = target.ent.x; ez = target.ent.z;
    if (target.heli) damageHeli(world, w.dmg * 0.6, true);
    else if (target.isVehicle) damageVehicle(world, target.ent, w.dmg * 0.4, true);
    else if (target.ent.kind === 'gas') damageProp(world, target.ent, w.dmg, true);
    else {
      const ped = target.ent, ux = (ped.x - p.x) / (td || 1), uz = (ped.z - p.z) / (td || 1);
      damagePed(world, ped, w.dmg, true, p.x, p.z);
      // a kill knocks them over backwards; a hit makes them stagger
      const push = p.weapon === 'pistol' ? 3.5 : p.weapon === 'minigun' ? 5 : 3;
      if (ped.state === 'dead') { knockPed(world, ped, ux * push, 2.5, uz * push); hitStop(world, 0.03); }
      else knockPed(world, ped, ux * 1.4, 0, uz * 1.4);
    }
  } else {
    let d = 2;
    for (; d < w.range; d += 2) if (buildingAt(world.map, p.x + Math.sin(yaw) * d, p.z + Math.cos(yaw) * d)) break;
    ex = p.x + Math.sin(yaw) * d; ez = p.z + Math.cos(yaw) * d;
  }
  if (!p.inVehicle) p.yaw = yaw;
  world.shots.push({ ax: p.x, az: p.z, bx: ex, bz: ez, t: world.t });
  emit(world, 'shot', p.x, p.z);
  crime(world, p.weapon === 'pistol' ? 4 : p.weapon === 'smg' ? 1.5 : 0.8, 0);
  if (p.weapons[p.weapon] <= 0) p.weapon = fallback(p);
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
      let hit = g.t >= ROCKET.life || !!buildingAt(world.map, g.x, g.z) || g.x < 2 || g.z < 2 || g.x > world.map.w - 2 || g.z > world.map.h - 2;
      if (!hit) for (const ped of world.peds) if (ped.state !== 'dead' && Math.hypot(ped.x - g.x, ped.z - g.z) < 1) { hit = true; break; }
      if (!hit) for (const v of world.vehicles) if (v.id !== g.owner && Math.hypot(v.x - g.x, v.z - g.z) < v.T.len / 2 + 0.3) { hit = true; break; }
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
    if (g.t < GRENADE.flight) {
      const nx = g.x + g.vx * dt, nz = g.z + g.vz * dt;
      if (buildingAt(world.map, nx, nz)) { g.vx = 0; g.vz = 0; } else { g.x = nx; g.z = nz; }
      const k = g.t / GRENADE.flight;
      g.y = 1.5 * (1 - k) + 5 * k * (1 - k) + 0.15;
    } else g.y = 0.15;
    if (g.t >= GRENADE.fuse) {
      world.projectiles.splice(i, 1);
      explode(world, g.x, g.z, GRENADE.radius, true);
    }
  }
}

export function explode(world, x, z, radius = GRENADE.radius, byPlayer = false) {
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
  const p = world.player;
  const dp = Math.hypot(p.x - x, p.z - z);
  if (dp < 30) hitStop(world, 0.045);
  if (!p.dead && !p.inVehicle && dp < radius) {
    const k = 1 - dp / radius;
    damagePlayer(world, GRENADE.dmg * 0.6 * k);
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
    else if (k.kind === 'rocket') { p.weapons.rocket += 4; p.weapon = 'rocket'; }
    else if (k.kind === 'shotgun') { p.weapons.shotgun += 12; p.weapon = 'shotgun'; }
    else if (k.kind === 'minigun') { p.weapons.minigun += 200; p.weapon = 'minigun'; }
    else if (k.kind === 'flame') { p.weapons.flame += 150; p.weapon = 'flame'; }
    else if (k.kind === 'grenades') p.weapons.grenades += 5;
    else if (k.kind === 'cash') world.money += k.amount;
    else if (k.kind === 'health') p.hp = Math.min(100, p.hp + 50);
    emit(world, 'pickup', k.x, k.z, { kind: k.kind });
    world.pickups.splice(i, 1);
  }
}
