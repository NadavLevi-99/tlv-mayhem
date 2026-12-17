// Every picture the city is painted with, drawn once on canvas into one big atlas (no image files, no brands).
// Walls are drawn white-ish so the vertex colour can tint them; signs are hand-lettered here in Hebrew and English.
import * as THREE from 'three';

const S = 2048, PAD = 4;

// a tiny seeded random, so the city looks the same on every visit
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

export const SHOP_LOOK = {
  cafe: ['קפה', 'CAFE', '#2e5e3e', '#f3e7cf', 'counter'], falafel: ['פלאפל', 'FALAFEL', '#c62f22', '#ffd54a', 'food'],
  shawarma: ['שווארמה', 'SHAWARMA', '#a0461c', '#ffe08a', 'food'], kiosk: ['פיצוציה', 'KIOSK 24/7', '#1b6fb3', '#ffffff', 'shelves'],
  grocery: ['מכולת', 'MINIMARKET', '#2a7d3b', '#ffffff', 'shelves'], pharmacy: ['בית מרקחת', 'PHARMACY', '#ffffff', '#1f8a4c', 'white'],
  barber: ['מספרה', 'BARBER', '#1c1c1c', '#e8c35a', 'mirror'], bakery: ['מאפייה', 'BAKERY', '#7a4a22', '#ffe9c2', 'bread'],
  phones: ['סלולר', 'PHONES', '#e02a6f', '#ffffff', 'screens'], sushi: ['סושי', 'SUSHI BAR', '#111111', '#e84a3a', 'counter'],
  juice: ['מיצים', 'JUICE BAR', '#ff8a1e', '#ffffff', 'fruit'], pizza: ['פיצה', 'PIZZA', '#1f7a3a', '#ffffff', 'food'],
  clothes: ['אופנה', 'FASHION', '#efe7e0', '#222222', 'clothes'], books: ['ספרים', 'BOOKS', '#3d2f6e', '#f2e2b3', 'books'],
  icecream: ['גלידה', 'GELATO', '#f6b8cf', '#6b2141', 'fruit'], bar: ['בר', 'BAR', '#22152b', '#ff4fa3', 'bar'],
  flowers: ['פרחים', 'FLOWERS', '#3c8a3c', '#ffffff', 'flowers'], shoes: ['נעליים', 'SHOES', '#2b2b2b', '#f0f0f0', 'shoes'],
  burger: ['המבורגר', 'BURGER', '#e8a417', '#3a1a08', 'food'], restaurant: ['מסעדה', 'RESTAURANT', '#5a1f1f', '#f3dca0', 'counter'],
  jewelry: ['תכשיטים', 'JEWELRY', '#0f2a3f', '#e6c66a', 'white'], optician: ['אופטיקה', 'OPTICS', '#0d5c8c', '#ffffff', 'white'],
  butcher: ['אטליז', 'BUTCHER', '#8c1d1d', '#ffffff', 'food'], wine: ['יין', 'WINE', '#5b1030', '#f0d7a0', 'bottles'],
  hardware: ['כלי בית', 'HARDWARE', '#d9791e', '#1c1c1c', 'shelves'], bank: ['בנק', 'BANK', '#0e3d6b', '#ffffff', 'white'],
  hummus: ['חומוס', 'HUMMUS', '#b8860b', '#fffbe8', 'food'], laundry: ['מכבסה', 'LAUNDRY', '#3aa1c9', '#ffffff', 'white'],
  shop: ['חנות', 'SHOP', '#4a4f8c', '#ffffff', 'clothes'], hotel: ['מלון', 'HOTEL', '#1d2a44', '#e8d29a', 'counter'],
  gym: ['חדר כושר', 'GYM', '#111111', '#7ee04a', 'white'], culture: ['תרבות', 'GALLERY', '#f2f0ea', '#b3262e', 'white'],
  spices: ['תבלינים', 'SPICES', '#8a3b12', '#ffd27a', 'spices'], deli: ['מעדנייה', 'DELI', '#2f4f2f', '#f5e6c0', 'counter'],
};
// the colours a shop's own name sign is painted in, by kind: [board, letters, style]
// style: 'board' painted board, 'box' white light box, 'neon' dark with glowing letters, 'wood' wooden board, 'brass' dark with gold
export function signLook(kind, seed) {
  if (kind === 'banner_red') return ['#d32f2f', '#ffffff', 'board'];
  if (kind === 'banner_yellow') return ['#f2d21d', '#1e4fb4', 'board'];
  if (kind === 'landmark') return ['#ffffff', '#1d2a44', 'box'];
  const L = SHOP_LOOK[kind] || SHOP_LOOK.shop;
  const styles = { bar: 'neon', icecream: 'box', pharmacy: 'box', optician: 'box', bank: 'box', jewelry: 'brass', hotel: 'brass', wine: 'brass',
    cafe: 'wood', bakery: 'wood', restaurant: 'wood', spices: 'wood', deli: 'wood', gym: 'neon', sushi: 'neon', culture: 'box' };
  const pick = styles[kind] && seed < 0.7 ? styles[kind] : ['board', 'board', 'box', 'neon', 'wood'][Math.floor(seed * 5)];
  return [L[2], L[3], pick];
}

export function buildAtlas() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = S;
  const g = canvas.getContext('2d');
  g.fillStyle = '#888'; g.fillRect(0, 0, S, S);
  const cells = {};
  let cx = 0, cy = 0, rowH = 0;
  // cell rectangle as [u0, v0, du, dv] (v from the bottom, like WebGL)
  function add(name, w, h, draw) {
    if (cx + w + PAD * 2 > S) { cx = 0; cy += rowH; rowH = 0; }
    const x = cx + PAD, y = cy + PAD;
    g.save(); g.translate(x, y); g.beginPath(); g.rect(0, 0, w, h); g.clip();
    draw(g, w, h, rng(name.split('').reduce((a, c) => a * 31 + c.charCodeAt(0), 7)));
    g.restore();
    // copy the opposite edge into the gutter, so tiled pictures stay seamless when blurred at a distance
    g.drawImage(canvas, x + w - PAD, y, PAD, h, x - PAD, y, PAD, h);
    g.drawImage(canvas, x, y, PAD, h, x + w, y, PAD, h);
    g.drawImage(canvas, x - PAD, y + h - PAD, w + PAD * 2, PAD, x - PAD, y - PAD, w + PAD * 2, PAD);
    g.drawImage(canvas, x - PAD, y, w + PAD * 2, PAD, x - PAD, y + h, w + PAD * 2, PAD);
    if (y + h > S) console.warn('[city] atlas full: ' + name);
    cells[name] = [x / S, 1 - (y + h) / S, w / S, h / S];
    cx += w + PAD * 2; rowH = Math.max(rowH, h + PAD * 2);
  }

  // ---- little painting helpers ----
  const R = (x, c, a, b, w, h) => { x.fillStyle = c; x.fillRect(a, b, w, h); };
  const speckle = (x, w, h, r, n, colors, size = 1) => { for (let i = 0; i < n; i++) { x.fillStyle = colors[Math.floor(r() * colors.length)]; x.fillRect(r() * w, r() * h, size, size); } };
  const stains = (x, w, h, r, n, alpha = 0.06, color = '60,50,40') => {
    for (let i = 0; i < n; i++) {
      const sx = r() * w, sw = 2 + r() * 10, sh = h * (0.2 + r() * 0.8);
      const gr = x.createLinearGradient(0, 0, 0, sh);
      gr.addColorStop(0, `rgba(${color},${alpha * 1.6})`); gr.addColorStop(1, `rgba(${color},0)`);
      x.fillStyle = gr; x.fillRect(sx, 0, sw, sh);
    }
  };
  const plaster = (x, w, h, r, base = '#f4f1ea', dirt = 0.05) => {
    R(x, base, 0, 0, w, h);
    speckle(x, w, h, r, w * h / 18, ['rgba(0,0,0,.035)', 'rgba(255,255,255,.08)', 'rgba(120,100,80,.05)'], 2);
    stains(x, w, h, r, Math.round(w / 24), dirt);
  };
  const glass = (x, a, b, w, h, light = false) => {
    const gr = x.createLinearGradient(a, b, a + w, b + h);
    gr.addColorStop(0, light ? '#8fb3c9' : '#2b3d4d'); gr.addColorStop(0.55, light ? '#c7dce8' : '#3d566b'); gr.addColorStop(1, light ? '#7fa0b6' : '#22313e');
    x.fillStyle = gr; x.fillRect(a, b, w, h);
    x.fillStyle = 'rgba(255,255,255,.18)'; x.beginPath(); x.moveTo(a + w * 0.15, b); x.lineTo(a + w * 0.35, b); x.lineTo(a + w * 0.1, b + h); x.lineTo(a, b + h); x.lineTo(a, b + h * 0.6); x.fill();
  };
  const shutters = (x, a, b, w, h, color) => {
    R(x, color, a, b, w, h);
    x.fillStyle = 'rgba(0,0,0,.25)';
    for (let i = b + 3; i < b + h; i += 4) x.fillRect(a + 1, i, w - 2, 1);
    R(x, 'rgba(0,0,0,.35)', a + w / 2 - 0.5, b, 1, h);
  };
  const trisim = (x, a, b, w, h, down) => {   // the plastic roller shutter, pulled part way down
    glass(x, a, b, w, h);
    const d = h * down;
    R(x, '#d8d6cf', a, b, w, d);
    x.fillStyle = 'rgba(0,0,0,.13)';
    for (let i = b + 2; i < b + d; i += 3) x.fillRect(a, i, w, 1);
    R(x, '#b9b6ad', a, b + d - 2, w, 2);
    R(x, '#c9c6be', a - 2, b - 5, w + 4, 5);   // the shutter box above the window
  };
  const acUnit = (x, a, b, s = 1) => {
    R(x, '#e9e9e4', a, b, 22 * s, 14 * s); R(x, '#b5b5ae', a, b + 13 * s, 22 * s, 1.5 * s);
    x.strokeStyle = '#9a9a92'; x.lineWidth = 1; x.beginPath(); x.arc(a + 8 * s, b + 7 * s, 5 * s, 0, 7); x.stroke();
    for (let i = 0; i < 4; i++) R(x, '#b0b0a8', a + 15 * s, b + (3 + i * 2.6) * s, 5 * s, 1);
  };
  const arch = (x, a, b, w, h, fill) => {
    x.fillStyle = fill; x.beginPath(); x.moveTo(a, b + h); x.lineTo(a, b + w / 2); x.arc(a + w / 2, b + w / 2, w / 2, Math.PI, 0); x.lineTo(a + w, b + h); x.fill();
  };

  // ---- walls: one floor high, tinted by the building's colour ----
  add('bauhaus', 256, 128, (x, w, h, r) => {   // 6.4 m: long ribbon windows and a deep balcony shadow
    plaster(x, w, h, r, '#f7f5f0');
    R(x, '#dcd8cf', 0, 92, w, 6); R(x, 'rgba(0,0,0,.18)', 0, 98, w, 3);
    for (const a of [14, 136]) { glass(x, a, 34, 106, 46); R(x, '#f0eee8', a, 32, 106, 3); for (let k = 1; k < 4; k++) R(x, '#e8e5dd', a + k * 26.5, 34, 2, 46); R(x, '#d0ccc2', a - 2, 80, 110, 4); }
  });
  add('bauhaus2', 128, 128, (x, w, h, r) => {  // 3.2 m: a square window under a thin concrete shade
    plaster(x, w, h, r, '#f6f4ee');
    R(x, '#d9d5cb', 20, 26, 88, 5); R(x, 'rgba(0,0,0,.15)', 22, 31, 84, 4);
    glass(x, 30, 36, 68, 52); R(x, '#eeebe4', 62, 36, 3, 52); R(x, '#cfcac0', 28, 88, 72, 4);
  });
  add('old', 128, 128, (x, w, h, r) => {       // older plaster with green wooden shutters
    plaster(x, w, h, r, '#f2ede2', 0.08);
    R(x, '#e2dccd', 34, 22, 60, 4);
    glass(x, 44, 30, 40, 62); shutters(x, 28, 30, 16, 62, '#4f7f5f'); shutters(x, 84, 30, 16, 62, '#4f7f5f');
    R(x, '#d6cfbf', 30, 92, 68, 5);
  });
  add('old2', 128, 128, (x, w, h, r) => {      // the same with brown shutters half closed
    plaster(x, w, h, r, '#f5f0e6', 0.08);
    glass(x, 44, 32, 40, 58); shutters(x, 44, 32, 20, 58, '#7d6a52'); shutters(x, 64, 32, 20, 34, '#7d6a52');
    R(x, '#d6cfbf', 34, 92, 60, 5); R(x, '#e4ddcf', 34, 24, 60, 5);
  });
  add('glass', 128, 128, (x, w, h, r) => {
    const gr = x.createLinearGradient(0, 0, w, h);
    gr.addColorStop(0, '#5d88a8'); gr.addColorStop(0.5, '#a9c9de'); gr.addColorStop(1, '#4f7b9c');
    x.fillStyle = gr; x.fillRect(0, 0, w, h);
    R(x, 'rgba(255,255,255,.25)', 0, 0, w, 8); R(x, '#dfe7ec', 0, 0, w, 3); R(x, '#dfe7ec', 0, 0, 3, h); R(x, '#dfe7ec', 63, 0, 2, h);
    R(x, 'rgba(20,40,60,.25)', 0, 100, w, 28);
  });
  add('hotel', 256, 128, (x, w, h, r) => {     // seafront hotel: a balcony with glass rails on every floor
    glass(x, 0, 0, w, h);
    R(x, '#f4f4f2', 0, 84, w, 10); R(x, 'rgba(190,220,235,.75)', 0, 94, w, 22); R(x, '#f4f4f2', 0, 114, w, 3);
    for (let i = 0; i < w; i += 64) R(x, '#f4f4f2', i, 0, 6, h);
  });
  add('jaffa', 128, 128, (x, w, h, r) => {     // sandstone blocks and an arched window
    R(x, '#e2cfa6', 0, 0, w, h);
    for (let row = 0; row < 8; row++) for (let col = -1; col < 5; col++) {
      const bx = col * 32 + (row % 2) * 16, by = row * 16;
      x.fillStyle = `hsl(${36 + r() * 8},${35 + r() * 15}%,${70 + r() * 12}%)`; x.fillRect(bx + 1, by + 1, 30, 14);
    }
    speckle(x, w, h, r, 500, ['rgba(90,70,40,.12)', 'rgba(255,255,255,.12)'], 2);
    arch(x, 38, 26, 52, 78, '#cdb487'); arch(x, 42, 30, 44, 74, '#3a4b55');
    R(x, '#2f6f86', 42, 70, 44, 3); R(x, '#2f6f86', 63, 46, 2, 58); R(x, '#bfa77a', 34, 104, 60, 5);
  });
  add('pastel', 128, 128, (x, w, h, r) => {    // Neve Tzedek: tall window, blue wooden shutters, a cornice
    plaster(x, w, h, r, '#f7f2ea', 0.04);
    R(x, '#ffffff', 0, 6, w, 4);
    glass(x, 46, 24, 36, 76); shutters(x, 28, 24, 18, 76, '#5d8fb0'); shutters(x, 82, 24, 18, 76, '#5d8fb0');
    R(x, '#ffffff', 26, 18, 76, 6); R(x, '#e8e1d6', 28, 100, 72, 5);
  });
  add('worn', 128, 128, (x, w, h, r) => {      // Florentin: tired plaster, a barred window, an air conditioner
    plaster(x, w, h, r, '#e6e0d3', 0.12);
    for (let i = 0; i < 4; i++) { x.fillStyle = `rgba(150,140,120,${0.08 + r() * 0.1})`; x.fillRect(r() * w, r() * h, 20 + r() * 40, 10 + r() * 30); }
    glass(x, 34, 28, 52, 50); x.fillStyle = '#4a4a48'; for (let i = 36; i < 86; i += 8) x.fillRect(i, 26, 2, 54); x.fillRect(32, 50, 56, 2);
    acUnit(x, 92, 62, 1.2); R(x, '#888', 104, 79, 1, 30);
    R(x, '#cfc7b6', 30, 80, 60, 4);
  });
  add('sixties', 128, 128, (x, w, h, r) => {   // the north: roller shutters (trisim), a concrete band, a/c units
    plaster(x, w, h, r, '#efece4', 0.06);
    R(x, '#d9d5ca', 0, 104, w, 8); R(x, 'rgba(0,0,0,.12)', 0, 112, w, 3);
    trisim(x, 16, 34, 56, 56, 0.35 + r() * 0.4);
    acUnit(x, 86, 70, 1.25); R(x, '#888', 99, 87, 1, 20);
    R(x, '#d4d0c6', 14, 90, 60, 4);
  });
  add('modern', 128, 128, (x, w, h, r) => {    // a new block (2000s on): white render, big glazing, glass balcony rails
    plaster(x, w, h, r, '#f6f6f4', 0.02);
    glass(x, 10, 18, 108, 84, true); R(x, '#e8e8e6', 62, 18, 4, 84);
    R(x, 'rgba(200,225,235,.55)', 4, 74, 120, 30); R(x, '#d0d6da', 4, 72, 120, 3); R(x, '#bfc6cb', 0, 108, w, 6);
  });
  add('eclectic', 128, 128, (x, w, h, r) => {  // the 1920s eclectic houses: arched windows, ornament bands, ochre plaster
    plaster(x, w, h, r, '#f3e6cc', 0.09);
    R(x, '#e2cfa8', 0, 8, w, 6); R(x, '#d9c39a', 0, 112, w, 5);
    for (const a of [22, 72]) { arch(x, a - 3, 27, 40, 68, '#e7d6b4'); arch(x, a, 30, 34, 62, '#4f6f8f'); glass(x, a + 3, 50, 28, 40); R(x, '#7a5a3a', a + 16, 30, 2, 62); }
    R(x, '#cdb68c', 16, 96, 96, 4);
  });
  add('stair', 64, 128, (x, w, h, r) => {      // the stairwell's tall strip of glass blocks / thermometer window
    R(x, '#f1efe9', 0, 0, w, h);
    R(x, '#b9c9cf', 14, 0, 36, h);
    for (let i = 4; i < h; i += 9) R(x, '#dfe9ec', 16, i, 32, 6);
    R(x, '#e7e3da', 12, 0, 2, h); R(x, '#e7e3da', 50, 0, 2, h);
  });
  add('rocks', 128, 128, (x, w, h, r) => {     // breakwater boulders
    R(x, '#8d877c', 0, 0, w, h);
    for (let i = 0; i < 40; i++) {
      const cx = r() * w, cy = r() * h, rr = 5 + r() * 11, g = 110 + r() * 70;
      x.fillStyle = `rgb(${g},${g - 6},${g - 14})`; x.beginPath(); x.ellipse(cx, cy, rr, rr * (0.6 + r() * 0.4), r() * 3, 0, 7); x.fill();
      x.fillStyle = 'rgba(255,255,255,.12)'; x.beginPath(); x.ellipse(cx - rr * 0.2, cy - rr * 0.25, rr * 0.5, rr * 0.3, 0, 0, 7); x.fill();
    }
    speckle(x, w, h, r, 1500, ['rgba(0,0,0,.12)', 'rgba(255,255,255,.08)'], 2);
  });
  add('deck', 256, 128, (x, w, h, r) => {      // the wavy wooden deck of the old port
    R(x, '#b98a5a', 0, 0, w, h);
    for (let y = 0; y < h; y += 8) { R(x, `rgba(60,35,15,${0.25 + r() * 0.15})`, 0, y, w, 1.5); R(x, `rgba(255,230,190,${0.05 + r() * 0.08})`, 0, y + 2, w, 3); }
    for (let i = 0; i < 40; i++) R(x, 'rgba(60,35,15,.35)', r() * w, Math.floor(r() * 16) * 8, 1.5, 8);
  });
  add('sixties2', 128, 128, (x, w, h, r) => {
    plaster(x, w, h, r, '#ece7dc', 0.06);
    R(x, '#d6d1c5', 0, 104, w, 8);
    trisim(x, 34, 32, 60, 58, 0.75);
    acUnit(x, 6, 74, 1.1);
  });
  add('templer', 128, 128, (x, w, h, r) => {   // Sarona: cream stone, green shutters under a round arch
    R(x, '#efe2c4', 0, 0, w, h);
    speckle(x, w, h, r, 900, ['rgba(120,100,60,.08)', 'rgba(255,255,255,.15)'], 2);
    arch(x, 40, 22, 48, 82, '#d9c9a4'); arch(x, 44, 26, 40, 78, '#3d4b45');
    shutters(x, 44, 46, 20, 58, '#5e8a4f'); shutters(x, 64, 46, 20, 58, '#5e8a4f'); R(x, '#cdbb94', 36, 104, 56, 5);
  });
  add('hangar', 256, 128, (x, w, h, r) => {    // corrugated metal
    R(x, '#c8ced2', 0, 0, w, h);
    for (let i = 0; i < w; i += 8) { R(x, 'rgba(255,255,255,.35)', i, 0, 3, h); R(x, 'rgba(0,0,0,.12)', i + 5, 0, 2, h); }
    stains(x, w, h, r, 12, 0.08, '90,70,50');
    for (let i = 20; i < w; i += 84) { R(x, '#3c5061', i, 30, 40, 24); R(x, '#dfe4e6', i - 2, 28, 44, 2); }
  });
  add('mall', 128, 128, (x, w, h, r) => {      // brutalist concrete with a narrow window slot
    R(x, '#b9a690', 0, 0, w, h);
    speckle(x, w, h, r, 1800, ['rgba(0,0,0,.06)', 'rgba(255,255,255,.06)'], 2);
    for (let i = 0; i < h; i += 16) R(x, 'rgba(0,0,0,.08)', 0, i, w, 1);
    R(x, '#3b3f44', 10, 56, 108, 14); R(x, '#a3907a', 0, 70, w, 4);
  });
  add('cityhall', 128, 128, (x, w, h, r) => { // a grid of deep concrete frames
    R(x, '#d7d2c6', 0, 0, w, h);
    for (const a of [6, 70]) { R(x, '#6f7a80', a, 14, 52, 92); glass(x, a + 6, 20, 40, 80); R(x, '#c9c3b5', a - 4, 106, 60, 8); }
  });
  add('concrete', 128, 128, (x, w, h, r) => plaster(x, w, h, r, '#cfcac0', 0.1));
  add('stonewall', 128, 128, (x, w, h, r) => {
    R(x, '#d8c49a', 0, 0, w, h);
    for (let row = 0; row < 8; row++) for (let col = -1; col < 5; col++) { x.fillStyle = `hsl(${34 + r() * 10},${28 + r() * 18}%,${62 + r() * 16}%)`; x.fillRect(col * 32 + (row % 2) * 16 + 1, row * 16 + 1, 30, 14); }
  });

  // ---- ground floors (3.2 m wide, a 3.6 m floor) ----
  add('entrance', 128, 144, (x, w, h, r) => {
    plaster(x, w, h, r, '#ece8df', 0.08);
    R(x, '#cfc9bc', 0, 136, w, 8);
    R(x, '#8b8578', 36, 34, 56, 110); glass(x, 42, 40, 44, 104, true); R(x, '#5a5a55', 62, 40, 2, 104);
    R(x, '#1d4f9c', 96, 50, 20, 14); x.fillStyle = '#fff'; x.font = 'bold 11px Arial'; x.textAlign = 'center'; x.fillText(String(2 + Math.floor(r() * 120)), 106, 61);
    for (let i = 0; i < 3; i++) R(x, '#7a7a72', 8, 70 + i * 12, 18, 9);
  });
  add('shutter', 128, 144, (x, w, h, r) => {   // a shop with its metal shutter rolled down
    plaster(x, w, h, r, '#e3ddd0', 0.1);
    R(x, '#9fa3a3', 8, 30, 112, 114);
    for (let i = 32; i < 144; i += 5) { R(x, 'rgba(255,255,255,.3)', 8, i, 112, 1); R(x, 'rgba(0,0,0,.15)', 8, i + 3, 112, 1); }
    R(x, '#7c8080', 6, 24, 116, 8); stains(x, w, h, r, 6, 0.08);
  });
  for (let k = 0; k < 3; k++) add('graffiti' + k, 128, 144, (x, w, h, r) => {
    plaster(x, w, h, r, k === 1 ? '#d9d2c3' : '#e6dfd2', 0.12);
    if (k !== 2) { R(x, '#8f9393', 6, 34, 116, 110); for (let i = 36; i < 144; i += 5) R(x, 'rgba(0,0,0,.14)', 6, i, 116, 1); }
    const cols = ['#ff3d7f', '#ffd400', '#00c2ff', '#7cff4f', '#ff7a00', '#9b5cff', '#111', '#fff'];
    for (let i = 0; i < 6; i++) {
      x.strokeStyle = cols[Math.floor(r() * cols.length)]; x.lineWidth = 3 + r() * 7; x.lineCap = 'round'; x.beginPath();
      let px = r() * w, py = 50 + r() * 80; x.moveTo(px, py);
      for (let j = 0; j < 4; j++) { const nx = px + (r() - 0.5) * 70, ny = 45 + r() * 90; x.quadraticCurveTo(px + (r() - 0.5) * 60, py + (r() - 0.5) * 60, nx, ny); px = nx; py = ny; }
      x.stroke();
    }
    x.font = `bold ${22 + Math.floor(r() * 10)}px Impact, Arial Black, sans-serif`; x.textAlign = 'center';
    const word = ['ZEK', 'TLV', 'WOW', 'ROX', 'KAV', 'BOOM'][Math.floor(r() * 6)];
    x.lineWidth = 5; x.strokeStyle = '#111'; x.strokeText(word, 64, 100); x.fillStyle = cols[Math.floor(r() * 6)]; x.fillText(word, 64, 100);
  });
  add('pilotis', 128, 144, (x, w, h, r) => {   // the shaded open ground floor under a building on columns
    R(x, '#7d7a72', 0, 0, w, h); R(x, '#6b6861', 0, 110, w, 34);
    R(x, '#8f8a7f', 30, 30, 50, 114); glass(x, 36, 36, 38, 108, true);
    R(x, '#55524c', 90, 96, 26, 30); R(x, '#3c6e9a', 92, 98, 22, 4);
  });
  add('archshop', 128, 144, (x, w, h, r) => {  // Jaffa: a stone arch with a wooden door
    R(x, '#d9c39a', 0, 0, w, h);
    for (let row = 0; row < 9; row++) for (let col = -1; col < 5; col++) { x.fillStyle = `hsl(${36 + r() * 8},${32 + r() * 14}%,${66 + r() * 12}%)`; x.fillRect(col * 32 + (row % 2) * 16 + 1, row * 16 + 1, 30, 14); }
    arch(x, 22, 26, 84, 118, '#bba277'); arch(x, 28, 32, 72, 112, '#5b3a22');
    for (let i = 34; i < 100; i += 9) R(x, 'rgba(0,0,0,.2)', i, 70, 2, 74);
    R(x, '#2f6f86', 28, 66, 72, 4);
  });
  add('hangardoor', 256, 144, (x, w, h, r) => {
    R(x, '#c8ced2', 0, 0, w, h);
    for (let i = 0; i < w; i += 8) R(x, 'rgba(255,255,255,.3)', i, 0, 3, h);
    R(x, '#24313b', 40, 30, 176, 114); glass(x, 50, 40, 156, 104, true);
    for (let i = 50; i < 206; i += 39) R(x, '#d8dde0', i, 40, 3, 104);
  });
  add('templerdoor', 128, 144, (x, w, h, r) => {
    R(x, '#efe2c4', 0, 0, w, h); speckle(x, w, h, r, 900, ['rgba(120,100,60,.08)'], 2);
    arch(x, 34, 30, 60, 114, '#d9c9a4'); arch(x, 38, 34, 52, 110, '#6d4a2c'); R(x, '#5a3c22', 63, 60, 2, 84);
  });

  // ---- shop fronts (5.5 m wide, one floor high): a hand-lettered sign over a lit window and a door ----
  for (const [kind, [he, en, bg, fg, inside]] of Object.entries(SHOP_LOOK)) {
    add('shop_' + kind, 256, 168, (x, w, h, r) => {
      R(x, '#e4dfd4', 0, 0, w, h);
      // the sign board
      R(x, bg, 4, 6, w - 8, 44); R(x, 'rgba(255,255,255,.18)', 4, 6, w - 8, 3); R(x, 'rgba(0,0,0,.3)', 4, 48, w - 8, 3);
      x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle'; x.direction = 'rtl';
      x.font = `bold ${he.length > 7 ? 24 : 28}px "Noto Sans Hebrew", Arial, sans-serif`; x.fillText(he, w / 2 + 34, 29, 150);
      x.direction = 'ltr'; x.font = 'bold 13px Arial, sans-serif'; x.fillText(en, 44, 29, 76);
      if (kind === 'pharmacy') { R(x, '#1f8a4c', w - 34, 14, 8, 28); R(x, '#1f8a4c', w - 44, 24, 28, 8); }
      // frame, shop window with a warm lit inside, door
      R(x, '#3b3f44', 4, 54, w - 8, 114);
      const lit = x.createLinearGradient(0, 60, 0, 168);
      lit.addColorStop(0, '#fff3d6'); lit.addColorStop(1, '#d9b98a');
      x.fillStyle = lit; x.fillRect(10, 60, 168, 102);
      paintInside(x, inside, 10, 60, 168, 102, r);
      x.fillStyle = 'rgba(255,255,255,.22)'; x.beginPath(); x.moveTo(30, 60); x.lineTo(70, 60); x.lineTo(30, 162); x.lineTo(10, 162); x.lineTo(10, 110); x.fill();
      R(x, '#5c6167', 10, 108, 168, 3);
      R(x, '#2a2d31', 186, 60, 62, 108); glass(x, 192, 66, 50, 102, true); R(x, '#c9c9c9', 232, 112, 3, 12);
      x.fillStyle = bg; x.font = 'bold 10px Arial'; x.textAlign = 'center'; x.fillText(r() < 0.5 ? 'פתוח' : 'OPEN', 217, 80);
    });
  }
  function paintInside(x, kind, a, b, w, h, r) {
    const shelf = (y) => R(x, '#8a6a48', a + 4, y, w - 8, 3);
    const dots = (y, cols, size = 7) => { for (let i = a + 8; i < a + w - 8; i += size + 2) { x.fillStyle = cols[Math.floor(r() * cols.length)]; x.fillRect(i, y - size, size, size); } };
    if (kind === 'shelves' || kind === 'bottles' || kind === 'books') {
      for (const y of [b + 30, b + 58, b + 86]) { shelf(y); dots(y, kind === 'bottles' ? ['#5b1030', '#2c5e2a', '#c9b458', '#8c1d1d'] : kind === 'books' ? ['#3d2f6e', '#a33', '#2a6', '#d94', '#246'] : ['#e33', '#fc3', '#3a5', '#36c', '#f80', '#fff'], kind === 'books' ? 5 : 8); }
    } else if (kind === 'food' || kind === 'counter' || kind === 'bar') {
      R(x, kind === 'bar' ? '#3a2433' : '#9b7651', a, b + 62, w, 40); R(x, '#d8d8d8', a, b + 60, w, 4);
      if (kind === 'food') for (let i = 0; i < 6; i++) { x.fillStyle = ['#e8c55a', '#e05a3a', '#5aa83a', '#f2f2e0', '#c8742a'][i % 5]; x.beginPath(); x.arc(a + 18 + i * 26, b + 58, 9, Math.PI, 0); x.fill(); }
      for (let i = 0; i < 3; i++) { R(x, '#3a3a3a', a + 30 + i * 52, b, 2, 18); x.fillStyle = '#ffd98a'; x.beginPath(); x.arc(a + 31 + i * 52, b + 20, 6, Math.PI, 0); x.fill(); }
      if (kind === 'bar') dots(b + 40, ['#ff4fa3', '#4fd1ff', '#ffe14f'], 5);
    } else if (kind === 'clothes' || kind === 'shoes') {
      R(x, '#777', a + 6, b + 14, w - 12, 2);
      for (let i = a + 12; i < a + w - 16; i += 18) { x.fillStyle = `hsl(${r() * 360},45%,${45 + r() * 25}%)`; x.fillRect(i, b + 16, 14, kind === 'shoes' ? 8 : 40); }
      if (kind === 'shoes') for (const y of [b + 50, b + 80]) { shelf(y); dots(y, ['#222', '#a55', '#eee', '#c84'], 9); }
    } else if (kind === 'bread' || kind === 'fruit' || kind === 'flowers') {
      shelf(b + 60); shelf(b + 88);
      const cols = kind === 'bread' ? ['#c8842a', '#e0a64a', '#a8641e'] : kind === 'flowers' ? ['#e33', '#fc3', '#f6c', '#fff', '#a3f'] : ['#f80', '#e33', '#fc3', '#3a5'];
      for (const y of [b + 60, b + 88]) for (let i = a + 10; i < a + w - 10; i += 11) { x.fillStyle = cols[Math.floor(r() * cols.length)]; x.beginPath(); x.arc(i, y - 5, 5, 0, 7); x.fill(); }
    } else if (kind === 'spices') {
      shelf(b + 50); shelf(b + 88);
      for (const y of [b + 50, b + 88]) for (let i = a + 8; i < a + w - 14; i += 16) { x.fillStyle = ['#c0392b', '#e67e22', '#f1c40f', '#8e6b3a', '#6b8e23', '#a0522d'][Math.floor(r() * 6)]; x.beginPath(); x.moveTo(i, y); x.lineTo(i + 7, y - 14); x.lineTo(i + 14, y); x.fill(); }
    } else if (kind === 'screens') {
      for (let i = 0; i < 6; i++) { R(x, '#111', a + 10 + i * 26, b + 30, 18, 32); R(x, `hsl(${r() * 360},70%,60%)`, a + 12 + i * 26, b + 33, 14, 26); }
      R(x, '#fff', a, b + 70, w, 32);
    } else if (kind === 'mirror') {
      for (let i = 0; i < 3; i++) { R(x, '#cfe2ea', a + 16 + i * 52, b + 14, 36, 44); R(x, '#222', a + 22 + i * 52, b + 66, 24, 30); }
    } else {   // white counters and shelves (pharmacy, bank, optician...)
      R(x, '#f4f6f6', a, b, w, h); for (const y of [b + 28, b + 54]) { R(x, '#c9d3d6', a + 4, y, w - 8, 3); dots(y, ['#1f8a4c', '#3aa1c9', '#eee', '#e33'], 6); }
      R(x, '#dfe6e8', a, b + 70, w, 32);
    }
  }

  // ---- roofs, ground, kerbs, awnings ----
  add('roof', 256, 256, (x, w, h, r) => {
    R(x, '#bdb8ae', 0, 0, w, h);
    speckle(x, w, h, r, 4000, ['rgba(0,0,0,.05)', 'rgba(255,255,255,.08)'], 2);
    for (let i = 0; i < 8; i++) { x.fillStyle = `rgba(40,40,40,${0.06 + r() * 0.08})`; x.beginPath(); x.ellipse(r() * w, r() * h, 10 + r() * 40, 6 + r() * 20, r() * 3, 0, 7); x.fill(); }
    R(x, 'rgba(255,255,255,.25)', 0, 0, w, 3); R(x, 'rgba(255,255,255,.25)', 0, 0, 3, h);
  });
  add('tiles', 128, 128, (x, w, h, r) => {    // red clay roof tiles
    R(x, '#b5532e', 0, 0, w, h);
    for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) {
      x.fillStyle = `hsl(${12 + r() * 8},${55 + r() * 15}%,${38 + r() * 10}%)`;
      x.beginPath(); x.arc(col * 16 + (row % 2) * 8 + 8, row * 16 + 10, 8, 0, Math.PI); x.fill();
      R(x, 'rgba(0,0,0,.18)', 0, row * 16 + 15, w, 1);
    }
  });
  add('pavers', 256, 256, (x, w, h, r) => {   // interlocking pavers ("bechaton"), grey with a few reddish ones
    R(x, '#8f8b84', 0, 0, w, h);
    for (let row = 0; row < 16; row++) for (let col = 0; col < 8; col++) {
      const red = r() < 0.08;
      x.fillStyle = red ? `hsl(10,${25 + r() * 10}%,${52 + r() * 8}%)` : `hsl(40,${4 + r() * 5}%,${68 + r() * 10}%)`;
      const bx = col * 32 + (row % 2) * 16, by = row * 16;
      x.fillRect(bx + 1, by + 1, 30, 14);
      if (bx + 32 > w) x.fillRect(bx - w + 1, by + 1, 30, 14);
    }
    speckle(x, w, h, r, 2500, ['rgba(0,0,0,.06)', 'rgba(255,255,255,.06)'], 2);
  });
  add('asphalt', 256, 256, (x, w, h, r) => {
    R(x, '#8a8a8a', 0, 0, w, h);
    speckle(x, w, h, r, 9000, ['#7a7a7a', '#9a9a9a', '#858585', '#a5a5a5', '#6f6f6f'], 2);
    for (let i = 0; i < 6; i++) { x.strokeStyle = 'rgba(40,40,40,.25)'; x.lineWidth = 1; x.beginPath(); let px = r() * w, py = r() * h; x.moveTo(px, py); for (let j = 0; j < 5; j++) { px += (r() - 0.5) * 50; py += (r() - 0.5) * 50; x.lineTo(px, py); } x.stroke(); }
    for (let i = 0; i < 5; i++) { x.fillStyle = 'rgba(60,60,60,.15)'; x.beginPath(); x.ellipse(r() * w, r() * h, 20 + r() * 30, 8 + r() * 20, r() * 3, 0, 7); x.fill(); }
  });
  add('sand', 256, 256, (x, w, h, r) => {
    R(x, '#efdcac', 0, 0, w, h);
    speckle(x, w, h, r, 12000, ['#e6cf98', '#f6e7c0', '#dcc28a', '#fff3d8', '#cdb27a'], 2);
    for (let i = 0; i < 10; i++) { x.strokeStyle = 'rgba(180,150,90,.18)'; x.lineWidth = 2; x.beginPath(); const y = r() * h; x.moveTo(0, y); for (let k = 0; k <= w; k += 16) x.lineTo(k, y + Math.sin(k / 20 + i) * 4); x.stroke(); }
  });
  add('grass', 256, 256, (x, w, h, r) => {
    R(x, '#6fa34a', 0, 0, w, h);
    speckle(x, w, h, r, 9000, ['#5f9640', '#7fb357', '#88bd5c', '#557f38', '#9ac46a'], 2);
    for (let i = 0; i < 12; i++) { x.fillStyle = 'rgba(160,140,80,.12)'; x.beginPath(); x.ellipse(r() * w, r() * h, 8 + r() * 24, 6 + r() * 14, r() * 3, 0, 7); x.fill(); }
  });
  add('ground', 256, 256, (x, w, h, r) => {    // the bits between buildings: worn grass, dry earth, gravel
    R(x, '#9a9a78', 0, 0, w, h);
    speckle(x, w, h, r, 9000, ['#8f9270', '#a6a582', '#8a8a66', '#9fa07a', '#b0a98a'], 2);
    for (let i = 0; i < 18; i++) { x.fillStyle = r() < 0.6 ? `rgba(95,130,60,${0.25 + r() * 0.25})` : `rgba(170,150,115,${0.25 + r() * 0.2})`; x.beginPath(); x.ellipse(r() * w, r() * h, 10 + r() * 30, 6 + r() * 18, r() * 3, 0, 7); x.fill(); }
    speckle(x, w, h, r, 1500, ['rgba(60,90,40,.5)', 'rgba(200,190,160,.4)'], 3);
  });
  add('promenade', 256, 256, (x, w, h, r) => { // the seafront paving with its famous waves
    R(x, '#d9d2c4', 0, 0, w, h);
    speckle(x, w, h, r, 3000, ['rgba(0,0,0,.04)', 'rgba(255,255,255,.1)'], 2);
    x.lineWidth = 9;
    for (let i = -1; i < 5; i++) {
      x.strokeStyle = i % 2 ? '#c9a77c' : '#9fb0b6'; x.beginPath();
      for (let k = 0; k <= h; k += 4) x.lineTo(i * 64 + 32 + Math.sin(k / h * Math.PI * 4) * 18, k);
      x.stroke();
    }
  });
  add('plaza', 256, 256, (x, w, h, r) => {     // big light stone slabs
    R(x, '#cbc4b6', 0, 0, w, h);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { x.fillStyle = `hsl(40,${6 + r() * 6}%,${78 + r() * 8}%)`; x.fillRect(i * 64 + 1, j * 64 + 1, 62, 62); }
    speckle(x, w, h, r, 2000, ['rgba(0,0,0,.05)'], 2);
  });
  add('wood', 128, 128, (x, w, h, r) => {
    R(x, '#8a6440', 0, 0, w, h);
    for (let i = 0; i < 8; i++) { x.fillStyle = `hsl(28,${35 + r() * 15}%,${36 + r() * 12}%)`; x.fillRect(0, i * 16 + 1, w, 14); }
    speckle(x, w, h, r, 900, ['rgba(0,0,0,.1)'], 2);
  });
  add('bike', 128, 256, (x, w, h, r) => {      // a red bike lane with a white bicycle painted on it
    R(x, '#b64a3c', 0, 0, w, h); speckle(x, w, h, r, 3000, ['rgba(0,0,0,.08)', 'rgba(255,255,255,.06)'], 2);
    R(x, '#f2f2f2', 0, 0, 5, h); R(x, '#f2f2f2', w - 5, 0, 5, h);
    x.strokeStyle = '#f4f4f4'; x.lineWidth = 6; x.save(); x.translate(64, 128); x.rotate(Math.PI / 2);
    x.beginPath(); x.arc(-26, 10, 18, 0, 7); x.stroke(); x.beginPath(); x.arc(26, 10, 18, 0, 7); x.stroke();
    x.beginPath(); x.moveTo(-26, 10); x.lineTo(-6, -16); x.lineTo(20, -16); x.lineTo(26, 10); x.moveTo(-6, -16); x.lineTo(2, 10); x.lineTo(20, -16); x.moveTo(-10, -24); x.lineTo(0, -24); x.stroke();
    x.restore();
  });
  // kerbs: one metre per stripe. red-white = no stopping, blue-white = paid parking, grey = plain
  const kerb = (name, a, b) => add(name, 128, 32, (x, w, h, r) => { R(x, a, 0, 0, w / 2, h); R(x, b, w / 2, 0, w / 2, h); speckle(x, w, h, r, 300, ['rgba(0,0,0,.08)'], 2); R(x, 'rgba(0,0,0,.15)', 0, h - 4, w, 4); });
  kerb('kerb_rw', '#d23a2e', '#f4f4f0'); kerb('kerb_bw', '#2c62b8', '#f4f4f0'); kerb('kerb_grey', '#b7b4ad', '#c3c0b8');
  const stripes = (name, a, b) => add(name, 128, 64, (x, w) => { for (let i = 0; i < 8; i++) R(x, i % 2 ? b : a, i * 16, 0, 16, 64); R(x, 'rgba(0,0,0,.12)', 0, 54, w, 10); });
  stripes('awn0', '#d94f3d', '#f6f1e6'); stripes('awn1', '#2f7a4c', '#f6f1e6'); stripes('awn2', '#2c62b8', '#f6f1e6'); stripes('awn3', '#e8a417', '#f6f1e6');
  add('poster', 128, 192, (x, w, h, r) => {     // a bus-stop poster: a beach, a sun and nothing to sell
    const gr = x.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#3fa9e0'); gr.addColorStop(0.6, '#a6dcf2'); gr.addColorStop(0.61, '#f0d79c'); gr.addColorStop(1, '#e8c47a');
    x.fillStyle = gr; x.fillRect(0, 0, w, h);
    x.fillStyle = '#ffd23f'; x.beginPath(); x.arc(90, 40, 20, 0, 7); x.fill();
    R(x, '#1d5f8c', 0, 112, w, 6); R(x, '#fff', 0, 0, w, 6); R(x, '#fff', 0, h - 6, w, 6);
    x.fillStyle = '#d23a2e'; x.beginPath(); x.moveTo(30, 160); x.lineTo(60, 128); x.lineTo(90, 160); x.fill();
  });
  add('water', 32, 32, (x, w, h, r) => { R(x, '#ffffff', 0, 0, w, h); });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return { tex, cells, canvas };
}

// Lambert material whose texture coordinates repeat inside one cell of the atlas: uv counts tiles, `cell` says where.
export function atlasMaterial(tex, opts = {}) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, map: tex, side: THREE.DoubleSide, ...opts });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 cell;\nvarying vec4 vCell;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvCell = cell;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vCell;')
      .replace('#include <map_fragment>', `
        vec2 tuv = vCell.xy + fract(vMapUv) * vCell.zw;
        vec4 sampledDiffuseColor = textureGrad(map, tuv, dFdx(vMapUv) * vCell.zw, dFdy(vMapUv) * vCell.zw);
        diffuseColor *= sampledDiffuseColor;`);
  };
  m.customProgramCacheKey = () => 'atlas' + (opts.polygonOffset ? 'o' : '');
  return m;
}

// Newly painted slots of the sign pictures are sent to the graphics chip one small piece at a time (render/gfx.js
// sets how); until then, or if that is not possible, the whole picture is sent again.
let UPLOAD = null;
export function setSlotUploader(fn) { UPLOAD = fn; }
// The slot goes up as plain bytes (turned upside down here, as the texture is): handing WebGL a canvas instead made
// the browser wait for the graphics chip now and then (20-30 ms a sign).
const scratch = new Map();
function sendSlots(tex, canvas, list) {
  if (!list.length) return;
  if (!UPLOAD || typeof document === 'undefined') { tex.needsUpdate = true; return; }
  const g = canvas.getContext('2d', { willReadFrequently: true });
  for (let k = 0; k < list.length; k++) {
    const [ox, oy, w, h] = list[k], key = w + 'x' + h;
    let sc = scratch.get(key);
    if (!sc) { sc = { w, h, data: new Uint8Array(w * h * 4) }; scratch.set(key, sc); }
    const src = g.getImageData(ox, oy, w, h).data, row = w * 4;
    for (let y = 0; y < h; y++) sc.data.set(src.subarray((h - 1 - y) * row, (h - y) * row), y * row);
    if (!UPLOAD(tex, sc, ox, canvas.height - oy - h, k === list.length - 1)) { tex.needsUpdate = true; return; }
  }
}

// The street-name plates: one 2048² picture with slots that chunks borrow and give back.
export function signBoard() {
  const W = 256, H = 40, cols = S / W, rows = Math.floor(S / H);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = S;
  const g = canvas.getContext('2d', { willReadFrequently: true });   // kept in main memory: copying a slot out never waits for the GPU
  g.fillStyle = '#1456a8'; g.fillRect(0, 0, S, S);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const slots = new Map(), free = [];
  for (let i = cols * rows - 1; i >= 0; i--) free.push(i);
  function take(en, he) {
    const key = en + '|' + he;
    let s = slots.get(key);
    if (s) { s.refs++; return s.uv; }
    if (!free.length) return null;
    const i = free.pop(), ox = (i % cols) * W, oy = Math.floor(i / cols) * H;
    g.fillStyle = '#1456a8'; g.fillRect(ox, oy, W, H);
    g.strokeStyle = '#fff'; g.lineWidth = 2; g.strokeRect(ox + 3, oy + 3, W - 6, H - 6);
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.direction = 'rtl'; g.font = 'bold 19px "Noto Sans Hebrew", Arial, sans-serif'; g.fillText(he || en, ox + W / 2, oy + 15, W - 16);
    g.direction = 'ltr'; g.font = 'bold 11px Arial, sans-serif'; g.fillText(en, ox + W / 2, oy + 31, W - 16);
    sendSlots(tex, canvas, [[ox, oy, W, H]]);
    s = { i, refs: 1, uv: [ox / S, 1 - (oy + H) / S, W / S, H / S] };
    slots.set(key, s);
    return s.uv;
  }
  function give(en, he) {
    const key = en + '|' + he, s = slots.get(key);
    if (s && --s.refs <= 0) { slots.delete(key); free.push(s.i); }
  }
  return { tex, take, give };
}

// A picture made of equal slots that chunks borrow while they are built and give back when they are dropped: the shop
// name signs and the house-number plates are painted into it on demand. When it is full, take() says null and the
// caller falls back to something plain. One texture for all chunks keeps it to one draw call per chunk.
function slotPool(width, height, sw, sh, paint) {
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const g = canvas.getContext('2d', { willReadFrequently: true });   // kept in main memory: copying a slot out never waits for the GPU
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const cols = Math.floor(width / sw), rows = Math.floor(height / sh), slots = new Map(), free = [];
  for (let i = cols * rows - 1; i >= 0; i--) free.push(i);
  let dirty = [];
  function take(key, ...args) {
    let s = slots.get(key);
    if (s) { s.refs++; return s.uv; }
    if (!free.length) return null;
    const i = free.pop(), ox = (i % cols) * sw, oy = Math.floor(i / cols) * sh;
    g.save(); g.translate(ox, oy); g.beginPath(); g.rect(0, 0, sw, sh); g.clip(); g.clearRect(0, 0, sw, sh);
    paint(g, sw, sh, ...args);
    g.restore();
    dirty.push([ox, oy, sw, sh]);
    s = { i, refs: 1, uv: [(ox + 1) / width, 1 - (oy + sh - 1) / height, (sw - 2) / width, (sh - 2) / height] };
    slots.set(key, s);
    return s.uv;
  }
  function give(key) { const s = slots.get(key); if (s && --s.refs <= 0) { slots.delete(key); free.push(s.i); } }
  // one upload after a whole chunk took its slots
  function flush() { if (dirty.length) { sendSlots(tex, canvas, dirty); dirty = []; } }
  return { tex, take, give, flush, used: () => slots.size, size: cols * rows };
}

const HEB = /[֐-׿]/;
function fitText(g, text, font, size, maxW) {
  let s = size;
  g.font = `bold ${s}px ${font}`;
  while (g.measureText(text).width > maxW && s > 9) { s -= 1; g.font = `bold ${s}px ${font}`; }
  return s;
}
// Shop name signs: 192×40 px each (a board about 5 m × 0.75 m), the shop's real name in Hebrew and/or Latin letters,
// painted in the colours of its kind with a few different sign styles. Text only: no logos.
export function shopSignPool() {
  return slotPool(2048, 2048, 192, 40, (g, w, h, en, he, kind, seed) => {
    const [bg, fg, style] = signLook(kind, seed);
    const font = '"Noto Sans Hebrew", Arial, sans-serif';
    let board = bg, ink = fg;
    if (style === 'box') { board = '#fbfbf6'; ink = bg === '#ffffff' || bg === '#efe7e0' || bg === '#f2f0ea' ? fg : bg; }
    if (style === 'neon') { board = '#15121a'; ink = fg === '#ffffff' ? '#7fe6ff' : fg; }
    if (style === 'brass') { board = '#1b1b1f'; ink = '#e2c271'; }
    if (style === 'wood') { board = '#7a5432'; ink = '#fbefd5'; }
    g.fillStyle = board; g.fillRect(0, 0, w, h);
    if (style === 'wood') for (let y = 3; y < h; y += 6) { g.fillStyle = 'rgba(40,20,5,.25)'; g.fillRect(0, y, w, 1); }
    if (style === 'box') { g.fillStyle = 'rgba(0,0,0,.08)'; g.fillRect(0, h - 4, w, 4); }
    g.strokeStyle = style === 'brass' ? '#e2c271' : 'rgba(0,0,0,.35)'; g.lineWidth = 2; g.strokeRect(1, 1, w - 2, h - 2);
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = ink;
    if (style === 'neon') { g.shadowColor = ink; g.shadowBlur = 6; }
    const main = he || en, second = he && en ? en : '';
    g.direction = HEB.test(main) ? 'rtl' : 'ltr';
    if (second) {
      fitText(g, main, font, 21, w - 14); g.fillText(main, w / 2, 15);
      g.direction = 'ltr'; fitText(g, second.toUpperCase(), 'Arial, sans-serif', 11, w - 20); g.fillText(second.toUpperCase(), w / 2, 32);
    } else {
      const txt = HEB.test(main) ? main : main.length < 14 ? main.toUpperCase() : main;
      fitText(g, txt, font, 24, w - 14); g.fillText(txt, w / 2, h / 2 + 1);
    }
    g.shadowBlur = 0;
  });
}
// The classic Tel Aviv blue enamel house-number plate: white border, the number big, the street name small above it.
export function housePlatePool() {
  return slotPool(2048, 1024, 64, 48, (g, w, h, num, street) => {
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#1d4f9c';
    g.beginPath(); g.roundRect ? g.roundRect(2, 2, w - 4, h - 4, 5) : g.rect(2, 2, w - 4, h - 4); g.fill();
    g.strokeStyle = '#ffffff'; g.lineWidth = 1.5; g.strokeRect(5, 5, w - 10, h - 10);
    g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.direction = 'rtl'; fitText(g, street || '', '"Noto Sans Hebrew", Arial, sans-serif', 10, w - 14); g.fillText(street || '', w / 2, 13);
    g.direction = 'rtl'; fitText(g, num, '"Noto Sans Hebrew", Arial, sans-serif', 24, w - 16); g.fillText(num, w / 2, 31);
  });
}
