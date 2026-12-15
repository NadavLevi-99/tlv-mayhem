// Guns with character: magazines and reloads, spread that blooms while you fire and move, recoil that kicks the
// aim up and settles back, damage that falls off with distance, and a real 3D bullet that can hit a head, a tyre,
// a car window, a wall, a lamp post, a flying chair or the sea. Also the aim assist (soft lock) maths.
import { buildingAt, coastAt, lineClear } from './map.js';
import { wrapAngle } from './geom.js';

// spread and recoil are angles in radians; full/end: damage is whole up to `full` metres and falls to minDmg at `end`
export const GUNS = {
  pistol: { mag: 12, reload: 1.1, hip: 0.02, aim: 0.004, bloom: 0.03, max: 0.1, recover: 0.3, move: 0.02, kick: 0.045, kickYaw: 0.012, full: 25, end: 60, minDmg: 0.5 },
  smg: { mag: 30, reload: 1.6, hip: 0.012, aim: 0.006, bloom: 0.005, max: 0.07, recover: 0.2, move: 0.015, kick: 0.016, kickYaw: 0.012, full: 15, end: 45, minDmg: 0.4 },
  minigun: { mag: Infinity, reload: 0, hip: 0.024, aim: 0.016, bloom: 0.002, max: 0.06, recover: 0.15, move: 0.01, kick: 0.007, kickYaw: 0.008, full: 20, end: 50, minDmg: 0.5 },
  shotgun: { mag: 6, reload: 2.2, hip: 0.05, aim: 0.035, bloom: 0, max: 0.05, recover: 0.2, move: 0, kick: 0.09, kickYaw: 0.02, full: 6, end: 18, minDmg: 0.3 },
  flame: { mag: Infinity, reload: 0, hip: 0, aim: 0, bloom: 0, max: 0, recover: 1, move: 0, kick: 0, kickYaw: 0, full: 9, end: 9, minDmg: 1 },
  rocket: { mag: 1, reload: 1.0, hip: 0, aim: 0, bloom: 0, max: 0, recover: 1, move: 0, kick: 0.08, kickYaw: 0, full: 99, end: 99, minDmg: 1 },
};
export const ZONE_MULT = { head: 2.5, body: 1, legs: 0.7 };
export const PED_R = 0.32, PED_H = 1.8, HEAD_Y = 1.45, LEGS_Y = 0.85;
export const EYE_Y = 1.45;   // where your bullets start, above the ground you stand on
export const RECOIL_BACK = 7;   // how fast the kick settles (per second, exponential)
export const REGEN = { wait: 6, rate: 4, upTo: 60 };   // out of fire this long, health creeps back up to this
// how tall each kind of vehicle is (its box for bullets)
const VEH_H = { car: 1.5, taxi: 1.5, police: 1.55, sherut: 2.1, bus: 3.1, moped: 1.3, scooter: 1.2, bicycle: 1.2, tank: 2.4 };
const isProtected = (ped) => !!(ped.safe || ped.protected || ped.kid || ped.soldier || ped.baby);

// rounds in the magazine (made lazily: a gun you pick up comes loaded)
export function magOf(p, w) {
  const g = GUNS[w];
  if (!g) return 0;
  if (!p.mag) p.mag = {};
  if (g.mag === Infinity) return p.weapons[w] || 0;
  if (p.mag[w] === undefined || p.mag[w] > (p.weapons[w] || 0)) p.mag[w] = Math.min(g.mag, p.weapons[w] || 0);
  return p.mag[w];
}

// damage share left at distance d
export function falloff(w, d) {
  const g = GUNS[w];
  if (!g || d <= g.full) return 1;
  if (d >= g.end) return g.minDmg;
  return 1 - (1 - g.minDmg) * ((d - g.full) / (g.end - g.full));
}

// how wide the next shot may stray (radians): the gun's base spread (hip or aimed), plus bloom, plus moving
export function spreadOf(p, w) {
  const g = GUNS[w];
  if (!g) return 0;
  const base = p.aiming ? g.aim : g.hip;
  const moving = p.inVehicle ? g.move * 1.5 : p.moving ? g.move * (p.aiming ? 0.6 : 1) : 0;
  return Math.min(g.max + g.hip, base + (p.bloom || 0) + moving);
}

// The recoil of one shot: the aim kicks up and sways side to side in a fixed pattern (so it can be learned),
// bloom grows. Aiming down the sights tames the kick.
export function applyRecoil(p, w) {
  const g = GUNS[w];
  if (!g) return;
  p.burst = (p.burst || 0) + 1;
  const k = p.aiming ? 0.6 : 1;
  p.recoilP = Math.min(0.35, (p.recoilP || 0) + g.kick * k);
  p.recoilY = (p.recoilY || 0) + g.kickYaw * k * Math.sin(p.burst * 1.3) * (p.burst > 3 ? 1.6 : 1);
  p.bloom = Math.min(g.max, (p.bloom || 0) + g.bloom);
}

export function settleRecoil(p, dt, firing) {
  const w = p.weapon, g = GUNS[w] || GUNS.pistol;
  const k = Math.exp(-RECOIL_BACK * dt);
  p.recoilP = (p.recoilP || 0) * k; p.recoilY = (p.recoilY || 0) * k;
  if (!firing) p.burst = 0;
  p.bloom = Math.max(0, (p.bloom || 0) - g.recover * dt * (firing ? 0.3 : 1));
}

// ---------- ray tests ----------
// a ray: origin o = [x, y, z], unit direction d = [x, y, z]. Each test returns the distance along it, or -1.
function rayCylinder(o, d, cx, cz, r, y0, y1) {
  const ox = o[0] - cx, oz = o[2] - cz;
  const a = d[0] * d[0] + d[2] * d[2];
  let t0, t1;
  if (a < 1e-9) {   // straight up or down
    if (ox * ox + oz * oz > r * r) return -1;
    t0 = -Infinity; t1 = Infinity;
  } else {
    const b = ox * d[0] + oz * d[2], c = ox * ox + oz * oz - r * r, disc = b * b - a * c;
    if (disc < 0) return -1;
    const s = Math.sqrt(disc);
    t0 = (-b - s) / a; t1 = (-b + s) / a;
  }
  // clip by the height range
  if (Math.abs(d[1]) < 1e-9) { if (o[1] < y0 || o[1] > y1) return -1; }
  else {
    let a0 = (y0 - o[1]) / d[1], a1 = (y1 - o[1]) / d[1];
    if (a0 > a1) { const q = a0; a0 = a1; a1 = q; }
    t0 = Math.max(t0, a0); t1 = Math.min(t1, a1);
  }
  if (t0 > t1 || t1 < 0) return -1;
  return Math.max(0, t0);
}
function raySphere(o, d, cx, cy, cz, r) {
  const ox = o[0] - cx, oy = o[1] - cy, oz = o[2] - cz;
  const b = ox * d[0] + oy * d[1] + oz * d[2], c = ox * ox + oy * oy + oz * oz - r * r, disc = b * b - c;
  if (disc < 0) return -1;
  const t = -b - Math.sqrt(disc);
  return t >= 0 ? t : (-b + Math.sqrt(disc) >= 0 ? 0 : -1);
}
// a box turned by yaw: half sizes hx (across), hz (along), from y0 to y1. Also gives the local hit point.
export function rayBox(o, d, cx, cz, yaw, hx, hz, y0, y1, out) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const ox = o[0] - cx, oz = o[2] - cz;
  // local x = model's +x (world (cos, -sin)), local z = forward (world (sin, cos))
  const lo = [ox * c - oz * s, o[1], ox * s + oz * c], ld = [d[0] * c - d[2] * s, d[1], d[0] * s + d[2] * c];
  const lo3 = [-hx, y0, -hz], hi3 = [hx, y1, hz];
  let tmin = -Infinity, tmax = Infinity, axis = 0;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(ld[i]) < 1e-9) { if (lo[i] < lo3[i] || lo[i] > hi3[i]) return -1; continue; }
    let ta = (lo3[i] - lo[i]) / ld[i], tb = (hi3[i] - lo[i]) / ld[i];
    if (ta > tb) { const q = ta; ta = tb; tb = q; }
    if (ta > tmin) { tmin = ta; axis = i; }
    if (tb < tmax) tmax = tb;
    if (tmin > tmax) return -1;
  }
  if (tmax < 0) return -1;
  const t = Math.max(0, tmin);
  if (out) { out.lx = lo[0] + ld[0] * t; out.ly = lo[1] + ld[1] * t; out.lz = lo[2] + ld[2] * t; out.axis = axis; }
  return t;
}

export const vehicleHeight = (v) => VEH_H[v.type] || 1.5;

// which part of a person a hit at height y (above their feet) lands on
export function pedZone(ped, y) {
  if (ped.lying || ped.air) return 'body';
  const h = y - (ped.y || 0);
  return h >= HEAD_Y ? 'head' : h < LEGS_Y ? 'legs' : 'body';
}
// which part of a vehicle a local hit point is: a tyre (with its index), a window, the fuel tank or the body.
// Tyre index i matches the model's wheel order: 0 front -x, 1 front +x, 2 rear -x, 3 rear +x (local x).
export function vehicleZone(v, lx, ly, lz) {
  const L = v.T.len, W = v.T.wid, H = vehicleHeight(v), y = ly - (v.y || 0);
  if (v.T.tank) return { zone: 'body' };
  const axle = L > 7 ? 1.6 : L > 3 ? 0.75 : 0.3;
  const wz = L / 2 - axle;
  if (y < 0.75 && Math.abs(Math.abs(lz) - wz) < 0.5 && Math.abs(lx) > W / 2 - 0.45) return { zone: 'tyre', i: (lz > 0 ? 0 : 2) + (lx > 0 ? 1 : 0) };
  if (y > H * 0.6) {
    const side = Math.abs(lz) / L > Math.abs(lx) / W ? (lz > 0 ? 0 : 1) : lx > 0 ? 3 : 2;   // 0 front, 1 rear, 2 -x side, 3 +x side
    return { zone: 'glass', side };
  }
  if (y < 0.7 && lz < -L / 4 && L > 3) return { zone: 'fuel' };
  return { zone: 'body' };
}

// Cast one bullet. Returns the first thing hit: { kind, ent, t, x, y, z, zone?, mat, nx?, nz? } or a miss at the end.
// kinds: ped, vehicle, heli, gas, furn (street furniture, debris.js), wall, ground, water, none
export function castRay(world, o, d, range, skipVehicle, furnRay) {
  let best = { kind: 'none', t: range }, tmp = {};
  const ox = o[0], oz = o[2];
  const near = (x, z, r) => Math.abs(x - ox) < range + r && Math.abs(z - oz) < range + r;
  for (const ped of world.peds) {
    if (isProtected(ped) || !near(ped.x, ped.z, 1)) continue;
    const y = ped.y || 0;
    const t = ped.lying || (ped.air && Math.abs(Math.sin(ped.rx || 0)) > 0.7) ? raySphere(o, d, ped.x, y + 0.3, ped.z, 0.55) : rayCylinder(o, d, ped.x, ped.z, PED_R, y, y + PED_H);
    if (t >= 0 && t < best.t) best = { kind: 'ped', ent: ped, t };
  }
  for (const v of world.vehicles) {
    if (v === skipVehicle || !near(v.x, v.z, v.T.len)) continue;
    const t = rayBox(o, d, v.x, v.z, v.yaw, v.T.wid / 2, v.T.len / 2, v.y || 0, (v.y || 0) + vehicleHeight(v), tmp);
    if (t >= 0 && t < best.t) best = { kind: 'vehicle', ent: v, t, lx: tmp.lx, ly: tmp.ly, lz: tmp.lz, axis: tmp.axis };
  }
  const h = world.heli;
  if (h) { const t = raySphere(o, d, h.x, h.y, h.z, 3.2); if (t >= 0 && t < best.t) best = { kind: 'heli', ent: h, t }; }
  for (const g of world.props) {
    if (!near(g.x, g.z, 1)) continue;
    const t = rayCylinder(o, d, g.x, g.z, 0.3, 0, 1.3);
    if (t >= 0 && t < best.t) best = { kind: 'gas', ent: g, t };
  }
  if (furnRay) { const f = furnRay(world, o, d, best.t); if (f && f.t < best.t) best = f; }
  // the ground (or the sea) below
  if (d[1] < -1e-4) {
    const t = -o[1] / d[1];
    if (t >= 0 && t < best.t) best = { kind: 'ground', t };
  }
  // walls: march along the ray, then close in on the face
  const step = 0.4, maxT = best.t;
  let prev = 0;
  for (let t = step; t < maxT + step; t += step) {
    const tt = Math.min(t, maxT), x = ox + d[0] * tt, y = o[1] + d[1] * tt, z = oz + d[2] * tt;
    const b = buildingAt(world.map, x, z);
    if (b && !b.stall && y < (b.h || 3) && y > -0.5 && !(b.tree && y > Math.min(b.h, 3.2))) {
      let lo = prev, hi = tt;
      for (let k = 0; k < 6; k++) { const m = (lo + hi) / 2; if (buildingAt(world.map, ox + d[0] * m, oz + d[2] * m)) hi = m; else lo = m; }
      const hx = ox + d[0] * hi, hz = oz + d[2] * hi;
      // the face we hit: the side of the footprint nearest the hit point
      const dx = hx - b.x, dz = hz - b.z, lx = dx * b.c - dz * b.s, lz = dx * b.s + dz * b.c;
      let nlx = 0, nlz = 0;
      if (b.w / 2 - Math.abs(lx) < b.d / 2 - Math.abs(lz)) nlx = Math.sign(lx) || 1; else nlz = Math.sign(lz) || 1;
      const nx = nlx * b.c + nlz * b.s, nz = -nlx * b.s + nlz * b.c;
      best = { kind: 'wall', ent: b, t: hi, nx, nz, mat: b.tree || b.stall ? 'wood' : b.style === 2 ? 'glass' : 'plaster' };
      break;
    }
    prev = tt;
    if (tt >= maxT) break;
  }
  best.x = ox + d[0] * best.t; best.y = o[1] + d[1] * best.t; best.z = oz + d[2] * best.t;
  if (best.kind === 'ground') {
    if (best.x < coastAt(world.map, best.z)) { best.kind = 'water'; best.mat = 'water'; }
    else best.mat = best.x < coastAt(world.map, best.z) + 62 ? 'sand' : 'dust';
  } else if (best.kind === 'ped') best.mat = 'flesh';
  else if (best.kind === 'vehicle' || best.kind === 'heli' || best.kind === 'gas') best.mat = 'metal';
  return best;
}

export const dirOf = (yaw, pitch) => [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];

// ---------- aim assist ----------
// The thing to help with: every target's centre line, measured as an angle away from where you aim.
// cone: the help reaches this far (radians), plus the target's own size seen from here.
// hip = true: the classic "nearest thing in front of you" lock (aims at the chest);
// otherwise the most centred target, aimed at the point of it nearest your crosshair (so headshots stay yours).
export function assistPick(world, o, yaw, pitch, cone, hip, skipVehicle, range = 60) {
  const p = world.player;
  let best = null, bestScore = Infinity;
  const consider = (ent, kind, x, z, y0, y1, size, extraCone = 0) => {
    const dx = x - o[0], dz = z - o[2], dh = Math.hypot(dx, dz);
    if (dh > range + size || dh < 0.3) return;
    const yawTo = Math.atan2(dx, dz), dyaw = Math.abs(wrapAngle(yawTo - yaw));
    // the height on the target nearest the aim line
    const aimY = Math.max(y0, Math.min(y1, o[1] + Math.tan(pitch) * dh));
    const chestY = hip ? (y0 + y1) / 2 + (kind === 'ped' ? 0.12 : 0) : aimY;
    const pitchTo = Math.atan2((hip ? chestY : aimY) - o[1], dh);
    const lim = cone + extraCone + (hip ? size : size * 0.35) / dh;
    if (hip) { if (dyaw > lim) return; }
    else if (Math.hypot(dyaw * Math.cos(pitch), pitchTo - pitch) > lim) return;
    if (!lineClear(world.map, o[0], o[2], x, z)) return;
    const score = hip ? dh : Math.hypot(dyaw * Math.cos(pitch), pitchTo - pitch) / lim + dh * 0.002;
    if (score < bestScore) { bestScore = score; best = { ent, kind, x, y: hip ? chestY : aimY, z, d: dh, yaw: yawTo, pitch: pitchTo }; }
  };
  for (const ped of world.peds) {
    if (ped.state === 'dead' || isProtected(ped)) continue;
    const y = ped.y || 0;
    if (ped.lying) consider(ped, 'ped', ped.x, ped.z, y + 0.15, y + 0.45, 0.6, hip ? 0.2 : 0);
    else consider(ped, 'ped', ped.x, ped.z, y + 0.2, y + 1.72, 1, hip ? 0.2 : 0);
  }
  for (const v of world.vehicles) if (!v.dead && v !== skipVehicle) consider(v, 'vehicle', v.x, v.z, (v.y || 0) + 0.3, (v.y || 0) + vehicleHeight(v) - 0.2, 1, hip ? 0.15 : 0);
  for (const g of world.props) consider(g, 'gas', g.x, g.z, 0.2, 1.1, 0.5, hip ? 0.12 : 0);
  if (!best && world.heli) {
    const h = world.heli, dx = h.x - o[0], dz = h.z - o[2], dh = Math.hypot(dx, dz);
    const yawTo = Math.atan2(dx, dz), pitchTo = Math.atan2(h.y - o[1], dh);
    const off = hip ? Math.abs(wrapAngle(yawTo - yaw)) : Math.hypot(wrapAngle(yawTo - yaw) * Math.cos(pitch), pitchTo - pitch);
    if (dh < range + 25 && off < (hip ? 0.35 : cone + 3.2 / Math.max(1, dh))) best = { ent: h, kind: 'heli', x: h.x, y: h.y, z: h.z, d: dh, yaw: yawTo, pitch: pitchTo };
  }
  void p;
  return best;
}

// how much slower the camera turns with the crosshair on a target (touch "sticky aim"); 1 = normal
export function aimSlow(onTarget, touch) { return onTarget ? (touch ? 0.45 : 0.7) : 1; }
