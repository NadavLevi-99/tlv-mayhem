// Takedowns (builder chase2): the police are a toy to play with. Ram a police car hard, push it into a wall,
// a lamp post or another car, spin it out, or shoot it to a wreck: it crashes spectacularly (spins or flips,
// its light bar flies off), the crew is out of the chase, and you get a short slow-motion TAKEDOWN moment
// (the renderer cuts the camera to the wreck for a second), a combo count, chaos, and cash on your bounty.
// Police cars also wreck themselves now and then: a hard hit on a wall or another car at speed ('copcrash').
// Detection needs no hooks in the driving code: each step the change in a police car's velocity is a hit,
// and whether your car was touching it says who did it. Pure logic; sim/pursuit.js calls stepTakedowns.
import { emit, addHeat } from './score.js';
import { spawnBody } from './debris.js';

export const RAM_DV = 7;         // a hit from you that changes a police car's speed this much (m/s) wrecks it
export const PUSH_DV = 6;        // ...or a blow this hard on something else within PUSH_TIME of your hit
export const TOUCH_DV = 2.5;     // the least of a hit from you that counts as "you pushed it"
export const PUSH_TIME = 2;
export const SPIN_RATE = 2.6;    // spun this fast (rad/s) soon after your hit
export const FLIP_DV = 11;      // this hard and it goes over
export const SELF_DV = 10;       // a police car hitting something this hard on its own: it crashes
export const SELF_OUT = 13;      // ...and this hard it is out of the chase
export const COMBO_WINDOW = 8;   // seconds between takedowns that keep the combo going
export const TAKEDOWN_CASH = 120, TAKEDOWN_STAR_CASH = 40, TAKEDOWN_CHAOS = 30, TAKEDOWN_HEAT = 0;
export const CRASH_CASH = 40;    // they crashed on their own while chasing you
export const TAKEDOWN_SLOWMO = 0.55;
export const WRECK_MASS = 700;    // (kg, for pushing it about: you can shove a wreck aside)

const isPolice = (v) => v.type === 'police';
function velOf(v) {
  const s = Math.sin(v.yaw), c = Math.cos(v.yaw), sl = v.slip || 0;
  return [s * v.speed - c * sl, c * v.speed + s * sl];
}
// is the player's vehicle touching this one (a little slack)
function touching(a, b) {
  if (!a || !b) return false;
  const lim = (a.T.len + b.T.len) / 2 + 0.8;
  if (Math.abs(a.x - b.x) > lim || Math.abs(a.z - b.z) > lim) return false;
  return Math.hypot(a.x - b.x, a.z - b.z) < (a.T.len + b.T.len) / 2 * 0.95 + 0.6;
}

// Who is in the chase as a police car this step (with a crew), and what hit them
// did you drive into it (rather than it into you, like a PIT on you)? From the speeds just before the hit.
function youHitIt(mine, v, had) {
  const mv = mine.tdvP;
  if (!mv || !had) return true;
  const dx = v.x - mine.x, dz = v.z - mine.z, d = Math.hypot(dx, dz) || 1, nx = dx / d, nz = dz / d;
  const me = mv[0] * nx + mv[1] * nz, it = -(had[0] * nx + had[1] * nz);
  return me > 4 && me >= it * 0.8;
}

export function stepTakedowns(world, dt) {
  const p = world.player, mine = p.inVehicle, c = world.chase;
  for (const v of world.vehicles) {
    if (!isPolice(v)) continue;
    const crewed = v.driver === 'cop' || v.driver === 'block';
    const [vx, vz] = velOf(v);
    const had = v.tdv;
    v.tdv = [vx, vz];
    if (v.down || v.dead) { v.byPlayer = false; continue; }   // (a wreck is nobody's crime any more)
    // shot or blown to a wreck while you were at it (the crew bailed in damageVehicle)
    if (!crewed) {
      if (v.wasCrewed && v.burning && v.byPlayer && c && c.on) takedown(world, v, 'shot', 6);
      v.wasCrewed = false;
      continue;
    }
    v.wasCrewed = true;
    if (!had || dt <= 0) continue;
    const dv = Math.hypot(vx - had[0], vz - had[1]);
    const byMe = mine && !mine.dead && touching(mine, v);
    if (byMe && dv >= TOUCH_DV && youHitIt(mine, v, had)) v.pHitT = world.t;
    const recent = world.t - (v.pHitT ?? -99) < PUSH_TIME;
    if (byMe && dv >= RAM_DV && youHitIt(mine, v, had)) { takedown(world, v, 'ram', dv); continue; }
    if (!byMe && recent && dv >= PUSH_DV) { takedown(world, v, 'wall', dv); continue; }
    if (recent && world.t - v.pHitT > 0.2 && world.t - v.pHitT < 1.2 && !byMe && Math.abs(v.yawRate || 0) >= SPIN_RATE && v.weak !== true) { takedown(world, v, 'spin', 6 + Math.abs(v.yawRate)); continue; }
    if (v.weak && byMe && dv >= TOUCH_DV * 1.6 && youHitIt(mine, v, had)) { takedown(world, v, 'ram', Math.max(dv, 8)); continue; }
    // crashing on their own: a wall, a lamp post, traffic, each other
    if (!byMe && dv >= SELF_DV && !recent && Math.abs(v.speed) + dv > 12) {
      if (world.t - (v.selfT ?? -9) < 1.5) continue;
      v.selfT = world.t;
      const near = Math.hypot(v.x - p.x, v.z - p.z);
      // (out of the chase only away from you: a pile of wrecks round your car would just trap you)
      const out = dv >= SELF_OUT && near > 15;
      v.yawRate = (v.yawRate || 0) + (world.rng() < 0.5 ? -1 : 1) * Math.min(4, dv * 0.25);
      if (out) { v.driver = null; v.ai = null; v.down = world.t; v.T = { ...v.T, mass: WRECK_MASS }; lightsOff(world, v, dv); }
      emit(world, 'copcrash', v.x, v.z, { id: v.id, hard: dv, out, near: near < 60 });
      if (out && c && c.on && near < 80) { c.bounty = (c.bounty || 0) + CRASH_CASH; c.crashes = (c.crashes || 0) + 1; }
    }
  }
  if (mine) mine.tdvP = velOf(mine);
}

// the light bar and glass fly off
function lightsOff(world, v, k) {
  const n = k > 10 ? 4 : 2;
  for (let i = 0; i < n; i++) {
    const a = world.rng() * Math.PI * 2, s = 2 + world.rng() * 3 + k * 0.2;
    spawnBody(world, 'glass', v.x + Math.sin(a) * 0.4, 1.7, v.z + Math.cos(a) * 0.4, a, Math.sin(a) * s + v.tdv[0] * 0.5, 3 + world.rng() * 3, Math.cos(a) * s + v.tdv[1] * 0.5, { col: i % 2 ? 0x2a5cff : 0xff2a2a, wx: (world.rng() - 0.5) * 16, wz: (world.rng() - 0.5) * 16 });
  }
  if (k > 9) spawnBody(world, 'post', v.x, 1.7, v.z, v.yaw + Math.PI / 2, v.tdv[0] * 0.4, 4, v.tdv[1] * 0.4, { col: 0xdddddd, wx: (world.rng() - 0.5) * 10 });
  emit(world, 'glass', v.x, v.z);
}

export function takedown(world, v, how, strength) {
  const p = world.player, c = world.chase || (world.chase = { on: false });
  v.down = world.t;
  v.driver = null; v.ai = null; v.respond = null; v.tellT = null;
  // (the wreck burning out later is not another crime of yours: the takedown already paid and counted)
  v.byPlayer = false;
  v.T = { ...v.T, mass: WRECK_MASS };   // a wreck is easy to shove out of your way
  // the show: over it goes after a big hit, else it spins away
  const flip = strength >= FLIP_DV && !v.T.tank && how !== 'shot';
  if (flip) {
    const side = world.rng() < 0.5 ? -1 : 1;
    v.vy = 4.5 + Math.min(4, (strength - FLIP_DV) * 0.4);
    v.air = true;
    v.rollV = side * (5.5 + world.rng() * 3);
    v.yawRate = (v.yawRate || 0) + side * 1.5;
  } else if (!v.T.tank) {
    v.yawRate = (v.yawRate || 0) + (world.rng() < 0.5 ? -1 : 1) * (3 + world.rng() * 2);
    v.slip = (v.slip || 0) + (world.rng() - 0.5) * 6;
  }
  if (v.tdv) lightsOff(world, v, strength);
  // the combo, the cash on your bounty, chaos; a little more heat (they do not like it)
  c.combo = world.t - (c.comboT ?? -99) < COMBO_WINDOW ? (c.combo || 0) + 1 : 1;
  c.comboT = world.t;
  const stars = c.peak || 1;
  const cash = (TAKEDOWN_CASH + TAKEDOWN_STAR_CASH * stars) * c.combo;
  c.bounty = (c.bounty || 0) + cash;
  c.takedowns = (c.takedowns || 0) + 1;
  world.chaos += TAKEDOWN_CHAOS * c.combo;
  const s = world.stats || (world.stats = {});
  s.copTakedowns = (s.copTakedowns || 0) + 1;
  s.bestTakedownCombo = Math.max(s.bestTakedownCombo || 0, c.combo);
  addHeat(world, TAKEDOWN_HEAT);
  world.slowMo = Math.max(world.slowMo || 0, TAKEDOWN_SLOWMO);
  emit(world, 'copTakedown', v.x, v.z, { id: v.id, how, flip, combo: c.combo, cash, weak: !!v.weak, near: Math.hypot(v.x - p.x, v.z - p.z) });
}
