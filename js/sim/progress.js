// Long-term progress: the save (money, rank, unlocks, outfit, stats, achievements, settings), XP and ranks,
// the shop of unlocks, the achievements, and the life summary. Pure logic: no DOM. The UI (ui/menu.js) passes
// in localStorage, reads the notes this returns and draws them.
import { nearestRoad, resolveCircle, coastAt, zoneAt, ZONES } from './map.js';
import { toXZ } from './plan.js';
import { heatLevel, comboMult } from './score.js';
import { spawnVehicle, NITRO_MAX } from './vehicle.js';
import { startAtBeach, maxHp } from './israel.js';
import { stepSpawn } from './spawn.js';
import { newHz, sanitizeHz, hzOf, charOf, applyGear, lifeGear, ownedFlatSpots, spawnLux, LUX } from './economy.js';

export const SAVE_KEY = 'tlv-mayhem-save';
export const SAVE_VERSION = 1;
export const NEW_GAME_MONEY = 100;
export const AUTOSAVE_EVERY = 20;
const MAX_MONEY = 1e9;

// ---------------- ranks ----------------
export const RANKS = [
  { xp: 0, en: 'Tourist', he: 'תייר' },
  { xp: 250, en: 'New in Town', he: 'עולה חדש' },
  { xp: 700, en: 'Florentin Student', he: 'סטודנט בפלורנטין' },
  { xp: 1400, en: 'Bike Courier', he: 'שליח על אופניים' },
  { xp: 2400, en: 'Sherut Driver', he: 'נהג שירות' },
  { xp: 3800, en: 'Kiosk Regular', he: 'קבוע בפיצוציה' },
  { xp: 5600, en: 'Dizengoff Night Owl', he: 'חיית לילה בדיזנגוף' },
  { xp: 8000, en: 'Wanted on the Promenade', he: 'מבוקש בטיילת' },
  { xp: 11000, en: 'Jaffa Legend', he: 'אגדה ביפו' },
  { xp: 15000, en: 'Boss of the Boulevard', he: 'הבוס של השדרה' },
  { xp: 20000, en: 'Mayor of Mayhem', he: 'ראש עיריית הבלגן' },
  { xp: 27000, en: 'King of the City', he: 'מלך העיר' },
];
export function rankOf(xp) {
  let r = 0;
  for (let i = 0; i < RANKS.length; i++) if (xp >= RANKS[i].xp) r = i;
  return r;
}
// where you stand: rank index, its title, XP into this rank and how far to the next (frac 0..1, 1 at the top rank)
export function rankInfo(xp) {
  const i = rankOf(xp), cur = RANKS[i], next = RANKS[i + 1];
  return { i, en: cur.en, he: cur.he, next: next ? next.xp : null, frac: next ? (xp - cur.xp) / (next.xp - cur.xp) : 1 };
}

// ---------------- the shop: unlocks ----------------
// cat: start (where a new life begins), loadout (what you carry), home, car, perk, paint, shirt, hat, glasses
// price in ₪, rank needed, needs = another unlock first. Items with price 0 and rank 0 are owned from the start.
export const UNLOCKS = [
  // where you start
  { id: 'start-diz', cat: 'start', en: 'Dizengoff Street', he: 'רחוב דיזנגוף', price: 0, rank: 0 },
  { id: 'start-beach', cat: 'start', en: 'Gordon Beach', he: 'חוף גורדון', price: 0, rank: 0 },
  { id: 'start-jaffa', cat: 'start', en: 'Jaffa Clock Tower', he: 'מגדל השעון ביפו', price: 250, rank: 1, at: [32.0550, 34.7565] },
  { id: 'start-port', cat: 'start', en: 'The Old Port', he: 'נמל תל אביב', price: 400, rank: 2, at: [32.0965, 34.7735] },
  { id: 'start-towers', cat: 'start', en: 'The Round Towers (Business District)', he: 'המגדלים העגולים (מרכז העסקים)', price: 400, rank: 2, at: [32.0742, 34.7905] },
  { id: 'start-home', cat: 'start', en: 'Your apartment', he: 'הדירה שלך', price: 0, rank: 0, needs: 'home' },
  // what you carry when a new life starts
  { id: 'bat', cat: 'loadout', en: 'Start with a bat', he: 'להתחיל עם מחבט', price: 300, rank: 1 },
  { id: 'pistol', cat: 'loadout', en: 'Start with a pistol (30 shots)', he: 'להתחיל עם אקדח (30 כדורים)', price: 900, rank: 3 },
  // the apartment and the car
  { id: 'home', cat: 'home', en: 'Apartment on Shenkin Street', he: 'דירה ברחוב שינקין', price: 2000, rank: 3,
    den: 'You wake up here after a bad day. Get inside and the police lose you.', dhe: 'פה מתעוררים אחרי יום רע. נכנסים הביתה והמשטרה מאבדת אותך.' },
  { id: 'car', cat: 'car', en: 'Your own car, parked outside', he: 'אוטו משלך, חונה בחוץ', price: 1500, rank: 2,
    den: 'Waiting at home (or where you start) every new life.', dhe: 'מחכה ליד הבית (או איפה שמתחילים) בכל חיים חדשים.' },
  { id: 'nitro', cat: 'perk', en: 'Faster nitro refill', he: 'ניטרו מתמלא מהר יותר', price: 800, rank: 4 },
  { id: 'armor', cat: 'perk', en: 'Tougher cars (+50% strength)', he: 'מכוניות חזקות יותר (+50%)', price: 1200, rank: 5 },
  // your car's paint
  { id: 'paint-white', cat: 'paint', en: 'White', he: 'לבן', price: 0, rank: 0, value: 0xf2f2f0 },
  { id: 'paint-blue', cat: 'paint', en: 'Mediterranean blue', he: 'כחול ים תיכון', price: 150, rank: 2, value: 0x1f6fd1, needs: 'car' },
  { id: 'paint-orange', cat: 'paint', en: 'Sunset orange', he: 'כתום שקיעה', price: 150, rank: 2, value: 0xf07a1f, needs: 'car' },
  { id: 'paint-green', cat: 'paint', en: 'Falafel green', he: 'ירוק פלאפל', price: 200, rank: 3, value: 0x4f9a2e, needs: 'car' },
  { id: 'paint-pink', cat: 'paint', en: 'Bubblegum pink', he: 'ורוד מסטיק', price: 250, rank: 4, value: 0xff6fae, needs: 'car' },
  { id: 'paint-black', cat: 'paint', en: 'Midnight black', he: 'שחור חצות', price: 300, rank: 5, value: 0x141518, needs: 'car' },
  { id: 'paint-gold', cat: 'paint', en: 'Gold', he: 'זהב', price: 1000, rank: 9, value: 0xd4a52a, needs: 'car' },
  // clothes (only for looks)
  { id: 'shirt-white', cat: 'shirt', en: 'White tee', he: 'חולצה לבנה', price: 0, rank: 0, value: 0xffffff },
  { id: 'shirt-sea', cat: 'shirt', en: 'Sea-blue tee', he: 'חולצה כחולה', price: 60, rank: 0, value: 0x2f8fd8 },
  { id: 'shirt-sun', cat: 'shirt', en: 'Sunny yellow tee', he: 'חולצה צהובה', price: 60, rank: 1, value: 0xf4d23c },
  { id: 'shirt-tank', cat: 'shirt', en: 'Army-green tank top', he: 'גופייה ירוקה', price: 120, rank: 2, value: 0x56653a },
  { id: 'shirt-hawaii', cat: 'shirt', en: 'Loud red beach shirt', he: 'חולצת חוף אדומה', price: 200, rank: 3, value: 0xe0383e },
  { id: 'shirt-purple', cat: 'shirt', en: 'Night-out purple', he: 'סגול של יציאות', price: 300, rank: 6, value: 0x7d3fc4 },
  { id: 'shirt-gold', cat: 'shirt', en: 'Golden shirt', he: 'חולצת זהב', price: 1500, rank: 10, value: 0xe7b627 },
  { id: 'hat-none', cat: 'hat', en: 'No hat', he: 'בלי כובע', price: 0, rank: 0, value: 'none' },
  { id: 'hat-cap', cat: 'hat', en: 'Cap', he: 'כובע מצחייה', price: 80, rank: 0, value: 'cap' },
  { id: 'hat-tembel', cat: 'hat', en: 'Tembel hat', he: 'כובע טמבל', price: 150, rank: 1, value: 'tembel' },
  { id: 'hat-crown', cat: 'hat', en: 'Crown of the City', he: 'כתר העיר', price: 0, rank: 11, value: 'crown' },
  { id: 'glasses-none', cat: 'glasses', en: 'No sunglasses', he: 'בלי משקפיים', price: 0, rank: 0, value: false },
  { id: 'glasses-sun', cat: 'glasses', en: 'Sunglasses', he: 'משקפי שמש', price: 100, rank: 1, value: true },
];
const U = Object.fromEntries(UNLOCKS.map((u) => [u.id, u]));
export const unlockById = (id) => U[id];
// the things you wear or choose one of: slot -> category
export const SLOTS = { start: 'start', paint: 'paint', shirt: 'shirt', hat: 'hat', glasses: 'glasses' };
const DEFAULT_EQUIP = { start: 'start-diz', paint: 'paint-white', shirt: 'shirt-white', hat: 'hat-none', glasses: 'glasses-none' };

// ---------------- achievements ----------------
// test(s, prog): s = prog.stats. Each one gives ACH_XP.
export const ACH_XP = 150;
const n = (v) => v || 0;
export const ACHIEVEMENTS = [
  { id: 'shalom', en: 'Shalom, Tel Aviv', he: 'שלום, תל אביב', den: 'Play for one minute', dhe: 'לשחק דקה אחת', test: (s) => n(s.time) >= 60 },
  { id: 'falafel', en: 'Falafel Addict', he: 'מכור לפלאפל', den: 'Eat falafel 10 times', dhe: 'לאכול פלאפל 10 פעמים', goal: 10, val: (s) => n(s.falafel) },
  { id: 'foodie', en: 'Taste of the City', he: 'הטעם של העיר', den: 'Eat 5 different foods', dhe: 'לאכול 5 מאכלים שונים', goal: 5, val: (s) => Object.keys(s.foods || {}).length },
  { id: 'shoko', en: 'Shoko in a Bag', he: 'שוקו בשקית', den: 'Drink chocolate milk from a bag', dhe: 'לשתות שוקו בשקית', test: (s) => n(s.shoko) >= 1 },
  { id: 'kiosk', en: 'Kiosk Regular', he: 'קבוע בפיצוציה', den: 'Walk into a kiosk 5 times', dhe: 'להיכנס לפיצוציה 5 פעמים', goal: 5, val: (s) => n(s.kiosk) },
  { id: 'lucky', en: 'Lucky Ticket', he: 'כרטיס מזל', den: 'Win on a scratch card', dhe: 'לזכות בכרטיס גירוד', test: (s) => n(s.lottoWins) >= 1 },
  { id: 'toktok', en: 'Tok-Tok', he: 'טוק-טוק', den: 'Hear 30 matkot hits on the beach', dhe: 'לשמוע 30 מכות מטקות בחוף', goal: 30, val: (s) => n(s.matkot) },
  { id: 'gym', en: 'Beach Body', he: 'גוף של חוף', den: 'Work out at the beach gym', dhe: 'להתאמן במתקני הכושר בחוף', test: (s) => n(s.gym) >= 1 },
  { id: 'dizdrift', en: 'Round the Fountain', he: 'סיבוב סביב המזרקה', den: 'Drift for 3 seconds at Dizengoff Square', dhe: 'דריפט של 3 שניות בכיכר דיזנגוף', goal: 3, val: (s) => Math.floor(n(s.dizDrift)) },
  { id: 'beachjump', en: 'Beach Jump', he: 'קפיצה לחוף', den: 'Land a car jump by the beach', dhe: 'לנחות עם אוטו אחרי קפיצה ליד החוף', test: (s) => n(s.beachJumps) >= 1 },
  { id: 'bigair', en: 'Frequent Flyer', he: 'נוסע מתמיד', den: 'Stay in the air for 1.5 seconds in a car', dhe: 'להישאר באוויר שנייה וחצי באוטו', test: (s) => n(s.bestAir) >= 1.5 },
  { id: 'honk', en: 'Beep Beep, Habibi', he: 'טוט טוט, חביבי', den: 'Honk 50 times', dhe: 'לצפור 50 פעמים', goal: 50, val: (s) => n(s.honks) },
  { id: 'redlight', en: 'What Red Light?', he: 'איזה אדום?', den: 'Run 10 red lights', dhe: 'לעבור 10 רמזורים אדומים', goal: 10, val: (s) => n(s.redlights) },
  { id: 'zones', en: 'Know Your City', he: 'מכיר את העיר', den: 'Visit every neighbourhood', dhe: 'לבקר בכל השכונות', goal: Object.keys(ZONES).length, val: (s) => Object.keys(s.zones || {}).length },
  { id: 'escape', en: 'Lost Them', he: 'ברחתי להם', den: 'Escape the police', dhe: 'לברוח מהמשטרה', test: (s) => n(s.escapes) >= 1 },
  { id: 'stars5', en: 'Most Wanted in Gush Dan', he: 'המבוקש של גוש דן', den: 'Reach 5 stars', dhe: 'להגיע ל-5 כוכבים', test: (s) => n(s.bestStars) >= 5 },
  { id: 'escape5', en: 'Ghost of Allenby', he: 'הרוח של אלנבי', den: 'Escape with 5 stars', dhe: 'לברוח עם 5 כוכבים', test: (s) => n(s.escape5) >= 1 },
  { id: 'tank', en: 'Tank on the Boulevard', he: 'טנק בשדרה', den: 'Drive a tank', dhe: 'לנהוג בטנק', test: (s) => n(s.tank) >= 1 },
  { id: 'heli', en: 'Air Traffic Control', he: 'פיקוח טיסה', den: 'Bring down a helicopter', dhe: 'להפיל מסוק', test: (s) => n(s.helis) >= 1 },
  { id: 'cops10', en: 'Bad Day at the Station', he: 'יום רע בתחנה', den: 'Take down 10 police', dhe: 'להפיל 10 שוטרים', goal: 10, val: (s) => n(s.cops) },
  { id: 'wrecks50', en: 'Scrapyard', he: 'מגרש גרוטאות', den: 'Wreck 50 cars', dhe: 'לרסק 50 מכוניות', goal: 50, val: (s) => n(s.wrecks) },
  { id: 'combo5', en: 'Balagan!', he: 'בלגן!', den: 'Reach a x5 combo', dhe: 'להגיע לקומבו x5', test: (s) => n(s.bestCombo) >= 5 },
  { id: 'chaos1000', en: 'Total Balagan', he: 'בלגן טוטאלי', den: '1,000 chaos in one life', dhe: '1,000 בלגן בחיים אחד', test: (s) => n(s.bestChaos) >= 1000 },
  { id: 'mission1', en: 'Challenge Accepted', he: 'אתגר התקבל', den: 'Finish a challenge', dhe: 'לסיים אתגר', test: (s) => n(s.missions) >= 1 },
  { id: 'mission10', en: 'Challenge Machine', he: 'מכונת אתגרים', den: 'Finish 10 challenges', dhe: 'לסיים 10 אתגרים', goal: 10, val: (s) => n(s.missions) },
  { id: 'driver', en: 'Yalla, Driver!', he: 'יאללה נהג!', den: 'Earn money on a sherut or taxi shift', dhe: 'להרוויח במשמרת שירות או מונית', test: (s) => n(s.fares) >= 1 },
  { id: 'delivery', en: 'Hot Food, Fast', he: 'אוכל חם, מהר', den: 'Finish a delivery', dhe: 'לסיים משלוח', test: (s) => n(s.deliveries) >= 1 },
  { id: 'rent', en: 'Tel Aviv Rent Money', he: 'כסף לשכר דירה בת"א', den: 'Have ₪10,000 at once', dhe: 'להחזיק ₪10,000 בבת אחת', test: (s) => n(s.richest) >= 10000 },
  { id: 'homeowner', en: 'Home Sweet Home', he: 'בית חם', den: 'Buy the apartment on Shenkin', dhe: 'לקנות את הדירה בשינקין', test: (s, p) => !!p.owned.home },
  { id: 'fashion', en: 'Fashion Week', he: 'שבוע האופנה', den: 'Wear a hat and sunglasses together', dhe: 'ללבוש כובע ומשקפי שמש ביחד', test: (s, p) => p.equip.hat !== 'hat-none' && p.equip.glasses === 'glasses-sun' },
  { id: 'king', en: 'King of the City', he: 'מלך העיר', den: 'Reach the top rank', dhe: 'להגיע לדרגה הכי גבוהה', test: (s, p) => rankOf(p.xp) === RANKS.length - 1 },
];
// how far along an achievement is, for the list: { have, goal } or null for yes/no ones
export function achProgress(a, prog) {
  if (!a.goal) return null;
  return { have: Math.min(a.goal, a.val(prog.stats, prog)), goal: a.goal };
}
const achDone = (a, prog) => (a.test ? a.test(prog.stats, prog) : a.val(prog.stats, prog) >= a.goal);

// ---------------- the save ----------------
export function newProgress(settings) {
  return {
    v: SAVE_VERSION, started: false, money: NEW_GAME_MONEY, xp: 0,
    owned: {}, equip: { ...DEFAULT_EQUIP }, stats: {}, ach: {}, hz: newHz(),
    settings: cleanSettings(settings),
    savedAt: 0,
  };
}
export const DEFAULT_SETTINGS = { sfx: 0.8, music: 0.7, sens: 1, invert: false };
function cleanSettings(s) {
  const d = DEFAULT_SETTINGS, o = s && typeof s === 'object' ? s : {};
  const num = (v, lo, hi, def) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : def);
  return { sfx: num(o.sfx, 0, 1, d.sfx), music: num(o.music, 0, 1, d.music), sens: num(o.sens, 0.3, 3, d.sens), invert: o.invert === true };
}
const cleanNum = (v, max = MAX_MONEY) => (Number.isFinite(v) && v > 0 ? Math.min(max, Math.floor(v)) : 0);

// anything at all (old, broken, hand-edited) in, a valid save out
export function sanitize(raw) {
  let o = raw;
  if (typeof o === 'string') { try { o = JSON.parse(o); } catch { o = null; } }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return newProgress();
  const p = newProgress(o.settings);
  p.started = o.started === true;
  p.money = Number.isFinite(o.money) && o.money >= 0 ? Math.min(MAX_MONEY, Math.floor(o.money)) : NEW_GAME_MONEY;
  p.xp = cleanNum(o.xp);
  if (o.owned && typeof o.owned === 'object') for (const id of Object.keys(o.owned)) if (U[id] && o.owned[id]) p.owned[id] = true;
  if (o.stats && typeof o.stats === 'object') {
    for (const [k, v] of Object.entries(o.stats)) {
      if (k === 'foods' || k === 'zones') { if (v && typeof v === 'object' && !Array.isArray(v)) { p.stats[k] = {}; for (const kk of Object.keys(v).slice(0, 64)) p.stats[k][kk] = 1; } }
      else if (Number.isFinite(v) && v > 0) p.stats[k] = Math.min(1e12, v);
    }
  }
  if (o.ach && typeof o.ach === 'object') for (const a of ACHIEVEMENTS) if (o.ach[a.id]) p.ach[a.id] = Number.isFinite(o.ach[a.id]) ? o.ach[a.id] : 1;
  if (o.equip && typeof o.equip === 'object') for (const slot of Object.keys(SLOTS)) { const id = o.equip[slot]; if (owns(p, id) && U[id].cat === SLOTS[slot]) p.equip[slot] = id; }
  p.savedAt = cleanNum(o.savedAt, 1e15);
  p.hz = sanitizeHz(o.hz);   // upgrades, flats, character, car list, career (sim/economy.js)
  return p;
}

export function loadSave(storage) {
  let txt = null;
  try { txt = storage && storage.getItem(SAVE_KEY); } catch { txt = null; }
  return txt ? sanitize(txt) : newProgress();
}
export function writeSave(storage, prog, now = Date.now()) {
  prog.savedAt = now;
  try { storage.setItem(SAVE_KEY, JSON.stringify(prog)); return true; } catch { return false; }
}
// a save worth continuing: something happened in it
export const hasProgress = (prog) => prog.started && (prog.xp > 0 || prog.money !== NEW_GAME_MONEY || Object.keys(prog.owned).length > 0);

// ---------------- buying and wearing ----------------
// free things at rank 0 are yours from the start; free things with a rank come with the rank
export function owns(prog, id) {
  const u = U[id];
  if (!u) return false;
  if (u.needs && !owns(prog, u.needs)) return false;
  if (u.price === 0 && rankOf(prog.xp) >= u.rank) return true;
  return !!prog.owned[id];
}
// can you buy it now: { ok, why: 'owned' | 'rank' | 'needs' | 'money' }
export function canBuy(prog, id, money = prog.money) {
  const u = U[id];
  if (!u) return { ok: false, why: 'unknown' };
  if (owns(prog, id)) return { ok: false, why: 'owned' };
  if (u.needs && !owns(prog, u.needs)) return { ok: false, why: 'needs', needs: u.needs };
  if (rankOf(prog.xp) < u.rank) return { ok: false, why: 'rank', rank: u.rank };
  if (money < u.price) return { ok: false, why: 'money' };
  return { ok: true };
}
// buy with the money in your pocket (world.money while playing); wears / chooses it right away
export function buy(prog, world, id) {
  const money = world ? world.money : prog.money;
  if (!canBuy(prog, id, money).ok) return false;
  const u = U[id];
  if (world) world.money -= u.price;
  prog.money = money - u.price;
  prog.owned[id] = true;
  const slot = Object.keys(SLOTS).find((k) => SLOTS[k] === u.cat);
  if (slot) prog.equip[slot] = id;
  if (u.cat === 'home' && prog.equip.start === 'start-diz') prog.equip.start = 'start-home';
  return true;
}
export function equip(prog, id) {
  const u = U[id];
  if (!u || !owns(prog, id)) return false;
  const slot = Object.keys(SLOTS).find((k) => SLOTS[k] === u.cat);
  if (!slot) return false;
  prog.equip[slot] = id;
  return true;
}
const equipped = (prog, slot) => U[owns(prog, prog.equip[slot]) ? prog.equip[slot] : DEFAULT_EQUIP[slot]];
// what the renderer needs to dress you: { shirt: 0xRRGGBB, hat: 'none'|'cap'|'tembel'|'crown', glasses: bool }
// (+ char: the character you play, sim/economy.js; the white tee is "the character's own top")
export const playerLook = (prog) => {
  const c = charOf(hzOf(prog).char), sh = equipped(prog, 'shirt');
  return { shirt: sh.id === 'shirt-white' ? c.look.top : sh.value, hat: equipped(prog, 'hat').value, glasses: equipped(prog, 'glasses').value, char: c.key, body: c.look };
};
export const paintHex = (prog) => equipped(prog, 'paint').value;

// ---------------- places ----------------
const HOME_AT = [32.0688, 34.7738];   // Shenkin Street, near the Rothschild end
// a point on the pavement beside the nearest road to (x, z)
function kerbPoint(map, x, z, side = 1) {
  const n = nearestRoad(map, x, z);
  if (!n) return null;
  const off = (n.road.width || 8) / 2 + 1.6;
  const px = n.x + Math.cos(n.dir) * off * side, pz = n.z - Math.sin(n.dir) * off * side;
  const r = resolveCircle(map, px, pz, 0.4);
  return { x: r.x, z: r.z, dir: n.dir, road: n, name: n.road.name || '' };
}
// the safe house: a door on Shenkin Street (or the middle of the map when there is no real map)
export function homeSpot(map) {
  if (map.homeSpot !== undefined) return map.homeSpot;
  let spot = null;
  if (map.origin) {
    const [x, z] = toXZ(map, HOME_AT[0], HOME_AT[1]);
    const shenkin = map.roads.filter((r) => /Shenkin|Sheinkin|שינקין/i.test(r.name + ' ' + (r.nameHe || '')));
    let best = null, bd = Infinity;
    for (const r of shenkin) for (const q of r.pts) { const d = Math.hypot(q[0] - x, q[1] - z); if (d < bd) { bd = d; best = q; } }
    spot = kerbPoint(map, best ? best[0] : x, best ? best[1] : z);
  }
  if (!spot) spot = kerbPoint(map, map.w / 2, map.h / 2);
  map.homeSpot = spot;
  return spot;
}
// every place you can wake up and lose the police: Shenkin (if bought) and the flats (sim/economy.js)
export function refreshHomes(world, prog) {
  const list = [];
  if (owns(prog, 'home')) list.push(homeSpot(world.map));
  for (const f of ownedFlatSpots(world.map, prog)) list.push(f);
  world.safeHouses = list.filter(Boolean);
  world.safeHouse = world.safeHouses[0] || null;
  return world.safeHouses;
}
const nearestHome = (world, x, z) => {
  const list = world.safeHouses && world.safeHouses.length ? world.safeHouses : world.safeHouse ? [world.safeHouse] : [];
  let best = null, bd = Infinity;
  for (const h of list) { const d = Math.hypot(h.x - x, h.z - z); if (d < bd) { bd = d; best = h; } }
  return best;
};
function startSpot(world, prog) {
  const id = equipped(prog, 'start').id;
  if (id === 'start-home') return homeSpot(world.map);
  const u = U[id];
  if (u.at && world.map.origin) { const [x, z] = toXZ(world.map, u.at[0], u.at[1]); const n = nearestRoad(world.map, x, z); if (n) return { x: n.x, z: n.z, dir: n.dir }; }
  return null;
}

function moveTo(world, x, z, yaw) {
  const p = world.player, r = resolveCircle(world.map, x, z, 0.4);
  p.x = r.x; p.z = r.z; p.yaw = yaw; world.camYaw = yaw;
  // the people and cars around the old spot are of no use here
  world.peds = world.peds.filter((e) => Math.hypot(e.x - p.x, e.z - p.z) < 220);
  world.vehicles = world.vehicles.filter((e) => e === p.inVehicle || Math.hypot(e.x - p.x, e.z - p.z) < 220);
  world.pickups = world.pickups.filter((e) => Math.hypot(e.x - p.x, e.z - p.z) < 220);
  if (world.autoSpawn) for (let i = 0; i < 40; i++) stepSpawn(world, 0, true);
}

// what you carry when a life starts
export function giveLoadout(world, prog) {
  const p = world.player;
  if (owns(prog, 'bat')) { p.weapons.bat = true; p.weapon = 'bat'; }
  if (owns(prog, 'pistol')) { p.weapons.pistol = Math.max(p.weapons.pistol || 0, 30); p.weapon = 'pistol'; }
  lifeGear(world, prog);   // body armour, the character's perk, the guns from the upgrade list
}

// your own car, parked on the kerb near a spot; there is only ever one
export function parkOwnCar(world, prog, spot) {
  if (!owns(prog, 'car') || !spot) return null;
  const p = world.player;
  for (const v of world.vehicles) if (v.mine && !v.dead && v !== p.inVehicle && Math.hypot(v.x - spot.x, v.z - spot.z) < 40) return v;
  world.vehicles = world.vehicles.filter((v) => !v.mine || v === p.inVehicle || v.dead);
  const n = nearestRoad(world.map, spot.x + Math.sin(spot.dir || 0) * 8, spot.z + Math.cos(spot.dir || 0) * 8);
  if (!n) return null;
  const off = (n.road.width || 8) / 2 - 1.3;
  const model = hzOf(prog).carModel, x = n.x + Math.cos(n.dir) * off, z = n.z - Math.sin(n.dir) * off;
  const v = LUX[model] ? spawnLux(world, model, x, z, n.dir) : spawnVehicle(world, 'car', x, z, n.dir, null);
  v.mine = true; v.ownPaint = paintHex(prog);
  return v;
}

// a new colour for your car: a parked one is swapped for a freshly painted one on the same spot
export function repaintOwnCar(world, prog) {
  const p = world.player;
  for (const v of world.vehicles) {
    if (!v.mine || v.dead) continue;
    if (v === p.inVehicle) continue;
    world.vehicles = world.vehicles.filter((o) => o !== v);
    const model = hzOf(prog).carModel;
    const c = LUX[model] ? spawnLux(world, model, v.x, v.z, v.yaw) : spawnVehicle(world, 'car', v.x, v.z, v.yaw, null);
    c.mine = true; c.ownPaint = paintHex(prog);
    return c;
  }
  return null;
}

// the start of a game (Continue or New game): money, place, loadout, car. beach = the player already chose the beach button
export function startGame(world, prog, { beach = false } = {}) {
  prog.started = true;
  world.money = prog.money;
  applyGear(world, prog);
  refreshHomes(world, prog);
  if (!beach) {
    const id = equipped(prog, 'start').id;
    if (id === 'start-beach') startAtBeach(world);
    else { const s = startSpot(world, prog); if (s) moveTo(world, s.x, s.z, s.dir); }
  }
  giveLoadout(world, prog);
  const p = world.player;
  world.player.look = playerLook(prog);
  parkOwnCar(world, prog, { x: p.x, z: p.z, dir: p.yaw });
}

// ---------------- following the game ----------------
// session-only state (not saved)
export function createTracker(world) {
  return {
    lastChaos: world.chaos, lastMoney: world.money, last: { ...world.stats }, chaseMax: 0, airT: 0, zoneT: 0, xpCarry: 0,
    atHome: false, deathMoney: 0, carT: 0, saveT: 0, life: newLife(world),
  };
}
const newLife = (world) => ({ t: 0, chaos: 0, earned: 0, xp: 0, combo: 1, kills: 0, wrecks: 0, stars: 0 });
export const BILL = { wasted: [0.1, 400], busted: [0.2, 1000] };   // hospital bill / bail: share of your money, up to a cap

function addXp(prog, tr, amount, notes, why) {
  if (!(amount > 0)) return;
  const before = rankOf(prog.xp);
  prog.xp += amount;
  tr.life.xp += amount;
  if (why) notes.push({ type: 'xp', n: amount, why });
  const after = rankOf(prog.xp);
  if (after > before) notes.push({ type: 'rank', rank: after, ...RANKS[after] });
}
const bump = (s, k, by = 1) => { s[k] = (s[k] || 0) + by; };
const best = (s, k, v) => { if (v > (s[k] || 0)) s[k] = v; };

// call after each frame's steps with all of that frame's events. Returns notes for the UI:
// { type: 'xp' | 'rank' | 'ach' | 'dead' | 'respawn' | 'home' | 'save' }
export function track(prog, tr, world, events, dt) {
  const notes = [], s = prog.stats, p = world.player, map = world.map;
  dt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.25) : 0;
  bump(s, 'time', dt);
  if (!p.dead) tr.life.t += dt;

  // chaos -> XP (a little for every bit of mess); money earned
  const dc = world.chaos - tr.lastChaos;
  if (dc > 0) { tr.xpCarry += dc * 0.5; }
  tr.lastChaos = world.chaos;
  if (tr.xpCarry >= 1) { const k = Math.floor(tr.xpCarry); tr.xpCarry -= k; addXp(prog, tr, k, notes); }
  const dm = world.money - tr.lastMoney;
  if (dm > 0 && !p.dead) { bump(s, 'earned', dm); tr.life.earned += dm; }
  tr.lastMoney = world.money;
  best(s, 'richest', world.money);
  best(tr.life, 'chaos', world.chaos);
  best(s, 'bestChaos', world.chaos);
  const mult = comboMult(world);
  best(tr.life, 'combo', mult); best(s, 'bestCombo', mult);

  // counters the game already keeps
  for (const k of ['kills', 'wrecks', 'cops']) {
    const d = (world.stats[k] || 0) - (tr.last[k] || 0);
    if (d > 0) { bump(s, k, d); if (k !== 'cops') tr.life[k] += d; }
    tr.last[k] = world.stats[k] || 0;
  }
  const level = heatLevel(world);
  best(s, 'bestStars', level); best(tr.life, 'stars', level);

  // driving: distance, air time, the tank, drifting round Dizengoff Square, faster nitro, tougher cars
  const v = p.inVehicle;
  if (v) {
    bump(s, 'drove', Math.abs(v.speed || 0) * dt);
    if (v.T && v.T.tank) s.tank = 1;
    if (v.air && v.y > 0.3) tr.airT += dt;
    else if (tr.airT > 0) {
      best(s, 'bestAir', tr.airT);
      if (tr.airT > 0.5 && map.origin) { const c = coastAt(map, p.z); if (c > 6 && p.x - c < 170) bump(s, 'beachJumps'); }
      if (tr.airT > 0.8) addXp(prog, tr, Math.round(tr.airT * 20), notes, 'air');
      tr.airT = 0;
    }
    if (v.drifting && map.origin) {
      const [dx, dz] = toXZ(map, 32.0779, 34.7741);
      if (Math.hypot(p.x - dx, p.z - dz) < 50) bump(s, 'dizDrift', dt);
    }
    if (owns(prog, 'nitro') && !v.boosting && Number.isFinite(v.nitro) && v.nitro < NITRO_MAX) v.nitro = Math.min(NITRO_MAX, v.nitro + 0.3 * dt);
    if (owns(prog, 'armor') && !v.armored && v.T && !v.dead) { v.armored = true; v.hp = Math.round(v.hp * 1.5); }
  } else { tr.airT = 0; if (!p.dead) bump(s, 'walked', (p.moving ? 6 : 0) * dt); }

  // which neighbourhood
  tr.zoneT -= dt;
  if (tr.zoneT <= 0 && map.origin && !p.dead && !(world.isr && world.isr.inside)) {   // not while inside a kiosk (its room sits off in a corner of the map)
    tr.zoneT = 0.5;
    const z = zoneAt(map, p.x, p.z);
    if (z) { s.zones = s.zones || {}; if (!s.zones[z]) { s.zones[z] = 1; if (Object.keys(s.zones).length > 1) notes.push({ type: 'zone', zone: z }); } }
  }

  for (const e of events) {
    const near = Math.hypot((e.x ?? p.x) - p.x, (e.z ?? p.z) - p.z);
    switch (e.type) {
      case 'missionDone': bump(s, 'missions'); addXp(prog, tr, 100 + Math.round((e.reward || 0) / 5), notes, 'mission'); break;
      case 'jobEnd':
        if (e.done > 0) { bump(s, 'jobs'); if (e.kind === 'delivery') bump(s, 'deliveries', e.done); else if (e.earned > 0) bump(s, 'fares', e.done); }
        addXp(prog, tr, (e.done || 0) * 40 + Math.round((e.earned || 0) / 10), notes, 'job');
        break;
      case 'fareOut': addXp(prog, tr, 15, notes); break;
      case 'escaped': {
        bump(s, 'escapes');
        if (tr.chaseMax >= 5) bump(s, 'escape5');
        addXp(prog, tr, 40 * Math.max(1, tr.chaseMax) + (e.bonusXp || 0), notes, 'escape');   // (bonusXp: the length of the chase, sim/pursuit.js)
        best(s, 'longestChase', world.stats.longestChase || 0); best(s, 'chaseTopSpeed', world.stats.chaseTopSpeed || 0);
        best(s, 'bestBounty', e.bounty || 0);   // (the chase bounty, sim/pursuit.js)
        break;
      }
      case 'copTakedown': bump(s, 'copTakedowns'); best(s, 'bestTakedownCombo', e.combo || 1); addXp(prog, tr, 20 * (e.combo || 1), notes); break;
      case 'helidown': bump(s, 'helis'); addXp(prog, tr, 100, notes, 'heli'); break;
      case 'buy':
        if (/falafel/i.test(e.en || '')) bump(s, 'falafel');
        if (/chocolate milk/i.test(e.en || '')) bump(s, 'shoko');
        if (e.en) { s.foods = s.foods || {}; if (Object.keys(s.foods).length < 64) s.foods[String(e.en).slice(0, 40)] = 1; }
        break;
      case 'kioskIn': bump(s, 'kiosk'); break;
      case 'lotto': if (e.win > 0) bump(s, 'lottoWins'); break;
      case 'gymDone': bump(s, 'gym'); addXp(prog, tr, 30, notes); break;
      case 'matkot': if (near < 40) bump(s, 'matkot'); break;
      case 'horn': if (v && near < 6) bump(s, 'honks'); break;
      case 'redlight': if (v && near < 8) bump(s, 'redlights'); break;
      case 'steal': if (near < 8) bump(s, 'steals'); break;
      case 'wasted': case 'busted': {
        bump(s, e.type === 'busted' ? 'arrests' : 'deaths');
        tr.deathMoney = world.money;
        tr.downAt = { x: p.x, z: p.z };
        const [share, cap] = BILL[e.type];
        tr.bill = Math.min(cap, Math.round(world.money * share));
        notes.push({ type: 'dead', why: e.type, summary: { ...tr.life, chaos: Math.max(tr.life.chaos, e.chaos || 0), bill: tr.bill } });
        break;
      }
      case 'respawn': {
        // the game halves your money; here you pay the hospital bill or the bail instead
        world.money = Math.max(0, tr.deathMoney - (tr.bill || 0));
        tr.lastMoney = world.money; tr.lastChaos = world.chaos;
        if (owns(prog, 'home') || Object.keys(hzOf(prog).flats).length) refreshHomes(world, prog);
        else if (!world.safeHouse) world.safeHouses = [];
        // you wake up at the home nearest to where it went wrong
        const wake = nearestHome(world, tr.downAt ? tr.downAt.x : p.x, tr.downAt ? tr.downAt.z : p.z);
        if (wake) { moveTo(world, wake.x, wake.z, wake.dir); tr.atHome = true; }
        giveLoadout(world, prog);
        parkOwnCar(world, prog, { x: p.x, z: p.z, dir: p.yaw });
        tr.life = newLife(world);
        notes.push({ type: 'respawn', home: !!wake, flat: wake && wake.id ? wake.id : null });
        break;
      }
      default:
    }
  }
  // the chase: remember the most stars since it began (for the escape)
  if (level === 0) tr.chaseMax = 0; else tr.chaseMax = Math.max(tr.chaseMax, level);

  // the safe house: get to the door and the police lose you, and you get patched up
  const h = nearestHome(world, p.x, p.z);
  if (h && !p.dead) {
    const d = Math.hypot(h.x - p.x, h.z - p.z);
    const inside = v ? d < 7 && Math.abs(v.speed || 0) < 4 : d < 4;
    if (inside && !tr.atHome) {
      tr.atHome = true;
      const cleared = world.heat > 0;
      if (cleared) { world.heat = 0; if (world.hunt) Object.assign(world.hunt, { seen: true, searching: false, r: 0, seenT: world.t }); tr.chaseMax = 0; }
      p.hp = Math.max(p.hp, maxHp(p));
      parkOwnCar(world, prog, h);
      notes.push({ type: 'home', cleared });
    } else if (d > 14) tr.atHome = false;
  }
  // your own car comes back to your spot if it was lost, when you come home without it
  if (owns(prog, 'car') && h && !p.dead && tr.atHome && !(v && v.mine)) {
    tr.carT -= dt;
    if (tr.carT <= 0) { tr.carT = 5; if (!world.vehicles.some((c) => c.mine && !c.dead)) parkOwnCar(world, prog, h); }
  }

  // achievements
  for (const a of ACHIEVEMENTS) {
    if (prog.ach[a.id] || !achDone(a, prog)) continue;
    prog.ach[a.id] = Math.max(1, Math.round(s.time || 0));
    notes.push({ type: 'ach', id: a.id, en: a.en, he: a.he });
    addXp(prog, tr, ACH_XP, notes);
  }
  prog.money = world.money;
  p.look = playerLook(prog);

  // autosave timer
  tr.saveT += dt;
  if (tr.saveT >= AUTOSAVE_EVERY || notes.some((q) => q.type !== 'xp' && q.type !== 'zone')) { tr.saveT = 0; notes.push({ type: 'save' }); }
  return notes;
}

// the end of a life on screen holds the respawn until the player taps on (or `hold` seconds at most)
export function holdRespawn(world, hold) {
  if (world.player.dead && hold && world.respawnT < 0.15) world.respawnT = 0.15;
}

// new game: everything back to zero except the settings
export function resetProgress(prog) {
  const fresh = newProgress(prog.settings);
  for (const k of Object.keys(prog)) delete prog[k];
  Object.assign(prog, fresh);
  return prog;
}
