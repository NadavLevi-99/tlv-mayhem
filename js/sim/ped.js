// People on the street, including police on foot.
// Bodies can be thrown (knockPed): they fly, tumble, land, slide, lie there and, if alive, get up dizzy.
import { angleTo, turnTowards, clamp, wrapAngle } from './geom.js';
import { resolveCircle, nearestRoad, lineClear, coastAt, onRoad } from './map.js';
import { heatLevel, emit } from './score.js';
import { damagePlayer, damagePed } from './combat.js';
import { damageVehicle } from './vehicle.js';
import { copGun, gunFight } from './copai.js';
import { makeLook, styleAt, STYLES } from './folk.js';
import { crewPed } from './crews.js';

const SCARE = { explosion: 30, shot: 25, crash: 10, hit: 12, die: 12, punch: 8, whack: 12, fire: 15, shotgun: 25 };
// what makes a tough guy turn round and come for you instead of running
const PROVOKE = { punch: 1, whack: 1, shot: 1, shotgun: 1, die: 1, hit: 1 };
export const BUST_TIME = 1.2;
export const PED_CAP = 100;   // never more people than this, however they appear (walkers + street life + police)
export const GRAVITY = 22;
export const DOWN_TIME = 1.6;   // an alive person knocked flat lies this long (plus a little), then gets up dizzy
export const DIZZY_TIME = 1.5;

// stable per-person dice: looks and character come from the id, so they use up none of the world's random numbers
export const dice = (id, k) => { const v = Math.sin(id * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };

// shout lines (the renderer has the words): scared ones, angry ones, police ones
export const SHOUT = { scared: 0, angry: 1, cop: 2 };

export function spawnPed(world, x, z, opts = {}) {
  const id = world.nextId++;
  const cop = !!opts.cop, role = opts.role || null;
  const r = (k) => dice(id, k);
  // who they are (sim/folk.js): the style comes from the place, the hour and their role; the look from their id
  let style = opts.style || (cop ? 'cop' : ROLE_STYLE[role] || null);
  const calm = !role;
  if (!style) style = world.map ? styleAt(world.map, x, z, world.hour ?? null, r(40)) : 'local';
  if (!opts.style && STYLES[style] && STYLES[style].safe) style = 'local';   // protected people only come when asked for (spawn.js, life.js)
  const tough = !cop && calm && !(STYLES[style] && STYLES[style].safe) && !opts.noTough && r(1) < 0.04;
  if (tough) style = 'tough';
  const safe = !!(STYLES[style] && STYLES[style].safe);
  const arm = cop || safe ? null : tough ? (r(2) < 0.5 ? 'bat' : 'knife') : calm && r(2) < 0.08 && !['parent', 'oldman', 'oldwoman', 'elegant', 'religious'].includes(style) ? (r(3) < 0.5 ? 'bat' : 'knife') : null;
  const look = makeLook(id, style);
  const ped = {
    id, x, z, yaw: world.rng() * 6.28, hp: cop ? 80 : tough ? 90 : 50, cop,
    state: opts.state || (cop ? 'chase' : 'walk'), a: null, side: world.rng() < 0.5 ? 1 : -1,
    speed: 1.1 + world.rng() * 0.6, walkPhase: world.rng() * 6, moving: false,
    color: Math.floor(world.rng() * 8), skin: Math.floor(world.rng() * 4),
    fleeX: 0, fleeZ: 0, fleeT: 0, fleeYaw: null, attackT: 0, shootT: 0, deadT: 0,
    // body: height, velocity, tumble angles (rx forward/back, rz sideways) and their spin
    y: 0, vx: 0, vy: 0, vz: 0, air: false, lying: false, rx: 0, rz: 0, wx: 0, wz: 0,
    downT: 0, upT: 0, upFrom: 0, dizzyT: 0, stagT: 0, burnT: 0, tackleT: 0, windT: null,
    role, tough, arm, phone: !cop && !tough && (look.carry.includes('phone') || (!look.carry.length && r(5) < (role === 'stroll' ? 0.2 : 0.06))),
    wantsDog: !cop && !tough && !arm && !safe && !look.carry.includes('trolley') && !look.carry.includes('board') && (look.smallDog || r(6) < (role === 'stroll' ? 0.4 : calm || role === 'cafe' || role === 'park' ? 0.3 : 0.05)),
    pose: opts.pose || null, style, look, safe,
  };
  ped.speed *= look.speed;
  if (ped.phone) ped.speed *= 0.75;
  if (tough) ped.speed += 0.3;
  world.peds.push(ped);
  return ped;
}

const shout = (world, ped, kind = SHOUT.scared) => emit(world, 'shout', ped.x, ped.z, { id: ped.id, line: Math.floor(world.rng() * 1000), kind });

function initWalk(world, ped) {
  const n = nearestRoad(world.map, ped.x, ped.z);
  if (!n) return null;
  const dir = world.rng() < 0.5 ? 1 : -1;
  ped.a = { road: n.road, i: dir === 1 ? n.i + 1 : n.i, dir };
  // keep to the pavement you are already on: no walking across the street to get going
  const pts = n.road.pts, p = pts[ped.a.i], q = pts[ped.a.i - dir] || pts[n.i];
  const fx = p[0] - q[0], fz = p[1] - q[1];
  if (fx || fz) ped.side = ((ped.x - n.x) * -fz + (ped.z - n.z) * fx) >= 0 ? 1 : -1;
  ped.cross = null;
  return ped.a;
}

// how far from the middle of a street people walk: on the pavement, just past the kerb
export const pavementOffset = (road) => road.width / 2 + (road.width <= 6 ? 1.0 : 1.8);

function moveTo(world, ped, tx, tz, speed, dt, radius = 0.35) {
  let ang = angleTo(ped.x, ped.z, tx, tz);
  if (ped.weave) ang += ped.weave;
  ped.yaw = turnTowards(ped.yaw, ang, 8 * dt);
  const r = resolveCircle(world.map, ped.x + Math.sin(ang) * speed * dt, ped.z + Math.cos(ang) * speed * dt, radius);
  ped.x = r.x; ped.z = r.z;
  ped.walkPhase += speed * dt * 1.8;
  ped.moving = true;
  return r.hit;
}

// walking together: a friend keeps beside (or just behind) the one leading, chatting
function stepCompanion(world, ped, dt) {
  const L = ped.lead;
  if (!L || L.state !== 'walk' || !world.peds.includes(L)) { ped.lead = null; ped.a = null; return false; }
  const sy = Math.sin(L.yaw), cy = Math.cos(L.yaw), o = ped.leadOff;
  const tx = L.x + cy * o.side - sy * o.back, tz = L.z - sy * o.side - cy * o.back;
  const d = Math.hypot(tx - ped.x, tz - ped.z);
  if (d > 25) { ped.lead = null; ped.a = null; return false; }
  if (d > 0.25) moveTo(world, ped, tx, tz, Math.min(L.speed * 1.6 + 0.4, Math.max(0.3, d * 2.2)), dt, 0.25);
  if (!L.moving && d < 0.6) ped.yaw = turnTowards(ped.yaw, angleTo(ped.x, ped.z, L.x, L.z), 4 * dt);   // stopped: face each other and talk
  return true;
}

function stepWalk(world, ped, dt) {
  if (ped.lead && stepCompanion(world, ped, dt)) return;
  // now and then someone stops: to check the phone, look at a shop window, wait for nothing in particular
  if (ped.pauseT > 0) { ped.pauseT -= dt; if (ped.pauseLook) ped.yaw = turnTowards(ped.yaw, ped.pauseLook, 2 * dt); return; }
  if (!ped.role && world.rng() < dt * 0.035) { ped.pauseT = 1.2 + world.rng() * 3.5; ped.pauseLook = world.rng() < 0.5 ? ped.yaw + (world.rng() < 0.5 ? 1.4 : -1.4) : null; return; }
  const a = ped.a || initWalk(world, ped);
  if (!a) return;
  // crossing a street at a junction (or at a dead end): straight over, quickly
  if (ped.cross) {
    const c = ped.cross;
    if (Math.hypot(c.x - ped.x, c.z - ped.z) < 1.2) ped.cross = null;
    else { moveTo(world, ped, c.x, c.z, Math.max(ped.speed * 1.8, 2.4), dt); return; }
  }
  const pts = a.road.pts, p = pts[a.i], q = pts[a.i - a.dir] || p;
  let fx = p[0] - q[0], fz = p[1] - q[1];
  const len = Math.hypot(fx, fz) || 1;
  fx /= len; fz /= len;
  // where two streets run side by side (a boulevard, a split carriageway) the usual pavement can be on the other road:
  // walk a little further out, or on the other side
  let off = pavementOffset(a.road) * ped.side, tx = p[0] - fz * off, tz = p[1] + fx * off;
  if (onRoad(world.map, tx, tz, 0.2)) {
    let ok = false;
    for (const extra of [2.5, 5, -2 * pavementOffset(a.road)]) {
      const o = off + Math.sign(off) * extra, x = p[0] - fz * o, z = p[1] + fx * o;
      if (!onRoad(world.map, x, z, 0.2)) { tx = x; tz = z; ok = true; break; }
    }
    if (!ok) { tx = ped.x; tz = ped.z; }   // no pavement by this point (roads overlap): skip it
  }
  if (Math.hypot(tx - ped.x, tz - ped.z) < 1.5) {
    const links = world.map.links(a.road, a.i);
    const ni = a.i + a.dir;
    const end = ni < 0 || ni >= pts.length;
    let turned = false;
    if (links.length && (end || world.rng() < 0.4)) {
      const l = world.rng.pick(links);
      const d = l.i + 1 < l.road.pts.length && (l.i === 0 || world.rng() < 0.5) ? 1 : -1;
      a.road = l.road; a.dir = d; a.i = clamp(l.i + d, 0, l.road.pts.length - 1); turned = true;
    } else if (end) { a.dir = -a.dir; a.i = clamp(a.i + a.dir, 0, pts.length - 1); turned = true; }
    else a.i = ni;
    if (turned) {
      // the new way starts here: first get onto its pavement, crossing right at the corner
      const P = a.road.pts, n0 = P[clamp(a.i - a.dir, 0, P.length - 1)], n1 = P[a.i];
      let gx = n1[0] - n0[0], gz = n1[1] - n0[1];
      const gl = Math.hypot(gx, gz);
      if (gl > 0.01) {
        gx /= gl; gz /= gl;
        const o = pavementOffset(a.road) * ped.side, cx = n0[0] - gz * o, cz = n0[1] + gx * o;
        if (Math.hypot(cx - ped.x, cz - ped.z) > 2) ped.cross = { x: cx, z: cz };
      }
    }
    return;
  }
  // somehow out in the road (pushed, fleeing, a corner cut): hurry back to the kerb
  if (onRoad(world.map, ped.x, ped.z, -0.5) && !ped.cross) {
    // straight to the nearest kerb first, then on along the pavement
    const n = nearestRoad(world.map, ped.x, ped.z);
    if (n) {
      const dx = ped.x - n.x, dz = ped.z - n.z, d = Math.hypot(dx, dz) || 1, o = pavementOffset(n.road);
      const kx = n.x + dx / d * o, kz = n.z + dz / d * o;
      if (!onRoad(world.map, kx, kz, 0.2)) { moveTo(world, ped, kx, kz, Math.max(ped.speed * 1.8, 2.4), dt); return; }
    }
    moveTo(world, ped, tx, tz, Math.max(ped.speed * 1.8, 2.4), dt);
    return;
  }
  moveTo(world, ped, tx, tz, ped.speed, dt);
}

// joggers and strollers go up and down the seafront promenade (ped.lane is the distance from the shoreline)
function stepPromenade(world, ped, dt) {
  const cx = coastAt(world.map, ped.z);
  const speed = ped.role === 'jog' ? 3.4 : ped.speed;
  const tz = ped.z + ped.dir * 4;
  if (tz < 30 || tz > world.map.h - 30) ped.dir = -ped.dir;
  const hit = moveTo(world, ped, cx + ped.lane, ped.z + ped.dir * 4, speed, dt);
  if (hit) ped.dir = -ped.dir;
}

function stepFlee(world, ped, dt) {
  if (ped.fleeYaw === null) ped.fleeYaw = angleTo(ped.fleeX, ped.fleeZ, ped.x, ped.z) + (world.rng() - 0.5) * 0.8;
  // running away along the pavement rather than out into the traffic: about to step off the kerb, turn along the street
  const ax = ped.x + Math.sin(ped.fleeYaw) * 1.5, az = ped.z + Math.cos(ped.fleeYaw) * 1.5;
  if (!onRoad(world.map, ped.x, ped.z, -0.3) && onRoad(world.map, ax, az, -0.3)) {
    const n = nearestRoad(world.map, ax, az);
    if (n) { const d = n.dir, a1 = d, a2 = d + Math.PI; ped.fleeYaw = Math.abs(wrapAngle(a1 - ped.fleeYaw)) < Math.abs(wrapAngle(a2 - ped.fleeYaw)) ? a1 : a2; }
  }
  const st = ped.style, fast = ped.burnT > 0 ? 6.5 : st === 'parent' ? 4.6 : st === 'oldman' || st === 'oldwoman' ? 4.6 : st === 'downluck' ? 3.6 : 5.5;
  const hit = moveTo(world, ped, ped.x + Math.sin(ped.fleeYaw) * 5, ped.z + Math.cos(ped.fleeYaw) * 5, fast, dt);
  if (hit) ped.fleeYaw += 0.9 + world.rng() * 1.5;
  ped.fleeT -= dt;
  if (ped.fleeT <= 0 && ped.burnT <= 0) { ped.state = 'walk'; ped.a = null; ped.fleeYaw = null; ped.act = null; }
}

export function strikeDamage(ped) {
  const base = ped.arm === 'bat' ? 14 : ped.arm === 'knife' ? 12 : 8;
  return ped.tough ? Math.round(base * 1.3) : base;
}

function stepFight(world, ped, dt) {
  const p = world.player;
  const d = Math.hypot(p.x - ped.x, p.z - ped.z);
  if (p.dead || p.inVehicle || d > (ped.tough ? 45 : 30)) { ped.state = 'flee'; ped.fleeX = p.x; ped.fleeZ = p.z; ped.fleeT = 5; ped.fleeYaw = null; ped.windT = null; return; }
  // a wind-up, then the blow lands if you are still there: you can see it coming and step back
  if (ped.windT !== null) {
    if (d > 1.2) moveTo(world, ped, p.x, p.z, 2.5, dt);
    ped.yaw = turnTowards(ped.yaw, angleTo(ped.x, ped.z, p.x, p.z), 10 * dt);
    if (world.t < ped.windT) return;
    ped.windT = null;
    ped.swingT = world.t;
    if (d <= 1.9 && !(p.downT > 0)) {
      damagePlayer(world, strikeDamage(ped));
      emit(world, ped.arm === 'bat' || ped.tough ? 'whack' : 'punch', p.x, p.z, { onPlayer: true });
      if (ped.arm === 'bat') {
        // a bat sends you staggering back
        const k = 1 / (d || 1), r = resolveCircle(world.map, p.x + (p.x - ped.x) * k * 0.8, p.z + (p.z - ped.z) * k * 0.8, 0.4);
        p.x = r.x; p.z = r.z;
      }
    }
    return;
  }
  if (d > 1.3) moveTo(world, ped, p.x, p.z, ped.tough ? 5.6 : 4.5, dt);
  else ped.yaw = angleTo(ped.x, ped.z, p.x, p.z);
  if (d <= 1.6 && world.t >= ped.attackT) {
    ped.attackT = world.t + (ped.arm ? 1.05 : 0.85);
    ped.windT = world.t + 0.25;
    ped.windStart = world.t;
  }
}

// returns true when this officer is close enough to be arresting the player
function stepCopPed(world, ped, dt) {
  const p = world.player, level = heatLevel(world);
  if (level === 0 || p.dead) { stepWalk(world, ped, dt); return false; }
  const d = Math.hypot(p.x - ped.x, p.z - ped.z);
  // a runner close by gets a flying tackle: the officer dives, you go down for a moment
  if (!p.inVehicle && p.moving && !(p.downT > 0) && d < 2.6 && d > 0.6 && world.t >= ped.tackleT) {
    ped.tackleT = world.t + 5;
    const ux = (p.x - ped.x) / d, uz = (p.z - ped.z) / d;
    ped.yaw = angleTo(ped.x, ped.z, p.x, p.z);
    knockPed(world, ped, ux * 6, 2.4, uz * 6);
    ped.dive = true;
    if (world.rng() < 0.6) shout(world, ped, SHOUT.cop);
    p.downT = 0.9; p.kvx = ux * 3; p.kvz = uz * 3;
    damagePlayer(world, 5);
    emit(world, 'tackle', p.x, p.z);
    return false;
  }
  // two stars and up: cover, lean-outs, flanking, and a clear tell before every burst (sim/copai.js)
  if (copGun(world, ped, dt, d, level, moveTo)) return !p.inVehicle && d < 1.6;
  const keep = level >= 2 && !p.inVehicle ? 7 : 1.1;
  if (d > keep) moveTo(world, ped, p.x, p.z, 5, dt);
  else ped.yaw = angleTo(ped.x, ped.z, p.x, p.z);
  if (level >= 2 && d < 25 && world.t >= ped.shootT && lineClear(world.map, ped.x, ped.z, p.x, p.z)) {
    ped.shootT = world.t + 1;
    ped.swingT = world.t;
    ped.yaw = angleTo(ped.x, ped.z, p.x, p.z);
    world.shots.push({ ax: ped.x, az: ped.z, bx: p.x, bz: p.z, t: world.t });
    emit(world, 'copshot', ped.x, ped.z);
    if (p.inVehicle) { if (world.rng() < 0.5) damageVehicle(world, p.inVehicle, 8, false); }
    else if (world.rng() < 0.45) damagePlayer(world, 9);
  }
  return !p.inVehicle && d < 1.6;
}

// two people hitting a small ball back and forth on the sand
function stepPlay(world, ped, dt) {
  const m = ped.mate, r = ped.rally;
  if (!m || !r || m.state !== 'play') { ped.state = 'walk'; ped.role = null; ped.a = null; ped.rally = null; return; }
  ped.yaw = turnTowards(ped.yaw, angleTo(ped.x, ped.z, m.x, m.z), 6 * dt);
  if (r.a !== ped) return;
  const k = Math.floor((world.t - r.t0) / r.period);
  if (k !== r.last) {
    r.last = k;
    const hitter = k % 2 ? r.b : r.a;
    hitter.swingT = world.t;
    emit(world, 'matkot', hitter.x, hitter.z);
  }
}

// people weave round each other on a busy pavement: someone close in front makes you step a little to one side
function crowdGrid(peds) {
  const g = new Map();
  for (const e of peds) { if (e.state === 'dead') continue; const k = Math.floor(e.x / 3) * 100003 + Math.floor(e.z / 3); let l = g.get(k); if (!l) g.set(k, (l = [])); l.push(e); }
  return g;
}
function weave(g, ped) {
  const fx = Math.sin(ped.yaw), fz = Math.cos(ped.yaw), cx = Math.floor(ped.x / 3), cz = Math.floor(ped.z / 3);
  let turn = 0;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const l = g.get((cx + i) * 100003 + cz + j);
    if (l) for (const o of l) {
      if (o === ped || o === ped.lead || o.lead === ped) continue;
      const dx = o.x - ped.x, dz = o.z - ped.z, ahead = dx * fx + dz * fz;
      if (ahead <= 0 || ahead > 1.6) continue;
      const side = dx * fz - dz * fx;
      if (Math.abs(side) < 0.75) turn += (side >= 0 ? -1 : 1) * 0.5 * (1 - ahead / 1.6);
    }
  }
  return Math.max(-0.7, Math.min(0.7, turn));
}

const ZIPPY = new Set(['scooter', 'bicycle', 'moped', 'escooter']);
// a scooter coming straight at you: a quick hop sideways (and a word for the rider now and then)
function dodge(world, ped, zips, dt) {
  if (ped.hopT > 0) {
    ped.hopT -= dt;
    const r = resolveCircle(world.map, ped.x + ped.hopX * dt, ped.z + ped.hopZ * dt, 0.3);
    ped.x = r.x; ped.z = r.z; ped.moving = true; ped.walkPhase += dt * 8;
    return true;
  }
  if (ped.state === 'sit' && ped.pose && ped.pose !== 'stand') return false;
  for (const v of zips) {
    if (v === ped) continue;
    const dx = ped.x - v.x, dz = ped.z - v.z;
    if (Math.abs(dx) > 5 || Math.abs(dz) > 5) continue;
    const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw), ahead = dx * fx + dz * fz, side = dx * fz - dz * fx;
    if (ahead < 0 || ahead > 4.5 || Math.abs(side) > 1.1) continue;
    const s = side >= 0 ? 1 : -1;
    ped.hopT = 0.35; ped.hopX = fz * s * 4.5; ped.hopZ = -fx * s * 4.5; ped.hopAt = world.t;
    if (world.rng() < 0.25) emit(world, 'say', ped.x, ped.z, { id: ped.id, text: HOP[Math.floor(world.rng() * HOP.length)], mood: 1 });
    return true;
  }
  return false;
}
const HOP = ['וואו!', 'על המדרכה?!', 'יא מטורף!', 'תיזהר!', 'יש שביל אופניים!'];

// a person keeps to their seat or spot (a queue moves up: the spot can change, so they walk to it)
function stepSeat(world, ped, dt) {
  const s = ped.seat, d = Math.hypot(s.x - ped.x, s.z - ped.z);
  if (d > 0.15 && (ped.state === 'queue' || (ped.pose === 'stand' && d > 0.3))) { moveTo(world, ped, s.x, s.z, ped.state === 'queue' ? 1.1 : 1.3, dt, 0.2); return; }
  if (d > 0.6 && ped.state === 'vend') { moveTo(world, ped, s.x, s.z, 1.4, dt, 0.2); return; }
  ped.x = s.x; ped.z = s.z; ped.yaw = turnTowards(ped.yaw, s.yaw, 6 * dt);
}

// browsing a market or strolling across a square: slow wandering around ped.home, stopping to look
function stepBrowse(world, ped, dt) {
  const h = ped.home;
  if (!h) { ped.state = 'walk'; return; }
  const buy = ped.buyAt;
  if (buy) {
    if (Math.hypot(buy.x - ped.x, buy.z - ped.z) > 1.2) { moveTo(world, ped, buy.x, buy.z, ped.speed * 0.9, dt, 0.25); return; }
    ped.yaw = turnTowards(ped.yaw, buy.yaw, 6 * dt);
    return;   // (life.js finishes the sale)
  }
  if (ped.waitT > 0) { ped.waitT -= dt; return; }
  if (!ped.goal || Math.hypot(ped.goal.x - ped.x, ped.goal.z - ped.z) < 0.6) {
    if (ped.goal && world.rng() < 0.6) { ped.waitT = 1 + world.rng() * 4; ped.goal = null; return; }
    const along = h.dir !== undefined, k = (world.rng() * 2 - 1) * h.r;
    const gx = along ? h.x + Math.sin(h.dir) * k + Math.cos(h.dir) * (world.rng() * 2 - 1) * (h.w || 1.5) : h.x + (world.rng() * 2 - 1) * h.r;
    const gz = along ? h.z + Math.cos(h.dir) * k - Math.sin(h.dir) * (world.rng() * 2 - 1) * (h.w || 1.5) : h.z + (world.rng() * 2 - 1) * h.r;
    ped.goal = { x: gx, z: gz, t: world.t };
  }
  const hit = moveTo(world, ped, ped.goal.x, ped.goal.z, ped.speed * 0.6, dt, 0.25);
  if (hit || world.t - ped.goal.t > 12) ped.goal = null;
}

// what someone's role makes them look like (the rest come from the place: sim/folk.js)
const ROLE_STYLE = { jog: 'runner', sun: 'beach', matkot: 'beach', volley: 'beach', foot: 'beach', courier: 'courier', artik: 'artik', gym: 'runner',
  drum: 'busker', dance: 'boho', vendor: 'vendor', fan: 'fanY' };

// Throw a person through the air. Used by melee, shotguns and explosions here, and by cars hitting people.
// A small push with no lift is just a stagger (or a slide for someone already on the ground).
export function knockPed(world, ped, vx, vy, vz) {
  if (!ped) return;
  if (ped.safe) { stepAside(world, ped, ped.x - vx, ped.z - vz); return; }   // soldiers, parents with babies: scenery, never hurt
  const sp = Math.hypot(vx, vz);
  if (!ped.air && (ped.lying || (vy < 1.5 && sp < 3.2))) {
    ped.vx = vx; ped.vz = vz;
    if (!ped.lying) { ped.stagT = Math.max(ped.stagT, 0.3); ped.windT = null; }   // a blow interrupts their own swing
    return;
  }
  ped.air = true; ped.lying = false; ped.bounced = false;
  ped.vx = vx; ped.vy = Math.max(vy, 1.5); ped.vz = vz;
  ped.y = Math.max(ped.y, 0.05);
  ped.upT = 0; ped.downT = 0; ped.dizzyT = 0; ped.stagT = 0; ped.windT = null;
  // pushed backwards tips the head back (rx < 0); pushed to the right rolls it over to the right
  const sy = Math.sin(ped.yaw), cy = Math.cos(ped.yaw);
  const fwd = vx * sy + vz * cy, right = vx * cy - vz * sy;
  ped.wx = clamp(fwd * 1.1 + (fwd >= 0 ? 2 : -2), -16, 16);
  ped.wz = clamp(-right * 0.7, -10, 10);
  if (ped.state === 'sit' || ped.state === 'play') { ped.state = 'flee'; ped.fleeX = ped.x - vx; ped.fleeZ = ped.z - vz; ped.fleeT = 6; ped.fleeYaw = null; }
  ped.pose = null; ped.seat = null;
}

// flying, sliding, lying, getting up. Returns true while the person cannot act.
function stepBody(world, ped, dt) {
  if (ped.air) {
    ped.vy -= GRAVITY * dt;
    ped.y += ped.vy * dt;
    const r = resolveCircle(world.map, ped.x + ped.vx * dt, ped.z + ped.vz * dt, 0.3);
    if (r.hit) {
      // smacked into a wall: bounce off it
      if (Math.hypot(ped.vx, ped.vz) > 6) emit(world, 'thud', r.x, r.z, { id: ped.id, wall: true, y: ped.y });
      ped.vx *= -0.3; ped.vz *= -0.3;
    }
    ped.x = r.x; ped.z = r.z;
    ped.rx += ped.wx * dt; ped.rz += ped.wz * dt;
    if (ped.y <= 0) {
      ped.y = 0;
      const impact = -ped.vy;
      if (impact > 6 && !ped.bounced) {
        ped.bounced = true;
        ped.vy = impact * 0.3; ped.vx *= 0.75; ped.vz *= 0.75; ped.wx *= 0.5; ped.wz *= 0.5;
      } else {
        ped.air = false; ped.lying = true; ped.vy = 0; ped.vx *= 0.7; ped.vz *= 0.7;
        if (ped.state !== 'dead') ped.downT = ped.dive ? 0.6 : DOWN_TIME + world.rng() * 0.8;
      }
      emit(world, 'thud', ped.x, ped.z, { id: ped.id, dead: ped.state === 'dead', power: impact });
    }
    return true;
  }
  // sliding along the ground
  const sp = Math.hypot(ped.vx, ped.vz);
  if (sp > 0.05) {
    const k = Math.max(0, sp - (ped.lying ? 9 : 12) * dt) / sp;
    ped.vx *= k; ped.vz *= k;
    const r = resolveCircle(world.map, ped.x + ped.vx * dt, ped.z + ped.vz * dt, 0.3);
    ped.x = r.x; ped.z = r.z;
    if (r.hit) ped.vx = ped.vz = 0;
  } else ped.vx = ped.vz = 0;
  if (ped.lying) {
    // settle flat, on the back or face down, whichever is nearer
    ped.rx = wrapAngle(ped.rx); ped.rz = wrapAngle(ped.rz);
    const flat = Math.sin(ped.rx) >= 0 ? Math.PI / 2 : -Math.PI / 2, k = Math.min(1, dt * 12);
    ped.rx += (flat - ped.rx) * k; ped.rz -= ped.rz * k;
    if (ped.state === 'dead') return true;
    ped.downT -= dt;
    if (ped.downT <= 0) { ped.lying = false; ped.upT = 0.5; ped.upFrom = ped.rx; }
    return true;
  }
  if (ped.upT > 0) {
    ped.upT = Math.max(0, ped.upT - dt);
    ped.rx = ped.upFrom * (ped.upT / 0.5); ped.rz = 0;
    if (ped.upT <= 0) {
      ped.rx = 0;
      if (ped.dive) ped.dive = false;
      else if (ped.quickUp) ped.quickUp = false;
      else if (ped.state !== 'dead') ped.dizzyT = DIZZY_TIME;
    }
    return true;
  }
  if (ped.stagT > 0) { ped.stagT -= dt; return true; }
  return false;
}

// protected scenery (babies, strollers, soldiers): nothing touches them, they just hurry away
export function stepAside(world, ped, fx, fz) {
  ped.burnT = 0;
  if (ped.state === 'flee') return;
  ped.pose = null; ped.seat = null;
  ped.state = 'flee'; ped.fleeX = fx; ped.fleeZ = fz; ped.fleeT = 6; ped.fleeYaw = null;
}

function scareOff(world, ped, ev) {
  // market sellers duck behind the stall and come back up when it is over
  if (ped.state === 'vend' || ped.state === 'duck') { ped.state = 'duck'; ped.duckT = 4 + world.rng() * 3; if (world.rng() < 0.3) shout(world, ped); return; }
  if (ped.state !== 'flee' && world.rng() < (ped.state === 'sit' || ped.state === 'play' ? 0.35 : 0.2)) shout(world, ped);
  if (ped.pose === 'lie') { ped.upFrom = -Math.PI / 2; ped.rx = ped.upFrom; ped.upT = 0.4; ped.quickUp = true; }
  ped.pose = null; ped.seat = null;
  ped.state = 'flee'; ped.fleeX = ev.x; ped.fleeZ = ev.z; ped.fleeT = 6; ped.fleeYaw = null;
}

const FAR_WALK = 45;
let tick = 0;
export function stepPeds(world, dt) {
  const p = world.player;
  const scares = world.events.filter((e) => SCARE[e.type] && !e.onPlayer);
  // electric scooters and bikes zipping along the pavement: people hop out of the way
  const grid = crowdGrid(world.peds);
  const zips = world.vehicles ? world.vehicles.filter((v) => !v.dead && Math.abs(v.speed || 0) > 3 && ZIPPY.has(v.type)) : [];
  for (const q of world.peds) if ((q.role === 'escoot' || q.role === 'courier') && q.moving && q.state === 'walk') zips.push(q);   // riders on the pavement too
  let arresting = false;
  tick++;
  for (const ped of world.peds) {
    const busy = stepBody(world, ped, dt);
    if (ped.state === 'dead') { ped.deadT += dt; continue; }
    // people just walking along away from you (over 45 m) think half as often, twice as far each time: nobody can see
    // the difference at that distance, and it halves their cost (not when something just scared the street)
    let pdt = dt;
    if (!busy && ped.state === 'walk' && !scares.length && !ped.cop && !ped.crew && !ped.boxer && !(ped.burnT > 0) && !(ped.dizzyT > 0)) {
      const fx = ped.x - p.x, fz = ped.z - p.z;
      if (fx * fx + fz * fz > FAR_WALK * FAR_WALK) { if ((ped.id + tick) & 1) continue; pdt = dt * 2; }
    }
    ped.moving = false;
    if (ped.burnT > 0 && ped.safe) stepAside(world, ped, ped.x, ped.z);
    if (ped.burnT > 0) {
      ped.burnT -= pdt;
      damagePed(world, ped, 10 * pdt, !!ped.burnBy, ped.x, ped.z);
      if (ped.state === 'dead') continue;
      if (ped.state !== 'flee' && !ped.cop) { ped.state = 'flee'; ped.fleeX = ped.x; ped.fleeZ = ped.z; ped.fleeT = 3; ped.fleeYaw = null; ped.pose = null; ped.seat = null; }
    }
    if (busy) continue;
    if (Math.hypot(ped.x - p.x, ped.z - p.z) > 150) continue;
    if ((ped.crew || ped.boxer) && crewPed(world, ped, pdt)) continue;   // rival crews, fight-club boxers (sim/crews.js)
    if (ped.cop) { if (stepCopPed(world, ped, pdt)) arresting = true; continue; }
    if (ped.dizzyT > 0) {
      // seeing stars: a slow wobbly stagger
      ped.dizzyT -= pdt;
      const a = ped.yaw + Math.sin(world.t * 5 + ped.id) * 1.2;
      moveTo(world, ped, ped.x + Math.sin(a), ped.z + Math.cos(a), 0.7, pdt);
      if (ped.dizzyT <= 0 && ped.state !== 'fight') { ped.state = 'flee'; ped.fleeX = p.x; ped.fleeZ = p.z; ped.fleeT = 6; ped.fleeYaw = null; }
      continue;
    }
    if (ped.state !== 'fight') {
      for (const ev of scares) {
        if (Math.hypot(ev.x - ped.x, ev.z - ped.z) >= SCARE[ev.type]) continue;
        if (ped.tough && PROVOKE[ev.type] && !p.inVehicle && !p.dead && Math.hypot(p.x - ped.x, p.z - ped.z) < 25) {
          ped.state = 'fight'; ped.pose = null;
          if (world.rng() < 0.6) shout(world, ped, SHOUT.angry);
        } else scareOff(world, ped, ev);
        break;
      }
    }
    if (zips.length && ped.state !== 'fight' && dodge(world, ped, zips, pdt)) continue;
    ped.weave = (ped.state === 'walk' || ped.state === 'browse') ? weave(grid, ped) : 0;
    if (ped.state === 'walk') { if (ped.role === 'jog' || ped.role === 'stroll') stepPromenade(world, ped, pdt); else stepWalk(world, ped, pdt); }
    else if (ped.state === 'flee') stepFlee(world, ped, pdt);
    else if (ped.state === 'fight') { if (!gunFight(world, ped, pdt, moveTo)) stepFight(world, ped, pdt); }   // some toughs carry a pistol (copai.js)
    else if (ped.state === 'play') stepPlay(world, ped, pdt);
    else if ((ped.state === 'sit' || ped.state === 'vend' || ped.state === 'queue') && ped.seat) stepSeat(world, ped, pdt);
    else if (ped.state === 'browse') stepBrowse(world, ped, pdt);
    else if (ped.state === 'duck') { ped.duckT -= pdt; if (ped.duckT <= 0) ped.state = 'vend'; }
  }
  if (arresting && !p.dead) {
    world.bustT += dt;
    if (world.bustT >= BUST_TIME) world.busted = true;
  } else world.bustT = 0;
}
