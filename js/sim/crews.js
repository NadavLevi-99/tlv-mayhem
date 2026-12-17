// Rival crews: the enemy you can fight that isn't the police. Five invented street crews, one per area, each with its
// own colour and style (clothes only; skin tones stay mixed like everywhere). They hang out in small groups round a
// parked car at real corners ("corners"), and a few of their cars drive about. They ignore you until you attack them
// (or a mission sends you against them); then they shoot back after a clear tell (ped.tellT), a car of three comes
// as backup after BACKUP_AFTER seconds, and when you are in a car they chase you and shoot from it (drive-bys).
// Wipe out a corner: cash, their guns, a health pack and respect; it fills up again later.
// Turf wars: two crews shooting it out in the street (startTurf); join a side or pick over what is left.
// Fields other modules may read: ped.crew (crew id), ped.hostile (shooting at you), ped.gun, ped.foe (turf war),
// v.crew, v.crewIn (people inside), v.crewMode ('park' | 'cruise' | 'backup' | 'chase' | 'flee' | 'race').
// Events: crewAngry {crew}, crewBackup {crew}, cornerCleared {crew, cash}, crewKill {crew, id}. Pure logic.
import { angleTo, turnTowards, wrapAngle } from './geom.js';
import { nearestRoad, randomRoadPointNear, lineClear, resolveCircle } from './map.js';
import { toXZ, zoneAt } from './plan.js';
import { emit, HEAT_LEVELS } from './score.js';
import { spawnPed, PED_CAP } from './ped.js';
import { CAPS } from './spawn.js';
import { heatLevel } from './score.js';
import { makeLook } from './folk.js';
import { spawnVehicle, damageVehicle, driveTo, initAi, laneTarget, advance, stepAi, VEHICLE_TYPES } from './vehicle.js';
import { damagePlayer, damagePed } from './combat.js';
import { ENEMY } from './copai.js';
import { stepBoxer } from './boxing.js';
import { stepRacer } from './racing.js';

export const CREWS = {
  graffiti: { en: 'Graffiti Kings', he: 'מלכי הגרפיטי', zone: 'florentin', color: 0xff7a1a, second: 0x1a1a1a, hat: 'beanie', top: 'big',
    spots: [[32.0566, 34.7700], [32.0556, 34.7724], [32.0577, 34.7676]] },
  hawks: { en: 'Harbour Hawks', he: 'נצי הנמל', zone: 'jaffa', color: 0x1fb5a8, second: 0xf2f2f2, hat: 'cap', top: 'tank',
    spots: [[32.0532, 34.7528], [32.0505, 34.7548], [32.0545, 34.7572]] },
  lions: { en: 'Market Lions', he: 'אריות השוק', zone: 'kerem', color: 0xc8262b, second: 0xf2f2f2, hat: 'capBack', top: 'jacket',
    spots: [[32.0692, 34.7700], [32.0672, 34.7658], [32.0657, 34.7716]] },
  pool: { en: 'Pool Club', he: 'מועדון הבריכה', zone: 'north', color: 0x7b3fc4, second: 0xf4efe4, hat: null, top: 'polo',
    spots: [[32.0905, 34.7780], [32.0925, 34.7745], [32.0893, 34.7812]] },
  towers: { en: 'Glass Tower Crew', he: 'חבורת המגדלים', zone: 'towers', color: 0xf2c417, second: 0x1c1f26, hat: 'cap', top: 'jacket',
    spots: [[32.0745, 34.7912], [32.0703, 34.7880], [32.0772, 34.7888]] },
};
export const CREW_IDS = Object.keys(CREWS);
export const CAP = { peds: 18, cars: 4, corners: 3, cruisers: 2 };
export const NEAR = 200, FAR = 290;         // a corner fills up when you come this close, empties when you are this far
export const BACKUP_AFTER = 15;             // seconds into a fight before a car of three arrives
export const CORNER_BACK = 300;             // a wiped-out corner is back after this long
export const GUN = { range: 26, tell: 0.75, burst: 2, gap: 0.22, dmg: 7, hit: 0.4, carDmg: 6 };
export const TURF_GUN = { tell: 0.8, dmg: 16, hit: 0.32 };
const KILL_HEAT = 2;                        // heat a crew fight may add (it is between you and them: the police stay out of it)

// ---------- state ----------
export function crewsOf(world) {
  if (!world.crews) world.crews = { corners: null, cruiseT: 8, fight: null, calmT: 0, kills: 0, seen: new Set() };
  const C = world.crews;
  if (!C.corners) C.corners = makeCorners(world);
  return C;
}
// the corners: at the real spots on the real map; on a small test map, spread along the roads
function makeCorners(world) {
  const map = world.map, out = [];
  CREW_IDS.forEach((id, ci) => {
    CREWS[id].spots.forEach((s, si) => {
      let x, z;
      if (map.origin) [x, z] = toXZ(map, s[0], s[1]);
      else {
        const r = map.roads[(ci + si) % map.roads.length], k = ((ci * 3 + si) * 0.173 + 0.1) % 1, n = r.pts.length - 1, i = Math.min(n - 1, Math.floor(k * n)), f = k * n - i;
        x = r.pts[i][0] + (r.pts[i + 1][0] - r.pts[i][0]) * f; z = r.pts[i][1] + (r.pts[i + 1][1] - r.pts[i][1]) * f;
      }
      const c = cornerAt(world, id, x, z);
      if (c) { c.id = `${id}${si}`; c.ambient = !!map.origin; out.push(c); }
    });
  });
  return out;
}
function cornerAt(world, crew, x, z) {
  const n = nearestRoad(world.map, x, z);
  if (!n) return null;
  return { id: crew, crew, x: n.x, z: n.z, dir: n.dir, w: n.road.width || 8, market: !!n.road.noCars, state: 'idle', members: [], car: null, backAt: 0, backupT: 0, wave: 0 };
}
// a corner put somewhere on purpose (missions, tests)
export function addCorner(world, crew, x, z, opts = {}) {
  const C = crewsOf(world), c = cornerAt(world, crew, x, z);
  if (!c) return null;
  c.id = opts.id || `${crew}-m${world.nextId++}`;
  c.mission = !!opts.mission;
  makeRoom(world, (opts.n || 3) + 2);
  C.corners.push(c);
  populate(world, c, opts.n || 3);
  return c;
}
export function removeCorner(world, c) {
  const C = crewsOf(world);
  depopulate(world, c, true);
  C.corners = C.corners.filter((q) => q !== c);
}

// ---------- people ----------
// a mission needs n people now: the farthest ordinary passers-by make way (never police, crews or protected people)
export function makeRoom(world, n) {
  const p = world.player, over = world.peds.length + n - (PED_CAP - 5);
  if (over <= 0) return;
  const d = (q) => Math.hypot(q.x - p.x, q.z - p.z) + (q.state === 'dead' ? 1e4 : 0);
  const out = new Set(world.peds.filter((q) => !q.life && !q.cop && !q.crew && !q.boxer && !q.safe && q.state !== 'fight').sort((a, b) => d(b) - d(a)).slice(0, over));
  world.peds = world.peds.filter((q) => !out.has(q));
}
// what a crew member wears: the crew's colour on top or on the cap, the rest dark; the person under it is anyone
export function crewLook(id, crew) {
  const K = CREWS[crew] || CREWS.graffiti;
  const L = makeLook(id, 'tough');
  const u = (k) => { const v = Math.sin(id * 91.7 + k * 13.1) * 43758.5453; return v - Math.floor(v); };
  if (u(1) < 0.22) { L.female = true; L.beard = null; L.hair = { kind: u(2) < 0.5 ? 'pony' : 'long', c: L.hair.c }; L.tall *= 0.95; }
  L.topKind = K.top === 'big' ? 'big' : K.top === 'tank' ? 'tank' : K.top === 'jacket' ? 'jacket' : 'tee';
  L.top = u(3) < 0.7 ? K.color : K.second; L.sleeve = L.topKind === 'jacket' ? K.color : L.top; L.long = K.top === 'jacket';
  if (K.top === 'polo') L.collar = K.second;
  L.pants = K.top === 'polo' ? 0xe9dfc9 : 0x1f2128; L.legs = K.top === 'polo' && u(4) < 0.6 ? 'shorts' : 'long';
  L.hat = K.hat; L.hatC = K.hat ? (L.top === K.color ? K.second : K.color) : 0;
  if (K.hat === 'cap' && u(5) < 0.3) L.hat = 'capBack';
  L.carry = [];
  return L;
}
export function spawnMember(world, crew, x, z, opts = {}) {
  if (opts.hostile || opts.group || opts.foe) makeRoom(world, 1);
  if (world.peds.length >= PED_CAP - 4) return null;
  const q = spawnPed(world, x, z, { style: 'tough', noTough: true });
  Object.assign(q, {
    crew, life: 'crew', tough: true, gun: true, arm: null, phone: false, wantsDog: false, hostile: !!opts.hostile, group: opts.group || null,
    hp: opts.hp || ENEMY.hp, hp0: opts.hp || ENEMY.hp, state: opts.hostile ? 'fight' : 'crew', pose: null, seat: null, look: crewLook(q.id, crew),
    home: { x, z, yaw: opts.yaw ?? 0 }, boss: !!opts.boss, foe: opts.foe || null,
  });
  if (opts.boss) { q.weapon = 'shotgun'; q.look.glasses = 'sun'; q.look.wide *= 1.1; q.look.tall *= 1.04; }
  return q;
}

function populate(world, c, n = 3) {
  const C = crewsOf(world), K = CREWS[c.crew];
  if (world.peds.length > PED_CAP - 8) return false;
  const off = c.w / 2 - 1.3, cx = Math.cos(c.dir), sz = -Math.sin(c.dir), fx = Math.sin(c.dir), fz = Math.cos(c.dir);
  if (c.mission) makeCarRoom(world, 1);
  if (crewCars(world).length < CAP.cars + 1 && world.vehicles.length < CAPS.vehicles - (c.mission ? 1 : 4)) {
    const v = crewCar(world, c.crew, c.x + cx * off, c.z + sz * off, c.dir, 'park');
    if (v) { c.car = v.id; v.corner = c.id; }
  }
  for (let i = 0; i < n; i++) {
    const along = (i - (n - 1) / 2) * 1.6, side = off + 2.3 + (i % 2) * 0.6;
    const r = resolveCircle(world.map, c.x + cx * side + fx * along, c.z + sz * side + fz * along, 0.35);
    const yaw = angleTo(r.x, r.z, c.x + cx * off, c.z + sz * off) + (i % 2 ? 0.5 : -0.5);
    const q = spawnMember(world, c.crew, r.x, r.z, { group: c.id, yaw });
    if (q) { q.yaw = yaw; c.members.push(q.id); }
  }
  void K; void C;
  return true;
}
// room for a mission's cars: the farthest empty or ordinary traffic cars go
export function makeCarRoom(world, n) {
  const p = world.player, over = world.vehicles.length + n - (CAPS.vehicles - 1);
  if (over <= 0) return;
  const d = (v) => Math.hypot(v.x - p.x, v.z - p.z) + (v.dead ? 1e4 : 0);
  const out = new Set(world.vehicles.filter((v) => v !== p.inVehicle && (v.driver === 'ai' || v.driver === null) && !v.crew && !v.wanted && d(v) > 40).sort((a, b) => d(b) - d(a)).slice(0, over));
  world.vehicles = world.vehicles.filter((v) => !out.has(v));
}
function depopulate(world, c, all = false) {
  const p = world.player;
  const ids = new Set(c.members);
  world.peds = world.peds.filter((q) => !(ids.has(q.id) && (all || q.state !== 'dead')));
  if (c.car != null) {
    const v = world.vehicles.find((q) => q.id === c.car);
    if (v && v !== p.inVehicle && v.driver !== 'player' && (all || !v.dead)) world.vehicles = world.vehicles.filter((q) => q !== v);
  }
  c.members = []; c.car = null; c.state = c.state === 'cleared' ? 'cleared' : 'idle';
}

// ---------- cars ----------
export const crewCars = (world) => world.vehicles.filter((v) => v.crew && !v.dead);
export function crewCar(world, crew, x, z, yaw, mode = 'cruise', inside = 0) {
  const K = CREWS[crew] || CREWS.graffiti;
  if (mode !== 'cruise' && mode !== 'park') makeCarRoom(world, 1);
  const v = spawnVehicle(world, 'car', x, z, yaw, mode === 'park' ? null : 'crew');
  v.shape = ['coupe', 'saloon', 'luxsuv', 'sedan'][(v.id + CREW_IDS.indexOf(crew)) % 4];
  v.T = { ...VEHICLE_TYPES.car, hp: VEHICLE_TYPES.car.hp * 1.2 };
  v.hp = v.T.hp;
  v.ownPaint = K.color; v.crew = crew; v.crewMode = mode; v.crewIn = inside; v.hp0 = v.hp;
  return v;
}
// people out of a crew car (a backup arriving, a car on fire): hostile if the car was after you
function unload(world, v, hostile) {
  const n = v.crewIn || 0;
  v.crewIn = 0;
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = v.yaw + Math.PI / 2 * (i % 2 ? 1 : -1), r = resolveCircle(world.map, v.x + Math.sin(a) * 2 + Math.sin(v.yaw) * (i - 1), v.z + Math.cos(a) * 2 + Math.cos(v.yaw) * (i - 1), 0.35);
    const q = spawnMember(world, v.crew, r.x, r.z, { hostile, group: v.group || null });
    if (q) { q.fromCar = v.id; out.push(q); }
  }
  return out;
}

// a point some way along a route, and the piece of the route it is on
export function pathAhead(path, i, x, z, look) {
  // move i forward while the next point is nearer
  let k = Math.max(0, Math.min(i, path.length - 2));
  for (let n = 0; n < 6 && k < path.length - 2; n++) {
    const [ax, az] = path[k], [bx, bz] = path[k + 1];
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1, t = ((x - ax) * dx + (z - az) * dz) / l2;
    if (t > 1) k++; else break;
  }
  let rem = look, px = x, pz = z, j = k + 1;
  while (j < path.length) {
    const d = Math.hypot(path[j][0] - px, path[j][1] - pz);
    if (d >= rem) { const f = rem / d; return { i: k, x: px + (path[j][0] - px) * f, z: pz + (path[j][1] - pz) * f, turn: turnAt(path, j) }; }
    rem -= d; px = path[j][0]; pz = path[j][1]; j++;
  }
  const L = path[path.length - 1];
  return { i: k, x: L[0], z: L[1], turn: 0, end: true };
}
function turnAt(path, j) {
  if (j <= 0 || j >= path.length - 1) return 0;
  const a = angleTo(path[j - 1][0], path[j - 1][1], path[j][0], path[j][1]), b = angleTo(path[j][0], path[j][1], path[j + 1][0], path[j + 1][1]);
  return Math.abs(wrapAngle(b - a));
}

// along the streets towards a goal (picks the road piece that points most its way at each junction)
function roadDrive(world, v, goal, want, dt, cap = 22) {
  let a = v.ai;
  if (!a || a.direct || !v.aiGoal || Math.hypot(v.aiGoal.x - goal.x, v.aiGoal.z - goal.z) > 30) { a = initAi(world, v, goal); v.aiGoal = { x: goal.x, z: goal.z }; }
  if (!a) return;
  const [tx, tz] = laneTarget(a);
  if (Math.hypot(tx - v.x, tz - v.z) < 5) {
    const node = a.road.pts[a.i], w = angleTo(node[0], node[1], goal.x, goal.z);
    advance(world, a, (o) => { const q = o.road.pts[o.i]; return Math.abs(wrapAngle(angleTo(node[0], node[1], q[0], q[1]) - w)); });
  }
  driveTo(v, tx, tz, want * (blocked(world, v) ? 0 : 1), dt, 3, true, cap);
}
// something right in front: ease off (crew drivers are rough, not blind)
export function blocked(world, v, reach = 7) {
  const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw);
  for (const o of world.vehicles) {
    if (o === v || o.dead) continue;
    const dx = o.x - v.x, dz = o.z - v.z;
    if (Math.abs(dx) > 14 || Math.abs(dz) > 14) continue;
    const ahead = dx * fx + dz * fz;
    if (ahead > 0 && ahead < v.T.len / 2 + o.T.len / 2 + reach && Math.abs(dx * fz - dz * fx) < 2) return o;
  }
  return null;
}
function unstick(world, v, dt, goal) {
  const p = world.player;
  if (Math.abs(v.speed) < 1) v.stuckT = (v.stuckT || 0) + dt; else v.stuckT = 0;
  if (v.stuckT > 3) {
    v.stuckT = 0;
    const far = Math.hypot(v.x - p.x, v.z - p.z) > 45 || !lineClear(world.map, v.x, v.z, p.x, p.z);
    if (far) { const n = nearestRoad(world.map, v.x, v.z); if (n) { v.x = n.x; v.z = n.z; v.yaw = goal ? angleTo(v.x, v.z, goal.x, goal.z) : n.dir; v.ai = null; v.slip = 0; } }
    else v.speed = -4;   // back up a little and try again
  }
}

// the computer driving a crew car (called from sim/vehicle.js for driver 'crew')
export function stepCrewCar(world, v, dt) {
  const p = world.player, pv = p.inVehicle;
  if (v.race) return stepRacer(world, v, dt);
  const mode = v.crewMode;
  if (mode === 'cruise') stepAi(world, v, dt);   // like everyone else: lanes, lights, people in the way
  else if (mode === 'flee') {
    // running for the hideout along a route (sim/actions.js takedown)
    if (!v.path) return;
    const t = pathAhead(v.path, v.pathI || 0, v.x, v.z, 9 + Math.abs(v.speed) * 0.5);
    v.pathI = t.i;
    const want = (v.fleeSpeed || 17) * (t.turn > 0.8 ? 0.55 : 1) * (blocked(world, v, 4) ? 0.3 : 1);
    driveTo(v, t.x, t.z, want, dt, 3, true, 30);
    unstick(world, v, dt, t);
    // the passengers shoot back at a car on their tail
    if (v.hostile && v.crewIn > 0 && pv && Math.hypot(p.x - v.x, p.z - v.z) < 22) gunner(world, v, p, GUN.carDmg * 0.7, 0.3);
  } else if (mode === 'backup' || mode === 'chase') {
    const goal = v.target || p, d = Math.hypot(goal.x - v.x, goal.z - v.z);
    const seen = d < 60 && lineClear(world.map, v.x, v.z, goal.x, goal.z);
    if (!pv && Math.hypot(p.x - v.x, p.z - v.z) < 16) {
      // you are on foot close by: stop and pile out
      v.speed *= Math.max(0, 1 - 5 * dt);
      if (Math.abs(v.speed) < 2) { unload(world, v, true); v.crewMode = 'park'; v.driver = null; }
      return;
    }
    if (pv && v.crewMode === 'backup') v.crewMode = 'chase';
    if (seen) {
      // drive at you (in a car: alongside you, for the passengers' shots)
      let tx = goal.x, tz = goal.z, want = 22;
      if (pv) { const sx = Math.sin(pv.yaw), cz = Math.cos(pv.yaw); tx = pv.x - sx * 6 + cz * 3; tz = pv.z - cz * 6 - sx * 3; want = Math.max(8, Math.abs(pv.speed) + (d > 14 ? 6 : 0)); }
      driveTo(v, tx, tz, want, dt, 3, true, 30);
    } else roadDrive(world, v, goal, 20, dt, 30);
    unstick(world, v, dt, goal);
    // drive-by: the passengers lean out and fire (with a tell first)
    if (pv && v.crewIn > 0 && d < 24 && seen) gunner(world, v, p, GUN.carDmg, 0.38);
    else if (v.tellT && world.t > v.tellT + 0.6) v.tellT = null;
  } else v.speed *= Math.max(0, 1 - 3 * dt);
}

// ---------- guns ----------
// tell, then a short burst at the target (the player, or a ped in a turf war). s: a ped or a car.
function gunner(world, s, target, dmg, hit, cfg = GUN) {
  const t = world.t;
  if (!s.tellT) {
    if (t < (s.nextBurst || 0)) return;
    s.tellT = t + cfg.tell; s.tellFrom = t; s.shotsLeft = cfg.burst;
    emit(world, 'copaim', s.x, s.z, s.T ? { vid: s.id, until: s.tellT } : { id: s.id, until: s.tellT });
    return;
  }
  if (t < s.tellT || t < (s.nextShot || 0)) return;
  s.swingT = t;
  s.yaw = s.T ? s.yaw : angleTo(s.x, s.z, target.x, target.z);
  shoot(world, s, target, dmg, hit);
  s.nextShot = t + cfg.gap;
  if (--s.shotsLeft <= 0) { s.tellT = null; s.nextBurst = t + 1.4 + world.rng() * 1.2; }
}
function shoot(world, s, target, dmg, hit) {
  const p = world.player, isP = target === p;
  const d = Math.hypot(target.x - s.x, target.z - s.z);
  const move = isP ? (p.inVehicle ? Math.min(0.25, Math.abs(p.inVehicle.speed) * 0.01) : p.moving ? 0.12 : 0) : 0;
  const ok = lineClear(world.map, s.x, s.z, target.x, target.z) && world.rng() < Math.max(0.08, hit - move - d / 100);
  const ox = ok ? 0 : (world.rng() - 0.5) * 3, oz = ok ? 0 : (world.rng() - 0.5) * 3;
  world.shots.push({ ax: s.x, ay: 1.4, az: s.z, bx: target.x + ox, by: ok ? 1.2 : 0.5 + world.rng(), bz: target.z + oz, t: world.t, enemy: true });
  emit(world, 'copshot', s.x, s.z, { by: s.id, crew: true });
  if (!ok) { if (isP) emit(world, 'whiz', p.x + ox * 0.3, p.z + oz * 0.3); return; }
  if (isP) { s.firedAtT = world.t; if (p.inVehicle) damageVehicle(world, p.inVehicle, dmg, false); else damagePlayer(world, dmg, s.x, s.z, 'crew'); }
  else { target.crewHitT = world.t; damagePed(world, target, dmg, false, s.x, s.z); }
}
function walk(world, q, tx, tz, speed, dt) {
  const a = angleTo(q.x, q.z, tx, tz);
  q.yaw = turnTowards(q.yaw, a, 8 * dt);
  const r = resolveCircle(world.map, q.x + Math.sin(a) * speed * dt, q.z + Math.cos(a) * speed * dt, 0.35);
  q.x = r.x; q.z = r.z; q.moving = true; q.walkPhase = (q.walkPhase || 0) + speed * dt * 1.8;
}

// one crew member (called from sim/ped.js before its own logic; true = handled here)
export function crewPed(world, ped, dt) {
  if (ped.boxer) return stepBoxer(world, ped, dt);
  const p = world.player;
  ped.moving = false;
  if (ped.hostile) {
    if (p.dead) { ped.state = 'crew'; ped.tellT = null; return true; }
    if (ped.state !== 'fight') { ped.state = 'fight'; ped.tellT = null; ped.tac = null; }
    return false;   // sim/ped.js + sim/copai.js gunFight: cover, tells, fair fire, shooting at your car too
  }
  if (ped.ally) return stepAlly(world, ped, dt);
  if (ped.foe) return turfPed(world, ped, dt);
  // calm: standing about by the car, chatting, glancing round
  ped.state = 'crew'; ped.tellT = null;
  const h = ped.home;
  if (h) {
    if (Math.hypot(h.x - ped.x, h.z - ped.z) > 0.8) walk(world, ped, h.x, h.z, 1.6, dt);
    else ped.yaw = turnTowards(ped.yaw, h.yaw + Math.sin(world.t * 0.3 + ped.id) * 0.6, 1.5 * dt);
  }
  return true;
}
// friends of yours walking or running somewhere (sim/actions.js getaway): q.runTo, q.runSpeed
export function stepAlly(world, q, dt) {
  q.state = 'crew'; q.moving = false;
  const t = q.runTo;
  if (!t) return true;
  const d = Math.hypot(t.x - q.x, t.z - q.z);
  if (d < 0.5) return true;
  walk(world, q, t.x, t.z, Math.min(d / Math.max(dt, 1e-3), q.runSpeed || 2), dt);
  return true;
}
// a turf war: shoot the other crew (until you give them a reason to shoot you instead)
function turfPed(world, ped, dt) {
  ped.state = 'crew';
  let best = null, bd = 45;
  for (const q of world.peds) {
    if (q.state === 'dead' || q.crew !== ped.foe || !q.foe) continue;
    const d = Math.hypot(q.x - ped.x, q.z - ped.z);
    if (d < bd) { bd = d; best = q; }
  }
  if (!best) { ped.tellT = null; return true; }
  if (bd > 24) walk(world, ped, best.x, best.z, 3.5, dt);
  else {
    // a little sidestep while lining up
    const a = angleTo(ped.x, ped.z, best.x, best.z) + (ped.id % 2 ? 1.57 : -1.57) * Math.sign(Math.sin(world.t * 0.7 + ped.id));
    walk(world, ped, ped.x + Math.sin(a), ped.z + Math.cos(a), 1.2, dt);
    ped.yaw = angleTo(ped.x, ped.z, best.x, best.z);
    gunner(world, ped, best, TURF_GUN.dmg, TURF_GUN.hit, { ...GUN, tell: TURF_GUN.tell });
  }
  return true;
}
// two crews shooting it out across a street: n each, `gap` metres apart. Returns { a: [peds], b: [peds] }
export function startTurf(world, crewA, crewB, x, z, n = 3, gap = 22) {
  const r = nearestRoad(world.map, x, z), dir = r ? r.dir : 0, fx = Math.sin(dir), fz = Math.cos(dir);
  const cx = r ? r.x : x, cz = r ? r.z : z, out = { a: [], b: [] };
  for (const [side, crew, foe, list] of [[-1, crewA, crewB, out.a], [1, crewB, crewA, out.b]]) {
    for (let i = 0; i < n; i++) {
      const lat = (i - (n - 1) / 2) * 2.6, s = resolveCircle(world.map, cx + fx * side * gap / 2 + Math.cos(dir) * lat, cz + fz * side * gap / 2 - Math.sin(dir) * lat, 0.35);
      const q = spawnMember(world, crew, s.x, s.z, { foe, group: 'turf-' + crew });
      if (q) { q.yaw = angleTo(q.x, q.z, cx, cz); list.push(q); }
    }
  }
  return out;
}

// ---------- making them angry ----------
const LOUD = { shot: 18, shotgun: 20, flame: 12, explosion: 22, rocket: 14 };
export function provoke(world, ped) {
  const C = crewsOf(world);
  const group = ped.group;
  let n = 0;
  for (const q of world.peds) {
    if (q.state === 'dead' || !q.crew || q.hostile) continue;
    if (q === ped || (group && q.group === group) || (!group && q.crew === ped.crew && Math.hypot(q.x - ped.x, q.z - ped.z) < 30)) {
      q.hostile = true; q.foe = null; q.state = 'fight'; q.tac = null; n++;
    }
  }
  const c = C.corners.find((k) => k.id === group);
  if (c && c.state !== 'fight') { c.state = 'fight'; c.backupT = world.t + BACKUP_AFTER; }
  if (!C.fight) C.fight = { since: world.t, heat0: C.heatSeen ?? world.heat };
  if (n) emit(world, 'crewAngry', ped.x, ped.z, { crew: ped.crew, id: ped.id });
  return n;
}
function provocations(world) {
  const p = world.player;
  for (const q of world.peds) {
    if (!q.crew || q.hostile || q.state === 'dead' || q.boxer || q.ally) continue;
    // hurt, and not by another crew's bullet this very step: that was you
    const prev = q.lastHp ?? q.hp0 ?? q.hp;
    q.lastHp = q.hp;
    if (q.hp < prev - 0.01 && q.crewHitT !== world.t) { provoke(world, q); continue; }
    if (q.foe) continue;   // a turf war is loud anyway: only being hit counts
    for (const e of world.events) {
      const r = LOUD[e.type];
      if (r && (e.type !== 'shot' || e.mine) && Math.hypot(e.x - q.x, e.z - q.z) < r && Math.hypot(p.x - q.x, p.z - q.z) < 40) { provoke(world, q); break; }
    }
  }
  // their cars: shot at or rammed by you
  for (const v of world.vehicles) {
    if (!v.crew || v.dead || v.hostile || v.race) continue;
    // a real attack (a quarter of the car gone), not a bump in traffic or during a police chase
    if (v.byPlayer && v.hp < (v.hp0 || v.hp) * 0.75 && (heatLevel(world) === 0 || v.group)) {
      v.hostile = true;
      if (v.driver === 'crew' && v.crewIn > 0) { v.crewMode = 'chase'; if (!crewsOf(world).fight) crewsOf(world).fight = { since: world.t, heat0: crewsOf(world).heatSeen ?? world.heat }; emit(world, 'crewAngry', v.x, v.z, { crew: v.crew }); }
      else if (v.corner) { const q = world.peds.find((e) => e.group === v.corner && e.state !== 'dead'); if (q) provoke(world, q); }
    }
  }
}

// called by sim/world.js just before the police look at the heat: a crew fight (or a crew member you just took
// down) stays between you and them
export function capCrewHeat(world) {
  const C = world.crews;
  if (!C || (world.action && world.action.police)) return;
  if (!C.fight) {
    let fresh = false;
    for (const q of world.peds) if (q.crew && !q.ally && !q.boxer && (q.hostile || (q.state === 'dead' && !C.seen.has(q.id)))) { fresh = true; break; }
    if (!fresh) return;
    C.fight = { since: world.t, heat0: C.heatSeen ?? 0 };
  }
  world.heat = Math.min(world.heat, Math.max(C.fight.heat0 + KILL_HEAT, HEAT_LEVELS[1] - 1));
}

// ---------- every step ----------
export function stepCrews(world, dt) {
  const C = crewsOf(world), p = world.player;
  provocations(world);
  // dead crew: count, a health pack now and then
  for (const q of world.peds) {
    if (!q.crew || q.ally || q.state !== 'dead' || C.seen.has(q.id)) continue;
    C.seen.add(q.id);
    const byYou = !(q.crewHitT !== undefined && world.t - q.crewHitT < 0.25);   // (not another crew's bullet: you, or something you did)
    if (byYou) { C.kills++; emit(world, 'crewKill', q.x, q.z, { crew: q.crew, id: q.id, boss: q.boss }); if (!C.fight) C.fight = { since: world.t, heat0: C.heatSeen ?? 0 }; }
    if (q.boss || world.rng() < 0.3) world.pickups.push({ id: world.nextId++, kind: 'health', x: q.x + 0.6, z: q.z, born: world.t });
    if (q.foe && !byYou) world.pickups.push({ id: world.nextId++, kind: 'cash', x: q.x, z: q.z, amount: 40 + Math.floor(world.rng() * 60), born: world.t });
  }
  if (C.seen.size > 400) C.seen = new Set([...C.seen].slice(-200));
  // corners: fill up near you, empty far away, backup, wiped out
  let active = C.corners.filter((c) => c.members.length).length;
  for (const c of C.corners) {
    const d = Math.hypot(c.x - p.x, c.z - p.z);
    if (c.state === 'cleared' && world.t >= c.backAt && d > NEAR && !c.mission) c.state = 'idle';
    if (!c.members.length && c.state === 'idle' && c.ambient && !c.market && world.peds.length < PED_CAP - 30 && heatLevel(world) < 2 && d < NEAR && world.t >= c.backAt && active < CAP.corners && !world.box) { if (populate(world, c, 2 + ((c.id.length + Math.floor(world.t / 300)) % 3))) active++; }
    else if (c.members.length && d > FAR && c.state !== 'fight' && !c.mission) depopulate(world, c);
    if (!c.members.length) continue;
    const alive = c.members.map((id) => world.peds.find((q) => q.id === id)).filter((q) => q && q.state !== 'dead');
    if (c.state === 'fight') {
      if (!alive.length && !c.hold) {
        c.state = 'cleared'; c.backAt = world.t + CORNER_BACK;
        const cash = 150 + Math.floor(world.rng() * 150);
        world.pickups.push({ id: world.nextId++, kind: 'cash', x: c.x, z: c.z, amount: cash, born: world.t });
        world.pickups.push({ id: world.nextId++, kind: world.rng() < 0.5 ? 'shotgun' : 'smg', x: c.x + 1.5, z: c.z, born: world.t });
        world.pickups.push({ id: world.nextId++, kind: 'health', x: c.x - 1.5, z: c.z, born: world.t });
        emit(world, 'cornerCleared', c.x, c.z, { crew: c.crew, cash, id: c.id });
        c.members = [];
      } else if (c.backupT && world.t >= c.backupT && !c.noBackup) {
        c.backupT = 0;
        sendBackup(world, c.crew, c.id);
      } else if (d > FAR + 60 && !c.mission) { depopulate(world, c); c.state = 'idle'; }
    }
  }
  // cars: a couple cruising about in the crews' own areas; far ones go away; burning ones spill their people
  const cars = crewCars(world);
  for (const v of world.vehicles) {
    if (!v.crew) continue;
    if ((v.burning || v.dead) && v.crewIn > 0) unload(world, v, !!(v.hostile || v.byPlayer));
    else if (v.crewIn > 0 && v.driver !== 'crew' && v.driver !== null) unload(world, v, true);   // you took it from them
  }
  const zone = world.map.origin ? zoneAt(world.map, p.x, p.z) : null;
  C.cruiseT -= dt;
  if (C.cruiseT <= 0) {
    C.cruiseT = 6;
    world.vehicles = world.vehicles.filter((v) => !(v.crew && v.crewMode === 'cruise' && !v.hostile && v !== p.inVehicle && Math.hypot(v.x - p.x, v.z - p.z) > 260));
    const home = zone === 'kerem' ? null : CREW_IDS.find((id) => CREWS[id].zone === zone);   // (no crew cars weaving through the market crowds)
    const cruising = cars.filter((v) => v.crewMode === 'cruise').length;
    if (home && cruising < CAP.cruisers && cars.length < CAP.cars && world.vehicles.length < CAPS.vehicles - 5 && heatLevel(world) < 2 && world.autoSpawn && !p.dead) {
      const s = randomRoadPointNear(world.map, p.x, p.z, 120, 200, world.rng);
      if (s && !s.road.noCars && Math.hypot(s.x - p.x, s.z - p.z) > 100) crewCar(world, home, s.x, s.z, s.dir, 'cruise', 2);
    }
  }
  // the fight: the police keep out of it, and it ends when nobody is left after you
  const hostiles = world.peds.some((q) => q.crew && q.hostile && q.state !== 'dead' && Math.hypot(q.x - p.x, q.z - p.z) < 150)
    || world.vehicles.some((v) => v.crew && v.hostile && !v.dead && v.crewIn > 0 && Math.hypot(v.x - p.x, v.z - p.z) < 150);
  if (C.fight) {
    capCrewHeat(world);
    C.calmT = hostiles ? 0 : C.calmT + dt;
    if (C.calmT > 3 || p.dead) { C.fight = null; C.calmT = 0; if (p.dead) calmAll(world); }
  }
  if (!C.fight) C.heatSeen = world.heat;   // (the heat before a fight starts: what it may not go above)
}
// you went down: everyone goes back to what they were doing
export function calmAll(world) {
  for (const q of world.peds) if (q.crew && q.hostile && q.state !== 'dead') { q.hostile = false; q.state = 'crew'; q.tellT = null; }
  for (const v of world.vehicles) if (v.crew && v.hostile) { v.hostile = false; if (v.crewMode === 'chase') v.crewMode = 'cruise'; }
  for (const c of crewsOf(world).corners) if (c.state === 'fight') { c.state = 'idle'; c.backupT = 0; }
}
// a car of three, coming from somewhere out of sight
export function sendBackup(world, crew, group, n = 3) {
  const p = world.player;
  makeCarRoom(world, 1);
  if (crewCars(world).length >= CAP.cars + 1) return null;
  let s = null;
  for (let k = 0; k < 12 && !s; k++) { const r = randomRoadPointNear(world.map, p.x, p.z, 70, 120, world.rng); if (r && Math.hypot(r.x - p.x, r.z - p.z) > 60) s = r; }
  if (!s) return null;
  const v = crewCar(world, crew, s.x, s.z, angleTo(s.x, s.z, p.x, p.z), 'backup', n);
  v.hostile = true; v.group = group;
  emit(world, 'crewBackup', v.x, v.z, { crew, id: v.id });
  return v;
}
