// HUD parts for the Israeli extras: the "E" prompt and its touch button, the job box, toasts for buying, the garage and jobs,
// the sea and beach on the minimap with garages and food, the language switch and "start at the beach".
import { nearbyAction, startAtBeach } from './sim/israel.js';
import { JOB_INFO } from './sim/jobs.js';
import { coastAt, shoreAt } from './sim/map.js';
import { spotsNear } from './sim/plan.js';
import { t, isHe, toggleLang, apply } from './lang.js';

const PAPER = ['📰 "Heatwave this weekend: drink water!"', '📰 "Traffic jam on the Ayalon, again"', '📰 "Rents in Tel Aviv up again"',
  '📰 "Huge waves expected: surfers happy"', '📰 "Big hummus fight: who makes the best?"', '📰 "New bike lanes on Dizengoff"'];

export function createIsraelHud(doc, toast) {
  const $ = (id) => doc.getElementById(id);
  const hud = $('hud');
  const prompt = doc.createElement('div');
  prompt.id = 'iprompt';
  hud.appendChild(prompt);
  const btn = $('b-interact');
  let actT = 0, lastText = null, lastBtn = null;
  apply(doc);

  // language: L key, and the button on the start screen
  addEventListener('keydown', (e) => { if (e.code === 'KeyL' && !e.repeat) { toggleLang(doc); toast(t('English', 'עברית'), 1.2); } });
  $('lang')?.addEventListener('click', () => toggleLang(doc));
  // start at the beach: put the player on the sand, then press PLAY
  $('beach')?.addEventListener('click', () => {
    const g = window.__game;
    if (g && startAtBeach(g.world)) { g.input.state.camYaw = g.world.camYaw; }
    $('play').click();
    setTimeout(() => toast(t('Gordon Beach! The sea is that way →', 'חוף גורדון! הים שם ←'), 3), 400);
  });

  function update(world, touch) {
    const p = world.player, now = performance.now();
    if (now - actT > 150) {
      actT = now;
      const act = p.dead ? null : nearbyAction(world);
      // on a phone the blue button itself says what it does, so the line above it is only for plain information
      const text = act && !(touch && act.type !== 'info') ? (touch ? '' : 'F: ') + t(act.en, act.he) : '';
      if (text !== lastText) { lastText = text; prompt.textContent = text; prompt.style.display = text ? 'block' : 'none'; }
      const label = act && act.type !== 'info' ? (touch ? t(act.en, act.he) : act.type === 'food' ? t('BUY', 'קנה') : act.type === 'garage' ? t('FIX', 'מוסך') : act.type === 'gym' ? t('GYM', 'כושר') : t('JOB', 'עבודה')) : '';
      if (btn && label !== lastBtn) { lastBtn = label; btn.hidden = !label; btn.textContent = label; }
    }
    for (const e of world.events) {
      if (e.type === 'buy') toast(`${t(e.en, e.he)} −₪${e.price}  ❤+${e.hp}`, 2);
      else if (e.type === 'noMoney') toast(t(`Not enough money (₪${e.price})`, `אין מספיק כסף (₪${e.price})`), 2);
      else if (e.type === 'full') toast(t("You're full!", 'שבע! אי אפשר יותר'), 1.6);
      else if (e.type === 'garage') toast(e.cleared ? t('Fixed and repainted: the police lost you!', 'תוקן וצבוע מחדש: המשטרה איבדה אותך!') : e.seen ? t('Fixed and repainted (but the police saw you)', 'תוקן וצבוע (אבל השוטרים ראו אותך)') : t('Fixed and repainted!', 'תוקן וצבוע מחדש!'), 2.6);
      else if (e.type === 'jobStart') toast(t('JOB: ' + e.text, 'עבודה: ' + e.textHe), 2.5);
      else if (e.type === 'fareOut') toast(`+₪${e.pay}`, 1.6);
      else if (e.type === 'fareLost') toast(t('The passenger got out without paying!', 'הנוסע ירד בלי לשלם!'), 2);
      else if (e.type === 'jobEnd') toast(e.earned > 0 ? t(`Shift over: ${e.done} done, ₪${e.earned} earned`, `סוף משמרת: ${e.done} עבודות, הרווחת ₪${e.earned}`) : t('Job over', 'העבודה נגמרה'), 3);
      else if (e.type === 'lotto') toast(e.win ? t(`Scratch card: you won ₪${e.win}!`, `כרטיס גירוד: זכית ב-₪${e.win}!`) : t('Scratch card: nothing. Next time!', 'כרטיס גירוד: לא זכית. בפעם הבאה!'), 2.5);
      else if (e.type === 'paper') toast(PAPER[e.line % PAPER.length], 3.5);
      else if (e.type === 'kioskIn') toast(t('The kiosk. Fridges on the right, snacks on the left. E to buy.', 'הפיצוציה. מקררים מימין, חטיפים משמאל. E לקנות.'), 3);
      else if (e.type === 'gymDone') toast(t(`Stronger! Max health ${100 + e.fit}`, `חזק יותר! בריאות מקסימלית ${100 + e.fit}`), 2);
    }
  }

  // the mission box while a job is running
  function jobBox(world) {
    const m = world.mission, p = world.player, info = JOB_INFO[m.kind];
    const d = Math.round(Math.hypot(m.x - p.x, m.z - p.z));
    const icon = m.kind === 'sherut' ? '🚐' : m.kind === 'taxi' ? '🚕' : '🥙';
    let what;
    if (m.kind === 'delivery') what = m.phase === 'deliver' ? t(`Deliver to ${m.name}`, `משלוח ל${m.nameHe}`) : t('Pick up the next order', 'לאסוף את ההזמנה הבאה');
    else if (m.phase === 'drop') what = t(`To ${m.name}`, `ל${m.nameHe}`) + ` · ${m.riders.length}/${info.cap} ` + t('on board', 'נוסעים');
    else what = t('Pick up the passenger waving', 'לאסוף את הנוסע שמנופף');
    const meter = m.kind === 'taxi' && m.riders.length ? ` · ${t('meter', 'מונה')} ₪${m.meter.toFixed(1)}` : '';
    return `${icon} ${t(info.en, info.he)}: ${what} · ${d} m${meter} · ${Math.max(0, Math.ceil(m.t))}s · ₪${m.earned}<div class="bar" style="width:${Math.max(0, Math.min(100, (m.t / m.total) * 100))}%"></div>`;
  }

  // the minimap: sea and sand underneath, garages and food places on top
  function mapUnder(ctx, X, Y, world, R) {
    const map = world.map, p = world.player;
    if (!(coastAt(map, p.z) > 6) || p.x - coastAt(map, p.z) > R * 1.6) return;
    const zs = [];
    for (let z = p.z - R * 1.5; z <= p.z + R * 1.5; z += 12) zs.push(z);
    ctx.save();
    ctx.fillStyle = '#2f7fc4';
    ctx.beginPath();
    zs.forEach((z, i) => { const x = coastAt(map, z); i ? ctx.lineTo(X(x, z), Y(x, z)) : ctx.moveTo(X(x, z), Y(x, z)); });
    for (let i = zs.length - 1; i >= 0; i--) { const x = coastAt(map, zs[i]) - 600; ctx.lineTo(X(x, zs[i]), Y(x, zs[i])); }
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#e8d29a';
    ctx.beginPath();
    let open = false;
    const band = [];
    for (const z of zs) if (shoreAt(map, z) === 'beach') band.push(z);
    band.forEach((z, i) => { const x = coastAt(map, z); i ? ctx.lineTo(X(x, z), Y(x, z)) : ctx.moveTo(X(x, z), Y(x, z)); open = true; });
    for (let i = band.length - 1; i >= 0; i--) { const x = coastAt(map, band[i]) + 60; ctx.lineTo(X(x, band[i]), Y(x, band[i])); }
    if (open) { ctx.closePath(); ctx.fill(); }
    ctx.restore();
  }
  function mapOver(ctx, X, Y, world, R) {
    const map = world.map, p = world.player;
    ctx.save();
    ctx.font = 'bold 9px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const g of map.garages || []) {
      if (Math.abs(g.x - p.x) > R || Math.abs(g.z - p.z) > R) continue;
      ctx.fillStyle = '#f2c230'; ctx.fillRect(X(g.x, g.z) - 4, Y(g.x, g.z) - 4, 8, 8);
      ctx.fillStyle = '#111'; ctx.fillText('G', X(g.x, g.z), Y(g.x, g.z) + 0.5);
    }
    // the three nearest places to eat
    const food = spotsNear(map, p.x, p.z, 90).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z)).slice(0, 3);
    for (const s of food) { ctx.fillStyle = '#ff8a3d'; ctx.beginPath(); ctx.arc(X(s.x, s.z), Y(s.x, s.z), 2.6, 0, 7); ctx.fill(); }
    // a job target: green (pick up) or orange (drop off), with an arrow at the edge when far
    const m = world.mission;
    if (m && m.job) {
      const c = 60;
      let mx = X(m.x, m.z) - c, my = Y(m.x, m.z) - c;
      const len = Math.hypot(mx, my), edge = c - 7;
      if (len > edge) { mx *= edge / len; my *= edge / len; }
      ctx.fillStyle = m.phase === 'pickup' ? '#33e07a' : '#ffa53a'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(c + mx, c + my, 5, 0, 7); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
  }

  return { update, jobBox, mapUnder, mapOver, isHe };
}
