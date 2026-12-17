// Robbing shops and stealing fancy cars. Pure logic, no DOM.
//
// Robbing: walk up to a shop with a gun out (kiosks: walk in, to the counter) and press the use key. The seller puts
// their hands up (one in ten fights back), the bag fills while you stay close with the gun out, and you leave when it
// is full (or earlier, with less). The alarm rings: after a time that depends on the neighbourhood and the hour, the
// police come. The take goes straight into your money but stays "hot" (world.hotCash: the part of world.money that
// is hot) until the police lose you or you get home. Arrested: sim/pursuit.js takes it back off your money. A robbed shop pulls its shutter down for a while ("סגור").
// world.alarm = { x, z, t, kind, policeIn, arrived } while an alarm rings (the police builder may read it).
//
// Fancy cars: a contact sends a car from the most-wanted list (WANTED). It waits parked at a real place; steal it
// (the owner shouts, one star), lose the police, and leave it at the drop-off garage in time. Pay goes with its condition.
//
// Events for the UI and the career (sim/career.js): robStart, robDone {take, kind, zone}, hotClean {cash, stars},
// policeArrive, carOffer, carStolen, carDone {id, cls, pay, cond}, carFail {why}, carHot.
import { heatLevel, crime, addHeat, emit, HEAT_LEVELS } from './score.js';
import { shopNear, zoneAt, nearestRoad, randomRoadPointNear, resolveCircle } from './map.js';
import { spotsNear, toXZ, ROOM } from './plan.js';
import { spawnPed } from './ped.js';
import { say } from './jobs.js';
import { spawnLux, LUX, LUX_COLORS, kerbAt } from './economy.js';

// ---------------- robbing ----------------
// take: ₪ range, fill: seconds for a full bag, tier: career tier needed. Banks are never robbable.
export const ROB = {
  kiosk: { take: [120, 240], fill: 5, tier: 0, en: 'kiosk', he: 'פיצוציה' },
  grocery: { take: [180, 360], fill: 6, tier: 0, en: 'grocery', he: 'מכולת' },
  bakery: { take: [140, 280], fill: 5, tier: 0, en: 'bakery', he: 'מאפייה' },
  deli: { take: [200, 380], fill: 6, tier: 0, en: 'deli', he: 'מעדנייה' },
  spices: { take: [160, 320], fill: 5, tier: 0, en: 'spice shop', he: 'חנות תבלינים' },
  pharmacy: { take: [380, 700], fill: 7, tier: 1, en: 'pharmacy', he: 'בית מרקחת' },
  wine: { take: [300, 560], fill: 7, tier: 1, en: 'wine shop', he: 'חנות יין' },
  clothes: { take: [320, 600], fill: 7, tier: 1, en: 'clothes shop', he: 'חנות בגדים' },
  shoes: { take: [300, 560], fill: 7, tier: 1, en: 'shoe shop', he: 'חנות נעליים' },
  phones: { take: [700, 1300], fill: 9, tier: 2, en: 'phone shop', he: 'חנות סלולר' },
  optician: { take: [550, 950], fill: 8, tier: 2, en: 'optician', he: 'אופטיקה' },
  jewelry: { take: [1600, 3000], fill: 11, tier: 3, en: 'jeweller', he: 'תכשיטן', guard: true },
};
export const ZONE_TAKE = { towers: 1.3, north: 1.2, nevetzedek: 1.25, sarona: 1.2, namal: 1.1, center: 1, kerem: 0.9, florentin: 0.85, jaffa: 0.85 };
export const ZONE_POLICE = { towers: 20, center: 24, sarona: 22, north: 26, namal: 26, nevetzedek: 28, kerem: 30, florentin: 32, jaffa: 34 };
export const MEDINA = [32.0866, 34.7893];   // Kikar Hamedina: the jewellers there pay the most
export const CLOSED_TIME = 300;              // seconds a robbed shop keeps its shutter down
export const ROB_REACH = 7;                  // stay this close with the gun out or the hold-up is over
const GUNS_OUT = new Set(['pistol', 'smg', 'rifle', 'shotgun', 'minigun', 'rocket', 'flame']);

const LINES = {
  plead: ['בבקשה, יש לי ילדים!', 'קח הכל, רק אל תירה!', 'אני רק עובד פה, אחי!', 'אמא שלי תהרוג אותי…', 'בסדר, בסדר, רגוע!'],
  bargain: ['אולי חצי? עשרים אחוז הנחה?', 'קח גם במבה, על חשבון הבית!', 'אתה רוצה קבלה?', 'אפשר בתשלומים?', 'אני נותן לך גם כרטיס מועדון!'],
  insult: ['מה אתה, משוגע?!', 'יא חצוף!', 'אתה לא מתבייש?!', 'בפעם הבאה תביא שקית משלך!', 'תביא ת׳כסף בחזרה ביום שישי!'],
  fight: ['אתה לא מכיר אותי!', 'יאללה, בוא נראה אותך!', 'פה זה לא הולך ככה!', 'אני קורא לכל המשפחה!'],
  done: ['תסגור את הדלת ביציאה!', 'שיהיה לך בהצלחה… לא באמת!', 'אני מתקשר למשטרה!'],
};
const pick = (world, a) => a[Math.floor(world.rng() * a.length) % a.length];
const hash = (x, z) => { const v = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453; return v - Math.floor(v); };
export const shopKey = (s) => Math.round(s.x) + ',' + Math.round(s.z);
export const isArmed = (p) => GUNS_OUT.has(p.weapon) && (p.weapons[p.weapon] || 0) > 0;
export const isNightHour = (h) => h != null && (h >= 22 || h < 6);

function H(world) { return (world.hz ||= { closed: {}, offerT: 40, hotT: 0, maxStars: 0 }); }
export const isClosed = (world, key) => (H(world).closed[key] || 0) > world.t;
const tierNow = (world) => (world.gear && world.gear.tier) || 0;

// how much this shop has in the till, and how long until the police come
export function takeFor(world, kind, x, z) {
  const R = ROB[kind];
  if (!R) return 0;
  const map = world.map, zone = zoneAt(map, x, z);
  let mult = ZONE_TAKE[zone] || 1;
  if (map.origin) { const [mx, mz] = toXZ(map, MEDINA[0], MEDINA[1]); if (Math.hypot(mx - x, mz - z) < 170) mult *= 1.8; }
  if (isNightHour(world.hour)) mult *= 1.15;
  const r = hash(x, z);
  return Math.round((R.take[0] + (R.take[1] - R.take[0]) * r) * mult / 10) * 10;
}
export function policeTime(world, x, z) {
  return (ZONE_POLICE[zoneAt(world.map, x, z)] || 26) + (isNightHour(world.hour) ? 6 : 0);
}

// what the use key would do right here (sim/israel.js asks this first), or null
export function heistAction(world) {
  const p = world.player, map = world.map, isr = world.isr;
  if (p.dead || p.inVehicle) return null;
  if (world.rob) return { type: 'info', heist: true, en: 'Keep the gun on them…', he: 'תשאיר עליהם את הנשק…' };
  const K = isr && isr.inside;
  if (K && map.room) {
    const lz = p.z - map.room.z;
    if (!isArmed(p) || lz > 0.6) return null;
    const key = shopKey(K.back);
    if (isClosed(world, key)) return null;
    return { type: 'rob', heist: true, inside: true, kind: 'kiosk', key, x: K.back.x, z: K.back.z, en: 'HOLD UP the kiosk!', he: 'שוד! ידיים למעלה!' };
  }
  // the kiosks' doors: shut while their shutter is down
  for (const s of spotsNear(map, p.x, p.z, 3.4)) if (s.kind === 'kiosk' && isClosed(world, shopKey(s))) return { type: 'info', heist: true, en: 'Closed (shutter down)', he: 'סגור' };
  const s = shopNear(map, p.x, p.z, 3);
  if (!s || !ROB[s.kind] || s.kind === 'kiosk') return null;
  const key = shopKey(s), name = s.nameHe || s.name;
  if (isClosed(world, key)) return { type: 'info', heist: true, en: 'Closed (shutter down)', he: 'סגור' };
  if (!isArmed(p)) return null;
  const R = ROB[s.kind];
  if (tierNow(world) < R.tier) return { type: 'info', heist: true, en: `Too big a job for now (career level ${R.tier + 1})`, he: `גדול עליך בינתיים (שלב ${R.tier + 1} בקריירה)` };
  return { type: 'rob', heist: true, kind: s.kind, key, x: s.x, z: s.z, yaw: s.yaw, name: s.name, nameHe: s.nameHe,
    en: `HOLD UP the ${R.en}${s.name ? ' ' + s.name : ''}!`, he: `שוד ב${name || R.he}!` };
}
export function doHeist(world, act) {
  if (act.type === 'rob') startRobbery(world, act);
}

export function startRobbery(world, act) {
  const p = world.player, R = ROB[act.kind];
  if (!R || world.rob) return null;
  const take = takeFor(world, act.kind, act.x, act.z);
  const zone = zoneAt(world.map, act.x, act.z);
  const scare = world.perk === 'scare';
  const fights = world.rng() < (scare ? 0.04 : 0.1);
  const rob = { key: act.key, kind: act.kind, inside: !!act.inside, x: act.x, z: act.z, take, bag: 0, fill: R.fill / (scare ? 1.3 : 1), zone,
    react: fights ? 'fight' : 'comply', lineT: 0.3, seller: null, guard: null, name: act.nameHe || act.name || '' };
  if (rob.inside) world.isr.inside.handsUp = true;
  else {
    // the seller comes to the door with their hands up
    const yaw = Math.atan2(p.x - act.x, p.z - act.z);
    const q = spawnPed(world, act.x, act.z, { state: 'sit', pose: 'stand', noTough: true });
    Object.assign(q, { life: 'heist', yaw, seat: { x: act.x, z: act.z, yaw }, act: 'handsup', phone: false, wantsDog: false, arm: null });
    rob.seller = q.id;
    if (fights) Object.assign(q, { tough: true, arm: 'bat', state: 'fight', act: null, seat: null, pose: null });
    if (R.guard) {
      const g = spawnPed(world, act.x + Math.cos(yaw) * 4, act.z - Math.sin(yaw) * 4, { state: 'fight', noTough: true });
      Object.assign(g, { tough: true, gun: true, life: 'heist', hp: 110, look: { ...g.look, top: 0x141414, sleeve: 0x141414, pants: 0x141414, hat: 'cap', hatC: 0x141414, carry: [] } });
      rob.guard = g.id;
      say(world, g.x, g.z, 'עצור! אבטחה!', { id: g.id, mood: 1 });
    }
  }
  if (fights) rob.react = 'fight';
  world.rob = rob;
  world.alarm = { x: act.x, z: act.z, t: world.t, kind: 'shop', policeIn: policeTime(world, act.x, act.z), arrived: false };
  crime(world, 0, 25);
  emit(world, 'robStart', act.x, act.z, { kind: act.kind, take, fight: fights });
  return rob;
}

function sellerSay(world, rob, text, mood = 1) {
  if (rob.inside) {
    const r = world.map.room;
    say(world, r.x, r.z - 2.6, text, { y: ROOM.depth + 2.3, mood, inside: 1 });
  } else {
    const q = world.peds.find((e) => e.id === rob.seller);
    if (q) say(world, q.x, q.z, text, { id: q.id, mood });
  }
}

function endRobbery(world, why) {
  const rob = world.rob, p = world.player;
  world.rob = null;
  const got = rob.bag >= 0.999 ? rob.take : Math.round(rob.take * rob.bag / 10) * 10;
  H(world).closed[rob.key] = world.t + CLOSED_TIME;
  if (rob.inside && world.isr && world.isr.inside) world.isr.inside.handsUp = false;
  const q = world.peds.find((e) => e.id === rob.seller);
  if (q && q.state !== 'dead' && !q.lying) {
    if (q.state !== 'fight') { q.state = 'flee'; q.fleeX = p.x; q.fleeZ = p.z; q.fleeT = 5; q.fleeYaw = null; q.act = null; q.seat = null; q.pose = null; }
    q.life = null;
  }
  const g = world.peds.find((e) => e.id === rob.guard);
  if (g) g.life = null;
  if (why !== 'dead' && got > 0) sellerSay(world, rob, pick(world, LINES.done));
  if (got > 0 && why !== 'dead') { world.hotCash = (world.hotCash || 0) + got; world.money += got; }
  emit(world, 'robDone', rob.x, rob.z, { take: why === 'dead' ? 0 : got, full: rob.bag >= 0.999, kind: rob.kind, zone: rob.zone, why });
}

function stepRobbery(world, dt) {
  const rob = world.rob, p = world.player;
  if (!rob) return;
  if (p.dead) return endRobbery(world, 'dead');
  const inside = world.isr && world.isr.inside;
  const near = rob.inside ? !!inside && !p.inVehicle : !p.inVehicle && Math.hypot(p.x - rob.x, p.z - rob.z) < ROB_REACH;
  if (!near) return endRobbery(world, 'left');
  if (!isArmed(p)) return endRobbery(world, 'lowered');
  const q = rob.seller != null ? world.peds.find((e) => e.id === rob.seller) : null;
  // a seller who fought back fills the bag only once they are down (then you help yourself)
  let rate = 1;
  if (rob.react === 'fight') {
    const down = !q || q.state === 'dead' || q.lying || q.downT > 0 || q.state === 'flee';
    rate = down ? 1.5 : 0;
  } else if (q && q.state === 'sit') { q.act = 'handsup'; q.yaw = Math.atan2(p.x - q.x, p.z - q.z); q.seat.yaw = q.yaw; }
  rob.bag = Math.min(1, rob.bag + (dt / rob.fill) * rate);
  rob.lineT -= dt;
  if (rob.lineT <= 0) {
    rob.lineT = 2.6 + world.rng() * 1.2;
    const pool = rob.react === 'fight' && rate === 0 ? LINES.fight : pick(world, [LINES.plead, LINES.plead, LINES.bargain, LINES.insult]);
    sellerSay(world, rob, pick(world, pool));
  }
  if (rob.bag >= 1) endRobbery(world, 'full');
}

// the alarm: when the time is up the police come, harder if you are still near the shop
function stepAlarm(world, dt) {
  const a = world.alarm, p = world.player;
  if (!a) return;
  if (!a.arrived) {
    a.policeIn -= dt;
    if (a.policeIn <= 0) {
      a.arrived = true; a.t = world.t;
      const close = Math.hypot(p.x - a.x, p.z - a.z) < 200;
      const want = close ? HEAT_LEVELS[2] + 5 : HEAT_LEVELS[1] + 5;
      if (!p.dead && world.heat < want) addHeat(world, want - world.heat);
      emit(world, 'policeArrive', a.x, a.z, { close });
    }
  } else if (world.t - a.t > 15) world.alarm = null;
}

// hot cash: yours once nobody is after you any more; gone if they get you
function stepHot(world, dt) {
  const h = H(world), p = world.player;
  const lvl = heatLevel(world);
  if (!(world.hotCash > 0)) { h.maxStars = lvl; h.hotT = 0; return; }
  h.maxStars = Math.max(h.maxStars, lvl);
  if (p.dead) {
    // arrested: the police take it (sim/pursuit.js); knocked down: it is still in your pocket, just not hot any more
    if (world.deathWhy !== 'busted') { world.hotCash = 0; h.maxStars = 0; }
    world.alarm = null;
    return;
  }
  if (world.rob) return;
  // home: the stash goes under the bed, whatever the alarm is doing
  const home = (world.safeHouses || (world.safeHouse ? [world.safeHouse] : [])).some((s) => Math.hypot(s.x - p.x, s.z - p.z) < 7);
  const clear = lvl === 0 && (!world.alarm || world.alarm.arrived);
  h.hotT = clear || home ? h.hotT + dt : 0;
  if (h.hotT >= (home ? 0.3 : 1.2)) {
    const cash = world.hotCash;
    world.hotCash = 0; h.hotT = 0;
    if (home && world.alarm && !world.alarm.arrived) world.alarm = null;
    emit(world, 'hotClean', p.x, p.z, { cash, stars: h.maxStars, home });
    h.maxStars = 0;
  }
}

// ---------------- fancy cars: the most-wanted list ----------------
// [id, class, colour, place en, place he, lat, lon, tier, pay]
export const WANTED = [
  ['nt-conv', 'cabrio', 'white', 'Neve Tzedek', 'נווה צדק', 32.0612, 34.7668, 0, 1800],
  ['roth-saloon', 'saloon', 'black', 'Rothschild Boulevard', 'שדרות רוטשילד', 32.0640, 34.7745, 0, 2200],
  ['port-coupe', 'coupe', 'red', 'the Old Port', 'נמל תל אביב', 32.0962, 34.7740, 1, 2600],
  ['hotel-conv', 'cabrio', 'blue', 'the seafront hotels', 'המלונות בטיילת', 32.0795, 34.7688, 1, 2400],
  ['sarona-suv', 'luxsuv', 'white', 'Sarona', 'שרונה', 32.0717, 34.7865, 1, 3000],
  ['medina-suv', 'luxsuv', 'silver', 'Kikar Hamedina', 'כיכר המדינה', 32.0866, 34.7893, 2, 3600],
  ['towers-coupe', 'coupe', 'gold', 'the Business District', 'מרכז העסקים', 32.0742, 34.7905, 2, 3800],
  ['habima-conv', 'cabrio', 'red', 'Habima Square', 'כיכר הבימה', 32.0727, 34.7790, 2, 3200],
  ['jaffa-coupe', 'coupe', 'black', 'Jaffa Port', 'נמל יפו', 32.0535, 34.7508, 3, 4500],
  ['nt-saloon', 'saloon', 'white', 'Neve Tzedek', 'נווה צדק', 32.0625, 34.7678, 3, 5000],
].map(([id, cls, color, en, he, lat, lon, tier, pay]) => ({ id, cls, color, en, he, at: [lat, lon], tier, pay }));
export const wantedById = (id) => WANTED.find((w) => w.id === id);
export const carName = (w, he) => (he ? `${LUX[w.cls].he} ${LUX_COLORS[w.color][2]}` : `${LUX_COLORS[w.color][1]} ${LUX[w.cls].en}`);
export const OWNER_LINES = ['הי!!! האוטו שלי!!!', 'גנב! תעצרו אותו!', 'רק עשיתי ליסינג!', 'זה של אשתי!!!', 'משטרה!!! משטרה!!!'];

// a place for the car (on the real map) or, on a test map, somewhere down the road
function placeFor(world, w) {
  const s = kerbAt(world.map, w.at[0], w.at[1]);
  if (s) return s;
  const p = world.player;
  for (let k = 0; k < 20; k++) { const r = randomRoadPointNear(world.map, p.x, p.z, 50, 160, world.rng); if (r) return { x: r.x, z: r.z, dir: r.dir }; }
  return null;
}
function dropFor(world, x, z) {
  const gs = (world.map.garages || []).map((g) => ({ g, d: Math.hypot(g.x - x, g.z - z) })).filter((q) => q.d > 300 && q.d < 1100).sort((a, b) => a.d - b.d);
  if (gs.length) return { x: gs[0].g.x, z: gs[0].g.z };
  for (let k = 0; k < 20; k++) { const r = randomRoadPointNear(world.map, x, z, 100, 260, world.rng); if (r) return { x: r.x, z: r.z }; }
  return null;
}
export function startCarJob(world, w) {
  if (!w || world.carJob) return null;
  const s = placeFor(world, w);
  if (!s) return null;
  const drop = dropFor(world, s.x, s.z);
  if (!drop) return null;
  world.carJob = { id: w.id, cls: w.cls, color: w.color, en: w.en, he: w.he, pay: w.pay, x: s.x, z: s.z, dir: s.dir, drop, stage: 'find', vid: null, t: 0, total: 0, hotSaid: 0 };
  world.waypoint = { x: s.x, z: s.z };
  emit(world, 'carOffer', s.x, s.z, { id: w.id, cls: w.cls, color: w.color, en: w.en, he: w.he, pay: w.pay });
  return world.carJob;
}
export function cancelCarJob(world) {
  const j = world.carJob;
  if (!j) return;
  world.carJob = null;
  if (world.waypoint && (Math.hypot(world.waypoint.x - j.x, world.waypoint.z - j.z) < 1 || Math.hypot(world.waypoint.x - j.drop.x, world.waypoint.z - j.drop.z) < 1)) world.waypoint = null;
}
function failCar(world, why) {
  const j = world.carJob;
  cancelCarJob(world);
  emit(world, 'carFail', world.player.x, world.player.z, { why, id: j.id });
}
function stepCarJob(world, dt) {
  const j = world.carJob, p = world.player;
  if (!j) return;
  let v = j.vid != null ? world.vehicles.find((c) => c.id === j.vid) : null;
  if (j.stage === 'find') {
    if (v && v.dead) return failCar(world, 'wrecked');
    // parked at the kerb, waiting, once you are close enough to matter
    if (!v && Math.hypot(p.x - j.x, p.z - j.z) < 190) {
      const n = nearestRoad(world.map, j.x, j.z);
      if (n) {
        const off = (n.road.width || 8) / 2 - 1.3;
        v = spawnLux(world, j.cls, n.x + Math.cos(n.dir) * off, n.z - Math.sin(n.dir) * off, n.dir, j.color);
        v.wanted = j.id; j.vid = v.id;
      }
    }
    if (v && p.inVehicle === v) {
      j.stage = 'drive';
      j.total = j.t = Math.round(Math.hypot(j.drop.x - v.x, j.drop.z - v.z) / 9 + 50);
      world.waypoint = { x: j.drop.x, z: j.drop.z };
      crime(world, Math.max(0, HEAT_LEVELS[1] + 5 - world.heat), 20);
      // the owner runs out of the café shouting
      const o = spawnPed(world, v.x + Math.cos(v.yaw) * 3, v.z - Math.sin(v.yaw) * 3, { noTough: true });
      o.state = 'flee'; o.fleeX = v.x; o.fleeZ = v.z; o.fleeT = 4;
      say(world, o.x, o.z, pick(world, OWNER_LINES), { id: o.id, mood: 1, big: 1 });
      emit(world, 'carStolen', v.x, v.z, { id: j.id, cls: j.cls });
    }
    return;
  }
  if (!v || v.dead || v.burning) return failCar(world, 'wrecked');
  j.t -= dt;
  if (j.t <= 0) return failCar(world, 'late');
  if (p.inVehicle !== v || Math.hypot(v.x - j.drop.x, v.z - j.drop.z) > 10 || Math.abs(v.speed) > 4) return;
  if (heatLevel(world) > 0) {
    if (world.t - j.hotSaid > 6) { j.hotSaid = world.t; emit(world, 'carHot', v.x, v.z); }
    return;
  }
  const cond = Math.max(0, Math.min(1, v.hp / v.T.hp));
  const pay = Math.round((j.pay * (0.3 + 0.7 * cond)) / 10) * 10;
  world.money += pay;
  // into the garage it goes; you step out by the door
  p.inVehicle = null; v.driver = null;
  world.vehicles = world.vehicles.filter((c) => c !== v);
  const r = resolveCircle(world.map, v.x + Math.cos(v.yaw) * 2.2, v.z - Math.sin(v.yaw) * 2.2, 0.4);
  p.x = r.x; p.z = r.z;
  world.carJob = null;
  if (world.waypoint && Math.hypot(world.waypoint.x - j.drop.x, world.waypoint.z - j.drop.z) < 1) world.waypoint = null;
  emit(world, 'carDone', j.drop.x, j.drop.z, { id: j.id, cls: j.cls, pay, cond });
}

// the next car on the list for you: not delivered yet, open at your tier
export function nextWanted(board, tier) { return WANTED.find((w) => !board[w.id] && w.tier <= tier) || null; }

// ---------------- every step ----------------
export function stepHeist(world, dt) {
  stepRobbery(world, dt);
  stepAlarm(world, dt);
  stepHot(world, dt);
  stepCarJob(world, dt);
}
