// The car radio: four made-up stations, all music made on the spot with WebAudio (no recordings).
// Each station writes its own little song from a seed: phrases repeat (A A B B ...) so it sounds like music.
const rngOf = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const hz = (midi) => 440 * Math.pow(2, (midi - 69) / 12);

export const STATIONS = [
  { name: 'Radio Yalla 99.5 · רדיו יאללה', kind: 'mizrahi', bpm: 104 },
  { name: 'Sababa FM 102.4 · סבבה', kind: 'pop', bpm: 120 },
  { name: "Tachles Trance 104.6 · תכל'ס", kind: 'trance', bpm: 138 },
  { name: 'Kol HaRechov 88.0 · קול הרחוב (news & talk)', kind: 'talk', bpm: 100 },
];

export function createRadio(ctx, master, noise) {
  const out = ctx.createGain();
  out.gain.value = 0;
  // a car speaker: no deep bass, no sparkle
  const hp = ctx.createBiquadFilter(), lp = ctx.createBiquadFilter();
  hp.type = 'highpass'; hp.frequency.value = 70; lp.type = 'lowpass'; lp.frequency.value = 6000;
  out.connect(hp).connect(lp).connect(master);
  let station = 0, on = true, step = 0, nextT = 0, startT = 0, talkT = 0, pipsT = 0;

  // ---- instruments: each note makes a few short-lived nodes ----
  function env(g, t, a, peak, dur) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  }
  // (one shared filter per setting instead of a new one for every note: the same sound, much less work)
  const filters = new Map();
  function filt(type, freq, q = 1) {
    freq = Math.round(freq / 25) * 25;
    const k = type + freq + '|' + q;
    let f = filters.get(k);
    if (!f) { f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; f.connect(out); filters.set(k, f); }
    return f;
  }
  function note(t, f, dur, vol, type = 'triangle', cut = 3000, detune = 0) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.value = f; o.detune.value = detune;
    env(g, t, 0.005, vol, dur);
    o.connect(g).connect(filt('lowpass', cut));
    o.start(t); o.stop(t + dur + 0.05);
  }
  function hit(t, vol, dur, type, freq, q = 1) {
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = noise;
    env(g, t, 0.002, vol, dur);
    src.connect(g).connect(filt(type, freq, q));
    src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.05);
  }
  function kick(t, vol = 0.9) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    env(g, t, 0.002, vol, 0.22);
    o.connect(g).connect(out); o.start(t); o.stop(t + 0.3);
  }
  // the darbuka: a deep "doum" in the middle of the skin, a sharp "tek" at the edge
  function doum(t, vol = 0.7) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(115, t); o.frequency.exponentialRampToValueAtTime(70, t + 0.15);
    env(g, t, 0.002, vol, 0.28);
    o.connect(g).connect(out); o.start(t); o.stop(t + 0.35);
  }
  const tek = (t, vol = 0.35) => { hit(t, vol, 0.06, 'bandpass', 3200, 2.5); note(t, 620, 0.04, vol * 0.4, 'sine'); };

  // ---- the songs ----
  const HIJAZ = [0, 1, 4, 5, 7, 8, 10, 12, 13, 16];   // the hijaz flavour: the step and a half
  const MAJ_PENTA = [0, 2, 4, 7, 9, 12, 14, 16];
  const phraseSeed = (bar, len, salt) => {
    // A A B B A A C C ...: the same phrase twice, the A comes back
    const n = Math.floor(bar / len), part = Math.floor(n / 2) % 4;
    return (part === 2 ? 0 : part) * 7919 + salt + Math.floor(n / 8) * 104729;
  };

  function mizrahi(t, s, sec) {
    const bar = Math.floor(s / 16), i = s % 16;
    // maqsum rhythm: doum tek . tek doum . tek .
    if (i === 0 || i === 8) doum(t);
    if (i === 2 || i === 6 || i === 12) tek(t);
    if (i % 2 === 1 && rngOf(s * 31)() < 0.35) tek(t, 0.12);   // little ghost taps
    if (i === 0 && bar % 2 === 0) note(t, hz(38), sec * 30, 0.16, 'sawtooth', 500);   // the drone
    if (i % 4 === 0) note(t, hz(50 + (i === 8 ? 7 : 0)), sec * 3, 0.12, 'triangle', 900);   // bass on the beat
    // the melody, on a plucked "oud": stepwise walks round the hijaz scale, with trills
    const r = rngOf(phraseSeed(bar, 2, 11) * 64 + (bar % 2) * 16 + i);
    const pr = rngOf(phraseSeed(bar, 2, 11));
    if (r() < (i % 2 === 0 ? 0.7 : 0.25)) {
      let deg = Math.floor(pr() * 5) + Math.floor(Math.sin((bar % 2) * 3 + i * 0.7 + pr() * 6) * 2.5 + 2.5);
      deg = Math.max(0, Math.min(HIJAZ.length - 1, deg));
      const f = hz(62 + HIJAZ[deg]);
      note(t, f, sec * 2.5, 0.16, 'sawtooth', 2200);
      note(t, f * 2, sec * 1.2, 0.05, 'triangle', 4000);   // a qanun shimmer an octave up
      if (r() < 0.2) note(t + sec * 0.5, hz(62 + HIJAZ[Math.min(HIJAZ.length - 1, deg + 1)]), sec * 0.5, 0.1, 'sawtooth', 2200);
    }
    if (i === 14 && bar % 4 === 3) { doum(t, 0.5); tek(t + sec * 0.5, 0.3); }   // a fill
  }

  const POP = [[0, 4, 7], [7, 11, 14], [9, 12, 16], [5, 9, 12]];   // I V vi IV
  function pop(t, s, sec) {
    const bar = Math.floor(s / 16), i = s % 16, ch = POP[bar % 4], key = 52;
    if (i % 4 === 0) kick(t, 0.8);
    if (i === 4 || i === 12) hit(t, 0.4, 0.15, 'bandpass', 1800, 0.8);   // clap
    if (i % 2 === 0) hit(t, i % 4 === 2 ? 0.12 : 0.06, 0.04, 'highpass', 7000);
    if (i % 2 === 0) note(t, hz(key - 12 + ch[0]), sec * 1.6, 0.2, 'triangle', 700);   // bass
    if (i % 4 === 2) for (const n of ch) note(t, hz(key + 12 + n), sec * 1.5, 0.045, 'square', 2400);   // offbeat stabs
    // a sing-along tune
    const pr = rngOf(phraseSeed(bar, 2, 23)), r = rngOf(phraseSeed(bar, 2, 23) * 97 + (bar % 2) * 16 + i);
    if (i % 2 === 0 && r() < 0.55) {
      const deg = Math.floor((pr() * 3 + Math.sin(i * 0.4 + (bar % 2)) * 1.5 + 2.2)) % MAJ_PENTA.length;
      note(t, hz(key + 12 + MAJ_PENTA[deg]), sec * (r() < 0.3 ? 3.5 : 1.8), 0.11, 'square', 3000, 4);
    }
  }

  const TR = [[0, 3, 7], [-4, 0, 3], [3, 7, 10], [-2, 2, 5]];   // i VI III VII
  function trance(t, s, sec) {
    const bar = Math.floor(s / 16), i = s % 16, ch = TR[Math.floor(bar / 2) % 4], key = 57;
    const breakdown = bar % 32 >= 24 && bar % 32 < 28;
    if (!breakdown && i % 4 === 0) kick(t, 1);
    if (i % 4 === 2) { hit(t, 0.1, 0.05, 'highpass', 8000); if (!breakdown) note(t, hz(key - 24 + ch[0]), sec * 1.6, 0.22, 'sawtooth', 380); }
    if (i % 4 === 0 && breakdown) note(t, hz(key - 12 + ch[0]), sec * 15, 0.07, 'sawtooth', 900);   // pad
    // the rolling arpeggio, its filter opening over eight bars
    const sweep = 600 + 3200 * ((bar % 8) * 16 + i) / 128;
    const n = ch[i % 3] + (i % 6 >= 3 ? 12 : 0);
    note(t, hz(key + n), sec * 0.9, 0.07, 'sawtooth', sweep, -9);
    note(t, hz(key + n), sec * 0.9, 0.07, 'sawtooth', sweep, 9);
    if (i === 15 && bar % 8 === 7) hit(t, 0.25, sec * 4, 'highpass', 2000);   // a riser
  }

  // a voice talking (made-up syllables through two "mouth" filters), the hourly pips, a jingle
  const VOWELS = [[700, 1200], [400, 2000], [300, 2300], [500, 900], [350, 800]];
  function syllable(t, pitch, dur, vol) {
    const o = ctx.createOscillator(), g = ctx.createGain(), mix = ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(pitch, t); o.frequency.linearRampToValueAtTime(pitch * (0.85 + Math.random() * 0.3), t + dur);
    const v = VOWELS[Math.floor(Math.random() * VOWELS.length)];
    for (const f of v) { const b = ctx.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = f; b.Q.value = 6; o.connect(b).connect(mix); }
    env(g, t, 0.02, vol, dur);
    mix.connect(g).connect(out);
    o.start(t); o.stop(t + dur + 0.05);
    if (Math.random() < 0.3) hit(t, vol * 0.5, 0.05, 'highpass', 4000);   // a consonant
  }
  function talk(t, now) {
    if (t < talkT) return;
    // every half minute of listening: the time pips, then a jingle
    if (now - pipsT > 30) {
      pipsT = now;
      for (let k = 0; k < 6; k++) note(t + k, 1000, k === 5 ? 0.5 : 0.1, 0.12, 'sine', 8000);
      [72, 76, 79, 84].forEach((m, k) => note(t + 6.3 + k * 0.14, hz(m), 0.3, 0.09, 'square', 3000));
      talkT = t + 7.3;
      return;
    }
    const who = Math.floor(now / 9) % 2;   // two presenters take turns
    let tt = t;
    const n = 4 + Math.floor(Math.random() * 9);
    for (let k = 0; k < n; k++) {
      const d = 0.08 + Math.random() * 0.12;
      syllable(tt, (who ? 190 : 115) * (1 + 0.15 * Math.sin(k * 0.8)) * (k === n - 1 ? 0.85 : 1), d, 0.22);
      tt += d + 0.02;
    }
    talkT = tt + 0.15 + Math.random() * 0.45;
  }

  // called every frame: schedule what plays in the next quarter of a second
  function update(playing) {
    const now = ctx.currentTime, live = playing && on;
    out.gain.setTargetAtTime(live ? 0.32 : 0, now, 0.15);
    if (!live) { nextT = 0; return; }
    const st = STATIONS[station];
    if (st.kind === 'talk') { talk(Math.max(now + 0.05, talkT), now); return; }
    const sec = 60 / st.bpm / 4;
    if (nextT < now) { nextT = now + 0.05; step = Math.floor((now - startT) / sec); }
    while (nextT < now + 0.25) {
      if (st.kind === 'mizrahi') mizrahi(nextT, step, sec);
      else if (st.kind === 'pop') pop(nextT, step, sec);
      else trance(nextT, step, sec);
      nextT += sec; step++;
    }
  }

  // next station; after the last one the radio goes off. Returns what to show.
  function next() {
    if (!on) { on = true; station = 0; } else if (station === STATIONS.length - 1) on = false; else station++;
    nextT = 0; startT = ctx.currentTime; talkT = 0; pipsT = ctx.currentTime - 26;
    return on ? '📻 ' + STATIONS[station].name : '📻 Radio off';
  }
  return { update, next, get on() { return on; }, get station() { return station; } };
}
