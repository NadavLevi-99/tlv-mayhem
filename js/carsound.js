// The sound of the vehicle you drive: an engine that follows the revs (dips when the gearbox shifts),
// tyres screeching when they slide, and the horn. All synthesised, nothing recorded.
// lo/hi: engine note at idle and at the red line (Hz); trem: how much it "burbles" (firing pulses);
// rattle: diesel clatter; cut: filter at low/high revs; horn: the two horn notes
const ENG = {
  car: { lo: 38, hi: 175, wave: 'sawtooth', sub: 0.5, trem: 0.18, rattle: 0, cut: [420, 2100], vol: 0.085, horn: [392, 494] },
  taxi: { lo: 36, hi: 160, wave: 'sawtooth', sub: 0.5, trem: 0.25, rattle: 0.02, cut: [380, 1800], vol: 0.085, horn: [370, 466] },
  police: { lo: 30, hi: 165, wave: 'sawtooth', sub: 0.7, trem: 0.55, rattle: 0, cut: [380, 2600], vol: 0.1, horn: [330, 415] },
  sherut: { lo: 30, hi: 105, wave: 'sawtooth', sub: 0.6, trem: 0.45, rattle: 0.05, cut: [320, 1200], vol: 0.09, horn: [311, 392] },
  bus: { lo: 24, hi: 68, wave: 'sawtooth', sub: 0.8, trem: 0.55, rattle: 0.07, cut: [260, 850], vol: 0.11, horn: [220, 277] },
  moped: { lo: 75, hi: 330, wave: 'square', sub: 0, trem: 0.12, rattle: 0, cut: [900, 3400], vol: 0.05, horn: [740, 880] },
  scooter: { lo: 220, hi: 950, wave: 'sine', sub: 0, trem: 0, rattle: 0, cut: [3000, 6000], vol: 0.025, horn: [1200, 1500] },
  tank: { lo: 18, hi: 52, wave: 'sawtooth', sub: 0.9, trem: 0.65, rattle: 0.09, cut: [220, 560], vol: 0.13, horn: [196, 247] },
};

export function createCarSound(ctx, master, noise) {
  const out = ctx.createGain();
  out.gain.value = 0;
  out.connect(master);
  // engine: a buzzy oscillator and a sub an octave down, through a filter that opens with the revs
  const osc = ctx.createOscillator(), sub = ctx.createOscillator(), subG = ctx.createGain(), lp = ctx.createBiquadFilter(), eg = ctx.createGain();
  lp.type = 'lowpass'; lp.Q.value = 2;
  osc.connect(lp); sub.connect(subG).connect(lp); lp.connect(eg).connect(out);
  // firing pulses: a tremolo at half the engine note
  const lfo = ctx.createOscillator(), depth = ctx.createGain();
  lfo.type = 'square'; lfo.connect(depth).connect(eg.gain);
  // diesel rattle: filtered noise, also pulsed
  const rn = ctx.createBufferSource(), rf = ctx.createBiquadFilter(), rg = ctx.createGain();
  rn.buffer = noise; rn.loop = true; rf.type = 'bandpass'; rf.frequency.value = 1400; rf.Q.value = 1.5;
  rn.connect(rf).connect(rg).connect(out);
  // tyres
  const tn = ctx.createBufferSource(), tf = ctx.createBiquadFilter(), tg = ctx.createGain();
  tn.buffer = noise; tn.loop = true; tf.type = 'bandpass'; tf.frequency.value = 1750; tf.Q.value = 7;
  tn.connect(tf).connect(tg).connect(out);
  tg.gain.value = 0; rg.gain.value = 0; eg.gain.value = 0;
  // horn: two notes together, a little raspy
  const h1 = ctx.createOscillator(), h2 = ctx.createOscillator(), hf = ctx.createBiquadFilter(), hg = ctx.createGain();
  h1.type = h2.type = 'square'; hf.type = 'lowpass'; hf.frequency.value = 2200; hg.gain.value = 0;
  h1.connect(hf); h2.connect(hf); hf.connect(hg).connect(out);
  // wind round the body and road roar from the tyres: both rise with speed (most of the feeling of speed is heard)
  const wn = ctx.createBufferSource(), wf = ctx.createBiquadFilter(), wg = ctx.createGain();
  wn.buffer = noise; wn.loop = true; wf.type = 'bandpass'; wf.frequency.value = 600; wf.Q.value = 0.6;
  wn.connect(wf).connect(wg).connect(out); wg.gain.value = 0;
  const dn = ctx.createBufferSource(), df = ctx.createBiquadFilter(), dg = ctx.createGain();
  dn.buffer = noise; dn.loop = true; df.type = 'lowpass'; df.frequency.value = 220; df.Q.value = 0.8;
  dn.connect(df).connect(dg).connect(out); dg.gain.value = 0;
  try { wn.playbackRate.value = 0.7; dn.playbackRate.value = 0.5; } catch { /* old browsers */ }
  for (const n of [osc, sub, lfo, rn, tn, h1, h2, wn, dn]) n.start();
  let type = '', lastGear = 1, dipT = 0, hornStart = null;

  // called every frame with the vehicle you are in (or null) and how hard the throttle is pressed
  let lastT = -1, wasLive = null;
  function update(v, throttle, on) {
    const t = ctx.currentTime;
    const live = on && v && !v.dead;
    // about 30 times a second is plenty for the engine (its notes glide over 30-100 ms anyway); the horn's patterns
    // and switching on / off still answer at once. (Every call adds ~20 automation events for the sound thread.)
    if (live === wasLive && !(v && v.horn) && hornStart === null && t >= lastT && t - lastT < 0.03) return;
    lastT = t; wasLive = live;
    out.gain.setTargetAtTime(live ? 1 : 0, t, 0.08);
    if (!live) { hg.gain.setTargetAtTime(0, t, 0.02); return; }
    const spd = Math.hypot(v.speed || 0, v.slip || 0), k = Math.min(1, spd / 42);
    const rough = { road: 0.6, ground: 0.8, pave: 1, prom: 1.3, sand: 0.5 }[v.surf] ?? 0.6;
    wg.gain.setTargetAtTime(v.air ? k * k * 0.16 : k * k * 0.1, t, 0.1);
    wf.frequency.setTargetAtTime(450 + k * 1300, t, 0.1);
    dg.gain.setTargetAtTime(v.air ? 0 : Math.min(1, spd / 30) * 0.07 * rough, t, 0.08);
    df.frequency.setTargetAtTime(140 + k * 380, t, 0.1);
    if (v.type === 'bicycle') {   // no engine: just the wind, the tyres and the bell
      eg.gain.setTargetAtTime(0, t, 0.05); depth.gain.setTargetAtTime(0, t, 0.05); rg.gain.setTargetAtTime(0, t, 0.05);
      tg.gain.setTargetAtTime(0, t, 0.05);
      h1.frequency.value = 2300; h2.frequency.value = 2900; type = 'bicycle';
      hg.gain.setTargetAtTime(v.horn && Math.floor(t * 9) % 2 === 0 ? 0.03 : 0, t, 0.008);
      return;
    }
    const E = ENG[v.type] || ENG.car;
    if (v.type !== type) {
      type = v.type;
      osc.type = E.wave; sub.type = 'sine';
      subG.gain.value = E.sub;
      h1.frequency.value = E.horn[0]; h2.frequency.value = E.horn[1];
    }
    const rpm = Math.max(0, Math.min(1, v.rpm || 0));
    const f = E.lo + (E.hi - E.lo) * rpm;
    // a gear change: the note drops and the power is cut for a moment
    if (v.gear !== lastGear) { if (v.gear > lastGear && v.gear > 1) dipT = t + 0.16; lastGear = v.gear; }
    const load = Math.max(0, Math.min(1, Math.abs(throttle))) * (t < dipT ? 0.25 : 1);
    osc.frequency.setTargetAtTime(f, t, 0.03);
    sub.frequency.setTargetAtTime(f / 2, t, 0.03);
    lfo.frequency.setTargetAtTime(f / 2, t, 0.03);
    lp.frequency.setTargetAtTime(E.cut[0] + (E.cut[1] - E.cut[0]) * rpm * (0.45 + 0.55 * load), t, 0.05);
    const vol = E.vol * (0.55 + 0.45 * load) * (v.burning ? 0.7 : 1);
    eg.gain.setTargetAtTime(vol * (1 - E.trem * 0.5), t, 0.04);
    depth.gain.setTargetAtTime(vol * E.trem * 0.5, t, 0.04);
    rg.gain.setTargetAtTime(E.rattle * (0.4 + 0.6 * load) * (0.5 + rpm), t, 0.05);
    rf.frequency.setTargetAtTime(900 + rpm * 1500, t, 0.05);
    // screech: how much the tyres slide (or spin on the spot), not on sand
    const slide = Math.abs(v.slip || 0), sp = Math.abs(v.speed);
    let sq = v.burnout ? 1 : sp > 3 ? Math.max(0, Math.min(1, (slide - 1.8) / 5)) : 0;
    if (v.surf === 'sand' || v.air || v.type === 'scooter' || v.T.tank) sq = 0;
    tg.gain.setTargetAtTime(sq * 0.13, t, 0.05);
    tf.frequency.setTargetAtTime(1500 + sq * 600 + Math.random() * 120, t, 0.05);
    // horn styles: taxis and sheruts toot twice, police yelp, scooters ring, buses blare
    let hv = v.horn ? (v.type === 'bus' || v.T.tank ? 0.09 : 0.06) : 0;
    if (v.horn) {
      const ht = t - (hornStart ?? t);
      if (v.type === 'taxi' || v.type === 'sherut') hv *= ht % 0.5 < 0.16 || (ht % 0.5 > 0.22 && ht % 0.5 < 0.36) ? 1 : 0;
      else if (v.type === 'scooter') hv *= Math.floor(ht * 10) % 2 ? 0.5 : 0;
      if (v.type === 'police') { const f = 700 + 500 * Math.abs(Math.sin(ht * 7)); h1.frequency.setTargetAtTime(f, t, 0.01); h2.frequency.setTargetAtTime(f * 1.01, t, 0.01); }
      if (hornStart === null) hornStart = t;
    } else if (hornStart !== null) { hornStart = null; h1.frequency.value = E.horn[0]; h2.frequency.value = E.horn[1]; }
    hg.gain.setTargetAtTime(hv, t, 0.012);
  }
  return { update };
}
