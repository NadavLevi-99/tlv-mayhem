// The city: roads, generated buildings, the sea, and the questions the game asks about them.
import { distPointSeg, angleTo, clamp, makeRng } from './geom.js';
import { styleBuilding, markLandmarks, planCity, shoreAt } from './plan.js';
export { shoreAt, zoneAt, ZONES, coastSurface, shopNear } from './plan.js';

const CELL = 50, PAD = 30;
const key = (cx, cz) => cx * 4096 + cz;

function validJson(j) {
  return !!j && typeof j === 'object' && Array.isArray(j.roads) && j.bounds && j.bounds.w > 50 && j.bounds.h > 50 &&
    j.roads.filter((r) => r && Array.isArray(r.pts) && r.pts.length >= 2 &&
      r.pts.every((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))).length >= 2;
}

export function fallbackJson() {
  const ns = [[220, 'HaYarkon', 10], [400, 'Ben Yehuda', 10], [600, 'Dizengoff', 12], [850, 'King George', 10], [1100, 'Ibn Gabirol', 14]];
  const ew = [[150, 'Arlozorov', 12], [400, 'Gordon', 7], [650, 'Frishman', 7], [900, 'Bograshov', 7], [1100, 'Allenby', 12], [1280, 'Rothschild', 14]];
  const roads = [];
  for (const [x, name, width] of ns) roads.push({ name, width, pts: [[x, 40], ...ew.map((e) => [x, e[0]]), [x, 1360]] });
  for (const [z, name, width] of ew) roads.push({ name, width, pts: [[120, z], ...ns.map((n) => [n[0], z]), [1360, z]] });
  return { bounds: { w: 1400, h: 1400 }, coastX: [[0, 80], [1400, 80]], roads, hospitals: [[1100, 150]] };
}

export const fallbackMap = () => buildMap(fallbackJson());

export function buildMap(json) {
  if (!validJson(json)) json = fallbackJson();
  const map = {
    w: json.bounds.w, h: json.bounds.h,
    coast: (Array.isArray(json.coastX) && json.coastX.length >= 2 ? json.coastX : [[0, 5], [json.bounds.h, 5]]).map((c) => [c[0], c[1]]),
    roads: [], segs: [], segGrid: new Map(), buildings: [], bGrid: new Map(), hospitals: [], nodes: new Map(),
  };
  json.roads.forEach((r) => {
    if (!r || !Array.isArray(r.pts) || r.pts.length < 2) return;
    const road = { id: map.roads.length, name: r.name || '', nameHe: r.nameHe || '', width: r.width > 2 ? r.width : 7, oneway: r.oneway ? 1 : 0, pts: r.pts };
    map.roads.push(road);
    road.pts.forEach((p, i) => {
      const k = p[0].toFixed(1) + ',' + p[1].toFixed(1);
      if (!map.nodes.has(k)) map.nodes.set(k, []);
      map.nodes.get(k).push({ road, i });
      if (i === 0) return;
      const a = road.pts[i - 1];
      const seg = { ax: a[0], az: a[1], bx: p[0], bz: p[1], road, i: i - 1 };
      const idx = map.segs.push(seg) - 1;
      const x0 = Math.floor((Math.min(seg.ax, seg.bx) - PAD) / CELL), x1 = Math.floor((Math.max(seg.ax, seg.bx) + PAD) / CELL);
      const z0 = Math.floor((Math.min(seg.az, seg.bz) - PAD) / CELL), z1 = Math.floor((Math.max(seg.az, seg.bz) + PAD) / CELL);
      for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
        const k2 = key(cx, cz);
        if (!map.segGrid.has(k2)) map.segGrid.set(k2, []);
        map.segGrid.get(k2).push(idx);
      }
    });
  });
  // other road points sitting on the same spot as point i of `road`
  map.links = (road, i) => {
    const p = road.pts[i];
    return (map.nodes.get(p[0].toFixed(1) + ',' + p[1].toFixed(1)) || []).filter((l) => !(l.road === road && l.i === i));
  };
  if (json.origin && Number.isFinite(json.origin.lat) && Number.isFinite(json.origin.lon)) map.origin = json.origin;
  // what the shore is, north to south: [[zStart, 'beach' | 'port' | 'park' | 'rocks']] (see shoreAt in plan.js)
  if (Array.isArray(json.shore)) map.shore = json.shore.filter((q) => Array.isArray(q) && Number.isFinite(q[0]) && typeof q[1] === 'string');
  markLandmarks(map, addBuilding, 'new');
  generateStalls(map, makeRng(5));
  if (Array.isArray(json.buildings) && json.buildings.length > 50) { realBuildings(map, json.buildings, json.addrStreets); markLandmarks(map, addBuilding, 'osm'); } else generateBuildings(map);
  // the surveyed street trees when the map has them (realcity), else trees made up along the pavements
  if (Array.isArray(json.trees) && json.trees.length > 30) realTrees(map, json.trees, json.treeKinds);
  else { generateTrees(map, makeRng(11)); generatePromenade(map, makeRng(13)); }
  planCity(map, json, addBuilding);
  const spots = (Array.isArray(json.hospitals) ? json.hospitals : [])
    .filter((h) => Array.isArray(h) && Number.isFinite(h[0]) && Number.isFinite(h[1]));
  if (!spots.length) spots.push([0.85 * map.w, 0.15 * map.h], [0.5 * map.w, 0.6 * map.h], [0.25 * map.w, 0.9 * map.h]);
  for (const h of spots) {
    const n = nearestRoad(map, h[0], h[1]);
    if (n) map.hospitals.push({ x: n.x, z: n.z });
  }
  return map;
}

export function coastAt(map, z) {
  const c = map.coast;
  if (z <= c[0][0]) return c[0][1];
  if (z >= c[c.length - 1][0]) return c[c.length - 1][1];
  // binary search: the coast list is sorted by z
  let lo = 0, hi = c.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c[m][0] < z) lo = m; else hi = m; }
  const t = (z - c[lo][0]) / (c[hi][0] - c[lo][0] || 1);
  return c[lo][1] + (c[hi][1] - c[lo][1]) * t;
}

function scanCell(map, cx, cz, x, z, best) {
  const list = map.segGrid.get(key(cx, cz));
  if (!list) return best;
  for (const idx of list) {
    const s = map.segs[idx];
    const r = distPointSeg(x, z, s.ax, s.az, s.bx, s.bz);
    if (!best || r.d < best.d) best = { seg: s, d: r.d, x: r.x, z: r.z, t: r.t };
  }
  return best;
}

export function nearestRoad(map, x, z) {
  const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
  let best = scanCell(map, cx, cz, x, z, null);
  if (!best || best.d > PAD) {
    for (let r = 1; r <= 60; r++) {
      for (let i = -r; i <= r; i++) {
        best = scanCell(map, cx + i, cz - r, x, z, best);
        best = scanCell(map, cx + i, cz + r, x, z, best);
        if (i > -r && i < r) {
          best = scanCell(map, cx - r, cz + i, x, z, best);
          best = scanCell(map, cx + r, cz + i, x, z, best);
        }
      }
      if (best && best.d <= r * CELL) break;
    }
  }
  if (!best) return null;
  const s = best.seg;
  return { road: s.road, i: s.i, t: best.t, d: best.d, x: best.x, z: best.z, dir: angleTo(s.ax, s.az, s.bx, s.bz) };
}

// is the point on tarmac (margin widens the roads a little)
export function onRoad(map, x, z, margin = 0) {
  const list = map.segGrid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
  if (!list) return false;
  for (let i = 0; i < list.length; i++) {
    const s = map.segs[list[i]], r = s.road.width / 2 + margin;
    if (segDist2(x, z, s) <= r * r) return true;
  }
  return false;
}

// squared distance from a point to a road segment (no objects made: this runs very often)
function segDist2(x, z, s) {
  const dx = s.bx - s.ax, dz = s.bz - s.az, l2 = dx * dx + dz * dz;
  let t = l2 > 0 ? ((x - s.ax) * dx + (z - s.az) * dz) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const ex = x - s.ax - dx * t, ez = z - s.az - dz * t;
  return ex * ex + ez * ez;
}

const NONE = [];   // (one shared empty list: asked many times a frame, so no new array each time)
function buildingsNear(map, x, z) {
  return map.bGrid.get(key(Math.floor(x / CELL), Math.floor(z / CELL))) || NONE;
}

// the building whose footprint (grown by r) contains the point, or null
export function buildingAt(map, x, z, r = 0) {
  const list = buildingsNear(map, x, z);
  for (let i = 0; i < list.length; i++) {
    const b = list[i];
    const dx = x - b.x, dz = z - b.z;
    if (Math.abs(dx) > b.rad + r || Math.abs(dz) > b.rad + r) continue;
    const lx = dx * b.c - dz * b.s, lz = dx * b.s + dz * b.c;
    if (Math.abs(lx) < b.w / 2 + r && Math.abs(lz) < b.d / 2 + r) return b;
  }
  return null;
}

export function walkable(map, x, z) {
  return x > 1 && z > 1 && x < map.w - 1 && z < map.h - 1 && x > coastAt(map, z) && !buildingAt(map, x, z);
}

// Move a circle out of buildings, the sea and the map edge. Returns the corrected position.
export function resolveCircle(map, x, z, r) {
  let hit = false;
  for (let pass = 0; pass < 4; pass++) {
    const b = buildingAt(map, x, z, r);
    if (!b) break;
    hit = true;
    const dx = x - b.x, dz = z - b.z;
    let lx = dx * b.c - dz * b.s, lz = dx * b.s + dz * b.c;
    const penX = b.w / 2 + r - Math.abs(lx), penZ = b.d / 2 + r - Math.abs(lz);
    if (penX < penZ) lx = (lx < 0 ? -1 : 1) * (b.w / 2 + r + 0.01); else lz = (lz < 0 ? -1 : 1) * (b.d / 2 + r + 0.01);
    x = b.x + lx * b.c + lz * b.s;
    z = b.z - lx * b.s + lz * b.c;
  }
  if (buildingAt(map, x, z, r * 0.5)) {
    // wedged between buildings: put it back on the nearest street
    const n = nearestRoad(map, x, z);
    if (n) { x = n.x; z = n.z; hit = true; }
  }
  const cx = coastAt(map, z) + r + 0.5;
  if (x < cx) { x = cx; hit = true; }
  const nx = clamp(x, 2 + r, map.w - 2 - r), nz = clamp(z, 2 + r, map.h - 2 - r);
  if (nx !== x || nz !== z) hit = true;
  return { x: nx, z: nz, hit };
}

// is the straight line between two points free of buildings
export function lineClear(map, ax, az, bx, bz) {
  const d = Math.hypot(bx - ax, bz - az);
  const n = Math.max(1, Math.ceil(d / 2));
  for (let i = 1; i < n; i++) {
    const t = i / n;
    if (buildingAt(map, ax + (bx - ax) * t, az + (bz - az) * t)) return false;
  }
  return true;
}

export function randomRoadPoint(map, rng) {
  const s = map.segs[Math.floor(rng() * map.segs.length)];
  const t = rng();
  return { x: s.ax + (s.bx - s.ax) * t, z: s.az + (s.bz - s.az) * t, dir: angleTo(s.ax, s.az, s.bx, s.bz), road: s.road, i: s.i };
}

// a road point roughly rmin..rmax metres from (x,z), or null if that try found none
export function randomRoadPointNear(map, x, z, rmin, rmax, rng) {
  const a = rng() * Math.PI * 2, d = rmin + rng() * (rmax - rmin);
  const n = nearestRoad(map, x + Math.sin(a) * d, z + Math.cos(a) * d);
  if (!n) return null;
  const dist = Math.hypot(n.x - x, n.z - z);
  if (dist < rmin * 0.8 || dist > rmax * 1.15) return null;
  if (n.x < 4 || n.z < 4 || n.x > map.w - 4 || n.z > map.h - 4) return null;
  return n;
}

export function nearestHospital(map, x, z) {
  let best = map.hospitals[0], bd = Infinity;
  for (const h of map.hospitals) {
    const d = Math.hypot(h.x - x, h.z - z);
    if (d < bd) { bd = d; best = h; }
  }
  return best;
}

function addBuilding(map, b) {
  map.buildings.push(b);
  // registered in every cell a circle of radius 4 around it could touch, so lookups need one cell only
  for (let cx = Math.floor((b.x - b.rad - 4) / CELL); cx <= Math.floor((b.x + b.rad + 4) / CELL); cx++) {
    for (let cz = Math.floor((b.z - b.rad - 4) / CELL); cz <= Math.floor((b.z + b.rad + 4) / CELL); cz++) {
      const k = key(cx, cz);
      if (!map.bGrid.has(k)) map.bGrid.set(k, []);
      map.bGrid.get(k).push(b);
    }
  }
}

// Street trees along the pavements. They are solid, like very thin buildings, and are stored in the same list.
function generateTrees(map, rng) {
  for (const s of map.segs) {
    const len = Math.hypot(s.bx - s.ax, s.bz - s.az);
    if (len < 14 || rng() > (s.road.width >= 10 ? 1 : 0.35)) continue;
    const dirx = (s.bx - s.ax) / len, dirz = (s.bz - s.az) / len;
    const off = s.road.width / 2 + 2.9;
    for (const side of [1, -1]) {
      for (let pos = 4 + rng() * 8; pos < len - 3; pos += 14 + rng() * 10) {
        const x = s.ax + dirx * pos + dirz * off * side, z = s.az + dirz * pos - dirx * off * side;
        if (x < 6 || z < 6 || x > map.w - 6 || z > map.h - 6 || x < coastAt(map, z) + 15) continue;
        if (onRoad(map, x, z, 1) || buildingAt(map, x, z, 0.8)) continue;
        const kind = x < coastAt(map, z) + 170 && coastAt(map, z) > 6 ? 'palm' : BOULEVARD.test(s.road.name) ? 'ficus' : rng() < 0.12 ? 'palm' : 'tree';
        addBuilding(map, { x, z, w: 0.5, d: 0.5, h: kind === 'palm' ? 7 + rng() * 3 : kind === 'ficus' ? 7 + rng() * 2 : 4.5 + rng() * 2.5, rot: 0, c: 1, s: 0, rad: 0.36, tint: Math.floor(rng() * 3), tree: true, kind });
      }
    }
  }
}

// The real trees (Tel Aviv-Yafo municipality survey): flat [x, z, kind, ...], kind 0 tree, 1 palm, 2 ficus, 3 pine.
// Trees standing in a street or inside a building (the map's streets are a little wider than some real ones) are left out.
function realTrees(map, flat, kinds) {
  const names = Array.isArray(kinds) && kinds.length ? kinds : ['tree', 'palm', 'ficus', 'pine'];
  const hash = (a, b) => { const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return v - Math.floor(v); };
  for (let i = 0; i + 2 < flat.length; i += 3) {
    let x = flat[i], z = flat[i + 1];
    const kind = names[flat[i + 2]] || 'tree';
    if (!(x > 4 && z > 4 && x < map.w - 4 && z < map.h - 4) || x < coastAt(map, z) + 3) continue;
    if (onRoad(map, x, z, 0.6)) {
      // a street tree standing where the game's (wider) street is: move it back onto the pavement's edge
      const n = nearestRoad(map, x, z);
      if (!n || n.d > n.road.width / 2 + 2) continue;
      const ux = n.d > 0.01 ? (x - n.x) / n.d : Math.cos(n.dir), uz = n.d > 0.01 ? (z - n.z) / n.d : -Math.sin(n.dir), o = n.road.width / 2 + 1.1;
      x = n.x + ux * o; z = n.z + uz * o;
      if (onRoad(map, x, z, 0.6)) continue;
    }
    if (buildingAt(map, x, z, 0.5)) continue;
    const r = hash(x, z);
    const h = kind === 'palm' ? 7 + r * 5 : kind === 'ficus' ? 7 + r * 3 : kind === 'pine' ? 8 + r * 5 : 4.5 + r * 3;
    addBuilding(map, { x, z, w: 0.5, d: 0.5, h, rot: 0, c: 1, s: 0, rad: 0.36, tint: Math.floor(hash(z, x) * 3), tree: true, kind });
  }
}

const BOULEVARD = /Rothschild|Sderot|Ben Gurion|Chen|Nordau|Ben Zion|Boulevard|Avenue/i;

function footprintFree(map, x, z, w, d, rot, margin = 1.5) {
  const c = Math.cos(rot), s = Math.sin(rot);
  for (const [u, v] of [[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const lx = u * w / 2, lz = v * d / 2;
    const px = x + lx * c + lz * s, pz = z - lx * s + lz * c;
    if (px < 6 || pz < 6 || px > map.w - 6 || pz > map.h - 6 || px < coastAt(map, pz) + 10) return false;
    if (onRoad(map, px, pz, margin) || buildingAt(map, px, pz)) return false;
  }
  return true;
}

// Market stalls. Shuk HaCarmel: dense stalls on both sides of the narrow market street, each with its goods (fruit,
// vegetables, spices, sweets, nuts, fish, bread, clothes...) under an awning. Nahalat Binyamin: the arts-and-crafts fair's
// white-canopy tables. Older map files without the pedestrian market street: stalls along any Carmel street.
const CARMEL_GOODS = ['fruit', 'veg', 'fruit', 'spices', 'sweets', 'veg', 'nuts', 'clothes', 'fish', 'bread', 'fruit', 'flowers', 'veg', 'sweets', 'clothes', 'nuts'];
function generateStalls(map, rng) {
  const market = map.roads.filter((r) => /^HaCarmel$/i.test(r.name) && r.width <= 6);
  const craft = map.roads.filter((r) => /^Nahalat Binyamin$/i.test(r.name) && r.width <= 6);
  const lists = market.length ? [[market, 'carmel', 2.5, 1.15]] : [[map.roads.filter((r) => /Carmel/i.test(r.name)), 'carmel', 4.2, 1.3]];
  if (craft.length) lists.push([craft, 'craft', 3.6, 0.9]);
  for (const [roads, kind, step, gap] of lists) {
    for (const s of map.segs) {
      if (!roads.includes(s.road)) continue;
      // the fair is on the northern half of Nahalat Binyamin only
      if (kind === 'craft' && (s.az > s.road.pts[0][1] + 260)) continue;
      const len = Math.hypot(s.bx - s.ax, s.bz - s.az);
      const dirx = (s.bx - s.ax) / len, dirz = (s.bz - s.az) / len;
      const rot = Math.atan2(dirx, dirz), off = s.road.width / 2 + gap;
      for (const side of [1, -1]) {
        for (let pos = 1.6; pos < len - 1.4; pos += step) {
          const x = s.ax + dirx * pos + dirz * off * side, z = s.az + dirz * pos - dirx * off * side;
          const w = kind === 'craft' ? 1.2 : 1.6, d = kind === 'craft' ? 2.6 : 2.3;
          if (!footprintFree(map, x, z, w, d, rot, 0.15)) continue;
          const goods = kind === 'craft' ? 'craft' : CARMEL_GOODS[Math.floor(rng() * CARMEL_GOODS.length)];
          addBuilding(map, { x, z, w, d, h: 2.6, rot, c: Math.cos(rot), s: Math.sin(rot), rad: Math.hypot(w, d) / 2, tint: Math.floor(rng() * 6), face: -side, stall: true, goods, market: kind, cover: s.road.width / 2 + gap });
        }
      }
    }
  }
}

function generatePromenade(map, rng) {
  for (let z = 20; z < map.h - 20; z += 12 + rng() * 3) {
    const cx = coastAt(map, z);
    if (cx <= 6 || shoreAt(map, z) !== 'beach') continue;
    const x = cx + 68;
    if (onRoad(map, x, z, 1) || buildingAt(map, x, z, 0.8)) continue;
    addBuilding(map, { x, z, w: 0.5, d: 0.5, h: 8 + rng() * 3, rot: 0, c: 1, s: 0, rad: 0.36, tint: 0, tree: true, kind: 'palm' });
  }
}

function generateBuildings(map) {
  const rng = makeRng(7);
  const corners = [[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]];
  for (const s of map.segs) {
    const len = Math.hypot(s.bx - s.ax, s.bz - s.az);
    if (len < 10) continue;
    const dirx = (s.bx - s.ax) / len, dirz = (s.bz - s.az) / len;
    const rot = Math.atan2(dirx, dirz);
    const c = Math.cos(rot), sn = Math.sin(rot);
    for (const side of [1, -1]) {
      let pos = 2 + rng() * 4;
      while (true) {
        const d = 12 + rng() * 10;          // size along the street
        if (pos + d > len - 1) break;
        const w = 10 + rng() * 8;           // depth away from the street
        const off = s.road.width / 2 + 3.5 + w / 2;
        const along = pos + d / 2;
        const x = s.ax + dirx * along + dirz * off * side, z = s.az + dirz * along - dirx * off * side;
        pos += d + 2 + (rng() < 0.12 ? 14 : 0);
        const seaside = x < coastAt(map, z) + 260 && coastAt(map, z) > 6;
        const tall = rng() < (seaside ? 0.22 : s.road.width >= 10 ? 0.1 : 0.03);
        // style: 0 white Bauhaus, 1 older with shutters, 2 glass tower, 3 seafront hotel. face: which side (+x or -x) looks at the street
        const b = { x, z, w, d, h: tall ? 32 + rng() * 40 : 8 + rng() * 11, rot, c, s: sn, rad: Math.hypot(w, d) / 2, tint: Math.floor(rng() * 6),
          style: tall ? (seaside ? 3 : 2) : rng() < 0.62 ? 0 : 1, face: -side };
        if (x < 8 || z < 8 || x > map.w - 8 || z > map.h - 8) continue;
        if (x < coastAt(map, z) + 70) continue;
        let ok = true;
        for (const [u, v] of corners) {
          const lx = u * w / 2, lz = v * d / 2;
          if (onRoad(map, x + lx * c + lz * sn, z - lx * sn + lz * c, 1.5)) { ok = false; break; }
        }
        if (!ok) continue;
        for (const o of buildingsNear(map, x, z)) {
          if (o.rad > 3 && Math.hypot(o.x - x, o.z - z) < (o.rad + b.rad) * 0.72) { ok = false; break; }
        }
        if (!ok) continue;
        addBuilding(map, b);
      }
    }
  }
}

// The real buildings from OpenStreetMap, each a rotated box: [x, z, w, d, rot, height (0 = unknown), kind (1 hotel, 2 house of prayer)].
function realBuildings(map, list, streets) {
  const hash = (a, b) => { const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return v - Math.floor(v); };
  // tallest first: a tower standing on a wide low base (Shalom, Azrieli) must not be dropped for its base
  list = list.filter((r) => Array.isArray(r) && r.length >= 6 && r.slice(0, 6).every(Number.isFinite)).sort((a, b) => b[5] - a[5]);
  for (const r of list) {
    let [x, z, w, d, rot, h, kind] = r;
    const info = r[7] | 0;
    if (x < 6 || z < 6 || x > map.w - 6 || z > map.h - 6 || x < coastAt(map, z) + 4) continue;
    if (buildingAt(map, x, z, 1)) continue;   // a landmark or market stall is already there
    // the game's streets are a little wider than some real ones: shrink a building that sticks out into one
    let c = Math.cos(rot), sn = Math.sin(rot), ok = false;
    // only the road pieces that could touch this building are checked
    const near = [], rad = Math.hypot(w, d) / 2;
    for (let cx = Math.floor((x - rad) / CELL); cx <= Math.floor((x + rad) / CELL); cx++) {
      for (let cz = Math.floor((z - rad) / CELL); cz <= Math.floor((z + rad) / CELL); cz++) {
        for (const idx of map.segGrid.get(key(cx, cz)) || []) {
          const sg = map.segs[idx], rr = rad + sg.road.width / 2 + 0.3;
          if (!near.includes(sg) && segDist2(x, z, sg) < rr * rr) near.push(sg);
        }
      }
    }
    for (let k = 0; k < 4 && !ok; k++) {
      ok = true;
      for (let u = -2; u <= 2 && ok; u++) for (let v = -2; v <= 2 && ok; v++) {
        const lx = (u / 2) * (w / 2), lz = (v / 2) * (d / 2), px = x + lx * c + lz * sn, pz = z - lx * sn + lz * c;
        for (const sg of near) { const rr = sg.road.width / 2 + 0.3; if (segDist2(px, pz, sg) <= rr * rr) { ok = false; break; } }
      }
      if (!ok) { w *= 0.8; d *= 0.8; }
    }
    if (!ok || w < 3 || d < 3) continue;
    // make the side that looks at the nearest street the building's +x or -x side
    const n = nearestRoad(map, x, z);
    let face = 1;
    const known = h > 2;
    if (n) {
      const dx = n.x - x, dz = n.z - z, lx = dx * c - dz * sn, lz = dx * sn + dz * c;
      if (Math.abs(lz) / d > Math.abs(lx) / w) { rot += Math.PI / 2; [w, d] = [d, w]; c = Math.cos(rot); sn = Math.sin(rot); face = lz > 0 ? -1 : 1; }
      else face = lx > 0 ? 1 : -1;
    }
    const b = { x, z, w, d, h: known ? h : 0, rot, c, s: sn, rad: Math.hypot(w, d) / 2, tint: Math.floor(hash(z, x) * 6), style: 0, face, real: true };
    if (n) { b.road = n.road; b.roadD = n.d; }
    // surveyed by the municipality: real pilotis (columns) and the era it was built in (0 unknown, 1 before 1948,
    // 2 1948-79, 3 1980-99, 4 from 2000); and its house number with the street name for the blue plate
    if (info & 16) { b.surveyed = true; b.pilotisReal = !!(info & 1); b.era = (info >> 1) & 7; }
    if (r[8] !== undefined && r[8] !== 0 && streets && streets[r[9]]) { b.num = String(r[8]); b.street = streets[r[9]]; }
    styleBuilding(map, b, kind | 0, known);   // neighbourhood style, typical height when unknown, pilotis, roof
    addBuilding(map, b);
  }
}

// road segments around a point (for the minimap)
export function segsNear(map, x, z, radius) {
  const out = new Set();
  const x0 = Math.floor((x - radius) / CELL), x1 = Math.floor((x + radius) / CELL);
  const z0 = Math.floor((z - radius) / CELL), z1 = Math.floor((z + radius) / CELL);
  for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
    const list = map.segGrid.get(key(cx, cz));
    if (list) for (const i of list) out.add(map.segs[i]);
  }
  return out;
}
