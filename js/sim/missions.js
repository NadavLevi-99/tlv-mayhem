// Challenges that pop up one after another: race across town, wreck cars, survive the police...
// Each has a timer and a cash prize, and the prizes grow as you complete more of them in one life.
import { nearestRoad, randomRoadPointNear } from './map.js';
import { heatLevel, crime, emit } from './score.js';

// real places, by latitude and longitude
const PLACES = [
  ['Dizengoff Square', 'כיכר דיזנגוף', 32.0779, 34.7741], ['Habima', 'הבימה', 32.0727, 34.7790],
  ['Shalom Tower', 'מגדל שלום', 32.0646, 34.7700], ['Carmel Market', 'שוק הכרמל', 32.0681, 34.7688],
  ['the Great Synagogue', 'בית הכנסת הגדול', 32.0660, 34.7722], ['Rabin Square', 'כיכר רבין', 32.0809, 34.7807],
  ['Frishman Beach', 'חוף פרישמן', 32.0806, 34.7680], ['Bograshov Beach', 'חוף בוגרשוב', 32.0770, 34.7668],
  ['Kerem HaTeimanim', 'כרם התימנים', 32.0675, 34.7665], ['Nachalat Binyamin', 'נחלת בנימין', 32.0670, 34.7705],
  ['Dizengoff Center', 'דיזנגוף סנטר', 32.0753, 34.7752], ['Gordon Beach', 'חוף גורדון', 32.0838, 34.7695],
];
const KINDS = ['race', 'wreck', 'rampage', 'gas', 'stars', 'cops', 'drift'];
export const MISSION_GAP = 6;

export function newStats() { return { kills: 0, wrecks: 0, gas: 0, cops: 0, drift: 0, stars: 0 }; }

function placeTarget(world) {
  const map = world.map, p = world.player, o = map.origin;
  const options = [];
  if (o) {
    const kx = 111320 * Math.cos(32.0725 * Math.PI / 180), kz = 110574;
    for (const [en, he, lat, lon] of PLACES) {
      const x = (lon - o.lon) * kx, z = (o.lat - lat) * kz;
      const d = Math.hypot(x - p.x, z - p.z);
      if (x > 20 && z > 20 && x < map.w - 20 && z < map.h - 20 && d > 250 && d < 1300) options.push({ en, he, x, z });
    }
  }
  if (options.length) {
    const t = options[Math.floor(world.rng() * options.length)];
    const n = nearestRoad(map, t.x, t.z);
    return n ? { name: t.en, nameHe: t.he, x: n.x, z: n.z } : null;
  }
  const s = randomRoadPointNear(map, p.x, p.z, 300, 600, world.rng);
  return s ? { name: 'the marker', nameHe: '', x: s.x, z: s.z } : null;
}

export function startMission(world, kind) {
  const p = world.player, level = world.missionsDone || 0;
  const m = { kind, base: { ...world.stats }, done: 0, reward: 0, t: 60, text: '' };
  const more = Math.min(3, Math.floor(level / 3));   // a little harder every three wins
  if (kind === 'race') {
    const t = placeTarget(world);
    if (!t) return null;
    Object.assign(m, t, { need: 1, t: Math.round(Math.hypot(t.x - p.x, t.z - p.z) / 11 + 15), reward: 300, text: `Get to ${t.name}`, textHe: t.nameHe ? `להגיע ל${t.nameHe}` : 'להגיע לסימון' });
  } else if (kind === 'wreck') Object.assign(m, { need: 3 + more, t: 60, reward: 400, text: 'Wreck cars', textHe: 'לרסק מכוניות' });
  else if (kind === 'rampage') Object.assign(m, { need: 8 + more * 2, t: 45, reward: 350, text: 'Take people out', textHe: 'להפיל אנשים' });
  else if (kind === 'gas') Object.assign(m, { need: 4 + more, t: 60, reward: 300, text: 'Blow up gas bottles', textHe: 'לפוצץ בלוני גז' });
  else if (kind === 'stars') Object.assign(m, { need: 30, t: 90, reward: 600, text: 'Hold 3 stars (seconds)', textHe: 'להחזיק 3 כוכבים (שניות)' });
  else if (kind === 'cops') Object.assign(m, { need: 3 + more, t: 90, reward: 500, text: 'Take out police', textHe: 'להפיל שוטרים' });
  else if (kind === 'drift') Object.assign(m, { need: 6, t: 45, reward: 250, text: 'Handbrake drift (seconds)', textHe: 'דריפט בבלם יד (שניות)' });
  m.reward = Math.round(m.reward * (1 + level * 0.25));
  m.total = m.t;
  world.mission = m;
  world.lastMission = kind;
  emit(world, 'missionStart', p.x, p.z, { text: m.text, textHe: m.textHe });
  return m;
}

export function stepMissions(world, dt) {
  const p = world.player;
  const v = p.inVehicle;
  if (v && v.drifting) world.stats.drift += dt;
  if (heatLevel(world) >= 3 && !p.dead) world.stats.stars += dt;
  const m = world.mission;
  if (m && m.job) return;   // a sherut / taxi / delivery job runs itself (sim/jobs.js)
  if (!m) {
    if (p.dead || world.rob || world.carJob) return;   // no new challenge during a hold-up or a car job (sim/heist.js)
    if (world.noChallenges) return;   // the career goals lead instead (main.js sets this)
    world.missionT = (world.missionT ?? 3) - dt;
    if (world.missionT > 0) return;
    const pick = KINDS.filter((k) => k !== world.lastMission);
    startMission(world, pick[Math.floor(world.rng() * pick.length)]);
    return;
  }
  const end = (ok) => {
    world.mission = null;
    world.missionT = MISSION_GAP;
    if (ok) {
      world.missionsDone = (world.missionsDone || 0) + 1;
      world.money += m.reward;
      crime(world, 0, Math.round(m.reward / 10));
      emit(world, 'missionDone', p.x, p.z, { text: m.text, textHe: m.textHe, reward: m.reward });
    } else emit(world, 'missionFail', p.x, p.z, { text: m.text });
  };
  if (p.dead) { world.missionsDone = 0; return end(false); }
  m.t -= dt;
  const s = world.stats, b = m.base;
  if (m.kind === 'race') m.done = Math.hypot(m.x - p.x, m.z - p.z) < 9 ? 1 : 0;
  else if (m.kind === 'wreck') m.done = s.wrecks - b.wrecks;
  else if (m.kind === 'rampage') m.done = s.kills - b.kills;
  else if (m.kind === 'gas') m.done = s.gas - b.gas;
  else if (m.kind === 'stars') m.done = Math.floor(s.stars - b.stars);
  else if (m.kind === 'cops') m.done = s.cops - b.cops;
  else if (m.kind === 'drift') m.done = Math.floor(s.drift - b.drift);
  if (m.done >= m.need) end(true);
  else if (m.t <= 0) end(false);
}
