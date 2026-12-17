// The dashboard dial while you drive: speed needle, digital km/h, gear, a rev ring with the red line,
// nitro, a little damage picture of the car, and how far the satnav route still goes.
import { ENGINES, topSpeed } from './sim/vehicle.js';
import { t } from './lang.js';

export function createDash(doc, parent) {
  const cv = doc.createElement('canvas');
  cv.id = 'dash';
  const S = 224;   // drawn at 2x for sharp lines
  cv.width = cv.height = S;
  parent.appendChild(cv);
  const g = cv.getContext('2d');
  let lastT = 0, lastKey = '';
  // pop-up words for the small driving joys: close shaves, drifts, air time, slipstream (events from sim/vehicle.js)
  const pop = doc.createElement('div');
  pop.id = 'drivepop';
  Object.assign(pop.style, { position: 'fixed', left: '50%', top: '22%', transform: 'translateX(-50%)', font: '900 26px system-ui, sans-serif',
    color: '#ffe14a', textShadow: '0 2px 0 #000, 0 0 12px rgba(0,0,0,.6)', pointerEvents: 'none', opacity: '0', transition: 'opacity .25s, transform .25s', whiteSpace: 'nowrap', zIndex: 5 });
  doc.body.appendChild(pop);
  let popUntil = 0;
  function say(text, color, ms = 1300) {
    pop.textContent = text; pop.style.color = color; pop.style.opacity = '1'; pop.style.transform = 'translateX(-50%) scale(1.12)';
    setTimeout(() => { pop.style.transform = 'translateX(-50%) scale(1)'; }, 120);
    popUntil = performance.now() + ms;
  }
  function joys(world, v, now) {
    for (const e of world.events) {
      if (e.type === 'nearmiss') say(t('CLOSE SHAVE! +', 'על חוט השערה! +') + e.pts + (e.chain > 1 ? '  x' + e.chain : ''), e.chain > 2 ? '#ff9f2e' : '#ffe14a');
      else if (e.type === 'driftdone') say(t('DRIFT ', 'דריפט ') + e.secs.toFixed(1) + t('s +', ' שנ׳ +') + e.pts + (e.turbo ? '  ' + t('TURBO', 'טורבו') + '!'.repeat(e.turbo) : ''), e.turbo === 3 ? '#d38cff' : e.turbo === 2 ? '#ff9f2e' : '#7fe0ff', 1600);
      else if (e.type === 'airtime') say(t('AIR ', 'באוויר ') + e.secs.toFixed(1) + t('s +', ' שנ׳ +') + e.pts, '#9dff7a', 1600);
      else if (e.type === 'slipstream') say(t('SLIPSTREAM ››', 'רוח גבית ››'), '#c9d6ff', 1000);
    }
    // while you hold the drift the counter changes colour as the turbo it will pay grows (1.5 s, 3 s, 5 s)
    if (v && v.driftRun > 0.6 && v.drifting) { const txt = t('DRIFT ', 'דריפט ') + v.driftRun.toFixed(1); if (pop.textContent !== txt) pop.textContent = txt; pop.style.color = v.driftRun >= 5 ? '#d38cff' : v.driftRun >= 3 ? '#ff9f2e' : v.driftRun >= 1.5 ? '#7fe0ff' : '#cfe8f0'; pop.style.opacity = '1'; popUntil = now + 500; }
    if (now > popUntil && pop.style.opacity !== '0') pop.style.opacity = '0';
  }
  const A0 = Math.PI * 0.75, A1 = Math.PI * 2.25;   // the dial runs from bottom-left round to bottom-right

  function draw(world, now) {
    const v = world.player.inVehicle;
    joys(world, v, now);
    if (!v || now - lastT < 50) return;
    lastT = now;
    const E = ENGINES[v.type] || ENGINES.car;
    const kmh = Math.round(Math.hypot(v.speed, v.slip || 0) * 3.6);
    const top = Math.max(60, Math.ceil((topSpeed(v) * 1.3 * 3.6) / 20) * 20);
    const rpm = Math.max(0, Math.min(1, v.rpm || 0));
    const gear = v.gear < 0 ? 'R' : Math.abs(v.speed) < 0.3 && !(v.rpm > 0.3) ? 'N' : E.gears ? String(v.gear) : 'D';
    const hp = Math.max(0, v.hp / v.T.hp), d = v.dmg || {};
    const gps = world.gps && world.gps.path ? world.gps.len : null;
    const key = [v.turboT > 0, kmh, Math.round(rpm * 60), gear, Math.round((v.nitro ?? 3) * 10), Math.round(hp * 40), d.ver || 0, gps ? Math.round(gps / 10) : -1, v.boosting, v.burning].join();
    if (key === lastKey) return;
    lastKey = key;
    const c = S / 2, R = S / 2 - 8;
    g.clearRect(0, 0, S, S);
    // the face
    g.fillStyle = 'rgba(12,16,22,.78)'; g.beginPath(); g.arc(c, c, R + 6, 0, 7); g.fill();
    g.lineWidth = 3; g.strokeStyle = 'rgba(255,255,255,.25)'; g.stroke();
    // rev ring, red from 85%
    const ang = (k) => A0 + (A1 - A0) * k;
    g.lineCap = 'butt';
    g.lineWidth = 9;
    g.strokeStyle = 'rgba(255,255,255,.12)'; g.beginPath(); g.arc(c, c, R - 4, ang(0), ang(1)); g.stroke();
    g.strokeStyle = 'rgba(255,60,50,.45)'; g.beginPath(); g.arc(c, c, R - 4, ang(0.85), ang(1)); g.stroke();
    g.strokeStyle = rpm > 0.85 ? '#ff4a3a' : '#f5c84a'; g.beginPath(); g.arc(c, c, R - 4, ang(0), ang(rpm)); g.stroke();
    // speed ticks and numbers
    g.fillStyle = '#dfe7ee'; g.font = 'bold 15px ui-monospace, Menlo, monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let s = 0; s <= top; s += 10) {
      const a = ang(s / top), big = s % 40 === 0;
      g.strokeStyle = big ? '#fff' : 'rgba(255,255,255,.5)'; g.lineWidth = big ? 3 : 1.5;
      g.beginPath(); g.moveTo(c + Math.cos(a) * (R - 12), c + Math.sin(a) * (R - 12)); g.lineTo(c + Math.cos(a) * (R - (big ? 24 : 18)), c + Math.sin(a) * (R - (big ? 24 : 18))); g.stroke();
      if (big) g.fillText(String(s), c + Math.cos(a) * (R - 37), c + Math.sin(a) * (R - 37));
    }
    // the needle
    const na = ang(Math.min(1.02, kmh / top));
    g.strokeStyle = '#ff5a3c'; g.lineWidth = 4; g.lineCap = 'round';
    g.beginPath(); g.moveTo(c - Math.cos(na) * 10, c - Math.sin(na) * 10); g.lineTo(c + Math.cos(na) * (R - 16), c + Math.sin(na) * (R - 16)); g.stroke();
    g.fillStyle = '#222'; g.beginPath(); g.arc(c, c, 8, 0, 7); g.fill();
    // big digits, km/h, gear
    g.fillStyle = '#fff'; g.font = 'bold 38px ui-monospace, Menlo, monospace';
    g.fillText(String(kmh), c, c + 34);
    g.font = 'bold 12px ui-monospace, Menlo, monospace'; g.fillStyle = 'rgba(255,255,255,.7)';
    g.fillText(t('km/h', 'קמ"ש'), c, c + 58);
    g.fillStyle = gear === 'R' ? '#ff8a7a' : '#7fe0ff'; g.font = 'bold 22px ui-monospace, Menlo, monospace';
    g.fillText(gear, c + 44, c - 10);
    // nitro: a blue bar under the digits
    if (!v.T.tank) {
      const n = Math.max(0, Math.min(1, (v.nitro ?? 3) / (3 * ((v.tune && v.tune.nitro) || 1))));
      g.fillStyle = 'rgba(255,255,255,.15)'; g.fillRect(c - 34, c + 70, 68, 7);
      g.fillStyle = v.turboT > 0 ? '#ff9f2e' : v.boosting ? '#9ae6ff' : '#3fa9ff'; g.fillRect(c - 34, c + 70, 68 * n, 7);
      g.font = 'bold 10px ui-monospace, Menlo, monospace'; g.fillStyle = '#3fa9ff'; g.fillText('NOS', c - 47, c + 74);
    }
    // the car seen from above: green to red by health, with the dented ends darker
    const cx = c - 42, cy = c - 14, w = 18, h = 32;
    const col = v.burning ? '#ff5a3c' : hp > 0.5 ? '#3ddc5b' : hp > 0.25 ? '#f0b429' : '#e5484d';
    g.fillStyle = col; g.fillRect(cx - w / 2, cy - h / 2, w, h);
    g.fillStyle = 'rgba(0,0,0,.55)';
    if (d.f) g.fillRect(cx - w / 2, cy - h / 2, w, h * 0.3 * d.f);
    if (d.r) g.fillRect(cx - w / 2, cy + h / 2 - h * 0.3 * d.r, w, h * 0.3 * d.r);
    if (d.l) g.fillRect(cx - w / 2, cy - h / 2, w * 0.35 * d.l, h);
    if (d.s) g.fillRect(cx + w / 2 - w * 0.35 * d.s, cy - h / 2, w * 0.35 * d.s, h);
    g.fillStyle = 'rgba(20,30,40,.8)'; g.fillRect(cx - w / 2 + 3, cy - h / 2 + 8, w - 6, 7);   // windscreen
    // satnav distance
    if (gps !== null) {
      g.font = 'bold 13px ui-monospace, Menlo, monospace'; g.fillStyle = '#7fd0ff';
      g.fillText(gps >= 1000 ? (gps / 1000).toFixed(1) + ' km' : Math.round(gps / 10) * 10 + ' m', c, c - 34);
    }
  }
  return { draw };
}
