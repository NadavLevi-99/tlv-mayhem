// All sound is made on the spot with WebAudio: no sound files.
import { createCarSound } from './carsound.js';
import { createRadio } from './radio.js';
export function createAudio() {
  let ctx = null, master = null, noise = null, engine = null, siren = null, muted = false, car = null, radio = null, radioOut = null;
  const vol = { sfx: 1, music: 1 };   // set from the settings menu (ui/menu.js)

  function unlock() {
    if (ctx) { ctx.resume?.(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.5 * vol.sfx;
    master.connect(ctx.destination);
    const len = ctx.sampleRate;
    noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    engine = { osc: ctx.createOscillator(), gain: ctx.createGain(), lp: ctx.createBiquadFilter() };
    engine.osc.type = 'sawtooth'; engine.lp.type = 'lowpass'; engine.lp.frequency.value = 420; engine.gain.gain.value = 0;
    engine.osc.connect(engine.lp).connect(engine.gain).connect(master);
    engine.osc.start();

    siren = { osc: ctx.createOscillator(), gain: ctx.createGain(), lfo: ctx.createOscillator(), depth: ctx.createGain() };
    siren.osc.type = 'square'; siren.osc.frequency.value = 760; siren.gain.gain.value = 0;
    siren.lfo.frequency.value = 0.7; siren.depth.gain.value = 180;
    siren.lfo.connect(siren.depth).connect(siren.osc.frequency);
    siren.osc.connect(siren.gain).connect(master);
    siren.osc.start(); siren.lfo.start();
    car = createCarSound(ctx, master, noise);
    radioOut = ctx.createGain(); radioOut.gain.value = 0.5 * vol.music; radioOut.connect(ctx.destination);   // the radio's own volume (settings menu)
    radio = createRadio(ctx, radioOut, noise);
  }

  function burst(vol, dur, type, freq, q = 1, delay = 0) {
    if (vol < 0.005) return;
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), t = ctx.currentTime + delay;
    src.buffer = noise; src.loop = true;
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(master);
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

  // `dist` = how far away it happened, in metres
  function play(type, dist = 0, ev = null) {
    if (!ctx || muted || ctx.state !== 'running') return;
    const v = Math.max(0, 1 - dist / 90) ** 2;
    if (v < 0.02) return;
    switch (type) {
      case 'explosion':
        // a crack, a deep boom, and a long low rumble with debris rattling down
        burst(0.9 * v, 0.12, 'highpass', 900); burst(1.3 * v, 1.1, 'lowpass', 420); tone(1.1 * v, 0.8, 95, 28);
        tone(0.55 * v, 1.8, 48, 22, 'sine', 0.05); burst(0.45 * v, 2.2, 'lowpass', 140, 0.5);
        burst(0.12 * v, 0.5, 'bandpass', 2600, 3, 0.35);
        break;
      case 'shot': burst(0.5 * v, 0.09, 'highpass', 1400); tone(0.3 * v, 0.07, 500, 120, 'square'); break;
      case 'copshot': burst(0.35 * v, 0.09, 'highpass', 1000); break;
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
        const f = [[392, 494], [349, 440], [440, 554]][(ev && ev.kind) || 0], big = ev && ev.big ? 0.6 : 1;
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
      case 'shotgun': burst(0.8, 0.22, 'lowpass', 1200); tone(0.4, 0.12, 220, 60, 'square'); break;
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
    engine.osc.frequency.setTargetAtTime(48 + Math.abs(speed) * 5.5, t, 0.08);
    engine.gain.gain.setTargetAtTime(0, t, 0.1);   // (the engine lives in carsound.js now)
    siren.gain.gain.setTargetAtTime(on && chased ? 0.035 : 0, t, 0.3);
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
    if (master) master.gain.setTargetAtTime(0.5 * sfx, ctx.currentTime, 0.05);
    if (radioOut) radioOut.gain.setTargetAtTime(0.5 * music, ctx.currentTime, 0.05);
  }
  return { unlock, play, ambient, vehicle, nextStation, setVolume, toggleMute: () => (muted = !muted), get muted() { return muted; }, get ctx() { return ctx; }, get out() { return master; } };
}
