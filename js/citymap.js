// The big city map: the whole of Tel Aviv–Jaffa drawn once from the map data (sea, beach, parks, buildings,
// streets by size), with the neighbourhoods, famous places, garages, the police, your target and route on top.
// Drag to move, pinch or wheel to zoom, tap a place to send the satnav there. The game waits while it is open.
import { coastAt, nearestRoad } from './sim/map.js';
import { ZONES, zoneAt, shoreAt } from './sim/map.js';
import { LANDMARKS, toXZ, DELIVERS } from './sim/plan.js';
import { t } from './lang.js';

const PX = 1 / 3;   // the cached picture: one pixel for 3 m
const NAMES = {
  azrieli_round: ['Azrieli Towers', 'מגדלי עזריאלי'], shalom: ['Shalom Tower', 'מגדל שלום'], habima: ['Habima', 'הבימה'],
  synagogue: ['Great Synagogue', 'בית הכנסת הגדול'], cityhall: ['City Hall', 'בניין העירייה'], clock: ['Jaffa Clock Tower', 'מגדל השעון'],
  stpeter: ["St. Peter's", 'כנסיית פטרוס הקדוש'], mosque: ['Hassan Bek', 'חסן בק'], fountain: ['Dizengoff Square', 'כיכר דיזנגוף'], rabin: ['Rabin Square', 'כיכר רבין'],
};

export function createCityMap(doc, map, opts = {}) {
  const root = doc.createElement('div');
  root.id = 'citymap'; root.hidden = true;
  const cv = doc.createElement('canvas');
  const close = doc.createElement('button');
  close.className = 'x'; close.textContent = '✕';
  const help = doc.createElement('div');
  help.className = 'help';
  // a toggle for the bike network layer (sim/places.js map.bikePaths), drawn in green
  const bikes = doc.createElement('button');
  bikes.className = 'bikes'; bikes.textContent = t('Bike paths', 'שבילי אופניים');
  bikes.style.cssText = 'position:absolute;left:10px;top:10px;padding:6px 10px;font:bold 13px sans-serif;border-radius:6px;border:0;background:#fff;color:#2e7d32';
  let showBikes = false;
  bikes.onclick = (e) => { e.stopPropagation(); showBikes = !showBikes; bikes.style.background = showBikes ? '#2e7d32' : '#fff'; bikes.style.color = showBikes ? '#fff' : '#2e7d32'; dirty = true; draw(); };
  root.append(cv, close, help, bikes);
  doc.body.appendChild(root);
  const g = cv.getContext('2d');
  let world = null, base = null, labels = null, dirty = false;
  const view = { x: 0, z: 0, s: 0.5 };   // centre (m) and pixels per metre (in CSS pixels)
  let dpr = 1;

  // ---- the picture of the city, made once ----
  function buildBase() {
    const W = Math.ceil(map.w * PX), H = Math.ceil(map.h * PX);
    const c = doc.createElement('canvas');
    c.width = W; c.height = H;
    const b = c.getContext('2d');
    b.scale(PX, PX);
    b.fillStyle = '#ece6da'; b.fillRect(0, 0, map.w, map.h);
    // beach sand, then the sea over it
    b.fillStyle = '#f0dca8';
    for (let z = 0; z < map.h; z += 9) if (shoreAt(map, z) === 'beach') b.fillRect(coastAt(map, z) - 5, z, 67, 10);
    b.fillStyle = '#8ec5e6';
    b.beginPath(); b.moveTo(-10, -10);
    for (let z = -10; z <= map.h + 10; z += 6) b.lineTo(coastAt(map, z), z);
    b.lineTo(-10, map.h + 10); b.closePath(); b.fill();
    b.fillStyle = '#bfdea5';
    for (const p of map.parks || []) {
      b.beginPath(); b.moveTo(p[0], p[1]);
      for (let i = 2; i < p.length; i += 2) b.lineTo(p[i], p[i + 1]);
      b.closePath(); b.fill();
    }
    // buildings as soft shapes
    b.fillStyle = '#d5cdbf';
    for (const o of map.buildings) {
      if (o.tree || o.stall) continue;
      const hw = o.w / 2, hd = o.d / 2;
      b.beginPath();
      for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) b.lineTo(o.x + u * hw * o.c + v * hd * o.s, o.z - u * hw * o.s + v * hd * o.c);
      b.closePath(); b.fill();
    }
    // streets: grey edge, then the fill; the big roads in yellow
    b.lineCap = 'round'; b.lineJoin = 'round';
    for (const pass of [0, 1]) {
      for (const r of map.roads) {
        const big = r.width >= 12, mid = r.width >= 9;
        b.lineWidth = Math.max(5, r.width + (pass ? 0 : 3));
        b.strokeStyle = pass ? (big ? '#ffd772' : mid ? '#fff6dc' : '#ffffff') : '#a9a49a';
        b.beginPath(); b.moveTo(r.pts[0][0], r.pts[0][1]);
        for (let i = 1; i < r.pts.length; i++) b.lineTo(r.pts[i][0], r.pts[i][1]);
        b.stroke();
      }
    }
    // where the labels go: the middle of each neighbourhood, the famous places, the main street names
    labels = { zones: [], marks: [], streets: [] };
    if (map.origin) {
      const acc = {};
      for (let x = 50; x < map.w; x += 80) for (let z = 50; z < map.h; z += 80) {
        if (x < coastAt(map, z) + 30) continue;
        const k = zoneAt(map, x, z), a = acc[k] || (acc[k] = [0, 0, 0]);
        a[0] += x; a[1] += z; a[2]++;
      }
      for (const k in acc) if (ZONES[k]) labels.zones.push({ x: acc[k][0] / acc[k][2], z: acc[k][1] / acc[k][2], name: ZONES[k] });
      for (const [k, , lat, lon] of LANDMARKS) if (NAMES[k]) { const [x, z] = toXZ(map, lat, lon); labels.marks.push({ x, z, name: NAMES[k] }); }
    }
    const seen = new Set();
    for (const r of [...map.roads].sort((a, b) => b.pts.length - a.pts.length)) {
      if (r.width < 9 || !r.name || /^\d+$/.test(r.name) || seen.has(r.name)) continue;
      seen.add(r.name);
      const m = r.pts[Math.floor(r.pts.length / 2)], n = r.pts[Math.min(r.pts.length - 1, Math.floor(r.pts.length / 2) + 1)];
      labels.streets.push({ x: m[0], z: m[1], ang: Math.atan2(n[1] - m[1], n[0] - m[0]), name: [r.name, r.nameHe || r.name] });
    }
    base = c;
  }

  const sx = (x) => (x - view.x) * view.s + cv.clientWidth / 2;
  const sy = (z) => (z - view.z) * view.s + cv.clientHeight / 2;
  const wx = (px) => (px - cv.clientWidth / 2) / view.s + view.x;
  const wz = (py) => (py - cv.clientHeight / 2) / view.s + view.z;

  function draw() {
    dirty = false;
    if (!world || root.hidden) return;
    const W = cv.clientWidth, H = cv.clientHeight;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#8ec5e6'; g.fillRect(0, 0, W, H);
    g.imageSmoothingEnabled = true;
    g.drawImage(base, sx(0), sy(0), map.w * view.s, map.h * view.s);
    if (showBikes) {
      g.strokeStyle = '#2e9d3a'; g.lineWidth = Math.max(2, view.s * 3); g.lineCap = 'round';
      for (const bp of map.bikePaths || []) { g.beginPath(); bp.pts.forEach((q, i) => (i ? g.lineTo(sx(q[0]), sy(q[1])) : g.moveTo(sx(q[0]), sy(q[1])))); g.stroke(); }
    }
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const he = t('en', 'he') === 'he';
    const label = (text, x, y, font, fill, stroke = 'rgba(255,255,255,.85)') => {
      g.font = font; g.lineWidth = 3; g.strokeStyle = stroke; g.strokeText(text, x, y); g.fillStyle = fill; g.fillText(text, x, y);
    };
    // street names when zoomed in
    if (view.s > 0.45) for (const s of labels.streets) {
      const x = sx(s.x), y = sy(s.z);
      if (x < -80 || y < -20 || x > W + 80 || y > H + 20) continue;
      g.save(); g.translate(x, y);
      let a = s.ang; if (a > Math.PI / 2) a -= Math.PI; if (a < -Math.PI / 2) a += Math.PI;
      g.rotate(a);
      label(he ? s.name[1] : s.name[0], 0, 0, '600 11px sans-serif', '#5a5040');
      g.restore();
    }
    for (const z of labels.zones) label((he ? z.name[1] : z.name[0]).toUpperCase(), sx(z.x), sy(z.z), `bold ${Math.round(Math.max(13, Math.min(22, view.s * 40)))}px sans-serif`, 'rgba(60,70,90,.75)');
    for (const m of labels.marks) {
      const x = sx(m.x), y = sy(m.z);
      g.fillStyle = '#d0453a'; g.beginPath(); g.arc(x, y, 4, 0, 7); g.fill();
      label(he ? m.name[1] : m.name[0], x, y - 12, 'bold 11px sans-serif', '#7a2a22');
    }
    // garages and (zoomed in) food places from the other half of the game, when there are any
    for (const q of map.garages || []) { const x = sx(q.x), y = sy(q.z); g.fillStyle = '#f2c230'; g.fillRect(x - 7, y - 7, 14, 14); g.fillStyle = '#111'; g.font = 'bold 11px sans-serif'; g.fillText('G', x, y + 1); }
    if (view.s > 0.6) for (const q of map.shopSpots || []) {
      if (!DELIVERS.has(q.kind)) continue;
      const x = sx(q.x), y = sy(q.z);
      if (x < 0 || y < 0 || x > W || y > H) continue;
      g.fillStyle = '#ff8a3d'; g.beginPath(); g.arc(x, y, 3.5, 0, 7); g.fill();
    }
    for (const q of world.shops || []) { const x = sx(q.x), y = sy(q.z); g.fillStyle = '#3ad07a'; g.beginPath(); g.arc(x, y, 4, 0, 7); g.fill(); }
    // the satnav route
    const gps = world.gps;
    if (gps && gps.path) {
      g.lineJoin = 'round'; g.lineCap = 'round';
      for (const [w, col] of [[7, 'rgba(0,40,80,.6)'], [4, '#1e9bff']]) {
        g.lineWidth = w; g.strokeStyle = col; g.beginPath();
        gps.path.forEach((q, i) => (i ? g.lineTo(sx(q[0]), sy(q[1])) : g.moveTo(sx(q[0]), sy(q[1]))));
        g.stroke();
      }
    }
    // police
    for (const v of world.vehicles) if (!v.dead && (v.driver === 'cop' || v.driver === 'block')) { g.fillStyle = '#2f6bff'; g.beginPath(); g.arc(sx(v.x), sy(v.z), 5, 0, 7); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.stroke(); }
    // the challenge or job target, and your waypoint
    const m = world.mission;
    if (m && Number.isFinite(m.x)) {
      const x = sx(m.x), y = sy(m.z);
      g.fillStyle = m.job ? (m.phase === 'pickup' ? '#33e07a' : '#ffa53a') : '#ffcc33'; g.strokeStyle = '#000'; g.lineWidth = 2;
      g.beginPath(); g.arc(x, y, 9, 0, 7); g.fill(); g.stroke();
    }
    if (world.waypoint) {
      const x = sx(world.waypoint.x), y = sy(world.waypoint.z);
      g.fillStyle = '#b44dff'; g.strokeStyle = '#fff'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x - 9, y - 18); g.arc(x, y - 20, 9, Math.PI * 0.85, Math.PI * 2.15); g.closePath(); g.fill(); g.stroke();
    }
    // action missions: their letters (sim/actions.js world.actionMarks); locked ones greyed, with a name when zoomed in
    for (const q of world.actionMarks || []) {
      const x = sx(q.x), y = sy(q.z);
      if (x < -20 || y < -20 || x > W + 20 || y > H + 20) continue;
      g.globalAlpha = q.open ? 1 : 0.4;
      g.fillStyle = q.color; g.strokeStyle = '#000'; g.lineWidth = 2;
      g.beginPath(); g.arc(x, y, 11, 0, 7); g.fill(); g.stroke();
      g.fillStyle = '#000'; g.font = 'bold 13px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(q.letter, x, y + 1);
      if (view.s > 0.9) { g.fillStyle = '#fff'; g.font = 'bold 11px sans-serif'; g.strokeStyle = 'rgba(0,0,0,.8)'; g.lineWidth = 3; const tx = t(q.en, q.he) + (q.open ? '' : ' 🔒'); g.strokeText(tx, x, y + 20); g.fillText(tx, x, y + 20); }
      g.globalAlpha = 1;
    }
    // ...and their list in a corner
    if (world.actionMarks) {
      const L = world.actionMarks, x0 = 12, y0 = 52;
      g.fillStyle = 'rgba(8,12,18,.75)'; g.fillRect(x0 - 6, y0 - 14, 190, L.length * 19 + 12);
      g.textAlign = 'left'; g.textBaseline = 'middle';
      L.forEach((q, i) => {
        const y = y0 + i * 19;
        g.globalAlpha = q.open ? 1 : 0.45;
        g.fillStyle = q.color; g.beginPath(); g.arc(x0 + 7, y, 7, 0, 7); g.fill();
        g.fillStyle = '#000'; g.font = 'bold 10px sans-serif'; g.textAlign = 'center'; g.fillText(q.letter, x0 + 7, y + 1);
        g.fillStyle = '#fff'; g.font = '12px sans-serif'; g.textAlign = 'left'; g.fillText(t(q.en, q.he) + (q.open ? '' : ` 🔒 ${q.tier + 1}`), x0 + 20, y + 1);
      });
      g.globalAlpha = 1; g.textAlign = 'center';
    }
    // you
    const p = world.player, yaw = p.inVehicle ? p.inVehicle.yaw : p.yaw;
    g.save(); g.translate(sx(p.x), sy(p.z)); g.rotate(-yaw + Math.PI);
    g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, -11); g.lineTo(8, 9); g.lineTo(0, 4); g.lineTo(-8, 9); g.closePath(); g.fill(); g.stroke();
    g.restore();
  }
  const redraw = () => { if (!dirty) { dirty = true; requestAnimationFrame(draw); } };

  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.max(2, Math.round(cv.clientWidth * dpr)); cv.height = Math.max(2, Math.round(cv.clientHeight * dpr));
    redraw();
  }

  function open(w) {
    world = w;
    if (!base) buildBase();
    root.hidden = false;
    view.x = w.player.x; view.z = w.player.z;
    if (!view.set) { view.s = Math.min(innerWidth, innerHeight) / 900; view.set = true; }
    help.textContent = t('Drag to move · pinch or wheel to zoom · tap a place to set the GPS', 'גרור להזזה · צבוט או גלגלת לזום · הקש על מקום ליעד GPS');
    resize();
  }
  function hide() { root.hidden = true; if (opts.onClose) opts.onClose(); }

  // ---- touch and mouse ----
  const pts = new Map();
  let down = null, pinch = null;
  const clampView = () => {
    view.s = Math.max(0.08, Math.min(3, view.s));
    view.x = Math.max(0, Math.min(map.w, view.x)); view.z = Math.max(0, Math.min(map.h, view.z));
  };
  cv.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    cv.setPointerCapture?.(e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 1) down = { x: e.clientX, y: e.clientY, t: performance.now(), moved: 0 };
    else if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), s: view.s };
      down = null;
    }
  });
  cv.addEventListener('pointermove', (e) => {
    const q = pts.get(e.pointerId);
    if (!q) return;
    const dx = e.clientX - q.x, dy = e.clientY - q.y;
    q.x = e.clientX; q.y = e.clientY;
    if (pts.size >= 2 && pinch) {
      const [a, b] = [...pts.values()];
      view.s = pinch.s * Math.hypot(a.x - b.x, a.y - b.y) / Math.max(1, pinch.d);
    } else {
      view.x -= dx / view.s; view.z -= dy / view.s;
      if (down) down.moved += Math.abs(dx) + Math.abs(dy);
    }
    clampView(); redraw();
  });
  const up = (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId);
    if (pts.size < 2) pinch = null;
    if (down && pts.size === 0 && down.moved < 10 && performance.now() - down.t < 500) {
      const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      const wp = world.waypoint;
      if (wp && Math.hypot(sx(wp.x) - x, sy(wp.z) - 10 - y) < 22) { world.waypoint = null; world.gps = null; if (opts.toast) opts.toast(t('Waypoint removed', 'היעד בוטל')); }
      else {
        const n = nearestRoad(map, wx(x), wz(y));
        if (n && n.d < 120) {
          world.waypoint = { x: n.x, z: n.z };
          if (opts.toast) opts.toast(t(`GPS set${n.road.name ? ': ' + n.road.name : ''}`, `יעד נקבע${n.road.nameHe ? ': ' + n.road.nameHe : ''}`));
          if (opts.onWaypoint) opts.onWaypoint();
        }
      }
      redraw();
    }
    down = null;
  };
  cv.addEventListener('pointerup', up);
  cv.addEventListener('pointercancel', up);
  cv.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    const bx = wx(x), bz = wz(y);
    view.s *= e.deltaY > 0 ? 0.85 : 1.18;
    clampView();
    view.x = bx - (x - cv.clientWidth / 2) / view.s; view.z = bz - (y - cv.clientHeight / 2) / view.s;
    clampView(); redraw();
  }, { passive: false });
  close.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); hide(); });
  addEventListener('keydown', (e) => { if (!root.hidden && e.code === 'Escape') hide(); });
  addEventListener('resize', () => { if (!root.hidden) resize(); });

  return { open, close: hide, get isOpen() { return !root.hidden; }, redraw };
}
