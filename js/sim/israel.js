// Israeli life you can touch: press E (interact) to eat at a falafel stand, fix and repaint your car at a garage (מוסך),
// start a sherut / taxi / delivery job, do pull-ups at the beach gym. Plus the street around you: delivery riders on bikes,
// electric scooters, the drum circle, volleyball on the sand, the ice-cream seller, the lifeguard on his loudspeaker,
// the beach bars' music and the Carmel market's shouting. Pure logic: the renderer and HUD read what is here.
import { randomRoadPointNear, coastAt, resolveCircle, shoreAt, walkable, nearestRoad, onRoad } from './map.js';
import { spawnPed, PED_CAP, pavementOffset } from './ped.js';
import { spawnVehicle, VEHICLE_TYPES } from './vehicle.js';
import * as V from './vehicle.js';
import { emit } from './score.js';
import { FOOD, DELIVERS, spotsNear, toXZ, GYM_SPOT, BEACH_START, DRUMMERS, ROOM } from './plan.js';
import { startJob, stepJob, say, JOB_INFO } from './jobs.js';
import { angleTo } from './geom.js';
import { stepLife } from './life.js';
import { heistAction, doHeist } from './heist.js';
import { missionAction, doMissionAction } from './actions.js';

// a pedal bicycle, for deliveries (registered here so the driving code stays as it is)
if (!VEHICLE_TYPES.bicycle) VEHICLE_TYPES.bicycle = { len: 1.8, wid: 0.6, maxSpeed: 11, accel: 6, hp: 30, mass: 90, turn: 3.4, grip: 18, steer: 9, yawResp: 14, brake: 16 };
export const TWO_WHEELS = new Set(['moped', 'scooter', 'bicycle']);

export const ARTIK = { en: 'Popsicle', he: 'ארטיק', price: 7, hp: 10 };
export const CAPS_ISR = { couriers: 5, scooters: 2 };
const REACH_FOOT = 3.4, REACH_CAR = 8.5;
const VENDOR = ['עגבניות בחמש שקל!', 'הכל בעשר! הכל בעשר!', 'יאללה יאללה, תתקרבו!', 'תותים מתוקים!', 'אבטיח! אבטיח!', 'רק היום! זול זול!', 'בואו בואו בואו!'];
const LIFEGUARD = ['הבחור עם הבגד ים האדום, לצאת מהמים!', 'לא לשחות מעבר לדגל!', 'ילדים, לחזור לחוף!', 'המציל מדבר! לצאת מהמים!', 'יא חביבי, לא לשחות פה!', 'הגלשן! להתרחק מהמתרחצים!'];
const ARTIK_CALL = ['ארטיק! ארטיק!', 'קרטיב! ארטיק! קר קר!', 'ארטיק בשבע שקל!'];

function setup(world) {
  if (!world.isr) world.isr = { t: 0, slow: 0, eT: -1, drum: null, beat: 0, beatT: 0, courts: [], gymPeds: [], lifeT: 4, barT: 0, barN: 0, marketT: 0, artik: null, artikT: 0 };
  return world.isr;
}

// what pressing E would do right here, or null
export function nearbyAction(world) {
  const p = world.player, map = world.map, v = p.inVehicle, m = world.mission;
  if (p.dead || p.gymT > 0) return null;
  const hz = heistAction(world);   // a hold-up (sim/heist.js) comes first when you have a gun out
  if (hz) return hz;
  const ma = missionAction(world);   // an action mission's letter marker, or Retry (sim/actions.js)
  if (ma) return ma;
  if (world.isr && world.isr.inside) return kioskAction(world);
  if (v) {
    if (v.dead || v.burning) return null;
    for (const g of map.garages || []) if (Math.hypot(g.x - v.x, g.z - v.z) < REACH_CAR + 2) {
      const cost = garageCost(v);
      return { type: 'garage', g, cost, en: `Garage: fix & repaint ₪${cost}`, he: `מוסך: תיקון וצביעה ₪${cost}` };
    }
    if (m && m.job) return null;
    if (v.type === 'sherut' || v.type === 'taxi') return { type: 'job', kind: v.type, en: `Start ${JOB_INFO[v.type].en}`, he: `התחל ${JOB_INFO[v.type].he}` };
    for (const s of spotsNear(map, v.x, v.z, REACH_CAR)) if (DELIVERS.has(s.kind)) return { type: 'job', kind: 'delivery', spot: s, en: 'Take a delivery job', he: 'קח עבודת שליחויות' };
    return null;
  }
  for (const e of map.gym || []) if (Math.hypot(e.x - p.x, e.z - p.z) < 2.4) return { type: 'gym', e, en: e.type === 'bars' ? 'Dips (+max health)' : 'Pull-ups (+max health)', he: e.type === 'bars' ? 'מקבילים (+בריאות)' : 'מתח (+בריאות)' };
  const isr = world.isr, a = isr && isr.artik && world.peds.find((q) => q.id === isr.artik);
  if (a && a.state === 'vend' && Math.hypot(a.x - p.x, a.z - p.z) < 3.2) return { type: 'food', item: ARTIK, en: `${ARTIK.en} ₪${ARTIK.price}`, he: `${ARTIK.he} ₪${ARTIK.price}` };
  let best = null, bd = Infinity;
  for (const s of spotsNear(map, p.x, p.z, REACH_FOOT)) { const d = Math.hypot(s.x - p.x, s.z - p.z); if (d < bd) { bd = d; best = s; } }
  if (best && best.kind === 'kiosk' && map.room) return { type: 'enter', spot: best, en: 'Go into the kiosk', he: 'להיכנס לפיצוציה' };
  if (best) {
    const f = FOOD[best.kind];
    if (p.hp >= maxHp(p) && DELIVERS.has(best.kind) && !(m && m.job)) return { type: 'job', kind: 'delivery', spot: best, bike: true, en: 'Delivery job (on a bike)', he: 'עבודת שליחויות (על אופניים)' };
    return { type: 'food', item: f, spot: best, en: `${f.en} ₪${f.price}`, he: `${f.he} ₪${f.price}` };
  }
  for (const g of map.garages || []) if (Math.hypot(g.x - p.x, g.z - p.z) < 6) return { type: 'info', en: 'Garage: bring a car here', he: 'מוסך: תביא לפה אוטו' };
  return null;
}

export const maxHp = (p) => 100 + (p.fit || 0);
export const garageCost = (v) => 60 + Math.round(Math.max(0, (v.T.hp - v.hp) / v.T.hp) * 180);

export function doAction(world, act) {
  const p = world.player;
  if (!act) return;
  if (act.heist) return doHeist(world, act);
  if (act.mission) return doMissionAction(world, act);
  if (act.type === 'food') {
    const f = act.item;
    if (p.hp >= maxHp(p)) { emit(world, 'full', p.x, p.z); return; }
    if (world.money < f.price) { emit(world, 'noMoney', p.x, p.z, { price: f.price }); return; }
    world.money -= f.price;
    p.hp = Math.min(maxHp(p), p.hp + f.hp);
    emit(world, 'buy', p.x, p.z, { en: f.en, he: f.he, price: f.price, hp: f.hp });
    say(world, act.spot ? act.spot.x : p.x, act.spot ? act.spot.z : p.z, world.rng() < 0.5 ? 'בתיאבון!' : 'עם חריף? יאללה!', { mood: 3 });
  } else if (act.type === 'garage') {
    const v = p.inVehicle;
    if (world.money < act.cost) { emit(world, 'noMoney', p.x, p.z, { price: act.cost }); return; }
    world.money -= act.cost;
    if (typeof V.repairVehicle === 'function') V.repairVehicle(world, v);
    else { v.hp = v.T.hp; v.burning = false; v.burnT = 0; }
    v.hp = v.T.hp;
    v.color = (v.color + 1 + Math.floor(world.rng() * 6)) % 8;
    v.paintT = world.t;
    // a fresh coat of paint where no officer can see you: they lose you
    const h = world.hunt, unseen = !h || h.searching || world.t - (h.seenT ?? -1e9) > 1.5;
    const cleared = world.heat > 0 && unseen;
    if (cleared) { world.heat = 0; if (h) Object.assign(h, { seen: true, searching: false, r: 0 }); }
    emit(world, 'garage', p.x, p.z, { cost: act.cost, cleared, seen: world.heat > 0 });
  } else if (act.type === 'job') {
    if (act.bike) {
      const b = spawnVehicle(world, 'bicycle', p.x, p.z, p.yaw, 'player');
      b.box = true; b.color = 0;
      p.inVehicle = b;
      emit(world, 'door', p.x, p.z);
    }
    startJob(world, act.kind);
  } else if (act.type === 'enter') enterKiosk(world, act.spot);
  else if (act.type === 'exit') leaveKiosk(world);
  else if (act.type === 'kbuy') kioskBuy(world, act);
  else if (act.type === 'paper') { emit(world, 'paper', p.x, p.z, { line: Math.floor(world.rng() * 1000) }); }
  else if (act.type === 'gym') {
    p.gymT = 3.2; p.gymAt = act.e;
    emit(world, 'gymStart', p.x, p.z);
  }
}

export function stepIsrael(world, input, dt) {
  const isr = setup(world), p = world.player;
  // E: once per press (the game loop may hand the same press to two short steps)
  if (input && input.interact && world.t - isr.eT > 0.25) { isr.eT = world.t; doAction(world, nearbyAction(world)); }
  if (world.mission && world.mission.job) stepJob(world, world.mission, dt);
  stepKiosk(world, input, dt);
  stepSprint(world, dt);
  stepGym(world, dt);
  stepVolley(world, dt);
  stepArtik(world, dt);
  stepDrums(world, dt);
  isr.slow -= dt;
  if (isr.slow > 0) return;
  isr.slow = 0.5;
  for (const v of world.vehicles) if (v.box === undefined) v.box = v.type === 'moped' && (v.id % 5) < 3;   // delivery mopeds with a box
  if (!world.autoSpawn || p.dead) return;
  spawnStreet(world);
  beachLife(world);
  parkLife(world);
}

// ---- the player at the beach gym ----
function stepGym(world, dt) {
  const p = world.player;
  if (!(p.gymT > 0)) return;
  if (p.inVehicle || p.dead) { p.gymT = 0; return; }
  const e = p.gymAt;
  p.gymT -= dt;
  p.x = e.x; p.z = e.z; p.moving = false;
  const k = (3.2 - p.gymT) * (e.type === 'bars' ? 2.2 : 1.6);
  p.y = e.type === 'bars' ? 0.5 + Math.abs(Math.sin(k * Math.PI)) * 0.35 : 0.3 + Math.abs(Math.sin(k * Math.PI)) * 0.6;
  if (p.gymT <= 0) {
    p.gymT = 0; p.y = 0;
    p.fit = Math.min(30, (p.fit || 0) + 3);
    p.hp = Math.min(maxHp(p), p.hp + 10);
    emit(world, 'gymDone', p.x, p.z, { fit: p.fit });
    say(world, p.x, p.z, ['יאללה כוח!', 'איזה שרירים!', 'עוד סט!'][Math.floor(world.rng() * 3)], { id: 0, mood: 3 });
  }
}

const nearPlayer = (world, x, z, r) => Math.hypot(x - world.player.x, z - world.player.z) < r;
const roomForPeds = (world, n) => world.peds.length + n < PED_CAP - 16;

// ---- bikes, electric scooters ----
function spawnStreet(world) {
  const p = world.player, rng = world.rng;
  let couriers = 0, scoots = 0;
  for (const e of world.peds) { if (e.role === 'courier') couriers++; else if (e.role === 'escoot') scoots++; }
  const want = couriers < CAPS_ISR.couriers ? 'courier' : scoots < CAPS_ISR.scooters ? 'escoot' : null;
  if (!want || !roomForPeds(world, 1)) return;
  const s = randomRoadPointNear(world.map, p.x, p.z, 30, 130, rng);
  if (!s) return;
  const side = rng() < 0.5 ? 1 : -1, off = pavementOffset(s.road) * side;
  const q = spawnPed(world, s.x - Math.cos(s.dir) * off, s.z + Math.sin(s.dir) * off, { role: want });
  q.speed = want === 'courier' ? 5.2 + rng() * 1.5 : 4 + rng();
  q.phone = false; q.wantsDog = false; q.arm = null;
}

// ---- the beach: drummers, volleyball, gym people, the ice-cream seller, the lifeguard, the bars, the market ----
function beachLife(world) {
  const isr = world.isr, p = world.player, map = world.map;
  // volleyball courts with players and people watching
  for (const c of map.courts || []) {
    let st = isr.courts.find((k) => k.c === c);
    if (st && !st.players.some((id) => world.peds.some((q) => q.id === id && q.state === 'volley'))) { isr.courts.splice(isr.courts.indexOf(st), 1); st = null; }
    if (st || !nearPlayer(world, c.x, c.z, 150) || !roomForPeds(world, 9)) continue;
    st = { c, players: [], ball: null, kind: c.kind || 'volley' };
    const circle = st.kind === 'circle';
    // volleyball and footvolley: two a side; a keepy-uppy circle: five round the ball
    const places = circle ? [0, 1, 2, 3, 4].map((k) => [Math.cos(k * 1.2566) * 2.6, Math.sin(k * 1.2566) * 2.6]) : [[-2, -4.5], [2, -3], [-2, 3], [2, 4.5]];
    for (const [sx, sz] of places) {
      const q = spawnPed(world, c.x + sx, c.z + sz, { role: st.kind === 'volley' ? 'volley' : 'foot', state: 'volley' });
      q.life = 'isr'; q.home = { x: c.x + sx, z: c.z + sz }; q.side = circle ? 0 : sz < 0 ? -1 : 1;
      q.yaw = circle ? angleTo(q.x, q.z, c.x, c.z) : sz < 0 ? 0 : Math.PI;
      st.players.push(q.id);
    }
    for (let k = 0; k < (circle ? 0 : 5); k++) {
      const a = world.rng() * 6.28, x = c.x + Math.cos(a) * 7.5, z = c.z + Math.sin(a) * 11;
      if (!walkable(map, x, z)) continue;
      const q = spawnPed(world, x, z, { role: 'sun', state: 'sit', pose: 'ground' });
      q.life = 'isr'; q.yaw = angleTo(x, z, c.x, c.z); q.seat = { x, z, yaw: q.yaw };
    }
    isr.courts.push(st);
  }
  // two people training at the outdoor gym
  if (map.gymPark && nearPlayer(world, map.gymPark.x, map.gymPark.z, 140) && !isr.gymPeds.some((id) => world.peds.some((q) => q.id === id && q.state === 'gym')) && roomForPeds(world, 2)) {
    isr.gymPeds = [];
    for (const e of map.gym.slice(1, 4)) {
      if (e.type === 'rings') continue;
      const q = spawnPed(world, e.x, e.z, { role: 'gym', state: 'gym' });
      q.life = 'isr'; q.gymAt = e; q.yaw = 0;
      isr.gymPeds.push(q.id);
    }
  }
  // the drum circle
  const [dx, dz] = map.origin ? toXZ(map, DRUMMERS[0], DRUMMERS[1]) : [-1e9, -1e9];
  const drumX = coastAt(map, dz) + 34;
  if (isr.drum && !world.peds.some((q) => q.role === 'drum' && q.state === 'sit')) isr.drum = null;
  if (!isr.drum && map.origin && shoreAt(map, dz) === 'beach' && nearPlayer(world, drumX, dz, 160) && roomForPeds(world, 12)) {
    isr.drum = { x: drumX, z: dz };
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2, x = drumX + Math.cos(a) * 3.2, z = dz + Math.sin(a) * 3.2;
      const q = spawnPed(world, x, z, { role: 'drum', state: 'sit', pose: 'ground' });
      q.life = 'isr'; q.yaw = angleTo(x, z, drumX, dz); q.seat = { x, z, yaw: q.yaw };
    }
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2 + 0.3, x = drumX + Math.cos(a) * 6, z = dz + Math.sin(a) * 6;
      const q = spawnPed(world, x, z, { role: 'dance', state: 'sit' });
      q.life = 'isr'; q.yaw = angleTo(x, z, drumX, dz); q.seat = { x, z, yaw: q.yaw };
    }
  }
  // the ice-cream seller walks the sand
  const coast = coastAt(map, p.z), onBeach = coast > 6 && shoreAt(map, p.z) === 'beach' && p.x - coast < 160;
  const a = isr.artik && world.peds.find((q) => q.id === isr.artik);
  if (!a || a.state === 'dead') isr.artik = null;
  if (!isr.artik && onBeach && roomForPeds(world, 1)) {
    const z = p.z + (world.rng() < 0.5 ? -40 : 40), x = coastAt(map, z) + 22;
    if (walkable(map, x, z)) {
      const q = spawnPed(world, x, z, { role: 'artik', state: 'vend' });
      q.life = 'isr'; q.dir = z < p.z ? 1 : -1; q.lane = 22; q.speed = 1.3;
      isr.artik = q.id;
    }
  }
  // the lifeguard on the loudspeaker
  isr.lifeT -= 0.5;
  if (isr.lifeT <= 0 && onBeach) {
    let tower = null, bd = 120;
    for (const s of map.beachSpots || []) if (s.type === 'lifeguard') { const d = Math.hypot(s.x - p.x, s.z - p.z); if (d < bd) { bd = d; tower = s; } }
    if (tower) {
      isr.lifeT = 11 + world.rng() * 8;
      say(world, tower.x, tower.z, LIFEGUARD[Math.floor(world.rng() * LIFEGUARD.length)], { y: 6.5, mood: 2, big: 1 });
      emit(world, 'megaphone', tower.x, tower.z);
    }
  }
  // the market sellers
  isr.marketT -= 0.5;
  if (isr.marketT <= 0 && map.stallSpots && map.stallSpots.length) {
    const near = map.stallSpots.filter((s) => nearPlayer(world, s.x, s.z, 45));
    if (near.length) {
      const s = near[Math.floor(world.rng() * near.length)];
      isr.marketT = 1.6 + world.rng() * 1.6;
      say(world, s.x, s.z, VENDOR[Math.floor(world.rng() * VENDOR.length)], { y: 3.2, mood: 3 });
    }
  }
}

// the beach bars' music and the drum circle: beats, only when you are close enough to hear them
function stepDrums(world, dt) {
  const isr = world.isr, p = world.player;
  isr.beatT -= dt;
  if (isr.beatT > 0) return;
  isr.beatT = 0.21;
  isr.beat = (isr.beat + 1) % 16;
  if (isr.drum && nearPlayer(world, isr.drum.x, isr.drum.z, 95)) {
    const b = isr.beat % 8;
    if (b === 0 || b === 3 || b === 6) emit(world, 'dum', isr.drum.x, isr.drum.z);
    else if (b !== 7) emit(world, 'tek', isr.drum.x, isr.drum.z);
    for (const q of world.peds) if (q.role === 'drum' && q.state === 'sit') q.swingT = world.t;
  }
  if (isr.beat % 2 === 0) {
    for (const s of world.map.beachSpots || []) {
      if (s.type !== 'bar' || !nearPlayer(world, s.x, s.z, 60)) continue;
      emit(world, isr.beat % 4 === 0 ? 'barkick' : 'barhat', s.x, s.z);
      break;
    }
  }
}

function stepVolley(world, dt) {
  const isr = world.isr;
  for (const st of isr.courts) {
    const ps = st.players.map((id) => world.peds.find((q) => q.id === id)).filter((q) => q && q.state === 'volley');
    for (const q of ps) {
      q.y = Math.max(0, (q.y || 0) - dt * 3);
      if (q.jumpT !== undefined && world.t - q.jumpT < 0.5) { const k = (world.t - q.jumpT) / 0.5; q.y = 4 * 0.8 * k * (1 - k); }
    }
    const circle = st.kind === 'circle', a = circle ? ps : ps.filter((q) => q.side < 0), b = circle ? ps : ps.filter((q) => q.side > 0);
    if (!a.length || !b.length || ps.length < 2) { st.ball = null; continue; }
    const B = st.ball;
    if (!B || world.t >= B.t0 + B.period) {
      const from = B ? ps.find((q) => q.id === B.to) || a[0] : a[0];
      // over the net to the other side; in a circle, to anyone else (and now and then a few touches to yourself)
      const other = circle ? ps.filter((q) => q !== from || world.rng() < 0.15) : from.side < 0 ? b : a;
      const to = other[Math.floor(world.rng() * other.length)];
      const self = to === from;
      st.ball = { from: from.id, to: to.id, t0: world.t, period: circle ? (self ? 0.55 : 0.95 + world.rng() * 0.3) : 1.25 + world.rng() * 0.4, fx: from.x, fz: from.z,
        h: circle ? (self ? 1.4 : 3) : 4.5, foot: st.kind !== 'volley', head: st.kind !== 'volley' && world.rng() < 0.3 };
      if (st.kind === 'volley' || st.ball.head || world.rng() < 0.3) from.jumpT = world.t;
      from.swingT = world.t; from.kick = st.ball.foot && !st.ball.head;
      if (nearPlayer(world, from.x, from.z, 70)) emit(world, st.ball.foot ? 'kick' : 'volley', from.x, from.z);
    }
    // the one receiving runs under the ball; the others drift back home
    for (const q of ps) {
      const tx = st.ball && q.id === st.ball.to ? q.home.x + Math.sin(st.ball.t0 * 3 + q.id) * 1.5 : q.home.x;
      const tz = q.home.z, d = Math.hypot(tx - q.x, tz - q.z);
      if (d > 0.2) { q.x += (tx - q.x) / d * Math.min(d, 3 * dt); q.z += (tz - q.z) / d * Math.min(d, 3 * dt); q.walkPhase += dt * 6; q.moving = true; }
      q.yaw = circle ? angleTo(q.x, q.z, st.c.x, st.c.z) : q.side < 0 ? 0 : Math.PI;
    }
  }
}

function stepArtik(world, dt) {
  const isr = world.isr, q = isr.artik && world.peds.find((e) => e.id === isr.artik);
  if (!q || q.state !== 'vend' || q.air || q.lying) return;
  const p = world.player, map = world.map;
  const near = Math.hypot(q.x - p.x, q.z - p.z);
  if (near < 3) { q.yaw = angleTo(q.x, q.z, p.x, p.z); q.moving = false; }
  else {
    const tx = coastAt(map, q.z) + q.lane, tz = q.z + q.dir * 3, a = angleTo(q.x, q.z, tx, tz);
    const r = resolveCircle(map, q.x + Math.sin(a) * q.speed * dt, q.z + Math.cos(a) * q.speed * dt, 0.35);
    if (r.hit || shoreAt(map, tz) !== 'beach') q.dir = -q.dir;
    q.x = r.x; q.z = r.z; q.yaw = a; q.walkPhase += q.speed * dt * 1.8; q.moving = true;
  }
  isr.artikT -= dt;
  if (isr.artikT <= 0 && near < 60) { isr.artikT = 5 + world.rng() * 3; say(world, q.x, q.z, ARTIK_CALL[Math.floor(world.rng() * ARTIK_CALL.length)], { id: q.id, mood: 3 }); }
}

// start the game on the sand at Gordon / Frishman, with the beach already busy
export function startAtBeach(world) {
  const map = world.map, p = world.player;
  if (!map.origin) return false;
  const z = toXZ(map, BEACH_START[0], BEACH_START[1])[1], c = coastAt(map, z);
  if (c <= 6) return false;
  const r = resolveCircle(map, c + 42, z, 0.4);
  p.x = r.x; p.z = r.z; p.yaw = -Math.PI / 2;
  world.camYaw = -Math.PI / 2;
  world.peds = world.peds.filter((e) => Math.hypot(e.x - p.x, e.z - p.z) < 220);
  world.vehicles = world.vehicles.filter((e) => Math.hypot(e.x - p.x, e.z - p.z) < 220);
  world.pickups = world.pickups.filter((e) => Math.hypot(e.x - p.x, e.z - p.z) < 220);
  if (world.life) world.life.groups.length = 0;
  for (let i = 0; i < 40; i++) { if (world.life) world.life.t = 0; stepLife(world, 0); }
  setup(world).slow = 0;
  for (let i = 0; i < 4; i++) { world.isr.slow = 0; stepIsrael(world, null, 0); }
  // something to ride on the promenade
  const n = nearestRoad(map, p.x + 70, p.z);
  if (n && n.d < 60) spawnVehicle(world, 'bicycle', p.x + 6, p.z + 2, 0, null).box = false;
  return true;
}

// ======================= inside the kiosk =======================
// The room (map.room) has walls the game knows about; you stand in it high up (p.y = ROOM.depth) so the renderer
// draws you inside the room it builds down there. Drinks in the fridges, snacks on the shelves, the kiosk guy behind
// the counter with the lottery tickets and the newspapers. Hit the shelves and everything falls off.
export const KIOSK = {
  drink: { en: 'Ice-cold drink (sprint!)', he: 'שתייה קרה (ספרינט!)', price: 6, hp: 5, sprint: 15 },
  snack: { en: 'Bag of crisps', he: 'שקית חטיף', price: 5, hp: 12 },
  shoko: { en: 'Chocolate milk in a bag', he: 'שוקו בשקית', price: 8, hp: 15 },
  lotto: { en: 'Scratch card', he: 'כרטיס גירוד', price: 10, hp: 0 },
};
const HELLO = ['שלום! מה בא לך?', 'אהלן אחי, מה נשמע?', 'ברוך הבא! יש שתייה קרה'];
const DUCK = ['וואי וואי וואי!', 'אתה תשלם על זה!', 'מה אתה עושה?! הסחורה!', 'יא משוגע! אני מתקשר למשטרה!'];
const BYE = ['יאללה ביי, תבוא שוב!', 'שיהיה יום טוב!'];

const inRoom = (world, lx, lz) => ({ x: world.map.room.x + lx, z: world.map.room.z + lz });
function makeItems(world) {
  const items = [], hw = ROOM.w / 2;
  // the snack shelves on the left wall: four shelves of bags; the fridges on the right: rows of bottles
  for (let shelf = 0; shelf < 4; shelf++) for (let k = 0; k < 7; k++) items.push({ x: -hw + 0.45, z: -2.6 + k * 0.7, y: 0.35 + shelf * 0.45, vx: 0, vy: 0, vz: 0, kind: 0, c: (k + shelf * 3) % 6, down: false, rot: 0 });
  for (let shelf = 0; shelf < 4; shelf++) for (let k = 0; k < 8; k++) items.push({ x: hw - 0.55, z: -2.7 + k * 0.6, y: 0.3 + shelf * 0.5, vx: 0, vy: 0, vz: 0, kind: 1, c: (k + shelf) % 5, down: false, rot: 0, fridge: true });
  return items;
}

function enterKiosk(world, spot) {
  const p = world.player, isr = setup(world), r = world.map.room;
  if (!r) return;
  isr.inside = { kind: 'kiosk', back: { x: spot.x, z: spot.z, yaw: spot.yaw + Math.PI }, items: isr.items && isr.itemsFor === spot ? isr.items : makeItems(world), duckT: 0, sayT: 0, messT: 0 };
  isr.items = isr.inside.items; isr.itemsFor = spot;
  const e = inRoom(world, 0, ROOM.d / 2 - 1.2);
  p.x = e.x; p.z = e.z; p.yaw = Math.PI; world.camYaw = Math.PI;
  world.lookYaw = Math.PI;   // main.js turns the camera to the counter (input owns the camera direction)
  p.y = ROOM.depth;
  emit(world, 'kioskIn', p.x, p.z, { yaw: Math.PI });
  guySay(world, HELLO[Math.floor(world.rng() * HELLO.length)]);
}
function leaveKiosk(world) {
  const p = world.player, isr = world.isr, b = isr.inside.back;
  isr.inside = null;
  const r = resolveCircle(world.map, b.x, b.z, 0.4);
  p.x = r.x; p.z = r.z; p.y = 0; p.yaw = b.yaw; world.camYaw = b.yaw;
  emit(world, 'kioskOut', p.x, p.z, { yaw: b.yaw });
}
function guySay(world, text, mood = 3) {
  const g = inRoom(world, 0, -2.6);
  say(world, g.x, g.z, text, { y: ROOM.depth + 2.3, mood, inside: 1 });
}

function kioskAction(world) {
  const p = world.player, r = world.map.room, lx = p.x - r.x, lz = p.z - r.z, hw = ROOM.w / 2, hd = ROOM.d / 2;
  const buy = (k, item) => ({ type: 'kbuy', k, item, en: `${item.en} ₪${item.price}`, he: `${item.he} ₪${item.price}` });
  if (lz > hd - 1.3 && Math.abs(lx) < 1.4) return { type: 'exit', en: 'Leave the kiosk', he: 'לצאת מהפיצוציה' };
  if (lx > hw - 1.9) return buy('drink', KIOSK.drink);
  if (lx < -hw + 1.7) return buy('snack', KIOSK.snack);
  if (lz < -0.4 && Math.abs(lx) < 2.8) return lx < -0.4 ? buy('lotto', KIOSK.lotto) : buy('shoko', KIOSK.shoko);
  if (Math.hypot(lx + 3, lz - 2.3) < 1.6) return { type: 'paper', en: 'Read the newspaper', he: 'לקרוא עיתון' };
  return null;
}

function kioskBuy(world, act) {
  const p = world.player, it = act.item;
  if (world.money < it.price) { emit(world, 'noMoney', p.x, p.z, { price: it.price }); guySay(world, 'אין כסף? אין שוקו!'); return; }
  world.money -= it.price;
  if (act.k === 'lotto') {
    const r = world.rng(), win = r < 0.04 ? 500 : r < 0.3 ? 20 : 0;
    world.money += win;
    emit(world, 'lotto', p.x, p.z, { win });
    guySay(world, win >= 500 ? 'וואו!!! זכית!' : win ? 'זכית בקטנה, יאללה!' : 'לא נורא, בפעם הבאה!');
    return;
  }
  p.hp = Math.min(maxHp(p), p.hp + it.hp);
  if (it.sprint) p.sprintT = it.sprint;
  emit(world, 'buy', p.x, p.z, { en: it.en, he: it.he, price: it.price, hp: it.hp });
  if (world.rng() < 0.5) guySay(world, ['בתיאבון!', 'עוד משהו?', 'תודה אחי!'][Math.floor(world.rng() * 3)]);
}

function stepKiosk(world, input, dt) {
  const isr = world.isr, K = isr && isr.inside, p = world.player;
  if (!K) return;
  const r = world.map.room;
  // died, arrested, or somehow far away: you are not in the kiosk any more
  if (!r || p.dead || p.inVehicle || Math.hypot(p.x - r.x, p.z - r.z) > 12) { isr.inside = null; p.y = 0; return; }
  p.y = ROOM.depth;
  const lx = p.x - r.x, lz = p.z - r.z;
  if (lz > ROOM.d / 2 + 0.1) { leaveKiosk(world); guySaySoon(world); return; }   // out through the door
  // a mess: a punch, a swing or a shot near the shelves, or a blast, throws things off them
  K.duckT = Math.max(0, K.duckT - dt); K.sayT -= dt;
  let hit = null;
  if (input && input.attack) hit = { x: lx + Math.sin(p.yaw) * 1.2, z: lz + Math.cos(p.yaw) * 1.2, r: p.weapon === 'fist' ? 1.3 : 2.4 };
  for (const e of world.events) if ((e.type === 'explosion' || e.type === 'shotgun') && Math.hypot(e.x - r.x, e.z - r.z) < 10) hit = { x: 0, z: 0, r: 20 };
  if (hit) {
    let n = 0;
    for (const it of K.items) {
      if (it.down || Math.hypot(it.x - hit.x, it.z - hit.z) > hit.r) continue;
      it.down = true; n++;
      const away = Math.sign(-it.x) || 1;
      it.vx = away * (1 + world.rng() * 2.5); it.vz = (world.rng() - 0.5) * 3; it.vy = 1 + world.rng() * 2.5; it.spin = (world.rng() - 0.5) * 12;
    }
    if (n) {
      emit(world, 'mess', p.x, p.z, { n });
      K.duckT = 2.5;
      if (K.sayT <= 0) { K.sayT = 2.5; guySay(world, DUCK[Math.floor(world.rng() * DUCK.length)], 1); }
    }
  }
  for (const it of K.items) {
    if (!it.down || (it.vy === 0 && it.y <= 0.06)) continue;
    it.vy -= 20 * dt; it.x += it.vx * dt; it.y += it.vy * dt; it.z += it.vz * dt; it.rot += (it.spin || 0) * dt;
    const hw = ROOM.w / 2 - 0.1, hd = ROOM.d / 2 - 0.1;
    if (Math.abs(it.x) > hw) { it.x = Math.sign(it.x) * hw; it.vx *= -0.3; }
    if (Math.abs(it.z) > hd) { it.z = Math.sign(it.z) * hd; it.vz *= -0.3; }
    if (it.y <= 0.06) { it.y = 0.06; it.vy = Math.abs(it.vy) > 2 ? -it.vy * 0.3 : 0; it.vx *= 0.5; it.vz *= 0.5; if (it.vy === 0) { it.vx = it.vz = 0; it.spin = 0; } }
  }
}
function guySaySoon(world) { const b = world.player; say(world, b.x, b.z, BYE[Math.floor(world.rng() * BYE.length)], { mood: 3 }); }

// the cold drink: a short burst of extra running speed
function stepSprint(world, dt) {
  const p = world.player;
  if (!(p.sprintT > 0)) return;
  p.sprintT -= dt;
  if (p.inVehicle || p.dead || !p.moving || world.isr.inside) return;
  const r = resolveCircle(world.map, p.x + Math.sin(p.yaw) * 4.5 * dt, p.z + Math.cos(p.yaw) * 4.5 * dt, 0.4);
  p.x = r.x; p.z = r.z;
}

// ---- parks: people on the grass and on benches, dogs running in the dog parks; people standing at kiosks ----
export const CAPS_PARK = { people: 10, standers: 3 };
function parkLife(world) {
  const isr = world.isr, map = world.map, p = world.player;
  if (!isr.parkTaken) isr.parkTaken = new Map();
  // forget spots whose people are gone
  for (const [k, id] of isr.parkTaken) if (!world.peds.some((q) => q.id === id && q.state !== 'dead')) isr.parkTaken.delete(k);
  let park = 0, stand = 0;
  for (const q of world.peds) { if (q.role === 'park' && q.state !== 'dead') park++; else if (q.role === 'stander' && q.state !== 'dead') stand++; }
  const spots = map.parkSpots || [];
  for (let i = 0; i < spots.length && park < CAPS_PARK.people && roomForPeds(world, 1); i++) {
    const s = spots[i];
    if (isr.parkTaken.has('p' + i) || !nearPlayer(world, s.x, s.z, 110) || nearPlayer(world, s.x, s.z, 25)) continue;
    const pose = s.kind === 'bench' ? 'chair' : world.rng() < 0.5 ? 'lie' : 'ground';
    const q = spawnPed(world, s.x, s.z, { role: 'park', state: 'sit', pose });
    q.life = 'isr'; q.yaw = s.yaw; q.seat = { x: s.x, z: s.z, yaw: s.yaw }; q.phone = world.rng() < 0.4;
    isr.parkTaken.set('p' + i, q.id); park++;
  }
  // dogs off the lead in the fenced dog parks
  for (const t of map.parkThings || []) {
    if (t.type !== 'dogpark' || !nearPlayer(world, t.x, t.z, 100) || world.dogs.some((d) => d.park === t)) continue;
    for (let k = 0; k < 3; k++) world.dogs.push({ id: world.nextId++, x: t.x - 4 + k * 4, z: t.z - 1, yaw: world.rng() * 6.28, owner: null, free: true, run: 0, moving: false, color: (k + Math.floor(t.x)) % 5, big: k === 1, park: t });
  }
  // a few people hanging around at the kiosks, chatting
  for (let i = 0; stand < CAPS_PARK.standers && i < 3 && roomForPeds(world, 1); i++) {
    const near = spotsNear(map, p.x, p.z, 80).filter((k) => k.kind === 'kiosk' && !nearPlayer(world, k.x, k.z, 20) && !isr.parkTaken.has('k' + k.x.toFixed(0)));
    if (!near.length) break;
    const k = near[Math.floor(world.rng() * near.length)];
    const x = k.x + Math.sin(k.yaw) * 1.2 + Math.cos(k.yaw) * (world.rng() - 0.5) * 2, z = k.z + Math.cos(k.yaw) * 1.2 - Math.sin(k.yaw) * (world.rng() - 0.5) * 2;
    if (!walkable(map, x, z) || onRoad(map, x, z, 0.4)) continue;
    const q = spawnPed(world, x, z, { role: 'stander', state: 'sit' });
    q.life = 'isr'; q.yaw = k.yaw + Math.PI; q.seat = { x, z, yaw: q.yaw }; q.phone = world.rng() < 0.5;
    isr.parkTaken.set('k' + k.x.toFixed(0), q.id); stand++;
  }
}
