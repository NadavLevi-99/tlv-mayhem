// On screen for robbing, the fancy-car list and the goals: one goal line under the challenge box (with what you are
// saving up for), the hot-cash line, the bag while a hold-up runs, the contact's message card for a car job, toasts,
// the car and the drop-off on the minimap, and your character's catchphrases. Rules: sim/heist.js, sim/career.js.
import { t, isHe } from '../lang.js';
import { heatLevel } from '../sim/score.js';
import { chaseGuide } from '../sim/pursuit.js';
import { say } from '../sim/jobs.js';
import { ROB, startCarJob, nextWanted, carName, wantedById, isClosed, shopKey, isArmed } from '../sim/heist.js';
import { zoneAt } from '../sim/plan.js';
import { charOf, hzOf, careerTier, nextBuy, LUX } from '../sim/economy.js';
import { careerTrack, goalLine, goalsNow } from '../sim/career.js';
import { money } from './notify.js';
import { createActionUI } from './actionui.js';
import { KINDS, actionMarks, nearestMark, markOf, betFor } from '../sim/actions.js';
import { CREWS } from '../sim/crews.js';

const CSS = `
#hz-lines { margin-top: 4px; display: flex; flex-direction: column; align-items: center; gap: 3px; }
#hz-lines div { padding: 2px 10px; background: rgba(0,0,0,.42); border-radius: 8px; font-size: 13px; color: #fff; white-space: nowrap; max-width: 92vw; overflow: hidden; text-overflow: ellipsis; }
#hz-goal .todo { margin-top: 3px; font-size: 15px; color: #fff; font-weight: 700; } #hz-goal b { color: #ffcf33; } #hz-goal small { color: #8dff9a; font-size: 12px; }
#hz-hot { color: #ff9e6a !important; border: 1px solid #ff6a3a; }
#hz-car { color: #9fe8ff !important; }
#hz-bag { position: absolute; left: 50%; top: 58%; transform: translateX(-50%); width: min(300px, 80vw); padding: 8px 12px; background: rgba(10,14,20,.8);
  border: 2px solid #ffcf33; border-radius: 12px; text-align: center; font-size: 15px; color: #fff; }
#hz-bag .bar { height: 14px; margin-top: 6px; background: #2a3442; border-radius: 7px; overflow: hidden; }
#hz-bag .bar div { height: 100%; background: linear-gradient(90deg, #3ddc5b, #ffe066); }
#hz-bag small { display: block; margin-top: 4px; color: #ffb4a8; font-size: 12px; }
#hz-msg { position: absolute; right: max(12px, env(safe-area-inset-right)); top: 150px; width: min(300px, 78vw); background: #0b141a; border-radius: 14px; overflow: hidden;
  box-shadow: 0 4px 18px rgba(0,0,0,.6); text-shadow: none; font-weight: 600; animation: hz-in .35s ease-out; }
#hz-msg .hd { display: flex; align-items: center; gap: 8px; padding: 7px 10px; background: #1f2c34; color: #e9edef; font-size: 14px; }
#hz-msg .av { width: 30px; height: 30px; border-radius: 50%; background: #5a6b75; display: grid; place-items: center; font-size: 17px; }
#hz-msg .hd small { display: block; color: #8696a0; font-size: 11px; font-weight: 500; }
#hz-msg .bd { padding: 10px; background: #0b141a; }
#hz-msg .bubble { background: #1f5a48; color: #e9edef; padding: 7px 10px; border-radius: 0 10px 10px 10px; font-size: 14px; line-height: 1.35; display: inline-block; }
#hz-msg .bubble i { display: block; text-align: end; font-size: 10px; color: #a8c7bd; font-style: normal; margin-top: 3px; }
@keyframes hz-in { from { opacity: 0; transform: translateX(30px); } }
@media (max-width: 560px) { #hz-lines div { font-size: 11px; } #hz-msg { top: 110px; } #hz-bag { top: 50%; } }
.hz-chars { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.hz-char { text-align: start; padding: 10px; border-radius: 12px; border: 2px solid #3a5068; background: #18232f; color: #eef3f7; font: 600 13px system-ui, sans-serif; cursor: pointer; min-height: 120px; }
.hz-char b { display: block; font-size: 16px; color: #ffcf33; } .hz-char small { display: block; color: #b9c6d3; margin-top: 4px; }
.hz-char em { display: block; margin-top: 6px; color: #8dff9a; font-style: normal; }
.hz-char.on { border-color: #45e07a; background: #142a1e; } .hz-char.lock { opacity: .55; }
.hz-char .sw { display: flex; gap: 3px; margin-bottom: 6px; } .hz-char .sw span { width: 18px; height: 18px; border-radius: 4px; border: 1px solid #fff; }
.hz-goal { display: flex; gap: 10px; align-items: center; padding: 10px; background: #18232f; border-radius: 10px; border: 1px solid #263547; margin-bottom: 6px; }
#hz-lines + x, .hz-goal b { display: block; } .hz-goal small { display: block; color: #93a4b5; margin: 2px 0 4px; }
.hz-goal.done { border-color: #45e07a; background: #142a1e; } .hz-goal .ic { font-size: 22px; } .hz-goal > div { flex: 1; }
.hz-poster { text-align: center; padding: 12px; margin-bottom: 10px; background: #e8dcc0; color: #2a1d14; border-radius: 6px; border: 3px dashed #7a5a32; text-shadow: none; font-family: Georgia, serif; }
.hz-poster h4 { margin: 0; font-size: 22px; letter-spacing: 4px; color: #8e1f22; } .hz-poster b { display: block; font-size: 18px; margin-top: 4px; } .hz-poster small { color: #5a4632; }
`;

export function createHeistUI({ world, hud, prog }, doc = document) {
  const $ = (id) => doc.getElementById(id);
  const style = doc.createElement('style'); style.textContent = CSS; doc.head.appendChild(style);
  const lines = doc.createElement('div'); lines.id = 'hz-lines';
  lines.innerHTML = '<div id="hz-hot" hidden></div><div id="hz-car" hidden></div><div id="hz-goal" hidden></div>';
  ($('tc') || $('hud')).appendChild(lines);
  const bag = doc.createElement('div'); bag.id = 'hz-bag'; bag.hidden = true; $('hud').appendChild(bag);
  const msg = doc.createElement('div'); msg.id = 'hz-msg'; msg.hidden = true; $('hud').appendChild(msg);
  const el = { hot: $('hz-hot'), car: $('hz-car'), goal: $('hz-goal') };
  const last = {};
  const set = (k, html) => { if (last[k] !== html) { last[k] = html; el[k].innerHTML = html; el[k].hidden = !html; } };
  let msgT = 0, offerT = 45, lineT = 0, actOfferT = 25;
  const offered = {};
  const actUI = createActionUI({ world, hud, prog }, doc);

  // your character says something now and then when things happen
  function shout(force = false) {
    if (!force && world.t - lineT < 6) return;
    lineT = world.t;
    const c = charOf(hzOf(prog).char), p = world.player;
    say(world, p.x, p.z, c.lines[Math.floor(Math.random() * c.lines.length)], { id: 0, mood: 2 });
  }
  function message(text, from) {
    msg.innerHTML = `<div class="hd"><span class="av">🕶</span><div>${from}<small>${t('online', 'מחובר/ת')}</small></div></div><div class="bd"><span class="bubble">${text}<i>${new Date().toTimeString().slice(0, 5)} ✓✓</i></span></div>`;
    msg.hidden = false; msgT = 8;
  }

  function onEvents(events) {
    const he = isHe();
    for (const e of events) {
      switch (e.type) {
        case 'robStart': hud.toast(e.fight ? t('He fights back! Knock him down!', 'הוא מתנגד! תפיל אותו!') : t('Hands up! Stay close, gun out', 'ידיים למעלה! תישאר קרוב עם הנשק'), 2.2); shout(true); break;
        case 'robDone': if (e.take > 0) hud.toast(t(`+${money(e.take)} HOT! Get away!`, `+${money(e.take)} חמים! תברח!`), 2.5); else if (e.why !== 'dead') hud.toast(t('Nothing in the bag', 'השקית ריקה'), 1.6); break;
        case 'policeArrive': hud.toast(t('🚨 The police are here!', '🚨 המשטרה הגיעה!'), 2); break;
        case 'hotClean': hud.toast(t(`Clean! ${money(e.cash)} is yours`, `נקי! ${money(e.cash)} שלך`), 2.8); shout(); break;
        case 'hotCashLost': hud.toast(t(`The police took the ${money(e.n)}`, `המשטרה לקחה את ה-${money(e.n)}`), 2.8); break;
        case 'carOffer': message(t(`Bring me the <b>${carName(e, false)}</b> parked at <b>${e.en}</b>. Not a scratch. Drop it at the garage. ${money(e.pay)}.`,
          `תביא לי את ה<b>${carName(e, true)}</b> שחונה ב<b>${e.he}</b>. בלי שריטה. תשאיר במוסך. ${money(e.pay)}.`), t('Uncle Shuki', 'הדוד שוקי')); break;
        case 'carStolen': hud.toast(t('Got it! Lose the police, then to the garage', 'בידיים! תברח מהמשטרה, ואז למוסך'), 2.6); shout(true); break;
        case 'carHot': hud.toast(t('Not with the police behind you! Lose them first', 'לא עם משטרה על הזנב! קודם תברח'), 2.4); break;
        case 'carDone': hud.toast(t(`Delivered! +${money(e.pay)} (${Math.round(e.cond * 100)}% condition)`, `נמסר! +${money(e.pay)} (מצב ${Math.round(e.cond * 100)}%)`), 3); break;
        case 'carFail': hud.toast(e.why === 'late' ? t('Too late. The contact found another driver', 'מאוחר מדי. הדוד מצא נהג אחר') : t('The car is wrecked. Job over', 'האוטו הרוס. העבודה נגמרה'), 2.6); break;
        case 'escaped': shout(); break;
        default:
      }
    }
    void he;
  }

  // What to do right now, in one plain line, and where (world.guide: the GPS route and the yellow column lead there).
  const KIND_FOR = { rob_kiosk: ['kiosk'], rob_pharmacy: ['pharmacy'], rob_phones: ['phones'], rob_jewelry: ['jewelry'] };
  let guideT = -10, guideSpot = null, guideStat = null;
  function nearestShop(kinds, zone) {
    const p = world.player, map = world.map, tier = (world.gear && world.gear.tier) || 0;
    let best = null, bd = 1e9;
    const look = (s, kind) => {
      if (kinds ? !kinds.includes(kind) : !(ROB[kind] && ROB[kind].tier <= tier)) return;
      const d = Math.hypot(s.x - p.x, s.z - p.z);
      if (d >= bd || isClosed(world, shopKey(s))) return;
      if (zone && zoneAt(map, s.x, s.z) !== zone) return;
      bd = d; best = s;
    };
    for (const s of map.shopSpots || []) if (s.kind === 'kiosk') look(s, 'kiosk');
    for (const s of map.shops || []) if (s.kind !== 'kiosk') look(s, s.kind);
    return best;
  }
  // a letter marker as the thing to do: go there, then F
  function markGuide(q, why) {
    const p = world.player, K = KINDS[q.kind], d = Math.hypot(q.x - p.x, q.z - p.z), bet = betFor(world, q.kind);
    if (d < (p.inVehicle ? 7 : 4)) return { x: q.x, z: q.z, en: `Press F to start: ${K.en}${bet ? ` (bet ${money(bet)})` : ''}`, he: `לחץ F להתחיל: ${K.he}${bet ? ` (הימור ${money(bet)})` : ''}` };
    return { x: q.x, z: q.z, en: `${why ? why + ': g' : 'G'}o to marker ${q.letter} (${K.en})`, he: `${why ? why + ': ' : ''}לך לסימון ${q.letter} (${K.he})` };
  }
  function shopGuide(stat) {
    const p = world.player;
    if (world.t - guideT > 3 || (guideSpot && isClosed(world, shopKey(guideSpot))) || guideStat !== stat) {
      guideT = world.t; guideStat = stat;
      guideSpot = nearestShop(KIND_FOR[stat] || null, stat === 'robz_florentin' ? 'florentin' : null);
    }
    const s = guideSpot;
    if (!s) return null;
    return !isArmed(p) ? { x: s.x, z: s.z, en: 'Take out your gun (Tab), then go to the marker', he: 'תוציא נשק (Tab), ואז לך לסימון' }
      : Math.hypot(s.x - p.x, s.z - p.z) < 12 ? { x: s.x, z: s.z, en: s.kind === 'kiosk' ? 'Walk in (F at the door), then F at the counter' : 'Stand at the door and press F to hold it up', he: s.kind === 'kiosk' ? 'היכנס (F בדלת), ואז F בדלפק' : 'עמוד בדלת ולחץ F לשוד' }
        : { x: s.x, z: s.z, en: `Go to the yellow marker and hold up the ${(ROB[s.kind] || ROB.kiosk).en}${s.name ? ' ' + s.name : ''}`, he: `לך לסימון הצהוב ותשדוד את ה${(ROB[s.kind] || ROB.kiosk).he}` };
  }
  function crewFoe() {
    const p = world.player;
    let t0 = null, bd = 120;
    for (const q of world.peds) if (q.crew && q.hostile && q.state !== 'dead') { const d = Math.hypot(q.x - p.x, q.z - p.z); if (d < bd) { bd = d; t0 = q; } }
    return t0;
  }
  const crewCarAfter = () => world.vehicles.some((v) => v.crew && v.hostile && !v.dead && v.crewIn > 0 && v.crewMode === 'chase' && Math.hypot(v.x - world.player.x, v.z - world.player.z) < 120);
  function guide() {
    const p = world.player, j = world.carJob, A = world.action;
    let g = null;
    const C = world.crews, fight = C && C.fight;
    if (p.dead) g = null;
    else if (A) g = A.guide || { en: 'Go!', he: 'יאללה!' };
    else if (world.actionRetry) g = { en: `Press F to retry: ${KINDS[world.actionRetry.kind].en}`, he: `לחץ F לנסות שוב: ${KINDS[world.actionRetry.kind].he}` };
    else if (world.rob) g = { en: 'Stay close with your gun out until the bag is full', he: 'תישאר קרוב עם הנשק עד שהשקית מתמלאת' };
    else if (heatLevel(world) > 0) g = chaseGuide(world);   // lose them, then hide at the nearest escape spot (sim/pursuit.js)
    else if (fight && (crewFoe() || crewCarAfter())) {
      const t0 = crewFoe(), K = t0 && CREWS[t0.crew];
      g = t0 ? { x: t0.x, z: t0.z, en: `The ${K ? K.en : 'crew'} are shooting: take them out (red line = about to fire) or run`, he: `${K ? K.he : 'החבורה'} יורים: תוריד אותם (קו אדום = עומדים לירות) או תברח` }
        : { en: 'Their car is after you: shake it off or wreck it', he: 'הרכב שלהם אחריך: תברח או תהרוס אותו' };
    } else if (world.isr && world.isr.inside) g = isArmed(p) ? { en: 'Walk to the counter and press F to hold it up', he: 'לך לדלפק ולחץ F לשוד' } : null;
    else if (j) g = j.stage === 'find' ? { x: j.x, z: j.z, en: 'Steal the car at the marker (F)', he: 'תגנוב את האוטו בסימון (F)' } : { x: j.drop.x, z: j.drop.z, en: 'Drive it to the garage without a scratch', he: 'תביא אותו למוסך בלי שריטה' };
    else {
      // the open goals: whichever has the nearest way to make progress
      let best = null, bd = 1e9, menu = false;
      for (const q of goalsNow(prog)) {
        if (q.done) continue;
        const st = q.def.stat;
        let c = null;
        if (q.def.kind) { const mk = markOf(world, q.def.kind); if (mk && mk.open) c = markGuide(mk); }
        else if (st === 'upgrades' || st === 'flats' || st === 'flat_penthouse') { menu = true; continue; }
        else c = shopGuide(st);
        if (!c) continue;
        const d = Number.isFinite(c.x) ? Math.hypot(c.x - p.x, c.z - p.z) : 1e8;
        if (d < bd) { bd = d; best = c; }
      }
      if (best) g = best;
      else if (menu) {
        const nb = nextBuy(prog, world.money);
        if (nb && nb.short > 0) { const q = nearestMark(world); g = q ? markGuide(q, t('Earn money', 'תרוויח כסף')) : { en: 'Earn money, then press Esc and open the Shop', he: 'תרוויח כסף, ואז Esc וחנות' }; }
        else g = { en: 'Press Esc and open the Shop', he: 'לחץ Esc ופתח את החנות' };
      } else { const q = nearestMark(world); g = q ? markGuide(q) : null; }
    }
    world.guide = g && Number.isFinite(g.x) ? { x: g.x, z: g.z } : null;
    return g;
  }

  // now and then a contact sends the next mission (only when you are free)
  function offerMission(dt) {
    const p = world.player;
    if (world.action || world.rob || world.carJob || p.dead || heatLevel(world) > 0 || (world.crews && world.crews.fight)) return;
    if ((actOfferT -= dt) > 0) return;
    actOfferT = 80;
    const open = actionMarks(world).filter((q) => q.open);
    const goalKinds = goalsNow(prog).filter((q) => !q.done && q.def.kind).map((q) => q.def.kind);
    const pick = open.find((q) => goalKinds.includes(q.kind) && !offered[q.kind]) || open.find((q) => !(prog.stats['act_' + q.kind] > 0) && !offered[q.kind]) || open.find((q) => !offered[q.kind] || world.t - offered[q.kind] > 400);
    if (!pick) return;
    offered[pick.kind] = world.t;
    const K = KINDS[pick.kind], d = Math.round(Math.hypot(pick.x - p.x, pick.z - p.z));
    message(t(`${K.pitch[0]} Marker <b>${K.letter}</b> on your map (${d} m).`, `${K.pitch[1]} סימון <b>${K.letter}</b> במפה (${d} מ׳).`), t(K.from[0], K.from[1]));
  }

  // distances on the goal lines: to the metre when close, in tens of metres further off (the text then changes a few
  // times a second while driving, not every frame: each change makes the browser lay the page out again)
  const metres = (d) => (d < 30 ? Math.round(d) : d < 100 ? Math.round(d / 5) * 5 : Math.round(d / 10) * 10);
  function update(events, dt) {
    const p = world.player, he = isHe();
    // the goal line: the first open goal, and what you are saving up for
    for (const n of careerTrack(prog, world, events)) {
      if (n.type === 'goal') hud.toast(`🎯 ${t('GOAL DONE', 'מטרה הושלמה')}: ${t(n.en, n.he)}  +${money(n.money)}`, 3);
      else if (n.type === 'tier') setTimeout(() => hud.toast(`⭐ ${t('Career level', 'שלב בקריירה')} ${n.tier + 1}: ${t(n.en, n.he)}! ${t('Bigger shops and cars open up', 'נפתחות חנויות ומכוניות גדולות יותר')}`, 4), 3200);
    }
    onEvents(events);
    world.actWins = { race: prog.stats.act_race || 0, box: prog.stats.act_box || 0, rampage: prog.stats.act_rampage || 0 };   // (which race / fighter is next: sim/actions.js)
    actUI.update(events, dt);
    offerMission(dt);
    const nb = nextBuy(prog, world.money);
    const goal = goalLine(prog, he);
    const g = guide();
    const todo = g ? `<div class="todo">➜ ${t(g.en, g.he)}${Number.isFinite(g.x) ? ` · ${metres(Math.hypot(g.x - p.x, g.z - p.z))} m` : ''}</div>` : '';
    set('goal', goal && !world.action ? `🎯 <b>${goal}</b>${nb ? ` <small>· ${t(`${money(nb.short)} more for ${nb.en}`, `עוד ${money(nb.short)} ל${nb.he}`)}</small>` : ''}${todo}` : todo);
    set('hot', world.hotCash > 0 && !p.dead ? `🔥 ${money(world.hotCash)} ${heatLevel(world) > 0 ? t('HOT: lose the police!', 'חמים: תברח מהמשטרה!') : world.alarm && !world.alarm.arrived ? t(`HOT: police in ${Math.ceil(world.alarm.policeIn)}s`, `חמים: משטרה בעוד ${Math.ceil(world.alarm.policeIn)} שנ׳`) : t('HOT', 'חמים')}` : '');
    const j = world.carJob;
    if (j && !p.dead) {
      const w = wantedById(j.id), nm = carName(w || j, he);
      const d = j.stage === 'find' ? Math.hypot(j.x - p.x, j.z - p.z) : Math.hypot(j.drop.x - p.x, j.drop.z - p.z);
      set('car', j.stage === 'find' ? `🚗 ${nm} · ${he ? j.he : j.en} · ${metres(d)} m` : `🔧 ${t('To the garage', 'למוסך')} · ${metres(d)} m · ${Math.max(0, Math.ceil(j.t))}s`);
    } else set('car', '');
    // the bag
    const r = world.rob;
    if (r) {
      const html = `💰 ${money(Math.round(r.take * r.bag / 10) * 10)} / ${money(r.take)}<div class="bar"><div style="width:${Math.round(r.bag * 100)}%"></div></div><small>${t('Stay close, gun out. Leave early = less', 'תישאר קרוב עם הנשק. יוצאים מוקדם = פחות')}</small>`;
      if (last.bag !== html) { last.bag = html; bag.innerHTML = html; }
      if (bag.hidden) bag.hidden = false;
    } else if (!bag.hidden) bag.hidden = true;
    if (msgT > 0 && (msgT -= dt) <= 0) msg.hidden = true;
    // the contact sends the next car on the list now and then, when you are not busy
    if (!j && !r && !p.dead && heatLevel(world) === 0 && !world.mission && !world.action) {
      offerT -= dt;
      if (offerT <= 0) {
        offerT = 100;
        const w = nextWanted(hzOf(prog).board, careerTier(prog));
        if (w && startCarJob(world, w)) onEvents(world.events.slice(-1));
      }
    }
  }

  // the car to steal and the drop-off on the minimap (drawn over what hud.js drew)
  const canvas = $('minimap'), ctx = canvas && canvas.getContext('2d');
  function drawMap(camYaw) {
    const j = world.carJob;
    if (ctx) actUI.drawMap(ctx, camYaw);   // mission letters, crew enemies (ui/actionui.js)
    if (!ctx || !j) return;
    const p = world.player, S = 120, c = S / 2, R = 130, s = c / R, fx = Math.sin(camYaw), fz = Math.cos(camYaw);
    const tx = j.stage === 'find' ? j.x : j.drop.x, tz = j.stage === 'find' ? j.z : j.drop.z;
    let mx = ((tx - p.x) * -fz + (tz - p.z) * fx) * s, my = -((tx - p.x) * fx + (tz - p.z) * fz) * s;
    const len = Math.hypot(mx, my), edge = c - 8;
    if (len > edge) { mx *= edge / len; my *= edge / len; }
    ctx.save();
    ctx.fillStyle = j.stage === 'find' ? '#2bd9ff' : '#f2c230'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(c + mx, c + my, 5.5, 0, 7); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#000'; ctx.font = 'bold 8px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(j.stage === 'find' ? '$' : 'G', c + mx, c + my + 0.5);
    ctx.restore();
  }

  return { update, drawMap, shout, message };
}
export { ROB, LUX };
