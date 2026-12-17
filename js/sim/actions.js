// Action missions: short (1-4 minutes), replayable, started from a letter marker in the street (walk or drive into it,
// press F), never by surprise and never two at once. Each has one plain instruction (m.guide for the HUD's "➜" line,
// the yellow column and the GPS), a fail condition, a reward and a result card (time, kills, cash, grade ★-★★★).
// Fail = "Retry (F)" for a while, from the marker. Kinds (KINDS): street race, fight club, corner clear, takedown,
// turf war, drive-by, demolition, rampage, escape run, getaway driver.
// world.action (the one running), world.actionMarks (the markers, for the map and the renderer),
// world.actionRetry, world.lastResult. Events: actionStart {kind}, actionDone / actionFail {result}.
// Also runs the rival crews every step (sim/crews.js). Pure logic.
import { angleTo } from './geom.js';
import { nearestRoad, randomRoadPointNear, resolveCircle, shopNear } from './map.js';
import { toXZ } from './plan.js';
import { emit, heatLevel, HEAT_LEVELS } from './score.js';
import { findRoute } from './gps.js';
import { spawnVehicle } from './vehicle.js';
import { spawnPed } from './ped.js';
import { CREWS, crewsOf, stepCrews, addCorner, removeCorner, crewCar, spawnMember, sendBackup, startTurf } from './crews.js';
import { ROUTES, startRace, stepRace, endRace, nextCp, RACE } from './racing.js';
import { LADDER, startBox, stepBoxing, endBox } from './boxing.js';

// letter, career level it opens at (0 = from the start), the map colour, who sends it, title, the pitch
export const KINDS = {
  race: { letter: 'R', tier: 0, color: '#3ad0ff', reward: 300, par: 0, from: ['Tzipi from the garage', 'ציפי מהמוסך'], en: 'Street race', he: 'מרוץ רחוב',
    pitch: ['Racing tonight. Bring a car, bring cash. Winner takes the pot.', 'יש מרוץ הערב. תביא אוטו, תביא כסף. המנצח לוקח הכל.'] },
  box: { letter: 'B', tier: 0, color: '#ff4a6a', reward: 0, par: 0, from: ['Coach Moshe', 'המאמן משה'], en: 'Fight club', he: 'מועדון קרבות',
    pitch: ['Got a fight for you. Fists only. Click to jab, hold for a big one, Space to block.', 'יש לי קרב בשבילך. רק אגרופים. קליק למכה, להחזיק למכה חזקה, רווח לחסימה.'] },
  corner: { letter: 'C', tier: 0, color: '#ff7a1a', reward: 500, par: 90, from: ['Dudu', 'דודו'], en: 'Corner clear', he: 'לנקות פינה',
    pitch: ['A crew took over a corner. Clear them out. They will call friends.', 'חבורה השתלטה על פינה. תנקה אותם. הם יקראו לחברים.'] },
  takedown: { letter: 'T', tier: 0, color: '#ff3a3a', reward: 600, par: 60, from: ['Uncle Shuki', 'הדוד שוקי'], en: 'Takedown', he: 'חיסול רכב',
    pitch: ['A crew car is running home with my money. Ram it or shoot it before it gets there.', 'רכב של חבורה בורח הביתה עם הכסף שלי. תתנגש בו או תירה לפני שהוא מגיע.'] },
  turf: { letter: 'W', tier: 1, color: '#c06bff', reward: 700, par: 90, from: ['Dudu', 'דודו'], en: 'Turf war', he: 'מלחמת שטח',
    pitch: ['Two crews are shooting it out. Help our side, or take what is left.', 'שתי חבורות יורות אחת על השנייה. תעזור לצד שלנו, או תיקח מה שנשאר.'] },
  demolition: { letter: 'X', tier: 1, color: '#ffb23a', reward: 800, par: 70, from: ['Gadi Boom', 'גדי בום'], en: 'Demolition', he: 'פיצוצים',
    pitch: ['Three crew cars, parked nice and shiny. Blow them up. The crate has what you need.', 'שלוש מכוניות של חבורה, חונות ומבריקות. תפוצץ אותן. בארגז יש מה שצריך.'] },
  rampage: { letter: 'M', tier: 2, color: '#ff2a8a', reward: 600, par: 0, from: ['Gadi Boom', 'גדי בום'], en: 'Rampage', he: 'השתוללות',
    pitch: ['A crate of toys and a whole crew coming at you. Make it loud.', 'ארגז צעצועים וחבורה שלמה עליך. שיהיה רועש.'] },
  driveby: { letter: 'D', tier: 3, color: '#ff6a00', reward: 800, par: 60, from: ['Dudu', 'דודו'], en: 'Drive-by', he: 'ירי מרכב',
    pitch: ['Three corners in 90 seconds. You drive, you shoot (click).', 'שלוש פינות ב-90 שניות. אתה נוהג, אתה יורה (קליק).'] },
  getaway: { letter: 'G', tier: 3, color: '#45e07a', reward: 1200, par: 150, from: ['The Twins', 'התאומים'], en: 'Getaway driver', he: 'נהג מילוט',
    pitch: ['We do the shop, you do the driving. Engine running, then lose the police.', 'אנחנו עושים את החנות, אתה נוהג. מנוע דולק, ואז בורחים מהמשטרה.'] },
  escape: { letter: 'E', tier: 4, color: '#ffe14a', reward: 1000, par: 120, from: ['Mom', 'אמא'], en: 'Escape run', he: 'מרוץ בריחה',
    pitch: ['Dinner is on the table. The whole police force is after you. Come home NOW.', 'האוכל על השולחן. כל המשטרה אחריך. תבוא הביתה עכשיו.'] },
};
export const KIND_IDS = Object.keys(KINDS);
export const RETRY_TIME = 20, MARK_R = 4, MARK_R_CAR = 7;
export const LIMIT = { race: 300, box: 240, corner: 240, takedown: 150, turf: 180, demolition: 120, rampage: 75, driveby: 90, getaway: 240, escape: 240 };
const FIGHT_SPOTS = [[32.0818, 34.7672], [32.0563, 34.7712], [32.0648, 34.7694], [32.0818, 34.7672]];
const SPOTS = {
  corner: [[32.0577, 34.7676], [32.0657, 34.7716], [32.0545, 34.7572], [32.0893, 34.7812], [32.0772, 34.7888]],
  takedown: [[32.0722, 34.7745]], turf: [[32.0592, 34.7690]], demolition: [[32.0560, 34.7620]], rampage: [[32.0765, 34.7745]],
  driveby: [[32.0650, 34.7740]], getaway: [[32.0705, 34.7765]], escape: [[32.0480, 34.7560]],
};
const CORNER_CREW = ['graffiti', 'lions', 'hawks', 'pool', 'towers'];
const RACE_BET = [100, 150, 250, 400, 600];
const tierOf = (world) => (world.gear && world.gear.tier) || 0;
const wins = (world, k) => (world.actWins && world.actWins[k]) || 0;

// ---------- where the markers are ----------
function roadSpot(map, i) {
  const r = map.roads[i % map.roads.length], k = (i * 0.29 + 0.12) % 1, n = r.pts.length - 1, j = Math.min(n - 1, Math.floor(k * n)), f = k * n - j;
  return [r.pts[j][0] + (r.pts[j + 1][0] - r.pts[j][0]) * f, r.pts[j][1] + (r.pts[j + 1][1] - r.pts[j][1]) * f];
}
function kerb(map, x, z) {
  const n = nearestRoad(map, x, z);
  if (!n) return { x, z, dir: 0 };
  const o = (n.road.width || 8) / 2 + 1.6, s = (x - n.x) * Math.cos(n.dir) - (z - n.z) * Math.sin(n.dir) >= 0 ? 1 : -1;
  const r = resolveCircle(map, n.x + Math.cos(n.dir) * o * s, n.z - Math.sin(n.dir) * o * s, 0.4);
  return { x: r.x, z: r.z, dir: n.dir, rx: n.x, rz: n.z };
}
function spotFor(world, kind) {
  const map = world.map, tier = tierOf(world), i = KIND_IDS.indexOf(kind);
  let ll = null;
  if (kind === 'race') ll = ROUTES[wins(world, 'race') % ROUTES.length].pts[0];
  else if (kind === 'box') ll = FIGHT_SPOTS[Math.min(wins(world, 'box'), LADDER.length - 1)];
  else if (kind === 'corner') ll = SPOTS.corner[Math.min(tier, SPOTS.corner.length - 1)];
  else ll = SPOTS[kind][0];
  if (kind === 'race' && map.origin) { const [x, z] = toXZ(map, ll[0], ll[1]); const n = nearestRoad(map, x, z); return n ? { x: n.x, z: n.z, dir: n.dir, rx: n.x, rz: n.z } : { x, z, dir: 0 }; }
  const [x, z] = map.origin ? toXZ(map, ll[0], ll[1]) : roadSpot(map, i * 3 + 1);
  return kerb(map, x, z);
}
// the markers: refreshed now and then (they move when a series goes on or a level opens)
export function actionMarks(world, force = false) {
  const key = tierOf(world) + '|' + wins(world, 'race') + '|' + wins(world, 'box');
  if (!force && world.actionMarks && world.actMarkKey === key) return world.actionMarks;
  world.actMarkKey = key;
  world.actionMarks = KIND_IDS.map((kind) => {
    const K = KINDS[kind], s = spotFor(world, kind);
    return { kind, letter: K.letter, color: K.color, x: s.x, z: s.z, dir: s.dir, rx: s.rx ?? s.x, rz: s.rz ?? s.z, open: tierOf(world) >= K.tier, tier: K.tier, en: K.en, he: K.he };
  });
  return world.actionMarks;
}
export const markOf = (world, kind) => actionMarks(world).find((q) => q.kind === kind);
export function nearestMark(world, kinds = null) {
  const p = world.player;
  let best = null, bd = Infinity;
  for (const q of actionMarks(world)) {
    if (!q.open || (kinds && !kinds.includes(q.kind))) continue;
    const d = Math.hypot(q.x - p.x, q.z - p.z);
    if (d < bd) { bd = d; best = q; }
  }
  return best;
}

// ---------- F at a marker ----------
export function missionAction(world) {
  const p = world.player;
  if (p.dead || world.action || world.box) return null;
  const r = world.actionRetry;
  if (r && world.t < r.until) return { type: 'mission', mission: true, retry: true, kind: r.kind, en: `Retry: ${KINDS[r.kind].en}`, he: `שוב: ${KINDS[r.kind].he}` };
  const reach = p.inVehicle ? MARK_R_CAR : MARK_R;
  for (const q of actionMarks(world)) {
    if (Math.hypot(q.x - p.x, q.z - p.z) > reach) continue;
    const K = KINDS[q.kind];
    if (!q.open) return { type: 'info', mission: true, en: `${K.en}: opens at career level ${K.tier + 1}`, he: `${K.he}: נפתח בשלב ${K.tier + 1}` };
    const why = blockedWhy(world, q.kind);
    if (why) return { type: 'info', mission: true, en: why[0], he: why[1] };
    const bet = betFor(world, q.kind);
    return { type: 'mission', mission: true, kind: q.kind, en: `${q.letter}: ${K.en}${bet ? ` (bet ₪${bet})` : ''}`, he: `${q.letter}: ${K.he}${bet ? ` (הימור ₪${bet})` : ''}` };
  }
  return null;
}
function blockedWhy(world, kind) {
  if (heatLevel(world) > 0) return ['Lose the police first', 'קודם תברח מהמשטרה'];
  if (world.rob || world.carJob || (world.mission && world.mission.job)) return ['Finish what you are doing first', 'קודם תסיים מה שאתה עושה'];
  if (kind === 'box' && world.player.inVehicle) return ['Get out of the car to fight', 'צא מהאוטו כדי להילחם'];
  const bet = betFor(world, kind);
  if (bet && world.money < bet) return [`You need ₪${bet} to bet`, `צריך ₪${bet} להימור`];
  return null;
}
export function betFor(world, kind) {
  if (kind === 'race') return RACE_BET[Math.min(tierOf(world), RACE_BET.length - 1)];
  if (kind === 'box') return LADDER[Math.min(wins(world, 'box'), LADDER.length - 1)].bet;
  return 0;
}
export function doMissionAction(world, act) {
  if (!act || act.type !== 'mission') return null;
  if (act.retry) {
    const q = markOf(world, act.kind), p = world.player;
    world.actionRetry = null;
    if (q) {
      if (p.inVehicle) { const v = p.inVehicle; v.x = q.rx; v.z = q.rz; v.speed = 0; v.yaw = q.dir || 0; p.x = v.x; p.z = v.z; }
      else { p.x = q.x; p.z = q.z; }
    }
  }
  return startAction(world, act.kind);
}

// ---------- start / end ----------
function base(world, kind) {
  const p = world.player, C = crewsOf(world);
  return { kind, t: 0, limit: LIMIT[kind], stage: 'go', kills0: C.kills, money0: world.money, peds: [], vehs: [], corners: [], guide: null, hud: null, score: 0, need: 0, done: 0, x: p.x, z: p.z, bet: 0 };
}
// a car for the jobs that need one: yours, or one parked right here
function giveCar(world, m) {
  const p = world.player;
  if (p.inVehicle && !p.inVehicle.dead && p.inVehicle.T.len >= 3) return p.inVehicle;
  if (p.inVehicle) { p.inVehicle.driver = null; p.inVehicle = null; }
  const n = nearestRoad(world.map, p.x, p.z);
  const v = spawnVehicle(world, 'car', n ? n.x : p.x, n ? n.z : p.z, n ? n.dir : p.yaw, 'player');
  v.shape = 'saloon';
  p.inVehicle = v; p.x = v.x; p.z = v.z;
  m.vehs.push(v.id); m.lent = v.id;
  return v;
}
const ahead = (world, x, z, dist, dir) => {
  const s = randomRoadPointNear(world.map, x + Math.sin(dir) * dist, z + Math.cos(dir) * dist, 0, 25, world.rng);
  return s || randomRoadPointNear(world.map, x, z, dist * 0.6, dist * 1.4, world.rng);
};
function far(world, x, z, rmin, rmax) {
  for (let k = 0; k < 20; k++) { const s = randomRoadPointNear(world.map, x, z, rmin, rmax, world.rng); if (s && Math.hypot(s.x - x, s.z - z) >= rmin * 0.9) return s; }
  return randomRoadPointNear(world.map, x, z, 0, rmax, world.rng);
}

export function startAction(world, kind) {
  const p = world.player, K = KINDS[kind];
  if (!K || world.action || world.box || p.dead) return null;
  const why = blockedWhy(world, kind);
  if (why) { emit(world, 'actionBlocked', p.x, p.z, { en: why[0], he: why[1] }); return null; }
  world.actionRetry = null;
  const m = base(world, kind), tier = tierOf(world), mark = markOf(world, kind);
  m.tier = tier; m.mx = mark ? mark.x : p.x; m.mz = mark ? mark.z : p.z;
  const ok = SETUP[kind](world, m, tier, mark);
  if (!ok) { cleanup(world, m); emit(world, 'actionBlocked', p.x, p.z, { en: 'Not now: try again in a moment', he: 'לא עכשיו: נסה עוד רגע' }); return null; }
  m.bet = betFor(world, kind);
  if (m.bet) world.money -= m.bet;
  m.money0 = world.money;
  world.action = m;
  m.dt = 0;
  STEP[kind](world, m, {});   // (fills in the first instruction)
  emit(world, 'actionStart', p.x, p.z, { kind, en: K.en, he: K.he });
  return m;
}

export function endAction(world, ok, why = '') {
  const m = world.action, p = world.player;
  if (!m) return null;
  const K = KINDS[m.kind], C = crewsOf(world);
  const kills = C.kills - m.kills0;
  let reward = 0, grade = 0;
  if (ok) {
    reward = m.prize != null ? m.prize : Math.round(K.reward * (1 + m.tier * 0.35) / 10) * 10;
    grade = m.grade || (K.par ? (m.t <= K.par * 0.75 ? 3 : m.t <= K.par ? 2 : 1) : 1);
    world.money += reward;
  }
  const result = { kind: m.kind, ok, why, time: Math.round(m.t), kills, cash: Math.max(0, world.money - m.money0), reward, grade, bet: m.bet, place: m.place || 0, score: m.score, need: m.need, extra: m.extra || null, en: K.en, he: K.he };
  cleanup(world, m);
  world.action = null;
  world.lastResult = result;
  if (!ok) world.actionRetry = { kind: m.kind, until: world.t + RETRY_TIME };
  emit(world, ok ? 'actionDone' : 'actionFail', p.x, p.z, { result });
  return result;
}
function cleanup(world, m) {
  const p = world.player;
  if (m.kind === 'race') endRace(world);
  if (m.kind === 'box') endBox(world);
  const ids = new Set(m.peds);
  for (const c of m.corners) { for (const id of c.members) ids.add(id); }
  for (const q of world.peds) if ((q.group && m.groups && m.groups.includes(q.group))) ids.add(q.id);
  world.peds = world.peds.filter((q) => !(ids.has(q.id) && q.state !== 'dead'));
  for (const c of m.corners) { c.members = []; removeCorner(world, c); }
  const vs = new Set(m.vehs);
  world.vehicles = world.vehicles.filter((v) => !(vs.has(v.id) && v !== p.inVehicle && !v.dead && !v.burning) && !(v.group && m.groups && m.groups.includes(v.group) && v !== p.inVehicle && !v.dead));
  if (m.police) { /* the stars stay: you still have to lose them */ }
}

// ---------- the kinds ----------
const SETUP = {
  race(world, m, tier) {
    const route = ROUTES[wins(world, 'race') % ROUTES.length];
    const R = startRace(world, route, tier);
    if (!R) return false;
    m.vehs.push(...R.racers);
    if (world.vehicles.find((v) => v.id === R.vid && v.lent)) m.vehs.push(R.vid);
    m.extra = { route: route.id, en: route.en, he: route.he };
    return true;
  },
  box(world, m, tier, mark) {
    const rung = Math.min(wins(world, 'box'), LADDER.length - 1), F = LADDER[rung];
    const B = startBox(world, mark ? mark.x : world.player.x, mark ? mark.z : world.player.z, rung);
    if (!B) return false;
    m.extra = { rung, en: F.en, he: F.he, champ: !!F.champ };
    return true;
  },
  corner(world, m, tier, mark) {
    const crew = CORNER_CREW[Math.min(tier, CORNER_CREW.length - 1)], dir = mark ? mark.dir || 0 : 0;
    const s = ahead(world, m.mx, m.mz, 40, dir) || { x: m.mx + 30, z: m.mz };
    // ambient corners right there step aside
    clearAmbient(world, s.x, s.z, 90);
    const c = addCorner(world, crew, s.x, s.z, { mission: true, n: 2 });
    if (!c || !c.members.length) { if (c) removeCorner(world, c); return false; }
    c.hold = true; c.noBackup = true;
    m.corners.push(c); m.crew = crew; m.wave = 1; m.groups = [c.id]; m.need = 3;
    return true;
  },
  takedown(world, m, tier, mark) {
    giveCar(world, m);
    const crew = CORNER_CREW[(tier + 1) % CORNER_CREW.length];
    const s = ahead(world, m.mx, m.mz, 45, mark ? mark.dir || 0 : 0);
    if (!s) return false;
    const home = far(world, s.x, s.z, 550, 900);
    const path = home && findRoute(world.map, s.x, s.z, home.x, home.z);
    if (!path || path.length < 2) return false;
    const v = crewCar(world, crew, s.x, s.z, angleTo(s.x, s.z, path[1][0], path[1][1]), 'flee', 2);
    Object.assign(v, { path, pathI: 0, fleeSpeed: 15 + tier * 1.5, hostile: true, target: null });
    v.hp = v.T.hp = v.T.hp * 0.8;
    m.vehs.push(v.id); m.target = v.id; m.home = { x: path[path.length - 1][0], z: path[path.length - 1][1] }; m.crew = crew;
    return true;
  },
  turf(world, m, tier) {
    const s = far(world, m.mx, m.mz, 30, 55);
    if (!s) return false;
    const T = startTurf(world, 'graffiti', 'lions', s.x, s.z, 3 + Math.min(2, tier));
    if (!T.b.length) return false;
    m.peds.push(...T.a.map((q) => q.id), ...T.b.map((q) => q.id));
    m.foes = T.b.map((q) => q.id); m.x = s.x; m.z = s.z; m.groups = ['turf-graffiti', 'turf-lions']; m.need = m.foes.length; m.backup = 20;
    return true;
  },
  demolition(world, m) {
    m.cars = [];
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + world.rng();
      const s = ahead(world, m.mx, m.mz, 90 + i * 40, a);
      if (!s) continue;
      const crew = CORNER_CREW[i % CORNER_CREW.length];
      const v = crewCar(world, crew, s.x + Math.cos(s.dir) * 3, s.z - Math.sin(s.dir) * 3, s.dir, 'park', 0);
      v.hp = v.T.hp = 260; v.group = 'demo';
      m.vehs.push(v.id); m.cars.push(v.id);
      const g = spawnMember(world, crew, v.x + Math.cos(s.dir) * 3, v.z - Math.sin(s.dir) * 3, { group: 'demo-' + i });
      if (g) m.peds.push(g.id);
    }
    if (m.cars.length < 2) return false;
    m.need = m.cars.length;
    const p = world.player;
    for (const [k, dx] of [['grenades', 1.5], ['rocket', -1.5], ['grenades', 0]]) world.pickups.push({ id: world.nextId++, kind: k, x: p.x + dx, z: p.z + (k === 'grenades' && !dx ? 1.5 : 0), born: world.t });
    m.groups = ['demo-0', 'demo-1', 'demo-2'];
    return true;
  },
  rampage(world, m, tier) {
    const p = world.player, w = ['minigun', 'flame', 'rocket'][(wins(world, 'rampage') + tier) % 3];
    if (p.inVehicle) { p.inVehicle.driver = null; p.inVehicle = null; }
    p.weapons[w] = (p.weapons[w] || 0) + (w === 'rocket' ? 20 : w === 'flame' ? 400 : 600);
    if (p.mag) p.mag[w] = undefined;
    p.weapon = w; m.weapon = w;
    m.need = 10 + tier * 3; m.spawnT = 1; m.groups = ['rampage'];
    world.pickups.push({ id: world.nextId++, kind: 'health', x: p.x + 1.5, z: p.z, born: world.t });
    return true;
  },
  driveby(world, m) {
    giveCar(world, m);
    const C = crewsOf(world), p = world.player;
    const spots = C.corners.filter((c) => !c.mission).map((c) => ({ c, d: Math.hypot(c.x - p.x, c.z - p.z) })).filter((q) => q.d > 60 && q.d < 700).sort((a, b) => a.d - b.d).slice(0, 3).map((q) => ({ x: q.c.x, z: q.c.z, crew: q.c.crew }));
    while (spots.length < 3) { const s = far(world, p.x, p.z, 80 + spots.length * 60, 260 + spots.length * 60); if (!s) break; spots.push({ x: s.x, z: s.z, crew: CORNER_CREW[spots.length] }); }
    for (const s of spots) {
      clearAmbient(world, s.x, s.z, 40);
      const c = addCorner(world, s.crew, s.x, s.z, { mission: true, n: 2 });
      if (c) { c.hold = true; c.noBackup = true; m.corners.push(c); }
    }
    m.corners = m.corners.filter((c) => c.members.length || (removeCorner(world, c), false));
    if (m.corners.length < 2) return false;
    m.need = m.corners.length; m.groups = m.corners.map((c) => c.id);
    m.limit = Math.round(90 + Math.max(0, m.corners.reduce((a, c) => a + Math.hypot(c.x - p.x, c.z - p.z), 0) / 3 - 200) / 10);
    return true;
  },
  getaway(world, m) {
    const v = giveCar(world, m), p = world.player;
    const shop = (world.map.shops || []).length ? shopNear(world.map, p.x, p.z, 60) : null;
    const door = shop ? { x: shop.x, z: shop.z } : (() => { const s = far(world, p.x, p.z, 12, 25); return s ? { x: s.x, z: s.z } : { x: p.x + 12, z: p.z }; })();
    m.door = door; m.stage = 'in'; m.friends = [];
    for (let i = 0; i < 2; i++) {
      const q = spawnPed(world, v.x + Math.cos(v.yaw) * 2.5 + Math.sin(v.yaw) * (i * 1.5 - 0.7), v.z - Math.sin(v.yaw) * 2.5 + Math.cos(v.yaw) * (i * 1.5 - 0.7), { style: 'black', noTough: true });
      Object.assign(q, { crew: 'friends', ally: true, life: 'action', runTo: { x: door.x, z: door.z }, runSpeed: 2.2, arm: null, phone: false, wantsDog: false, state: 'crew', hp: 120, hp0: 120 });
      m.friends.push(q.id); m.peds.push(q.id);
    }
    m.inT = 0;
    return true;
  },
  escape(world, m) {
    giveCar(world, m);
    const p = world.player;
    const homes = (world.safeHouses && world.safeHouses.length ? world.safeHouses : world.safeHouse ? [world.safeHouse] : []).map((h) => ({ x: h.x, z: h.z })).sort((a, b) => Math.hypot(b.x - p.x, b.z - p.z) - Math.hypot(a.x - p.x, a.z - p.z));
    const dest = homes[0] && Math.hypot(homes[0].x - p.x, homes[0].z - p.z) > 400 ? homes[0] : far(world, p.x, p.z, 700, 1400);
    if (!dest) return false;
    m.dest = { x: dest.x, z: dest.z }; m.police = true;
    world.heat = Math.max(world.heat, HEAT_LEVELS[m.tier >= 4 ? 4 : 3] + 5);
    world.lastCrimeT = world.t;
    return true;
  },
};

// ambient corners right where a mission happens step aside for a while
function clearAmbient(world, x, z, r) {
  for (const c of crewsOf(world).corners) {
    if (c.mission || Math.hypot(c.x - x, c.z - z) > r) continue;
    const ids = new Set(c.members);
    world.peds = world.peds.filter((q) => !ids.has(q.id) || q.state === 'dead');
    world.vehicles = world.vehicles.filter((v) => v.id !== c.car || v === world.player.inVehicle);
    c.members = []; c.car = null; c.state = 'idle'; c.backAt = world.t + 400;
  }
}
const pedAlive = (world, id) => { const q = world.peds.find((e) => e.id === id); return q && q.state !== 'dead' ? q : null; };
const STEP = {
  race(world, m) {
    const res = stepRace(world, m.dt);
    const R = world.race;
    if (R) { m.place = R.place; const cp = nextCp(world); m.guide = R.count > 0 ? { en: `Get ready… ${Math.ceil(R.count)}`, he: `היכון… ${Math.ceil(R.count)}` } : cp ? { x: cp.x, z: cp.z, en: 'Drive through the next checkpoint', he: 'סע דרך נקודת הביקורת הבאה' } : null;
      m.hud = { en: `🏁 ${ordinal(R.place)}/${R.racers.length + 1} · checkpoint ${Math.min(R.cp, R.cps.length - 1)}/${R.cps.length - 1}`, he: `🏁 מקום ${R.place}/${R.racers.length + 1} · נקודה ${Math.min(R.cp, R.cps.length - 1)}/${R.cps.length - 1}` }; }
    if (res === 'win') { m.prize = m.bet * 3 + Math.round(KINDS.race.reward * (1 + m.tier * 0.35)); m.grade = m.t < (R.len / 21) + RACE.count ? 3 : m.t < R.len / 18 + RACE.count ? 2 : 1; return true; }
    if (res === 'lose') { m.place = R.place; return 'place'; }
    if (res === 'fail') return 'car';
    return null;
  },
  box(world, m, input) {
    const res = stepBoxing(world, input, m.dt), B = world.box;
    if (B) {
      m.guide = B.counting ? (B.counting.who === 'p' ? { en: 'Down! Getting up…', he: 'נפלת! קם…' } : { en: 'Down! The count…', he: 'בקרשים! ספירה…' })
        : B.rest > 0 ? { en: 'Between rounds: catch your breath', he: 'הפסקה: תנשום' }
          : { en: 'Click = jab · hold + let go = heavy · Space = block', he: 'קליק = מכה · להחזיק ולשחרר = מכה חזקה · רווח = חסימה' };
      m.hud = { en: `🥊 Round ${B.round}/3 · ${Math.max(0, Math.ceil(B.roundT))}s`, he: `🥊 סיבוב ${B.round}/3 · ${Math.max(0, Math.ceil(B.roundT))} שנ׳` };
      m.limit = 1e9;
    }
    if (res === 'win') { const F = B.fighter; m.prize = m.bet * 2 + F.prize; m.grade = B.kd.o >= 3 ? 3 : B.kd.p === 0 ? 2 : 1; m.extra = { ...m.extra, ko: B.kd.o >= 3 }; return true; }
    if (res === 'lose') return 'ko';
    return null;
  },
  corner(world, m) {
    const c = m.corners[0], alive = world.peds.filter((q) => q.group === c.id && q.state !== 'dead');
    const coming = world.vehicles.some((v) => v.group === c.id && !v.dead && v.crewIn > 0);
    if (!alive.length && !coming) {
      if (m.wave >= 3) {
        world.pickups.push({ id: world.nextId++, kind: 'cash', x: c.x, z: c.z, amount: 200 + m.tier * 100, born: world.t });
        world.pickups.push({ id: world.nextId++, kind: 'shotgun', x: c.x + 1.5, z: c.z, born: world.t });
        emit(world, 'cornerCleared', c.x, c.z, { crew: c.crew, cash: 0, id: c.id, mission: true });
        return true;
      }
      m.wave++;
      if (m.wave === 2) { const v = sendBackup(world, c.crew, c.id, 3); if (v) m.vehs.push(v.id); else for (let i = 0; i < 3; i++) spawnMember(world, c.crew, c.x + i, c.z + 2, { hostile: true, group: c.id }); emit(world, 'crewWave', c.x, c.z, { n: 2 }); }
      else {
        const v = world.vehicles.find((q) => q.id === c.car);
        const bx = v ? v.x + 2 : c.x, bz = v ? v.z : c.z;
        spawnMember(world, c.crew, bx, bz, { hostile: true, group: c.id, boss: true, hp: 200 + m.tier * 40 });
        spawnMember(world, c.crew, bx - 2, bz + 1, { hostile: true, group: c.id });
        emit(world, 'crewWave', c.x, c.z, { n: 3, boss: true });
      }
    }
    m.done = m.wave - 1;
    const near = alive.reduce((b, q) => (!b || Math.hypot(q.x - world.player.x, q.z - world.player.z) < Math.hypot(b.x - world.player.x, b.z - world.player.z) ? q : b), null);
    const t = near || c;
    m.guide = m.wave === 1 && !alive.some((q) => q.hostile) ? { x: c.x, z: c.z, en: `Take out the ${CREWS[c.crew].en} at the corner`, he: `תוריד את ${CREWS[c.crew].he} בפינה` }
      : m.wave === 3 ? { x: t.x, z: t.z, en: 'The boss is here (shotgun): keep your distance, shoot when he aims', he: 'הבוס הגיע (רובה ציד): תשמור מרחק' }
        : coming && !alive.length ? { x: c.x, z: c.z, en: 'Their friends are coming: get ready', he: 'החברים שלהם בדרך: תתכונן' } : { x: t.x, z: t.z, en: 'Take them out. Red line = they are about to fire: move!', he: 'תוריד אותם. קו אדום = עומדים לירות: זוז!' };
    m.hud = { en: `🔫 Wave ${m.wave}/3 · ${alive.length} left`, he: `🔫 גל ${m.wave}/3 · נשארו ${alive.length}` };
    return null;
  },
  takedown(world, m) {
    const v = world.vehicles.find((q) => q.id === m.target), p = world.player;
    if (!v || v.dead || v.burning || v.hp <= 0) return true;
    if (m.home && Math.hypot(v.x - m.home.x, v.z - m.home.z) < 18) return 'escaped';
    const d = Math.hypot(v.x - p.x, v.z - p.z);
    m.guide = { x: v.x, z: v.z, en: d > 60 ? 'Catch the crew car!' : 'Ram it or shoot it (click) until it burns', he: d > 60 ? 'תשיג את הרכב!' : 'תתנגש או תירה (קליק) עד שיישרף' };
    m.hud = { en: `🚗 Target ${Math.round(Math.max(0, v.hp / v.T.hp) * 100)}% · ${Math.round(d)} m`, he: `🚗 מטרה ${Math.round(Math.max(0, v.hp / v.T.hp) * 100)}% · ${Math.round(d)} מ׳` };
    return null;
  },
  turf(world, m) {
    const left = m.foes.filter((id) => pedAlive(world, id));
    const backup = world.vehicles.filter((v) => v.group === 'turf-lions' && !v.dead && v.crewIn > 0);
    const extra = world.peds.filter((q) => q.group === 'turf-lions' && q.state !== 'dead' && !m.foes.includes(q.id));
    if (m.backup > 0 && (m.backup -= m.dt) <= 0) { const v = sendBackup(world, 'lions', 'turf-lions', 2); if (v) m.vehs.push(v.id); }
    if (!left.length && !backup.length && !extra.length && m.backup <= 0) return true;
    const all = left.map((id) => pedAlive(world, id)).concat(extra), p = world.player;
    const t = all.reduce((b, q) => (!b || Math.hypot(q.x - p.x, q.z - p.z) < Math.hypot(b.x - p.x, b.z - p.z) ? q : b), null) || { x: m.x, z: m.z };
    m.guide = { x: t.x, z: t.z, en: `Help the ${CREWS.graffiti.en} (orange): take out the ${CREWS.lions.en} (red)`, he: `תעזור ל${CREWS.graffiti.he} (כתום): תוריד את ${CREWS.lions.he} (אדום)` };
    m.hud = { en: `⚔ Red left: ${all.length}`, he: `⚔ נשארו אדומים: ${all.length}` };
    return null;
  },
  demolition(world, m) {
    const left = m.cars.map((id) => world.vehicles.find((v) => v.id === id)).filter((v) => v && !v.dead && !v.burning);
    m.done = m.need - left.length;
    if (!left.length) return true;
    const p = world.player, t = left.reduce((b, v) => (!b || Math.hypot(v.x - p.x, v.z - p.z) < Math.hypot(b.x - p.x, b.z - p.z) ? v : b), null);
    const armed = (p.weapons.grenades || 0) > 0 || (p.weapons.rocket || 0) > 0;
    m.guide = { x: t.x, z: t.z, en: armed ? 'Blow up the crew car (G throws a grenade, or rockets/shots)' : 'Shoot the crew car until it burns', he: armed ? 'תפוצץ את הרכב (G רימון, או טילים/יריות)' : 'תירה ברכב עד שיישרף' };
    m.hud = { en: `💥 Cars ${m.done}/${m.need}`, he: `💥 מכוניות ${m.done}/${m.need}` };
    return null;
  },
  rampage(world, m) {
    const C = crewsOf(world), p = world.player;
    m.score = C.kills - m.kills0;
    m.spawnT -= m.dt;
    const alive = world.peds.filter((q) => q.group === 'rampage' && q.state !== 'dead');
    if (m.spawnT <= 0 && alive.length < 8) {
      m.spawnT = 5;
      const s = far(world, p.x, p.z, 25, 45);
      if (s) { const crew = CORNER_CREW[Math.floor(world.rng() * 3)]; for (let i = 0; i < 3; i++) { const q = spawnMember(world, crew, s.x + i * 1.2, s.z, { hostile: true, group: 'rampage' }); if (q) m.peds.push(q.id); } }
      if (world.rng() < 0.25) { const v = sendBackup(world, CORNER_CREW[Math.floor(world.rng() * 3)], 'rampage', 2); if (v) m.vehs.push(v.id); }
    }
    if (m.t >= m.limit - 0.05) { m.grade = m.score >= m.need * 1.5 ? 3 : m.score >= m.need * 1.2 ? 2 : 1; return m.score >= m.need ? true : 'score'; }
    const t = alive.reduce((b, q) => (!b || Math.hypot(q.x - p.x, q.z - p.z) < Math.hypot(b.x - p.x, b.z - p.z) ? q : b), null);
    m.guide = t ? { x: t.x, z: t.z, en: `Take down as many as you can (${m.need} to win)`, he: `תפיל כמה שיותר (${m.need} לניצחון)` } : { en: 'They are coming…', he: 'הם באים…' };
    m.hud = { en: `🔥 ${m.score}/${m.need}`, he: `🔥 ${m.score}/${m.need}` };
    return null;
  },
  driveby(world, m) {
    let done = 0, next = null;
    const p = world.player;
    for (const c of m.corners) {
      const alive = world.peds.filter((q) => q.group === c.id && q.state !== 'dead');
      if (!alive.length) { done++; continue; }
      if (!next || Math.hypot(c.x - p.x, c.z - p.z) < Math.hypot(next.x - p.x, next.z - p.z)) next = c;
    }
    m.done = done;
    if (done >= m.need) return true;
    m.guide = { x: next.x, z: next.z, en: p.inVehicle ? 'Drive past the corner and shoot (click)' : 'Get back in a car!', he: p.inVehicle ? 'תעבור ליד הפינה ותירה (קליק)' : 'תחזור לאוטו!' };
    m.hud = { en: `🚙 Corners ${done}/${m.need}`, he: `🚙 פינות ${done}/${m.need}` };
    return null;
  },
  getaway(world, m) {
    const p = world.player, v = m.lent ? world.vehicles.find((q) => q.id === m.lent) : p.inVehicle;
    const fr = m.friends.map((id) => world.peds.find((q) => q.id === id));
    if (m.stage !== 'lose' && fr.some((q) => !q || q.state === 'dead')) return 'friend';
    if (m.stage === 'in') {
      // they walk in...
      let inside = 0;
      for (const q of fr) if (Math.hypot(q.x - m.door.x, q.z - m.door.z) < 1.6) { q.hidden = true; q.y = -6; inside++; }
      if (inside === fr.length) { m.inT += m.dt; if (m.inT > 6) {
        m.stage = 'out';
        world.heat = Math.max(world.heat, HEAT_LEVELS[3] + 5); world.lastCrimeT = world.t; m.police = true;
        for (const q of fr) { q.hidden = false; q.y = 0; q.runTo = null; q.runSpeed = 6; q.carry = true; }
        emit(world, 'getawayOut', m.door.x, m.door.z);
      } }
      m.guide = { en: inside === fr.length ? 'Keep the engine running…' : 'Wait in the car while they go in', he: inside === fr.length ? 'תשאיר מנוע דולק…' : 'חכה באוטו בזמן שהם נכנסים' };
      m.hud = { en: '🚗 Waiting outside', he: '🚗 מחכה בחוץ' };
      return null;
    }
    if (m.stage === 'out') {
      const car = p.inVehicle;
      for (const q of fr) if (car) q.runTo = { x: car.x, z: car.z };
      const aboard = car && fr.every((q) => Math.hypot(q.x - car.x, q.z - car.z) < 3.5);
      if (aboard) { world.peds = world.peds.filter((q) => !m.friends.includes(q.id)); car.friends = 2; m.stage = 'lose'; emit(world, 'getawayIn', car.x, car.z); }
      if (!car) { m.outT = (m.outT || 0) + m.dt; if (m.outT > 10) return 'car'; }
      m.guide = car ? { x: car.x, z: car.z, en: 'Hold still: they are running to the car!', he: 'תחכה: הם רצים לאוטו!' } : { en: 'Get back in the car!', he: 'תחזור לאוטו!' };
      m.hud = { en: '🚨 They are out!', he: '🚨 הם יצאו!' };
      return null;
    }
    // lose the police
    if (!p.inVehicle && (!v || v.dead)) return 'car';
    if (heatLevel(world) === 0) return true;
    m.guide = { en: 'Lose the police: break their line of sight', he: 'תברח מהמשטרה: תצא להם מהעיניים' };
    m.hud = { en: `🚨 Lose the police (${heatLevel(world)}★)`, he: `🚨 תברח מהמשטרה (${heatLevel(world)}★)` };
    return null;
  },
  escape(world, m) {
    const p = world.player, d = Math.hypot(m.dest.x - p.x, m.dest.z - p.z);
    if (d < 12) return true;
    m.guide = { x: m.dest.x, z: m.dest.z, en: 'Get home! The police are everywhere', he: 'תגיע הביתה! המשטרה בכל מקום' };
    m.hud = { en: `🏠 ${Math.round(d)} m to go`, he: `🏠 עוד ${Math.round(d)} מ׳` };
    return null;
  },
};
const ordinal = (n) => (n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`);

// ---------- every step ----------
export function stepActions(world, input, dt) {
  stepCrews(world, dt);
  if (!world.actionMarks || (world.marksT = (world.marksT || 0) - dt) <= 0) { world.marksT = 1; actionMarks(world); }
  if (world.actionRetry && world.t >= world.actionRetry.until) world.actionRetry = null;
  const m = world.action, p = world.player;
  if (!m) return;
  m.dt = dt;
  m.t += dt;
  if (p.dead) { endAction(world, false, world.deathWhy === 'busted' ? 'busted' : 'dead'); return; }
  const res = STEP[m.kind](world, m, input || {});
  if (res === true) endAction(world, true);
  else if (res) endAction(world, false, res);
  else if (m.t >= m.limit) endAction(world, false, 'time');
}
