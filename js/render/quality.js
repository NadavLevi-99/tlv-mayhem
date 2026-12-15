// Graphics quality: four levels (retro pixels, low, medium, high), picked automatically from the device and
// from how fast the first seconds of play run, or chosen by hand. Plain logic, no three.js, so it can be tested.

export const LEVELS = ['pixel', 'low', 'medium', 'high'];
export const CHOICES = ['auto', 'pixel', 'low', 'medium', 'high'];   // what the start-screen button cycles through
export const LABELS = { auto: 'AUTO', pixel: 'RETRO PIXELS', low: 'LOW', medium: 'MEDIUM', high: 'HIGH' };
export const STORE_KEY = 'tlv-mayhem-gfx';

// what was saved: old saves said 'sharp' (now: auto) or 'pixel'
export function parseChoice(saved) {
  if (saved === 'sharp' || saved == null || saved === '') return 'auto';
  return CHOICES.includes(saved) ? saved : 'auto';
}
export const nextChoice = (c) => CHOICES[(CHOICES.indexOf(c) + 1) % CHOICES.length];

// a first guess from the device: phones start low, tablets and small laptops medium, big screens medium too
// (they are moved up to high if the first seconds run smoothly)
export function guessLevel(env = {}) {
  const { touch = false, w = 1280, h = 800, cores = 8, memory = 8 } = env;
  const short = Math.min(w, h);
  if (touch && (short < 600 || cores <= 4 || memory <= 3)) return 'low';
  if (touch) return 'medium';
  if (cores <= 2 || memory <= 2) return 'low';
  return 'medium';
}

// what each level turns on
export function settingsFor(level) {
  switch (level) {
    case 'pixel': return { level, pixel: true, maxRatio: 1, maxSide: 0, shadows: 0, post: false, bloomLevels: 0, msaa: false, fxaa: false, flash: false, blobs: true, clouds: 1, canvasAA: false };
    case 'low': return { level, pixel: false, maxRatio: 1, maxSide: 1280, shadows: 0, post: false, bloomLevels: 0, msaa: false, fxaa: false, flash: false, blobs: true, clouds: 1, canvasAA: true };
    case 'medium': return { level, pixel: false, maxRatio: 1.25, maxSide: 1600, shadows: 1024, shadowBox: 55, post: true, bloomLevels: 4, msaa: false, fxaa: true, flash: true, blobs: false, clouds: 2, canvasAA: true };
    default: return { level: 'high', pixel: false, maxRatio: 1.5, maxSide: 2200, shadows: 2048, shadowBox: 40, post: true, bloomLevels: 5, msaa: true, fxaa: false, flash: true, blobs: false, clouds: 3, canvasAA: true };
  }
}

// how many pixels to draw for a window of w x h css pixels (the retro look draws `pixelHeight` rows on the short side)
export function renderScale(s, w, h, dpr = 1, pixelHeight = 360) {
  if (s.pixel) return Math.min(1, pixelHeight / Math.max(1, Math.min(w, h)));
  let k = Math.min(dpr, s.maxRatio);
  if (s.maxSide) k = Math.min(k, s.maxSide / Math.max(1, w, h));
  return Math.max(0.25, k);
}

// Watches frame times while playing. In auto mode it settles the level during the first seconds (one step up
// if everything is smooth on a computer, down while it is slow) and later steps down if play stays slow.
export function createFrameMonitor(start, { auto = true, touch = false } = {}) {
  let level = start, t = 0, sum = 0, n = 0, settled = false, triedUp = false, cool = 0;
  const WINDOW = 3;          // seconds averaged per decision
  return {
    get level() { return level; },
    // dt: seconds since the last frame. Returns a new level when it should change, else null.
    tick(dt) {
      if (!auto || !(dt > 0) || dt > 0.5) return null;   // a long pause (tab switch, loading) says nothing
      t += dt; cool -= dt;
      if (t < 1.5) return null;                              // the first moments are full of one-off work
      sum += dt; n++;
      if (sum < WINDOW || cool > 0) return null;
      const avg = sum / n;
      sum = 0; n = 0;
      const i = LEVELS.indexOf(level);
      let next = null;
      // under ~30 fps: one step down (after trying high on our own, already under ~45 fps)
      if (i > 1 && (avg > 0.034 || (triedUp && level === 'high' && avg > 0.022))) next = LEVELS[i - 1];
      else if (avg > 0.05 && level === 'low') next = 'pixel';               // still crawling: the cheapest look
      else if (!settled && !triedUp && !touch && avg < 0.0185 && level === 'medium') { next = 'high'; triedUp = true; }
      else settled = true;
      if (next) { level = next; cool = 2; }
      return next;
    },
  };
}
