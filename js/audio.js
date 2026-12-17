// All sound is made on the spot with WebAudio: no sound files.
import { createCarSound } from './carsound.js';
import { createRadio } from './radio.js';
export function createAudio() {
  let echo = null;
  const rate = {};
  let ctx = null, master = null, noise = null, engine = null, siren = null, muted = false, car = null, radio = null, radioOut = null, radioDuck = null;
  const vol = { sfx: 1, music: 1 };   // set from the settings menu (ui/menu.js)

  const LOUD = matchMedia('(pointer: coarse)').matches ? 1 : 0.5;   // a phone's little speaker needs more
  // iPhones treat web sound like a ringtone: the silent switch turns it off. Saying "this is playback" (like a video) keeps it on.
  function playback() {
    try { if (navigator.audioSession) { navigator.audioSession.type = 'playback'; return; } } catch { /* older iOS */ }
    if (!/iP(hone|ad|od)/.test(navigator.userAgent)) return;
    // older iOS: a silent looping clip has the same effect
    const n = 4000, b = new Uint8Array(44 + n).fill(128), d = new DataView(b.buffer);
    [[0, 'RIFF'], [8, 'WAVE'], [12, 'fmt '], [36, 'data']].forEach(([o, s]) => { for (let i = 0; i < 4; i++) b[o + i] = s.charCodeAt(i); });
    d.setUint32(4, 36 + n, true); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true);
    d.setUint32(24, 8000, true); d.setUint32(28, 8000, true); d.setUint16(32, 1, true); d.setUint16(34, 8, true); d.setUint32(40, n, true);
    const el = new Audio(URL.createObjectURL(new Blob([b], { type: 'audio/wav' })));
    el.loop = true; el.play().catch(() => {});
  }
  // a phone may stop the sound (a call, another app, a locked screen) and only lets a touch start it again
  for (const ev of ['pointerup', 'touchend', 'keydown']) addEventListener(ev, () => { if (ctx && ctx.state !== 'running' && !document.hidden) ctx.resume?.().catch(() => {}); }, true);

  function unlock() {
    if (ctx) { ctx.resume?.(); return; }
    playback();
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    ctx.resume?.();
    const limit = ctx.createDynamicsCompressor();   // louder, without crackling when a lot happens at once
    limit.connect(ctx.destination);
    master = ctx.createGain();
    master.gain.value = LOUD * vol.sfx;
    master.connect(limit);
    const len = ctx.sampleRate;
    noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    engine = { osc: ctx.createOscillator(), gain: ctx.createGain(), lp: ctx.createBiquadFilter() };
    engine.osc.type = 'sawtooth'; engine.lp.type = 'lowpass'; engine.lp.frequency.value = 420; engine.gain.gain.value = 0;
    engine.osc.connect(engine.lp).connect(engine.gain).connect(master);
    engine.osc.start();

    siren = { osc: ctx.createOscillator(), gain: ctx.createGain(), lfo: ctx.createOscillator(), depth: ctx.createGain() };
    // a soft, far-away wail: a rounded tone through a filter, not a harsh buzz in your ear
    siren.osc.type = 'triangle'; siren.osc.frequency.value = 640; siren.gain.gain.value = 0;
    siren.lfo.frequency.value = 0.45; siren.depth.gain.value = 130;
    siren.lp = ctx.createBiquadFilter(); siren.lp.type = 'lowpass'; siren.lp.frequency.value = 1100;
    siren.lfo.connect(siren.depth).connect(siren.osc.frequency);
    siren.osc.connect(siren.lp).connect(siren.gain).connect(master);
    siren.osc.start(); siren.lfo.start();
    car = createCarSound(ctx, master, noise);
    // the street echo: gunshots bounce off the buildings (a short feedback delay, darker each time)
    echo = { inp: ctx.createGain(), d: ctx.createDelay(1), fb: ctx.createGain(), lp: ctx.createBiquadFilter() };
    echo.inp.gain.value = 0.35; echo.d.delayTime.value = 0.17; echo.fb.gain.value = 0.38; echo.lp.type = 'lowpass'; echo.lp.frequency.value = 1500;
    echo.inp.connect(echo.d); echo.d.connect(echo.lp); echo.lp.connect(echo.fb); echo.fb.connect(echo.d); echo.lp.connect(master);
    radioOut = ctx.createGain(); radioOut.gain.value = LOUD * vol.music; radioOut.connect(limit);   // the radio's own volume (settings menu)
    radioDuck = ctx.createGain(); radioDuck.connect(radioOut);   // the chase music (chasemusic.js) turns the radio down while it plays
    radio = createRadio(ctx, radioDuck, noise);
  }

  // the noise filters are shared, one per setting (a filter does the same to a sound before or after its volume
  // envelope, and making a new one for every bang was the costliest part of a gunfight's sound)
  const filters = new Map();
  function filt(type, freq, q, echoToo) {
    freq = Math.round(freq / 25) * 25;   // (random pitches share a few dozen filters)
    const k = type + freq + '|' + q + (echoToo ? 'e' : '');
    let f = filters.get(k);
    if (!f) { f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; f.connect(master); if (echoToo && echo) f.connect(echo.inp); filters.set(k, f); }
    return f;
  }
  function burst(vol, dur, type, freq, q = 1, delay = 0) {
    if (vol < 0.005) return;
    const src = ctx.createBufferSource(), g = ctx.createGain(), t = ctx.currentTime + delay;
    src.buffer = noise; src.loop = true;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(g).connect(filt(type, freq, q, false));
    src.start(t, Math.random()); src.stop(t + dur + 0.02);
  }
  function tone(vol, dur, f0, f1, type = 'sine', delay = 0) {
    const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + delay;
    o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(master);
    o.start(t); o.stop(t + dur + 0.02);
  }

  // gun sounds: a noise crack and a tonal thump that also feed the street echo
  function gburst(vol, dur, type, freq, q = 1, delay = 0) {
    if (vol < 0.005) return;
    const src = ctx.createBufferSource(), g = ctx.createGain(), t = ctx.currentTime + delay;
    src.buffer = noise; src.loop = true;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(g).connect(filt(type, freq, q, true));
    src.start(t, Math.random()); src.stop(t + dur + 0.02);
  }
  function gtone(vol, dur, f0, f1, type = 'sine', delay = 0) {
    const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + delay;
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(master); if (echo) g.connect(echo.inp);
    o.start(t); o.stop(t + dur + 0.02);
  }
  const GUN = {
    // crack (bright noise), body (low noise), thump (pitch drop), and a mechanical click
    // (gunplay: every gun also has a low sine thump under it, felt more than heard)
    pistol: () => { gburst(0.75, 0.07, 'highpass', 1800); gburst(0.7, 0.16, 'lowpass', 900, 0.8); gtone(0.6, 0.11, 230, 55, 'square'); tone(0.55, 0.14, 110, 40); burst(0.1, 0.02, 'bandpass', 4200, 4, 0.05); },
    smg: () => { gburst(0.55, 0.05, 'highpass', 2400); gburst(0.4, 0.08, 'lowpass', 1300); gtone(0.35, 0.06, 320, 90, 'square'); tone(0.3, 0.07, 120, 50); },
    rifle: () => { gburst(0.8, 0.06, 'highpass', 2200); gburst(0.65, 0.18, 'lowpass', 1100, 0.9); gtone(0.5, 0.1, 280, 60, 'square'); tone(0.5, 0.12, 100, 38); burst(0.12, 0.02, 'bandpass', 5200, 5, 0.03); },
    minigun: () => { gburst(0.4, 0.04, 'highpass', 2000); gtone(0.3, 0.05, 260, 80, 'sawtooth'); tone(0.25, 0.05, 95, 45); tone(0.05, 0.05, 900 + Math.random() * 60, 880, 'sawtooth'); },
    shotgun: () => { gburst(1.0, 0.09, 'highpass', 1200); gburst(1.2, 0.35, 'lowpass', 700, 0.7); gtone(0.9, 0.22, 140, 38, 'square'); burst(0.2, 0.05, 'bandpass', 1800, 3, 0.4); burst(0.25, 0.05, 'bandpass', 900, 3, 0.52); },
  };

  // `dist` = how far away it happened, in metres
  function play(type, dist = 0, ev = null) {
    if (!ctx || muted || ctx.state !== 'running') return;
    const v = Math.max(0, 1 - dist / 90) ** 2;
    if (v < 0.02) return;
    // many little bumps at once (a blast scattering a café): a few of them are enough
    if (type === 'thunk' || type === 'impact' || type === 'furnbreak') { const k = type + 'T'; if (ctx.currentTime - (rate[k] || 0) < (type === 'thunk' ? 0.06 : 0.03)) return; rate[k] = ctx.currentTime; }
    switch (type) {
      case 'explosion':
        // a crack, a deep boom, and a long low rumble with debris rattling down
        burst(0.9 * v, 0.12, 'highpass', 900); burst(1.3 * v, 1.1, 'lowpass', 420); tone(1.1 * v, 0.8, 95, 28);
        tone(0.55 * v, 1.8, 48, 22, 'sine', 0.05); burst(0.45 * v, 2.2, 'lowpass', 140, 0.5);
        burst(0.12 * v, 0.5, 'bandpass', 2600, 3, 0.35);
        break;
      case 'shot': if (ev && ev.mine && GUN[ev.w]) GUN[ev.w](); else { burst(0.5 * v, 0.09, 'highpass', 1400); tone(0.3 * v, 0.07, 500, 120, 'square'); } break;
      case 'copshot': gburst(0.45 * v, 0.06, 'highpass', 1500); gburst(0.4 * v, 0.14, 'lowpass', 800); gtone(0.3 * v, 0.09, 200, 60, 'square'); tone(0.2 * v, 0.1, 100, 45); break;
      // gunplay: the minigun winding up, an empty gun swapped for the next, an enemy grenade's beep, a kill's thud
      case 'spinup': tone(0.16, 0.6, 180, 900, 'sawtooth'); burst(0.08, 0.6, 'bandpass', 1400, 2); break;
      case 'gunempty': burst(0.25, 0.03, 'bandpass', 3000, 5); tone(0.15, 0.06, 700, 500, 'square', 0.12); break;
      case 'enemynade': tone(0.12 * v, 0.05, 1300, 1100, 'triangle'); break;
      case 'nadebeep': tone(0.3 * Math.max(0.4, v), 0.07, 2300, 2300, 'square'); break;
      case 'whiz': tone(0.12, 0.12, 2400, 900, 'sine'); burst(0.08, 0.1, 'bandpass', 3000, 2); break;   // a bullet flying past your ear
      case 'reload': burst(0.25, 0.04, 'bandpass', 2500, 3); burst(0.2, 0.05, 'bandpass', 1500, 3, 0.18); break;
      case 'reloaded': burst(0.3, 0.04, 'bandpass', 2000, 4); tone(0.12, 0.04, 900, 600, 'square', 0.06); break;
      case 'headshot': tone(0.25, 0.08, 1500, 1300, 'triangle'); tone(0.15, 0.12, 2200, 2000, 'triangle', 0.05); break;
      // feel builder: a tick for each hit you land, a deeper double knock for a kill, little rewards while driving
      case 'hitped': if (ev && ev.kill) { tone(0.22, 0.07, 520, 380, 'square'); tone(0.18, 0.09, 780, 520, 'square', 0.06); tone(0.4, 0.2, 90, 35); } else tone(0.12, 0.03, 1900, 1700, 'square'); break;
      case 'nearmiss': tone(0.14, 0.07, 1180 + Math.min(4, (ev && ev.chain) || 1) * 160, 1500 + Math.min(4, (ev && ev.chain) || 1) * 160, 'triangle'); break;
      case 'driftdone': if (ev && ev.turbo) { burst(0.25, 0.35, 'bandpass', 1400, 1.2); tone(0.16, 0.3, 300, 900, 'sawtooth'); } break;
      case 'lastenemy': tone(0.3, 0.6, 220, 110, 'sine'); break;
      case 'speedcam': burst(0.3, 0.05, 'highpass', 3000); tone(0.12, 0.25, 1400, 1400, 'sine', 0.05); break;
      case 'stunt': tone(0.2, 0.12, 660, 660, 'triangle'); tone(0.2, 0.18, 990, 990, 'triangle', 0.1); break;
      case 'bullethit': if (dist < 70) { tone(0.25 * v, 0.06, 180, 70); burst(0.18 * v, 0.05, 'lowpass', 900); } break;
      case 'impact': {
        if (dist > 45) break;
        const m = ev && ev.mat, k = v * 0.8;
        if (m === 'metal') { tone(0.18 * k, 0.12 + Math.random() * 0.1, 1800 + Math.random() * 1800, 1200 + Math.random() * 800, 'sine'); burst(0.12 * k, 0.04, 'highpass', 3000); }   // ricochet ping
        else if (m === 'water') burst(0.25 * k, 0.25, 'bandpass', 1200, 0.8);
        else if (m === 'glass') for (let i = 0; i < 3; i++) tone(0.06 * k, 0.07, 3000 + Math.random() * 2500, 2200, 'triangle', Math.random() * 0.08);
        else if (m === 'wood') { tone(0.2 * k, 0.06, 400, 200, 'triangle'); burst(0.12 * k, 0.05, 'bandpass', 900, 2); }
        else burst(0.18 * k, 0.06, 'bandpass', 1400 + Math.random() * 600, 1.5);
        break;
      }
      case 'tyre': burst(0.6 * v, 0.06, 'lowpass', 700); burst(0.25 * v, 0.9, 'highpass', 3500); break;   // pop, then the air hissing out
      case 'leak': burst(0.12 * v, 0.4, 'bandpass', 600, 3); break;
      case 'hiss': burst(0.16 * v, 0.7, 'highpass', 2200, 0.5); burst(0.1 * v, 0.7, 'lowpass', 300); break;      // the water column
      case 'geyser': burst(0.6 * v, 0.3, 'lowpass', 500); tone(0.4 * v, 0.15, 700, 200, 'square'); burst(0.3 * v, 1.2, 'highpass', 2000); break;
      case 'fuelfire': burst(0.35 * v, 0.5, 'lowpass', 500); break;
      case 'squash': burst(0.3 * v, 0.12, 'lowpass', 600); tone(0.2 * v, 0.1, 160, 60); break;
      case 'furnbreak': {
        const snd = ev && ev.snd;
        if (snd === 'clang') { for (const f of [310, 470, 620]) tone(0.16 * v, 1.1, f, f * 0.98, 'triangle'); burst(0.35 * v, 0.2, 'bandpass', 900, 1); }   // a metal pole going down
        else if (snd === 'shatter') { burst(0.5 * v, 0.3, 'highpass', 2500); for (let i = 0; i < 10; i++) tone(0.07 * v, 0.08, 2500 + Math.random() * 3500, 1800, 'triangle', Math.random() * 0.45); }
        else if (snd === 'wood') { tone(0.4 * v, 0.12, 180, 70, 'triangle'); burst(0.35 * v, 0.15, 'bandpass', 700, 1.2); burst(0.2 * v, 0.08, 'bandpass', 1600, 2, 0.08); }
        else { for (let i = 0; i < 4; i++) { burst(0.16 * v, 0.05, 'bandpass', 900 + Math.random() * 1800, 3, i * 0.06); tone(0.08 * v, 0.05, 500 + Math.random() * 500, 250, 'square', i * 0.06); } }   // clatter
        break;
      }
      case 'furnglass': burst(0.45 * v, 0.25, 'highpass', 2600); for (let i = 0; i < 8; i++) tone(0.07 * v, 0.08, 2600 + Math.random() * 3200, 1900, 'triangle', Math.random() * 0.35); break;
      case 'thunk': {
        const m = ev && ev.mat, k = Math.min(1, ((ev && ev.hard) || 4) / 10) * v;
        if (m === 'metal') tone(0.14 * k, 0.25, 500 + Math.random() * 300, 420, 'triangle');
        else if (m === 'glass') tone(0.06 * k, 0.06, 3200 + Math.random() * 2000, 2400, 'triangle');
        else if (m === 'fruit') tone(0.15 * k, 0.07, 150, 80);
        else { tone(0.15 * k, 0.07, 220, 110); burst(0.08 * k, 0.04, 'bandpass', 1000, 2); }
        break;
      }
      case 'punch': tone(0.6 * v, 0.09, 170, 50); burst(0.35 * v, 0.06, 'lowpass', 1100); burst(0.15 * v, 0.03, 'highpass', 2500); break;
      case 'whack': tone(0.85 * v, 0.16, 140, 38); burst(0.55 * v, 0.12, 'lowpass', 800); burst(0.3 * v, 0.05, 'bandpass', 1800, 1.5); tone(0.3 * v, 0.06, 900, 300, 'square'); break;
      case 'thud': tone(0.45 * v, 0.14, 90, 35); burst(0.3 * v, 0.12, 'lowpass', 300); break;
      case 'tackle': tone(0.6 * v, 0.2, 110, 35); burst(0.5 * v, 0.2, 'lowpass', 500); break;
      case 'crackle': for (let i = 0; i < 3; i++) burst(0.09 * v * Math.random(), 0.03 + Math.random() * 0.04, 'bandpass', 1500 + Math.random() * 2500, 4, Math.random() * 0.3); burst(0.12 * v, 0.35, 'lowpass', 600); break;
      case 'matkot': tone(0.18 * v, 0.04, 1300, 900, 'square'); break;
      case 'swing': burst(0.12 * v, 0.1, 'bandpass', 1800, 2); break;
      case 'hit': tone(0.6 * v, 0.12, 140, 45); burst(0.3 * v, 0.1, 'lowpass', 700); break;
      case 'crash': {
        // harder hits: louder, deeper crunch, and glass when it is a real smash
        const k = Math.min(1.6, Math.max(0.5, ((ev && ev.hard) || 10) / 14));
        burst(0.6 * v * k, 0.2 + 0.15 * k, 'bandpass', 1100 - k * 300, 0.7); tone(0.45 * v * k, 0.15 + 0.1 * k, 170, 40);
        burst(0.25 * v * k, 0.35, 'lowpass', 300, 0.6);
        if (k > 1.1) for (let i = 0; i < 4; i++) tone(0.05 * v, 0.06, 2500 + Math.random() * 2500, 1800, 'triangle', 0.05 + Math.random() * 0.25);
        break;
      }
      case 'honk': {
        // somebody else leaning on their horn, often twice
        if (ev && ev.kind === 3) {   // a bicycle or scooter bell
          tone(0.1 * v, 0.25, 2100, 2100, 'triangle'); tone(0.08 * v, 0.3, 2600, 2600, 'triangle', 0.12);
          break;
        }
        const f = [[392, 494], [349, 440], [440, 554]][((ev && ev.kind) || 0) % 3], big = ev && ev.big ? 0.6 : 1;
        const n = ev && ev.angry ? 2 : 1;
        for (let i = 0; i < n; i++) { tone(0.12 * v, 0.22, f[0] * big, f[0] * big, 'square', i * 0.3); tone(0.1 * v, 0.22, f[1] * big, f[1] * big, 'square', i * 0.3); }
        break;
      }
      case 'bumperoff': burst(0.4 * v, 0.3, 'bandpass', 600, 0.8); tone(0.3 * v, 0.2, 120, 60); break;
      case 'glass': for (let i = 0; i < 5; i++) tone(0.06 * v, 0.07, 2800 + Math.random() * 3000, 2000, 'triangle', Math.random() * 0.2); break;
      case 'redlight': if (ev && ev.cop) tone(0.15, 0.2, 880, 660, 'square'); break;
      case 'die': tone(0.25 * v, 0.25, 420, 140, 'triangle'); break;
      case 'hurt': tone(0.35, 0.12, 260, 120, 'square'); break;
      case 'pickup': tone(0.25, 0.08, 660, 660, 'square'); tone(0.25, 0.1, 990, 990, 'square', 0.08); break;
      case 'door': burst(0.25 * v, 0.07, 'lowpass', 500); break;
      case 'rocket': burst(0.5, 0.5, 'bandpass', 700, 0.8); tone(0.3, 0.4, 300, 90, 'sawtooth'); break;
      case 'shotgun': GUN.shotgun(); break;
      case 'flame': burst(0.12, 0.12, 'bandpass', 500, 0.6); break;
      case 'rotor': burst(0.22 * v, 0.07, 'lowpass', 260); break;
      case 'helidown': tone(0.6, 1.4, 500, 40, 'sawtooth'); burst(1.2, 1.5, 'lowpass', 400); break;
      case 'missionDone': tone(0.3, 0.12, 523, 523, 'square'); tone(0.3, 0.12, 659, 659, 'square', 0.12); tone(0.3, 0.25, 784, 784, 'square', 0.24); break;
      case 'missionStart': tone(0.2, 0.1, 440, 660, 'square'); break;
      case 'missionFail': tone(0.3, 0.4, 300, 120, 'sawtooth'); break;
      case 'jump': tone(0.12, 0.08, 200, 380, 'triangle'); break;
      case 'throw': burst(0.15, 0.15, 'bandpass', 1200, 2); break;
      case 'fire': burst(0.3 * v, 0.4, 'lowpass', 900); break;
      case 'wasted': case 'busted': tone(0.4, 0.9, 300, 60, 'sawtooth'); break;
      case 'runover': tone(0.7 * v, 0.16, 110, 40); burst(0.45 * v, 0.12, 'lowpass', 500); break;
      case 'land': tone(0.6 * v, 0.2, 90, 35); burst(0.5 * v, 0.18, 'lowpass', 380); break;
      case 'curb': tone(0.35 * v, 0.08, 140, 60); burst(0.2 * v, 0.06, 'lowpass', 700); break;
      case 'bump': tone(0.4 * v, 0.1, 120, 50); break;
      case 'skid': if (dist > 1) burst(0.07 * v, 0.16, 'bandpass', 1600 + Math.random() * 400, 6); break;   // your own tyres screech in carsound.js
      case 'scrape': burst(0.18 * v, 0.1, 'highpass', 2500); break;
      // Israeli extras (sim/israel.js, sim/jobs.js)
      case 'buy': case 'fareOut': tone(0.22, 0.07, 1318, 1318, 'square'); tone(0.22, 0.18, 1760, 1760, 'square', 0.07); burst(0.08, 0.15, 'highpass', 5000, 1, 0.05); break;
      case 'noMoney': case 'full': tone(0.2, 0.18, 220, 180, 'square'); break;
      case 'garage': burst(0.3, 0.9, 'highpass', 3500); for (let i = 0; i < 5; i++) burst(0.25, 0.04, 'bandpass', 2200, 4, 0.9 + i * 0.09); tone(0.2, 0.12, 660, 660, 'triangle', 1.4); tone(0.2, 0.2, 880, 880, 'triangle', 1.52); break;
      case 'fareIn': tone(0.22, 0.25, 988, 988, 'sine'); tone(0.22, 0.4, 784, 784, 'sine', 0.22); break;
      case 'fareLost': tone(0.25, 0.3, 400, 200, 'sawtooth'); break;
      case 'jobStart': tone(0.2, 0.1, 523, 523, 'triangle'); tone(0.2, 0.1, 784, 784, 'triangle', 0.1); break;
      case 'jobEnd': tone(0.25, 0.15, 784, 784, 'triangle'); tone(0.25, 0.15, 659, 659, 'triangle', 0.15); tone(0.25, 0.3, 523, 523, 'triangle', 0.3); break;
      case 'gymStart': burst(0.1, 0.1, 'lowpass', 600); break;
      case 'gymDone': tone(0.2, 0.1, 440, 440, 'square'); tone(0.2, 0.2, 660, 660, 'square', 0.1); break;
      case 'dum': tone(0.5 * v, 0.25, 110, 60); burst(0.1 * v, 0.05, 'lowpass', 400); break;      // the deep hit of a hand drum
      case 'tek': burst(0.22 * v, 0.05, 'bandpass', 3200, 3); tone(0.1 * v, 0.04, 700, 500, 'triangle'); break;
      case 'barkick': tone(0.45 * v, 0.16, 120, 45); break;                                           // beach-bar music through the wall
      case 'barhat': burst(0.07 * v, 0.04, 'highpass', 7000); tone(0.05 * v, 0.18, 330 * (1 + (Math.random() < 0.5 ? 0 : 0.5)), 330, 'triangle'); break;
      case 'kick': tone(0.3 * v, 0.06, 180, 90); burst(0.18 * v, 0.04, 'bandpass', 1200, 1.5); break;
      case 'volley': tone(0.3 * v, 0.07, 240, 120); burst(0.15 * v, 0.05, 'lowpass', 900); break;
      case 'megaphone': for (let i = 0; i < 6; i++) tone(0.06 * v, 0.12, 300 + Math.random() * 250, 280 + Math.random() * 200, 'square', i * 0.13); break;   // a voice through a loudspeaker
      case 'kioskIn': case 'kioskOut': tone(0.18, 0.25, 1568, 1568, 'sine'); tone(0.15, 0.4, 1175, 1175, 'sine', 0.18); break;   // the shop-door bell
      case 'mess': for (let i = 0; i < 6; i++) { burst(0.2, 0.06, 'bandpass', 1500 + Math.random() * 3000, 3, i * 0.07); tone(0.12, 0.05, 300 + Math.random() * 400, 120, 'square', i * 0.07); } break;
      case 'lotto': tone(0.15, 0.06, 880, 880, 'square'); tone(0.15, 0.06, 988, 988, 'square', 0.08); tone(0.2, 0.2, 1318, 1318, 'square', 0.16); break;
      case 'paper': burst(0.15, 0.2, 'bandpass', 4000, 2); break;
      case 'escaped': tone(0.25, 0.12, 392, 392, 'triangle'); tone(0.25, 0.12, 523, 523, 'triangle', 0.13); tone(0.25, 0.3, 659, 659, 'triangle', 0.26); break;
    }
  }

  // called every frame: engine hum when driving, siren while the police are after you
  function ambient(speed, driving, chased) {
    if (!ctx) return;
    const t = ctx.currentTime, on = !muted && ctx.state === 'running';
    // (the old hum is silent: the engine lives in carsound.js now; set once, not every frame)
    if (!engine.quiet) { engine.quiet = true; engine.gain.gain.setTargetAtTime(0, t, 0.1); }
    const sv = on && chased ? 0.016 : 0;
    if (sv !== siren.was) { siren.was = sv; siren.gain.gain.setTargetAtTime(sv, t, 0.6); }
  }

  // a hidden tab must go quiet: nothing else would turn the engine hum and siren off
  document.addEventListener('visibilitychange', () => {
    if (!ctx) return;
    if (document.hidden) ctx.suspend?.(); else ctx.resume?.();
  });

  // every frame: your vehicle's engine, tyres and horn, and the radio (only while you are in a vehicle)
  function vehicle(v, throttle) {
    if (!ctx) return;
    const on = !muted && ctx.state === 'running';
    car.update(v, throttle, on);
    radio.update(on && !!v && !v.dead);
  }
  const nextStation = () => (radio ? radio.next() : '📻 Tap the screen first');

  // volumes from the settings menu (0..1); ctx/out let the progress UI play its own short jingles
  function setVolume(sfx, music) {
    vol.sfx = sfx; vol.music = music;
    if (master) master.gain.setTargetAtTime(LOUD * sfx, ctx.currentTime, 0.05);
    if (radioOut) radioOut.gain.setTargetAtTime(LOUD * music, ctx.currentTime, 0.05);
  }
  return { unlock, play, ambient, vehicle, nextStation, setVolume, toggleMute: () => (muted = !muted), get muted() { return muted; }, get ctx() { return ctx; }, get out() { return master; },
    get musicOut() { return radioOut; }, duckRadio: (k) => { if (radioDuck) radioDuck.gain.setTargetAtTime(k, ctx.currentTime, 0.3); } };
}
