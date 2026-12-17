// Learning the controls without reading a manual:
//  - a thin reminder strip of the few keys at the bottom of the screen, for the first minutes of play (desktop)
//  - a 30-second tutorial the very first time: walk, get in a car, drive to the marker (skippable, never again)
// The keys themselves are in input.js; the start screen and the pause menu list the same few (index.html #keys / #taps).
import { t } from '../lang.js';
import { spawnVehicle } from '../sim/vehicle.js';
import { randomRoadPointNear, nearestRoad } from '../sim/map.js';

export const STRIP_SECONDS = 240;   // the reminder strip shows for the first 4 minutes of play
const store = (() => { try { return globalThis.localStorage; } catch { return null; } })();
const get = (k) => { try { return store && store.getItem(k); } catch { return null; } };
const put = (k, v) => { try { store && store.setItem(k, v); } catch { /* private mode */ } };

// the tutorial steps: what to say, and when it is done (pure: tested in tests/feel.test.mjs)
export const TUTORIAL = [
  { id: 'walk', en: ['Walk around: W A S D', 'Move: left thumb'], he: ['ללכת: W A S D', 'ללכת: אגודל שמאל'], max: 12, done: (w, s) => Math.hypot(w.player.x - s.x0, w.player.z - s.z0) > 6 },
  { id: 'car', en: ['Get in the car: walk up to it and press F', 'Get in the car: walk up to it and tap CAR'], he: ['להיכנס לאוטו: ללכת אליו וללחוץ F', 'להיכנס לאוטו: ללכת אליו וללחוץ רכב'], max: 25, done: (w) => !!w.player.inVehicle },
  { id: 'drive', en: ['Drive to the marker (follow the arrows). Shift = nitro, Space = drift', 'Drive to the marker (follow the arrows). NOS = nitro'], he: ['לנסוע לסימון (לפי החצים). Shift = ניטרו, רווח = דריפט', 'לנסוע לסימון (לפי החצים). NOS = ניטרו'], max: 40, done: (w, s) => !!s.arrived || (s.goal && Math.hypot(w.player.x - s.goal.x, w.player.z - s.goal.z) < 16) },
];
export function tutorialStep(world, s, dt) {
  const st = TUTORIAL[s.i];
  if (!st) return null;
  s.t += dt;
  if (st.done(world, s) || s.t > st.max) { s.i++; s.t = 0; return TUTORIAL[s.i] ? 'next' : 'end'; }
  return null;
}

const CSS = `
#keystrip { position: fixed; left: 50%; bottom: 6px; transform: translateX(-50%); z-index: 6; pointer-events: none; white-space: nowrap;
  font: 600 12px system-ui, sans-serif; color: #e8eef3; background: rgba(0,0,0,.45); padding: 4px 10px; border-radius: 12px; transition: opacity .6s; }
#keystrip b { color: #ffd84a; font-weight: 800; margin-right: 3px; }
#keystrip span { margin: 0 6px; }
#tut { position: fixed; left: 50%; bottom: 40px; transform: translateX(-50%); z-index: 7; max-width: min(92vw, 560px); text-align: center;
  font: 800 19px system-ui, sans-serif; color: #fff; background: rgba(10,20,35,.78); border: 2px solid #ffd84a; border-radius: 14px; padding: 10px 16px; }
#tut small { display: block; margin-top: 4px; font: 600 12px system-ui, sans-serif; color: #b9c7d3; }
#tut .sk { pointer-events: auto; margin-top: 6px; font: 700 12px system-ui, sans-serif; background: #26384a; color: #dfe7ee; border: 1px solid #5a7184; border-radius: 8px; padding: 4px 12px; }
#tut .dots { margin-top: 4px; letter-spacing: 4px; color: #ffd84a; font-size: 14px; }
#bigres { position: fixed; left: 50%; top: 30%; transform: translateX(-50%) scale(.9); z-index: 6; pointer-events: none; text-align: center; opacity: 0;
  font: 900 34px system-ui, sans-serif; color: #fff; text-shadow: 0 3px 0 #000, 0 0 16px rgba(0,0,0,.7); transition: opacity .25s, transform .25s; white-space: nowrap; }
#bigres.on { opacity: 1; transform: translateX(-50%) scale(1); }
#bigres small { display: block; font: 800 16px system-ui, sans-serif; color: #ffd84a; }
#camflash { position: fixed; inset: 0; background: #fff; opacity: 0; pointer-events: none; z-index: 5; transition: opacity .35s; }
#camflash.on { opacity: .55; transition: none; }
@media (max-width: 560px) { #bigres { font-size: 24px; top: 38%; } }
.controls .more { grid-column: 1 / -1; opacity: .75; font-size: 11px; }
#carhp.fire { position: fixed; left: 50%; top: 34%; transform: translateX(-50%); z-index: 7; font: 900 30px system-ui, sans-serif; text-shadow: 0 2px 0 #000, 0 0 14px #000;
  animation: getout .5s ease-in-out infinite alternate; white-space: nowrap; }
@keyframes getout { from { transform: translateX(-50%) scale(1); } to { transform: translateX(-50%) scale(1.12); } }
body.phone #tut { top: calc(max(10px, env(safe-area-inset-top)) + 58px); bottom: auto; font-size: 15px; padding: 6px 12px; }
@media (max-width: 560px) { body.phone #tut { top: 24%; font-size: 15px; } }
`;

export function createControlsUI({ world, input, hud, isTouch, doc = document }) {
  const st = doc.createElement('style'); st.textContent = CSS; doc.head.appendChild(st);
  const strip = doc.createElement('div'); strip.id = 'keystrip'; strip.hidden = true; doc.body.appendChild(strip);
  const box = doc.createElement('div'); box.id = 'tut'; box.hidden = true; doc.body.appendChild(box);
  // the result of a speed camera or a stunt jump: big, brief, in the middle
  const res = doc.createElement('div'); res.id = 'bigres'; doc.body.appendChild(res);
  const flash = doc.createElement('div'); flash.id = 'camflash'; doc.body.appendChild(flash);
  let resUntil = 0;
  const big = (main, sub, color = '#fff', ms = 2000) => { res.innerHTML = `${main}<small>${sub}</small>`; res.style.color = color; res.classList.add('on'); resUntil = performance.now() + ms; };
  let played = Number(get('tlv-strip-time')) || 0, saveT = 0, tut = null, lastHtml = '', lastStrip = '';
  const keyset = (car) => car
    ? [['W S', t('gas / brake', 'גז / בלם')], ['A D', t('steer', 'היגוי')], ['Space', t('drift', 'דריפט')], ['Shift', t('nitro', 'ניטרו')], ['F', t('get out', 'לצאת')], ['M', t('map', 'מפה')], ['Esc', t('pause', 'הפסקה')]]
    : [['WASD', t('move', 'ללכת')], [t('Mouse', 'עכבר'), t('look', 'להסתכל')], [t('Click', 'קליק'), t('hit / shoot', 'מכה / ירי')], ['Space', t('jump', 'קפיצה')], ['F', t('car / use', 'רכב / שימוש')], ['Shift', t('sprint', 'ריצה')], ['Tab', t('weapon', 'נשק')], ['M', t('map', 'מפה')], ['Esc', t('pause', 'הפסקה')]];

  function start() {
    if (get('tlv-tutorial-done')) return;
    const p = world.player;
    tut = { i: 0, t: 0, x0: p.x, z0: p.z, goal: null, arrived: false };
    // a car to get into, right next to you (a fancy one: the first ride should feel good)
    const n = nearestRoad(world.map, p.x + Math.sin(p.yaw) * 7, p.z + Math.cos(p.yaw) * 7);
    if (n && Math.hypot(n.x - p.x, n.z - p.z) < 25) { const v = spawnVehicle(world, 'car', n.x, n.z, n.dir ?? p.yaw, null); v.shape = 'coupe'; tut.car = v.id; }
  }
  function skip() { if (!tut) return; tut = null; box.hidden = true; put('tlv-tutorial-done', '1'); if (world.waypoint && world.waypoint.tut) world.waypoint = null; }
  addEventListener('keydown', (e) => { if (tut && (e.code === 'Backspace' || e.code === 'KeyX')) skip(); });
  box.addEventListener('pointerdown', (e) => { if (e.target.classList.contains('sk')) { e.preventDefault(); e.stopPropagation(); skip(); } });

  function update(w, dt) {
    const p = w.player, v = p.inVehicle, nowMs = performance.now();
    for (const e of w.events) {
      if (e.type === 'speedcam') {
        big(`📸 ${e.kmh} ${t('km/h', 'קמ"ש')}`, (e.record ? t('NEW BEST! ', 'שיא חדש! ') : t('Best ', 'שיא ')) + e.best + ' · ' + t('Speed camera', 'מצלמת מהירות') + ` +${e.pts}`, e.record ? '#ffd84a' : '#fff');
        flash.classList.add('on'); setTimeout(() => flash.classList.remove('on'), 60);
      } else if (e.type === 'stunt') big(e.fresh ? t('STUNT JUMP!', 'קפיצת פעלולים!') : t('JUMP', 'קפיצה'), `${e.found}/${e.total} · ${e.secs.toFixed(1)}${t('s', ' שנ׳')} · +${e.pts}`, '#9dff7a');
      else if (e.type === 'lastenemy') big(t('CLEARED', 'נוקה'), t('the last one is down', 'האחרון נפל'), '#ff8a6a', 1400);
      else if (e.type === 'ammo') hud.toast('+' + e.n + ' ' + t('ammo', 'תחמושת'), 1);
    }
    if (resUntil && nowMs > resUntil) { res.classList.remove('on'); resUntil = 0; }
    // the strip: a few minutes, then it fades away for good
    if (!isTouch && !input.state.touch && played < STRIP_SECONDS) {
      played += dt; saveT += dt;
      if (saveT > 5) { saveT = 0; put('tlv-strip-time', String(Math.round(played))); }
      const html = keyset(!!v).map(([k, d]) => `<span><b>${k}</b>${d}</span>`).join('');
      if (html !== lastStrip) { lastStrip = html; strip.innerHTML = html; }
      strip.hidden = false;
      strip.style.opacity = played > STRIP_SECONDS - 5 ? 0 : 1;
    } else if (!strip.hidden) strip.hidden = true;
    if (!tut) return;
    for (const e of w.events) if (e.type === 'arrived') tut.arrived = true;
    const was = tut.i, r = tutorialStep(w, tut, dt);
    if (r === 'end') {
      skip();
      hud.toast(t("You've got it! Now go make some mess.", 'הבנת את זה! עכשיו לך לעשות בלגן.'), 3);
      return;
    }
    const step = TUTORIAL[tut.i];
    if (step.id === 'drive' && (!tut.goal || was !== tut.i)) {
      for (let k = 0; k < 12 && !tut.goal; k++) tut.goal = randomRoadPointNear(w.map, p.x, p.z, 110, 170, w.rng);
      if (tut.goal) w.waypoint = { x: tut.goal.x, z: tut.goal.z, tut: true };
    }
    const touch = isTouch || input.state.touch;
    const html = `${t(step.en[touch ? 1 : 0], step.he[touch ? 1 : 0])}<div class="dots">${TUTORIAL.map((_, i) => (i < tut.i ? '●' : i === tut.i ? '◉' : '○')).join('')}</div>`
      + (touch ? `<button class="sk">${t('Skip', 'דלג')}</button>` : `<small>${t('Backspace: skip the tutorial', 'Backspace: לדלג על ההדרכה')}</small>`);
    if (html !== lastHtml) { lastHtml = html; box.innerHTML = html; }
    box.hidden = false;
  }
  return { start, skip, update, get active() { return !!tut; } };
}
