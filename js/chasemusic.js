// Chase music (builder chase2): an original track made on the spot with WebAudio, like the car radio (radio.js).
// It starts with the first star and builds in layers with the stars and with how close the police are:
// drums -> bass -> lead -> stabs in time with the siren. It ducks (quieter, muffled) while you hide, and ends with
// a short stinger when you get away or get caught. Respects mute and the music volume; the car radio fades
// while it plays; it can be switched off in the settings (localStorage 'tlv-chasemusic', on by default).
// The decisions are pure functions (musicTarget, stepMusic) so they can be tested without sound.
import { heatLevel } from './sim/score.js';

export const MUSIC_KEY = 'tlv-chasemusic';
export const BPM = [0, 122, 126, 132, 138, 144];
export const HIDE_GAIN = 0.35;   // how loud it stays while you hide
export const CLOSE_NEAR = 10, CLOSE_FAR = 60;

// what the music should be doing right now
export function musicTarget(world) {
  const p = world.player, level = heatLevel(world), c = world.chase;
  const on = level > 0 && !p.dead && !!(c ? c.on : true);
  let near = Infinity;
  if (on) {
    for (const v of world.vehicles) if (!v.dead && (v.driver === 'cop' || v.driver === 'block')) near = Math.min(near, Math.hypot(v.x - p.x, v.z - p.z));
    for (const q of world.peds) if (q.cop && q.state !== 'dead') near = Math.min(near, Math.hypot(q.x - p.x, q.z - p.z));
    if (world.heli && !world.heli.leaving) near = Math.min(near, Math.hypot(world.heli.x - p.x, world.heli.z - p.z) * 0.8);
  }
  const close = Math.max(0, Math.min(1, (CLOSE_FAR - near) / (CLOSE_FAR - CLOSE_NEAR)));
  const hide = on && !!(world.hunt && world.hunt.searching);
  const layers = {
    drums: on,
    bass: on && (level >= 2 || close > 0.35),
    lead: on && (level >= 3 || close > 0.7) && !hide,
    stabs: on && (level >= 4 || close > 0.88) && !hide,
  };
  return { on, level, close, hide, layers };
}

// the state machine: off -> chase -> (stinger) -> off. events: this frame's sim events.
export function stepMusic(st, target, events, dt) {
  st = st || { mode: 'off', gain: 0, stinger: null, level: 0, t: 0 };
  st.stinger = null;
  for (const e of events || []) {
    if (st.mode !== 'chase') break;
    if (e.type === 'escaped') { st.stinger = 'escape'; st.mode = 'end'; st.t = 0; }
    else if (e.type === 'busted' || e.type === 'wasted') { st.stinger = 'caught'; st.mode = 'end'; st.t = 0; }
  }
  if (st.mode === 'off' && target.on) { st.mode = 'chase'; st.t = 0; }
  else if (st.mode === 'chase' && !target.on) { st.mode = 'end'; st.t = 0; }
  else if (st.mode === 'end' && st.t > 2.5) st.mode = target.on ? 'chase' : 'off';
  st.t += dt;
  st.level = target.level;
  const want = st.mode === 'chase' ? (target.hide ? HIDE_GAIN : 1) : 0;
  st.gain += (want - st.gain) * Math.min(1, dt * (want > st.gain ? 1.5 : 2.5));
  if (st.gain < 0.001) st.gain = 0;
  st.layers = st.mode === 'chase' ? target.layers : { drums: false, bass: false, lead: false, stabs: false };
  st.muffle = st.mode === 'chase' && target.hide;
  return st;
}

export function chaseMusicOn(store = globalThis.localStorage) {
  try { return !store || store.getItem(MUSIC_KEY) !== '0'; } catch { return true; }
}
export function setChaseMusic(on, store = globalThis.localStorage) {
  try { store && store.setItem(MUSIC_KEY, on ? '1' : '0'); } catch { /* private mode */ }
}

const hz = (midi) => 440 * Math.pow(2, (midi - 69) / 12);
// D hijaz-flavoured minor: the step and a half gives it a local colour without copying anything
const SCALE = [0, 1, 4, 5, 7, 8, 10, 12, 13, 16];
const ROOTS = [0, 0, -4, -5];   // a bar each: i i VI V
const LEAD = [7, 5, 4, 5, 7, 8, 7, 5, 4, 1, 0, 1, 4, -1, 5, 4];   // a two-bar hook, in scale steps (-1: rest)

export function createChaseMusic(audio) {
  let s = null, st = null, nextT = 0, step = 0, enabled = chaseMusicOn(), chk = 1;
  function init() {
    const ctx = audio.ctx, dest = audio.musicOut || audio.out;
    if (!ctx || !dest) return false;
    const out = ctx.createGain(), lp = ctx.createBiquadFilter();
    out.gain.value = 0; lp.type = 'lowpass'; lp.frequency.value = 12000;
    out.connect(lp).connect(dest);
    const noise = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate), d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    s = { ctx, out, lp, noise };
    return true;
  }
  function env(g, t, a, peak, dur) { g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); }
  // the notes' filters are shared, one per setting (a new filter for every note was the costliest part of the music:
  // a filter does the same to a note before or after its volume envelope)
  const filters = new Map();
  function filt(type, freq) {
    freq = Math.round(freq / 25) * 25;
    const k = type + freq;
    let f = filters.get(k);
    if (!f) { f = s.ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.connect(s.out); filters.set(k, f); }
    return f;
  }
  function tone(t, f, dur, vol, type = 'sawtooth', cut = 2000, det = 0) {
    const { ctx } = s, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.value = f; o.detune.value = det;
    env(g, t, 0.004, vol, dur); o.connect(g).connect(filt('lowpass', cut)); o.start(t); o.stop(t + dur + 0.05);
  }
  function noiseHit(t, vol, dur, type, freq) {
    const { ctx } = s, src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = s.noise;
    env(g, t, 0.002, vol, dur); src.connect(g).connect(filt(type, freq)); src.start(t, Math.random() * 0.3); src.stop(t + dur + 0.05);
  }
  function kick(t, vol) {
    const { ctx, out } = s, o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
    env(g, t, 0.002, vol, 0.24); o.connect(g).connect(out); o.start(t); o.stop(t + 0.3);
  }
  // one 16th note of the track
  function play(t, i, sec, L, level) {
    const bar = Math.floor(i / 16) % 4, k = i % 16, root = 50 + ROOTS[bar];   // D3
    if (L.drums) {
      if (k % 4 === 0 || (level >= 3 && k === 10)) kick(t, 0.55);
      if (k === 4 || k === 12) noiseHit(t, 0.28, 0.12, 'bandpass', 1800);
      if (k % 2 === 0 || level >= 3) noiseHit(t, k % 4 === 2 ? 0.07 : 0.035, 0.035, 'highpass', 7000);
      if (level >= 2 && i % 64 === 60) for (let r = 0; r < 4; r++) noiseHit(t + r * sec, 0.12 + r * 0.04, 0.08, 'bandpass', 900 + r * 300);   // a fill
    }
    if (L.bass) {
      const n = k % 4 === 2 ? root + 12 : root;
      if (k % 2 === 0 || level >= 4) tone(t, hz(n - 12), sec * 0.9, 0.16, 'sawtooth', 420 + level * 60);
    }
    if (L.lead && k % 2 === 0) {
      const step = LEAD[(Math.floor(i / 2)) % LEAD.length];
      if (step >= 0) { const m = root + 12 + SCALE[step % SCALE.length]; tone(t, hz(m), sec * 1.7, 0.06, 'square', 2600); tone(t, hz(m), sec * 1.7, 0.03, 'sawtooth', 2000, 8); }
    }
  }
  // stabs land on the siren's high note (policeaudio.js switches every 0.6 s on the same clock)
  let stabT = 0;
  function stabs(now) {
    if (stabT < now) stabT = Math.ceil(now / 1.2) * 1.2;
    while (stabT < now + 0.25) { for (const m of [62, 65, 69]) tone(stabT, hz(m), 0.16, 0.045, 'sawtooth', 2400, (m % 3) * 6); stabT += 1.2; }
  }
  function stinger(kind) {
    const t = s.ctx.currentTime + 0.05;
    if (kind === 'escape') {
      [62, 66, 69, 74, 78].forEach((m, k) => tone(t + k * 0.09, hz(m), 0.5, 0.08, 'square', 3500));
      noiseHit(t + 0.45, 0.12, 0.9, 'highpass', 6000);
    } else {
      [62, 61, 58, 57].forEach((m, k) => tone(t + k * 0.16, hz(m), 0.32, 0.08, 'sawtooth', 1500));
      kick(t + 0.64, 0.8);
    }
  }
  function update(world, dt) {
    if ((chk -= dt) <= 0) { chk = 1; enabled = chaseMusicOn(); }   // (the settings menu writes the switch)
    if (!s && !init()) return;
    const now = s.ctx.currentTime, live = enabled && !audio.muted && s.ctx.state === 'running';
    const target = musicTarget(world);
    if (!live) target.on = false;
    st = stepMusic(st, target, world.events, dt);
    // (only when they change: a new automation event every frame piles up work for the sound thread)
    const g = Math.round(0.34 * st.gain * 200) / 200, mf = st.muffle ? 700 : 12000, duck = Math.round((1 - Math.min(1, st.gain) * 0.9) * 100) / 100;
    if (g !== s.lastGain) { s.lastGain = g; s.out.gain.setTargetAtTime(g, now, 0.08); }
    if (mf !== s.lastMf) { s.lastMf = mf; s.lp.frequency.setTargetAtTime(mf, now, 0.3); }
    // the car radio steps back while the chase plays
    if (duck !== s.lastDuck) { s.lastDuck = duck; audio.duckRadio?.(duck); }
    if (live && st.stinger) stinger(st.stinger);
    if (!live || st.mode !== 'chase') { nextT = 0; return; }
    const bpm = BPM[Math.max(1, Math.min(5, st.level))] + Math.round(target.close * 6);
    const sec = 60 / bpm / 4;
    if (nextT < now) { nextT = now + 0.05; }
    while (nextT < now + 0.2) { play(nextT, step, sec, st.layers, st.level); nextT += sec; step++; }
    if (st.layers.stabs) stabs(now);
  }
  return {
    update,
    get enabled() { return enabled; },
    set enabled(on) { enabled = !!on; setChaseMusic(enabled); },
    get state() { return st; },
  };
}
