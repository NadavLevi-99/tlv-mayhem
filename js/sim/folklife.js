// The everyday scenes of Tel Aviv around the player (called from life.js every 0.4 s): market sellers behind their
// stalls calling out prices and selling to the browsers, falafel queues, old men at backgammon on plastic chairs in
// Kerem HaTeimanim, people sitting on the edges of the squares, buskers with a little crowd, craft stalls, influencers
// doing take after take on the promenade, a tai-chi group, someone asleep on a bench with their bags, someone sitting
// with a cup, an argument over a parking spot, a woman feeding the street cats, football fans outside the stadiums.
// Pure logic: the renderer draws the people (by look and ped.act) and the things in world.decor.
import { randomRoadPointNear, buildingAt, onRoad, walkable, coastAt, nearestRoad, shoreAt } from './map.js';
import { zoneAt, toXZ } from './plan.js';
import { spawnPed, PED_CAP } from './ped.js';
import { angleTo } from './geom.js';
import { emit } from './score.js';
import { CALLS, isNight, isDawn, pickFrom, mixFor, placeAt } from './folk.js';

export const FOLK = {
  cap: 50,            // people in these scenes (on top of the walkers)
  stall: 12, browse: 9, queue: 3, kerem: 3, plaza: 5, bench: 4, busk: 2, craft: 3, influencer: 2, taichi: 1, gather: 10, argue: 2, cats: 1, downluck: 2, selfie: 2, night: 4, fans: 2, odd: 2,
  near: 14, far: 85,
};
// where the two big grounds are (if the city data does not say)
export const VENUES = [{ name: 'bloomfield', x: 1554, z: 5448 }, { name: 'menora', x: 4370, z: 4429 }];

const say = (world, x, z, text, extra = {}) => emit(world, 'say', x, z, { text, ...extra });
const pickLine = (world, list) => list[Math.floor(world.rng() * list.length)];

// ---- places, found once per map ----
function grid(list, cell = 60) {
  const g = new Map();
  for (const q of list) { const k = Math.floor(q.x / cell) * 65536 + Math.floor(q.z / cell); let l = g.get(k); if (!l) g.set(k, (l = [])); l.push(q); }
  return { g, cell, list };
}
function near(G, x, z, r) {
  const out = [];
  if (!G) return out;
  const c = G.cell, c0 = Math.floor((x - r) / c), c1 = Math.floor((x + r) / c), d0 = Math.floor((z - r) / c), d1 = Math.floor((z + r) / c);
  for (let i = c0; i <= c1; i++) for (let j = d0; j <= d1; j++) for (const q of G.g.get(i * 65536 + j) || []) if (Math.hypot(q.x - x, q.z - z) <= r) out.push(q);
  return out;
}

export function folkPlaces(map) {
  if (map._folk) return map._folk;
  const P = {};
  const gs = Array.isArray(map.gatherSpots) ? map.gatherSpots : [];
  // market stalls: the seller stands behind, facing the street; buyers step up in front
  let stalls = [];
  if (Array.isArray(map.marketStalls) && map.marketStalls.length && map.marketStalls[0].vendor) {
    stalls = map.marketStalls.map((s) => {
      // the buyer steps up on the other side of the counter from the seller
      const dx = s.x - s.vendor.x, dz = s.z - s.vendor.z, d = Math.hypot(dx, dz) || 1;
      return { x: s.vendor.x, z: s.vendor.z, yaw: s.vendor.yaw ?? s.yaw ?? 0, bx: s.buyer?.x ?? s.x + dx / d * 1.7, bz: s.buyer?.z ?? s.z + dz / d * 1.7, dir: Math.atan2(dz, -dx), place: s.place };
    }).filter((s) => !buildingAt(map, s.bx, s.bz, 0.1));
  } else if (gs.some((s) => s.kind === 'vendor')) {
    for (const s of gs) if (s.kind === 'vendor') { const y = s.yaw ?? 0; stalls.push({ x: s.x, z: s.z, yaw: y, bx: s.x + Math.sin(y) * 2.2, bz: s.z + Math.cos(y) * 2.2, dir: y + Math.PI / 2 }); }
  } else {
    for (const b of map.buildings || []) {
      if (!b.stall) continue;
      const f = b.face || 1, W = (lx, lz) => [b.x + lx * b.c + lz * b.s, b.z - lx * b.s + lz * b.c];
      const [vx, vz] = W(-f * (b.w / 2 + 0.45), 0), [bx, bz] = W(f * (b.w / 2 + 0.7), 0);
      if (buildingAt(map, vx, vz, 0.15)) continue;
      stalls.push({ x: vx, z: vz, yaw: Math.atan2(b.c * f, -b.s * f), bx, bz, dir: b.rot });
    }
  }
  P.stalls = grid(stalls, 40);
  // market lanes to browse: in front of the stalls
  P.market = grid(gs.filter((s) => s.kind === 'market').map((s) => ({ x: s.x, z: s.z, dir: s.yaw ?? 0 })).concat(stalls.filter((_, i) => i % 3 === 0).map((s) => ({ x: s.bx, z: s.bz, dir: s.dir }))), 40);
  // food counters (queues), benches, plazas
  P.food = grid((map.shopSpots || []).filter((s) => s.kind === 'falafel' || s.kind === 'shawarma' || s.kind === 'hummus' || s.kind === 'pizza'), 60);
  P.bench = grid((map.street || []).filter((s) => s.type === 'bench'), 60);
  P.plazas = (map.plazas || []).slice();
  if (map.dizCenter) P.plazas.push({ kind: 'dizengoff', x: map.dizCenter.x, z: map.dizCenter.z, w: 40, d: 40 });
  // the realcity builder's spots: sit / stand / play / fans
  P.sit = grid(gs.filter((s) => s.kind === 'sit'), 60);
  P.stand = grid(gs.filter((s) => s.kind === 'stand' || s.kind === 'play'), 60);
  P.fanSpots = gs.filter((s) => s.kind === 'fans');
  P.venues = Array.isArray(map.venues) && map.venues.length ? map.venues.map((v) => ({ name: v.name || v.kind, x: v.x, z: v.z })) : VENUES.filter((v) => v.x < map.w && v.z < map.h);
  // Nahalat Binyamin: the craft fair and the buskers; and other places street musicians like
  const nb = [], busk = [];
  for (const r of map.roads || []) {
    if (/Nahalat Binyamin/i.test(r.name || '')) for (let i = 0; i < r.pts.length - 1; i++) nb.push({ x: (r.pts[i][0] + r.pts[i + 1][0]) / 2, z: (r.pts[i][1] + r.pts[i + 1][1]) / 2, dir: Math.atan2(r.pts[i + 1][0] - r.pts[i][0], r.pts[i + 1][1] - r.pts[i][1]), road: r });
    if (/Rothschild|Nahalat Binyamin|Namal|Sheinkin|Shenkin|Dizengoff/i.test(r.name || '')) for (let i = 0; i < r.pts.length; i += 3) busk.push({ x: r.pts[i][0], z: r.pts[i][1], road: r });
  }
  P.craft = grid(nb, 60);
  P.busk = grid(busk, 60);
  map._folk = P;
  return P;
}

// ---- helpers ----
const live = (q) => q && q.state !== 'dead';
function person(world, g, x, z, yaw, style, o = {}) {
  const q = spawnPed(world, x, z, { style, state: o.state || 'sit', pose: o.pose === undefined ? 'stand' : o.pose, role: o.role || null, noTough: true });
  q.life = g.id; q.yaw = yaw; q.seat = { x, z, yaw }; q.act = o.act || null; q.arm = null;
  if (o.phone) q.phone = true;
  (g.people || (g.people = [])).push(q);
  return q;
}
const decor = (world, g, kind, x, z, yaw, color = 0, extra) => world.decor.push({ id: world.nextId++, group: g.id, kind, x, z, yaw, color, ...extra });
const free = (map, x, z, r = 0.5) => walkable(map, x, z) && !onRoad(map, x, z, 0.3) && !buildingAt(map, x, z, r);
const styleHere = (world, x, z, u) => { const pl = placeAt(world.map, x, z, world.hour ?? null); return pickFrom(mixFor(pl.zone, pl.ctx, world.hour ?? null), u); };
const inRing = (p, x, z, a, b) => { const d = Math.hypot(x - p.x, z - p.z); return d >= a && d <= b; };

// a pavement spot by a wall on a street near the player (for plastic chairs, someone sitting with a cup, cat feeding)
function wallSpot(world, zoneWant, rmin, rmax) {
  const map = world.map, p = world.player, rng = world.rng;
  const s = randomRoadPointNear(map, p.x, p.z, rmin, rmax, rng);
  if (!s) return null;
  if (zoneWant && !zoneWant.includes(zoneAt(map, s.x, s.z))) return null;
  const side = rng() < 0.5 ? 1 : -1, nx = -Math.cos(s.dir) * side, nz = Math.sin(s.dir) * side;
  for (let o = s.road.width / 2 + 1.4; o < s.road.width / 2 + 6; o += 0.5) {
    const x = s.x + nx * o, z = s.z + nz * o;
    if (buildingAt(map, x + nx * 0.9, z + nz * 0.9)) {
      if (!free(map, x, z, 0.35)) return null;
      return { x, z, yaw: Math.atan2(-nx, -nz), along: s.dir, nx, nz };
    }
  }
  return null;
}

// ---- the scenes ----
const SCENES = {
  // a seller behind a stall (one group per stall)
  stall(world, L, P, n) {
    const p = world.player;
    for (const s of near(P.stalls, p.x, p.z, FOLK.far * 0.8)) {
      if (L.ftaken.has(s) || !inRing(p, s.x, s.z, 6, FOLK.far * 0.8)) continue;
      L.ftaken.add(s);
      const g = { kind: 'stall', x: s.x, z: s.z, spot: s, release: () => { L.ftaken.delete(s); } };
      add(world, L, g);
      g.vendor = person(world, g, s.x, s.z, s.yaw, 'vendor', { state: 'vend', act: 'vend' });
      g.vendor.role = 'vendor';
      return true;
    }
    return false;
  },
  // browsers and shoppers drifting along a market lane
  browse(world, L, P) {
    const p = world.player, list = near(P.market, p.x, p.z, FOLK.far * 0.75).filter((s) => inRing(p, s.x, s.z, 4, FOLK.far * 0.75) && !L.groups.some((g) => g.kind === 'browse' && Math.hypot(g.x - s.x, g.z - s.z) < 7));
    if (!list.length) return false;
    const s = list[Math.floor(world.rng() * list.length)];
    const g = add(world, L, { kind: 'browse', x: s.x, z: s.z });
    const k = 2 + Math.floor(world.rng() * 3);
    for (let i = 0; i < k; i++) {
      const x = s.x + (world.rng() - 0.5) * 3, z = s.z + (world.rng() - 0.5) * 3;
      const q = person(world, g, x, z, world.rng() * 6.28, pickFrom(mixFor(zoneAt(world.map, x, z), 'market', world.hour ?? null), world.rng()), { state: 'browse', pose: null });
      q.home = { x: s.x, z: s.z, r: 9, dir: s.dir, w: 1.8 }; q.seat = null;
    }
    return true;
  },
  // a queue at the falafel / shawarma counter
  queue(world, L, P) {
    const p = world.player, list = near(P.food, p.x, p.z, FOLK.far).filter((s) => inRing(p, s.x, s.z, 10, FOLK.far) && !L.ftaken.has(s));
    if (!list.length) return false;
    const s = list[Math.floor(world.rng() * list.length)];
    L.ftaken.add(s);
    const g = add(world, L, { kind: 'queue', x: s.x, z: s.z, spot: s, release: () => { L.ftaken.delete(s); }, t: world.t + 6 });
    const n = 2 + Math.floor(world.rng() * 3);
    g.line = [];
    for (let i = 0; i < n; i++) {
      const [x, z] = queueSlot(s, i);
      if (!walkable(world.map, x, z)) break;
      const q = person(world, g, x, z, s.yaw + Math.PI, styleHere(world, x, z, world.rng()), { state: 'queue', act: i === 0 ? 'order' : world.rng() < 0.5 ? 'phone' : null });
      g.line.push(q);
    }
    return g.line.length > 0;
  },
  // Kerem HaTeimanim: plastic chairs outside the door, backgammon
  kerem(world, L) {
    const w = wallSpot(world, ['kerem', 'jaffa', 'florentin'], FOLK.near, FOLK.far);
    if (!w || (zoneAt(world.map, w.x, w.z) !== 'kerem' && world.rng() < 0.85)) return false;
    if (L.groups.some((g) => g.kind === 'kerem' && Math.hypot(g.x - w.x, g.z - w.z) < 12)) return false;
    const g = add(world, L, { kind: 'kerem', x: w.x, z: w.z, t: world.t + 3 });
    const fx = Math.sin(w.along), fz = Math.cos(w.along);
    if (world.rng() < 0.65) {
      // two old men at the board
      decor(world, g, 'tavla', w.x, w.z, w.along);
      for (const k of [-1, 1]) {
        const x = w.x + fx * k * 0.62, z = w.z + fz * k * 0.62, yaw = angleTo(x, z, w.x, w.z);
        decor(world, g, 'plastic', x, z, yaw, Math.floor(world.rng() * 3));
        person(world, g, x, z, yaw, world.rng() < 0.85 ? 'oldman' : 'local', { pose: 'chair', act: 'tavla' });
      }
      g.tavla = true;
    } else {
      // neighbours sitting outside, watching the street
      for (const k of [0, 1]) {
        const x = w.x + fx * k * 0.8, z = w.z + fz * k * 0.8;
        decor(world, g, 'plastic', x, z, w.yaw + Math.PI, Math.floor(world.rng() * 3));
        person(world, g, x, z, w.yaw + Math.PI, world.rng() < 0.5 ? 'oldwoman' : 'oldman', { pose: 'chair', act: world.rng() < 0.4 ? 'chat' : null });
      }
    }
    return true;
  },
  // people sitting on the edges of the big squares, others crossing them, parents with strollers
  plaza(world, L, P) {
    const p = world.player;
    const pl = P.plazas.find((q) => Math.abs(q.x - p.x) < q.w / 2 + FOLK.far && Math.abs(q.z - p.z) < q.d / 2 + FOLK.far);
    if (!pl) return false;
    const rng = world.rng, edge = rng() < 0.6;
    let x, z, yaw;
    if (edge) {
      const side = Math.floor(rng() * 4), t = rng() - 0.5;
      const hw = pl.w / 2 * 0.9, hd = pl.d / 2 * 0.9;
      [x, z, yaw] = side === 0 ? [pl.x + t * pl.w * 0.9, pl.z - hd, 0] : side === 1 ? [pl.x + t * pl.w * 0.9, pl.z + hd, Math.PI] : side === 2 ? [pl.x - hw, pl.z + t * pl.d * 0.9, Math.PI / 2] : [pl.x + hw, pl.z + t * pl.d * 0.9, -Math.PI / 2];
    } else { x = pl.x + (rng() - 0.5) * pl.w * 0.6; z = pl.z + (rng() - 0.5) * pl.d * 0.6; yaw = rng() * 6.28; }
    if (!inRing(p, x, z, 8, FOLK.far) || !walkable(world.map, x, z) || buildingAt(world.map, x, z, 0.8)) return false;
    if (L.groups.some((g) => g.kind === 'plaza' && Math.hypot(g.x - x, g.z - z) < 6)) return false;
    const g = add(world, L, { kind: 'plaza', x, z });
    if (edge) {
      // a stone ledge with 1-3 people on it
      const n = 1 + Math.floor(rng() * 3), ax = Math.cos(yaw), az = -Math.sin(yaw);
      decor(world, g, 'ledge', x, z, yaw, 0, { len: n * 0.9 + 0.6 });
      for (let i = 0; i < n; i++) {
        const o = (i - (n - 1) / 2) * 0.85;
        person(world, g, x + ax * o, z + az * o, yaw, styleHere(world, x, z, rng()), { pose: 'chair', act: rng() < 0.4 ? 'phone' : rng() < 0.5 ? 'coffee' : 'chat' });
      }
    } else if (rng() < 0.3) {
      // a parent with a stroller (protected scenery), strolling round the square
      const q = person(world, g, x, z, yaw, 'parent', { state: 'browse', pose: null });
      q.home = { x: pl.x, z: pl.z, r: Math.min(pl.w, pl.d) * 0.3 }; q.seat = null;
    } else {
      const n = 1 + Math.floor(rng() * 3);
      for (let i = 0; i < n; i++) {
        const q = person(world, g, x + i * 0.7, z, yaw, styleHere(world, x, z, rng()), { state: 'browse', pose: null });
        q.home = { x: pl.x, z: pl.z, r: Math.min(pl.w, pl.d) * 0.35 }; q.seat = null;
      }
    }
    return true;
  },
  // benches: coffee, a newspaper, a phone; or someone asleep with their bags
  bench(world, L, P) {
    const p = world.player, list = near(P.bench, p.x, p.z, FOLK.far).filter((s) => inRing(p, s.x, s.z, 8, FOLK.far) && !L.ftaken.has(s));
    if (!list.length) return false;
    const s = list[Math.floor(world.rng() * list.length)];
    L.ftaken.add(s);
    const g = add(world, L, { kind: 'bench', x: s.x, z: s.z, spot: s, release: () => { L.ftaken.delete(s); } });
    const yaw = s.yaw + Math.PI, zone = zoneAt(world.map, s.x, s.z);
    const sleepy = (zone === 'florentin' || zone === 'center' || zone === 'jaffa') && world.rng() < 0.16;
    if (sleepy) {
      // asleep on the bench, bags by the feet: scenery, left in peace
      const q = person(world, g, s.x, s.z, yaw, 'downluck', { pose: 'bench', act: 'sleep' });
      q.yaw = yaw; decor(world, g, 'bags', s.x + Math.cos(yaw) * 1.1, s.z - Math.sin(yaw) * 1.1, yaw);
      return true;
    }
    const n = world.rng() < 0.35 ? 2 : 1, ax = Math.cos(yaw), az = -Math.sin(yaw);
    for (let i = 0; i < n; i++) {
      const o = n === 2 ? (i ? 0.45 : -0.45) : (world.rng() - 0.5) * 0.6;
      const st = styleHere(world, s.x, s.z, world.rng());
      const q = person(world, g, s.x + ax * o, s.z + az * o, yaw, st, { pose: 'chair', act: st === 'oldman' && world.rng() < 0.6 ? 'paper' : world.rng() < 0.4 ? 'phone' : world.rng() < 0.5 ? 'coffee' : 'chat' });
      if (q.wantsDog) q.dogLie = true;
    }
    return true;
  },
  // a street musician with an open case, and a little crowd listening
  busk(world, L, P) {
    const p = world.player, list = near(P.busk, p.x, p.z, FOLK.far).filter((s) => inRing(p, s.x, s.z, 12, FOLK.far));
    const coast = coastAt(world.map, p.z), prom = coast > 6 && Math.abs(p.x - coast - 68) < 60 && shoreAt(world.map, p.z) === 'beach';
    let s = list.length ? list[Math.floor(world.rng() * list.length)] : null;
    if (prom && world.rng() < 0.5) s = { x: coast + 66 + world.rng() * 6, z: p.z + (world.rng() - 0.5) * 120 };
    if (!s) return false;
    let x = s.x, z = s.z;
    if (s.road) { const n = nearestRoad(world.map, x, z), o = s.road.width / 2 + 2, side = world.rng() < 0.5 ? 1 : -1; if (n) { x = n.x - Math.cos(n.dir) * o * side; z = n.z + Math.sin(n.dir) * o * side; } }
    if (!free(world.map, x, z, 0.8) || L.groups.some((g) => g.kind === 'busk' && Math.hypot(g.x - x, g.z - z) < 40)) return false;
    const g = add(world, L, { kind: 'busk', x, z });
    const yaw = world.rng() * 6.28;
    person(world, g, x, z, yaw, 'busker', { act: 'busk' });
    decor(world, g, 'case', x + Math.sin(yaw) * 0.8, z + Math.cos(yaw) * 0.8, yaw + 0.3);
    const n = 2 + Math.floor(world.rng() * 3);
    for (let i = 0; i < n; i++) {
      const a = yaw + (i - (n - 1) / 2) * 0.45, d = 2.6 + world.rng() * 0.8, lx = x + Math.sin(a) * d, lz = z + Math.cos(a) * d;
      if (!walkable(world.map, lx, lz)) continue;
      person(world, g, lx, lz, angleTo(lx, lz, x, z), styleHere(world, lx, lz, world.rng()), { act: world.rng() < 0.3 ? 'film' : 'listen' });
    }
    return true;
  },
  // Nahalat Binyamin's craft fair: a table of handmade things, the maker behind it, browsers in front
  craft(world, L, P) {
    const p = world.player, list = near(P.craft, p.x, p.z, FOLK.far).filter((s) => inRing(p, s.x, s.z, 8, FOLK.far));
    if (!list.length) return false;
    const s = list[Math.floor(world.rng() * list.length)], side = world.rng() < 0.5 ? 1 : -1, o = s.road.width / 2 + 0.2;
    const nx = -Math.cos(s.dir) * side, nz = Math.sin(s.dir) * side, along = (world.rng() - 0.5) * 8;
    const x = s.x + nx * o + Math.sin(s.dir) * along, z = s.z + nz * o + Math.cos(s.dir) * along;
    if (!walkable(world.map, x, z) || L.groups.some((g) => g.kind === 'craft' && Math.hypot(g.x - x, g.z - z) < 5)) return false;
    const g = add(world, L, { kind: 'craft', x, z, t: world.t + 4 });
    decor(world, g, 'craft', x, z, s.dir, Math.floor(world.rng() * 4));
    const face = Math.atan2(-nx, -nz);
    g.vendor = person(world, g, x + nx * 0.9, z + nz * 0.9, face, world.rng() < 0.5 ? 'boho' : 'hipster', { state: 'vend', act: 'craft' });
    for (let i = 0; i < 1 + Math.floor(world.rng() * 2); i++) {
      const bx = x - nx * 1.1 + Math.sin(s.dir) * (i - 0.5) * 0.9, bz = z - nz * 1.1 + Math.cos(s.dir) * (i - 0.5) * 0.9;
      person(world, g, bx, bz, face + Math.PI, styleHere(world, bx, bz, world.rng()), { act: 'look' });
    }
    return true;
  },
  // an influencer on the promenade (or a square): phone on a tripod with a ring light, take after take
  influencer(world, L, P) {
    const p = world.player, rng = world.rng;
    const coast = coastAt(world.map, p.z), prom = coast > 6 && Math.abs(p.x - coast - 68) < 70 && shoreAt(world.map, p.z) === 'beach';
    let x, z;
    if (prom) { x = coast + 62 + rng() * 10; z = p.z + (rng() - 0.5) * 140; }
    else { const pl = P.plazas.find((q) => Math.hypot(q.x - p.x, q.z - p.z) < FOLK.far + 30); if (!pl) return false; x = pl.x + (rng() - 0.5) * pl.w * 0.6; z = pl.z + (rng() - 0.5) * pl.d * 0.6; }
    if (!inRing(p, x, z, 10, FOLK.far) || !free(world.map, x, z, 1.2)) return false;
    const yaw = rng() * 6.28, tx = x + Math.sin(yaw) * 2.4, tz = z + Math.cos(yaw) * 2.4;
    if (!walkable(world.map, tx, tz)) return false;
    const g = add(world, L, { kind: 'influencer', x, z, tx, tz, take: 0, t: world.t + 6 + rng() * 3 });
    decor(world, g, 'tripod', tx, tz, yaw + Math.PI);
    g.star = person(world, g, x, z, yaw, rng() < 0.5 ? 'yoga' : rng() < 0.5 ? 'oversize' : 'elegant', { act: 'dance' });
    g.star.seat = { x, z, yaw };
    return true;
  },
  // a slow tai-chi group (mornings, a park or the promenade)
  taichi(world, L, P) {
    const p = world.player, rng = world.rng;
    if (!isDawn(world.hour ?? null) && rng() < 0.6) return false;
    const coast = coastAt(world.map, p.z);
    let x = coast + 64 + rng() * 8, z = p.z + (rng() - 0.5) * 120;
    const spots = (world.map.parkSpots || []).filter((s) => s.kind === 'grass' && inRing(p, s.x, s.z, 15, FOLK.far));
    if (spots.length && rng() < 0.6) { const s = spots[Math.floor(rng() * spots.length)]; x = s.x; z = s.z; }
    if (!inRing(p, x, z, 15, FOLK.far) || !free(world.map, x, z, 3)) return false;
    const g = add(world, L, { kind: 'taichi', x, z });
    const yaw = rng() * 6.28, n = 4 + Math.floor(rng() * 3), ax = Math.cos(yaw), az = -Math.sin(yaw), bx = Math.sin(yaw), bz = Math.cos(yaw);
    for (let i = 0; i < n; i++) {
      const c = i % 3, r = Math.floor(i / 3), qx = x + ax * (c - 1) * 1.8 - bx * r * 1.8, qz = z + az * (c - 1) * 1.8 - bz * r * 1.8;
      if (!walkable(world.map, qx, qz)) continue;
      person(world, g, qx, qz, yaw, i === 0 ? 'boho' : rng() < 0.5 ? 'oldwoman' : rng() < 0.5 ? 'oldman' : 'yoga', { act: 'taichi' });
    }
    return true;
  },
  // an argument over a parking spot: big hand gestures, both talking at once, a bystander joins in
  argue(world, L) {
    const p = world.player, rng = world.rng;
    const cars = world.vehicles.filter((v) => !v.dead && v !== p.inVehicle && (v.driver === null || v.driver === undefined || v.parked) && v.type !== 'tank' && inRing(p, v.x, v.z, 12, 60));
    let x, z, yaw;
    if (cars.length) {
      const v = cars[Math.floor(rng() * cars.length)];
      for (const s of [1, -1]) { const ox = v.x + Math.cos(v.yaw) * 2.1 * s, oz = v.z - Math.sin(v.yaw) * 2.1 * s; if (walkable(world.map, ox, oz)) { x = ox; z = oz; yaw = v.yaw; break; } }
    }
    if (x === undefined) { const w = wallSpot(world, null, 15, 60); if (!w) return false; x = w.x - w.nx * 1.2; z = w.z - w.nz * 1.2; yaw = w.along; }
    const g = add(world, L, { kind: 'argue', x, z, t: world.t + 1, end: world.t + 35 + rng() * 15, turn: 0 });
    const fx = Math.sin(yaw) * 0.75, fz = Math.cos(yaw) * 0.75;
    g.a = person(world, g, x - fx, z - fz, yaw, rng() < 0.5 ? 'local' : 'jeansTee', { act: 'argue' });
    g.b = person(world, g, x + fx, z + fz, yaw + Math.PI, rng() < 0.4 ? 'oldman' : 'tech', { act: 'argue' });
    if (rng() < 0.7) { const bx = x + Math.cos(yaw) * 1.4, bz = z - Math.sin(yaw) * 1.4; if (walkable(world.map, bx, bz)) g.c = person(world, g, bx, bz, yaw - Math.PI / 2, 'oldwoman', { act: 'argue' }); }
    return true;
  },
  // a woman feeding the street cats
  cats(world, L) {
    const cat = (world.cats || []).find((c) => inRing(world.player, c.x, c.z, 10, 60));
    const w = wallSpot(world, null, 12, 60);
    if (!w) return false;
    const x = cat ? cat.x + 0.8 : w.x, z = cat ? cat.z : w.z;
    if (!walkable(world.map, x, z)) return false;
    const g = add(world, L, { kind: 'cats', x, z, t: world.t + 2 });
    decor(world, g, 'bowl', x + Math.sin(w.yaw) * 0.6, z + Math.cos(w.yaw) * 0.6, 0);
    person(world, g, x, z, w.yaw, 'oldwoman', { act: 'feed' });
    return true;
  },
  // someone having a hard time sitting by a wall with a cup (Florentin, around the old central station)
  downluck(world, L) {
    const w = wallSpot(world, ['florentin', 'center', 'jaffa'], FOLK.near, FOLK.far);
    if (!w) return false;
    const pl = placeAt(world.map, w.x, w.z, world.hour ?? null);
    if (!(pl.zone === 'florentin' || pl.hot === 'station') && world.rng() < 0.9) return false;
    const g = add(world, L, { kind: 'downluck', x: w.x, z: w.z });
    const q = person(world, g, w.x, w.z, w.yaw + Math.PI, 'downluck', { pose: 'ground', act: 'cup' });
    q.shy = true;
    decor(world, g, 'cup', w.x + Math.sin(w.yaw + Math.PI) * 0.55, w.z + Math.cos(w.yaw + Math.PI) * 0.55, 0);
    return true;
  },
  // people taking selfies at the famous spots and on the promenade
  selfie(world, L, P) {
    const p = world.player, rng = world.rng;
    const coast = coastAt(world.map, p.z), prom = coast > 6 && Math.abs(p.x - coast - 68) < 70 && shoreAt(world.map, p.z) === 'beach';
    let x, z;
    if (prom) { x = coast + 60 + rng() * 14; z = p.z + (rng() - 0.5) * 120; }
    else { const pl = P.plazas.find((q) => Math.hypot(q.x - p.x, q.z - p.z) < FOLK.far + 20); if (!pl) return false; x = pl.x + (rng() - 0.5) * pl.w * 0.7; z = pl.z + (rng() - 0.5) * pl.d * 0.7; }
    if (!inRing(p, x, z, 8, FOLK.far) || !free(world.map, x, z, 0.6)) return false;
    const g = add(world, L, { kind: 'selfie', x, z, t: world.t + 4 });
    const yaw = rng() * 6.28, n = rng() < 0.5 ? 2 : 1;
    for (let i = 0; i < n; i++) person(world, g, x + Math.cos(yaw) * i * 0.5, z - Math.sin(yaw) * i * 0.5, yaw, rng() < 0.5 ? 'tourist' : styleHere(world, x, z, rng()), { act: i === 0 ? 'selfie' : 'pose' });
    return true;
  },
  // nights out: groups standing outside the bars with a drink (Rothschild, Florentin, Dizengoff)
  night(world, L) {
    if (!isNight(world.hour ?? null)) return false;
    const w = wallSpot(world, ['center', 'florentin', 'namal'], FOLK.near, FOLK.far);
    if (!w) return false;
    const pl = placeAt(world.map, w.x, w.z, world.hour);
    if (pl.ctx !== 'nightlife' && world.rng() < 0.8) return false;
    const g = add(world, L, { kind: 'night', x: w.x, z: w.z });
    const n = 2 + Math.floor(world.rng() * 3), cx = w.x - w.nx * 1.2, cz = w.z - w.nz * 1.2;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.28, x = cx + Math.sin(a) * 0.7, z = cz + Math.cos(a) * 0.7;
      if (!walkable(world.map, x, z)) continue;
      person(world, g, x, z, angleTo(x, z, cx, cz), 'night', { act: world.rng() < 0.5 ? 'drink' : 'chat' });
    }
    return true;
  },
  // the city's characters: a roller-skater in neon, a man in a suit on a kids' scooter, the guy with a parrot,
  // someone on speakerphone telling the whole street about it
  odd(world, L) {
    const p = world.player, rng = world.rng;
    const s = randomRoadPointNear(world.map, p.x, p.z, 30, FOLK.far, rng);
    if (!s || s.road.width < 7) return false;
    const side = rng() < 0.5 ? 1 : -1, o = s.road.width / 2 + (s.road.width <= 6 ? 1 : 1.8);
    const x = s.x - Math.cos(s.dir) * o * side, z = s.z + Math.sin(s.dir) * o * side;
    if (!walkable(world.map, x, z)) return false;
    const kind = ['roller', 'suitScoot', 'parrot', 'speaker'][Math.floor(rng() * 4)];
    const g = add(world, L, { kind: 'odd', x, z, follow: null });
    const q = person(world, g, x, z, s.dir, kind === 'roller' ? 'runner' : kind === 'suitScoot' ? 'suit' : kind === 'parrot' ? 'oldman' : 'local', { state: 'walk', pose: null });
    q.seat = null; q.odd = kind; q.act = kind;
    if (kind === 'roller') q.speed = 3.4; else if (kind === 'suitScoot') q.speed = 2.6; else if (kind === 'speaker') q.speed *= 0.8;
    g.follow = q;
    return true;
  },
  // the city's own spots (realcity: benches and ledges at the famous places, the rail on the promenade, kiosks)
  gather(world, L, P) {
    const p = world.player, rng = world.rng;
    const sit = rng() < 0.55, G = sit ? P.sit : P.stand;
    const list = near(G, p.x, p.z, FOLK.far).filter((s) => inRing(p, s.x, s.z, 8, FOLK.far) && !L.ftaken.has(s));
    if (!list.length) return false;
    const s = list[Math.floor(rng() * list.length)];
    L.ftaken.add(s);
    const g = add(world, L, { kind: 'gather', x: s.x, z: s.z, spot: s, release: () => { L.ftaken.delete(s); } });
    const yaw = s.yaw ?? rng() * 6.28;
    if (sit) {
      const st = styleHere(world, s.x, s.z, rng());
      const q = person(world, g, s.x, s.z, yaw, st, { pose: s.grass ? 'ground' : 'chair', act: rng() < 0.35 ? 'phone' : rng() < 0.5 ? 'coffee' : 'chat' });
      if (q.wantsDog) q.dogLie = true;
    } else if (s.police) person(world, g, s.x, s.z, yaw, 'cop', { act: null });
    else {
      const n = s.music ? 1 : rng() < 0.4 ? 2 : 1;
      for (let i = 0; i < n; i++) {
        const x = s.x + i * 0.7, z = s.z + i * 0.3;
        if (!walkable(world.map, x, z)) continue;
        person(world, g, x, z, i ? yaw + Math.PI * 0.8 : yaw, s.music ? 'busker' : styleHere(world, x, z, rng()), { act: s.music ? 'busk' : s.place === 'kiosk' ? 'coffee' : rng() < 0.3 ? 'phone' : 'chat' });
      }
    }
    return true;
  },
  // football: a match is always on. Two fan crowds in their colours either side of the police barriers
  fans(world, L, P) {
    const p = world.player, rng = world.rng;
    const v = P.venues.find((q) => Math.hypot(q.x - p.x, q.z - p.z) < 230);
    if (!v || L.groups.some((g) => g.kind === 'fans' && g.venue === v.name)) return false;
    // their spots (realcity), or two blobs found round the ground
    let A = null, B = null;
    const room0 = Math.max(0, Math.min(11, Math.floor((PED_CAP - 8 - world.peds.length) / 2)));
    const ys = P.fanSpots.filter((s) => Math.hypot(s.x - v.x, s.z - v.z) < 250);
    const y = ys.filter((s) => s.side === 'yellow'), r = ys.filter((s) => s.side === 'red');
    if (y.length >= 4 && r.length >= 4) {
      // the city's fan zones (realcity): people on those spots, the city has the barriers
      if (room0 < 4) return false;
      const g = add(world, L, { kind: 'fans', venue: v.name, x: v.x, z: v.z, t: world.t + 1, taunt: world.t + 4, sides: [] });
      for (const [list, style, side] of [[y, 'fanY', 0], [r, 'fanR', 1]]) {
        const out = [];
        list.slice().sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z)).slice(0, room0).forEach((s, i) => {
          const q = person(world, g, s.x, s.z, (s.yaw ?? 0) + (rng() - 0.5) * 0.6, style, { act: i === 2 ? 'drum' : i === 4 && rng() < 0.8 ? 'flare' : 'fan' });
          q.fanSide = side; out.push(q);
        });
        g.sides.push(out);
      }
      // the scene is where the fans are (the side nearer you), not in the middle of the pitch
      const near0 = g.sides.flat().sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
      if (near0) { g.x = near0.x; g.z = near0.z; }
      return true;
    }
    if (!A) {
      for (let k = 0; k < 24 && !A; k++) {
        const a = (k / 24) * 6.28 + 0.3, d = 55 + (k % 3) * 15;
        const ax = v.x + Math.sin(a) * d, az = v.z + Math.cos(a) * d, bx = v.x + Math.sin(a + 0.42) * d, bz = v.z + Math.cos(a + 0.42) * d;
        if (free(world.map, ax, az, 3) && free(world.map, bx, bz, 3) && walkable(world.map, (ax + bx) / 2, (az + bz) / 2)) { A = { x: ax, z: az }; B = { x: bx, z: bz }; }
      }
      if (!A) for (let k = 0; k < 24 && !A; k++) {
        const a = (k / 24) * 6.28, d = 60 + (k % 4) * 12;
        const ax = v.x + Math.sin(a) * d, az = v.z + Math.cos(a) * d, bx = v.x + Math.sin(a + 0.4) * d, bz = v.z + Math.cos(a + 0.4) * d;
        if (walkable(world.map, ax, az) && walkable(world.map, bx, bz)) { A = { x: ax, z: az }; B = { x: bx, z: bz }; }
      }
    }
    if (!A) return false;
    const room = Math.max(0, Math.min(11, Math.floor((PED_CAP - 8 - world.peds.length) / 2)));
    if (room < 4) return false;
    const g = add(world, L, { kind: 'fans', venue: v.name, x: (A.x + B.x) / 2, z: (A.z + B.z) / 2, t: world.t + 1, taunt: world.t + 4, sides: [] });
    for (const [C, style, side] of [[A, 'fanY', 0], [B, 'fanR', 1]]) {
      const O = side ? A : B, face = angleTo(C.x, C.z, O.x, O.z);
      const list = [];
      for (let i = 0; i < room; i++) {
        const a = rng() * 6.28, d = Math.sqrt(rng()) * 4.2, x = C.x + Math.sin(a) * d, z = C.z + Math.cos(a) * d;
        if (!walkable(world.map, x, z)) continue;
        const q = person(world, g, x, z, face + (rng() - 0.5) * 0.8, style, { act: i === 0 ? 'drum' : i === 1 && rng() < 0.7 ? 'flare' : 'fan' });
        q.fanSide = side;
        list.push(q);
      }
      g.sides.push(list);
    }
    // the police barriers between them, and a couple of stewards
    const mx = (A.x + B.x) / 2, mz = (A.z + B.z) / 2, dir = angleTo(A.x, A.z, B.x, B.z) + Math.PI / 2;
    for (let i = -3; i <= 3; i++) decor(world, g, 'barrier', mx + Math.sin(dir) * i * 2.1, mz + Math.cos(dir) * i * 2.1, dir);
    for (const s of [-1, 1]) { const x = mx + Math.sin(dir) * s * 4.5, z = mz + Math.cos(dir) * s * 4.5; if (walkable(world.map, x, z)) person(world, g, x, z, dir + Math.PI / 2, 'steward', { act: null }); }
    return true;
  },
};

// somewhere the street life is thick (market stalls, a match on, the craft fair): the walkers and café tables make room
export function packedHere(world) {
  const p = world.player, c = world._packed;
  if (c && Math.abs(c.x - p.x) < 15 && Math.abs(c.z - p.z) < 15) return c.v;
  const P = folkPlaces(world.map);
  const cx = coastAt(world.map, p.z), beach = cx > 6 && p.x - cx < 110 && p.x > cx && shoreAt(world.map, p.z) === 'beach';
  const v = beach || near(P.stalls, p.x, p.z, 75).length > 3 || P.venues.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 230) || near(P.craft, p.x, p.z, 50).length > 0;
  world._packed = { x: p.x, z: p.z, v };
  return v;
}

function queueSlot(s, i) {
  const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);
  return [s.x + fx * (0.4 + i * 0.85), s.z + fz * (0.4 + i * 0.85)];
}

function add(world, L, g) {
  g.id = world.nextId++; g.folk = true;
  L.groups.push(g);
  return g;
}

export function folkCount(L) {
  const c = {};
  for (const g of L.groups) if (g.folk) c[g.kind] = (c[g.kind] || 0) + 1;
  return c;
}

// one tick (0.4 s): look after the scenes already there, then maybe start a new one
export function stepFolk(world, L, people) {
  if (!L.ftaken) L.ftaken = new Set();
  const P = folkPlaces(world.map);
  tendScenes(world, L, P);
  if (!world.autoSpawn || world.player.dead) return;
  const cx = coastAt(world.map, world.player.z), seaside = cx > 6 && world.player.x - cx < 110 && world.player.x > cx;
  if (people >= (seaside ? 18 : FOLK.cap) || world.peds.length >= PED_CAP - (seaside ? 16 : 8)) return;   // (by the sea the beach and promenade come first: life.js)
  const c = folkCount(L), p = world.player, rng = world.rng;
  const options = [];
  const want = (k, w = 1) => { if ((c[k] || 0) < FOLK[k]) options.push([k, w]); };
  // what is near decides what can happen
  const market = near(P.stalls, p.x, p.z, FOLK.far).length > 0;
  if (market) { want('stall', 5); want('browse', 5); }
  want('queue', 1); want('kerem', zoneAt(world.map, p.x, p.z) === 'kerem' ? 4 : 0.4); want('plaza', 2); want('bench', 1.2);
  want('busk', 0.6); want('craft', near(P.craft, p.x, p.z, FOLK.far).length ? 3 : 0); want('influencer', 0.5); want('taichi', 0.25);
  want('gather', P.sit.list.length + P.stand.list.length ? 3 : 0); want('argue', 1.2); want('cats', 0.3); want('downluck', 0.4); want('selfie', 0.6); want('night', isNight(world.hour ?? null) ? 3 : 0); want('odd', 0.35);
  if (P.venues.some((v) => Math.hypot(v.x - p.x, v.z - p.z) < 230)) want('fans', 30);
  let total = 0;
  for (const [, w] of options) total += w;
  if (!total) return;
  // two tries a tick in the market (it fills up fast), one elsewhere
  for (let t = 0; t < (market ? 2 : 1); t++) {
    let x = rng() * total;
    for (const [k, w] of options) { x -= w; if (x <= 0) { SCENES[k](world, L, P); break; } }
  }
}

function tendScenes(world, L, P) {
  const p = world.player, rng = world.rng, t = world.t;
  let callT = L.callT ?? 0;
  for (const g of L.groups) {
    if (!g.folk) continue;
    const people = (g.people || []).filter((q) => live(q) && world.peds.includes(q));
    const d = Math.hypot(g.x - p.x, g.z - p.z);
    if (g.kind === 'stall') {
      const v = g.vendor;
      if (!live(v) || v.state !== 'vend') continue;
      // a sale: a browser steps up, the seller gestures and hands over a bag
      if (g.buyer) {
        const b = g.buyer;
        if (!live(b) || b.state !== 'browse' || !b.buyAt) { g.buyer = null; continue; }
        if (Math.hypot(b.x - b.buyAt.x, b.z - b.buyAt.z) < 1.3) {
          if (!g.saleT) { g.saleT = t; v.swingT = t; v.sell = t; }
          else if (t - g.saleT > 2.4) {
            b.bag = true; b.buyAt = null; g.buyer = null; g.saleT = 0; v.handT = t;
            if (d < 50 && rng() < 0.5) say(world, v.x, v.z, pickLine(world, CALLS.thanks), { id: v.id, mood: 3 });
          }
        } else if (t - (b.buyAt.t || t) > 20) { b.buyAt = null; g.buyer = null; }
      } else if (rng() < 0.08) {
        const s = g.spot, cand = world.peds.find((q) => q.state === 'browse' && !q.buyAt && Math.hypot(q.x - s.bx, q.z - s.bz) < 10);
        if (cand) { cand.buyAt = { x: s.bx, z: s.bz, yaw: s.yaw + Math.PI, t }; g.buyer = cand; }
      }
      // calling out the prices (one voice at a time, near you)
      if (d < 40 && t >= callT && rng() < 0.25) { callT = t + 1.1 + rng() * 1.5; v.swingT = t; say(world, v.x, v.z, pickLine(world, CALLS.vendor), { id: v.id, mood: 3, y: 2.3 }); }
    } else if (g.kind === 'craft') {
      if (d < 30 && t >= g.t && live(g.vendor) && g.vendor.state === 'vend') { g.t = t + 8 + rng() * 8; g.vendor.swingT = t; say(world, g.vendor.x, g.vendor.z, pickLine(world, CALLS.craft), { id: g.vendor.id, mood: 3 }); }
    } else if (g.kind === 'queue') {
      // the queue moves: the first one gets the pita and goes, the others step up, now and then someone joins
      if (t >= g.t) {
        g.t = t + 6 + rng() * 6;
        g.line = g.line.filter((q) => live(q) && q.state === 'queue');
        const first = g.line.shift();
        if (first) { first.state = 'walk'; first.seat = null; first.food = true; first.act = 'eat'; first.a = null; first.life = null; }
        g.line.forEach((q, i) => { const [x, z] = queueSlot(g.spot, i); q.seat = { x, z, yaw: g.spot.yaw + Math.PI }; q.act = i === 0 ? 'order' : q.act === 'order' ? null : q.act; });
        if (g.line[0] && d < 30 && rng() < 0.5) say(world, g.line[0].x, g.line[0].z, pickLine(world, CALLS.queue), { id: g.line[0].id });
        if (g.line.length < 4 && rng() < 0.6 && world.peds.length < PED_CAP - 8) {
          const [x, z] = queueSlot(g.spot, g.line.length);
          if (walkable(world.map, x, z)) g.line.push(person(world, g, x + 2, z, g.spot.yaw + Math.PI, styleHere(world, x, z, rng()), { state: 'queue' }));
          const q = g.line[g.line.length - 1]; if (q) q.seat = { x, z, yaw: g.spot.yaw + Math.PI };
        }
      }
    } else if (g.kind === 'kerem') {
      if (g.tavla && t >= g.t && d < 35) { g.t = t + 5 + rng() * 7; const q = people[Math.floor(rng() * people.length)]; if (q && q.state === 'sit') { q.swingT = t; say(world, q.x, q.z, pickLine(world, CALLS.tavla), { id: q.id, mood: 3 }); } }
    } else if (g.kind === 'argue') {
      const a = g.a, b = g.b;
      if (t > g.end || !live(a) || !live(b) || a.state !== 'sit' || b.state !== 'sit') {
        for (const q of people) if (q.state === 'sit') { q.state = 'walk'; q.seat = null; q.pose = null; q.act = null; q.a = null; q.life = null; }
        g.done = true; continue;
      }
      if (t >= g.t && d < 45) {
        g.t = t + 1.6 + rng() * 1.4; g.turn++;
        const q = g.c && g.turn % 4 === 3 && live(g.c) ? g.c : g.turn % 2 ? a : b;
        q.swingT = t; say(world, q.x, q.z, pickLine(world, g.c && q === g.c ? CALLS.butt : CALLS.argue), { id: q.id, mood: 1 });
        // passers-by stop and join in (everybody has an opinion)
        if ((g.joined || 0) < 2 && rng() < 0.2) {
          const w = world.peds.find((o) => o.state === 'walk' && !o.role && !o.lead && !o.cop && !o.tough && !o.safe && Math.hypot(o.x - g.x, o.z - g.z) < 12);
          if (w) {
            const a2 = rng() * 6.28, x = g.x + Math.sin(a2) * 1.8, z = g.z + Math.cos(a2) * 1.8;
            if (walkable(world.map, x, z)) {
              w.state = 'sit'; w.pose = 'stand'; w.seat = { x, z, yaw: angleTo(x, z, g.x, g.z) }; w.act = 'argue'; w.life = g.id; w.a = null;
              (g.people || (g.people = [])).push(w); g.joined = (g.joined || 0) + 1; g.c = g.c || w;
            }
          }
        }
      }
    } else if (g.kind === 'influencer') {
      // dance, go and check the take on the phone, not happy, again
      const s = g.star;
      if (!live(s) || s.state !== 'sit') continue;
      if (t >= g.t) {
        g.take++;
        if (s.act === 'dance' || s.act === 'pose') { s.act = 'check'; s.seat = { x: g.tx + (g.x - g.tx) * 0.25, z: g.tz + (g.z - g.tz) * 0.25, yaw: angleTo(g.x, g.z, g.tx, g.tz) }; g.t = t + 3.5; }
        else {
          s.act = rng() < 0.65 ? 'dance' : 'pose'; s.seat = { x: g.x, z: g.z, yaw: angleTo(g.x, g.z, g.tx, g.tz) }; g.t = t + 6 + rng() * 4;
          if (d < 40 && rng() < 0.5) say(world, s.x, s.z, ['עוד טייק!', 'רגע, מההתחלה!', 'יאללה, אחרון!', 'שלום לכולם!'][Math.floor(rng() * 4)], { id: s.id, mood: 3 });
        }
      }
    } else if (g.kind === 'cats') {
      if (t >= g.t && d < 25 && people[0]) { g.t = t + 9 + rng() * 6; say(world, people[0].x, people[0].z, pickLine(world, CALLS.cats), { id: people[0].id, mood: 3 }); }
    } else if (g.kind === 'selfie') {
      if (t >= g.t && d < 25 && people[0] && people[0].state === 'sit') { g.t = t + 10 + rng() * 10; say(world, people[0].x, people[0].z, pickLine(world, CALLS.selfie), { id: people[0].id, mood: 3 }); }
    } else if (g.kind === 'downluck') {
      // the player standing right over them: they pick up and move on, quietly
      const q = people[0];
      if (q && q.state === 'sit' && Math.hypot(p.x - q.x, p.z - q.z) < 2.2) { q.state = 'walk'; q.seat = null; q.pose = null; q.act = null; q.a = null; }
    } else if (g.kind === 'odd') {
      const q = g.follow;
      if (live(q)) { g.x = q.x; g.z = q.z; if (q.odd === 'speaker' && d < 30 && rng() < 0.07) say(world, q.x, q.z, ['כן אמא, אכלתי!', 'אחי, אני אומר לך, ביטקוין!', 'מה? לא שומע! אני ברוטשילד!', 'תקשיב תקשיב תקשיב...'][Math.floor(rng() * 4)], { id: q.id }); }
    } else if (g.kind === 'fans') {
      // chants, jumps in time (the renderer), smoke from a flare, a few words across the barriers
      if (d > 160) continue;
      if (t >= g.t) {
        g.t = t + 1.4 + rng() * 1.6;
        const side = g.sides[Math.floor(rng() * 2)].filter((q) => live(q) && q.state === 'sit');
        const q = side[Math.floor(rng() * side.length)];
        if (q) say(world, q.x, q.z, pickLine(world, t >= g.taunt ? CALLS.taunt : CALLS.fans), { id: q.id, mood: 3 });
        if (t >= g.taunt) g.taunt = t + 6 + rng() * 6;
      }
      for (const side of g.sides) for (const q of side) if (live(q) && q.state === 'sit' && q.act === 'flare') emit(world, 'flare', q.x, q.z, { id: q.id, side: q.fanSide });
    }
  }
  L.callT = callT;
  // scenes that ended let go of their people (they walk on as ordinary walkers)
  for (let i = L.groups.length - 1; i >= 0; i--) if (L.groups[i].done) { const g = L.groups[i]; L.groups.splice(i, 1); g.release?.(); world.decor = world.decor.filter((q) => q.group !== g.id); }
}
