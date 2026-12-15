// Traffic lights at the real signalled junctions (from OpenStreetMap). Every junction runs its own
// fixed cycle, worked out from the clock alone (no state), so the renderer shows exactly what the cars obey.
// Two directions take turns: the one along the junction's "axis" and the one across it.
import { wrapAngle } from './geom.js';
import { lineClear } from './map.js';
import { crime } from './score.js';

export const GREEN = 9, AMBER = 2.5, ALL_RED = 1;
export const HALF = GREEN + AMBER + ALL_RED, CYCLE = HALF * 2;
const CELL = 60;
const cache = new WeakMap();
const keyOf = (x, z) => x.toFixed(1) + ',' + z.toFixed(1);
const gkey = (x, z) => Math.floor(x / CELL) * 4096 + Math.floor(z / CELL);
const hash = (a, b) => { const v = Math.sin(a * 91.7 + b * 47.3) * 43758.5453; return v - Math.floor(v); };

// { list: [{x, z, axis, off, poles: [...]}], byKey: Map(node key -> junction), grid }
export function signals(map) {
  let s = cache.get(map);
  if (s) return s;
  s = { list: [], byKey: new Map(), grid: new Map(), poles: [] };
  // junction-ish nodes: points that more than one road (or road piece) shares
  const junctions = [];
  for (const [k, l] of map.nodes) {
    if (l.length < 2) continue;
    const p = l[0].road.pts[l[0].i];
    junctions.push({ k, x: p[0], z: p[1] });
  }
  const jgrid = new Map();
  for (const j of junctions) { const g = gkey(j.x, j.z); if (!jgrid.has(g)) jgrid.set(g, []); jgrid.get(g).push(j); }
  const near = (x, z, r) => {
    const out = [];
    for (let cx = Math.floor((x - r) / CELL); cx <= Math.floor((x + r) / CELL); cx++) {
      for (let cz = Math.floor((z - r) / CELL); cz <= Math.floor((z + r) / CELL); cz++) {
        for (const j of jgrid.get(cx * 4096 + cz) || []) if (Math.hypot(j.x - x, j.z - z) < r) out.push(j);
      }
    }
    return out;
  };
  for (const pole of map.street || []) {
    if (pole.type !== 'light') continue;
    // the pole stands beside one road and points its arm across it
    const dir = pole.yaw - Math.PI / 2;
    let best = null, bd = 26;
    for (const j of near(pole.x, pole.z, 26)) { const d = Math.hypot(j.x - pole.x, j.z - pole.z); if (d < bd) { bd = d; best = j; } }
    if (!best) continue;
    let sig = s.byKey.get(best.k);
    if (!sig) {
      sig = { x: best.x, z: best.z, axis: dir, off: hash(best.x, best.z) * CYCLE, poles: [], id: s.list.length };
      s.list.push(sig);
      s.byKey.set(best.k, sig);
      // a junction drawn as a few close nodes (wide streets) works as one
      for (const j of near(best.x, best.z, 14)) if (!s.byKey.has(j.k)) s.byKey.set(j.k, sig);
    }
    const p = { x: pole.x, z: pole.z, yaw: pole.yaw, arm: pole.arm || 3, sig, ax: axisOf(sig, dir) };
    sig.poles.push(p);
    s.poles.push(p);
  }
  for (const sig of s.list) { const g = gkey(sig.x, sig.z); if (!s.grid.has(g)) s.grid.set(g, []); s.grid.get(g).push(sig); }
  cache.set(map, s);
  return s;
}

// 0 = along the junction's axis, 1 = across it
export function axisOf(sig, heading) {
  const d = Math.abs(wrapAngle(heading - sig.axis));
  return d < Math.PI / 4 || d > (Math.PI * 3) / 4 ? 0 : 1;
}

// 'green' | 'amber' | 'red' for traffic on one axis
export function lightFor(sig, ax, t) {
  let u = (t + sig.off) % CYCLE;
  if (ax === 1) u = (u + HALF) % CYCLE;
  if (u < GREEN) return 'green';
  if (u < GREEN + AMBER) return 'amber';
  return 'red';
}
export const lightAt = (sig, heading, t) => lightFor(sig, axisOf(sig, heading), t);

// the signalled junction at a road point (point i of road), or null
export function signalAtPoint(map, road, i) {
  const p = road.pts[i];
  return p ? signals(map).byKey.get(keyOf(p[0], p[1])) || null : null;
}

export function signalsNear(map, x, z, r) {
  const s = signals(map), out = [];
  for (let cx = Math.floor((x - r) / CELL); cx <= Math.floor((x + r) / CELL); cx++) {
    for (let cz = Math.floor((z - r) / CELL); cz <= Math.floor((z + r) / CELL); cz++) {
      for (const g of s.grid.get(cx * 4096 + cz) || []) if (Math.abs(g.x - x) < r && Math.abs(g.z - z) < r) out.push(g);
    }
  }
  return out;
}

// how far before the junction middle a car stops for a red light
export const stopDist = (road) => Math.max(6, road.width / 2 + 4);

// You drive into a junction against a red light. Right in front of a police car, that is a little heat.
export const RED_LIGHT_HEAT = 22;
export function checkRedLight(world, v, x0, z0) {
  const sp = Math.hypot(v.speed, v.slip || 0);
  if (sp < 5) return;
  for (const sig of signalsNear(world.map, v.x, v.z, 20)) {
    const d1 = Math.hypot(v.x - sig.x, v.z - sig.z), d0 = Math.hypot(x0 - sig.x, z0 - sig.z);
    if (!(d0 >= 7 && d1 < 7)) continue;
    const heading = Math.atan2(v.x - x0, v.z - z0);
    if (lightAt(sig, heading, world.t) !== 'red') continue;
    let cop = false;
    for (const o of world.vehicles) {
      if (o.dead || o.type !== 'police' || o.driver === null || o === v) continue;
      if (Math.hypot(o.x - v.x, o.z - v.z) < 50 && lineClear(world.map, o.x, o.z, v.x, v.z)) { cop = true; break; }
    }
    if (cop) crime(world, world.heat < 20 ? RED_LIGHT_HEAT : 6, 5);
    world.events.push({ type: 'redlight', x: v.x, z: v.z, cop });
  }
}
