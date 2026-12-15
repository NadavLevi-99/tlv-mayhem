// Graphics choices: the quality button on the start screen (and the P key), the "start at" time button,
// the little clock on the HUD (tap it, or press T, to skip ahead), and the automatic quality watcher.
import { parseChoice, nextChoice, guessLevel, createFrameMonitor, LABELS, STORE_KEY } from './render/quality.js';
import { STARTS, START_LABELS, TIME_KEY, clockText } from './render/daynight.js';
import { t, onLang } from './lang.js';

const HE = { auto: 'אוטומטי', pixel: 'פיקסלים', low: 'נמוכה', medium: 'בינונית', high: 'גבוהה', day: 'אחר הצהריים', sunset: 'שקיעה', night: 'לילה' };

const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };

// decided before the renderer is made: which level to start with and what time of day
export function pickStart(isTouch) {
  const choice = parseChoice(read(STORE_KEY));
  const auto = guessLevel({ touch: isTouch, w: screen.width || innerWidth, h: screen.height || innerHeight, cores: navigator.hardwareConcurrency || 4, memory: navigator.deviceMemory || 4 });
  const start = STARTS[read(TIME_KEY)] ? read(TIME_KEY) : 'day';
  return { choice, auto, level: choice === 'auto' ? auto : choice, start, hour: STARTS[start] };
}

export function createGfxControls(view, hud, init, isTouch, doc = document) {
  const g = view.gfx;
  let choice = init.choice, monitor = createFrameMonitor(init.level, { auto: choice === 'auto', touch: isTouch });
  const btn = doc.getElementById('gfx');
  const label = () => t('Graphics: ' + LABELS[choice] + (choice === 'auto' ? ' (' + LABELS[g.level].toLowerCase() + ')' : ''),
    'גרפיקה: ' + HE[choice] + (choice === 'auto' ? ' (' + HE[g.level] + ')' : ''));
  function apply(level) { if (level !== g.level) { g.setLevel(level); view.resize(); } if (btn) btn.textContent = label(); }
  function cycle() {
    choice = nextChoice(choice);
    write(STORE_KEY, choice);
    const level = choice === 'auto' ? init.auto : choice;
    monitor = createFrameMonitor(level, { auto: choice === 'auto', touch: isTouch });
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

  return {
    cycle() { hud.toast(cycle()); },
    // every frame: the clock, and (in auto mode, while playing) the frame-time watcher
    tick(frameDt, playing) {
      const txt = clockText(g.hour);
      if (txt !== shown) { shown = txt; clock.textContent = (g.hour >= 6 && g.hour < 19.5 ? '☀ ' : '☾ ') + txt; }
      if (!playing) return;
      const next = monitor.tick(frameDt);
      if (next) apply(next);
    },
  };
}
