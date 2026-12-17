// Graphics choices: the quality button on the start screen (and the P key), the "start at" time button,
// the little clock on the HUD (tap it, or press T, to skip ahead), and the automatic quality watcher.
import { parseChoice, nextChoice, guessLevel, createFrameMonitor, LABELS, STORE_KEY } from './render/quality.js';
import { STARTS, START_LABELS, TIME_KEY, clockText } from './render/daynight.js';
import { t, onLang } from './lang.js';
import { CAPS } from './sim/spawn.js';

const HE = { auto: 'אוטומטי', pixel: 'פיקסלים', low: 'נמוכה', medium: 'בינונית', high: 'גבוהה', day: 'אחר הצהריים', sunset: 'שקיעה', night: 'לילה' };

const FPS_KEY = 'tlv-mayhem-fps';
const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
// the graphics chip's name (for the first guess at a level); a throwaway canvas, given back at once
function gpuName() {
  try {
    const c = document.createElement('canvas'), gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return '';
    const e = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String((e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return name;
  } catch { return ''; }
}
const write = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };

// decided before the renderer is made: which level to start with and what time of day
export function pickStart(isTouch) {
  const choice = parseChoice(read(STORE_KEY));
  const auto = guessLevel({ touch: isTouch, w: screen.width || innerWidth, h: screen.height || innerHeight, cores: navigator.hardwareConcurrency || 4, memory: navigator.deviceMemory || 4, gpu: gpuName() });
  const start = STARTS[read(TIME_KEY)] ? read(TIME_KEY) : 'day';
  return { choice, auto, level: choice === 'auto' ? auto : choice, start, hour: STARTS[start] };
}

export function createGfxControls(view, hud, init, isTouch, doc = document) {
  const g = view.gfx;
  const canTryUp = g.chip !== 'weak' && g.chip !== 'soft';   // built-in graphics: AUTO never tries a level up on its own
  let choice = init.choice, monitor = createFrameMonitor(init.level, { auto: choice === 'auto', touch: isTouch, up: canTryUp, warm: 6 });
  const btn = doc.getElementById('gfx');
  const label = () => t('Graphics: ' + LABELS[choice] + (choice === 'auto' ? ' (' + LABELS[g.level].toLowerCase() + ')' : ''),
    'גרפיקה: ' + HE[choice] + (choice === 'auto' ? ' (' + HE[g.level] + ')' : ''));
  // phones on the cheapest looks also get a little less going on in the street (their processor runs the game too):
  // ~15% fewer walkers and passing cars on low, ~25% fewer on retro pixels. Computers keep the full crowd.
  const BASE = { peds: CAPS.peds, civilVehicles: CAPS.civilVehicles };
  function crowdFor(level) {
    const k = !isTouch ? 1 : level === 'pixel' ? 0.75 : level === 'low' ? 0.85 : 1;
    CAPS.peds = Math.round(BASE.peds * k); CAPS.civilVehicles = Math.round(BASE.civilVehicles * k);
  }
  function apply(level) { if (level !== g.level) { g.setLevel(level); view.resize(); } crowdFor(level); if (btn) btn.textContent = label(); }
  crowdFor(g.level);
  function cycle() {
    choice = nextChoice(choice);
    write(STORE_KEY, choice);
    const level = choice === 'auto' ? init.auto : choice;
    monitor = createFrameMonitor(level, { auto: choice === 'auto', touch: isTouch, up: canTryUp, warm: 6 });
    g.setDyn?.(1);
    apply(level);
    return label();
  }
  if (btn) { btn.textContent = label(); btn.addEventListener('click', cycle); }

  // "start at": afternoon / sunset / night
  let start = init.start;
  const tod = doc.createElement('button');
  tod.id = 'tod'; tod.className = 'small';
  const todText = () => { tod.textContent = t('Start at: ' + START_LABELS[start], 'להתחיל ב: ' + HE[start]); };
  todText();
  tod.addEventListener('click', () => {
    const keys = Object.keys(STARTS);
    start = keys[(keys.indexOf(start) + 1) % keys.length];
    write(TIME_KEY, start);
    g.setHour(STARTS[start]);
    todText();
  });
  if (btn) btn.after(tod);
  onLang(() => { todText(); if (btn) btn.textContent = label(); });

  // the clock: top right under the money; tap it (or press T) to jump to the next part of the day
  const clock = doc.createElement('div');
  clock.id = 'clock';
  clock.title = 'T: skip time';
  (doc.getElementById('tr') || doc.getElementById('hud')).appendChild(clock);
  const skip = () => { g.skipTime(); hud.toast('⏩ ' + clockText(g.hour)); };
  clock.addEventListener('pointerdown', (e) => { e.stopPropagation(); skip(); });
  addEventListener('keydown', (e) => { if (e.code === 'KeyT' && !e.repeat && !e.ctrlKey && !e.metaKey) skip(); });
  let shown = '';

  // a small frame counter (F2 or the ` key, or the button in the settings) so you can tell how smooth it runs
  const fps = doc.createElement('div');
  fps.id = 'fps';
  fps.style.cssText = 'position:fixed;right:6px;top:178px;z-index:50;font:600 12px/1.3 monospace;color:#fff;background:rgba(0,0,0,.45);padding:2px 6px;border-radius:4px;pointer-events:none;white-space:pre';
  fps.hidden = read(FPS_KEY) !== '1';
  doc.body.appendChild(fps);
  const fpsBtn = doc.createElement('button');
  fpsBtn.id = 'fpsbtn'; fpsBtn.className = 'small';
  const fpsText = () => { fpsBtn.textContent = t('FPS counter: ' + (fps.hidden ? 'off' : 'on'), 'מונה פריימים: ' + (fps.hidden ? 'כבוי' : 'פועל')); };
  const toggleFps = () => { fps.hidden = !fps.hidden; write(FPS_KEY, fps.hidden ? '0' : '1'); fpsText(); };
  fpsText();
  fpsBtn.addEventListener('click', toggleFps);
  tod.after(fpsBtn);
  addEventListener('keydown', (e) => { if ((e.code === 'F2' || e.code === 'Backquote') && !e.repeat) { e.preventDefault(); toggleFps(); } });
  onLang(fpsText);
  let fT = 0, fN = 0, fWorst = 0;

  return {
    cycle() { hud.toast(cycle()); },
    // every frame: the clock, and (in auto mode, while playing) the frame-time watcher
    tick(frameDt, playing) {
      const txt = clockText(g.hour);
      if (txt !== shown) { shown = txt; clock.textContent = (g.hour >= 6 && g.hour < 19.5 ? '☀ ' : '☾ ') + txt; }
      if (!fps.hidden && frameDt > 0) {
        fT += frameDt; fN++; fWorst = Math.max(fWorst, frameDt);
        if (fT >= 0.5) {
          const lv = LABELS[g.level] + (g.dyn < 0.999 ? ' ' + Math.round(g.dyn * 100) + '%' : '');
          fps.textContent = Math.round(fN / fT) + ' fps  ' + (fT / fN * 1000).toFixed(1) + ' ms  (worst ' + Math.round(fWorst * 1000) + ')\n' + lv + (choice === 'auto' ? ' auto' : '');
          fT = 0; fN = 0; fWorst = 0;
        }
      }
      if (!playing) return;
      const next = monitor.tick(frameDt);
      if (next) apply(next);
      if (choice === 'auto' && g.setDyn && Math.abs(monitor.scale - g.dyn) > 0.005) g.setDyn(monitor.scale);   // (dynamic resolution)
    },
  };
}
