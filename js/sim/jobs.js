// Israeli driving jobs: the sherut (yellow shared taxi), the taxi with its meter, and food delivery.
// A job lives in world.mission (job: true) so the challenge box shows it and the GPS follows world.mission.x/z.
import { randomRoadPointNear, nearestRoad, coastAt } from './map.js';
import { spawnPed } from './ped.js';
import { emit } from './score.js';
import { toXZ, spotsNear, DELIVERS } from './plan.js';

// where people want to go: [English, Hebrew, what they shout, lat, lon]
export const DESTS = [
  ['Dizengoff Center', 'דיזנגוף סנטר', 'לדיזנגוף סנטר!', 32.0753, 34.7752], ['Azrieli', 'עזריאלי', 'לעזריאלי בבקשה!', 32.0745, 34.7905],
  ['Carmel Market', 'שוק הכרמל', 'לשוק הכרמל!', 32.0681, 34.7688], ['Habima', 'הבימה', 'להבימה, מהר!', 32.0727, 34.7790],
  ['Rabin Square', 'כיכר רבין', 'לכיכר רבין!', 32.0809, 34.7807], ['the Clock Tower', 'מגדל השעון', 'למגדל השעון ביפו!', 32.0551, 34.7560],
  ['Sarona', 'שרונה', 'לשרונה!', 32.0717, 34.7865], ['the Port', 'הנמל', 'לנמל בבקשה!', 32.0968, 34.7735],
  ['Frishman Beach', 'חוף פרישמן', 'לים! לחוף פרישמן!', 32.0806, 34.7690], ['Allenby', 'אלנבי', 'לאלנבי!', 32.0700, 34.7710],
  ['Rothschild', 'רוטשילד', 'לרוטשילד!', 32.0640, 34.7745], ['Neve Tzedek', 'נווה צדק', 'לנווה צדק!', 32.0610, 34.7665],
  ['Florentin', 'פלורנטין', 'לפלורנטין!', 32.0565, 34.7690], ['the Flea Market', 'שוק הפשפשים', 'לשוק הפשפשים!', 32.0535, 34.7570],
  ['Gordon Beach', 'חוף גורדון', 'לחוף גורדון!', 32.0838, 34.7695], ['Dizengoff Square', 'כיכר דיזנגוף', 'לכיכר דיזנגוף!', 32.0779, 34.7741],
  ['Ibn Gabirol', 'אבן גבירול', 'לאבן גבירול!', 32.0800, 34.7820], ['Shalom Tower', 'מגדל שלום', 'למגדל שלום!', 32.0646, 34.7700],
];
export const LINES = {
  hello: ['שלום נהג!', 'ערב טוב!', 'יש מקום?', 'אחי, אתה פנוי?'],
  sherutPay: ['תעבירו לנהג בבקשה!', 'תעביר קדימה!', 'יש עודף משטר?', 'שניים בבקשה!'],
  taxiMeter: ['עם מונה, נכון?', 'בלי סיבובים, אה?', 'אני ממהר!'],
  stop: ['תעצור פה נהג!', 'פה פה פה!', 'ברמזור הבא!', 'תוריד אותי פה!'],
  thanks: ['תודה נהג!', 'יאללה ביי!', 'תודה אחי!', 'שיהיה יום טוב!'],
  tip: ['וואו, תותח! הנה טיפ', 'איזה נהג! קח טיפ', 'הגענו בזמן! טיפ!'],
  complain: ['נהג!!! לאט!', 'אתה נורמלי?!', 'אני רוצה להגיע בחיים!', 'אמאלה!', 'זה לא מכונית מירוץ!', 'אוי הגב שלי!'],
  bail: ['מספיק! תוריד אותי!', 'אני יורד! משוגע!', 'לא משלם לך אגורה!'],
  ready: ['ההזמנה מוכנה!', 'יאללה, זה חם!', 'קח, תטוס!'],
  delivered: ['תודה! בתיאבון לי', 'סוף סוף!', 'וואו, עוד חם!', 'תודה אחי!'],
  messy: ['הכל נשפך!', 'מה עשית לטחינה?!', 'זה הגיע הפוך!'],
  late: ['ביטלתי את ההזמנה!', 'איפה היית?! קר כבר!'],
};
export const JOB_INFO = {
  sherut: { en: 'Sherut line', he: 'קו שירות', cap: 4, time: 150 },
  taxi: { en: 'Taxi shift', he: 'משמרת מונית', cap: 1, time: 150 },
  delivery: { en: 'Food delivery', he: 'משלוח אוכל', cap: 0, time: 60 },
};
const QUIT_TIME = 8;   // seconds out of your vehicle before the job is over

const pick = (world, list) => list[Math.floor(world.rng() * list.length) % list.length];
export const say = (world, x, z, text, extra = {}) => emit(world, 'say', x, z, { text, ...extra });

function destinationFrom(world, x, z, min = 260, max = 1000) {
  const map = world.map, opts = [];
  if (map.origin) for (const [en, he, to, lat, lon] of DESTS) {
    const [dx, dz] = toXZ(map, lat, lon);
    const d = Math.hypot(dx - x, dz - z);
    if (dx > 20 && dz > 20 && dx < map.w - 20 && dz < map.h - 20 && d > min && d < max) opts.push({ en, he, to, x: dx, z: dz });
  }
  let t = opts.length ? pick(world, opts) : null;
  if (!t) {
    const s = randomRoadPointNear(map, x, z, Math.min(min, 200), Math.min(max, 500), world.rng);
    if (!s) return null;
    t = { en: 'the corner', he: 'הפינה', to: 'לפינה ההיא!', x: s.x, z: s.z };
  }
  const n = nearestRoad(map, t.x, t.z);
  return n ? { ...t, x: n.x, z: n.z } : null;
}

// someone waving at the kerb, a little way off
function spawnWaiting(world, role, near = 70, far = 220) {
  const p = world.player, s = randomRoadPointNear(world.map, p.x, p.z, near, far, world.rng);
  if (!s || s.road.width < 6) return null;
  const side = world.rng() < 0.5 ? 1 : -1, off = (s.road.width / 2 + 1.4) * side;
  const ped = spawnPed(world, s.x - Math.cos(s.dir) * off, s.z + Math.sin(s.dir) * off, { role, state: 'wait' });
  ped.life = 'job'; ped.yaw = s.dir + (side > 0 ? -Math.PI / 2 : Math.PI / 2);
  return ped;
}

export function startJob(world, kind) {
  const p = world.player, v = p.inVehicle, info = JOB_INFO[kind];
  if (!info) return null;
  const m = { kind, job: true, text: info.en, textHe: info.he, t: info.time, total: info.time, reward: 0, done: 0, need: 0, riders: [], fare: null,
    vehicle: v, outT: 0, hp: v ? v.hp : 0, earned: 0, phase: 'pickup', meter: 0, bumpT: 0, x: p.x, z: p.z, name: '', nameHe: '' };
  world.mission = m;
  world.lastMission = kind;
  if (kind === 'delivery') newOrder(world, m, p.x, p.z);
  emit(world, 'jobStart', p.x, p.z, { kind, text: info.en, textHe: info.he });
  return m;
}

function newOrder(world, m, x, z) {
  const d = destinationFrom(world, x, z, 200, 650);
  if (!d) return endJob(world, m, 'lost');
  // the customer waits by the door
  const ped = spawnPed(world, d.x, d.z, { role: 'customer', state: 'wait' });
  ped.life = 'job';
  const n = nearestRoad(world.map, d.x, d.z);
  if (n) { const off = n.road.width / 2 + 1.4; ped.x = n.x - Math.cos(n.dir) * off; ped.z = n.z + Math.sin(n.dir) * off; }
  m.phase = 'deliver'; m.customer = ped.id; m.mess = 0;
  Object.assign(m, { x: ped.x, z: ped.z, name: d.en, nameHe: d.he });
  m.t = m.total = Math.round(Math.hypot(d.x - x, d.z - z) / 7 + 25);
  if (m.vehicle) m.vehicle.box = true;
  say(world, x, z, pick(world, LINES.ready), { vid: m.vehicle?.id });
}

export function endJob(world, m, why) {
  world.mission = null;
  world.missionT = 6;
  for (const q of world.peds) if (q.life === 'job' && q.state === 'wait') { q.state = 'walk'; q.role = null; q.life = null; }
  if (m.done > 0) world.missionsDone = (world.missionsDone || 0) + 1;
  emit(world, 'jobEnd', world.player.x, world.player.z, { kind: m.kind, earned: m.earned, done: m.done, why });
  return null;
}

function pay(world, m, amount, x, z) {
  amount = Math.max(0, Math.round(amount));
  world.money += amount; m.earned += amount; m.reward = m.earned; m.done++;
  emit(world, 'fareOut', x, z, { pay: amount });
}

export function stepJob(world, m, dt) {
  const p = world.player, v = m.vehicle;
  if (p.dead) return endJob(world, m, 'dead');
  if (!v || v.dead || v.burning) return endJob(world, m, 'wrecked');
  if (p.inVehicle !== v) {
    m.outT += dt;
    if (m.outT > QUIT_TIME) return endJob(world, m, 'quit');
  } else m.outT = 0;
  m.t -= dt;
  const speed = Math.abs(v.speed);
  // bumps: the car lost health since last time (a crash), and the passengers feel it
  const lost = m.hp - v.hp;
  m.hp = v.hp;
  const bumped = lost > 2 && world.t > m.bumpT;
  if (bumped) m.bumpT = world.t + 0.8;
  if (m.kind === 'delivery') return stepDelivery(world, m, dt, speed, bumped);

  // ---- sherut / taxi ----
  const cap = JOB_INFO[m.kind].cap;
  if (bumped && m.riders.length) {
    for (const r of m.riders) r.bumps++;
    say(world, v.x, v.z, pick(world, LINES.complain), { vid: v.id, mood: 1 });
    const fed = m.riders.find((r) => r.bumps >= 4);
    if (fed) {
      m.riders.splice(m.riders.indexOf(fed), 1);
      say(world, v.x, v.z, pick(world, LINES.bail), { vid: v.id, mood: 1 });
      const q = spawnPed(world, v.x + Math.cos(v.yaw) * 2, v.z - Math.sin(v.yaw) * 2);
      q.state = 'flee'; q.fleeX = v.x; q.fleeZ = v.z; q.fleeT = 4;
      emit(world, 'fareLost', v.x, v.z);
    }
  }
  if (m.kind === 'taxi' && m.riders.length) m.meter += dt * 0.35 + speed * dt * 0.012;
  // the one waiting at the kerb
  let fare = m.fare && world.peds.find((q) => q.id === m.fare);
  if (fare && (fare.state !== 'wait' || Math.hypot(fare.x - p.x, fare.z - p.z) > 320)) { if (fare.state === 'wait') { fare.state = 'walk'; fare.life = null; } fare = null; m.fare = null; }
  if (!fare && m.riders.length < cap) {
    const q = spawnWaiting(world, 'fare');
    if (q) { m.fare = q.id; fare = q; }
  }
  if (fare && m.riders.length < cap && Math.hypot(fare.x - v.x, fare.z - v.z) < 7.5 && speed < 3.5) {
    const dest = destinationFrom(world, fare.x, fare.z);
    world.peds.splice(world.peds.indexOf(fare), 1);
    m.fare = null;
    if (dest) {
      m.riders.push({ ...dest, fromX: fare.x, fromZ: fare.z, t0: world.t, bumps: 0, warned: false });
      say(world, v.x, v.z, (world.rng() < 0.4 ? pick(world, LINES.hello) + ' ' : '') + dest.to, { vid: v.id });
      if (world.rng() < 0.5) say(world, v.x, v.z, pick(world, m.kind === 'sherut' ? LINES.sherutPay : LINES.taxiMeter), { vid: v.id, late: 1 });
      if (m.kind === 'taxi') m.meter = 12.3;
      m.t += 8;
      emit(world, 'fareIn', v.x, v.z);
    }
  }
  // drop-offs
  for (let i = m.riders.length - 1; i >= 0; i--) {
    const r = m.riders[i], d = Math.hypot(r.x - v.x, r.z - v.z);
    if (d < 45 && !r.warned) { r.warned = true; say(world, v.x, v.z, pick(world, LINES.stop), { vid: v.id }); }
    if (d < 10 && speed < 4) {
      m.riders.splice(i, 1);
      const far = Math.hypot(r.x - r.fromX, r.z - r.fromZ), took = world.t - r.t0, quick = took < far / 9 + 6 && r.bumps === 0;
      const base = m.kind === 'taxi' ? m.meter : 22 + far * 0.05;
      const tip = quick ? 10 + far * 0.03 : r.bumps === 0 ? 5 : 0;
      say(world, v.x, v.z, pick(world, tip >= 10 ? LINES.tip : LINES.thanks), { vid: v.id });
      pay(world, m, (base + tip) * (1 - Math.min(0.6, r.bumps * 0.15)), v.x, v.z);
      const q = spawnPed(world, v.x + Math.cos(v.yaw) * 2, v.z - Math.sin(v.yaw) * 2);
      q.yaw = v.yaw;
      m.t += 12;
      m.meter = 0;
    }
  }
  // the target: the nearest drop-off, else the one waiting
  let tgt = null, best = Infinity;
  for (const r of m.riders) { const d = Math.hypot(r.x - v.x, r.z - v.z); if (d < best) { best = d; tgt = r; } }
  if (tgt) Object.assign(m, { x: tgt.x, z: tgt.z, name: tgt.en, nameHe: tgt.he, phase: 'drop' });
  else if (fare) Object.assign(m, { x: fare.x, z: fare.z, name: 'a passenger', nameHe: 'נוסע', phase: 'pickup' });
  m.need = cap;
  if (m.t <= 0) return endJob(world, m, 'time');
  return m;
}

function stepDelivery(world, m, dt, speed, bumped) {
  const v = m.vehicle;
  if (m.phase === 'deliver') {
    if (bumped) m.mess++;
    const c = world.peds.find((q) => q.id === m.customer);
    if (c && c.state === 'wait') { m.x = c.x; m.z = c.z; }
    if (Math.hypot(m.x - v.x, m.z - v.z) < 7 && speed < 5) {
      const tip = Math.max(0, m.t) * 1.2 * (m.mess >= 3 ? 0 : 1 - m.mess * 0.3);
      say(world, m.x, m.z, pick(world, m.mess >= 3 ? LINES.messy : LINES.delivered), c ? { id: c.id } : {});
      if (c) { c.state = 'walk'; c.role = null; c.life = null; }
      pay(world, m, 30 + tip, m.x, m.z);
      // back to a food place for the next order
      const stands = spotsNear(world.map, v.x, v.z, 400).filter((s) => DELIVERS.has(s.kind));
      let best = null, bd = Infinity;
      for (const s of stands) { const d = Math.hypot(s.x - v.x, s.z - v.z); if (d > 40 && d < bd) { bd = d; best = s; } }
      if (!best) return endJob(world, m, 'done');
      Object.assign(m, { phase: 'pickup', x: best.x, z: best.z, name: 'the ' + best.kind + ' place', nameHe: 'המסעדה', stand: best.kind });
      m.t = m.total = Math.round(bd / 7 + 25);
      v.box = true;
    } else if (m.t <= 0) {
      say(world, m.x, m.z, pick(world, LINES.late), c ? { id: c.id, mood: 1 } : { mood: 1 });
      if (c) { c.state = 'walk'; c.role = null; c.life = null; }
      return endJob(world, m, 'late');
    }
  } else {
    if (Math.hypot(m.x - v.x, m.z - v.z) < 8 && speed < 5) newOrder(world, m, v.x, v.z);
    else if (m.t <= 0) return endJob(world, m, 'time');
  }
  return m;
}

// is the beach right there? (used by the street signs and the beach start)
export const beachX = (map, z) => coastAt(map, z) + 28;
