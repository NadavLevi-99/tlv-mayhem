// The time of day: a whole day passes in 16 real minutes. Where the sun and moon are, and the colours of the sky,
// the light and the haze at each hour. Plain maths (no three.js), so it can be tested.

export const DAY_SECONDS = 16 * 60;            // real seconds for 24 game hours
export const SUNRISE = 5.75, SUNSET = 19.25;    // a stylised Tel Aviv summer day
export const STARTS = { day: 15.5, sunset: 18.4, night: 21.5 };   // the start-screen choices
export const START_LABELS = { day: 'AFTERNOON', sunset: 'SUNSET', night: 'NIGHT' };
export const TIME_KEY = 'tlv-mayhem-time';
const SKIPS = [7, 12, 18.4, 21.5];             // T jumps to the next of these: morning, noon, golden hour, night

export const wrapHour = (h) => ((h % 24) + 24) % 24;
export const advance = (h, seconds) => wrapHour(h + (seconds * 24) / DAY_SECONDS);
export const nextSkip = (h) => SKIPS.find((s) => s > wrapHour(h) + 0.05) ?? SKIPS[0];
export function clockText(h) {
  const m = Math.floor(wrapHour(h) * 60);
  return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
}

// Directions are in world space: x points east (inland), z points south, y up. The sun rises inland and
// sets over the sea, passing through the south.
export function sunDir(h) {
  const f = (wrapHour(h) - SUNRISE) / (SUNSET - SUNRISE);       // 0 at sunrise, 1 at sunset
  const elev = Math.sin(f * Math.PI) * 1.2;                     // radians; ~69 degrees at noon, below the horizon at night
  const az = Math.max(-0.3, Math.min(1.3, f)) * Math.PI;
  const hx = Math.cos(az), hz = 0.45 + Math.sin(az) * 0.55;
  const hl = Math.hypot(hx, hz) || 1, c = Math.cos(elev);
  return [hx / hl * c, Math.sin(elev), hz / hl * c];
}
export function moonDir(h) {
  const night = SUNSET - SUNRISE;                                // the moon crosses the sky while the sun is down
  const f = (wrapHour(h - SUNSET) ) / (24 - night);
  const elev = Math.sin(Math.min(1, f) * Math.PI) * 0.95 - 0.08;
  const az = f * Math.PI;
  const hx = Math.cos(az), hz = 0.3 + Math.sin(az) * 0.5;
  const hl = Math.hypot(hx, hz) || 1, c = Math.cos(elev);
  return [hx / hl * c, Math.sin(elev), hz / hl * c];
}

// Key colours through the day. sky: overhead; hor: horizon and haze; key: the sun (or moon) light;
// keyI: its strength; hemi: sky fill / ground bounce; night: 0 by day, 1 at night (lamps, windows, stars);
// exp: exposure; sat/warm/con: colour grading; bloom: how much bright things glow.
const KEYS = [
  { h: 0, sky: 0x050b1c, hor: 0x16223a, key: 0x8fa6d8, keyI: 0.45, hs: 0x2a3d66, hg: 0x141a24, hemiI: 0.95, night: 1, exp: 1.05, sat: 0.85, warm: -0.6, con: 1.06, bloom: 1.0, sun: 0 },
  { h: 4.6, sky: 0x08112a, hor: 0x1d2b48, key: 0x8fa6d8, keyI: 0.4, hs: 0x2c4068, hg: 0x161c26, hemiI: 0.95, night: 1, exp: 1.05, sat: 0.85, warm: -0.6, con: 1.06, bloom: 1.0, sun: 0 },
  { h: 5.4, sky: 0x2b3f6e, hor: 0xd88a6a, key: 0xff9a5c, keyI: 0.15, hs: 0x5a6a96, hg: 0x3a3030, hemiI: 1.1, night: 0.7, exp: 1.0, sat: 0.95, warm: 0.4, con: 1.05, bloom: 0.8, sun: 0.5 },
  { h: 6.3, sky: 0x4f86c6, hor: 0xffc49a, key: 0xffb070, keyI: 1.3, hs: 0x9bb6dc, hg: 0x8a7a68, hemiI: 1.4, night: 0.15, exp: 1.0, sat: 1.05, warm: 0.6, con: 1.05, bloom: 0.55, sun: 1 },
  { h: 8, sky: 0x3d8fdc, hor: 0xd6e8f2, key: 0xfff0d6, keyI: 2.3, hs: 0xcfe2f4, hg: 0xd2c8b8, hemiI: 1.75, night: 0, exp: 0.95, sat: 1.06, warm: 0.15, con: 1.04, bloom: 0.35, sun: 1 },
  { h: 12.5, sky: 0x3a8ee0, hor: 0xd8ebf5, key: 0xfff4e2, keyI: 2.6, hs: 0xd6e6f6, hg: 0xd9d2c6, hemiI: 1.8, night: 0, exp: 0.92, sat: 1.06, warm: 0.1, con: 1.05, bloom: 0.3, sun: 1 },
  { h: 16.3, sky: 0x3f8cd8, hor: 0xdfe8ee, key: 0xffe8c4, keyI: 2.45, hs: 0xd0e0f0, hg: 0xd6c9b4, hemiI: 1.7, night: 0, exp: 0.94, sat: 1.08, warm: 0.3, con: 1.05, bloom: 0.35, sun: 1 },
  { h: 18.1, sky: 0x4a7fc0, hor: 0xffcf96, key: 0xffb068, keyI: 2.3, hs: 0xb8c8e0, hg: 0xc8a88a, hemiI: 1.45, night: 0.05, exp: 0.98, sat: 1.14, warm: 0.85, con: 1.07, bloom: 0.55, sun: 1 },
  { h: 19.0, sky: 0x3a5c9c, hor: 0xff8f5a, key: 0xff7a3c, keyI: 1.1, hs: 0x8a90b8, hg: 0x8a6a5a, hemiI: 1.15, night: 0.35, exp: 1.02, sat: 1.15, warm: 0.9, con: 1.07, bloom: 0.8, sun: 0.8 },
  { h: 19.7, sky: 0x1e2c5a, hor: 0x9a6070, key: 0x9aa6d8, keyI: 0.12, hs: 0x4a5684, hg: 0x2e2a34, hemiI: 1.0, night: 0.8, exp: 1.05, sat: 0.95, warm: 0.0, con: 1.06, bloom: 1.0, sun: 0.2 },
  { h: 20.6, sky: 0x0a1430, hor: 0x24304e, key: 0x8fa6d8, keyI: 0.4, hs: 0x2e4270, hg: 0x161c28, hemiI: 0.95, night: 1, exp: 1.05, sat: 0.85, warm: -0.6, con: 1.06, bloom: 1.0, sun: 0 },
  { h: 24, sky: 0x050b1c, hor: 0x16223a, key: 0x8fa6d8, keyI: 0.45, hs: 0x2a3d66, hg: 0x141a24, hemiI: 0.95, night: 1, exp: 1.05, sat: 0.85, warm: -0.6, con: 1.06, bloom: 1.0, sun: 0 },
];
const COLOR_KEYS = ['sky', 'hor', 'key', 'hs', 'hg'];
const NUM_KEYS = ['keyI', 'hemiI', 'night', 'exp', 'sat', 'warm', 'con', 'bloom', 'sun'];
const rgb = (hex) => [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
const smooth = (t) => t * t * (3 - 2 * t);

// everything the renderer needs for hour h. Colours are [r, g, b] in 0..1 (sRGB).
export function sample(h) {
  h = wrapHour(h);
  let i = 0;
  while (i < KEYS.length - 2 && KEYS[i + 1].h <= h) i++;
  const a = KEYS[i], b = KEYS[i + 1], t = smooth(Math.min(1, Math.max(0, (h - a.h) / (b.h - a.h))));
  const out = { hour: h };
  for (const k of COLOR_KEYS) { const ca = rgb(a[k]), cb = rgb(b[k]); out[k] = ca.map((v, j) => v + (cb[j] - v) * t); }
  for (const k of NUM_KEYS) out[k] = a[k] + (b[k] - a[k]) * t;
  const s = sunDir(h), m = moonDir(h);
  out.sunDir = s; out.moonDir = m;
  // the shadow-casting light is the sun while it is up, then the moon; the swap happens while both are faint
  out.keyIsSun = s[1] > -0.02;
  out.keyDir = out.keyIsSun ? [s[0], Math.max(0.06, s[1]), s[2]] : [m[0], Math.max(0.2, m[1]), m[2]];
  const ramp = (x, e0, e1) => smooth(Math.min(1, Math.max(0, (x - e0) / (e1 - e0))));
  out.keyI *= out.keyIsSun ? ramp(s[1], -0.02, 0.1) : ramp(m[1], 0, 0.18);
  return out;
}
