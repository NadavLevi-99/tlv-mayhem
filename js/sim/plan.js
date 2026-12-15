// The look of the city, decided once from the map: which neighbourhood a spot is in, each building's style,
// the famous places, the shops on the ground floors, café tables, the boulevards, street furniture and the beach.
// Pure logic: the renderer draws what is listed here, the rest of the game can use it (café seats, beach spots).
//
// ---- what the map offers the other parts of the game (set by buildMap → planCity → sim/places.js) ----
// map.shops        [{ x, z, yaw, kind, name, nameHe, b, i }] every shop front's door (name/nameHe '' when unknown; chains
//                  and brands are never named). shopNear(map, x, z, r) → the nearest door within r, or null.
// map.places       [{ id, name, nameHe, x, z, r }] named places (r 0: no area, name only). HUD shows the one you are in.
// map.gatherSpots  [{ x, z, kind, place, yaw?, side?, goods?, grass?, music?, police?, edge? }] where people gather:
//                  kind 'sit' | 'stand' | 'market' | 'play' | 'vendor' | 'fans' (side 'yellow' | 'red': the two fan crowds,
//                  colours only). place: 'carmel', 'nahalat', 'levinsky', 'mesila', 'namal', 'habima', 'knesset_sq', 'medina',
//                  'clore', 'tayelet', 'independence', 'sarona', 'museum', 'dizengoff_sq', 'bloomfield', 'menora', 'park', ...
// map.marketStalls [{ x, z, yaw, goods, place, vendor: { x, z, yaw } }] a seller stands at vendor behind every stall.
// map.venues       [{ x, z, r, kind: 'stadium' | 'arena', place }] match day: crowd noise within r.
// map.bikePaths    [{ pts: [[x, z]...], w, kind: 'lane' | 'park' | 'promenade' | 'mesila' }] the real bike network.
// map.roads[i].noCars  true on the pedestrian market streets (Nahalat Binyamin, HaCarmel): no traffic there.
// shoreAt(map, z)  'beach' | 'port' | 'park' | 'rocks' (what is between the promenade and the sea at z);
// coastSurface(map, x, z)  'sand' | 'prom' | 'grass' | 'rocks' | 'quay' | null (away from the shore).
// map.pitches, map.parkPaths, map.parkThings, map.street (bench, lamp, bin, hydrant, bikeShare, drinking, recycling...),
// map.decor (things only the renderer draws), map.trees are buildings with tree: true, kind 'tree'|'palm'|'ficus'|'pine'.
import { nearestRoad, onRoad, buildingAt, coastAt } from './map.js';
import { placeKeyPlaces } from './places.js';

const KX = 111320 * Math.cos(32.0735 * Math.PI / 180), KZ = 110574;
export const toXZ = (map, lat, lon) => [(lon - map.origin.lon) * KX, (map.origin.lat - lat) * KZ];
export const toLatLon = (map, x, z) => [map.origin.lat - z / KZ, map.origin.lon + x / KX];
const hash = (a, b) => { const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return v - Math.floor(v); };

// ---- neighbourhoods ----
export const ZONES = {
  center: ['City Center', 'מרכז העיר'], jaffa: ['Jaffa', 'יפו'], nevetzedek: ['Neve Tzedek', 'נווה צדק'],
  florentin: ['Florentin', 'פלורנטין'], kerem: ['Kerem HaTeimanim', 'כרם התימנים'], sarona: ['Sarona', 'שרונה'],
  towers: ['Business District', 'מרכז העסקים'], north: ['Old North', 'הצפון הישן'], namal: ['Tel Aviv Port', 'נמל תל אביב'],
};
export function zoneAt(map, x, z) {
  if (!map.origin) return 'center';
  const [lat, lon] = toLatLon(map, x, z);
  if (lat > 32.0935 && lon < 34.7800) return 'namal';
  if ((lat < 32.0560 && lon < 34.7660) || (lat < 32.0515 && lon < 34.7700)) return 'jaffa';
  if (lat >= 32.0530 && lat < 32.0597 && lon >= 34.7640 && lon < 34.7790) return 'florentin';
  if (lat >= 32.0597 && lat < 32.0655 && lon >= 34.7595 && lon < 34.7705) return 'nevetzedek';
  if (lat >= 32.0655 && lat < 32.0712 && lon >= 34.7635 && lon < 34.7695) return 'kerem';
  if (lat >= 32.0700 && lat < 32.0742 && lon >= 34.7845 && lon < 34.7898) return 'sarona';
  if (lon >= 34.7840 && lat >= 32.0580 && lat < 32.0830) return 'towers';
  if (lat >= 32.0890) return 'north';
  return 'center';
}

// What lies between the promenade and the water at distance z (north to south). Returns one of:
//   'beach' sand (only where there is a real beach), 'port' a harbour quay (Namal, the marina, Jaffa port),
//   'park' lawns down to a rocky breakwater (Charles Clore), 'rocks' a rocky shore (Jaffa, under Independence Park).
// From the map file (json.shore: [[zStart, kind]...], made by tools/realcity.mjs from the municipality's beaches);
// older map files fall back to rough latitudes.
export function shoreAt(map, z) {
  const sh = map.shore;
  if (sh && sh.length) {
    let lo = 0, hi = sh.length - 1;
    if (z < sh[0][0]) return sh[0][1];
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (sh[m][0] <= z) lo = m; else hi = m - 1; }
    return sh[lo][1];
  }
  if (!map.origin) return 'beach';
  const lat = map.origin.lat - z / KZ;
  if (lat > 32.0935) return 'port';
  if (lat > 32.0505 && lat < 32.0565) return 'port';
  return 'beach';
}
// What the ground is near the sea at (x, z), for wheels and feet, or null away from the shore (then ask surface.js):
//   'sand' | 'prom' (the promenade paving) | 'grass' (Charles Clore lawns) | 'rocks' (breakwater / rocky shore) | 'quay'.
// The bands match what render/city.js draws: from the waterline, 0..62 m shore, 62..76 m the promenade.
export function coastSurface(map, x, z) {
  const d = x - coastAt(map, z);
  if (d > 76 || d < -2) return null;
  if (d >= 62) return 'prom';
  const k = shoreAt(map, z);
  if (k === 'beach') return 'sand';
  if (k === 'port') return 'quay';
  if (k === 'park') return d < 7 ? 'rocks' : 'grass';
  return d < 9 ? 'rocks' : 'prom';
}

// ---- building styles ----
// 0 white Bauhaus, 1 older plaster with shutters, 2 glass tower, 3 seafront hotel, 4 Jaffa sandstone,
// 5 low pastel house (Neve Tzedek), 6 worn workshop block (Florentin), 7 sixties block with roller shutters,
// 8 Templer house with a red roof (Sarona), 9 harbour hangar
// 10 new white block with glass balconies (built from 2000), 11 the 1920s eclectic house (ornaments, arched windows)
export const STYLE = { BAUHAUS: 0, OLD: 1, GLASS: 2, HOTEL: 3, JAFFA: 4, PASTEL: 5, WORN: 6, SIXTIES: 7, TEMPLER: 8, HANGAR: 9, MODERN: 10, ECLECTIC: 11 };

// decide style, height and little extras of one real building. kind: 0 homes/offices, 1 hotel, 2 house of prayer,
// 3 shops, 4 workshop, 5 school/public, 6 small house, 7 port hangar
export function styleBuilding(map, b, kind, heightKnown) {
  const zone = zoneAt(map, b.x, b.z), r = hash(b.x, b.z), r2 = hash(b.z, b.x), area = b.w * b.d;
  const seaside = b.x < coastAt(map, b.z) + 300;
  b.zone = zone;
  if (!heightKnown) {
    const [lo, span] = kind === 6 ? [4, 4] : kind === 7 || kind === 4 ? [6, 4]
      : zone === 'jaffa' ? [5, 6] : zone === 'nevetzedek' || zone === 'kerem' ? [4, 4.5] : zone === 'sarona' ? (area < 500 ? [7, 2] : [20, 30])
      : zone === 'florentin' ? [8, 7] : zone === 'north' ? [12, 9] : zone === 'towers' ? [14, 30] : zone === 'namal' ? [6, 4]
      : area > 900 ? [14, 10] : [9.5, 8];
    b.h = lo + r * span;
  }
  let style;
  if (kind === 7 || (zone === 'namal' && area > 250 && b.h < 14)) style = STYLE.HANGAR;
  else if (b.h >= 30 || (zone === 'towers' && b.h >= 22)) style = kind === 1 || seaside ? STYLE.HOTEL : STYLE.GLASS;
  else if (kind === 1 && seaside) style = STYLE.HOTEL;
  else if (zone === 'jaffa') style = STYLE.JAFFA;
  else if (zone === 'nevetzedek') style = r < 0.85 ? STYLE.PASTEL : STYLE.OLD;
  else if (zone === 'kerem') style = r < 0.6 ? STYLE.PASTEL : STYLE.OLD;
  else if (zone === 'sarona') style = area < 600 ? STYLE.TEMPLER : STYLE.GLASS;
  else if (zone === 'florentin' || kind === 4) style = r < 0.7 ? STYLE.WORN : STYLE.OLD;
  else if (zone === 'north' || zone === 'towers') style = r < 0.75 ? STYLE.SIXTIES : STYLE.BAUHAUS;
  else style = kind === 6 ? STYLE.PASTEL : r < 0.6 ? STYLE.BAUHAUS : r < 0.85 ? STYLE.OLD : STYLE.SIXTIES;
  // the year it was built (municipality survey) steers the look where the neighbourhood does not decide it:
  // before 1948 Bauhaus or eclectic, 1948-79 the plain blocks with roller shutters, from 2000 new white blocks
  const era = b.era | 0, plain = style === STYLE.BAUHAUS || style === STYLE.OLD || style === STYLE.SIXTIES;
  if (era && plain && kind !== 1) {
    if (era === 1) style = b.h < 13 && r < 0.3 ? STYLE.ECLECTIC : r < 0.75 ? STYLE.BAUHAUS : STYLE.OLD;
    else if (era === 2) style = r < 0.8 ? STYLE.SIXTIES : STYLE.OLD;
    else if (era === 3) style = r < 0.6 ? STYLE.SIXTIES : STYLE.MODERN;
    else style = b.h >= 22 ? STYLE.GLASS : STYLE.MODERN;
  } else if (era === 4 && !['jaffa', 'nevetzedek', 'kerem', 'sarona'].includes(zone) && style !== STYLE.GLASS && style !== STYLE.HOTEL && style !== STYLE.HANGAR && kind !== 1) style = b.h >= 22 ? STYLE.GLASS : STYLE.MODERN;
  if (era === 1 && (zone === 'nevetzedek' || zone === 'kerem') && r2 < 0.12) style = STYLE.ECLECTIC;
  b.style = style;
  // surveyed buildings say whether they stand on columns (pilotis); for the rest guess from the style
  if (b.surveyed) b.pilotis = b.pilotisReal && b.w > 7 && b.d > 7;
  else if ((style === STYLE.BAUHAUS && r2 < 0.35) || (style === STYLE.SIXTIES && r2 < 0.55)) b.pilotis = b.w > 8 && b.d > 8;
  if (style === STYLE.PASTEL || style === STYLE.TEMPLER) b.roof = (style === STYLE.TEMPLER || r2 < 0.65) && b.h < 11 ? 'tiles' : 'flat';
  if (style === STYLE.JAFFA && r2 < 0.22 && area < 700) b.roof = 'dome';
  if (kind === 2) b.worship = true;
  if (kind === 3) b.retail = true;
}

// ---- famous places ----
// 'osm': the real building nearest to the spot becomes the landmark (keeping its real outline and height);
// 'new': a made-up block is placed there (things OpenStreetMap does not hold as a building)
export const LANDMARKS = [
  ['azrieli_round', 'osm', 32.07463, 34.79159], ['azrieli_tri', 'osm', 32.07394, 34.79178], ['azrieli_square', 'osm', 32.07457, 34.79237],
  ['azrieli_mall', 'osm', 32.07448, 34.79173],
  ['shalom', 'osm', 32.06425, 34.76963], ['habima', 'osm', 32.07275, 34.77907], ['synagogue', 'osm', 32.06444, 34.77213],
  ['cityhall', 'osm', 32.08184, 34.78039], ['clock', 'new', 32.05507, 34.75627, 5, 5, 18], ['stpeter', 'osm', 32.05474, 34.75206],
  ['mosque', 'osm', 32.06640, 34.76342],
  ['fountain', 'new', 32.0779, 34.7741, 9, 9, 4], ['rabin', 'new', 32.0805, 34.7808, 5, 5, 6],
];
// open squares drawn as paving (the renderer reads these): [kind, lat, lon, width, depth]
export const PLAZAS = [['rabin', 32.0803, 34.7806, 170, 95], ['habima', 32.0727, 34.7782, 70, 60], ['clock', 32.0550, 34.7559, 60, 40], ['round', 32.0779, 34.7741, 62, 62]];

// ---- shops ----
export const SHOP_KINDS = ['cafe', 'falafel', 'shawarma', 'kiosk', 'grocery', 'pharmacy', 'barber', 'bakery', 'phones', 'sushi',
  'juice', 'pizza', 'clothes', 'books', 'icecream', 'bar', 'flowers', 'shoes', 'burger', 'restaurant', 'jewelry', 'optician',
  'butcher', 'wine', 'hardware', 'bank', 'hummus', 'laundry', 'shop', 'hotel', 'gym', 'culture', 'spices', 'deli'];
const SEATED = new Set(['cafe', 'icecream', 'bar', 'restaurant', 'juice', 'bakery', 'hummus', 'sushi', 'pizza', 'burger', 'falafel', 'shawarma']);
const COMMON = ['cafe', 'cafe', 'grocery', 'grocery', 'kiosk', 'kiosk', 'falafel', 'shawarma', 'pharmacy', 'barber', 'bakery', 'phones', 'clothes',
  'pizza', 'juice', 'sushi', 'books', 'icecream', 'bar', 'flowers', 'shoes', 'hummus', 'laundry', 'optician', 'restaurant', 'wine', 'hardware'];
const SHOP_STREET = /Dizengoff|Allenby|King George|Ben Yehuda|Ibn Gabirol|Shenkin|Sheinkin|Herzl|Yefet|Jaffa|Florentin|Nahalat Binyamin|Bograshov|Frishman|Gordon|Arlozorov|Basel|Levinsky|Lilienblum|Carmel|Rothschild|Weizmann|Yehuda HaMaccabi|Nordau|Masaryk|Shabazi|Pinsker|Ben Zion|Hashmonaim|Yehuda Halevi|Shderot Yerushalayim|Jerusalem|Hayarkon|HaYarkon|Ahad Ha'am|Balfour|Montefiore/i;
const POI_TO_SHOP = { cafe: 'cafe', restaurant: 'restaurant', falafel: 'falafel', shawarma: 'shawarma', pizza: 'pizza', burger: 'burger', sushi: 'sushi',
  bar: 'bar', pharmacy: 'pharmacy', icecream: 'icecream', bank: 'bank', kiosk: 'kiosk', grocery: 'grocery', bakery: 'bakery', clothes: 'clothes',
  shoes: 'shoes', phones: 'phones', barber: 'barber', books: 'books', flowers: 'flowers', juice: 'juice', jewelry: 'jewelry', optician: 'optician',
  butcher: 'butcher', wine: 'wine', hardware: 'hardware', shop: 'shop', hotel: 'hotel', gym: 'gym', culture: 'culture' };
const SHOP_STYLES = new Set([0, 1, 4, 5, 6, 7, 10]);

// local (lx, lz) of a building to world
const W = (b, lx, lz) => [b.x + lx * b.c + lz * b.s, b.z - lx * b.s + lz * b.c];

export function planCity(map, json, addBuilding) {
  const t0 = Date.now();
  map.cafes = []; map.cafeTables = []; map.street = []; map.boulevards = []; map.beachSpots = []; map.plazas = [];
  map.gatherSpots = []; map.places = []; map.venues = []; map.marketStalls = [];
  map.parks = Array.isArray(json?.parks) ? json.parks.filter((p) => Array.isArray(p) && p.length >= 6 && p.length % 2 === 0 && p.every(Number.isFinite)) : [];
  if (map.origin) for (const [kind, lat, lon, w, d] of PLAZAS) { const [x, z] = toXZ(map, lat, lon); map.plazas.push({ kind, x, z, w, d }); }
  // the map file has the real parks' insides (paths, playgrounds...) and the real trees: then nothing is made up there
  map.realParks = Array.isArray(json?.parkPaths) && json.parkPaths.length > 0;
  map.realTrees = Array.isArray(json?.trees) && json.trees.length > 30;
  placeShops(map, json);
  placeBoulevards(map, addBuilding);
  placeStreetThings(map, json);
  placeBeach(map);
  placeIsrael(map, addBuilding);
  map.decor = [];
  placeKeyPlaces(map, json, addBuilding);   // sim/places.js: the markets, squares, venues, parks, street furniture
  // nothing may end up inside a kiosk added later in the same street
  map.street = map.street.filter((q) => !buildingAt(map, q.x, q.z, 0.2));
  map.planMs = Date.now() - t0;
}

// mark the real buildings that are famous places, and add the made-up ones
export function markLandmarks(map, addBuilding, which) {
  if (!map.origin) return;
  for (const [kind, how, lat, lon, w, d, h] of LANDMARKS) {
    if (how !== which) continue;
    const [x, z] = toXZ(map, lat, lon);
    if (x < 10 || z < 10 || x > map.w - 10 || z > map.h - 10) continue;
    if (how === 'osm') {
      // the tallest building standing on the spot, or else the nearest one
      let best = null, bd = 40, inside = false;
      for (const b of map.buildings) {
        if (!b.real || b.landmark || b.w * b.d < 60) continue;
        const d2 = Math.hypot(b.x - x, b.z - z);
        if (d2 > 40) continue;
        const lx = (x - b.x) * b.c - (z - b.z) * b.s, lz = (x - b.x) * b.s + (z - b.z) * b.c;
        const holds = Math.abs(lx) <= b.w / 2 && Math.abs(lz) <= b.d / 2;
        if (holds ? !inside || b.h > best.h : !inside && d2 < bd) { best = b; bd = d2; inside = inside || holds; }
      }
      if (best) {
        best.landmark = kind; best.pilotis = false; best.roof = 'flat'; best.shops = null;
        // the survey measures to the top of a minaret or bell tower: the body is lower (the tower is drawn on top)
        const cap = { mosque: 11, stpeter: 13, synagogue: 18 }[kind];
        if (cap && best.h > cap) best.h = cap;
      }
    } else {
      const n = nearestRoad(map, x, z);
      const rot = n && kind !== 'fountain' ? n.dir : 0;
      for (let r = 0; r <= 40; r += 4) {
        let done = false;
        for (let a = 0; a < (r ? 10 : 1) && !done; a++) {
          const px = x + Math.cos(a * Math.PI / 5) * r, pz = z + Math.sin(a * Math.PI / 5) * r;
          if (onRoad(map, px, pz, w / 2 + 1) || buildingAt(map, px, pz, w / 2 + 1)) continue;
          addBuilding(map, { x: px, z: pz, w, d, h, rot, c: Math.cos(rot), s: Math.sin(rot), rad: Math.hypot(w, d) / 2, tint: 0, style: 2, face: 1, landmark: kind });
          done = true;
        }
        if (done) break;
      }
    }
  }
}

function placeShops(map, json) {
  // The real businesses (OSM + Overture + the municipality, json.biz: [x, z, kind, name, nameHe]), each pinned to the
  // building wall nearest it (the street side counts double), so every shop front shows its real name.
  // Older maps only have unnamed OSM points (json.pois): those still pick the shop kinds.
  map.shops = [];
  const named = Array.isArray(json?.biz) && json.biz.length > 0;
  const kinds = named ? (json.bizKinds || []) : Array.isArray(json?.poiKinds) ? json.poiKinds : [];
  const pois = named ? json.biz : Array.isArray(json?.pois) ? json.pois : [];
  const CELL = 50, near = new Map();   // building → [[lz, kind, name, nameHe]]
  for (const p of pois) {
    if (!Array.isArray(p) || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) continue;
    let kind = POI_TO_SHOP[kinds[p[2]]] || null;
    if (!kind) continue;
    if (named) {   // a few kinds the sources lump together, told apart by the name
      const nm = (p[3] || '') + ' ' + (p[4] || '');
      if (/תבלינ|spice/i.test(nm)) kind = 'spices';
      else if (/מעדני|deli\b|delicatessen/i.test(nm)) kind = 'deli';
      else if (/חומוס|hummus/i.test(nm)) kind = 'hummus';
      else if (/מכבס|laundr/i.test(nm)) kind = 'laundry';
    }
    let best = null, bd = 16;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      for (const b of map.bGrid.get((Math.floor(p[0] / CELL) + i) * 4096 + Math.floor(p[1] / CELL) + j) || []) {
        if (b.tree || b.stall || b.landmark || b.kiosk || b.interior || b.fence || b.site || b.w < 4 || b.d < 4) continue;
        if (!named && (!SHOP_STYLES.has(b.style) || b.h > 40)) continue;
        // distance from the shop to the front wall (a segment along the building's local z)
        const f = b.face || 1, dx = p[0] - b.x, dz = p[1] - b.z;
        const lx = dx * b.c - dz * b.s, lz = dx * b.s + dz * b.c;
        const off = Math.abs(lx - f * b.w / 2), along = Math.max(0, Math.abs(lz) - b.d / 2);
        const inside = Math.abs(lx) < b.w / 2 && Math.abs(lz) < b.d / 2;
        const d = Math.hypot(inside ? off * 0.5 : off * (Math.sign(lx) === f ? 1 : 2), along);
        if (d < bd) { bd = d; best = [b, Math.max(-b.d / 2, Math.min(b.d / 2, lz))]; }
      }
    }
    if (!best) continue;
    if (!near.has(best[0])) near.set(best[0], []);
    near.get(best[0]).push([best[1], kind, named ? p[3] || '' : '', named ? p[4] || '' : '']);
  }
  for (const b of map.buildings) {
    if (b.tree || b.stall || b.landmark || b.kiosk || b.interior || b.fence || b.site || b.w < 4 || b.d < 4) continue;
    const list = near.get(b);
    if (!list && (!SHOP_STYLES.has(b.style) || b.h > 40)) continue;
    const r = hash(b.x * 1.3, b.z * 0.7);
    if (!list) {
      // no business known here: on the shopping streets the ground floor is still often shops (their names unknown)
      const road = b.road && b.roadD < 25 ? b.road : null;
      const busy = road && SHOP_STREET.test(road.name) ? (named ? 0.45 : 0.7) : road && road.width >= 12 ? (named ? 0.18 : 0.35) : b.zone === 'florentin' || b.zone === 'jaffa' ? (named ? 0.15 : 0.3) : (named ? 0.03 : 0.08);
      if (r > busy) continue;
    }
    // one shop front per 5.5 m of wall, more (down to 3.4 m) when that many businesses are here
    let n = Math.max(1, Math.min(6, Math.round(b.d / 5.5)));
    if (list && list.length > n) n = Math.max(n, Math.min(list.length, Math.floor(b.d / 3.4), 9));
    const shops = new Array(n).fill(-1), names = new Array(n).fill(null);
    if (list) {
      // each business takes the free slot nearest to where it really is
      list.sort((a, c) => a[0] - c[0]);
      for (const [plz, kind, en, he] of list) {
        let pick = -1, pd = 1e9;
        for (let i = 0; i < n; i++) { const lz = -b.d / 2 + (i + 0.5) * b.d / n, d = Math.abs(plz - lz); if (shops[i] < 0 && d < pd) { pd = d; pick = i; } }
        if (pick < 0) break;
        shops[pick] = SHOP_KINDS.indexOf(kind);
        if (en || he) names[pick] = [en, he];
      }
    }
    for (let i = 0; i < n; i++) {
      if (shops[i] >= 0) continue;
      const h = hash(b.x + i * 7.1, b.z - i * 3.3);
      let pick = b.zone === 'florentin' && h < 0.35 ? (h < 0.2 ? 'hardware' : 'laundry') : COMMON[Math.floor(h * COMMON.length)];
      if (b.zone === 'jaffa' && h < 0.3) pick = h < 0.15 ? 'hummus' : 'bakery';
      shops[i] = SHOP_KINDS.indexOf(pick);
    }
    b.shops = shops;
    if (names.some(Boolean)) b.shopNames = names;
    placeCafeTables(map, b, shops);
  }
  map.shopGrid = new Map();
  for (const b of map.buildings) {
    if (!b.shops) continue;
    const f = b.face || 1, n = b.shops.length;
    b.shops.forEach((k, i) => {
      const [x, z] = W(b, f * (b.w / 2 + 0.8), -b.d / 2 + (i + 0.5) * b.d / n);
      const nm = b.shopNames && b.shopNames[i];
      const s = { x, z, yaw: b.rot + (f > 0 ? Math.PI / 2 : -Math.PI / 2), kind: SHOP_KINDS[k], name: nm ? nm[0] : '', nameHe: nm ? nm[1] : '', b, i };
      map.shops.push(s);
      const key = Math.floor(x / 40) * 4096 + Math.floor(z / 40);
      if (!map.shopGrid.has(key)) map.shopGrid.set(key, []);
      map.shopGrid.get(key).push(s);
    });
  }
}

// the shop front whose door is within r metres of (x, z), or null: { x, z, yaw, kind, name, nameHe } (name/nameHe may be '')
export function shopNear(map, x, z, r = 2.5) {
  if (!map.shopGrid) return null;
  let best = null, bd = r;
  const c0 = Math.floor((x - r) / 40), c1 = Math.floor((x + r) / 40), d0 = Math.floor((z - r) / 40), d1 = Math.floor((z + r) / 40);
  for (let cx = c0; cx <= c1; cx++) for (let cz = d0; cz <= d1; cz++) for (const s of map.shopGrid.get(cx * 4096 + cz) || []) {
    const d = Math.hypot(s.x - x, s.z - z);
    if (d < bd) { bd = d; best = s; }
  }
  return best;
}

function placeCafeTables(map, b, shops) {
  const f = b.face || 1, n = shops.length;
  const nx = f * b.c, nz = -f * b.s;          // out of the front wall
  const ax = b.s, az = b.c;                    // along the front wall
  shops.forEach((k, i) => {
    if (!SEATED.has(SHOP_KINDS[k]) || hash(b.x + i, b.z) < 0.25) return;
    const lz = -b.d / 2 + (i + 0.5) * b.d / n;
    const [px, pz] = W(b, f * b.w / 2, lz);
    const nr = nearestRoad(map, px, pz);
    if (!nr) return;
    const gap = nr.d - nr.road.width / 2;
    if (gap < 2.8) return;
    const rows = gap > 5 ? 2 : 1, per = Math.max(1, Math.min(2, Math.floor(b.d / n / 2.6)));
    for (let row = 0; row < rows; row++) {
      for (let k2 = 0; k2 < per; k2++) {
        const out = 1.4 + row * 2.1, side = per === 1 ? 0 : (k2 - 0.5) * 2.4;
        const tx = px + nx * out + ax * side, tz = pz + nz * out + az * side;
        if (onRoad(map, tx, tz, 1.1) || buildingAt(map, tx, tz, 0.9)) continue;
        const umbrella = hash(tx, tz) < 0.55;
        map.cafeTables.push({ x: tx, z: tz, umbrella, color: Math.floor(hash(b.x, i) * 6), shop: SHOP_KINDS[k] });
        for (const s of [-1, 1]) {
          const cx = tx + ax * s * 0.75, cz = tz + az * s * 0.75;
          map.cafes.push({ x: cx, z: cz, yaw: Math.atan2(tx - cx, tz - cz) });
        }
      }
    }
  });
}

// Rothschild, Ben Gurion, Chen, Nordau...: two one-way carriageways with a tree-lined walkway in the middle
const BLVD = /Rothschild|Ben Gurion|Sderot|Avenue|Boulevard|Nordau|Chen\b|Hen\b|Jerusalem|Yerushalayim|Ben Zion|Ben Tsiyon/i;
function placeBoulevards(map, addBuilding) {
  const segs = map.segs.filter((s) => BLVD.test(s.road.name) && Math.hypot(s.bx - s.ax, s.bz - s.az) > 12);
  const used = new Set();
  for (const s of segs) {
    const len = Math.hypot(s.bx - s.ax, s.bz - s.az), dx = (s.bx - s.ax) / len, dz = (s.bz - s.az) / len;
    const mx = (s.ax + s.bx) / 2, mz = (s.az + s.bz) / 2;
    let best = null;
    for (const o of segs) {
      if (o === s || o.road === s.road || o.road.name !== s.road.name) continue;
      const ol = Math.hypot(o.bx - o.ax, o.bz - o.az), ox = (o.bx - o.ax) / ol, oz = (o.bz - o.az) / ol;
      if (Math.abs(dx * ox + dz * oz) < 0.95) continue;
      // where the perpendicular through our middle crosses the other carriageway
      const t = ((mx - o.ax) * ox + (mz - o.az) * oz);
      if (t < -2 || t > ol + 2) continue;
      const qx = o.ax + ox * t, qz = o.az + oz * t, gap = Math.hypot(qx - mx, qz - mz);
      const inner = gap - s.road.width / 2 - o.road.width / 2;
      if (inner < 6 || inner > 40) continue;
      if (!best || gap < best.gap) best = { gap, inner, qx, qz, o };
    }
    if (!best) continue;
    const key = [s, best.o].map((q) => map.segs.indexOf(q)).sort().join();
    if (used.has(key)) continue;
    used.add(key);
    const cx = (best.qx - mx) / best.gap, cz = (best.qz - mz) / best.gap;   // from our carriageway towards the other
    const off = s.road.width / 2 + best.inner / 2;
    const ax = s.ax + cx * off, az = s.az + cz * off, bx = s.bx + cx * off, bz = s.bz + cz * off;
    const strip = { ax, az, bx, bz, w: best.inner, name: s.road.name };
    map.boulevards.push(strip);
    // benches, bins and lamps along the walkway, a kiosk with café chairs now and then
    const yaw = Math.atan2(dx, dz);
    for (let d = 6; d < len - 4; d += 14) {
      const x = ax + dx * d, z = az + dz * d, side = (Math.floor(d / 14) % 2 ? 1 : -1) * Math.min(best.inner / 2 - 1.2, 2.6);
      const px = -dz * side, pz = dx * side;
      const put = (type, qx, qz, qyaw) => { if (!onRoad(map, qx, qz, 0.6) && !buildingAt(map, qx, qz, 0.5)) map.street.push({ type, x: qx, z: qz, yaw: qyaw }); };
      if (hash(x, z) < 0.6) put('bench', x + px, z + pz, yaw + (side > 0 ? Math.PI / 2 : -Math.PI / 2));
      if (hash(z, x) < 0.25) put('bin', x + px * 0.8 + dx * 2, z + pz * 0.8 + dz * 2, yaw);
      if (Math.floor(d / 14) % 2 === 0) put('lamp', x - px * 0.4, z - pz * 0.4, yaw);
    }
    if (len > 60 && best.inner >= 9 && hash(ax, bz) < 0.55) {
      const x = (ax + bx) / 2, z = (az + bz) / 2;
      if (!buildingAt(map, x, z, 3) && !onRoad(map, x, z, 3.5)) {
        addBuilding(map, { x, z, w: 3.4, d: 3.4, h: 3.2, rot: yaw, c: Math.cos(yaw), s: Math.sin(yaw), rad: 2.4, tint: Math.floor(hash(x, z) * 6), style: 1, face: 1, kiosk: true });
        for (const k of [-1, 1]) {
          const tx = x + dx * k * 5.5, tz = z + dz * k * 5.5;
          for (const sd of [-1, 1]) {
            const tx2 = tx + -dz * sd * 1.8, tz2 = tz + dx * sd * 1.8;
            if (buildingAt(map, tx2, tz2, 0.8) || onRoad(map, tx2, tz2, 1)) continue;
            map.cafeTables.push({ x: tx2, z: tz2, umbrella: true, color: 2, shop: 'kiosk' });
            for (const s2 of [-1, 1]) {
              const cx2 = tx2 + dx * s2 * 0.75, cz2 = tz2 + dz * s2 * 0.75;
              map.cafes.push({ x: cx2, z: cz2, yaw: Math.atan2(tx2 - cx2, tz2 - cz2) });
            }
          }
        }
      }
    }
  }
}

// lamps, traffic lights, bus stops and bins along the streets
function placeStreetThings(map, json) {
  const free = (x, z, r = 0.4) => x > 3 && z > 3 && x < map.w - 3 && z < map.h - 3 && !onRoad(map, x, z, r) && !buildingAt(map, x, z, r) && x > coastAt(map, z) + 4;
  for (const r of map.roads) {
    if (r.width < 7) continue;
    let carry = 0;
    for (let i = 1; i < r.pts.length; i++) {
      const a = r.pts[i - 1], p = r.pts[i];
      const len = Math.hypot(p[0] - a[0], p[1] - a[1]);
      if (len < 0.5) continue;
      const dx = (p[0] - a[0]) / len, dz = (p[1] - a[1]) / len, yaw = Math.atan2(dx, dz);
      const gapL = r.width >= 12 ? 26 : 32;
      let d = carry;
      for (; d < len; d += gapL) {
        const k = Math.round((d + r.id * 13) / gapL);
        for (const side of r.width >= 12 ? [1, -1] : [k % 2 ? 1 : -1]) {
          const off = r.width / 2 + 0.55;
          const x = a[0] + dx * d - dz * off * side, z = a[1] + dz * d + dx * off * side;
          if (free(x, z, 0.3)) map.street.push({ type: 'lamp', x, z, yaw: yaw + (side > 0 ? Math.PI / 2 : -Math.PI / 2) });
          // a green municipal bin now and then, a little further in
          if (hash(x, z) < 0.12) { const bx = a[0] + dx * (d + 3) - dz * (off + 0.6) * side, bz = a[1] + dz * (d + 3) + dx * (off + 0.6) * side; if (free(bx, bz, 0.3)) map.street.push({ type: 'bin', x: bx, z: bz, yaw }); }
        }
      }
      carry = d - len;
    }
  }
  // the big green municipal dumpsters, by the front of some apartment blocks
  for (const b of map.buildings) {
    if (!b.real || b.shops || b.landmark || b.h > 30 || hash(b.x * 0.3, b.z * 0.7) > 0.06) continue;
    const f = b.face || 1, [x, z] = W(b, f * (b.w / 2 + 1.1), b.d / 2 - 1.2);
    if (free(x, z, 0.8)) map.street.push({ type: 'dumpster', x, z, yaw: b.rot });
  }
  // real traffic lights: a pole on the kerb next to each one
  for (const s of Array.isArray(json?.signals) ? json.signals : []) {
    if (!Array.isArray(s) || !Number.isFinite(s[0]) || !Number.isFinite(s[1])) continue;
    const n = nearestRoad(map, s[0], s[1]);
    if (!n || n.d > 12) continue;
    const sg = n.road.pts, a = sg[n.i], b = sg[n.i + 1];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, dx = (b[0] - a[0]) / len, dz = (b[1] - a[1]) / len;
    for (const side of [1, -1]) {
      const off = n.road.width / 2 + 0.7;
      const x = n.x - dz * off * side - dx * 3 * side, z = n.z + dx * off * side - dz * 3 * side;
      if (free(x, z, 0.2)) map.street.push({ type: 'light', x, z, yaw: Math.atan2(dx, dz) + (side > 0 ? Math.PI / 2 : -Math.PI / 2), arm: Math.min(4, n.road.width / 2) });
    }
  }
  // real bus stops: a shelter on the pavement, its back to the buildings
  for (const s of Array.isArray(json?.busStops) ? json.busStops : []) {
    if (!Array.isArray(s) || !Number.isFinite(s[0]) || !Number.isFinite(s[1])) continue;
    const n = nearestRoad(map, s[0], s[1]);
    if (!n || n.d > 25 || n.road.width < 7) continue;
    const sg = n.road.pts, a = sg[n.i], b = sg[n.i + 1];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, dx = (b[0] - a[0]) / len, dz = (b[1] - a[1]) / len;
    const side = ((s[0] - n.x) * -dz + (s[1] - n.z) * dx) >= 0 ? 1 : -1;
    for (const off of [n.road.width / 2 + 1.9, n.road.width / 2 + 1.5]) {
      const x = n.x - dz * off * side, z = n.z + dx * off * side;
      const ok = free(x, z, 0.9) && free(x + dx * 2, z + dz * 2, 0.6) && free(x - dx * 2, z - dz * 2, 0.6);
      if (ok) { map.street.push({ type: 'bus', x, z, yaw: Math.atan2(-dz * side, dx * side) + Math.PI }); break; }
    }
  }
}

// umbrellas and sunbeds, lifeguard huts, showers, wooden walkways and beach bars; benches and lamps on the promenade
function placeBeach(map) {
  for (let z = 15, i = 0; z < map.h - 15; z += 9, i++) {
    const c = coastAt(map, z);
    if (c <= 6 || shoreAt(map, z) !== 'beach') continue;
    if (i % 44 === 5) { map.beachSpots.push({ type: 'lifeguard', x: c + 24, z, yaw: -Math.PI / 2 }); continue; }
    if (i % 22 === 11) { map.beachSpots.push({ type: 'walkway', x: c + 38, z, yaw: -Math.PI / 2, len: 44 }); continue; }
    if (i % 44 === 27) { map.beachSpots.push({ type: 'bar', x: c + 48, z, yaw: -Math.PI / 2 }); continue; }
    if (i % 13 === 6) map.beachSpots.push({ type: 'shower', x: c + 56, z, yaw: 0 });
    const x = c + 16 + hash(i, 40) * 36;
    if (onRoad(map, x, z, 2) || buildingAt(map, x, z, 1)) continue;
    map.beachSpots.push({ type: 'umbrella', x, z, yaw: -Math.PI / 2, color: i % 5 });
  }
  for (let z = 10; z < map.h - 10; z += 24) {
    const c = coastAt(map, z);
    if (c <= 6 || shoreAt(map, z) === 'port') continue;   // the promenade runs along the beaches, the park and the rocks
    for (const [type, dx, yaw] of [['lamp', 63, Math.PI / 2], ['bench', 74.3, -Math.PI / 2]]) {
      const x = c + dx, zz = type === 'bench' ? z + 12 : z;
      if (!onRoad(map, x, zz, 0.5) && !buildingAt(map, x, zz, 0.6)) map.street.push({ type, x, z: zz, yaw });
    }
  }
}

// ======================= Israeli extras =======================
// Food you can buy at the counter (E), and what it does for you. 'he' is the Hebrew name on the prompt.
export const FOOD = {
  falafel: { en: 'Falafel in pita', he: 'פלאפל בפיתה', price: 18, hp: 35 }, shawarma: { en: 'Shawarma in laffa', he: 'שווארמה בלאפה', price: 32, hp: 55 },
  hummus: { en: 'Hummus plate', he: 'צלחת חומוס', price: 24, hp: 45 }, pizza: { en: 'Pizza slice', he: 'משולש פיצה', price: 14, hp: 25 },
  burger: { en: 'Burger', he: 'המבורגר', price: 45, hp: 60 }, kiosk: { en: 'Chocolate milk in a bag', he: 'שוקו בשקית', price: 8, hp: 15 },
  icecream: { en: 'Ice cream', he: 'גלידה', price: 16, hp: 15 }, juice: { en: 'Fresh orange juice', he: 'מיץ תפוזים סחוט', price: 15, hp: 20 },
  bakery: { en: 'Bourekas', he: 'בורקס', price: 12, hp: 20 }, cafe: { en: 'Cafe hafuch', he: 'הפוך גדול', price: 14, hp: 12 },
};
// places that send out deliveries
export const DELIVERS = new Set(['falafel', 'shawarma', 'hummus', 'pizza', 'burger']);
export const GYM_SPOT = [32.0838, 34.7688];        // the outdoor fitness park on the promenade by Gordon beach
export const BEACH_START = [32.0822, 34.7690];     // where "start at the beach" puts you (Gordon / Frishman)
export const DRUMMERS = [32.0702, 34.7628];        // the drum circle on the sand by the old Dolphinarium

function spotGrid(list, cell = 40) {
  const g = new Map();
  for (const s of list) { const k = Math.floor(s.x / cell) * 4096 + Math.floor(s.z / cell); if (!g.has(k)) g.set(k, []); g.get(k).push(s); }
  return g;
}
export function spotsNear(map, x, z, r, grid = map.spotGrid) {
  const out = [];
  if (!grid) return out;
  const c0 = Math.floor((x - r) / 40), c1 = Math.floor((x + r) / 40), d0 = Math.floor((z - r) / 40), d1 = Math.floor((z + r) / 40);
  for (let cx = c0; cx <= c1; cx++) for (let cz = d0; cz <= d1; cz++) for (const s of grid.get(cx * 4096 + cz) || []) if (Math.hypot(s.x - x, s.z - z) <= r) out.push(s);
  return out;
}

function placeIsrael(map, addBuilding) {
  map.shopSpots = []; map.garages = []; map.cranes = []; map.bridges = []; map.courts = []; map.gym = []; map.beachSigns = []; map.stallSpots = [];
  if (map.origin) placeDizengoffCenter(map, addBuilding);
  const used = new Set();
  for (const b of map.buildings) {
    if (b.stall) { map.stallSpots.push({ x: b.x, z: b.z }); continue; }
    if (b.kiosk) { const [x, z] = W(b, 2.6, 0); map.shopSpots.push({ kind: 'kiosk', x, z, yaw: b.rot + Math.PI / 2 }); continue; }
    // garages: a worn workshop block on a street, one in each part of town
    if (b.real && !b.landmark && !b.shops && b.h < 14 && b.w >= 7 && b.d >= 8 && b.road && b.roadD < 18 && b.road.width >= 7
      && (b.style === STYLE.WORN || b.style === STYLE.SIXTIES || b.style === STYLE.OLD || b.style === STYLE.HANGAR) && hash(b.x * 0.71, b.z * 1.3) < 0.18) {
      const k = 'g' + Math.floor(b.x / 600) + ',' + Math.floor(b.z / 600);
      if (!used.has(k)) {
        const f = b.face || 1, [x, z] = W(b, f * (b.w / 2 + 3.2), 0);
        if (!buildingAt(map, x, z, 1)) { used.add(k); b.garage = true; map.garages.push({ x, z, yaw: b.rot + (f > 0 ? Math.PI / 2 : -Math.PI / 2), b }); }
      }
    }
    if (b.shops) {
      const f = b.face || 1, n = b.shops.length;
      b.shops.forEach((k, i) => {
        const kind = SHOP_KINDS[k];
        if (!FOOD[kind]) return;
        const [x, z] = W(b, f * (b.w / 2 + 1.3), -b.d / 2 + (i + 0.5) * b.d / n);
        map.shopSpots.push({ kind, x, z, yaw: b.rot + (f > 0 ? Math.PI / 2 : -Math.PI / 2) });
      });
    }
    // construction sites with tower cranes: the Tel Aviv skyline is never without them
    if (b.real && !b.landmark && !b.shops && !b.garage && b.h >= 9 && b.h <= 45 && b.w >= 14 && b.d >= 14 && hash(b.x * 0.37, b.z * 0.91) < 0.09
      && ['center', 'towers', 'north', 'florentin', 'sarona', 'nevetzedek', 'jaffa'].includes(b.zone)) {
      const k = 'c' + Math.floor(b.x / 420) + ',' + Math.floor(b.z / 420);
      if (!used.has(k)) {
        used.add(k);
        b.site = true; b.pilotis = false; b.roof = 'flat';
        const r = hash(b.z, b.x * 3), [x, z] = W(b, -(b.w / 2 - 2.5), b.d / 2 - 2.5);
        map.cranes.push({ x, z, h: Math.max(b.h + 18, b.zone === 'towers' ? 70 + r * 50 : 38 + r * 22), yaw: r * Math.PI * 2, jib: 26 + r * 16, color: r < 0.75 ? 0 : 1 });
      }
    }
  }
  map.spotGrid = spotGrid(map.shopSpots);
  placeBeachFun(map);
  placeKioskRoom(map, addBuilding);
  placeParks(map, addBuilding);
}

// Dizengoff Center: the old mall in two halves on both sides of Dizengoff Street, joined by a bridge over the road
function placeDizengoffCenter(map, addBuilding) {
  const [x0, z0] = toXZ(map, 32.0753, 34.7752);
  if (x0 < 50 || z0 < 50 || x0 > map.w - 50 || z0 > map.h - 50) return;
  const n = nearestRoad(map, x0, z0);
  if (!n || n.d > 25 || !/Dizengoff/i.test(n.road.name)) return;
  const rot = n.dir, ux = Math.sin(rot), uz = Math.cos(rot), px = Math.cos(rot), pz = -Math.sin(rot);
  const ends = [];
  for (const side of [1, -1]) {
    let w = 34, d = 64, edge = n.road.width / 2;
    // the street may be two carriageways: start past all of it
    while (edge < 30 && [-20, 0, 20].some((a) => onRoad(map, n.x + px * edge * side + ux * a, n.z + pz * edge * side + uz * a, 0.3))) edge += 1;
    for (let k = 0; k < 24; k++) {
      const shift = [0, 12, -12, 22, -22, 32][k % 6], off = edge + 2 + w / 2, cx = n.x + px * off * side + ux * shift, cz = n.z + pz * off * side + uz * shift;
      let ok = true;
      for (const [u, v] of [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const lx = u * w / 2, lz = v * d / 2;
        if (onRoad(map, cx + lx * Math.cos(rot) + lz * ux, cz - lx * Math.sin(rot) + lz * uz, 0.5)) { ok = false; break; }
      }
      if (ok) {
        const b = { x: cx, z: cz, w, d, h: 17, rot, c: Math.cos(rot), s: Math.sin(rot), rad: Math.hypot(w, d) / 2, tint: 0, style: 2, face: -side, landmark: 'dizcenter', side };
        addBuilding(map, b);
        ends.push([cx - px * side * w / 2, cz - pz * side * w / 2]);
        break;
      }
      if (k % 6 === 5) { w *= 0.85; d *= 0.85; }
    }
  }
  if (ends.length === 2) map.bridges.push({ ax: ends[0][0], az: ends[0][1], bx: ends[1][0], bz: ends[1][1], y: 7, w: 3.6 });
  map.dizCenter = { x: n.x, z: n.z, yaw: rot };
}

// volleyball courts on the sand, the fitness park by the promenade, and "to the beach" signs in the streets
function placeBeachFun(map) {
  if (!map.origin) return;
  const clearSpots = (x, z, hw, hd) => { map.beachSpots = map.beachSpots.filter((s) => !(Math.abs(s.x - x) < hw + (s.type === 'walkway' ? 22 : 2) && Math.abs(s.z - z) < hd + 2)); };
  // beach volleyball and footvolley courts, and circles kicking a football up in the air
  for (const [lat, kind] of [[32.0868, 'volley'], [32.0857, 'foot'], [32.0846, 'volley'], [32.0815, 'volley'], [32.0803, 'foot'], [32.0790, 'volley'],
    [32.0768, 'foot'], [32.0755, 'volley'], [32.0725, 'foot'], [32.0712, 'volley']]) {
    const z = toXZ(map, lat, 34.77)[1], c = coastAt(map, z);
    if (c <= 6 || shoreAt(map, z) !== 'beach') continue;
    const x = c + 27;
    if (onRoad(map, x, z, 9) || buildingAt(map, x, z, 9)) continue;
    clearSpots(x, z, 6, 10);
    map.courts.push({ x, z, kind });
  }
  for (const lat of [32.0874, 32.0852, 32.0828, 32.0809, 32.0784, 32.0761, 32.0738, 32.0718]) {
    const z = toXZ(map, lat, 34.77)[1], c = coastAt(map, z);
    if (c <= 6 || shoreAt(map, z) !== 'beach') continue;
    const x = c + 12;
    if (onRoad(map, x, z, 4) || buildingAt(map, x, z, 4)) continue;
    clearSpots(x, z, 3.5, 3.5);
    map.courts.push({ x, z, kind: 'circle' });
  }
  {
    const z = toXZ(map, GYM_SPOT[0], GYM_SPOT[1])[1], c = coastAt(map, z);
    if (c > 6 && shoreAt(map, z) === 'beach') {
      const x = c + 50;
      clearSpots(x, z, 7, 9);
      map.gym.push({ type: 'pullup', x, z: z - 5 }, { type: 'pullup', x: x + 3, z: z - 5 }, { type: 'bars', x, z: z + 1 }, { type: 'bars', x: x + 3.5, z: z + 1 },
        { type: 'rings', x: x - 3, z: z + 6 }, { type: 'pullup', x: x + 4, z: z + 6 });
      map.gymPark = { x: x + 0.5, z, w: 14, d: 18 };
    }
  }
  // signs: on streets leading to the sea, a few blocks inland
  const taken = new Set();
  for (const s of map.segs) {
    if (s.road.width < 7) continue;
    const mx = (s.ax + s.bx) / 2, mz = (s.az + s.bz) / 2, c = coastAt(map, mz);
    if (c <= 6 || shoreAt(map, mz) !== 'beach') continue;
    const inland = mx - c;
    if (inland < 110 || inland > 900) continue;
    const len = Math.hypot(s.bx - s.ax, s.bz - s.az);
    if (len < 20 || Math.abs(s.bx - s.ax) < Math.abs(s.bz - s.az) * 1.5) continue;   // streets running towards the sea
    const k = Math.floor(mz / 160) + ',' + Math.floor(inland / 280);
    if (taken.has(k)) continue;
    const dx = (s.bx - s.ax) / len, dz = (s.bz - s.az) / len, off = s.road.width / 2 + 1.1;
    for (const side of [1, -1]) {
      const x = mx - dz * off * side, z = mz + dx * off * side;
      if (onRoad(map, x, z, 0.3) || buildingAt(map, x, z, 0.5)) continue;
      taken.add(k);
      map.beachSigns.push({ x, z, yaw: Math.atan2(dx, dz), dist: Math.round(inland / 50) * 50 });
      break;
    }
  }
}

// The inside of a kiosk (פיצוציה): one small room, built in an empty lot at the edge of the map and drawn high above the
// city (ROOM.depth), so it is out of sight of the street. Its walls are real walls for the game; the city does not draw them.
export const ROOM = { w: 9, d: 7, depth: 300, door: 0.9 };   // depth: the height the room is drawn at (high above the city, out of sight)
function placeKioskRoom(map, addBuilding) {
  if (!map.origin) return;
  let spot = null;
  for (let x = 100; x < map.w - 100 && !spot; x += 40) for (let z = map.h - 100; z > 100 && !spot; z -= 40) {
    if (x < coastAt(map, z) + 150 || onRoad(map, x, z, 45)) continue;
    let ok = true;
    for (let a = -14; a <= 14 && ok; a += 2) for (let b = -12; b <= 12 && ok; b += 2) if (buildingAt(map, x + a, z + b, 0.5)) ok = false;
    if (ok) spot = [x, z];
  }
  if (!spot) return;
  const [x, z] = spot, hw = ROOM.w / 2, hd = ROOM.d / 2, h = ROOM.depth + 4.2, t = 0.4;
  const wall = (cx, cz, w, d, hh = h) => addBuilding(map, { x: x + cx, z: z + cz, w, d, h: hh, rot: 0, c: 1, s: 0, rad: Math.hypot(w, d) / 2, tint: 0, style: 1, face: 1, interior: true });
  wall(0, -hd - t / 2, ROOM.w + 2 * t, t);                                    // back
  wall(-hw - t / 2, 0, t, ROOM.d); wall(hw + t / 2, 0, t, ROOM.d);           // sides
  const side = (ROOM.w - 2 * ROOM.door) / 2;
  wall(-hw + side / 2, hd + t / 2, side, t); wall(hw - side / 2, hd + t / 2, side, t);   // front, with the door in the middle
  wall(0, -1.65, 4.4, 0.7, ROOM.depth + 1.1);                                // the counter
  wall(hw - 0.45, -0.5, 0.9, 5, ROOM.depth + 2.2);                           // the drinks fridges
  wall(-hw + 0.35, -0.5, 0.7, 5, ROOM.depth + 2.0);                          // the snack shelves
  map.room = { x, z };
}

// ---- small parks and gardens (the real ones from the map): trees, paths, benches, a playground, a fenced dog park,
// a drinking fountain; the people relaxing on the grass are added near you by sim/israel.js ----
function inPoly(poly, x, z) {
  let inside = false;
  for (let i = 0, j = poly.length - 2; i < poly.length; j = i, i += 2) {
    const xi = poly[i], zi = poly[i + 1], xj = poly[j], zj = poly[j + 1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
function placeParks(map, addBuilding) {
  map.parkThings = []; map.parkPaths = []; map.parkSpots = [];
  map.parks.forEach((poly, k) => {
    let a = 0, cx = 0, cz = 0, x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < poly.length; i += 2) {
      const j = (i + 2) % poly.length;
      a += poly[i] * poly[j + 1] - poly[j] * poly[i + 1];
      x0 = Math.min(x0, poly[i]); x1 = Math.max(x1, poly[i]); z0 = Math.min(z0, poly[i + 1]); z1 = Math.max(z1, poly[i + 1]);
    }
    const area = Math.abs(a / 2);
    if (area < 300 || area > 250000) return;
    cx = (x0 + x1) / 2; cz = (z0 + z1) / 2;
    const free = (x, z, r) => inPoly(poly, x, z) && !onRoad(map, x, z, r) && !buildingAt(map, x, z, r) && x > coastAt(map, z) + 5;
    let seed = 0;
    const rnd = () => hash(k * 7.3 + seed, (seed++) * 3.1 + k);
    const somewhere = (r, tries = 14) => { for (let t = 0; t < tries; t++) { const x = x0 + rnd() * (x1 - x0), z = z0 + rnd() * (z1 - z0); if (free(x, z, r)) return [x, z]; } return null; };
    // a path across the middle, both ways, with benches along it (only when the real paths are not known)
    if (area > 900 && !map.realParks) for (const [dx, dz] of [[1, 0], [0, 1]]) {
      let a0 = null, last = null;
      const span = dx ? x1 - x0 : z1 - z0;
      for (let t = 0; t <= span; t += 2) {
        const x = dx ? x0 + t : cx, z = dz ? z0 + t : cz, ok = inPoly(poly, x, z) && !onRoad(map, x, z, 0.5);
        if (ok && !a0) a0 = [x, z];
        if (ok) last = [x, z];
        if ((!ok || t + 2 > span) && a0 && last && Math.hypot(last[0] - a0[0], last[1] - a0[1]) > 8) {
          map.parkPaths.push({ ax: a0[0], az: a0[1], bx: last[0], bz: last[1], w: 2.4 });
          const len = Math.hypot(last[0] - a0[0], last[1] - a0[1]);
          for (let d = 6; d < len - 4; d += 12) {
            const bx = a0[0] + dx * d + dz * 2.2, bz = a0[1] + dz * d + dx * 2.2;
            if (free(bx, bz, 0.6)) { const yaw = dx ? Math.PI : -Math.PI / 2; map.street.push({ type: 'bench', x: bx, z: bz, yaw }); map.parkSpots.push({ kind: 'bench', x: bx, z: bz, yaw: yaw + Math.PI }); }
          }
          a0 = null;
        }
        if (!ok) a0 = null;
      }
    }
    // trees
    const nTrees = map.realTrees ? 0 : Math.min(28, Math.floor(area / 260));
    for (let t = 0; t < nTrees; t++) {
      const q = somewhere(1.5);
      if (!q || map.parkPaths.some((pth) => segD(pth, q[0], q[1]) < 2.2)) continue;
      const kind = rnd() < 0.18 ? 'palm' : rnd() < 0.4 ? 'ficus' : 'tree';
      addBuilding(map, { x: q[0], z: q[1], w: 0.5, d: 0.5, h: kind === 'palm' ? 7 + rnd() * 3 : 5 + rnd() * 3, rot: 0, c: 1, s: 0, rad: 0.36, tint: Math.floor(rnd() * 3), tree: true, kind });
    }
    // places on the grass to lie or sit
    for (let t = 0; t < Math.min(8, Math.floor(area / 400)); t++) { const q = somewhere(1.2); if (q) map.parkSpots.push({ kind: 'grass', x: q[0], z: q[1], yaw: rnd() * 6.28 }); }
    if (map.realParks && area < 2500) return;   // small real gardens: their own facilities come from the data (sim/places.js)
    if (area > 1200 && rnd() < (map.realParks ? 0.25 : 0.6)) { const q = somewhere(5); if (q) map.parkThings.push({ type: 'playground', x: q[0], z: q[1], yaw: 0 }); }
    if (area > 2500 && rnd() < (map.realParks ? 0.1 : 0.4)) {
      const q = somewhere(9);
      if (q && free(q[0] - 7, q[1] - 5, 0.5) && free(q[0] + 7, q[1] + 5, 0.5) && free(q[0] - 7, q[1] + 5, 0.5) && free(q[0] + 7, q[1] - 5, 0.5)) {
        map.parkThings.push({ type: 'dogpark', x: q[0], z: q[1], w: 14, d: 10 });
        // the fence is a real fence (dogs and people go round it); a gate gap in the south side
        const fence = (x, z, w, d) => addBuilding(map, { x, z, w, d, h: 1.2, rot: 0, c: 1, s: 0, rad: Math.hypot(w, d) / 2, tint: 0, style: 1, face: 1, fence: true });
        fence(q[0], q[1] - 5, 14, 0.15); fence(q[0] - 7, q[1], 0.15, 10); fence(q[0] + 7, q[1], 0.15, 10);
        fence(q[0] - 4.25, q[1] + 5, 5.5, 0.15); fence(q[0] + 4.25, q[1] + 5, 5.5, 0.15);
      }
    }
    if (area > 700 && rnd() < 0.7) { const q = somewhere(1); if (q) map.parkThings.push({ type: 'water', x: q[0], z: q[1], yaw: 0 }); }
  });
}
function segD(sg, x, z) {
  const dx = sg.bx - sg.ax, dz = sg.bz - sg.az, l2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((x - sg.ax) * dx + (z - sg.az) * dz) / l2));
  return Math.hypot(sg.ax + dx * t - x, sg.az + dz * t - z);
}
