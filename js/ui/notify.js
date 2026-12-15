// On-screen news from the progress system: your rank and XP bar under the health bar, "+XP" pops,
// achievement cards, the big RANK UP card (with a little tune), and the end-of-life summary card.
import { t } from '../lang.js';
import { rankInfo, RANKS } from '../sim/progress.js';

const fmtTime = (s) => { s = Math.round(s || 0); const m = Math.floor(s / 60); return m ? `${m}:${String(s % 60).padStart(2, '0')}` : `${s}s`; };
export const money = (v) => '₪' + Math.round(v || 0).toLocaleString('en-US');

export function createNotify(doc, audio) {
  const $ = (id) => doc.getElementById(id);
  const mk = (tag, id, cls, parent) => { const e = doc.createElement(tag); if (id) e.id = id; if (cls) e.className = cls; (parent || $('hud')).appendChild(e); return e; };

  // rank line + XP bar, under the weapon in the top-left corner
  const rank = mk('div', 'rankline', null, $('tl') || $('hud'));
  rank.innerHTML = '<span class="rk"></span><div class="xpbar"><div></div></div>';
  const rkText = rank.querySelector('.rk'), rkBar = rank.querySelector('.xpbar div');
  const pop = mk('div', 'xppop');
  const ach = mk('div', 'achtoast');
  const lvl = mk('div', 'lvlup');
  const card = mk('div', 'lifecard');
  card.hidden = true; ach.hidden = true; lvl.hidden = true;
  let lastRank = '', lastFrac = -1, popT = 0, popN = 0, achT = 0, lvlT = 0;
  const queue = [];

  function setRank(xp) {
    const r = rankInfo(xp);
    const txt = `★ ${t(r.en, r.he)}`;
    if (txt !== lastRank) { lastRank = txt; rkText.textContent = txt; }
    const f = Math.round(r.frac * 100);
    if (f !== lastFrac) { lastFrac = f; rkBar.style.width = f + '%'; }
  }

  // tunes, made on the spot (no sound files), through the game's own volume
  function tune(notes, len = 0.11, type = 'square', vol = 0.12) {
    const ctx = audio && audio.ctx, out = audio && audio.out;
    if (!ctx || !out || audio.muted || ctx.state !== 'running') return;
    notes.forEach((f, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain(), t0 = ctx.currentTime + i * len;
      o.type = type; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(vol, t0 + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t0 + len * 1.8);
      o.connect(g).connect(out); o.start(t0); o.stop(t0 + len * 2);
    });
  }
  const sounds = {
    rank: () => tune([523, 659, 784, 1047, 784, 1047], 0.1, 'square', 0.1),
    ach: () => tune([880, 1175], 0.12, 'triangle', 0.16),
    coin: () => tune([988, 1319], 0.07, 'square', 0.08),
    no: () => tune([220, 180], 0.09, 'sawtooth', 0.06),
  };

  function xp(n) {
    if (!(n > 0)) return;
    popN = performance.now() < popT ? popN + n : n;
    pop.textContent = `+${popN} XP`;
    pop.classList.add('on');
    popT = performance.now() + 1400;
  }
  function achievement(a) { queue.push({ kind: 'ach', a }); }
  function rankUp(r) { queue.push({ kind: 'rank', r }); }

  function lifeCard(why, s, onGo) {
    const rows = [
      [t('Chaos', 'בלגן'), Math.round(s.chaos)], [t('Money earned', 'כסף שהרווחת'), money(s.earned)],
      [t('XP gained', 'נקודות ניסיון'), '+' + Math.round(s.xp)], [t('Best combo', 'קומבו הכי טוב'), 'x' + s.combo],
      [t('Knocked down', 'הפלת'), s.kills], [t('Cars wrecked', 'מכוניות שריסקת'), s.wrecks],
      [t('Most stars', 'הכי הרבה כוכבים'), '★'.repeat(s.stars) || '–'], [t('Time alive', 'זמן בחיים'), fmtTime(s.t)],
    ];
    const bill = s.bill > 0 ? `<div class="lc-bill">${why === 'busted' ? t('Bail', 'ערבות') : t('Hospital bill', 'חשבון בית חולים')} −${money(s.bill)}</div>` : '';
    card.innerHTML = `<div class="lc-title">${t('THIS LIFE', 'סיכום החיים האלה')}</div>
      <div class="lc-grid">${rows.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('')}</div>${bill}
      <button class="lc-go">${t('Continue ▶', 'ממשיכים ◀')}</button>`;
    card.dir = t('ltr', 'rtl');
    card.hidden = false;
    doc.body.classList.add('lifeshow');
    const go = card.querySelector('.lc-go');
    go.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); onGo(); });
    go.addEventListener('click', (e) => { e.preventDefault(); onGo(); });
  }
  function hideLife() { card.hidden = true; doc.body.classList.remove('lifeshow'); }

  // every frame: timers and the queue of big announcements (one at a time)
  function update(xpNow) {
    const now = performance.now();
    setRank(xpNow);
    if (popT && now > popT) { pop.classList.remove('on'); popT = 0; }
    if (achT && now > achT) { ach.hidden = true; achT = 0; }
    if (lvlT && now > lvlT) { lvl.hidden = true; lvlT = 0; }
    if (!achT && !lvlT && queue.length) {
      const q = queue.shift();
      if (q.kind === 'ach') {
        ach.innerHTML = `<span class="trophy">🏆</span><div><small>${t('ACHIEVEMENT', 'הישג חדש')}</small><b>${t(q.a.en, q.a.he)}</b></div>`;
        ach.dir = t('ltr', 'rtl');
        ach.hidden = false; achT = now + 2800; sounds.ach();
      } else {
        const last = q.r.rank === RANKS.length - 1;
        lvl.innerHTML = `<small>${t('RANK UP!', 'עלית דרגה!')}</small><b>${t(q.r.en, q.r.he)}</b><span>${last ? t('The city is yours.', 'העיר שלך.') : t('New things in the shop (pause menu)', 'דברים חדשים בחנות (בתפריט)')}</span>`;
        lvl.dir = t('ltr', 'rtl');
        lvl.hidden = false; lvlT = now + 3200; sounds.rank();
      }
    }
  }
  return { update, xp, achievement, rankUp, lifeCard, hideLife, sounds, get lifeOpen() { return !card.hidden; } };
}
