// The goal ladder (not a story): five career levels, three goals each (action and robbing mixed), always one line on the HUD.
// Finish all three and the next level opens bigger shops, more cars on the list, more upgrades and characters.
// Also keeps the stats the goals count (robbing, hot cash, the car list) from sim/heist.js's events. Pure logic.
import { hzOf, careerTier, bumpStat } from './economy.js';
import { WANTED } from './heist.js';

// an action mission's result: wins, the best grade and the best time are kept in the save (prog.stats)
export function saveResult(prog, r) {
  if (!r) return;
  bumpStat(prog, 'tried_' + r.kind);
  if (!r.ok) return;
  bumpStat(prog, 'act_' + r.kind); bumpStat(prog, 'actions');
  if (r.grade > (prog.stats['grade_' + r.kind] || 0)) prog.stats['grade_' + r.kind] = r.grade;
  if (r.time > 0 && (!prog.stats['time_' + r.kind] || r.time < prog.stats['time_' + r.kind])) prog.stats['time_' + r.kind] = r.time;
  if (r.score > (prog.stats['score_' + r.kind] || 0)) prog.stats['score_' + r.kind] = r.score;
  if (r.kind === 'box' && r.extra && r.extra.champ) bumpStat(prog, 'box_champ');
}
export const bestOf = (prog, kind) => ({ wins: prog.stats['act_' + kind] || 0, grade: prog.stats['grade_' + kind] || 0, time: prog.stats['time_' + kind] || 0, score: prog.stats['score_' + kind] || 0 });

export const TIERS = [
  { en: 'Small-timer', he: 'פושר קטן' },
  { en: 'A name in the neighbourhood', he: 'שם בשכונה' },
  { en: 'Big shot', he: 'כבד' },
  { en: 'Most wanted', he: 'המבוקש' },
  { en: 'Boss of Tel Aviv', he: 'הבוס של תל אביב' },
];
// stat: a prog.stats counter; need: how many more since the goal was given (abs: counted from zero)
// kind: the action mission that makes progress on it (sim/actions.js), for the HUD guide
export const GOALS = [
  [
    { id: 'kiosk1', stat: 'rob_kiosk', need: 1, en: 'Hold up a kiosk', he: 'לשדוד פיצוציה', money: 300, xp: 150 },
    { id: 'corner1', stat: 'corners', need: 1, kind: 'corner', en: 'Clear a crew corner', he: 'לנקות פינה של חבורה', money: 400, xp: 200 },
    { id: 'race1', stat: 'act_race', need: 1, kind: 'race', en: 'Win a street race', he: 'לנצח במרוץ רחוב', money: 500, xp: 200 },
  ],
  [
    { id: 'box1', stat: 'act_box', need: 1, kind: 'box', en: 'Win a fight at the fight club', he: 'לנצח קרב במועדון', money: 600, xp: 250 },
    { id: 'take1', stat: 'act_takedown', need: 1, kind: 'takedown', en: 'Take down a fleeing crew car', he: 'לחסל רכב בורח של חבורה', money: 700, xp: 250 },
    { id: 'pharm', stat: 'rob_pharmacy', need: 1, en: 'Hold up a pharmacy', he: 'לשדוד בית מרקחת', money: 600, xp: 200 },
  ],
  [
    { id: 'turf1', stat: 'act_turf', need: 1, kind: 'turf', en: 'Win a turf war', he: 'לנצח במלחמת שטח', money: 1200, xp: 350 },
    { id: 'race2', stat: 'act_race', need: 1, kind: 'race', en: 'Win the next street race', he: 'לנצח במרוץ הרחוב הבא', money: 1200, xp: 300 },
    { id: 'phones', stat: 'rob_phones', need: 1, en: 'Hold up a phone shop', he: 'לשדוד חנות סלולר', money: 1200, xp: 300 },
  ],
  [
    { id: 'jewel', stat: 'rob_jewelry', need: 1, en: 'Hold up a jeweller', he: 'לשדוד תכשיטן', money: 3000, xp: 500 },
    { id: 'getaway1', stat: 'act_getaway', need: 1, kind: 'getaway', en: 'Drive the getaway car', he: 'לנהוג ברכב המילוט', money: 2500, xp: 450 },
    { id: 'driveby1', stat: 'act_driveby', need: 1, kind: 'driveby', en: 'Pull off a drive-by', he: 'לבצע ירי מרכב', money: 2500, xp: 450 },
  ],
  [
    { id: 'champ', stat: 'box_champ', need: 1, abs: true, kind: 'box', en: 'Beat the fight-club champion', he: 'לנצח את אלופת המועדון', money: 10000, xp: 1500 },
    { id: 'pent', stat: 'flat_penthouse', need: 1, abs: true, en: 'Buy the Neve Tzedek penthouse', he: 'לקנות את הפנטהאוז בנווה צדק', money: 10000, xp: 1500 },
    { id: 'escape1', stat: 'act_escape', need: 1, kind: 'escape', en: 'Make it home on an escape run', he: 'להגיע הביתה במרוץ בריחה', money: 10000, xp: 1500 },
  ],
];
const goalDef = (tier, id) => (GOALS[tier] || []).find((g) => g.id === id);

// the career in the save, with the goals of the current level handed out
export function careerOf(prog) {
  const h = hzOf(prog);
  if (!h.career || h.career.tier >= GOALS.length) h.career = h.career || { tier: 0, goals: [] };
  const c = h.career;
  if (c.tier < GOALS.length && (c.goals.length !== 3 || c.goals.some((g) => !goalDef(c.tier, g.id)))) {
    c.goals = GOALS[c.tier].map((g) => ({ id: g.id, base: g.abs ? 0 : prog.stats[g.stat] || 0, done: false }));
  }
  return c;
}
// the current goals with how far along they are: [{ def, have, need, done }]
export function goalsNow(prog) {
  const c = careerOf(prog);
  if (c.tier >= GOALS.length) return [];
  return c.goals.map((g) => {
    const def = goalDef(c.tier, g.id), have = Math.max(0, Math.min(def.need, (prog.stats[def.stat] || 0) - g.base));
    return { def, have, need: def.need, done: g.done || have >= def.need };
  });
}
// the one HUD line: the first goal not done yet
export function goalLine(prog, he) {
  const open = goalsNow(prog).find((g) => !g.done);
  if (!open) return careerTier(prog) >= GOALS.length ? (he ? 'הבוס של העיר! 👑' : 'Boss of the city! 👑') : '';
  const n = open.need >= 1000 ? `₪${Math.round(open.have).toLocaleString('en-US')}/₪${open.need.toLocaleString('en-US')}` : `${open.have}/${open.need}`;
  return `${he ? open.def.he : open.def.en} ${n}`;
}

// count what happened (sim/heist.js events), pay out finished goals, step up a level. Returns notes for the UI:
// { type: 'goal', en, he, money, xp } and { type: 'tier', tier, en, he }
export function careerTrack(prog, world, events) {
  const notes = [];
  for (const e of events) {
    if (e.type === 'robDone' && e.take > 0) {
      bumpStat(prog, 'robs'); bumpStat(prog, 'rob_' + e.kind); if (e.zone) bumpStat(prog, 'robz_' + e.zone); bumpStat(prog, 'robCash', e.take);
    } else if (e.type === 'hotClean') {
      bumpStat(prog, 'hotClean');
      if (e.stars >= 3 && e.cash >= 2000) bumpStat(prog, 'hotBig');
    } else if (e.type === 'hotCashLost') bumpStat(prog, 'hotLost');
    else if (e.type === 'carDone') {
      bumpStat(prog, 'carsDone'); bumpStat(prog, 'car_' + e.cls);
      hzOf(prog).board[e.id] = 1;
    } else if (e.type === 'carStolen') bumpStat(prog, 'fancyStolen');
    else if (e.type === 'cornerCleared') bumpStat(prog, 'corners');
    else if (e.type === 'crewKill') bumpStat(prog, 'crewKills');
    else if (e.type === 'actionDone' || e.type === 'actionFail') saveResult(prog, e.result);
  }
  for (const f of Object.keys(hzOf(prog).flats)) prog.stats['flat_' + f] = 1;
  const c = careerOf(prog);
  if (c.tier >= GOALS.length) return notes;
  const now = goalsNow(prog);
  now.forEach((g, i) => {
    if (!g.done || c.goals[i].done) return;
    c.goals[i].done = true;
    if (world) world.money += g.def.money; else prog.money += g.def.money;
    prog.money = world ? world.money : prog.money;
    prog.xp += g.def.xp;
    notes.push({ type: 'goal', en: g.def.en, he: g.def.he, money: g.def.money, xp: g.def.xp });
  });
  if (c.goals.every((g) => g.done)) {
    c.tier++;
    c.goals = [];
    careerOf(prog);
    const T = TIERS[Math.min(c.tier, TIERS.length - 1)];
    notes.push({ type: 'tier', tier: c.tier, en: T.en, he: T.he });
    if (world && world.gear) world.gear.tier = c.tier;
  }
  return notes;
}
export const tierName = (prog, he) => { const T = TIERS[Math.min(careerTier(prog), TIERS.length - 1)]; return he ? T.he : T.en; };
