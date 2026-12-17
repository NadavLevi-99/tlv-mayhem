// Graphics quality: four levels (retro pixels, low, medium, high), picked automatically from the device (and its
// graphics chip) and from how fast play really runs, or chosen by hand. Plain logic, no three.js, so it can be tested.
//
// While playing on AUTO the frame watcher keeps measuring: when frames get slow it first draws fewer pixels
// (dynamic resolution, the cheapest thing to give up), and only when that is not enough does it drop a level.
// It steps back up slowly, and never back up to a level it had to leave (so it does not flip back and forth).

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

// The graphics chip, from the WebGL renderer string: 'soft' (no real GPU: software drawing), 'weak' (built into the
// processor: Intel HD/UHD/Iris, phone chips, older Apple/AMD APUs) or 'strong' (a separate graphics card, Apple M-series).
export function gpuClass(name = '') {
  const s = String(name).toLowerCase();
  if (!s) return 'unknown';
  if (/swiftshader|llvmpipe|softpipe|software|microsoft basic/.test(s)) return 'soft';
  if (/nvidia|geforce|quadro|rtx|gtx|radeon rx|radeon pro|radeon \d{3,4}|apple m\d|apple gpu.*(pro|max|ultra)/.test(s)) return 'strong';
  if (/intel|uhd|hd graphics|iris|mali|adreno|powervr|apple|radeon(tm)? (graphics|vega)|vega \d|videocore|tegra/.test(s)) return 'weak';
  return 'unknown';
}

// a first guess from the device: phones start low, tablets and small laptops medium, big screens medium too
// (they are moved up to high if the first seconds run smoothly). A laptop's built-in graphics starts on low.
export function guessLevel(env = {}) {
  const { touch = false, w = 1280, h = 800, cores = 8, memory = 8, gpu = '' } = env;
  const short = Math.min(w, h), chip = gpuClass(gpu);
  if (chip === 'soft') return 'pixel';
  if (touch && (short < 600 || cores <= 4 || memory <= 3)) return 'low';
  if (touch) return chip === 'weak' ? 'low' : 'medium';
  if (cores <= 2 || memory <= 2) return 'low';
  if (chip === 'weak') return 'low';
  return 'medium';
}

// What each level turns on.
//  maxRatio / maxSide: the most pixels drawn (device pixel ratio cap, longest side); the frame watcher may draw fewer
//  range: how far the city is drawn (m); fog: [start, end] of the haze that hides where it stops
//  detail / furniture / signs: how near balconies and roof clutter / street furniture and café tables /
//  shop signs and house numbers have to be before they are drawn (m)
//  cars: how far away cars are drawn (m)
//  shadows: shadow map size (0: blob shadows under people and cars instead); shadowEvery: redraw it every n frames;
//  shadowFilter 'fast': a 4-lookup soft edge instead of 16 (render/gfx.js)
export function settingsFor(level) {
  switch (level) {
    case 'pixel': return { level, pixel: true, maxRatio: 1, maxSide: 0, minScale: 1, shadows: 0, shadowEvery: 1, post: false, bloomLevels: 0, msaa: false, fxaa: false, flash: false, blobs: true, clouds: 1, canvasAA: false, range: 230, fog: [60, 230], detail: 35, furniture: 45, signs: 60, cars: 130 };
    case 'low': return { level, pixel: false, maxRatio: 1, maxSide: 1280, minScale: 0.6, shadows: 0, shadowEvery: 1, post: false, bloomLevels: 0, msaa: false, fxaa: false, flash: false, blobs: true, clouds: 1, canvasAA: true, range: 250, fog: [70, 250], detail: 45, furniture: 60, signs: 80, cars: 160 };
    case 'medium': return { level, pixel: false, maxRatio: 1.25, maxSide: 1600, minScale: 0.6, shadows: 1024, shadowBox: 50, shadowEvery: 2, shadowFilter: 'fast', post: true, bloomLevels: 3, msaa: false, fxaa: true, flash: true, blobs: false, clouds: 2, canvasAA: true, range: 280, fog: [80, 280], detail: 60, furniture: 80, signs: 110, cars: 200 };
    default: return { level: 'high', pixel: false, maxRatio: 1.5, maxSide: 2200, minScale: 0.65, shadows: 2048, shadowBox: 40, shadowEvery: 1, post: true, bloomLevels: 5, msaa: true, fxaa: false, flash: true, blobs: false, clouds: 3, canvasAA: true, range: 320, fog: [80, 310], detail: 80, furniture: 110, signs: 150, cars: 230 };
  }
}

// how many pixels to draw for a window of w x h css pixels (the retro look draws `pixelHeight` rows on the short side);
// `dyn` is the frame watcher's share (0.5..1) of what the level would draw
export function renderScale(s, w, h, dpr = 1, pixelHeight = 360, dyn = 1) {
  if (s.pixel) return Math.min(1, pixelHeight / Math.max(1, Math.min(w, h)));
  let k = Math.min(dpr, s.maxRatio);
  if (s.maxSide) k = Math.min(k, s.maxSide / Math.max(1, w, h));
  return Math.max(0.25, k * Math.min(1, Math.max(0.3, dyn)));
}

// Watches frame times while playing. tick(dt) returns a new level when it should change, else null; `scale` is the
// share of the level's pixels to draw (dynamic resolution), changed in small steps.
//   - slower than 45 fps for a second: draw 10% fewer pixels (down to the level's minScale), then drop a level
//   (phones: below 30 fps instead of 45, see SLOW below)
//   - smooth on average but more than 1 frame in 8 missing the screen's refresh (a stutter): 5% fewer pixels
//   - quicker than ~57 fps for 4 s with hardly a missed frame: 5% more pixels, never back above a share that was too
//     slow before (that share is tried again only after 1, 2, 4... minutes)
//   - a computer that runs smoothly at full pixels for 4 s tries one level up, once; if that is slow, it goes
//     straight back and stays (levels it left are never tried again). Not on phones or built-in graphics (up: false):
//     there the trial itself is a stutter and the level above is out of reach anyway.
export function createFrameMonitor(start, { auto = true, touch = false, up = true, warm = 1.5 } = {}) {
  let level = start, scale = 1, t = 0, sum = 0, n = 0, cool = 0, good = 0, triedUp = !up, trial = 0;
  let cap = 1, capT = 0, raisedT = -99, fails = 0, mn = Infinity, long = 0, base = 0;
  const ceiling = new Set();            // levels we had to leave: never automatically back up to them
  // phones aim for a steady 30 (their processor, not the drawing, is usually what limits them, and fewer pixels would
  // only make it blurrier): below 30 fps counts as slow, and a stutter alone does not cost pixels there
  const SLOW = touch ? 1 / 30 : 1 / 45, FAST = touch ? 1 / 50 : 1 / 57, CRAWL = 0.05, STEP_DOWN = 0.1, STEP_UP = 0.05, JANK = touch ? 2 : 0.12;
  const min = () => settingsFor(level).minScale ?? 0.6;
  const down = () => {
    const i = LEVELS.indexOf(level);
    ceiling.add(level);
    level = LEVELS[i - 1];
    scale = level === 'pixel' ? 1 : 0.85; cap = 1; cool = 2; good = 0;
    return level;
  };
  return {
    get level() { return level; },
    get scale() { return scale; },
    // dt: seconds since the last frame. Returns a new level when it should change, else null.
    tick(dt) {
      if (!auto || !(dt > 0) || dt > 0.5) return null;   // a long pause (tab switch, loading) says nothing
      t += dt; cool -= dt; trial -= dt;
      if (capT > 0 && (capT -= dt) <= 0) cap = Math.min(1, cap + STEP_UP);   // a share that was too slow may be tried again much later
      if (t < warm) return null;                             // the first moments are full of one-off work (the game: 6 s,
      // the car models arriving and the first squares being built: judging the machine by them left it blurry for good)
      sum += dt; n++;
      if (dt < mn) mn = dt;
      if (base && dt > base * 1.35) long++;        // a frame that missed the screen's refresh
      if (sum < 1) return null;
      const avg = sum / n, jank = long / n;
      // the screen's refresh interval, from the quickest frames (60 Hz: 16.7 ms; 120 Hz: 8.3 ms)
      base = base ? base + (Math.min(mn, base * 1.5) - base) * 0.3 : mn;
      sum = 0; n = 0; mn = Infinity; long = 0;
      if (cool > 0) return null;
      const i = LEVELS.indexOf(level);
      if (avg <= SLOW && jank > JANK && level !== 'pixel' && scale > min() + 1e-6) {
        good = 0;
        if (t - raisedT < 6) { cap = Math.max(min(), +(scale - STEP_UP).toFixed(2)); capT = 60 * 2 ** Math.min(4, fails++); }
        scale = Math.max(min(), +(scale - STEP_UP).toFixed(2)); cool = 1;
        return null;
      }
      if (avg > SLOW) {
        good = 0;
        // a level we just tried on our own is too slow: straight back
        if (trial > 0 && i > 1) { down(); cool = 4; return level; }
        if (level !== 'pixel' && scale > min() + 1e-6) {
          // we raised it a moment ago: that was too much. Back one step, and leave it there for a minute (then 2, 4...)
          if (t - raisedT < 6) { cap = scale = Math.max(min(), +(scale - STEP_UP).toFixed(2)); capT = 60 * 2 ** Math.min(4, fails++); cool = 1; return null; }
          scale = Math.max(min(), +(scale - STEP_DOWN).toFixed(2)); cool = 1;
          return null;
        }
        if (i > 1) return down();
        if (level === 'low' && avg > CRAWL) return down();   // still crawling: the cheapest look
        return null;
      }
      if (avg < FAST && (touch || jank < 0.03)) {
        good += 1;
        if (scale < cap - 1e-6 && good >= 4) { scale = Math.min(cap, +(scale + STEP_UP).toFixed(2)); good = 0; raisedT = t; return null; }
        if (!triedUp && !touch && scale >= 1 && good >= 4 && i > 0 && i < LEVELS.length - 1 && !ceiling.has(LEVELS[i + 1])) {
          triedUp = true; trial = 6; good = 0; cool = 2;
          level = LEVELS[i + 1]; scale = 1;
          return level;
        }
      } else good = 0;
      return null;
    },
  };
}
