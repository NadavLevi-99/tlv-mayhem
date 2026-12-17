// Money that matters: a short list of upgrades (faster car, tougher car, more nitro, body armour, better guns),
// flats in other neighbourhoods, the characters you can play, the fancy car classes, and the part of the save that
// holds all of it (prog.hz). Pure logic: no DOM. Robbing and the car list are in sim/heist.js, goals in sim/career.js.
import { WEAPONS } from './combat.js';
import { VEHICLE_TYPES, spawnVehicle, nitroMax } from './vehicle.js';
import { nearestRoad, resolveCircle } from './map.js';
import { toXZ } from './plan.js';

// ---------------- characters (original archetypes; invented names, nobody real, nobody from TV) ----------------
// look: what the renderer puts on you (render/progressfx.js): colours by body slot, which rig parts show, extras.
// perk: one small thing that is different when you play them. lines: what they shout (Hebrew bubbles).
export const CHARS = [
  { key: 'tough', name: 'Moshiko Chain', he: 'מושיקו שרשרת', tier: 0,
    den: 'The neighbourhood tough guy: tracksuit, gold chain, never in a hurry.', dhe: 'הקשוח של השכונה: טרנינג, שרשרת זהב, אף פעם לא ממהר.',
    perk: 'scare', pen: 'Sellers fold fast: the bag fills 30% quicker', phe: 'המוכרים נשברים מהר: השקית מתמלאת 30% מהר יותר',
    look: { top: 0x1d2a6b, pants: 0x1d2a6b, skin: 0xd4a072, hair: 0x1a1410, shoe: 0xf2f2f2, show: ['hairBuzz', 'beard'], extras: ['chain', 'stripes'] },
    lines: ['מה אתה מסתכל, אחי?', 'אני מכיר את אבא שלך!', 'בשכונה שלי זה עובד ככה.', 'יאללה, תעשה טובה לעצמך.'] },
  { key: 'barista', name: 'Noam Filter', he: 'נועם פילטר', tier: 0,
    den: 'The hipster barista: round glasses, a bun, opinions about oat milk.', dhe: 'הבריסטה ההיפסטר: משקפיים עגולים, קוקו, דעות על חלב שיבולת שועל.',
    perk: 'food', pen: 'Knows every place: food and kiosk buys cost half', phe: 'מכיר את כל המקומות: אוכל וקיוסק בחצי מחיר',
    look: { top: 0x6b7f5a, pants: 0x3f5f8a, skin: 0xf3d0b0, hair: 0x6a3d1e, shoe: 0x6b4a2a, show: ['hairBun', 'beard', 'roundglasses', 'apron'], apron: 0x3a2a1e },
    lines: ['זה לא קפה, זה חוויה.', 'יש לך כוס רב פעמית?', 'אני עושה את זה בשביל התוכן.', 'פלאט וייט? קח את הכל.'] },
  { key: 'savta', name: 'Savta Zehava', he: 'סבתא זהבה', tier: 0,
    den: 'Grandma with the shopping trolley. Nobody pushes in front of her at the market.', dhe: 'סבתא עם עגלת קניות. אף אחד לא נדחף לפניה בשוק.',
    perk: 'punch', pen: 'Hits hard: fists and the bat do almost double damage', phe: 'מרביצה חזק: אגרופים ומחבט כמעט כפול',
    look: { top: 0x8a3a6a, pants: 0x3a3a48, skin: 0xe8b98f, hair: 0xd8d8d8, shoe: 0x2a2a2a, show: ['hairBun', 'roundglasses', 'trolley', 'torsoF'], hide: ['torsoM'], trolley: 0x2e6fb8 },
    lines: ['אכלת משהו היום?', 'בזמני היה פה חול!', 'תתבייש לך!', 'אני אגיד לאמא שלך!'] },
  { key: 'fan', name: 'Kobi from the Stand', he: 'קובי מהיציע', tier: 0,
    den: 'Football-crazy: scarf on in August, voice gone since the derby.', dhe: 'משוגע על כדורגל: צעיף גם באוגוסט, בלי קול מאז הדרבי.',
    perk: 'flares', pen: 'Comes ready: 3 grenades every new life', phe: 'בא מוכן: 3 רימונים בכל חיים חדשים',
    look: { top: 0xe8c21e, sleeve: 0x151515, pants: 0x151515, skin: 0xb67d52, hair: 0x141110, shoe: 0x151515, show: ['hairShort', 'scarf', 'shorts'], scarf: [0xe8c21e, 0x151515] },
    lines: ['השנה זה קורה!', 'השופט עיוור!', 'אלוף! אלוף!', 'איבדתי את הקול כבר.'] },
  { key: 'dad', name: 'Roni Reserves', he: 'רוני מילואים', tier: 1,
    den: 'Reserve-duty dad back after 100 days: baby carrier on (empty), patience gone.', dhe: 'אבא חזר אחרי 100 ימי מילואים: מנשא על הבטן (ריק), סבלנות אין.',
    perk: 'tough', pen: '+25 max health', phe: '+25 בריאות מקסימלית',
    look: { top: 0x55623a, pants: 0xc8b48a, skin: 0x8d5a3a, hair: 0x2a1d14, shoe: 0x5a4632, show: ['hairBuzz', 'beard', 'carrier', 'shorts', 'sunglasses'], baby: 0x3a4a5a },
    lines: ['אני על שלוש שעות שינה.', 'שניה, אשתי מתקשרת.', 'במילואים היה יותר שקט.', 'תורידו את הווליום!'] },
  { key: 'dj', name: 'DJ Dudu Bass', he: 'די ג׳יי דודו בס', tier: 2,
    den: 'Plays the port bars till sunrise. The headphones never come off.', dhe: 'מנגן בברים של הנמל עד הזריחה. האוזניות לא יורדות.',
    perk: 'bass', pen: 'Bass boost: nitro refills much faster', phe: 'באס בוסט: הניטרו מתמלא הרבה יותר מהר',
    look: { top: 0x151515, pants: 0x2a2a2a, skin: 0xf3d0b0, hair: 0x9a3e1e, shoe: 0xf2f2f2, show: ['hairCurly', 'sunglasses', 'capBack'], hat: 0xff3d8a, extras: ['headphones'] },
    lines: ['תעלו את הבאס!', 'הדרופ מגיע!', 'אני לא ישן, אני מנגן.', 'יאללה, ידיים למעלה!'] },
];
const CH = Object.fromEntries(CHARS.map((c) => [c.key, c]));
export const charOf = (key) => CH[key] || CHARS[0];

// ---------------- the upgrade list: one simple list, big buttons ----------------
// levels: price[i] buys level i+1. tier: career tier needed (sim/career.js).
export const UPGRADES = [
  { id: 'engine', en: 'Faster car', he: 'אוטו מהיר יותר', den: 'More top speed and pull in every car you drive', dhe: 'יותר מהירות ותאוצה בכל אוטו שנוהגים בו', price: [900, 2600, 7000], tier: 0 },
  { id: 'armor', en: 'Tougher car', he: 'אוטו חזק יותר', den: 'Armour plates: every car you drive takes more hits', dhe: 'שריון: כל אוטו שנוהגים בו סופג יותר', price: [1200, 3500, 9000], tier: 0 },
  { id: 'nitro', en: 'More nitro', he: 'יותר ניטרו', den: 'A bigger nitro bottle', dhe: 'בלון ניטרו גדול יותר', price: [800, 2200, 5500], tier: 0 },
  { id: 'vest', en: 'Body armour', he: 'שכפ״ץ', den: 'Soaks up hits. A new one every life', dhe: 'סופג פגיעות. חדש בכל חיים', price: [1500, 6000], tier: 0 },
  { id: 'shotgun', en: 'Shotgun, every life', he: 'רובה ציד, בכל חיים', den: 'Start each life with a shotgun and 18 shells', dhe: 'מתחילים כל חיים עם רובה ציד ו-18 כדורים', price: [3000], tier: 1 },
  { id: 'smg', en: 'SMG, every life', he: 'תת-מקלע, בכל חיים', den: 'Start each life with an SMG and 120 rounds', dhe: 'מתחילים כל חיים עם תת-מקלע ו-120 כדורים', price: [8000], tier: 2 },
  { id: 'rocket', en: 'Rocket launcher, every life', he: 'משגר טילים, בכל חיים', den: 'Start each life with 4 rockets', dhe: 'מתחילים כל חיים עם 4 טילים', price: [30000], tier: 3 },
];
const UP = Object.fromEntries(UPGRADES.map((u) => [u.id, u]));
export const upgradeById = (id) => UP[id];
// how much more each level gives
// (as vehicle.js v.tune multipliers: power, armour divides damage taken, nitro tank size)
export const ENGINE = [1, 1.15, 1.3, 1.5], ARMOR = [1, 1.4, 1.9, 2.5], NITRO = [1, 1.35, 1.7, 2.2], VEST = [0, 50, 100];

// ---------------- flats: each one a place to wake up and to lose the police ----------------
// (the first flat, Shenkin, is the 'home' unlock in sim/progress.js, ₪2,000)
export const FLATS = [
  { id: 'florentin', en: 'Studio over a Florentin bar', he: 'סטודיו מעל בר בפלורנטין', price: 7000, tier: 1, at: [32.0566, 34.7676] },
  { id: 'jaffa', en: 'Old stone flat in Jaffa', he: 'דירת אבן ביפו', price: 20000, tier: 2, at: [32.0533, 34.7545] },
  { id: 'penthouse', en: 'Neve Tzedek penthouse (the dream)', he: 'פנטהאוז בנווה צדק (החלום)', price: 120000, tier: 3, at: [32.0617, 34.7662] },
];

// ---------------- fancy cars (luxury classes, no brands) ----------------
// the bodies (render/carmodels.js) and handling (vehicle.js HANDLING) of these classes come with the driving code
export const LUX = {
  coupe: { en: 'sports coupe', he: 'קופה ספורט', hp: 110 },
  cabrio: { en: 'convertible', he: 'קבריולט', hp: 100 },
  luxsuv: { en: 'luxury SUV', he: 'ג׳יפ יוקרה', hp: 160 },
  saloon: { en: 'big saloon', he: 'סלון ענק', hp: 130 },
};
export const LUX_COLORS = { white: [0xf6f6f4, 'white', 'לבן'], black: [0x111214, 'black', 'שחור'], red: [0xc41a1a, 'red', 'אדום'], silver: [0xb9bec4, 'silver', 'כסוף'], blue: [0x1f4fb0, 'blue', 'כחול'], gold: [0xc9a23a, 'gold', 'זהב'] };

// a fancy car of class cls: drives and looks like that class (v.shape)
export function spawnLux(world, cls, x, z, yaw, color = 'white', driver = null) {
  const c = LUX[cls] || LUX.coupe;
  const v = spawnVehicle(world, 'car', x, z, yaw, driver);
  v.shape = cls; v.lux = cls;
  v.T = { ...VEHICLE_TYPES.car, hp: c.hp };
  v.hp = c.hp;
  const col = LUX_COLORS[color] || LUX_COLORS.white;
  v.ownPaint = col[0]; v.luxColor = color;
  return v;
}

// ---------------- the save part (prog.hz) ----------------
export function newHz() { return { char: 'tough', up: {}, flats: {}, board: {}, carModel: '', career: null }; }
const okInt = (v, max) => (Number.isFinite(v) && v >= 0 ? Math.min(max, Math.floor(v)) : 0);
export function sanitizeHz(o) {
  const h = newHz();
  if (!o || typeof o !== 'object' || Array.isArray(o)) return h;
  if (CH[o.char]) h.char = o.char;
  if (o.up && typeof o.up === 'object') for (const u of UPGRADES) { const l = okInt(o.up[u.id], u.price.length); if (l) h.up[u.id] = l; }
  if (o.flats && typeof o.flats === 'object') for (const f of FLATS) if (o.flats[f.id]) h.flats[f.id] = 1;
  if (o.board && typeof o.board === 'object') for (const k of Object.keys(o.board).slice(0, 40)) if (o.board[k]) h.board[String(k).slice(0, 12)] = 1;
  if (LUX[o.carModel]) h.carModel = o.carModel;
  if (o.career && typeof o.career === 'object') {
    const c = o.career;
    h.career = { tier: okInt(c.tier, 9), goals: [] };
    if (Array.isArray(c.goals)) for (const g of c.goals.slice(0, 3)) if (g && typeof g.id === 'string') h.career.goals.push({ id: g.id.slice(0, 24), base: Number.isFinite(g.base) ? g.base : 0, done: g.done === true });
  }
  return h;
}
export const hzOf = (prog) => (prog.hz ||= newHz());
export const careerTier = (prog) => (prog.hz && prog.hz.career ? prog.hz.career.tier : 0);
export const level = (prog, id) => hzOf(prog).up[id] || 0;
export function bumpStat(prog, k, by = 1) { prog.stats[k] = (prog.stats[k] || 0) + by; }

// ---------------- buying ----------------
function pay(prog, world, price) {
  const have = world ? world.money : prog.money;
  if (!(price >= 0) || have < price) return false;
  if (world) world.money -= price;
  prog.money = have - price;
  return true;
}
// { ok, why: 'max' | 'tier' | 'money', price }
export function upgradeState(prog, id, money = prog.money) {
  const u = UP[id];
  if (!u) return { ok: false, why: 'unknown' };
  const l = level(prog, id);
  if (l >= u.price.length) return { ok: false, why: 'max' };
  const price = u.price[l];
  if (careerTier(prog) < u.tier) return { ok: false, why: 'tier', tier: u.tier, price };
  if (money < price) return { ok: false, why: 'money', price };
  return { ok: true, price };
}
export function buyUpgrade(prog, world, id) {
  const s = upgradeState(prog, id, world ? world.money : prog.money);
  if (!s.ok || !pay(prog, world, s.price)) return false;
  const h = hzOf(prog);
  h.up[id] = (h.up[id] || 0) + 1;
  bumpStat(prog, 'upgrades');
  if (world) { applyGear(world, prog); if (id === 'vest') world.player.armor = VEST[h.up.vest]; else if (['shotgun', 'smg', 'rocket'].includes(id)) giveGuns(world, prog); }
  return true;
}
export function flatState(prog, id, money = prog.money) {
  const f = FLATS.find((q) => q.id === id);
  if (!f) return { ok: false, why: 'unknown' };
  if (hzOf(prog).flats[id]) return { ok: false, why: 'owned' };
  if (careerTier(prog) < f.tier) return { ok: false, why: 'tier', tier: f.tier };
  if (money < f.price) return { ok: false, why: 'money' };
  return { ok: true };
}
export function buyFlat(prog, world, id) {
  const f = FLATS.find((q) => q.id === id);
  if (!flatState(prog, id, world ? world.money : prog.money).ok || !pay(prog, world, f.price)) return false;
  hzOf(prog).flats[id] = 1;
  bumpStat(prog, 'flats');
  return true;
}
export const charUnlocked = (prog, key) => careerTier(prog) >= charOf(key).tier;
export function pickChar(prog, key) {
  if (!CH[key] || !charUnlocked(prog, key)) return false;
  hzOf(prog).char = key;
  return true;
}
// your own car's model: plain, or a fancy class you have delivered at least once
export const carModels = (prog) => [''].concat(Object.keys(LUX).filter((c) => (prog.stats['car_' + c] || 0) > 0));
export function pickCarModel(prog, cls) {
  if (!carModels(prog).includes(cls)) return false;
  hzOf(prog).carModel = cls;
  return true;
}

// ---------------- what is in effect ----------------
const BASE = { fist: WEAPONS.fist.dmg, bat: WEAPONS.bat.dmg };
export const perkOf = (prog) => charOf(hzOf(prog).char).perk;
// world.gear: what the sim needs to know while you play (the UI calls this after anything changes)
export function applyGear(world, prog) {
  const perk = perkOf(prog), punch = perk === 'punch' ? 1.8 : 1;
  WEAPONS.fist.dmg = Math.round(BASE.fist * punch); WEAPONS.bat.dmg = Math.round(BASE.bat * punch);   // only the player uses these
  if (world) {
    world.gear = { perk, tier: careerTier(prog), engine: level(prog, 'engine'), armor: level(prog, 'armor'), nitro: level(prog, 'nitro'), vest: VEST[level(prog, 'vest')] };
    world.perk = perk;
  }
}
function giveGuns(world, prog) {
  const p = world.player, w = p.weapons;
  if (level(prog, 'shotgun')) { w.shotgun = Math.max(w.shotgun || 0, 18); p.weapon = 'shotgun'; }
  if (level(prog, 'smg')) { w.smg = Math.max(w.smg || 0, 120); p.weapon = 'smg'; }
  if (level(prog, 'rocket')) w.rocket = Math.max(w.rocket || 0, 4);
}
// a new life: the vest, the perk's extras, the guns you paid for
export function lifeGear(world, prog) {
  const p = world.player, perk = perkOf(prog);
  applyGear(world, prog);
  p.armor = VEST[level(prog, 'vest')];
  if (perk === 'tough') p.fit = Math.max(p.fit || 0, 25);
  if (perk === 'flares') p.weapons.grenades = Math.max(p.weapons.grenades || 0, 3);
  giveGuns(world, prog);
}

// the upgrades on the car you drive: vehicle.js reads v.tune (power, brakes, grip, nitro, armour)
export function tuneVehicle(world, v) {
  const G = world.gear;
  if (!G || !v || v.T.tank || v.type === 'bus' || v.type === 'bicycle' || v.type === 'scooter') return;
  const key = `${G.engine}|${G.armor}|${G.nitro}`;
  if (v.tuneKey === key) return;
  v.tuneKey = key;
  v.tune = { power: ENGINE[G.engine] || 1, brakes: 1, grip: 1, nitro: NITRO[G.nitro] || 1, armour: ARMOR[G.armor] || 1 };
}

// armour soaks up hits; the bass perk refills nitro; your car upgrades go on whatever you drive
export function stepGear(world, dt) {
  const p = world.player, G = world.gear;
  if (!G) return;
  if (p.dead) { p.lastHp = 0; return; }
  if (G.perk === 'food') for (const e of world.events) if (e.type === 'buy' && e.price > 0 && !e.refund) { e.refund = Math.floor(e.price / 2); world.money += e.refund; }
  if (p.lastHp > p.hp && p.armor > 0) {
    const soak = Math.min(p.armor, (p.lastHp - p.hp) * 0.6);
    p.hp += soak; p.armor -= soak;
  }
  p.lastHp = p.hp;
  const v = p.inVehicle;
  if (v) {
    tuneVehicle(world, v);
    if (G.perk === 'bass' && !v.boosting && Number.isFinite(v.nitro)) v.nitro = Math.min(nitroMax(v), v.nitro + 0.35 * dt);
  }
}

// ---------------- where the flats are ----------------
export function kerbAt(map, lat, lon) {
  if (!map.origin) return null;
  const [x, z] = toXZ(map, lat, lon);
  if (x < 10 || z < 10 || x > map.w - 10 || z > map.h - 10) return null;
  const n = nearestRoad(map, x, z);
  if (!n) return null;
  const off = (n.road.width || 8) / 2 + 1.6;
  const r = resolveCircle(map, n.x + Math.cos(n.dir) * off, n.z - Math.sin(n.dir) * off, 0.4);
  return { x: r.x, z: r.z, dir: n.dir };
}
export function flatSpot(map, id) {
  map.flatSpots ||= {};
  if (!(id in map.flatSpots)) { const f = FLATS.find((q) => q.id === id); map.flatSpots[id] = f ? kerbAt(map, f.at[0], f.at[1]) : null; }
  return map.flatSpots[id];
}
// every extra flat you own (Shenkin is sim/progress.js homeSpot)
export function ownedFlatSpots(map, prog) {
  const out = [];
  for (const f of FLATS) if (hzOf(prog).flats[f.id]) { const s = flatSpot(map, f.id); if (s) out.push({ ...s, id: f.id }); }
  return out;
}

// ---------------- the next thing worth saving up for (on the HUD line) ----------------
// the cheapest thing open to you that you cannot afford yet: { en, he, price, short }
export function nextBuy(prog, money) {
  const opts = [];
  for (const u of UPGRADES) { const s = upgradeState(prog, u.id, -1); if (s.why === 'money') opts.push({ en: u.en, he: u.he, price: s.price }); }
  for (const f of FLATS) if (flatState(prog, f.id, -1).why === 'money') opts.push({ en: f.en.split(' (')[0], he: f.he.split(' (')[0], price: f.price });
  opts.sort((a, b) => a.price - b.price);
  const want = opts.find((o) => o.price > money) || null;
  return want ? { ...want, short: want.price - money } : null;
}
