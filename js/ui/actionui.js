// On screen for the action missions (sim/actions.js), the fight club (sim/boxing.js), races (sim/racing.js) and
// rival crews (sim/crews.js): the mission box at the top (title, progress, time), the boxing bars, the race countdown,
// the result card (time, kills, cash, ★-★★★, best), toasts, the letter markers and enemies on the minimap.
import { t, isHe } from '../lang.js';
import { KINDS, actionMarks } from '../sim/actions.js';
import { CREWS } from '../sim/crews.js';
import { STYLES as BOX_STYLES } from '../sim/boxing.js';
import { bestOf } from '../sim/career.js';
import { money } from './notify.js';

const CSS = `
#act-box { position: absolute; left: 50%; top: max(104px, calc(env(safe-area-inset-top) + 98px)); transform: translateX(-50%); min-width: min(320px, 86vw); max-width: 92vw; padding: 6px 14px 8px;
  background: rgba(8,12,18,.78); border-radius: 12px; border: 2px solid var(--ac, #ffcf33); color: #fff; text-align: center; font: 700 15px system-ui, sans-serif; pointer-events: none; }
#act-box .tt { font-size: 12px; letter-spacing: 1px; text-transform: uppercase; color: var(--ac, #ffcf33); }
#act-box .bar { height: 5px; margin-top: 5px; background: #2a3442; border-radius: 3px; overflow: hidden; } #act-box .bar div { height: 100%; background: var(--ac, #ffcf33); }
#act-big { position: absolute; left: 50%; top: 34%; transform: translate(-50%, -50%); font: 900 96px system-ui, sans-serif; color: #ffcf33; text-shadow: 0 4px 0 #000, 0 0 24px rgba(0,0,0,.6); pointer-events: none; }
#box-bars { position: absolute; left: 50%; bottom: 120px; transform: translateX(-50%); width: min(520px, 92vw); display: grid; grid-template-columns: 1fr 1fr; gap: 14px; pointer-events: none; font: 700 13px system-ui, sans-serif; color: #fff; text-shadow: 0 1px 2px #000; }
#box-bars .hp, #box-bars .st { height: 12px; background: rgba(0,0,0,.55); border-radius: 6px; overflow: hidden; margin-top: 3px; border: 1px solid rgba(255,255,255,.3); }
#box-bars .st { height: 6px; } #box-bars .hp div { height: 100%; background: linear-gradient(90deg, #ff4a4a, #ffb04a); } #box-bars .st div { height: 100%; background: #4ad0ff; }
#box-bars .them { text-align: end; } #box-bars .them .hp div, #box-bars .them .st div { margin-inline-start: auto; }
#box-bars .kd { color: #ffcf33; }
#act-card { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); width: min(340px, 90vw); padding: 16px 18px; background: #0d151d; border-radius: 16px; border: 2px solid var(--ac, #ffcf33);
  color: #eef3f7; text-align: center; font: 600 14px system-ui, sans-serif; box-shadow: 0 8px 30px rgba(0,0,0,.6); animation: act-in .3s ease-out; pointer-events: none; }
#act-card h3 { margin: 0 0 2px; font-size: 22px; color: var(--ac, #ffcf33); } #act-card .stars { font-size: 34px; color: #ffcf33; letter-spacing: 4px; margin: 4px 0; } #act-card .stars i { color: #3a4552; font-style: normal; }
#act-card table { width: 100%; margin: 8px 0; border-collapse: collapse; } #act-card td { padding: 3px 4px; text-align: start; } #act-card td + td { text-align: end; color: #fff; }
#act-card small { display: block; color: #93a4b5; margin-top: 6px; } #act-card .retry { margin-top: 8px; color: #ffcf33; font-size: 16px; }
@keyframes act-in { from { opacity: 0; transform: translate(-50%, -40%); } }
@media (max-width: 560px) { #act-box { font-size: 13px; top: 92px; } #act-big { font-size: 72px; } #box-bars { bottom: 150px; } }
`;
const stars = (n) => '★'.repeat(n) + `<i>${'★'.repeat(3 - n)}</i>`;
const WHY = { dead: ['You went down', 'נפלת'], busted: ['Arrested', 'נעצרת'], time: ['Out of time', 'נגמר הזמן'], place: ['Not first this time', 'לא ראשון הפעם'], car: ['You lost the car', 'איבדת את האוטו'],
  ko: ['Knocked out', 'נוקאאוט'], escaped: ['It got away', 'הוא ברח'], friend: ['A friend went down', 'חבר נפל'], score: ['Not enough', 'לא מספיק'] };
const fmtT = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function createActionUI({ world, hud, prog }, doc = document) {
  const $ = (id) => doc.getElementById(id);
  const style = doc.createElement('style'); style.textContent = CSS; doc.head.appendChild(style);
  const mk = (id) => { const e = doc.createElement('div'); e.id = id; e.hidden = true; $('hud').appendChild(e); return e; };
  const box = mk('act-box'), big = mk('act-big'), bars = mk('box-bars'), card = mk('act-card');
  const last = {};
  const set = (el, k, html) => { if (last[k] !== html) { last[k] = html; el.innerHTML = html; } if (el.hidden !== !html) el.hidden = !html; };
  let cardT = 0, bigT = 0;

  function showCard(r) {
    const K = KINDS[r.kind], he = isHe(), best = bestOf(prog, r.kind);
    card.style.setProperty('--ac', K.color);
    const rows = [[t('Time', 'זמן'), fmtT(r.time)]];
    if (r.kills) rows.push([t('Takedowns', 'הפלות'), r.kills]);
    if (r.place) rows.push([t('Place', 'מקום'), `${r.place}`]);
    if (r.need && r.kind === 'rampage') rows.push([t('Score', 'ניקוד'), `${r.score}/${r.need}`]);
    if (r.ok) rows.push([t('Cash', 'כסף'), `+${money(r.reward)}`]);
    else if (r.bet) rows.push([t('Bet lost', 'הימור הפסיד'), `−${money(r.bet)}`]);
    const bestLine = best.wins ? `${t('Best', 'שיא')}: ${'★'.repeat(best.grade)}${best.time ? ' · ' + fmtT(best.time) : ''} · ${t('wins', 'ניצחונות')} ${best.wins}` : '';
    const why = WHY[r.why] || ['Failed', 'נכשל'];
    card.innerHTML = `<h3>${r.ok ? t('MISSION DONE', 'משימה הושלמה') : t('MISSION FAILED', 'המשימה נכשלה')}</h3><div>${he ? K.he : K.en}${r.extra && r.extra.en ? ` · ${he ? r.extra.he : r.extra.en}` : ''}</div>`
      + (r.ok ? `<div class="stars">${stars(r.grade)}</div>` : `<div style="color:#ff8a7a;margin:6px 0">${t(...why)}</div>`)
      + `<table>${rows.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('')}</table>${bestLine ? `<small>${bestLine}</small>` : ''}`
      + (r.ok ? '' : `<div class="retry">${t('Press F to retry', 'לחץ F לנסות שוב')}</div>`);
    card.hidden = false; cardT = r.ok ? 5 : 4;
  }

  function onEvents(events) {
    for (const e of events) {
      switch (e.type) {
        case 'actionStart': card.hidden = true; hud.toast(`${KINDS[e.kind].letter} · ${t(e.en, e.he)}!`, 2); break;
        case 'actionBlocked': hud.toast(t(e.en, e.he), 2); break;
        case 'actionDone': case 'actionFail': showCard(e.result); break;
        case 'crewAngry': if (!world.action && CREWS[e.crew]) hud.toast(t(`The ${CREWS[e.crew].en} are coming for you!`, `${CREWS[e.crew].he} באים עליך!`), 2.2); break;
        case 'crewBackup': hud.toast(t('🚗 Their friends are coming!', '🚗 החברים שלהם בדרך!'), 2.2); break;
        case 'crewWave': hud.toast(e.boss ? t('The boss is here!', 'הבוס הגיע!') : t('More of them!', 'עוד מהם!'), 2); break;
        case 'cornerCleared': if (!e.mission) hud.toast(t(`Corner cleared! Respect +1  (${CREWS[e.crew] ? CREWS[e.crew].en : ''})`, `הפינה נוקתה! כבוד +1`), 2.6); break;
        case 'raceCount': if (e.n > 0) { big.textContent = e.n; big.hidden = false; bigT = 0.9; } break;
        case 'raceGo': big.textContent = t('GO!', 'סע!'); big.hidden = false; bigT = 0.9; break;
        case 'checkpoint': hud.toast(`✔ ${e.n}/${e.of}`, 1); break;
        case 'boxStart': hud.toast(t(`Fight! ${e.en}`, `קרב! ${e.he}`), 2.5); break;
        case 'boxBell': hud.toast(t(`End of round ${e.n}`, `סוף סיבוב ${e.n}`), 2); break;
        case 'boxRound': big.textContent = t(`ROUND ${e.n}`, `סיבוב ${e.n}`); big.style.fontSize = '54px'; big.hidden = false; bigT = 1.2; break;
        case 'boxDown': big.textContent = e.you ? t('DOWN!', 'נפלת!') : t('KNOCKDOWN!', 'נוקדאון!'); big.style.fontSize = '54px'; big.hidden = false; bigT = 1.4; break;
        case 'getawayOut': hud.toast(t('They are out! Alarm!', 'הם יצאו! אזעקה!'), 2); break;
        case 'getawayIn': hud.toast(t('Everyone in! DRIVE!', 'כולם בפנים! סע!'), 2); break;
        default:
      }
    }
  }

  function update(events, dt) {
    onEvents(events);
    const m = world.action, p = world.player, he = isHe();
    if (m && !p.dead) {
      const K = KINDS[m.kind];
      box.style.setProperty('--ac', K.color);
      const left = Math.max(0, m.limit - m.t), timed = m.limit < 1e8 && m.kind !== 'race';
      const html = `<div class="tt">${K.letter} · ${he ? K.he : K.en}</div>${m.hud ? (he ? m.hud.he : m.hud.en) : ''}${timed ? ` · ${Math.ceil(left)}s` : m.kind === 'race' && world.race && world.race.count <= 0 ? ` · ${fmtT(world.race.t)}` : ''}`
        + (timed ? `<div class="bar"><div style="width:${Math.round((left / m.limit) * 100)}%"></div></div>` : '');
      set(box, 'box', html);
    } else set(box, 'box', '');
    // the fight club bars
    const B = world.box;
    if (B && !p.dead) {
      const S = BOX_STYLES[B.style];
      const bar = (v, max) => `<div style="width:${Math.max(0, Math.min(100, (v / max) * 100))}%"></div>`;
      set(bars, 'bars', `<div>${t('You', 'אתה')} <span class="kd">${'●'.repeat(B.kd.p)}</span><div class="hp">${bar(B.php, 100)}</div><div class="st">${bar(B.pst, 100)}</div></div>`
        + `<div class="them">${he ? B.fighter.he : B.fighter.en} <span class="kd">${'●'.repeat(B.kd.o)}</span><div class="hp">${bar(B.ohp, S.hp)}</div><div class="st">${bar(B.ost, 100)}</div></div>`);
    } else set(bars, 'bars', '');
    if (bigT > 0 && (bigT -= dt) <= 0) { big.hidden = true; big.style.fontSize = ''; }
    if (cardT > 0 && (cardT -= dt) <= 0) card.hidden = true;
  }

  // the letter markers, crew enemies and the race checkpoint on the minimap (drawn after hud.js)
  function drawMap(ctx, camYaw) {
    const p = world.player, S = 120, c = S / 2, R = 130, s = c / R, fx = Math.sin(camYaw), fz = Math.cos(camYaw);
    const at = (x, z) => [((x - p.x) * -fz + (z - p.z) * fx) * s, -((x - p.x) * fx + (z - p.z) * fz) * s];
    ctx.save();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (!world.action) for (const q of actionMarks(world)) {
      if (!q.open) continue;
      let [mx, my] = at(q.x, q.z);
      const len = Math.hypot(mx, my);
      if (len > c - 8) { if (len > (c - 8) * 2.2) continue; mx *= (c - 8) / len; my *= (c - 8) / len; }
      ctx.fillStyle = q.color; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(c + mx, c + my, 6.5, 0, 7); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#000'; ctx.font = 'bold 9px sans-serif'; ctx.fillText(q.letter, c + mx, c + my + 0.5);
    }
    for (const q of world.peds) {
      if (!q.crew || q.state === 'dead' || !(q.hostile || q.foe)) continue;
      const [mx, my] = at(q.x, q.z);
      if (Math.hypot(mx, my) > c - 3) continue;
      ctx.fillStyle = q.hostile ? '#ff3030' : '#' + (CREWS[q.crew] ? CREWS[q.crew].color.toString(16).padStart(6, '0') : 'ffffff');
      ctx.fillRect(c + mx - 2, c + my - 2, 4, 4);
    }
    for (const v of world.vehicles) {
      if (!v.crew || v.dead || !(v.hostile || v.race)) continue;
      let [mx, my] = at(v.x, v.z);
      const len = Math.hypot(mx, my);
      if (len > c - 6) { mx *= (c - 6) / len; my *= (c - 6) / len; }
      ctx.fillStyle = v.race ? '#3ad0ff' : '#ff3030'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(c + mx, c + my, 3.5, 0, 7); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
  }
  return { update, drawMap };
}
