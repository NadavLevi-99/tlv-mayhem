// Enemies worth fighting, and fair to fight. Police on foot (two stars and up) and the odd armed tough:
// they take cover behind cars and dumpsters, lean out to fire, one of them flanks, they shout to each other
// (Hebrew bubbles), and they never fire without a clear tell first: ped.tellT is when the shots come, and
// the renderer draws a red aiming line and a glint until then. From a car (three stars and up) they go for
// your tyres. The hooks are called from sim/ped.js; nothing else here is needed by other modules.
import { lineClear } from './map.js';
import { angleTo } from './geom.js';
import { emit } from './score.js';
import { damagePlayer } from './combat.js';
import { damageVehicle } from './vehicle.js';
import { dice } from './ped.js';
import { furnNear } from './debris.js';

// tell: seconds of warning before shots (shorter with more stars); burst: shots per lean-out
export const COP_GUN = { range: 30, tell: [0, 0, 0.7, 0.6, 0.5, 0.45], burst: 3, gap: 0.16, dmg: 8, hit: 0.5, coverFind: 1.8, peek: [1.1, 2.1] };
export const TOUGH_GUN = { chance: 0.4, range: 22, tell: 0.65, burst: 2, gap: 0.22, dmg: 7, hit: 0.42, keep: [6, 12] };
// tactical callouts (shout kind 3, by line): the renderer has the words
export const CALL = { cover: 0, flank: 1, reload: 2, rush: 3, tyres: 4, down: 5, see: 6 };

const say = (world, ped, line) => {
  if (world.t - (ped.sayT ?? -9) < 3) return;
  ped.sayT = world.t;
  emit(world, 'shout', ped.x, ped.z, { id: ped.id, line, kind: 3 });
};

// chance a shot from (x, z) finds you: worse when you move fast, far away, or a car's body is round you
export function hitChance(world, base, x, z) {
  const p = world.player, d = Math.hypot(p.x - x, p.z - z);
  const v = p.inVehicle;
  const move = v ? Math.min(0.3, Math.abs(v.speed) * 0.012) : p.moving ? 0.15 : 0;
  return Math.max(0.08, base - move - d / 90 - (p.aiming && !p.moving ? 0 : 0));
}

// one bullet from an enemy at the player (after the tell)
function enemyShot(world, ped, dmg, base, tyres) {
  const p = world.player;
  const hit = world.rng() < hitChance(world, base, ped.x, ped.z);
  const ox = hit ? 0 : (world.rng() - 0.5) * 3, oz = hit ? 0 : (world.rng() - 0.5) * 3;
  world.shots.push({ ax: ped.x, ay: 1.4, az: ped.z, bx: p.x + ox, by: hit ? 1.2 : 0.4 + world.rng(), bz: p.z + oz, t: world.t, enemy: true });
  emit(world, 'copshot', ped.x, ped.z, { by: ped.id });
  if (!hit) { emit(world, 'whiz', p.x + ox * 0.3, p.z + oz * 0.3); return; }
  if (p.inVehicle) {
    const v = p.inVehicle;
    // at three stars and up the police aim low: flat tyres
    if (tyres && world.rng() < 0.35) {
      if (!v.flat) v.flat = [0, 0, 0, 0];
      const i = Math.floor(world.rng() * 4);
      if (!v.flat[i]) { v.flat[i] = 1; emit(world, 'tyre', v.x, v.z, { id: v.id, i }); }
    } else damageVehicle(world, v, dmg, false);
  } else damagePlayer(world, dmg, ped.x, ped.z);
}

// a place to hide: behind a parked car, a dumpster, a market stall... on the far side from the player
function findCover(world, ped) {
  const p = world.player;
  let best = null, bs = Infinity;
  const tryAt = (cx, cz, r, src) => {
    const dp = Math.hypot(cx - p.x, cz - p.z), dc = Math.hypot(cx - ped.x, cz - ped.z);
    if (dc > 16 || dp < 5 || dp > COP_GUN.range - 2) return;
    const ux = (cx - p.x) / dp, uz = (cz - p.z) / dp;
    const x = cx + ux * (r + 0.7), z = cz + uz * (r + 0.7);
    // one cover each
    for (const q of world.peds) if (q !== ped && q.tac && q.tac.cover && Math.hypot(q.tac.cover.x - x, q.tac.cover.z - z) < 1.2) return;
    const s = dc + Math.abs(dp - 14) * 0.3;
    if (s < bs) { bs = s; best = { x, z, src, cx, cz, r }; }
  };
  for (const v of world.vehicles) if (!v.burning && !v.dead && Math.abs(v.speed) < 1 && v !== p.inVehicle) tryAt(v.x, v.z, v.T.wid / 2 + 0.2, v);
  furnNear(world, ped.x, ped.z, 16, (rec) => { if (rec.type === 'dumpster' || rec.type === 'bus' || rec.type === 'stall') tryAt(rec.x, rec.z, 0.8, rec); });
  return best;
}
// is the cover still between you and them
function coverGood(world, ped, c) {
  const p = world.player;
  if (!c) return false;
  if (c.src && (c.src.dead || c.src.burning || c.src.broken || (c.src.T && (Math.abs(c.src.speed) > 1 || Math.hypot(c.src.x - c.cx, c.src.z - c.cz) > 1)))) return false;
  const dp = Math.hypot(c.cx - p.x, c.cz - p.z);
  if (dp < 3.5 || dp > COP_GUN.range + 4) return false;
  // the cover must still sit on the line from you to the hiding place
  const ax = c.x - p.x, az = c.z - p.z, bx = c.cx - p.x, bz = c.cz - p.z;
  return (ax * bx + az * bz) / (Math.hypot(ax, az) * Math.hypot(bx, bz) || 1) > 0.85;
}

// lean out, tell, fire a burst, duck back. Returns true while busy with it.
function stepGunner(world, ped, dt, cfg, tellTime, tyres) {
  const p = world.player;
  const t = ped.tac;
  if (ped.tellT && world.t >= ped.tellT) {
    // the tell is over: the burst
    if (world.t >= (t.nextShot || 0)) {
      ped.yaw = angleTo(ped.x, ped.z, p.x, p.z);
      ped.swingT = world.t;
      if (lineClear(world.map, ped.x, ped.z, p.x, p.z)) enemyShot(world, ped, cfg.dmg, cfg.hit, tyres);
      t.shots = (t.shots || 0) + 1; t.fired = (t.fired || 0) + 1;
      t.nextShot = world.t + cfg.gap;
      if (t.shots >= cfg.burst) { ped.tellT = null; t.shots = 0; t.done = true; return false; }
    }
    return true;
  }
  if (ped.tellT) { ped.yaw = angleTo(ped.x, ped.z, p.x, p.z); return true; }
  void dt; void tellTime;
  return false;
}
function startTell(world, ped, tellTime) {
  ped.tellT = world.t + tellTime;
  ped.tellFrom = world.t;
  emit(world, 'copaim', ped.x, ped.z, { id: ped.id, until: ped.tellT });
}

// Police on foot at two stars and up. move(world, ped, x, z, speed, dt) walks them (ped.js).
// Returns true when it handled this officer for the step.
export function copGun(world, ped, dt, d, level, move) {
  const p = world.player;
  if (level < 2 || p.dead) { ped.tellT = null; ped.crouch = false; ped.tac = null; return false; }
  if (!ped.tac) ped.tac = { mode: 'move', cover: null, findT: 0, peekT: world.t + 0.8 + world.rng(), fired: 0 };
  const t = ped.tac;
  ped.flanker = ped.id % 3 === 0;
  // already firing (or about to): finish that first
  if (stepGunner(world, ped, dt, COP_GUN, 0, level >= 3)) { ped.crouch = false; return true; }
  if (t.mode !== 'peek') t.done = false;
  if (d > COP_GUN.range + 8 || !lineClear(world.map, ped.x, ped.z, p.x, p.z) && d > 18) {
    // too far, or no sight: close in
    ped.crouch = false; t.mode = 'move';
    move(world, ped, p.x, p.z, 5, dt);
    return true;
  }
  // after a few bursts: a fresh magazine (they say so)
  if (t.fired >= 9) { t.fired = 0; t.reloadT = world.t + 1.6; say(world, ped, CALL.reload); }
  if (t.reloadT && world.t < t.reloadT) { ped.crouch = !!t.cover; return true; }
  // the flanker circles round to your side; the others hide
  if (ped.flanker && !p.inVehicle) {
    const a = angleTo(p.x, p.z, ped.x, ped.z) + (ped.id % 2 ? 1 : -1) * 1.1 * Math.min(1, dt * 0.4 + 0.02);
    const tx = p.x + Math.sin(a) * 11, tz = p.z + Math.cos(a) * 11;
    if (t.mode !== 'flank') { t.mode = 'flank'; say(world, ped, CALL.flank); }
    ped.crouch = false;
    if (Math.hypot(tx - ped.x, tz - ped.z) > 1) move(world, ped, tx, tz, 4.2, dt);
    if (world.t >= t.peekT && d < COP_GUN.range && lineClear(world.map, ped.x, ped.z, p.x, p.z)) { t.peekT = world.t + COP_GUN.peek[0] + world.rng() * (COP_GUN.peek[1] - COP_GUN.peek[0]); startTell(world, ped, COP_GUN.tell[level]); }
    return true;
  }
  if (world.t >= t.findT && !coverGood(world, ped, t.cover)) {
    t.findT = world.t + COP_GUN.coverFind;
    const c = findCover(world, ped);
    if (c && (!t.cover || c.src !== t.cover.src)) { t.cover = c; say(world, ped, CALL.cover); }
    else if (!c) t.cover = null;
  }
  const c = t.cover;
  if (c) {
    const dc = Math.hypot(c.x - ped.x, c.z - ped.z);
    if (dc > 0.5 && t.mode !== 'peek') { ped.crouch = false; t.mode = 'move'; move(world, ped, c.x, c.z, 5, dt); return true; }
    if (t.mode === 'move') { t.mode = 'cover'; t.peekT = Math.max(t.peekT, world.t + 0.6); }
    ped.yaw = angleTo(ped.x, ped.z, p.x, p.z);
    if (t.mode === 'cover') {
      ped.crouch = true;
      if (world.t >= t.peekT) {
        // lean out to the side
        const a = angleTo(p.x, p.z, c.cx, c.cz) + Math.PI / 2, s = ped.id % 2 ? 1 : -1;
        t.lean = { x: c.x + Math.sin(a) * s * (c.r + 0.6), z: c.z + Math.cos(a) * s * (c.r + 0.6) };
        t.mode = 'peek';
      }
      return true;
    }
    if (t.mode === 'peek') {
      ped.crouch = false;
      if (Math.hypot(t.lean.x - ped.x, t.lean.z - ped.z) > 0.25) { move(world, ped, t.lean.x, t.lean.z, 3.5, dt); return true; }
      // after the burst, back into cover; no clear view from here either
      if (t.done || !lineClear(world.map, ped.x, ped.z, p.x, p.z)) { t.done = false; t.mode = 'move'; t.peekT = world.t + COP_GUN.peek[0] + world.rng() * (COP_GUN.peek[1] - COP_GUN.peek[0]); return true; }
      if (!ped.tellT) startTell(world, ped, COP_GUN.tell[level]);
      return true;
    }
  }
  // no cover anywhere: keep some distance and fire from where they stand
  ped.crouch = false;
  if (d > 14) move(world, ped, p.x, p.z, 5, dt);
  else if (d < 7 && !p.inVehicle) move(world, ped, ped.x * 2 - p.x, ped.z * 2 - p.z, 3, dt);
  else ped.yaw = angleTo(ped.x, ped.z, p.x, p.z);
  if (world.t >= t.peekT && d < COP_GUN.range && lineClear(world.map, ped.x, ped.z, p.x, p.z)) {
    t.peekT = world.t + COP_GUN.peek[0] + world.rng() * (COP_GUN.peek[1] - COP_GUN.peek[0]);
    startTell(world, ped, COP_GUN.tell[level]);
  }
  return true;
}

// Some of the tough guys carry a pistol: they keep their distance, sidestep, and fire after a clear tell.
export const hasGun = (ped) => {
  if (!ped.tough || ped.cop) return false;
  if (ped.gun === undefined) ped.gun = dice(ped.id, 9) < TOUGH_GUN.chance;
  return ped.gun;
};
export function gunFight(world, ped, dt, move) {
  const p = world.player;
  if (!hasGun(ped) || p.dead || p.inVehicle) { ped.tellT = null; return false; }
  const d = Math.hypot(p.x - ped.x, p.z - ped.z);
  if (d < 2.2) { ped.tellT = null; return false; }   // close up it comes to fists
  if (!ped.tac) ped.tac = { mode: 'gun', peekT: world.t + 0.6, fired: 0 };
  if (stepGunner(world, ped, dt, TOUGH_GUN, 0, false)) return true;
  const [near, far] = TOUGH_GUN.keep;
  if (d > far || !lineClear(world.map, ped.x, ped.z, p.x, p.z)) move(world, ped, p.x, p.z, 4.5, dt);
  else if (d < near) move(world, ped, ped.x * 2 - p.x, ped.z * 2 - p.z, 3.5, dt);
  else {
    // sidestep while lining up
    const a = angleTo(ped.x, ped.z, p.x, p.z) + (ped.id % 2 ? 1.57 : -1.57);
    move(world, ped, ped.x + Math.sin(a), ped.z + Math.cos(a), 1.6, dt);
    ped.yaw = angleTo(ped.x, ped.z, p.x, p.z);
  }
  if (world.t >= ped.tac.peekT && d < TOUGH_GUN.range && lineClear(world.map, ped.x, ped.z, p.x, p.z)) {
    ped.tac.peekT = world.t + 1.6 + world.rng() * 0.8;
    startTell(world, ped, TOUGH_GUN.tell);
  }
  return true;
}

// Police cars at three stars and up: a tell (v.tellT), then a shot; at four stars and up they go for the tyres.
export function copCarShot(world, v, level) {
  const p = world.player;
  if (!v.tellT) { v.tellT = world.t + 0.6; v.tellFrom = world.t; emit(world, 'copaim', v.x, v.z, { vid: v.id, until: v.tellT }); return; }
  if (world.t < v.tellT) return;
  v.tellT = null;
  v.shootT = world.t + 1.2;
  const fake = { id: v.id, x: v.x, z: v.z };
  enemyShot(world, fake, 7, 0.4, level >= 4);
  if (level >= 4 && p.inVehicle && world.rng() < 0.3) { const q = world.peds.find((e) => e.cop); if (q) say(world, q, CALL.tyres); }
}
