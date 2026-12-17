// Satnav: the shortest way along the streets to the current target (a challenge's place, or a
// waypoint the player taps on the minimap). A* over the road graph, built once per map.
import { nearestRoad } from './map.js';

const cache = new WeakMap();
const keyOf = (p) => p[0].toFixed(1) + ',' + p[1].toFixed(1);

// nodes: x/z arrays; edges: adjacency lists of [node, length]
export function roadGraph(map) {
  let g = cache.get(map);
  if (g) return g;
  const ids = new Map(), xs = [], zs = [], adj = [];
  const id = (p) => {
    const k = keyOf(p);
    let n = ids.get(k);
    if (n === undefined) { n = xs.length; ids.set(k, n); xs.push(p[0]); zs.push(p[1]); adj.push([]); }
    return n;
  };
  const roadNodes = new Map();
  for (const r of map.roads) {
    const list = r.pts.map(id);
    roadNodes.set(r, list);
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1], b = list[i];
      if (a === b) continue;
      const len = Math.hypot(xs[a] - xs[b], zs[a] - zs[b]);
      // small streets cost a little more, so the route prefers the main roads like a real driver
      const cost = len * (r.width >= 9 ? 1 : 1.25);
      adj[a].push(b, cost); adj[b].push(a, cost);
    }
  }
  g = { xs, zs, adj, roadNodes, n: xs.length };
  cache.set(map, g);
  return g;
}

// binary heap of [priority, node]
function heap() {
  const p = [], v = [];
  return {
    get size() { return p.length; },
    push(pr, n) {
      let i = p.length; p.push(pr); v.push(n);
      while (i > 0) { const j = (i - 1) >> 1; if (p[j] <= p[i]) break; [p[i], p[j]] = [p[j], p[i]]; [v[i], v[j]] = [v[j], v[i]]; i = j; }
    },
    pop() {
      const top = v[0], lp = p.pop(), lv = v.pop();
      if (p.length) {
        p[0] = lp; v[0] = lv;
        let i = 0;
        for (;;) {
          const l = i * 2 + 1, r = l + 1;
          let m = i;
          if (l < p.length && p[l] < p[m]) m = l;
          if (r < p.length && p[r] < p[m]) m = r;
          if (m === i) break;
          [p[i], p[m]] = [p[m], p[i]]; [v[i], v[m]] = [v[m], v[i]]; i = m;
        }
      }
      return top;
    },
  };
}

// the two graph nodes at the ends of the road piece nearest a point, with the distance to each
function ends(map, g, x, z) {
  const n = nearestRoad(map, x, z);
  if (!n) return null;
  const list = g.roadNodes.get(n.road), a = list[n.i], b = list[n.i + 1];
  const pa = n.road.pts[n.i], pb = n.road.pts[n.i + 1];
  return { x: n.x, z: n.z, a, b, da: Math.hypot(n.x - pa[0], n.z - pa[1]), db: Math.hypot(n.x - pb[0], n.z - pb[1]) };
}

// route from (ax,az) to (bx,bz): an array of [x, z] points along the streets, or null
export function findRoute(map, ax, az, bx, bz) {
  const g = roadGraph(map);
  const s = ends(map, g, ax, az), t = ends(map, g, bx, bz);
  if (!s || !t) return null;
  const { xs, zs, adj } = g;
  const dist = new Float64Array(g.n).fill(Infinity), prev = new Int32Array(g.n).fill(-1), done = new Uint8Array(g.n);
  const h = (n) => Math.hypot(xs[n] - t.x, zs[n] - t.z);
  const open = heap();
  dist[s.a] = s.da; open.push(s.da + h(s.a), s.a);
  if (s.db < dist[s.b]) { dist[s.b] = s.db; open.push(s.db + h(s.b), s.b); }
  const goal = new Map([[t.a, t.da], [t.b, t.db]]);
  let best = Infinity, end = -1, visits = 0;
  while (open.size) {
    const n = open.pop();
    if (done[n]) continue;
    done[n] = 1;
    if (dist[n] + h(n) * 0.999 >= best) break;
    if (++visits > 60000) break;
    if (goal.has(n)) { const c = dist[n] + goal.get(n); if (c < best) { best = c; end = n; } }
    const e = adj[n];
    for (let k = 0; k < e.length; k += 2) {
      const m = e[k], d = dist[n] + e[k + 1];
      if (d < dist[m]) { dist[m] = d; prev[m] = n; open.push(d + h(m), m); }
    }
  }
  // same road piece at both ends: just drive there
  if (end < 0) return s.a === t.a && s.b === t.b ? [[s.x, s.z], [t.x, t.z]] : null;
  const path = [[t.x, t.z]];
  for (let n = end; n >= 0; n = prev[n]) path.push([xs[n], zs[n]]);
  path.push([s.x, s.z]);
  path.reverse();
  return path;
}

// distance from a point to the route from piece i on, and the piece it is nearest to
function nearestOnRoute(path, from, x, z) {
  let bd = Infinity, bi = from;
  for (let i = Math.max(0, from); i < Math.min(path.length - 1, from + 40); i++) {
    const [ax, az] = path[i], [bx, bz] = path[i + 1];
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    let t = l2 > 0 ? ((x - ax) * dx + (z - az) * dz) / l2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
    if (d < bd) { bd = d; bi = i; }
  }
  return { d: bd, i: bi };
}

export const OFF_ROUTE = 22, ARRIVED = 14;

// keeps world.gps = { x, z, path, i, len } up to date (null when there is nowhere to go)
export function stepGps(world, dt) {
  const p = world.player, m = world.mission;
  let tx, tz;
  if (m && Number.isFinite(m.x) && Number.isFinite(m.z)) { tx = m.x; tz = m.z; }
  else if (world.waypoint) { tx = world.waypoint.x; tz = world.waypoint.z; }
  else if (world.guide && Number.isFinite(world.guide.x)) { tx = world.guide.x; tz = world.guide.z; }   // the current goal's place
  if (tx === undefined || p.dead) { world.gps = null; return; }
  if (world.waypoint && (!m || !Number.isFinite(m.x)) && Math.hypot(tx - p.x, tz - p.z) < ARRIVED) {
    world.waypoint = null; world.gps = null;
    world.events.push({ type: 'arrived', x: p.x, z: p.z });
    return;
  }
  let g = world.gps;
  if (g) g.wait = Math.max(0, g.wait - dt);
  const moved = g && Math.hypot(g.x - tx, g.z - tz) > 5;
  let off = false;
  if (g && g.path && !moved) {
    const n = nearestOnRoute(g.path, g.i, p.x, p.z);
    g.i = n.i;
    off = n.d > OFF_ROUTE;
  }
  if (!g || moved || ((off || !g.path) && g.wait <= 0)) {
    const path = findRoute(world.map, p.x, p.z, tx, tz);
    g = world.gps = { x: tx, z: tz, path, i: 0, wait: 1.5 };
    if (path && g !== null && moved === false && off) world.events.push({ type: 'reroute', x: p.x, z: p.z });
  }
  // how far there is still to go along the route
  if (g.path) {
    let len = Math.hypot(g.path[Math.min(g.i + 1, g.path.length - 1)][0] - p.x, g.path[Math.min(g.i + 1, g.path.length - 1)][1] - p.z);
    for (let i = g.i + 1; i < g.path.length - 1; i++) len += Math.hypot(g.path[i + 1][0] - g.path[i][0], g.path[i + 1][1] - g.path[i][1]);
    g.len = len;
  }
}
