// The owner's key places of Tel Aviv, built at their real spots so they are recognisable and alive (blocky but clear):
// the markets, Nahalat Binyamin, Park HaMesila, the old port, the squares, the museums, the stadium and the arena on match
// day, the parks with their real paths and facilities, and the street furniture from the city's open data.
// Pure logic: everything is listed on the map for the renderer (map.decor, map.street, map.parkThings...) and for the
// people (map.gatherSpots, map.marketStalls, map.venues, map.places). See the top of plan.js for the data reference.
import { nearestRoad, onRoad, buildingAt, coastAt } from './map.js';
import { SHOP_KINDS, shoreAt } from './plan.js';
const SHOP_INDEX = (k) => SHOP_KINDS.indexOf(k);
const shoreOf = shoreAt;

const KX = 111320 * Math.cos(32.0735 * Math.PI / 180), KZ = 110574;
const hash = (a, b) => { const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return v - Math.floor(v); };
const XZ = (map, lat, lon) => [(lon - map.origin.lon) * KX, (map.origin.lat - lat) * KZ];

// named places the HUD shows when you are in them, and the people builder can use: [id, en, he, lat, lon, radius]
const NAMED = [
  ['dizengoff_sq', 'Dizengoff Square', 'כיכר דיזנגוף', 32.0779, 34.7741, 45], ['carmel', 'Carmel Market', 'שוק הכרמל', 32.0683, 34.7685, 160],
  ['nahalat', 'Nahalat Binyamin', 'נחלת בנימין', 32.0692, 34.7708, 120], ['levinsky', 'Levinsky Market', 'שוק לוינסקי', 32.0590, 34.7735, 140],
  ['mesila', 'Park HaMesila', 'פארק המסילה', 32.0597, 34.7660, 0], ['namal', 'Tel Aviv Port', 'נמל תל אביב', 32.0975, 34.7735, 220],
  ['habima', 'Habima Square', 'כיכר הבימה', 32.0727, 34.7790, 70], ['knesset_sq', 'Opera Square (Knesset Square)', 'כיכר הכנסת', 32.0737, 34.7653, 50],
  ['medina', 'Kikar Hamedina', 'כיכר המדינה', 32.0867, 34.7900, 120], ['clore', 'Charles Clore Park', "פארק צ'ארלס קלור", 32.0615, 34.7605, 260],
  ['museum', 'Tel Aviv Museum of Art', 'מוזיאון תל אביב לאמנות', 32.0775, 34.7865, 70], ['bloomfield', 'Bloomfield Stadium', 'אצטדיון בלומפילד', 32.0518, 34.7614, 110],
  ['menora', 'Menora Mivtachim Arena', 'היכל מנורה מבטחים', 32.0610, 34.7915, 90], ['jaffa_light', 'Jaffa Lighthouse', 'מגדלור יפו', 32.0535, 34.7505, 40],
  ['sarona', 'Sarona', 'שרונה', 32.0715, 34.7870, 140], ['independence', 'Independence Park', 'גן העצמאות', 32.0885, 34.7710, 150],
  ['meir', 'Meir Park', 'גן מאיר', 32.0732, 34.7700, 70], ['rabin', 'Rabin Square', 'כיכר רבין', 32.0805, 34.7808, 90],
  ['clock', 'Jaffa Clock Tower', 'מגדל השעון', 32.0550, 34.7563, 50], ['jaffa_port', 'Jaffa Port', 'נמל יפו', 32.0535, 34.7520, 120],
  ['marina', 'Tel Aviv Marina', 'מרינה תל אביב', 32.0853, 34.7685, 110], ['azrieli', 'Azrieli Center', 'מרכז עזריאלי', 32.0745, 34.7920, 110],
  ['hatachana', 'HaTachana', 'מתחם התחנה', 32.0583, 34.7615, 70], ['neve_tzedek', 'Neve Tzedek', 'נווה צדק', 32.0615, 34.7660, 0],
  ['rothschild', 'Rothschild Boulevard', 'שדרות רוטשילד', 32.0640, 34.7740, 0], ['hostages', 'Hostages Square', 'כיכר החטופים', 32.0767, 34.7865, 45],
];
// the famous buildings that get their name on the front, like the real ones (places-missing.json, the quick wins):
// [en, he, lat, lon] — the biggest building within 45 m of the spot carries the sign
const NAME_SIGNS = [
  ['Tel Aviv Stock Exchange', 'הבורסה לניירות ערך', 32.0648, 34.7712], ['Tel Aviv Museum of Art', 'מוזיאון תל אביב לאמנות', 32.0775, 34.7865],
  ['Heichal HaTarbut', 'היכל התרבות', 32.0723, 34.7797], ['Habima', 'הבימה', 32.0727, 34.7790], ['Cinematheque', 'סינמטק תל אביב', 32.0628, 34.7807],
  ['Sarona Market', 'שרונה מרקט', 32.0716, 34.7868], ['Suzanne Dellal', 'מרכז סוזן דלל', 32.0603, 34.7662], ['Independence Hall', 'בית העצמאות', 32.0626, 34.7710],
  ['Ichilov Hospital', 'בית החולים איכילוב', 32.0800, 34.7895], ['Central Bus Station', 'התחנה המרכזית', 32.0560, 34.7795], ['Opera Tower', 'מגדל האופרה', 32.0737, 34.7663],
  ['Hechal Yehuda', 'בית הכנסת היכל יהודה', 32.0835, 34.7700], ['Bialik House', 'בית ביאליק', 32.0737, 34.7720], ['Old Jaffa Prison', 'תחנת המשטרה הישנה', 32.0548, 34.7565],
  ['Herzliya Gymnasium', 'הגימנסיה הרצליה', 32.0645, 34.7700], ['Arab-Hebrew Theatre', 'התיאטרון הערבי-עברי', 32.0535, 34.7540],
  ['Dizengoff Center', 'דיזנגוף סנטר', 32.0753, 34.7752], ['Shalom Meir Tower', 'מגדל שלום', 32.0643, 34.7697],
];

export function placeKeyPlaces(map, json, addBuilding) {
  if (!map.origin) return;
  const t0 = Date.now();
  const spots = map.gatherSpots, decor = map.decor;
  const X = (lat, lon) => XZ(map, lat, lon);
  const free = (x, z, r = 0.5) => x > 3 && z > 3 && x < map.w - 3 && z < map.h - 3 && !onRoad(map, x, z, r) && !buildingAt(map, x, z, r) && x > coastAt(map, z) + 1;
  const spot = (kind, x, z, place, extra = {}) => { if (x > 1 && z > 1 && x < map.w - 1 && z < map.h - 1) spots.push({ x, z, kind, place, ...extra }); };
  const solid = (o) => { addBuilding(map, { rot: 0, tint: 0, face: 1, style: 1, ...o, c: Math.cos(o.rot || 0), s: Math.sin(o.rot || 0), rad: Math.hypot(o.w, o.d) / 2 }); };
  const bigNear = (x, z, r, pred = () => true) => {
    let best = null;
    for (const b of map.buildings) if (b.real && !b.tree && pred(b) && Math.hypot(b.x - x, b.z - z) < r && (!best || b.w * b.d > best.w * best.d)) best = b;
    return best;
  };
  for (const [id, en, he, lat, lon, r] of NAMED) { const [x, z] = X(lat, lon); map.places.push({ id, name: en, nameHe: he, x, z, r }); }

  // ---------------- Dizengoff Square: the fountain, benches in a ring, people sitting and standing about ----------------
  {
    const [x, z] = X(32.0779, 34.7741);
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2, bx = x + Math.cos(a) * 15, bz = z + Math.sin(a) * 15;
      if (!free(bx, bz, 0.6)) continue;
      const yaw = Math.atan2(Math.cos(a), Math.sin(a));
      map.street.push({ type: 'bench', x: bx, z: bz, yaw });
      spot('sit', bx, bz, 'dizengoff_sq', { yaw: yaw + Math.PI });
    }
    for (let k = 0; k < 10; k++) { const a = k * 0.63, d = 9 + hash(k, 3) * 14; const px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d; if (free(px, pz, 0.4)) spot('stand', px, pz, 'dizengoff_sq'); }
  }

  // Nahalat Binyamin: a street musician by the fair, people strolling
  {
    const road = map.roads.find((r) => /Nahalat Binyamin/i.test(r.name) && r.width <= 6);
    if (road) {
      road.noCars = true;   // a pedestrian street: traffic should not be sent down it
      const p = road.pts[Math.min(3, road.pts.length - 1)];
      for (const o of [3.2, -3.2]) if (free(p[0] + o, p[1], 0.3)) { spot('stand', p[0] + o, p[1], 'nahalat', { music: true }); break; }
      for (let i = 1; i < road.pts.length; i++) { const a = road.pts[i - 1], q = road.pts[i]; for (let t = 0.2; t < 1; t += 0.3) spot('stand', a[0] + (q[0] - a[0]) * t, a[1] + (q[1] - a[1]) * t, 'nahalat'); }
    }
    for (const r of map.roads) if (/^HaCarmel$/i.test(r.name) && r.width <= 6) r.noCars = true;
  }

  // ---------------- Levinsky market: spice and dried-fruit shops with sacks out front, delis, cafés ----------------
  {
    const [lx, lz] = X(32.0590, 34.7735);
    const SPICE = ['spices', 'spices', 'deli', 'cafe', 'spices', 'deli', 'bakery'];
    for (const b of map.buildings) {
      if (!b.shops || Math.hypot(b.x - lx, b.z - lz) > 170 || !b.road || !/Levinsky|Matalon|Hachalutzim|Zevulun|Merkaz Ba'alei Melakha/i.test(b.road.name)) continue;
      b.market = 'levinsky';
      b.shops = b.shops.map((k, i) => (b.shopNames && b.shopNames[i]) ? k : SHOP_INDEX(SPICE[Math.floor(hash(b.x + i, b.z) * SPICE.length)]));
      const f = b.face || 1;
      b.shops.forEach((k, i) => {
        const lzz = -b.d / 2 + (i + 0.5) * b.d / b.shops.length;
        const px = b.x + f * (b.w / 2 + 1.6) * b.c + lzz * b.s, pz = b.z - f * (b.w / 2 + 1.6) * b.s + lzz * b.c;
        spot('market', px, pz, 'levinsky');
      });
    }
  }

  // ---------------- Park HaMesila: the linear park on the old railway, HaTachana eastward between Neve Tzedek and Florentin ----------------
  {
    const line = [[32.0582, 34.7612], [32.0590, 34.7630], [32.0595, 34.7655], [32.0600, 34.7680], [32.0606, 34.7705], [32.0612, 34.7730], [32.0617, 34.7752], [32.0628, 34.7770]].map(([a, b]) => X(a, b));
    map.mesila = line;
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1], b = line[i], len = Math.hypot(b[0] - a[0], b[1] - a[1]), dx = (b[0] - a[0]) / len, dz = (b[1] - a[1]) / len;
      for (let d = 0; d < len; d += 4) {
        const x = a[0] + dx * d, z = a[1] + dz * d, nx = -dz, nz = dx;
        // a lawn strip with the old rails down the middle where there is room; a bike lane and benches beside it
        if (!free(x, z, 1)) continue;
        decor.push({ t: 'strip', a: [x - dx * 0.2, z - dz * 0.2], b: [x + dx * 4.2, z + dz * 4.2], half: 6, y: 0.02, cell: 'grass', scale: 7, color: 0xffffff });
        decor.push({ t: 'rails', a: [x, z], b: [x + dx * 4, z + dz * 4] });
        if (Math.round(d / 4) % 7 === 3) {
          // a wooden deck with a bench every ~28 m, people sitting and walking
          decor.push({ t: 'strip', a: [x - nx * 2, z - nz * 2], b: [x - nx * 2 + dx * 4, z - nz * 2 + dz * 4], half: 1.6, y: 0.06, cell: 'wood', scale: 2, color: 0xffffff });
          const bx = x - nx * 3, bz = z - nz * 3;
          if (free(bx, bz, 0.5)) { const yaw = Math.atan2(nx, nz); map.street.push({ type: 'bench', x: bx, z: bz, yaw }); spot('sit', bx, bz, 'mesila', { yaw }); }
        }
        if (Math.round(d / 4) % 5 === 1) spot('stand', x + nx * 1.5, z + nz * 1.5, 'mesila');
        if (Math.round(d / 4) % 9 === 4 && free(x - nx * 4, z - nz * 4, 0.5)) spot('sit', x - nx * 4, z - nz * 4, 'mesila', { grass: true, yaw: hash(x, z) * 6.28 });
      }
    }
  }

  // ---------------- Namal, the old port: the wavy wooden deck, the hangars, the old crane, a carousel, the lighthouse ----------------
  {
    const zEnd = X(32.0962, 34.77)[1];
    for (let z = 120; z < zEnd; z += 6) {
      const c = coastAt(map, z);
      if (c < 5) continue;
      // the deck's "dunes": low wooden waves you can walk over (not solid)
      const k = Math.round(z / 6);
      if (k % 4 === 0) decor.push({ t: 'wave', x: c + 9, z, len: 12, w: 5, h: 0.6 + hash(k, 2) * 0.6 });
      if (k % 2 === 0) spot('sit', c + 3, z, 'namal', { yaw: -Math.PI / 2, edge: true });   // feet over the water at the deck's edge
      if (k % 3 === 1 && free(c + 20, z, 0.5)) spot('stand', c + 20, z, 'namal');
      if (k % 5 === 2 && free(c + 15, z, 0.6)) { map.street.push({ type: 'bench', x: c + 15, z, yaw: -Math.PI / 2 }); spot('sit', c + 15, z, 'namal', { yaw: -Math.PI / 2 }); }
    }
    // the historic hammerhead crane
    { const [x, z] = X(32.0968, 34.7718); if (free(x, z, 2)) decor.push({ t: 'oldcrane', x, z, yaw: 0.4 }); }
    // the carousel by the hangars
    for (const [lat, lon] of [[32.0975, 34.7738], [32.0980, 34.7732], [32.0970, 34.7742]]) {
      const [x, z] = X(lat, lon);
      if (!free(x, z, 5)) continue;
      decor.push({ t: 'carousel', x, z });
      solid({ x, z, w: 1.6, d: 1.6, h: 5 });
      for (let k = 0; k < 8; k++) { const a = k * 0.785; spot(k % 2 ? 'play' : 'stand', x + Math.cos(a) * 6.5, z + Math.sin(a) * 6.5, 'namal'); }
      break;
    }
    // the little lighthouse at the end of the old port's breakwater
    { const z = 200, c = coastAt(map, z); if (c > 5) decor.push({ t: 'lighthouse', x: c + 4, z, h: 11, y0: 0 }); }
  }

  // ---------------- Habima Square: the sunken garden in front of the theatre and the culture palace ----------------
  {
    const [x, z] = X(32.0727, 34.7782);
    decor.push({ t: 'ground', pts: [[x - 16, z - 12], [x + 16, z - 12], [x + 16, z + 12], [x - 16, z + 12]], y: 0.0, cell: 'grass', scale: 5, color: 0xb8d8a8 });
    for (const [a, b] of [[[-16, -12], [16, -12]], [[16, -12], [16, 12]], [[16, 12], [-16, 12]], [[-16, 12], [-16, -12]]]) decor.push({ t: 'wall', a: [x + a[0], z + a[1]], b: [x + b[0], z + b[1]], y0: -0.05, y1: 0.5, th: 0.6, color: 0xd9d4c8 });
    for (let i = -2; i <= 2; i++) decor.push({ t: 'hedge', a: [x - 12, z + i * 4.5], b: [x + 12, z + i * 4.5], h: 0.5 });
    for (let k = 0; k < 16; k++) { const s = k % 4, t = (Math.floor(k / 4) + 0.5) / 4; const p = [[x - 16 + 32 * t, z - 12.5], [x + 16.5, z - 12 + 24 * t], [x + 16 - 32 * t, z + 12.5], [x - 16.5, z + 12 - 24 * t]][s]; spot('sit', p[0], p[1], 'habima', { yaw: [Math.PI, -Math.PI / 2, 0, Math.PI / 2][s] }); }
    const hb = bigNear(...X(32.0723, 34.7797), 50, (b) => !b.landmark);
    if (hb) { hb.landmark = 'heichal'; hb.pilotis = false; hb.shops = null; hb.shopNames = null; }
  }

  // ---------------- Opera Square / Knesset Square by the Opera Tower: the fountain ----------------
  {
    const [x0, z0] = X(32.0737, 34.7653);
    let fx = x0, fz = z0;
    for (let r = 0; r < 30 && !free(fx, fz, 5); r += 3) { fx = x0 + Math.cos(r) * r; fz = z0 + Math.sin(r) * r; }
    if (free(fx, fz, 4)) {
      decor.push({ t: 'ground', pts: Array.from({ length: 16 }, (_, k) => [fx + Math.cos(k / 16 * 6.283) * 12, fz + Math.sin(k / 16 * 6.283) * 12]), y: 0.01, cell: 'plaza', scale: 6, color: 0xffffff });
      decor.push({ t: 'fountain', x: fx, z: fz, r: 4.5 });
      solid({ x: fx, z: fz, w: 6, d: 6, h: 0.6, fence: true });
      for (let k = 0; k < 10; k++) { const a = k * 0.628; spot(k % 3 ? 'sit' : 'stand', fx + Math.cos(a) * 5.2, fz + Math.sin(a) * 5.2, 'knesset_sq', { yaw: a + Math.PI }); }
    }
  }

  // ---------------- Kikar Hamedina: the big round lawn, a path round it, the luxury shops on the ring ----------------
  {
    const [x, z] = X(32.0867, 34.7900);
    decor.push({ t: 'ground', pts: Array.from({ length: 28 }, (_, k) => [x + Math.cos(k / 28 * 6.283) * 70, z + Math.sin(k / 28 * 6.283) * 70]), y: -0.02, cell: 'grass', scale: 7, color: 0xffffff });
    for (let k = 0; k < 28; k++) {
      const a0 = k / 28 * 6.283, a1 = (k + 1) / 28 * 6.283;
      decor.push({ t: 'strip', a: [x + Math.cos(a0) * 64, z + Math.sin(a0) * 64], b: [x + Math.cos(a1) * 64, z + Math.sin(a1) * 64], half: 1.6, y: 0.0, cell: 'pavers', scale: 3, color: 0xffffff });
      if (k % 2 === 0) { const bx = x + Math.cos(a0) * 61.5, bz = z + Math.sin(a0) * 61.5; if (free(bx, bz, 0.5)) { map.street.push({ type: 'bench', x: bx, z: bz, yaw: Math.atan2(-Math.cos(a0), -Math.sin(a0)) }); spot('sit', bx, bz, 'medina'); } }
      if (k % 3 === 0) spot('sit', x + Math.cos(a0) * 30, z + Math.sin(a0) * 30, 'medina', { grass: true });
      if (k % 4 === 1) spot('play', x + Math.cos(a0) * 45, z + Math.sin(a0) * 45, 'medina');
    }
    const LUX = ['clothes', 'jewelry', 'shoes', 'clothes', 'optician'];
    for (const b of map.buildings) if (b.shops && Math.hypot(b.x - x, b.z - z) < 170) { b.luxury = true; b.shops = b.shops.map((k, i) => (b.shopNames && b.shopNames[i]) ? k : SHOP_INDEX(LUX[Math.floor(hash(b.x, i) * LUX.length)])); }
  }

  // ---------------- museums, Sarona, the Jaffa lighthouse, the named famous buildings ----------------
  {
    const mu = bigNear(...X(32.0775, 34.7865), 60, (b) => !b.landmark);
    if (mu) {
      mu.landmark = 'museum'; mu.shops = null; mu.shopNames = null; mu.pilotis = false;
      const f = mu.face || 1, px = mu.x + f * (mu.w / 2 + 12) * mu.c, pz = mu.z - f * (mu.w / 2 + 12) * mu.s;
      decor.push({ t: 'sculpture', x: px, z: pz, h: 4, color: 0xc8402e });
      for (let k = 0; k < 8; k++) spot(k % 2 ? 'stand' : 'sit', px + Math.cos(k) * 5, pz + Math.sin(k) * 5, 'museum');
    }
    const [lx, lz] = X(32.0535, 34.7505), home = buildingAt(map, lx, lz, 2);
    decor.push({ t: 'lighthouse', x: home ? home.x : lx, z: home ? home.z : lz, h: 9, y0: home ? home.h : 0, jaffa: true });
    for (const [en, he, lat, lon] of NAME_SIGNS) {
      const b = bigNear(...X(lat, lon), 45, (q) => q.h > 6 && !q.nameSign);
      if (b) b.nameSign = [en, he];
    }
    // Sarona: people on the lawns between the Templer houses
    const [sx, sz] = X(32.0718, 34.7862);
    for (let k = 0; k < 24; k++) { const px = sx + (hash(k, 1) - 0.5) * 160, pz = sz + (hash(k, 2) - 0.5) * 120; if (free(px, pz, 0.6)) spot(k % 3 ? 'sit' : 'play', px, pz, 'sarona', { grass: true, yaw: hash(k, 3) * 6.28 }); }
  }

  // ---------------- the seafront: the promenade (tayelet), Charles Clore's lawns, Independence Park over the cliff ----------------
  {
    for (let z = 40, k = 0; z < map.h - 40; z += 18, k++) {
      const c = coastAt(map, z), kind = shoreOf(map, z);
      if (c <= 6) continue;
      if (kind !== 'port') {
        if (k % 2 === 0 && free(c + 64, z, 0.3)) spot('stand', c + 64, z, 'tayelet', { yaw: -Math.PI / 2 });   // leaning on the rail, looking at the sea
        if (k % 14 === 7 && free(c + 69, z, 3.2)) {
          decor.push({ t: 'pergola', x: c + 69, z });
          for (const o of [-2, 0, 2]) spot('sit', c + 68.2, z + o, 'tayelet', { yaw: -Math.PI / 2 });
        }
      }
      if (kind === 'park') {
        for (const d of [18, 32, 46]) if (hash(z, d) < 0.6 && free(c + d, z, 0.8)) spot(hash(d, z) < 0.25 ? 'play' : 'sit', c + d, z + (hash(z, d + 1) - 0.5) * 10, 'clore', { grass: true, yaw: -Math.PI / 2 + (hash(d, z + 1) - 0.5) });
      }
    }
    const zi0 = X(32.0898, 34.77)[1], zi1 = X(32.0872, 34.77)[1];
    for (let z = zi0; z < zi1; z += 9) { const c = coastAt(map, z); for (const d of [80, 100, 120]) if (free(c + d, z, 0.8) && hash(z, d) < 0.5) spot('sit', c + d, z, 'independence', { grass: true, yaw: -Math.PI / 2 }); }
  }

  // ---------------- Bloomfield Stadium and the Menora arena: always match day, a derby ----------------
  placeVenue(map, 'stadium', X(32.0518, 34.7614), 'bloomfield', bigNear, free, spot, solid);
  placeVenue(map, 'arena', X(32.0610, 34.7915), 'menora', bigNear, free, spot, solid);

  // ---------------- Rothschild: a kiosk café at every block of the walkway ----------------
  // (placeBoulevards adds them; here the people get spots to stand in line)
  for (const b of map.buildings) if (b.kiosk) { const ax = b.x + Math.cos(b.rot) * 3.2, az = b.z - Math.sin(b.rot) * 3.2; if (!buildingAt(map, ax, az, 0.2)) spot('stand', ax, az, 'kiosk'); }

  // ---------------- markets: the stalls built in map.js (generateStalls) get their vendor spots ----------------
  for (const b of map.buildings) {
    if (!b.stall) continue;
    const back = b.face || 1, vx = b.x - back * 1.25 * b.c, vz = b.z + back * 1.25 * b.s;   // behind the counter, away from the walkway
    const vendor = !buildingAt(map, vx, vz, 0.2) ? { x: vx, z: vz } : { x: b.x + b.s * 1.9, z: b.z + b.c * 1.9 };
    const yaw = Math.atan2(b.x - vendor.x, b.z - vendor.z);
    map.marketStalls.push({ x: b.x, z: b.z, yaw, goods: b.goods || 'fruit', place: b.market || 'carmel', vendor: { ...vendor, yaw } });
    spot('vendor', vendor.x, vendor.z, b.market || 'carmel', { yaw, goods: b.goods });
    // shoppers on the walkway side
    const sx = b.x + back * 1.6 * b.c, sz = b.z - back * 1.6 * b.s;
    if (hash(b.x, b.z) < 0.7 && !buildingAt(map, sx, sz, 0.2)) spot('market', sx, sz, b.market || 'carmel', { yaw: yaw + Math.PI });
  }
  placeParkData(map, json, addBuilding, free, spot);
  placeBikePaths(map, json);
  placeFurniture(map, json, free);
  map.placesMs = Date.now() - t0;
}

// A football stadium or a basketball arena on derby day: the bowl (or the hall), two fan zones in the two colours,
// scarf and flag stalls, food stands, banners, police barriers between the fans, coaches that brought the away fans.
function placeVenue(map, kind, [x0, z0], place, bigNear, free, spot, solid) {
  const b = bigNear(x0, z0, 80, (q) => q.w * q.d > 2500);
  const x = b ? b.x : x0, z = b ? b.z : z0;
  if (b) {
    b.landmark = kind; b.pilotis = false; b.shops = null; b.shopNames = null; b.roof = 'flat';
    if (kind === 'arena') b.h = Math.max(b.h, 22);
    if (kind === 'stadium') b.h = Math.max(b.h, 20);
    b.place = place;
  }
  const r = b ? Math.hypot(b.w, b.d) / 2 : 60;
  map.venues.push({ x, z, r: r + 70, kind, place, b: b || null });
  // the two fan sides face each other across the venue along its long axis
  const along = b && b.d >= b.w ? [b.s, b.c] : b ? [b.c, -b.s] : [0, 1];
  const half = b ? Math.max(b.w, b.d) / 2 : 50;
  for (const [side, sgn] of [['yellow', -1], ['red', 1]]) {
    const cx = x + along[0] * sgn * (half + 22), cz = z + along[1] * sgn * (half + 22);
    let n = 0;
    for (let k = 0; k < 70 && n < 40; k++) {
      const px = cx + (hash(k, sgn) - 0.5) * 36, pz = cz + (hash(sgn, k) - 0.5) * 36;
      if (!free(px, pz, 0.4)) continue;
      spot('fans', px, pz, place, { side, yaw: Math.atan2(x - px, z - pz) });
      n++;
    }
    // a scarf and flag stall and a food stand for each side, banners on poles
    const perp = [-along[1], along[0]];
    let put = 0;
    for (let k = -3; k <= 3 && put < 3; k++) {
      const px = cx + perp[0] * k * 7, pz = cz + perp[1] * k * 7;
      if (!free(px, pz, 2.5)) continue;
      const rot = Math.atan2(along[0] * -sgn, along[1] * -sgn);
      const goods = put === 1 ? 'food' : 'scarves';
      solid({ x: px, z: pz, w: 1.6, d: 3, h: 2.6, rot, stall: true, goods, side, face: 1, market: place, tint: side === 'yellow' ? 2 : 0 });
      map.decor.push({ t: 'banner', x: px + perp[0] * 3.2, z: pz + perp[1] * 3.2, rot: rot + Math.PI / 2, he: put % 2 ? 'משחק היום' : 'דרבי', side });
      put++;
    }
  }
  // police barriers across the middle, between the two crowds, and a coach or two on the way in
  {
    const perp = [-along[1], along[0]];
    for (const sgn of [-1, 1]) {
      const bx = x + perp[0] * sgn * (b ? Math.min(b.w, b.d) / 2 + 10 : 45), bz = z + perp[1] * sgn * (b ? Math.min(b.w, b.d) / 2 + 10 : 45);
      for (let k = -4; k <= 4; k++) {
        const ax = bx + along[0] * k * 2.4, az = bz + along[1] * k * 2.4;
        if (free(ax, az, 0.3)) map.decor.push({ t: 'barrier', x: ax, z: az, rot: Math.atan2(along[0], along[1]) });
      }
      if (sgn > 0) spot('stand', bx + perp[0] * 2, bz + perp[1] * 2, place, { police: true });
      const cx = bx + perp[0] * sgn * 14, cz = bz + perp[1] * sgn * 14;
      if (free(cx, cz, 3)) map.decor.push({ t: 'coach', x: cx, z: cz, rot: Math.atan2(along[0], along[1]), side: sgn < 0 ? 'yellow' : 'red' });
    }
  }
}

// ---- the parks as the data has them: real footpaths, sports pitches with their markings, playgrounds, outdoor gyms,
// dog parks, ponds and fountains (OSM + municipality), real benches; plus people's spots in them ----
function placeParkData(map, json, addBuilding, free, spot) {
  map.pitches = [];
  const paths = Array.isArray(json?.parkPaths) ? json.parkPaths : [];
  for (const p of paths) {
    if (!Array.isArray(p) || p.length < 5) continue;
    const w = p[0] === 1 ? 4 : p[0] === 2 ? 2.4 : 2.2;
    for (let i = 3; i + 1 < p.length; i += 2) {
      const ax = p[i - 2], az = p[i - 1], bx = p[i], bz = p[i + 1];
      if (Math.hypot(bx - ax, bz - az) < 0.5) continue;
      map.parkPaths.push({ ax, az, bx, bz, w, real: true, bike: p[0] === 2 });
    }
  }
  const areas = Array.isArray(json?.parkAreas) ? json.parkAreas : [];
  for (const a of areas) {
    const kind = a[0], pts = [];
    for (let i = 1; i + 1 < a.length; i += 2) pts.push([a[i], a[i + 1]]);
    if (pts.length < 3) continue;
    let cx = 0, cz = 0; for (const q of pts) { cx += q[0]; cz += q[1]; } cx /= pts.length; cz /= pts.length;
    if (kind.startsWith('pitch-') || kind === 'track') {
      map.pitches.push({ sport: kind.slice(6) || 'any', pts, x: cx, z: cz });
      for (let k = 0; k < 4; k++) { const q = pts[k % pts.length]; const px = cx + (q[0] - cx) * 0.6, pz = cz + (q[1] - cz) * 0.6; spot('play', px, pz, 'pitch', { sport: kind.slice(6) }); }
    } else if (kind === 'water') {
      map.decor.push({ t: 'ground', pts, y: 0.02, cell: 'water', scale: 50, color: 0x5fb3cc, water: true });
    } else if (kind === 'playground') {
      if (free(cx, cz, 3)) { map.parkThings.push({ type: 'playground', x: cx, z: cz, yaw: 0, real: true }); for (let k = 0; k < 4; k++) spot('play', cx + Math.cos(k * 1.57) * 4, cz + Math.sin(k * 1.57) * 4, 'playground'); }
    } else if (kind === 'dog_park') {
      // the standard fenced run (14 × 10 m, gate in the south side) at the real dog park's spot (render/israel.js draws it)
      if (free(cx - 7, cz - 5, 0.3) && free(cx + 7, cz + 5, 0.3) && free(cx - 7, cz + 5, 0.3) && free(cx + 7, cz - 5, 0.3) && free(cx, cz, 4)) {
        map.parkThings.push({ type: 'dogpark', x: cx, z: cz, w: 14, d: 10, real: true });
        const fence = (x, z, w, d) => addBuilding(map, { x, z, w, d, h: 1.2, rot: 0, c: 1, s: 0, rad: Math.hypot(w, d) / 2, tint: 0, style: 1, face: 1, fence: true });
        fence(cx, cz - 5, 14, 0.15); fence(cx - 7, cz, 0.15, 10); fence(cx + 7, cz, 0.15, 10);
        fence(cx - 4.25, cz + 5, 5.5, 0.15); fence(cx + 4.25, cz + 5, 5.5, 0.15);
        spot('stand', cx, cz + 7, 'dogpark');
      }
    } else if (kind === 'fitness_station') {
      for (let k = 0; k < 3; k++) map.gym.push({ type: ['pullup', 'bars', 'rings'][k], x: cx + (k - 1) * 3, z: cz });
    }
  }
  const pointsList = Array.isArray(json?.parkPoints) ? json.parkPoints : [];
  for (const [k, x, z] of pointsList) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
    if (k === 'bench' && free(x, z, 0.4)) { const yaw = hash(x, z) * 6.28; map.street.push({ type: 'bench', x, z, yaw }); map.parkSpots.push({ kind: 'bench', x, z, yaw: yaw + Math.PI }); spot('sit', x, z, 'park', { yaw: yaw + Math.PI }); }
    else if (k === 'drinking' && free(x, z, 0.3)) map.parkThings.push({ type: 'water', x, z, yaw: 0, real: true });
    else if (k === 'fountain' && free(x, z, 2)) { map.decor.push({ t: 'fountain', x, z, r: 2.6 }); for (let a = 0; a < 6; a++) spot('sit', x + Math.cos(a) * 3.4, z + Math.sin(a) * 3.4, 'fountain', { yaw: a + Math.PI }); }
    else if ((k === 'playground') && free(x, z, 3)) map.parkThings.push({ type: 'playground', x, z, yaw: 0, real: true });
    else if (k === 'picnic_table' && free(x, z, 1)) { map.cafeTables.push({ x, z, umbrella: false, color: 0, shop: 'park' }); spot('sit', x + 0.8, z, 'park'); }
  }
  // Meir Park's pond
  if (map.origin) {
    const [px, pz] = XZ(map, 32.0729, 34.7697);
    if (free(px, pz, 6)) map.decor.push({ t: 'ground', pts: Array.from({ length: 12 }, (_, k) => [px + Math.cos(k / 12 * 6.283) * 8, pz + Math.sin(k / 12 * 6.283) * 5.5]), y: 0.02, cell: 'water', scale: 50, color: 0x5fb3cc, water: true });
  }
}

// ---- street furniture from the city's open data: fire hydrants, bike-share docks, drinking fountains, sculptures,
// recycling cages, playgrounds, outdoor gyms, dog parks (json.fac: [x, z, kind...]) ----
function placeFurniture(map, json, free) {
  const kinds = Array.isArray(json?.facKinds) ? json.facKinds : [];
  const fac = Array.isArray(json?.fac) ? json.fac : [];
  for (let i = 0; i + 2 < fac.length; i += 3) {
    let x = fac[i], z = fac[i + 1];
    const kind = kinds[fac[i + 2]];
    if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
    if (kind === 'hydrant' || kind === 'bikeShare' || kind === 'recycling' || kind === 'fountain') {
      // on the pavement: pulled out of the road or a wall if the point is a little off
      if (!free(x, z, 0.25)) {
        const n = nearestRoad(map, x, z);
        if (!n || n.d > 14) continue;
        const ux = (x - n.x) / (n.d || 1), uz = (z - n.z) / (n.d || 1), o = n.road.width / 2 + (kind === 'hydrant' ? 0.6 : 1.4);
        x = n.x + ux * o; z = n.z + uz * o;
        if (!free(x, z, 0.2)) continue;
      }
      const n = nearestRoad(map, x, z), yaw = n ? n.dir : 0;
      map.street.push({ type: kind === 'fountain' ? 'drinking' : kind, x, z, yaw });
    } else if (kind === 'sculpture') {
      if (free(x, z, 0.8)) map.decor.push({ t: 'sculpture', x, z, h: 2 + hash(x, z) * 2.5, color: [0xc8402e, 0x9aa0a6, 0x2f6fb5, 0xd8b24a, 0x6b4a3a][Math.floor(hash(z, x) * 5)] });
    } else if (kind === 'playground') {
      if (free(x, z, 3) && !map.parkThings.some((t) => t.type === 'playground' && Math.hypot(t.x - x, t.z - z) < 20)) map.parkThings.push({ type: 'playground', x, z, yaw: 0, real: true });
    } else if (kind === 'fitness') {
      if (free(x, z, 2) && !map.gym.some((g) => Math.hypot(g.x - x, g.z - z) < 15)) for (let k = 0; k < 3; k++) map.gym.push({ type: ['pullup', 'bars', 'rings'][k], x: x + (k - 1) * 3, z });
    }
  }
}

// ---- the bike network: the municipality's bike paths (103 km), OSM cycleways in the parks, the promenade's bike path
// along the whole seafront and Park HaMesila's. map.bikePaths: [{ pts: [[x, z]...], w (m), kind: 'lane'|'park'|'promenade'|'mesila' }]
// for cyclists, scooters and couriers; the renderer paints the parts off the carriageway as red-brown lanes. ----
function placeBikePaths(map, json) {
  const out = map.bikePaths = [];
  for (const p of Array.isArray(json?.bikePaths) ? json.bikePaths : []) {
    if (!Array.isArray(p) || p.length < 5) continue;
    const pts = [];
    for (let i = 1; i + 1 < p.length; i += 2) pts.push([p[i], p[i + 1]]);
    out.push({ pts, w: p[0], kind: 'lane' });
  }
  // OSM cycleways inside parks (already split into straight pieces for the park paths)
  for (const q of map.parkPaths) if (q.bike) out.push({ pts: [[q.ax, q.az], [q.bx, q.bz]], w: 2.2, kind: 'park' });
  // the promenade's bike path, on its sea side, wherever the shore is not a harbour
  let run = [];
  const flush = () => { if (run.length >= 2) out.push({ pts: run, w: 2.4, kind: 'promenade' }); run = []; };
  for (let z = 10; z < map.h - 10; z += 8) {
    const c = coastAt(map, z);
    if (c <= 6 || shoreOf(map, z) === 'port') { flush(); continue; }
    run.push([c + 64.6, z]);
  }
  flush();
  if (map.mesila) out.push({ pts: map.mesila.map(([x, z], i, a) => { const n = a[Math.min(i + 1, a.length - 1)], pv = a[Math.max(i - 1, 0)], dx = n[0] - pv[0], dz = n[1] - pv[1], l = Math.hypot(dx, dz) || 1; return [x - dz / l * 4.5, z + dx / l * 4.5]; }), w: 1.8, kind: 'mesila' });
}
