// Police sounds, made on the spot with WebAudio: a two-tone siren that is soft, comes from the nearest police
// car and fades with distance (never a constant buzz in your ear), radio chirps when they spot or lose you,
// and a quiet double pulse when a unit is close while you hide.
export function createPoliceAudio(audio) {
  let s = null, closeT = 0;
  function init() {
    const ctx = audio.ctx;
    if (!ctx || !audio.out) return false;
    s = { ctx, osc: ctx.createOscillator(), lp: ctx.createBiquadFilter(), gain: ctx.createGain(), pan: ctx.createStereoPanner ? ctx.createStereoPanner() : null };
    s.osc.type = 'triangle'; s.osc.frequency.value = 600;
    s.lp.type = 'lowpass'; s.lp.frequency.value = 1300;
    s.gain.gain.value = 0;
    let n = s.osc.connect(s.lp).connect(s.gain);
    if (s.pan) n = n.connect(s.pan);
    n.connect(audio.out);
    s.osc.start();
    return true;
  }
  function beep(f, at, dur, vol) {
    const { ctx } = s, o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + at;
    o.type = 'square'; o.frequency.value = f;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(audio.out); o.start(t); o.stop(t + dur + 0.02);
  }
  function yelp(vol) {
    const { ctx } = s, o = ctx.createOscillator(), g = ctx.createGain(), lp = ctx.createBiquadFilter(), t = ctx.currentTime;
    o.type = 'triangle'; lp.type = 'lowpass'; lp.frequency.value = 1500;
    o.frequency.setValueAtTime(520, t); o.frequency.exponentialRampToValueAtTime(1150, t + 0.16); o.frequency.exponentialRampToValueAtTime(600, t + 0.32);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.03); g.gain.exponentialRampToValueAtTime(0.001, t + 0.36);
    o.connect(lp).connect(g).connect(audio.out); o.start(t); o.stop(t + 0.4);
  }
  function thud(vol, f) {
    const { ctx } = s, o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime;
    o.type = 'sine'; o.frequency.setValueAtTime(f * 1.6, t); o.frequency.exponentialRampToValueAtTime(f * 0.5, t + 0.25);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    o.connect(g).connect(audio.out); o.start(t); o.stop(t + 0.32);
  }
  // police radio: a squelch, a few crackly made-up syllables, a squelch
  let chatterT = 0;
  function chatter(n) {
    const { ctx } = s, t0 = ctx.currentTime;
    if (t0 < chatterT) return;
    beep(1800, 0, 0.04, 0.02);
    let t = 0.06;
    for (let k = 0; k < n; k++) {
      const o = ctx.createOscillator(), g = ctx.createGain(), bp = ctx.createBiquadFilter(), d = 0.07 + Math.random() * 0.09, tt = t0 + t;
      o.type = 'sawtooth'; o.frequency.setValueAtTime(130 + Math.random() * 60, tt);
      bp.type = 'bandpass'; bp.frequency.value = 900 + Math.random() * 900; bp.Q.value = 3;
      g.gain.setValueAtTime(0.0001, tt); g.gain.linearRampToValueAtTime(0.05, tt + 0.015); g.gain.exponentialRampToValueAtTime(0.001, tt + d);
      o.connect(bp).connect(g).connect(audio.out); o.start(tt); o.stop(tt + d + 0.02);
      t += d + 0.02;
    }
    beep(1500, t + 0.05, 0.05, 0.02);
    chatterT = t0 + t + 0.4;
  }
  // camYaw: which way the camera looks, for left/right
  function update(world, camYaw, dt) {
    if (!s && !init()) return;
    const p = world.player, t = s.ctx.currentTime, on = !audio.muted && s.ctx.state === 'running';
    let best = null, bd = 170;
    for (const v of world.vehicles) {
      if (v.dead || v.type !== 'police' || (v.driver !== 'cop' && v.driver !== 'block')) continue;
      const d = Math.hypot(v.x - p.x, v.z - p.z);
      if (d < bd) { bd = d; best = v; }
    }
    // hi-lo, about once a second, softer the farther the car
    const k = best ? Math.max(0, 1 - bd / 170) : 0;
    const hi = Math.floor(t / 0.6) % 2 === 0;
    s.osc.frequency.setTargetAtTime(hi ? 740 : 560, t, 0.02);
    s.gain.gain.setTargetAtTime(on && best && !p.dead ? 0.006 + 0.026 * k * k : 0, t, 0.25);
    if (s.pan && best) {
      const dx = best.x - p.x, dz = best.z - p.z, right = (dx * -Math.cos(camYaw) + dz * Math.sin(camYaw)) / (bd || 1);
      s.pan.pan.setTargetAtTime(Math.max(-0.8, Math.min(0.8, right * 0.8)), t, 0.1);
    }
    if (!on) return;
    for (const e of world.events) {
      if (e.type === 'spotted') { beep(1400, 0, 0.06, 0.05); beep(1050, 0.09, 0.08, 0.05); }
      if (e.type === 'lost') { beep(900, 0, 0.07, 0.04); beep(1200, 0.1, 0.07, 0.04); }
      const d = Math.hypot(e.x - p.x, e.z - p.z);
      // the warning before a PIT: one short siren yelp from that car
      if (e.type === 'pittell') yelp(Math.max(0.03, 0.09 - d * 0.002));
      // a takedown: a deep crunch, then the glass of the light bar
      if (e.type === 'copTakedown') { thud(0.5, 70); for (let k = 0; k < 5; k++) beep(2400 + Math.random() * 2000, 0.08 + k * 0.05, 0.05, 0.02); }
      if (e.type === 'copcrash' && d < 70) thud(0.25 * Math.max(0.2, 1 - d / 70), 90);
      // a set piece ahead, a new star: the police radio crackles
      if (e.type === 'setpiece' || e.type === 'chaseStage') chatter(e.type === 'chaseStage' ? 7 : 4);
    }
    // a unit close by while you hide: a quiet "thump-thump"
    const h = world.hunt;
    closeT -= dt;
    if (h && h.searching && h.near < 28 && closeT <= 0 && world.heat > 0) {
      closeT = 1.1;
      for (const at of [0, 0.18]) {
        const o = s.ctx.createOscillator(), g = s.ctx.createGain(), tt = t + at;
        o.type = 'sine'; o.frequency.setValueAtTime(90, tt); o.frequency.exponentialRampToValueAtTime(45, tt + 0.15);
        g.gain.setValueAtTime(0.22, tt); g.gain.exponentialRampToValueAtTime(0.001, tt + 0.18);
        o.connect(g).connect(audio.out); o.start(tt); o.stop(tt + 0.2);
      }
    }
  }
  return { update };
}
