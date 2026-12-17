// Enemies worth fighting, and fair to fight. Police on foot (two stars and up) and the odd armed tough:
// they take cover behind cars and dumpsters, lean out to fire, one of them flanks, they shout to each other
// (Hebrew bubbles), and they never fire without a clear tell first: ped.tellT is when the shots come, and
// the renderer draws a red aiming line and a glint until then. From a car (three stars and up) they go for
// your tyres. The hooks are called from sim/ped.js; nothing else here is needed by other modules.
//
// Fair fights (gunplay round): only a few enemies may fire for real at once (FIRE.accurate "tokens"); the rest fire
// to keep your head down: no red line, and those shots miss on purpose (you hear them crack past). Everyone's
// first shots in a fight are like that too, so a fight starts with noise and you have time to react. Armed crew
// members (ped.gun, ped.hostile: the action builder's rival crews) use the same cover tactics as the police, rush
// you now and then (fists when they get there) and throw the odd grenade, which beeps where it lands.
import { lineClear } from './map.js';
import { angleTo } from './geom.js';
import { emit } from './score.js';
import { damagePlayer, GRENADE } from './combat.js';
import { damageVehicle } from './vehicle.js';
import { dice } from './ped.js';
import { furnNear } from './debris.js';

// tell: seconds of warning before shots (shorter with more stars); burst: shots per lean-out
// dmg 11: about nine hits take you down from full health
export const COP_GUN = { range: 30, tell: [0, 0, 0.7, 0.6, 0.5, 0.45], burst: 3, gap: 0.16, dmg: 11, hit: 0.5, coverFind: 1.8, peek: [1.1, 2.1] };
export const TOUGH_GUN = { chance: 0.4, range: 22, tell: 0.65, burst: 2, gap: 0.22, dmg: 11, hit: 0.42, keep: [6, 12] };
// a rival crew's gunman (ped.gun): cover, lean-outs, a clear tell; can rush and throw a grenade
export const CREW_GUN = { range: 28, tell: 0.6, burst: 3, gap: 0.18, dmg: 11, hit: 0.66, coverFind: 1.8, peek: [1.2, 2.4], keep: [7, 16],
  rush: { every: [7, 12], near: 13, time: 4, speed: 6 }, nade: { first: [8, 14], every: [14, 22], min: 8, max: 22, gap: 9 } };
export const ENEMY = { hp: 100 };   // a basic enemy: three pistol shots to the body, one to the head
// accurate: how many enemies may fire for real at once; warm: each one's first shots of a fight are warning shots
export const FIRE = { accurate: 4, warm: 2 };
// tactical callouts (shout kind 3, by line): the renderer has the words
export const CALL = { cover: 0, flank: 1, reload: 2, rush: 3, tyres: 4, down: 5, see: 6, nade: 7, charge: 8 };

// make someone an armed enemy (the action builder's crews can call this, or set the same fields themselves)
export function armEnemy(ped, opts = {}) {
  ped.gun = true; ped.hostile = true; ped.state = 'fight'; ped.pose = null; ped.seat = null;
  ped.hp = ped.hpMax = opts.hp || ENEMY.hp;
  if (opts.crew !== undefined) ped.crew = opts.crew;
  return ped;
}

// the accurate-fire tokens: { id: until }
function takeToken(world, ped, until) {
  const tok = world.fireTok || (world.fireTok = new Map());
  for (const [id, u] of tok) if (u < world.t) tok.delete(id);
  if (tok.has(ped.id)) { tok.set(ped.id, until); return true; }
  if (tok.size >= FIRE.accurate) return false;
  tok.set(ped.id, until);
  return true;
}
const dropToken = (world, ped) => { if (world.fireTok) world.fireTok.delete(ped.id); };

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

const byWho = (ped) => (ped.cop ? 'cop' : ped.crew !== undefined || ped.hostile ? 'crew' : ped.T ? 'copcar' : 'tough');
// one bullet from an enemy at the player (after the tell). aimed = false: a warning shot that misses on purpose.
function enemyShot(world, ped, dmg, base, tyres, aimed = true) {
  const p = world.player;
  ped.firedAtT = world.t;
  const hit = aimed && world.rng() < hitChance(world, base, ped.x, ped.z);
  // a miss lands close enough to be felt: a puff on the ground or the wall beside you
  const ox = hit ? 0 : (world.rng() < 0.5 ? -1 : 1) * (0.9 + world.rng() * 1.6), oz = hit ? 0 : (world.rng() - 0.5) * 3;
  world.shots.push({ ax: ped.x, ay: (ped.y || 0) + 1.4, az: ped.z, bx: p.x + ox, by: hit ? 1.2 : 0.2 + world.rng() * 1.2, bz: p.z + oz, t: world.t, enemy: true });
  emit(world, 'copshot', ped.x, ped.z, { by: ped.id, aimed });
  if (!hit) { emit(world, 'whiz', p.x + ox * 0.3, p.z + oz * 0.3, { mx: p.x + ox, mz: p.z + oz }); return; }
  if (p.inVehicle) {
    const v = p.inVehicle;
    // at three stars and up the police aim low: flat tyres
    if (tyres && world.rng() < 0.35) {
      if (!v.flat) v.flat = [0, 0, 0, 0];
      const i = Math.floor(world.rng() * 4);
      if (!v.flat[i]) { v.flat[i] = 1; emit(world, 'tyre', v.x, v.z, { id: v.id, i }); }
    } else damageVehicle(world, v, dmg * 0.72, false);   // (the car's body takes the old 8 a hit: chases stay as they were)
  } else damagePlayer(world, dmg, ped.x, ped.z, byWho(ped));
}

// a place to hide: behind a parked car, a dumpster, a market stall... on the far side from the player
function findCover(world, ped, range = COP_GUN.range) {
  const p = world.player;
  let best = null, bs = Infinity;
  const tryAt = (cx, cz, r, src) => {
    const dp = Math.hypot(cx - p.x, cz - p.z), dc = Math.hypot(cx - ped.x, cz - ped.z);
    if (dc > 16 || dp < 5 || dp > range - 2) return;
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
function coverGood(world, ped, c, range = COP_GUN.range) {
  const p = world.player;
  if (!c) return false;
  if (c.src && (c.src.dead || c.src.burning || c.src.broken || (c.src.T && (Math.abs(c.src.speed) > 1 || Math.hypot(c.src.x - c.cx, c.src.z - c.cz) > 1)))) return false;
  const dp = Math.hypot(c.cx - p.x, c.cz - p.z);
  if (dp < 3.5 || dp > range + 4) return false;
  // the cover must still sit on the line from you to the hiding place
  const ax = c.x - p.x, az = c.z - p.z, bx = c.cx - p.x, bz = c.cz - p.z;
  return (ax * bx + az * bz) / (Math.hypot(ax, az) * Math.hypot(bx, bz) || 1) > 0.85;
}

// lean out, tell, fire a burst, duck back. Returns true while busy with it.
function stepGunner(world, ped, dt, cfg, tellTime, tyres) {
  const p = world.player;
  const t = ped.tac;
  const at = ped.tellT || t.supT;
  if (at && world.t >= at) {
    // the tell is over: the burst (a warning burst after a short pause, the real one after the red line)
    if (world.t >= (t.nextShot || 0)) {
      ped.yaw = angleTo(ped.x, ped.z, p.x, p.z);
      ped.swingT = world.t;
      if (lineClear(world.map, ped.x, ped.z, p.x, p.z)) enemyShot(world, ped, cfg.dmg, cfg.hit, tyres, !!ped.tellT);
      t.shots = (t.shots || 0) + 1; t.fired = (t.fired || 0) + 1; t.warm = (t.warm || 0) + 1;
      t.nextShot = world.t + cfg.gap * (ped.tellT ? 1 : 1.4);
      if (t.shots >= cfg.burst) { ped.tellT = null; t.supT = null; t.shots = 0; t.done = true; dropToken(world, ped); return false; }
    }
    return true;
  }
  if (at) { ped.yaw = angleTo(ped.x, ped.z, p.x, p.z); return true; }
  void dt; void tellTime;
  return false;
}
// about to fire: the real thing (a red line for tellTime) when this one may fire for real, otherwise warning shots
function startTell(world, ped, tellTime, cfg = COP_GUN) {
  const t = ped.tac;
  const warm = (t && t.warm || 0) >= FIRE.warm;
  if (warm && takeToken(world, ped, world.t + tellTime + cfg.burst * cfg.gap + 0.4)) {
    ped.tellT = world.t + tellTime;
    ped.tellFrom = world.t;
    emit(world, 'copaim', ped.x, ped.z, { id: ped.id, until: ped.tellT });
  } else if (t) t.supT = world.t + 0.25 + world.rng() * 0.2;
}
// is this one about to fire or firing (for the lock and the renderer)
export const aboutToFire = (ped) => !!(ped.tellT || (ped.tac && ped.tac.supT));

// Police on foot at two stars and up. move(world, ped, x, z, speed, dt) walks them (ped.js).
// Returns true when it handled this officer for the step.
export function copGun(world, ped, dt, d, level, move) {
  const p = world.player;
  if (level < 2 || p.dead) { ped.tellT = null; ped.crouch = false; if (ped.tac) dropToken(world, ped); ped.tac = null; return false; }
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
    if (world.t >= t.peekT && d < COP_GUN.range && lineClear(world.map, ped.x, ped.z, p.x, p.z)) { t.peekT = world.t + COP_GUN.peek[0] + world.rng() * (COP_GUN.peek[1] - COP_GUN.peek[0]); startTell(world, ped, COP_GUN.tell[level], COP_GUN); }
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
      if (!ped.tellT) startTell(world, ped, COP_GUN.tell[level], COP_GUN);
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
    startTell(world, ped, COP_GUN.tell[level], COP_GUN);
  }
  return true;
}

// Some of the tough guys carry a pistol; a rival crew's gunmen (ped.gun = true) always do.
export const hasGun = (ped) => {
  if (ped.cop) return false;
  if (ped.gun !== undefined) return !!ped.gun;
  if (!ped.tough) return false;
  ped.gun = dice(ped.id, 9) < TOUGH_GUN.chance;
  return ped.gun;
};
const rnd2 = (world, [a, b]) => a + world.rng() * (b - a);
export function gunFight(world, ped, dt, move) {
  const p = world.player;
  const crew = !!ped.hostile;
  // a tough guy with a pistol gives up when you drive off; a crew's gunman keeps shooting at your car
  if (!hasGun(ped) || p.dead || (p.inVehicle && !crew)) { ped.tellT = null; if (ped.tac) { ped.tac.supT = null; dropToken(world, ped); } return false; }
  const d = Math.hypot(p.x - ped.x, p.z - ped.z);
  if (!ped.tac) ped.tac = { mode: 'gun', peekT: world.t + 0.4 + world.rng() * 0.6, fired: 0, warm: 0, findT: 0, cover: null,
    rushT: world.t + rnd2(world, CREW_GUN.rush.every), nadeT: world.t + rnd2(world, CREW_GUN.nade.first) };
  const t = ped.tac;
  // rushing in: run at you, fists when there (ped.js stepFight takes over below 2.2 m)
  if (t.mode === 'rush') {
    if (world.t > t.rushEnd || p.inVehicle) { t.mode = 'gun'; t.rushT = world.t + rnd2(world, CREW_GUN.rush.every); }
    else if (d < 2.2) { ped.crouch = false; return false; }
    else { ped.crouch = false; move(world, ped, p.x, p.z, CREW_GUN.rush.speed, dt); return true; }
  }
  if (d < 2.2) { ped.tellT = null; t.supT = null; dropToken(world, ped); return false; }   // close up it comes to fists
  if (stepGunner(world, ped, dt, crew ? CREW_GUN : TOUGH_GUN, 0, false)) { ped.crouch = false; return true; }
  if (t.mode !== 'peek') t.done = false;
  const sight = lineClear(world.map, ped.x, ped.z, p.x, p.z);
  if (crew) {
    // now and then one of them charges (more likely while you reload); only one at a time
    if (!p.inVehicle && world.t >= t.rushT && d < CREW_GUN.rush.near && d > 3) {
      t.rushT = world.t + rnd2(world, CREW_GUN.rush.every);
      const other = world.peds.some((q) => q !== ped && q.tac && q.tac.mode === 'rush' && q.state !== 'dead');
      if (!other && (p.reloadT > 0 || world.rng() < 0.45)) {
        t.mode = 'rush'; t.rushEnd = world.t + CREW_GUN.rush.time; t.cover = null;
        say(world, ped, CALL.charge);
        return true;
      }
    }
    // the odd grenade at someone who stays put (one in the air at a time across the whole fight)
    const N = CREW_GUN.nade;
    if (!p.inVehicle && world.t >= t.nadeT && d > N.min && d < N.max && sight && world.t - (world.enemyNadeT ?? -99) > N.gap) {
      t.nadeT = world.t + rnd2(world, N.every);
      if (!p.moving || world.rng() < 0.4) { throwAt(world, ped, p.x, p.z); return true; }
    }
    return coverFight(world, ped, dt, d, CREW_GUN, CREW_GUN.tell, move, sight);
  }
  const [near, far] = TOUGH_GUN.keep;
  if (d > far || !sight) move(world, ped, p.x, p.z, 4.5, dt);
  else if (d < near) move(world, ped, ped.x * 2 - p.x, ped.z * 2 - p.z, 3.5, dt);
  else {
    // sidestep while lining up
    const a = angleTo(ped.x, ped.z, p.x, p.z) + (ped.id % 2 ? 1.57 : -1.57);
    move(world, ped, ped.x + Math.sin(a), ped.z + Math.cos(a), 1.6, dt);
    ped.yaw = angleTo(ped.x, ped.z, p.x, p.z);
  }
  if (world.t >= t.peekT && d < TOUGH_GUN.range && sight) {
    t.peekT = world.t + 1.6 + world.rng() * 0.8;
    startTell(world, ped, TOUGH_GUN.tell, TOUGH_GUN);
  }
  return true;
}

// an enemy grenade: lobbed to where you stand (give or take), it beeps where it lands (combat.js stepProjectiles)
function throwAt(world, ped, tx, tz) {
  const d = Math.hypot(tx - ped.x, tz - ped.z) || 1;
  const ex = tx + (world.rng() - 0.5) * 2.5, ez = tz + (world.rng() - 0.5) * 2.5;
  const sp = Math.hypot(ex - ped.x, ez - ped.z) / GRENADE.flight;
  world.projectiles.push({ id: world.nextId++, enemy: true, by: ped.id, x: ped.x, z: ped.z, y: 1.5, t: 0, fuse: GRENADE.fuse + 0.4,
    vx: ((ex - ped.x) / Math.hypot(ex - ped.x, ez - ped.z)) * sp, vz: ((ez - ped.z) / Math.hypot(ex - ped.x, ez - ped.z)) * sp, tx: ex, tz: ez });
  world.enemyNadeT = world.t;
  ped.yaw = angleTo(ped.x, ped.z, tx, tz); ped.swingT = world.t;
  emit(world, 'enemynade', ped.x, ped.z, { tx: ex, tz: ez, by: ped.id });
  say(world, ped, CALL.nade);
  void d;
}

// the crew's cover routine: find cover between you, crouch, lean out, fire (a tell first), duck back, move on
function coverFight(world, ped, dt, d, cfg, tellTime, move, sight) {
  const p = world.player, t = ped.tac;
  if (d > cfg.range + 8 || (!sight && d > 18)) { ped.crouch = false; t.mode = 'gun'; move(world, ped, p.x, p.z, 5, dt); return true; }
  if (t.fired >= 9) { t.fired = 0; t.reloadT = world.t + 1.6; say(world, ped, CALL.reload); }
  if (t.reloadT && world.t < t.reloadT) { ped.crouch = !!t.cover; return true; }
  if (world.t >= t.findT && !coverGood(world, ped, t.cover, cfg.range)) {
    t.findT = world.t + cfg.coverFind;
    const c = p.inVehicle ? null : findCover(world, ped, cfg.range);
    if (c && (!t.cover || c.src !== t.cover.src)) { t.cover = c; if (world.rng() < 0.5) say(world, ped, CALL.cover); }
    else if (!c) t.cover = null;
  }
  const c = t.cover;
  if (c) {
    const dc = Math.hypot(c.x - ped.x, c.z - ped.z);
    if (dc > 0.5 && t.mode !== 'peek') { ped.crouch = false; t.mode = 'move'; move(world, ped, c.x, c.z, 5, dt); return true; }
    if (t.mode !== 'cover' && t.mode !== 'peek') { t.mode = 'cover'; t.peekT = Math.max(t.peekT, world.t + 0.6); }
    ped.yaw = angleTo(ped.x, ped.z, p.x, p.z);
    if (t.mode === 'cover') {
      ped.crouch = true;
      if (world.t >= t.peekT) {
        const a = angleTo(p.x, p.z, c.cx, c.cz) + Math.PI / 2, s = (ped.id + (t.side || 0)) % 2 ? 1 : -1;
        t.lean = { x: c.x + Math.sin(a) * s * (c.r + 0.6), z: c.z + Math.cos(a) * s * (c.r + 0.6) };
        t.mode = 'peek'; t.side = (t.side || 0) + (world.rng() < 0.4 ? 1 : 0);
      }
      return true;
    }
    ped.crouch = false;
    if (Math.hypot(t.lean.x - ped.x, t.lean.z - ped.z) > 0.25) { move(world, ped, t.lean.x, t.lean.z, 3.5, dt); return true; }
    const clear = lineClear(world.map, ped.x, ped.z, p.x, p.z);
    if (t.done || !clear) { t.done = false; t.mode = 'move'; t.peekT = world.t + cfg.peek[0] + world.rng() * (cfg.peek[1] - cfg.peek[0]); return true; }
    if (!ped.tellT && !t.supT) startTell(world, ped, tellTime, cfg);
    return true;
  }
  // no cover anywhere: keep some distance, move about, fire from where they stand
  ped.crouch = false; t.mode = 'gun';
  const [near, far] = cfg.keep;
  if (d > far || !sight) move(world, ped, p.x, p.z, 4.6, dt);
  else if (d < near && !p.inVehicle) move(world, ped, ped.x * 2 - p.x, ped.z * 2 - p.z, 3.5, dt);
  else {
    const a = angleTo(ped.x, ped.z, p.x, p.z) + (((ped.id + (t.side || 0)) % 2) ? 1.57 : -1.57);
    move(world, ped, ped.x + Math.sin(a), ped.z + Math.cos(a), 1.8, dt);
    ped.yaw = angleTo(ped.x, ped.z, p.x, p.z);
  }
  if (world.t >= t.peekT && d < cfg.range && sight) {
    t.peekT = world.t + cfg.peek[0] + world.rng() * (cfg.peek[1] - cfg.peek[0]);
    if (world.rng() < 0.3) t.side = (t.side || 0) + 1;   // and they change sides now and then
    startTell(world, ped, tellTime, cfg);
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
  v.warm = (v.warm || 0) + 1;
  enemyShot(world, v, 7 / 0.72, 0.4, level >= 4, v.warm > 1);
  if (level >= 4 && p.inVehicle && world.rng() < 0.3) { const q = world.peds.find((e) => e.cop); if (q) say(world, q, CALL.tyres); }
}
