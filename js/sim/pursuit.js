// The chase as a whole: how hard the police drive at each star, the megaphone at low stars, patrols that answer
// an alarm (world.alarm, from robberies) even at no stars, cover from the helicopter, and what an escape is worth.
// world.chase = { on, t0, peak, top } while a chase runs; world.stats.longestChase / chaseTopSpeed / escapes keep the
// records (the progress menu reads them). Pure logic; heat.js calls stepPursuit once a step.
import { heatLevel, HEAT_LEVELS, emit } from './score.js';
import { randomRoadPointNear, nearestRoad } from './map.js';
import { spawnVehicle } from './vehicle.js';
import { angleTo } from './geom.js';
import { offLimits } from './surface.js';
import { stepSetPieces } from './setpiece.js';
import { stepTakedowns } from './takedown.js';

// by stars (0 = a patrol answering an alarm): cruising pace of a police car (m/s) and its top speed on a straight
export const COP_PACE = [15, 18, 20, 21, 23, 33];
export const COP_CAP = [20, 21, 21, 21, 25, 34];   // (a getaway car tops 40: below four stars a good straight run gains you ground)
export const copLevel = (world) => heatLevel(world);
// below four stars police drivers react late: they steer for where you were this long ago (so a sharp turn
// or a quick weave gains you ground); at four and five they read where you are going
export const LAG = [0, 0.9, 0.8, 0.5, 0.45, 0];
// while they see you and you pull away past CATCH_FROM metres, a car may go this much faster (m/s) to stay in the
// picture (two and three stars); PIT_TELL: seconds a ramming car waits alongside after its warning yelp
export const CATCH_UP = [0, 0, 2, 2, 0, 0], CATCH_FROM = 30, PIT_TELL = 0.7;
export function trailPoint(world, lag) {
  const tr = world.chase && world.chase.trail, p = world.player;
  if (!tr || !tr.length || lag <= 0) return p;
  const t = world.t - lag;
  for (let i = tr.length - 1; i >= 0; i--) if (tr[i].t <= t) return tr[i];
  return tr[0];
}

export const isNight = (world) => world.hour != null && (world.hour >= 19.5 || world.hour < 5.5);

// what an escape pays: chaos (and XP via progress.js) for the stars you had and how long it lasted
export const ESCAPE_CHAOS = 20, ESCAPE_XP_PER_S = 0.5, ESCAPE_XP_MAX = 300;
export const SLOWMO = 1.1;   // seconds of slow motion after shaking off two stars or more

// the police megaphone at one and two stars (on the car, in Hebrew)
export const MEGAPHONE = ['עצור בצד! משטרה!', 'נהג, לעצור מיד!', 'לעצור בצד ימין!', 'זאת המשטרה, עצור!', 'רכב לפניי, עצור!'];
export const MEGAPHONE_FOOT = ['עצור! משטרה!', 'לא לזוז!', 'ידיים למעלה!'];

// Under cover from the air: street trees, the market awnings, under a bridge
const CELL = 50, key = (cx, cz) => cx * 4096 + cz;
export function underCover(map, x, z) {
  for (const b of map.bGrid.get(key(Math.floor(x / CELL), Math.floor(z / CELL))) || []) {
    const d = Math.hypot(b.x - x, b.z - z);
    if (b.tree && d < 3.2) return true;
    if (b.stall && d < b.rad + 2) return true;
  }
  for (const br of map.bridges || []) {
    const dx = br.bx - br.ax, dz = br.bz - br.az, l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - br.ax) * dx + (z - br.az) * dz) / l2));
    if (Math.hypot(x - br.ax - dx * t, z - br.az - dz * t) < br.w / 2 + 1) return true;
  }
  const n = nearestRoad(map, x, z);
  return !!(n && n.road.noCars && n.d < n.road.width / 2 + 3);
}

function chaseState(world) {
  if (!world.chase) world.chase = { on: false, t0: 0, peak: 0, top: 0, megT: 0, alarmT: null, hotLost: 0, bounty: 0 };
  const s = world.stats || (world.stats = {});
  for (const k of ['longestChase', 'chaseTopSpeed', 'escapes', 'chases', 'copTakedowns', 'bestBounty']) if (s[k] === undefined) s[k] = 0;
  if (!s.bestChases) s.bestChases = [];
  return world.chase;
}

// ---- stakes: the bounty grows every second they chase you and with every takedown (sim/takedown.js);
// an escape pays it out, getting caught (or killed) loses it ----
export const BOUNTY_RATE = [0, 3, 6, 10, 15, 22];   // ₪ per second, by stars
export const BOUNTY_AFTER = 3;   // seconds into a chase before it starts to grow
// what each new star brings, announced with a banner (ui/chaseui.js has the words) and a music shift
export const STAGES = [null,
  { en: 'A patrol car is after you', he: 'ניידת רודפת אחריך' },
  { en: 'Backup called: two cars', he: 'הוזעקה תגבורת: שתי ניידות' },
  { en: 'They ram now. Roadblocks ahead!', he: 'עכשיו הם נוגחים. מחסומים בדרך!' },
  { en: 'Helicopter and spike strips!', he: 'מסוק ומחסומי דוקרנים!' },
  { en: 'The army joins in!', he: 'הצבא מצטרף!' },
];

export function stepPursuit(world, dt, level) {
  const c = chaseState(world), p = world.player, s = world.stats;
  // a chase starts with the first star and runs until you escape, are caught or die
  if (level > 0 && !c.on && !p.dead) {
    Object.assign(c, { on: true, t0: world.t, peak: level, top: 0, bounty: 0, takedowns: 0, crashes: 0, combo: 0, comboT: -99, stage: 0, pieceT: {}, lastPiece: -99, spots: [], spotT: 0, goal: null });
    s.chases++;
  }
  if (p.dead && c.on) {
    // caught or down: the bounty is gone
    if (c.bounty >= 1) emit(world, 'bountyLost', p.x, p.z, { n: Math.round(c.bounty), why: world.deathWhy });
    c.bounty = 0;
  }
  if (p.dead) c.on = false;
  if (c.on) {
    if (world.t - c.t0 > BOUNTY_AFTER) c.bounty += BOUNTY_RATE[level] * dt;   // (a real chase, not a moment's star)
    // each new star: a banner and a new layer of music
    if (level > c.stage) { c.stage = level; if (STAGES[level]) emit(world, 'chaseStage', p.x, p.z, { level, en: STAGES[level].en, he: STAGES[level].he }); }
  }
  stepTakedowns(world, dt);
  stepSetPieces(world, dt, level);
  stepSpots(world);
  // where you have been (for the police drivers' late reactions)
  c.trail = c.trail || [];
  if (!c.trail.length || world.t - c.trail[c.trail.length - 1].t >= 0.1) { c.trail.push({ t: world.t, x: p.x, z: p.z }); if (c.trail.length > 25) c.trail.shift(); }
  if (c.on) {
    c.peak = Math.max(c.peak, level);
    if (p.inVehicle) c.top = Math.max(c.top, Math.abs(p.inVehicle.speed) * 3.6);
    s.chaseTopSpeed = Math.max(s.chaseTopSpeed, Math.round(c.top));
    s.longestChase = Math.max(s.longestChase, Math.round(world.t - c.t0));
  }
  // the escape: chaos and a moment of slow motion (heat.js emits it with the stars and the length)
  for (const e of world.events) {
    if (e.type !== 'escaped' || e.paid) continue;
    e.paid = true;
    const stars = e.stars || 1, dur = e.dur || 0;
    e.bonus = Math.round(ESCAPE_CHAOS * stars * (1 + Math.min(dur, 120) / 60));
    e.bonusXp = Math.min(ESCAPE_XP_MAX, Math.round(stars * dur * ESCAPE_XP_PER_S));
    world.chaos += e.bonus;
    s.escapes++;
    if (stars >= 2) world.slowMo = SLOWMO;
    // the bounty is yours
    e.bounty = Math.round(c.bounty || 0);
    if (e.bounty > 0) world.money = (world.money || 0) + e.bounty;
    s.bestBounty = Math.max(s.bestBounty, e.bounty);
    s.bestChases.push({ bounty: e.bounty, dur: Math.round(dur), stars, takedowns: c.takedowns || 0, top: Math.round(c.top || 0) });
    s.bestChases.sort((a, b) => b.bounty - a.bounty || b.dur - a.dur);
    s.bestChases.length = Math.min(s.bestChases.length, 3);
    c.bounty = 0;
  }
  stepMegaphone(world, dt, level);
  stepAlarm(world, level);
  stepHotCash(world);
}

// one and two stars: "pull over!" from the nearest car that sees you, now and then
function stepMegaphone(world, dt, level) {
  const c = world.chase, p = world.player, h = world.hunt;
  c.megT -= dt;
  if (level === 0 || level > 2 || c.megT > 0 || p.dead || (h && !h.seen)) return;
  let best = null, bd = 45;
  for (const v of world.vehicles) {
    if (v.dead || v.driver !== 'cop') continue;
    const d = Math.hypot(v.x - p.x, v.z - p.z);
    if (d < bd) { bd = d; best = v; }
  }
  if (!best) return;
  c.megT = 6 + world.rng() * 3;
  const lines = p.inVehicle ? MEGAPHONE : MEGAPHONE_FOOT;
  emit(world, 'say', best.x, best.z, { vid: best.id, text: lines[Math.floor(world.rng() * lines.length)], mood: 1, big: true, y: 2.4 });
  emit(world, 'megaphone', best.x, best.z);
}

// an alarm (a robbery: world.alarm = { x, z, t, kind }) brings a patrol car even with no stars; it looks round
// there for a while, then drives on as traffic
export const ALARM_DELAY = 4, ALARM_STAY = 30;
function stepAlarm(world, level) {
  const c = world.chase, a = world.alarm, p = world.player;
  if (a && Number.isFinite(a.x) && Number.isFinite(a.z) && a.t !== c.alarmT && world.t - (a.t ?? world.t) >= ALARM_DELAY) {
    c.alarmT = a.t;
    if (level === 0 && !p.dead) {
      for (let k = 0; k < 4; k++) {
        const n = randomRoadPointNear(world.map, a.x, a.z, 60, 120, world.rng);
        if (!n || (n.road && n.road.noCars) || offLimits(world.map, n.x, n.z)) continue;
        const v = spawnVehicle(world, 'police', n.x, n.z, angleTo(n.x, n.z, a.x, a.z), 'cop');
        const r = nearestRoad(world.map, a.x, a.z);
        v.respond = { x: r ? r.x : a.x, z: r ? r.z : a.z, until: world.t + ALARM_STAY + 30 };
        v.copBorn = world.t; v.speed = 6;
        emit(world, 'siren', n.x, n.z);
        break;
      }
    }
  }
  for (const v of world.vehicles) if (v.respond && (world.t > v.respond.until || v.driver !== 'cop')) v.respond = null;
}

// arrested: the hot cash from robberies (world.hotCash, part of your money) is taken. The life summary has
// already counted it, so it comes off once you are back on your feet.
function stepHotCash(world) {
  const c = world.chase, p = world.player;
  if (p.dead && world.deathWhy === 'busted' && world.hotCash > 0) { c.hotLost += world.hotCash; world.hotCash = 0; }
  if (!p.dead && c.hotLost > 0) {
    const n = Math.min(world.money, c.hotLost);
    world.money -= n;
    emit(world, 'hotCashLost', p.x, p.z, { n });
    c.hotLost = 0;
  }
}

export { HEAT_LEVELS };

// ---- a clear way to win: escape spots. Places the police cannot follow you into: a garage (they lose you in
// the respray bay), your flat, the market streets (no cars), the big parks, under the bridge. Reach one while
// nobody sees you and the chase is over at once. The nearest few flash on the minimap with their distance, and
// the HUD guide + GPS lead to the nearest one (chaseGuide). ----
export const SPOT_KINDS = {
  garage: { r: 7, en: 'Garage', he: 'מוסך' },
  home: { r: 7, en: 'Your flat', he: 'הדירה שלך' },
  market: { r: 8, en: 'The market', he: 'השוק' },
  park: { r: 22, en: 'Park', he: 'פארק' },
  under: { r: 6, en: 'Under the bridge', he: 'מתחת לגשר' },
};
const PARKS = ['independence', 'meir', 'levinsky', 'clore', 'sarona', 'medina'];
export const SPOT_RANGE = 900, SPOT_SHOW = 3;
const spotCache = new WeakMap();
export function escapeSpots(map) {
  let list = spotCache.get(map);
  if (list) return list;
  list = [];
  const add = (kind, x, z, name) => { if (Number.isFinite(x) && Number.isFinite(z)) list.push({ kind, x, z, r: SPOT_KINDS[kind].r, en: name ? name.en : SPOT_KINDS[kind].en, he: name ? name.he : SPOT_KINDS[kind].he }); };
  for (const g of map.garages || []) add('garage', g.x, g.z);
  for (const r of map.roads || []) if (r.noCars && r.pts.length > 1) { const a = r.pts[0], b = r.pts[r.pts.length - 1]; add('market', a[0], a[1]); add('market', b[0], b[1]); }
  for (const q of map.places || []) if (PARKS.includes(q.id) && q.r > 0) {
    list.push({ kind: 'park', x: q.x, z: q.z, r: Math.min(SPOT_KINDS.park.r, q.r * 0.45), en: q.name || 'Park', he: q.nameHe || 'פארק' });
  }
  for (const br of map.bridges || []) add('under', (br.ax + br.bx) / 2, (br.az + br.bz) / 2);
  spotCache.set(map, list);
  return list;
}
function allSpots(world) {
  const list = escapeSpots(world.map);
  const homes = world.safeHouses && world.safeHouses.length ? world.safeHouses : world.safeHouse ? [world.safeHouse] : [];
  if (!homes.length) return list;
  return list.concat(homes.filter((h) => h && Number.isFinite(h.x)).map((h) => ({ kind: 'home', x: h.x, z: h.z, r: SPOT_KINDS.home.r, en: SPOT_KINDS.home.en, he: SPOT_KINDS.home.he })));
}
// the nearest few, once a second while a chase runs (world.chase.spots, .goal)
function stepSpots(world) {
  const c = world.chase, p = world.player;
  if (!c.on || p.dead) { c.spots = []; c.goal = null; return; }
  if (world.t < (c.spotT || 0)) { for (const q of c.spots) q.d = Math.hypot(q.x - p.x, q.z - p.z); return; }
  c.spotT = world.t + 1;
  const near = [];
  for (const q of allSpots(world)) {
    const d = Math.hypot(q.x - p.x, q.z - p.z);
    if (d < SPOT_RANGE) near.push({ ...q, d });
  }
  near.sort((a, b) => a.d - b.d);
  c.spots = near.slice(0, SPOT_SHOW);
  c.goal = c.spots[0] || null;
}
// standing in an escape spot (null if not)
export function atSpot(world) {
  const c = world.chase, p = world.player;
  if (!c || !c.on || !c.spots) return null;
  for (const q of c.spots) if (Math.hypot(q.x - p.x, q.z - p.z) < q.r) return q;
  return null;
}
// the HUD guide line during a chase (ui/heistui.js guide): where to go and what to do there
export function chaseGuide(world) {
  const c = world.chase, g = c && c.on && c.goal, h = world.hunt;
  const seen = !h || h.seen;
  if (!g) return { en: 'Lose the police: drive away and get out of their sight', he: 'תברח מהמשטרה: סע רחוק ותצא להם מהעיניים' };
  // (the HUD adds the distance)
  return seen
    ? { x: g.x, z: g.z, en: `Get out of their sight, then hide: ${g.en}`, he: `תצא להם מהעיניים ותתחבא: ${g.he}` }
    : { x: g.x, z: g.z, en: `They lost you! Hide now: ${g.en}`, he: `איבדו אותך! תתחבא עכשיו: ${g.he}` };
}
