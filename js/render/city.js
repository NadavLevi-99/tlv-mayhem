// The parts of the city that never move: sea, beach, streets, buildings, trees, shops, street furniture, signs.
// Everything near you is merged into a few meshes per 260 m square of city ("chunk"). Squares are built when you
// come near and thrown away when you are far, so a big map loads fast and stays light on a phone.
import * as THREE from 'three';
import { coastAt, onRoad, buildingAt, shoreAt } from '../sim/map.js';
import { SHOP_KINDS, STYLE } from '../sim/plan.js';
import { buildAtlas, atlasMaterial, signBoard } from './citytex.js';

const CHUNK = 260, GF = 3.6, FLOOR = 3.2, DETAIL = 70, TALL = 45;
const C = (hex) => new THREE.Color(hex);
const hash = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };

// a growing pile of triangles (typed arrays: much faster than pushing into plain arrays)
class Batch {
  constructor(textured) { this.n = 0; this.cap = 256; this.pos = new Float32Array(this.cap * 3); this.col = new Float32Array(this.cap * 3); this.uv = textured ? new Float32Array(this.cap * 2) : null; this.cell = textured ? new Float32Array(this.cap * 4) : null; }
  grow() {
    this.cap *= 2;
    const g = (a, k) => { const b = new Float32Array(this.cap * k); b.set(a); return b; };
    this.pos = g(this.pos, 3); this.col = g(this.col, 3);
    if (this.uv) { this.uv = g(this.uv, 2); this.cell = g(this.cell, 4); }
  }
  v(p, color, u, cell) {
    if (this.n >= this.cap) this.grow();
    const i = this.n++, P = this.pos, Cc = this.col;
    P[i * 3] = p[0]; P[i * 3 + 1] = p[1]; P[i * 3 + 2] = p[2];
    Cc[i * 3] = color.r; Cc[i * 3 + 1] = color.g; Cc[i * 3 + 2] = color.b;
    if (this.uv) { this.uv[i * 2] = u[0]; this.uv[i * 2 + 1] = u[1]; this.cell.set(cell, i * 4); }
  }
  tri(a, b, c, color, ua, ub, uc, cell) { this.v(a, color, ua, cell); this.v(b, color, ub, cell); this.v(c, color, uc, cell); }
  quad(a, b, c, d, color, ua, ub, uc, ud, cell) { this.tri(a, b, c, color, ua, ub, uc, cell); this.tri(a, c, d, color, ua, uc, ud, cell); }
  mesh(material) {
    const g = new THREE.BufferGeometry(), n = this.n;
    g.setAttribute('position', new THREE.BufferAttribute(this.pos.slice(0, n * 3), 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col.slice(0, n * 3), 3));
    if (this.uv) {
      g.setAttribute('uv', new THREE.BufferAttribute(this.uv.slice(0, n * 2), 2));
      g.setAttribute('cell', new THREE.BufferAttribute(this.cell.slice(0, n * 4), 4));
    }
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, material);
    m.matrixAutoUpdate = false;
    return m;
  }
}

// colours of the walls, by style (the textures are near-white, these tint them)
const TINTS = {
  [STYLE.BAUHAUS]: [0xffffff, 0xfbf8f0, 0xf7f1e3, 0xf3f0ea, 0xfffaf0, 0xf5efe0],
  [STYLE.OLD]: [0xfaf4e8, 0xf3ead8, 0xfbf6ee, 0xf0e8da, 0xf7efe2, 0xeee8de],
  [STYLE.GLASS]: [0xdfeaf2, 0xd2e2ee, 0xe6eef2, 0xc9dbe8, 0xe8e4dc, 0xd8e6e0],
  [STYLE.HOTEL]: [0xffffff, 0xf4f8fb, 0xfaf6ee, 0xffffff, 0xeef4f8, 0xffffff],
  [STYLE.JAFFA]: [0xffffff, 0xf6efe2, 0xeee2cc, 0xfaf0dc, 0xf2e6d2, 0xe8dcc4],
  [STYLE.PASTEL]: [0xf6c8c0, 0xf3e0a6, 0xc8e0ec, 0xcfe8d0, 0xf2d2b0, 0xe8cce0],
  [STYLE.WORN]: [0xe6dccb, 0xd8d2c4, 0xe9e0cf, 0xd6c8b0, 0xc9c4b8, 0xe0cfb8],
  [STYLE.SIXTIES]: [0xf0ede6, 0xe6e2d8, 0xece4d2, 0xdcdad4, 0xf4efe2, 0xe2ddd0],
  [STYLE.TEMPLER]: [0xffffff, 0xfaf3e4, 0xf4ead4, 0xffffff, 0xf8eedc, 0xf0e4cc],
  [STYLE.HANGAR]: [0xffffff, 0xdde6ee, 0xf2e8d8, 0xe6eef0, 0xf0f0f0, 0xd8e2e8],
};
const UPPER = {
  [STYLE.BAUHAUS]: [['bauhaus', 6.4], ['bauhaus2', 3.2]], [STYLE.OLD]: [['old', 3.2], ['old2', 3.2]], [STYLE.GLASS]: [['glass', 3.2]],
  [STYLE.HOTEL]: [['hotel', 6.4]], [STYLE.JAFFA]: [['jaffa', 3.2]], [STYLE.PASTEL]: [['pastel', 3.2]], [STYLE.WORN]: [['worn', 3.2]],
  [STYLE.SIXTIES]: [['sixties', 3.2], ['sixties2', 3.2]], [STYLE.TEMPLER]: [['templer', 3.2]], [STYLE.HANGAR]: [['hangar', 6.4]],
};
const GROUND = {
  [STYLE.BAUHAUS]: ['entrance', 'entrance', 'shutter'], [STYLE.OLD]: ['entrance', 'shutter'], [STYLE.GLASS]: ['glass'], [STYLE.HOTEL]: ['glass'],
  [STYLE.JAFFA]: ['archshop', 'archshop', 'stonewall'], [STYLE.PASTEL]: ['entrance'], [STYLE.WORN]: ['graffiti0', 'graffiti1', 'graffiti2', 'shutter'],
  [STYLE.SIXTIES]: ['entrance', 'shutter'], [STYLE.TEMPLER]: ['templerdoor'], [STYLE.HANGAR]: ['hangardoor'],
};
const AWN = ['awn0', 'awn1', 'awn2', 'awn3'];

export function buildCity(map) {
  const group = new THREE.Group();
  const { tex: atlasTex, cells } = buildAtlas();
  const signs = signBoard();
  const mats = {
    flat: new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
    tex: atlasMaterial(atlasTex),
    road: atlasMaterial(atlasTex, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
    lines: new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }),
    det: null, dglow: null,
    sign: new THREE.MeshBasicMaterial({ map: signs.tex, vertexColors: true, side: THREE.DoubleSide }),
  };
  mats.det = mats.flat; mats.dglow = mats.glow;   // the detail layer: same looks, only drawn near you
  const TEXTURED = new Set(['tex', 'road', 'sign']);
  const cell = (name) => cells[name] || cells.concrete;

  // ---- chunk bookkeeping: drawing jobs are filed by position and run when the chunk is needed ----
  const chunks = new Map();
  const job = (x, z, fn) => {
    const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK), k = cx + ',' + cz;
    let ch = chunks.get(k);
    if (!ch) chunks.set(k, ch = { cx, cz, x: (cx + 0.5) * CHUNK, z: (cz + 0.5) * CHUNK, jobs: [], meshes: null, plates: [] });
    ch.jobs.push(fn);
  };
  let CUR = null;
  const B = (name) => CUR.b[name] || (CUR.b[name] = new Batch(TEXTURED.has(name)));

  // ---- small drawing helpers (y up; x/z on the ground) ----
  const W = (bd, lx, y, lz) => [bd.x + lx * bd.c + lz * bd.s, y, bd.z - lx * bd.s + lz * bd.c];
  const lbox = (batch, bd, x0, x1, y0, y1, z0, z1, color, bottom = false, top = true) => {
    const p = (lx, y, lz) => W(bd, lx, y, lz);
    batch.quad(p(x0, y0, z0), p(x1, y0, z0), p(x1, y1, z0), p(x0, y1, z0), color);
    batch.quad(p(x0, y0, z1), p(x1, y0, z1), p(x1, y1, z1), p(x0, y1, z1), color);
    batch.quad(p(x0, y0, z0), p(x0, y0, z1), p(x0, y1, z1), p(x0, y1, z0), color);
    batch.quad(p(x1, y0, z0), p(x1, y0, z1), p(x1, y1, z1), p(x1, y1, z0), color);
    if (top) batch.quad(p(x0, y1, z0), p(x1, y1, z0), p(x1, y1, z1), p(x0, y1, z1), color);
    if (bottom) batch.quad(p(x0, y0, z0), p(x1, y0, z0), p(x1, y0, z1), p(x0, y0, z1), color);
  };
  // a thin post as two crossed sheets (4 triangles instead of 10)
  const post = (batch, x, z, r, y0, y1, color) => {
    batch.quad([x - r, y0, z], [x + r, y0, z], [x + r, y1, z], [x - r, y1, z], color);
    batch.quad([x, y0, z - r], [x, y0, z + r], [x, y1, z + r], [x, y1, z - r], color);
  };
  // a flat horizontal sheet in a thing's own directions
  const lflat = (batch, bd, x0, x1, y, z0, z1, color) => batch.quad(W(bd, x0, y, z0), W(bd, x1, y, z0), W(bd, x1, y, z1), W(bd, x0, y, z1), color);
  // a vertical sheet across local x at local z
  const lwallX = (batch, bd, x0, x1, y0, y1, z, color) => batch.quad(W(bd, x0, y0, z), W(bd, x1, y0, z), W(bd, x1, y1, z), W(bd, x0, y1, z), color);
  const lwallZ = (batch, bd, x, y0, y1, z0, z1, color) => batch.quad(W(bd, x, y0, z0), W(bd, x, y0, z1), W(bd, x, y1, z1), W(bd, x, y1, z0), color);
  const at = (x, z, rot = 0) => ({ x, z, c: Math.cos(rot), s: Math.sin(rot) });
  // a textured quad standing on the ground: from local point a to b (seen from outside, a is the right end)
  const tquad = (bd, a, b, y0, y1, color, cl, u, v0 = 0, v1 = 1) => {
    B('tex').quad(W(bd, a[0], y0, a[1]), W(bd, b[0], y0, b[1]), W(bd, b[0], y1, b[1]), W(bd, a[0], y1, a[1]), color, [u, v0], [0, v0], [0, v1], [u, v1], cl);
  };
  // a flat textured patch on the ground with the picture laid in world coordinates
  const ground = (batch, pts, y, color, cl, scale, ox = 0) => {
    const P = pts.map((p) => [p[0], y, p[1]]), U = pts.map((p) => [(p[0] - ox) / scale, p[1] / scale]);
    for (let i = 1; i + 1 < P.length; i++) batch.tri(P[0], P[i], P[i + 1], color, U[0], U[i], U[i + 1], cl);
  };
  const strip = (a, b, half) => {
    const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz) || 1, nx = (-dz / len) * half, nz = (dx / len) * half;
    return [[a[0] + nx, a[1] + nz], [b[0] + nx, b[1] + nz], [b[0] - nx, b[1] - nz], [a[0] - nx, a[1] - nz]];
  };
  const discPts = (p, r, n = 8) => Array.from({ length: n }, (_, k) => [p[0] + Math.cos((k / n) * Math.PI * 2) * r, p[1] + Math.sin((k / n) * Math.PI * 2) * r]);
  const flatStrip = (batch, a, b, half, y, color) => { const q = strip(a, b, half); batch.quad([q[0][0], y, q[0][1]], [q[1][0], y, q[1][1]], [q[2][0], y, q[2][1]], [q[3][0], y, q[3][1]], color); };
  const cyl = (batch, x, z, r, y0, y1, color, n = 8, top = null) => {
    for (let k = 0; k < n; k++) {
      const a0 = (k / n) * Math.PI * 2, a1 = ((k + 1) / n) * Math.PI * 2;
      const p0 = [x + Math.cos(a0) * r, z + Math.sin(a0) * r], p1 = [x + Math.cos(a1) * r, z + Math.sin(a1) * r];
      batch.quad([p0[0], y0, p0[1]], [p1[0], y0, p1[1]], [p1[0], y1, p1[1]], [p0[0], y1, p0[1]], color);
      if (top) batch.tri([x, y1, z], [p0[0], y1, p0[1]], [p1[0], y1, p1[1]], top);
    }
  };
  const cone = (batch, x, z, r, y0, y1, colorA, colorB, n = 6) => {
    for (let k = 0; k < n; k++) {
      const a0 = (k / n) * Math.PI * 2, a1 = ((k + 1) / n) * Math.PI * 2;
      batch.tri([x, y1, z], [x + Math.cos(a0) * r, y0, z + Math.sin(a0) * r], [x + Math.cos(a1) * r, y0, z + Math.sin(a1) * r], k % 2 ? colorA : colorB);
    }
  };

  // ======================= the ground, the beach and the sea (one piece each, always there) =======================
  const base = new Batch(true), M = 900;
  ground(base, [[-M, -M], [map.w + M, -M], [map.w + M, map.h + M], [-M, map.h + M]], -0.15, C(0xffffff), cell('ground'), 9);
  const coast = [[-M, coastAt(map, 0)], ...map.coast, [map.h + M, coastAt(map, map.h)]];
  for (let i = 1; i < coast.length; i++) {
    const [z0, x0] = coast[i - 1], [z1, x1] = coast[i];
    const mz = (z0 + z1) / 2, port = shoreAt(map, Math.max(0, Math.min(map.h, mz))) === 'port';
    const band = (a, b, y, color, cl, scale, rel = false) => {
      const pts = [[x0 + a, z0], [x0 + b, z0], [x1 + b, z1], [x1 + a, z1]];
      const P = pts.map((p) => [p[0], y, p[1]]);
      const U = rel ? [[(a) / scale, z0 / scale], [(b) / scale, z0 / scale], [(b) / scale, z1 / scale], [(a) / scale, z1 / scale]] : pts.map((p) => [p[0] / scale, p[1] / scale]);
      base.quad(P[0], P[1], P[2], P[3], color, U[0], U[1], U[2], U[3], cl);
    };
    if (port) {
      // a harbour: a stone quay straight down to the water, wooden decking along the edge
      band(-1, 6, -0.05, C(0xb9b2a4), cell('plaza'), 6);
      band(6, 40, -0.06, C(0xe2dccf), cell('plaza'), 6);
      if (map.origin && map.origin.lat - mz / 110574 > 32.09) band(0.5, 14, -0.04, C(0xe0d2c0), cell('wood'), 3, true);
    } else {
      band(1.5, 3.5, -0.06, C(0xcdb88a), cell('sand'), 7);       // wet sand
      band(3.5, 62, -0.05, C(0xffffff), cell('sand'), 7);
      band(62, 76, -0.04, C(0xffffff), cell('promenade'), 14, true);
    }
  }
  // parks and lawns, and the big squares
  const grass = C(0xffffff);
  for (const p of map.parks || []) {
    const contour = [];
    for (let i = 0; i < p.length; i += 2) contour.push(new THREE.Vector2(p[i], p[i + 1]));
    let tris;
    try { tris = THREE.ShapeUtils.triangulateShape(contour, []); } catch { continue; }
    for (const [a, b, c] of tris) {
      const P = [contour[a], contour[b], contour[c]].map((v) => [v.x, -0.1, v.y]), U = [contour[a], contour[b], contour[c]].map((v) => [v.x / 7, v.y / 7]);
      base.tri(P[0], P[1], P[2], grass, U[0], U[1], U[2], cell('grass'));
    }
  }
  for (const pl of map.plazas || []) {
    const hw = pl.w / 2, hd = pl.d / 2;
    const outline = pl.kind === 'round' ? discPts([pl.x, pl.z], hw, 24) : [[pl.x - hw, pl.z - hd], [pl.x + hw, pl.z - hd], [pl.x + hw, pl.z + hd], [pl.x - hw, pl.z + hd]];
    ground(base, outline, -0.03, C(0xffffff), cell('plaza'), 8);
    if (pl.kind === 'rabin') ground(base, [[pl.x - 40, pl.z - 2], [pl.x + 10, pl.z - 2], [pl.x + 10, pl.z + 22], [pl.x - 40, pl.z + 22]], -0.01, C(0x5fb3cc), cell('water'), 50);
  }
  const baseMesh = base.mesh(mats.tex);
  baseMesh.frustumCulled = false;
  baseMesh.receiveShadow = true;
  group.add(baseMesh);
  const sea = buildSea(map);
  group.add(sea.mesh);

  // ======================= streets =======================
  const otherRoadAt = (x, z, road) => {
    const list = map.segGrid.get(Math.floor(x / 50) * 4096 + Math.floor(z / 50));
    if (!list) return false;
    for (const i of list) {
      const s = map.segs[i];
      if (s.road === road) continue;
      const dx = s.bx - s.ax, dz = s.bz - s.az, l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / l2));
      if (Math.hypot(x - s.ax - dx * t, z - s.az - dz * t) < s.road.width / 2 + 0.6) return true;
    }
    return false;
  };
  const cLine = C(0xf2f2f2), cYellow = C(0xe8c53a);
  const SHOPPY = /Dizengoff|Allenby|King George|Ben Yehuda|Ibn Gabirol|Shenkin|Sheinkin|Herzl|Rothschild|Bograshov|Frishman|Gordon|Nahalat Binyamin|Yefet/i;
  for (const r of map.roads) {
    const market = r.width <= 6;
    const shade = market ? 0.6 : 0.2 + ((r.id * 37) % 10) * 0.004;
    const cRoad = market ? new THREE.Color(shade * 1.2, shade * 1.1, shade) : new THREE.Color(shade, shade, shade * 1.06);
    const cPave = C(0xffffff);
    for (let i = 0; i < r.pts.length; i++) {
      const p = r.pts[i];
      job(p[0], p[1], () => {
        ground(B('tex'), discPts(p, r.width / 2 + 3), 0, cPave, cell('pavers'), 3);
        ground(B('road'), discPts(p, r.width / 2), 0.04, cRoad, cell(market ? 'pavers' : 'asphalt'), market ? 3 : 9);
      });
      if (i === 0) continue;
      const a = r.pts[i - 1], seg = i - 1;
      job(a[0], a[1], () => drawSegment(r, seg, a, p, cRoad, cPave, market));
    }
  }
  function drawSegment(r, seg, a, p, cRoad, cPave, market) {
    ground(B('tex'), strip(a, p, r.width / 2 + 3), 0, cPave, cell('pavers'), 3);
    ground(B('road'), strip(a, p, r.width / 2), 0.04, cRoad, cell(market ? 'pavers' : 'asphalt'), market ? 3 : 9);
    const len = Math.hypot(p[0] - a[0], p[1] - a[1]);
    if (len < 0.5) return;
    const dx = (p[0] - a[0]) / len, dz = (p[1] - a[1]) / len;
    const at2 = (d) => [a[0] + dx * d, a[1] + dz * d];
    if (!market) {
      if (r.width >= 10 && !r.oneway) for (let d = 3; d + 3 < len; d += 9) flatStrip(B('lines'), at2(d), at2(d + 3), 0.12, 0.05, cLine);
      if (r.oneway && r.width >= 10) for (const s of [-1, 1]) for (let d = 3; d + 3 < len; d += 9) { const o = s * r.width / 6; flatStrip(B('lines'), [a[0] + dx * d - dz * o, a[1] + dz * d + dx * o], [a[0] + dx * (d + 3) - dz * o, a[1] + dz * (d + 3) + dx * o], 0.1, 0.05, cLine); }
      // zebra crossing near the end of longer blocks, with a stop line
      if (r.width >= 7 && len > 30) {
        for (let s = -r.width / 2 + 0.6; s < r.width / 2 - 0.5; s += 1.1) {
          const o = at2(len - 8);
          const q0 = [o[0] - dz * s, o[1] + dx * s], q1 = [q0[0] + dx * 2.8, q0[1] + dz * 2.8];
          flatStrip(B('lines'), q0, q1, 0.28, 0.05, cLine);
        }
        const so = at2(len - 9.2);
        flatStrip(B('lines'), [so[0] - dz * r.width / 2, so[1] + dx * r.width / 2], [so[0] + dz * r.width / 2, so[1] - dx * r.width / 2], 0.2, 0.05, cLine);
        if (r.width >= 12 && !r.oneway) flatStrip(B('lines'), at2(3), at2(len - 12), 0.08, 0.05, cYellow);
      }
      // painted kerbs, cut back at junctions
      const linkW = (j) => Math.max(0, ...map.links(r, j).map((l) => l.road.width));
      const t0 = linkW(seg) ? linkW(seg) / 2 + 2 : 0, t1 = linkW(seg + 1) ? len - linkW(seg + 1) / 2 - 2 : len;
      for (const side of (r.level || r.width >= 16 ? [] : [1, -1])) {
        const shopSt = SHOPPY.test(r.name);
        const h = hash(r.id * 3 + side, seg);
        const kind = r.width >= 12 ? (h < 0.5 ? 'kerb_rw' : 'kerb_grey') : shopSt ? (h < 0.55 ? 'kerb_bw' : h < 0.8 ? 'kerb_rw' : 'kerb_grey') : (h < 0.35 ? 'kerb_bw' : h < 0.5 ? 'kerb_rw' : 'kerb_grey');
        const off = r.width / 2, cl = cell(kind), white = C(0xffffff), backC = C(0xb0ada6);
        const P = (q, o, y) => [q[0] - dz * o * side, y, q[1] + dx * o * side];
        const bad = (d) => { const q = at2(d); return otherRoadAt(q[0] - dz * (off + 0.2) * side, q[1] + dx * (off + 0.2) * side, r); };
        const piece = (d, e) => {
          if (e - d < 0.5) return;
          const A = at2(d), Z = at2(e), u0 = d / 2, u1 = e / 2;
          B('tex').quad(P(A, off, 0.04), P(Z, off, 0.04), P(Z, off, 0.15), P(A, off, 0.15), white, [u0, 0], [u1, 0], [u1, 0.5], [u0, 0.5], cl);
          B('tex').quad(P(A, off, 0.15), P(Z, off, 0.15), P(Z, off + 0.28, 0.15), P(A, off + 0.28, 0.15), white, [u0, 0.5], [u1, 0.5], [u1, 1], [u0, 1], cl);
          B('flat').quad(P(A, off + 0.28, 0), P(Z, off + 0.28, 0), P(Z, off + 0.28, 0.15), P(A, off + 0.28, 0.15), backC);
        };
        // one long kerb for every stretch that does not cut across another street
        let start = null;
        for (let d = t0; ; d += 2) {
          const dd = Math.min(d, t1), ok = !bad(dd);
          if (ok && start === null) start = dd;
          if ((!ok || dd >= t1) && start !== null) { piece(start, ok ? dd : Math.max(start, dd - 2)); start = null; }
          if (dd >= t1) break;
        }
      }
      // a red bike lane on the pavement of the streets that have one
      if (r.bike && r.width >= 7 && len > 8) {
        for (let d = t0; d < t1 - 1; d += 6) {
          const e = Math.min(t1, d + 6), A = at2(d), Z = at2(e), o0 = r.width / 2 + 0.5, o1 = o0 + 1.5;
          const P = (q, o) => [q[0] - dz * o, 0.012, q[1] + dx * o];
          const mid = at2((d + e) / 2);
          if (otherRoadAt(mid[0] - dz * o0, mid[1] + dx * o0, r)) continue;
          B('tex').quad(P(A, o0), P(A, o1), P(Z, o1), P(Z, o0), C(0xffffff), [0, 0], [1, 0], [1, (e - d) / 6], [0, (e - d) / 6], cell('bike'));
        }
      }
    }
  }

  // the walkway down the middle of the boulevards: gravel, a bike lane, benches, kiosks
  for (const s of map.boulevards || []) {
    job(s.ax, s.az, () => {
      const len = Math.hypot(s.bx - s.ax, s.bz - s.az);
      if (len < 1) return;
      const a = [s.ax, s.az], b = [s.bx, s.bz];
      ground(B('tex'), strip(a, b, s.w / 2 + 0.2), 0.01, C(0xe8dcc0), cell('sand'), 5);
      const dx = (s.bx - s.ax) / len, dz = (s.bz - s.az) / len, o = Math.min(2.2, s.w / 2 - 1);
      const A = [s.ax - dz * o, s.az + dx * o], Z = [s.bx - dz * o, s.bz + dx * o];
      const q = strip(A, Z, 0.8), P = q.map((v) => [v[0], 0.02, v[1]]);
      B('tex').quad(P[0], P[3], P[2], P[1], C(0xffffff), [0, 0], [1, 0], [1, len / 6], [0, len / 6], cell('bike'));
    });
  }

  // ======================= buildings =======================
  // towers are drawn once into their own layer that is seen from across the city (below); the rest by square
  for (const bd of map.buildings) if (!(bd.h >= TALL) || bd.tree) job(bd.x, bd.z, () => drawThing(bd));

  function drawThing(bd) {
    const fb = B('flat');
    if (bd.tree) return drawTree(fb, bd);
    if (bd.stall) return drawStall(fb, bd);
    if (bd.kiosk) return drawKiosk(bd);
    if (bd.site) return drawSite(bd);
    if (bd.interior || bd.fence) return;   // the kiosk room's walls and dog-park fences: drawn by render/israel.js
    switch (bd.landmark) {
      case 'fountain': return drawFountain(fb, bd);
      case 'azrieli_round': return drawAzrieli(bd, 'round');
      case 'azrieli_tri': return drawAzrieli(bd, 'tri');
      case 'azrieli_square': return drawAzrieli(bd, 'square');
      case 'clock': return drawClockTower(bd);
      case 'rabin': return drawRabinMemorial(bd);
      default: return drawBuilding(bd);
    }
  }

  function walls(bd, cl, tileW, tint, y0, y1, opts = {}) {
    const hw = bd.w / 2 - (opts.inset || 0), hd = bd.d / 2 - (opts.inset || 0);
    const pts = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]];
    const floors = (y1 - y0) / (opts.floorH || FLOOR);
    for (let k = 0; k < 4; k++) {
      if (opts.skipFront && ((bd.face === 1 && k === 1) || (bd.face === -1 && k === 3))) continue;
      const p = pts[k], q = pts[(k + 1) % 4];
      const u = Math.max(1, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]) / tileW));
      tquad(bd, p, q, y0, y1, tint, cl, u, opts.v0 ?? 0, opts.v0 !== undefined ? opts.v0 + floors : floors);
    }
  }

  function drawBuilding(bd) {
    const fb = B('flat'), lm = bd.landmark;
    const hw = bd.w / 2, hd = bd.d / 2, f = bd.face || 1, h = bd.h;
    const seed = hash(bd.x, bd.z), seed2 = hash(bd.z, bd.x);
    let style = bd.style ?? STYLE.GLASS;
    let tint = C((TINTS[style] || TINTS[0])[bd.tint % 6]);
    const upperList = UPPER[style] || UPPER[0];
    let [upper, tileW] = upperList[Math.floor(seed2 * upperList.length)];
    // famous ones get their own skin
    if (lm === 'shalom') { upper = 'glass'; tileW = 3.2; tint = C(0xc9b28a); }
    if (lm === 'cityhall') { upper = 'cityhall'; tileW = 6.4; tint = C(0xffffff); }
    if (lm === 'azrieli_mall') { upper = 'mall'; tileW = 3.2; tint = C(0xf4ece0); }
    if (lm === 'habima') { upper = 'bauhaus2'; tint = C(0xffffff); }
    if (lm === 'dizcenter') { upper = 'mall'; tileW = 3.2; tint = C(0xd8b494); }
    if (lm === 'synagogue') { upper = 'stonewall'; tint = C(0xf3e6c4); }
    if (lm === 'stpeter') { upper = 'stonewall'; tint = C(0xe8c9a0); }
    if (lm === 'mosque') { upper = 'stonewall'; tint = C(0xf2e2c0); }
    if (bd.worship && !lm) { upper = 'stonewall'; tileW = 3.2; }
    const low = h < 30 && style !== STYLE.GLASS && style !== STYLE.HOTEL;

    // ---- ground floor ----
    const gfList = GROUND[style] || ['entrance'];
    const gfCell = cell(lm ? (style === STYLE.GLASS || lm === 'shalom' ? 'glass' : 'concrete') : gfList[Math.floor(seed * gfList.length)]);
    const gTint = tint.clone().multiplyScalar(0.94);
    if (bd.pilotis && !bd.shops) {
      // on columns: a shaded, set-back ground floor, columns at the corners and along the front
      walls(bd, cell('pilotis'), 3.2, C(0xffffff), 0, GF, { inset: 1.3, floorH: GF });
      for (const [cx, cz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) lbox(fb, bd, cx * hw - 0.2 * cx - 0.2, cx * hw - 0.2 * cx + 0.2, 0, GF, cz * hd - 0.2 * cz - 0.2, cz * hd - 0.2 * cz + 0.2, tint);
      const n = Math.max(1, Math.round(bd.d / 4.5));
      for (let i = 1; i < n; i++) { const z = -hd + (i * bd.d) / n; lbox(fb, bd, f * hw - 0.55, f * hw - 0.15, 0, GF, z - 0.2, z + 0.2, tint); lbox(fb, bd, -f * hw + 0.15, -f * hw + 0.55, 0, GF, z - 0.2, z + 0.2, tint); }
      fb.quad(W(bd, -hw, GF, -hd), W(bd, hw, GF, -hd), W(bd, hw, GF, hd), W(bd, -hw, GF, hd), tint.clone().multiplyScalar(0.7));
    } else {
      walls(bd, cell(upper), tileW, gTint, 0, GF, { skipFront: true, floorH: GF });
      if (bd.shops && bd.shops.length) drawShopFront(bd, gTint);
      else {
        const n = Math.max(1, Math.round(bd.d / 3.2));
        const A = [f * hw, -f * hd], Z = [f * hw, f * hd];
        if (gfCell === cells.entrance || gfCell === cells.templerdoor || gfCell === cells.archshop && n > 2) {
          // a plain wall with one front door (two on a long building)
          tquad(bd, A, Z, 0, GF, gTint, cell(upper), Math.max(1, Math.round(bd.d / tileW)), 0, 1);
          const doors = bd.d > 22 ? 2 : 1;
          for (let k = 0; k < doors; k++) {
            const zc = -hd + bd.d * (doors === 1 ? 0.3 + seed * 0.4 : (k + 0.5) / 2), o = f * (hw + 0.03);
            tquad(bd, [o, zc - f * 1.6], [o, zc + f * 1.6], 0, GF, C(0xffffff), gfCell, 1, 0, 1);
          }
        } else tquad(bd, A, Z, 0, GF, C(0xffffff), gfCell, n, 0, 1);
      }
    }
    // ---- upper floors ----
    if (style === STYLE.HANGAR) return drawHangarRoof(bd, tint);
    walls(bd, cell(upper), tileW, tint, GF, h, { v0: 0 });
    const floors = Math.max(0, Math.floor((h - GF) / FLOOR + 0.3));

    // ---- balconies, air conditioners, laundry ----
    if (low && !lm) {
      if (style === STYLE.BAUHAUS && seed < 0.75 && bd.d > 7) roundBalconies(bd, floors, tint, seed);
      else if ((style === STYLE.OLD || style === STYLE.SIXTIES || style === STYLE.WORN) && seed < 0.7 && bd.d > 6) {
        const half = bd.d * (0.18 + seed2 * 0.14), shift = (hash(bd.x, 3) - 0.5) * bd.d * 0.3;
        const db = B('det'), rail = style === STYLE.SIXTIES ? C(0xd8d6cf) : tint.clone().multiplyScalar(0.95), slab = tint.clone().multiplyScalar(0.85);
        for (let k = 0; k < Math.min(floors, 8); k++) {
          const y = GF + k * FLOOR + 0.1, x1 = f * (hw + 1.1);
          lflat(db, bd, f * hw, x1, y, shift - half, shift + half, slab);
          lwallZ(db, bd, x1, y, y + 1.05, shift - half, shift + half, rail);
          for (const zz of [shift - half, shift + half]) lwallX(db, bd, f * hw, x1, y, y + 1.05, zz, rail);
          if (hash(bd.x + k, bd.z) < 0.25) laundry(db, bd, f, hw, y, shift, half);
          else if (hash(bd.x - k, bd.z + 9) < 0.07) balconyFlag(db, bd, x1, y, shift);
        }
      }
      if (style === STYLE.SIXTIES || style === STYLE.WORN || (style === STYLE.OLD && seed2 < 0.5)) {
        for (let k = 0; k < floors; k++) for (const side of [-1, 1]) {
          if (hash(bd.x * side + k, bd.z) > 0.45) continue;
          const y = GF + k * FLOOR + 0.5, lx = (hash(k, bd.x) - 0.5) * (bd.w - 2), db = B('det'), zz = side * (hd + 0.35);
          lwallX(db, bd, lx - 0.45, lx + 0.45, y, y + 0.6, zz, C(0xeeeeea));
          lflat(db, bd, lx - 0.45, lx + 0.45, y + 0.6, side * hd, zz, C(0xdcdcd6));
          for (const xx of [lx - 0.45, lx + 0.45]) lwallZ(db, bd, xx, y, y + 0.6, side * hd, zz, C(0xd4d4ce));
        }
      }
    }

    // ---- roof ----
    const roofKind = bd.roof || 'flat';
    if (roofKind === 'tiles') return tileRoof(bd, h);
    B('tex').quad(W(bd, -hw, h, -hd), W(bd, hw, h, -hd), W(bd, hw, h, hd), W(bd, -hw, h, hd), C(0xffffff), [0, 0], [bd.w / 8, 0], [bd.w / 8, bd.d / 8], [0, bd.d / 8], cell('roof'));
    // a low parapet around the roof
    const pt = tint.clone().multiplyScalar(0.96);
    for (const [a, b] of [[[-hw, -hd], [hw, -hd]], [[hw, -hd], [hw, hd]], [[hw, hd], [-hw, hd]], [[-hw, hd], [-hw, -hd]]]) tquad(bd, a, b, h, h + 0.6, pt, cell('concrete'), 1, 0, 0.2);
    if (roofKind === 'dome') { dome(fb, W(bd, 0, h, 0), Math.min(bd.w, bd.d) * 0.3, C(0xf4efe4)); return; }
    if (lm) return landmarkTop(bd);
    if (low) roofStuff(B('det'), bd, h, tint, seed, seed2);
    else {
      lbox(fb, bd, -hw * 0.4, hw * 0.4, h, h + 3, -hd * 0.4, hd * 0.4, C(0xb8c0c6));
      if (h > 60) lbox(fb, bd, -0.25, 0.25, h + 3, h + 12, -0.25, 0.25, C(0xdddddd));
    }
  }

  function roofStuff(fb, bd, h, tint, seed, seed2) {
    const n = 1 + Math.floor(seed2 * 3);
    // the rooftop every Israeli knows: solar panels with their white water tanks
    for (let k = 0; k < n; k++) {
      const px = (hash(bd.x + k, 7) - 0.5) * (bd.w - 4), pz = (hash(bd.z + k, 17) - 0.5) * (bd.d - 5);
      const p = (lx, y, lz) => W(bd, lx, y, lz);
      fb.quad(p(px - 0.6, h + 0.15, pz - 0.9), p(px + 0.6, h + 0.15, pz - 0.9), p(px + 0.6, h + 1.0, pz + 0.5), p(px - 0.6, h + 1.0, pz + 0.5), C(0x1d2f55));
      lbox(fb, bd, px - 0.65, px + 0.65, h + 0.95, h + 1.45, pz + 0.45, pz + 0.95, C(0xf7f7f7));
    }
    if (seed < 0.35) lbox(fb, bd, -1.4, 1.4, h, h + 2.4, -1.6, 1.6, tint.clone().multiplyScalar(0.92));
    if (seed2 > 0.55) {   // a tv antenna
      const ax = (seed - 0.5) * (bd.w - 3), az = (seed2 - 0.5) * (bd.d - 3);
      const ap = W(bd, ax, h, az);
      post(fb, ap[0], ap[2], 0.04, h, h + 3.2, C(0x777777));
      for (const y of [2.4, 2.9]) lwallX(fb, bd, ax - 0.6, ax + 0.6, h + y, h + y + 0.06, az, C(0x777777));
    }
    if (seed > 0.6) for (let k = 0; k < 2; k++) {   // a/c condensers
      const ax = (hash(bd.x, k + 40) - 0.5) * (bd.w - 3), az = (hash(bd.z, k + 41) - 0.5) * (bd.d - 3);
      lbox(fb, bd, ax - 0.45, ax + 0.45, h, h + 0.65, az - 0.3, az + 0.3, C(0xe9e9e4));
    }
  }

  // white Bauhaus balconies with rounded ends, one per floor
  function roundBalconies(bd, floors, tint, seed) {  // eslint-disable-line
    const fb = B('det'), f = bd.face || 1, hw = bd.w / 2;
    const half = Math.min(bd.d / 2 - 0.6, bd.d * (0.25 + seed * 0.2)), shift = (hash(bd.x, 3) - 0.5) * (bd.d / 2 - half) * 1.6;
    const depth = 1.3, R = 1.1, n = 2, outline = [];
    floors = Math.min(floors, 8);
    outline.push([0, shift - half]);
    for (let k = 0; k <= n; k++) { const a = Math.PI / 2 * (k / n); outline.push([depth - R + R * Math.sin(a) + (R - R * Math.cos(a)) * 0, shift - half + R - R * Math.cos(a)]); }
    for (let k = 0; k <= n; k++) { const a = Math.PI / 2 * (k / n); outline.push([depth - R + R * Math.cos(a), shift + half - R + R * Math.sin(a)]); }
    outline.push([0, shift + half]);
    const pts = outline.map(([o, z]) => [f * (hw + o), z]);
    const white = tint.clone().lerp(C(0xffffff), 0.6), shadow = white.clone().multiplyScalar(0.8);
    for (let k = 0; k < floors; k++) {
      const y = GF + k * FLOOR + 0.05;
      for (let i = 1; i + 1 < pts.length; i++) fb.tri(W(bd, pts[0][0], y, pts[0][1]), W(bd, pts[i][0], y, pts[i][1]), W(bd, pts[i + 1][0], y, pts[i + 1][1]), shadow);
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i];
        fb.quad(W(bd, a[0], y, a[1]), W(bd, b[0], y, b[1]), W(bd, b[0], y + 1.05, b[1]), W(bd, a[0], y + 1.05, a[1]), white);
      }
      if (hash(bd.z + k, bd.x) < 0.2) laundry(fb, bd, f, hw, y, shift, half * 0.7);
      else if (hash(bd.z - k, bd.x + 9) < 0.07) balconyFlag(fb, bd, f * (hw + depth), y, shift);
    }
  }

  // an Israeli flag hung over a balcony rail: white, two blue stripes, the star in the middle
  function balconyFlag(fb, bd, x, y, zc) {
    const o = x + Math.sign(x) * 0.04, P = (lz, yy) => W(bd, o, yy, zc + lz), Wh = C(0xffffff), Bl = C(0x1f4fb4);
    fb.quad(P(-0.75, y + 1.05), P(0.75, y + 1.05), P(0.75, y - 0.05), P(-0.75, y - 0.05), Wh);
    const o2 = o + Math.sign(x) * 0.01, Q = (lz, yy) => W(bd, o2, yy, zc + lz);
    for (const yy of [y + 0.88, y + 0.04]) fb.quad(Q(-0.75, yy + 0.1), Q(0.75, yy + 0.1), Q(0.75, yy), Q(-0.75, yy), Bl);
    const cy = y + 0.5, r = 0.2;
    for (const rot of [0, Math.PI]) fb.tri(Q(Math.sin(rot) * r, cy + Math.cos(rot) * r), Q(Math.sin(rot + 2.094) * r, cy + Math.cos(rot + 2.094) * r), Q(Math.sin(rot + 4.189) * r, cy + Math.cos(rot + 4.189) * r), Bl);
  }

  // a building going up: bare concrete floors on columns, the top floors still open, a fence round the lot
  function drawSite(bd) {
    const fb = B('flat'), hw = bd.w / 2, hd = bd.d / 2, h = bd.h, grey = C(0xb9b4ac), dark = C(0x8e8a84);
    const floors = Math.max(2, Math.floor(h / FLOOR));
    for (let k = 0; k <= floors; k++) {
      const y = k * FLOOR;
      lbox(fb, bd, -hw, hw, y, y + 0.3, -hd, hd, k % 2 ? grey : dark, k > 0);
      if (k === floors) break;
      // the lower floors already have block walls (with window holes), the upper ones are columns only
      if (k < floors * 0.45) {
        for (const sz of [-1, 1]) lbox(fb, bd, -hw + 0.2, hw - 0.2, y + 0.3, y + 1.1, sz * hd - 0.15, sz * hd + 0.15, C(0xc9b8a0));
        for (const sx of [-1, 1]) lbox(fb, bd, sx * hw - 0.15, sx * hw + 0.15, y + 0.3, y + 1.1, -hd + 0.2, hd - 0.2, C(0xc9b8a0));
      }
      for (let i = 0; i <= 3; i++) for (let j = 0; j <= 3; j++) {
        const x = -hw + 0.4 + (i * (bd.w - 0.8)) / 3, z = -hd + 0.4 + (j * (bd.d - 0.8)) / 3;
        lbox(fb, bd, x - 0.25, x + 0.25, y + 0.3, y + FLOOR, z - 0.25, z + 0.25, grey, false, false);
      }
    }
    // rebar sticking up and a green safety net on one side
    for (let i = 0; i < 6; i++) { const x = -hw + 1 + hash(i, bd.x) * (bd.w - 2), z = -hd + 1 + hash(bd.z, i) * (bd.d - 2); lbox(fb, bd, x - 0.03, x + 0.03, h + 0.3, h + 1.6, z - 0.03, z + 0.03, C(0x6a4a3a), false, false); }
    const f = bd.face || 1;
    B('det').quad(W(bd, -f * (hw + 0.3), h * 0.45, -hd), W(bd, -f * (hw + 0.3), h * 0.45, hd), W(bd, -f * (hw + 0.3), h, hd), W(bd, -f * (hw + 0.3), h, -hd), C(0x3f8f4f));
    // the fence: blue-grey site hoarding with a gate
    const m = 1.6, fc = C(0x5f7f9f), ft = C(0x2f4f6f);
    for (const [a, b] of [[[-hw - m, -hd - m], [hw + m, -hd - m]], [[hw + m, -hd - m], [hw + m, hd + m]], [[hw + m, hd + m], [-hw - m, hd + m]], [[-hw - m, hd + m], [-hw - m, -hd - m]]]) {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(len / 3));
      for (let i = 0; i < n; i++) {
        if (i === Math.floor(n / 2) && a[0] === f * (hw + m) && b[0] === f * (hw + m)) continue;   // the gate
        const t0 = i / n, t1 = (i + 1) / n - 0.01;
        const p0 = [a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0], p1 = [a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1];
        fb.quad(W(bd, p0[0], 0, p0[1]), W(bd, p1[0], 0, p1[1]), W(bd, p1[0], 2.2, p1[1]), W(bd, p0[0], 2.2, p0[1]), i % 2 ? fc : ft);
      }
    }
  }

  function laundry(fb, bd, f, hw, y, shift, half) {
    const cols = [0xe53935, 0xffffff, 0x1e88e5, 0xfdd835, 0x8e24aa, 0x43a047];
    for (let i = 0; i < 4; i++) {
      const z = shift - half * 0.8 + (i * half * 1.6) / 3, x = f * (hw + 1.25);
      const c = C(cols[Math.floor(hash(bd.x + i, y) * cols.length)]);
      fb.quad(W(bd, x, y + 0.95, z - 0.25), W(bd, x, y + 0.95, z + 0.25), W(bd, x, y + 0.35, z + 0.25), W(bd, x, y + 0.35, z - 0.25), c);
    }
  }

  function drawShopFront(bd, gTint) {
    const f = bd.face || 1, hw = bd.w / 2, hd = bd.d / 2, n = bd.shops.length, fb = B('det');
    for (let i = 0; i < n; i++) {
      const z0 = -hd + (i * bd.d) / n, z1 = -hd + ((i + 1) * bd.d) / n;
      const left = f === 1 ? z1 : z0, right = f === 1 ? z0 : z1;
      const kind = SHOP_KINDS[bd.shops[i]] || 'kiosk';
      tquad(bd, [f * hw, right], [f * hw, left], 0, GF, C(0xffffff), cell('shop_' + kind), 1, 0.003, 0.997);
      // an awning over most shops
      const ha = hash(bd.x + i, bd.z - i);
      if (ha < 0.7) {
        const zz0 = Math.min(z0, z1) + 0.25, zz1 = Math.max(z0, z1) - 0.25, out = 1.5;
        const cl = cell(AWN[Math.floor(ha * 10) % 4]), len = Math.max(1, Math.round((zz1 - zz0) / 2));
        const p = (lx, y, lz) => W(bd, lx, y, lz);
        B('tex').quad(p(f * hw, GF - 0.45, zz0), p(f * hw, GF - 0.45, zz1), p(f * (hw + out), GF - 1.05, zz1), p(f * (hw + out), GF - 1.05, zz0), C(0xffffff), [0, 0.15], [len, 0.15], [len, 1], [0, 1], cl);
        B('tex').quad(p(f * (hw + out), GF - 1.05, zz0), p(f * (hw + out), GF - 1.05, zz1), p(f * (hw + out), GF - 1.35, zz1), p(f * (hw + out), GF - 1.35, zz0), C(0xffffff), [0, 0], [len, 0], [len, 0.15], [0, 0.15], cl);
      }
      // goods put out on the pavement
      const mid = (z0 + z1) / 2;
      if (kind === 'grocery' || kind === 'juice') {
        const fruit = [0xf28c1d, 0xd9362b, 0xf2d21d, 0x5aa832];
        for (let k = 0; k < 3; k++) {
          const z = mid - 1.2 + k * 0.8;
          lbox(fb, bd, f * (hw + 0.3), f * (hw + 0.9), 0, 0.45, z - 0.35, z + 0.35, C(0x9b7651));
          lbox(fb, bd, f * (hw + 0.33), f * (hw + 0.87), 0.45, 0.55, z - 0.32, z + 0.32, C(fruit[(k + i) % 4]));
        }
      } else if (kind === 'kiosk') {
        lbox(fb, bd, f * (hw + 0.2), f * (hw + 0.6), 0, 1.3, mid + 0.6, mid + 1.4, C(0x3a6ea8));
        lbox(fb, bd, f * (hw + 0.2), f * (hw + 0.6), 0, 1.7, mid - 1.5, mid - 0.7, C(0xd8d8d8));
        lbox(fb, bd, f * (hw + 0.6), f * (hw + 0.62), 0.2, 1.6, mid - 1.45, mid - 0.75, C(0xbfe3ff));
      } else if (kind === 'flowers') {
        for (let k = 0; k < 4; k++) { const z = mid - 1.4 + k * 0.9; lbox(fb, bd, f * (hw + 0.3), f * (hw + 0.7), 0, 0.5, z - 0.2, z + 0.2, C(0x666666)); lbox(fb, bd, f * (hw + 0.25), f * (hw + 0.75), 0.5, 0.85, z - 0.25, z + 0.25, C([0xe53935, 0xfdd835, 0xf06292, 0xffffff][k])); }
      }
    }
  }

  function tileRoof(bd, h) {
    // a gable of red clay tiles along the longer side
    const hw = bd.w / 2 + 0.3, hd = bd.d / 2 + 0.3, along = bd.d >= bd.w;
    const rise = Math.min(3.2, (along ? bd.w : bd.d) * 0.32), cl = cell('tiles'), red = C(0xffffff), gable = C(0xf2ead8);
    const p = (lx, y, lz) => W(bd, lx, y, lz);
    if (along) {
      B('tex').quad(p(-hw, h, -hd), p(-hw, h, hd), p(0, h + rise, hd), p(0, h + rise, -hd), red, [0, 0], [bd.d / 3, 0], [bd.d / 3, 1.5], [0, 1.5], cl);
      B('tex').quad(p(hw, h, -hd), p(hw, h, hd), p(0, h + rise, hd), p(0, h + rise, -hd), red, [0, 0], [bd.d / 3, 0], [bd.d / 3, 1.5], [0, 1.5], cl);
      for (const z of [-hd + 0.3, hd - 0.3]) B('flat').tri(p(-hw + 0.3, h, z), p(hw - 0.3, h, z), p(0, h + rise - 0.2, z), gable);
    } else {
      B('tex').quad(p(-hw, h, -hd), p(hw, h, -hd), p(hw, h + rise, 0), p(-hw, h + rise, 0), red, [0, 0], [bd.w / 3, 0], [bd.w / 3, 1.5], [0, 1.5], cl);
      B('tex').quad(p(-hw, h, hd), p(hw, h, hd), p(hw, h + rise, 0), p(-hw, h + rise, 0), red, [0, 0], [bd.w / 3, 0], [bd.w / 3, 1.5], [0, 1.5], cl);
      for (const x of [-hw + 0.3, hw - 0.3]) B('flat').tri(p(x, h, -hd + 0.3), p(x, h, hd - 0.3), p(x, h + rise - 0.2, 0), gable);
    }
    if (bd.style === STYLE.PASTEL && hash(bd.x, 9) < 0.5) lbox(B('flat'), bd, -0.3, 0.3, h + rise * 0.4, h + rise + 0.8, bd.d / 4 - 0.3, bd.d / 4 + 0.3, C(0xd8cfc0));   // chimney
  }

  function drawHangarRoof(bd, tint) {
    // the old port hangars: corrugated walls and a curved roof
    const hw = bd.w / 2, hd = bd.d / 2, h = bd.h, along = bd.d >= bd.w, span = along ? hw : hd, rise = Math.min(4, span * 0.45);
    walls(bd, cell('hangar'), 6.4, tint, GF, h, { v0: 0 });
    const n = 6, cl = cell('hangar'), p = (lx, y, lz) => W(bd, lx, y, lz);
    for (let k = 0; k < n; k++) {
      const a0 = Math.PI * (k / n), a1 = Math.PI * ((k + 1) / n);
      const s0 = -Math.cos(a0) * span, s1 = -Math.cos(a1) * span, y0 = h + Math.sin(a0) * rise, y1 = h + Math.sin(a1) * rise;
      const L = along ? bd.d : bd.w, u = L / 6.4;
      if (along) B('tex').quad(p(s0, y0, -hd), p(s0, y0, hd), p(s1, y1, hd), p(s1, y1, -hd), C(0xf4f4f4), [0, 0], [u, 0], [u, 0.4], [0, 0.4], cl);
      else B('tex').quad(p(-hw, y0, s0), p(hw, y0, s0), p(hw, y1, s1), p(-hw, y1, s1), C(0xf4f4f4), [0, 0], [u, 0], [u, 0.4], [0, 0.4], cl);
      for (const e of along ? [-hd, hd] : [-hw, hw]) {
        const q = along ? [p(s0, h, e), p(s1, h, e), p(s1, y1, e), p(s0, y0, e)] : [p(e, h, s0), p(e, h, s1), p(e, y1, s1), p(e, y0, s0)];
        B('flat').quad(q[0], q[1], q[2], q[3], tint.clone().multiplyScalar(0.9));
      }
    }
  }

  function dome(fb, c, r, color, rings = 3, n = 8) {
    for (let i = 0; i < rings; i++) {
      const a0 = (i / rings) * Math.PI / 2, a1 = ((i + 1) / rings) * Math.PI / 2;
      for (let k = 0; k < n; k++) {
        const b0 = (k / n) * Math.PI * 2, b1 = ((k + 1) / n) * Math.PI * 2;
        const P = (a, b) => [c[0] + Math.cos(a) * r * Math.cos(b), c[1] + Math.sin(a) * r, c[2] + Math.cos(a) * r * Math.sin(b)];
        fb.quad(P(a0, b0), P(a0, b1), P(a1, b1), P(a1, b0), color);
      }
    }
  }

  function landmarkTop(bd) {
    const fb = B('flat'), h = bd.h, hw = bd.w / 2, hd = bd.d / 2, f = bd.face || 1;
    if (bd.landmark === 'habima') {
      for (let i = 0; i < 6; i++) { const z = -hd + 3 + (i * (bd.d - 6)) / 5; lbox(fb, bd, f * (hw + 3), f * (hw + 3.8), 0, h, z - 0.4, z + 0.4, C(0xffffff)); }
      lbox(fb, bd, f * hw, f * (hw + 5), h - 1, h + 0.6, -hd - 1, hd + 1, C(0xf4f4f4), true);
    } else if (bd.landmark === 'synagogue') {
      lbox(fb, bd, -8, 8, h, h + 1.5, -8, 8, C(0xe8dcc0));
      dome(fb, W(bd, 0, h + 1.5, 0), 6.5, C(0x9fb8be), 4, 10);
    } else if (bd.landmark === 'shalom') {
      lbox(fb, bd, -hw * 0.5, hw * 0.5, h, h + 4, -hd * 0.3, hd * 0.3, C(0xb8a888));
      lbox(fb, bd, -0.3, 0.3, h + 4, h + 22, -0.3, 0.3, C(0xdddddd));
      lbox(fb, bd, -0.5, 0.5, h + 21, h + 22, -0.5, 0.5, C(0xe53935));
    } else if (bd.landmark === 'cityhall') {
      lbox(fb, bd, -hw * 0.6, hw * 0.6, h, h + 3, -hd * 0.6, hd * 0.6, C(0xcfc9bc));
      flag(fb, W(bd, hw * 0.4, h + 3, 0), 9);
    } else if (bd.landmark === 'stpeter') {
      // the bell tower of St Peter's over the Jaffa port
      lbox(fb, bd, -2.5, 2.5, h, h + 9, -2.5, 2.5, C(0xe8c9a0));
      lbox(fb, bd, -2.8, 2.8, h + 9, h + 9.4, -2.8, 2.8, C(0xd8b890));
      dome(fb, W(bd, 0, h + 9.4, 0), 2.6, C(0xc9a27a), 3, 8);
      cyl(fb, W(bd, 0, 0, 0)[0], W(bd, 0, 0, 0)[2], 0.12, h + 11.5, h + 14, C(0x666666), 4);
    } else if (bd.landmark === 'mosque') {
      dome(fb, W(bd, 0, h, 0), Math.min(bd.w, bd.d) * 0.3, C(0xe8e0d0), 3, 10);
      const m = W(bd, hw - 1.6, 0, hd - 1.6);
      cyl(fb, m[0], m[2], 1.1, h, h + 16, C(0xf2e8d4), 8);
      cyl(fb, m[0], m[2], 1.6, h + 16, h + 16.6, C(0xe0d4bc), 8, C(0xe0d4bc));
      cyl(fb, m[0], m[2], 0.9, h + 16.6, h + 19, C(0xf2e8d4), 8);
      cone(fb, m[0], m[2], 1.0, h + 19, h + 22, C(0x6f8f6f), C(0x6f8f6f), 8);
    } else if (bd.landmark === 'azrieli_mall') {
      lbox(fb, bd, -hw, hw, h, h + 0.4, -hd, hd, C(0xd8d0c4));
    }
  }

  function flag(fb, p, poleH) {
    cyl(fb, p[0], p[2], 0.08, p[1], p[1] + poleH, C(0xdddddd), 4);
    const y = p[1] + poleH - 0.2, x = p[0], z = p[2];
    fb.quad([x, y, z], [x + 2.4, y, z], [x + 2.4, y - 1.7, z], [x, y - 1.7, z], C(0xffffff));
    for (const yy of [y - 0.25, y - 1.3]) fb.quad([x + 0.01, yy, z + 0.01], [x + 2.4, yy, z + 0.01], [x + 2.4, yy - 0.18, z + 0.01], [x + 0.01, yy - 0.18, z + 0.01], C(0x1f4fb4));
    const cx = x + 1.2, cy = y - 0.85, r = 0.32;
    for (const rot of [0, Math.PI]) {
      const P = (k) => [cx + Math.sin(rot + k * 2.094) * r, cy + Math.cos(rot + k * 2.094) * r, z + 0.012];
      fb.tri(P(0), P(1), P(2), C(0x1f4fb4));
    }
  }

  // ---- Azrieli: the round, the triangular and the square tower ----
  function drawAzrieli(bd, shape) {
    const fb = B('flat'), h = bd.h, cl = cell('glass');
    const glassT = C(0xc6dbea), frame = C(0xd9e2e8);
    let ring;
    if (shape === 'round') { const r = Math.min(bd.w, bd.d) / 2 * 1.08; ring = Array.from({ length: 20 }, (_, k) => [Math.cos(k / 20 * Math.PI * 2) * r, Math.sin(k / 20 * Math.PI * 2) * r]); }
    else if (shape === 'tri') { const r = Math.min(bd.w, bd.d) * 0.62; ring = [0, 1, 2].map((k) => [Math.cos(k * 2.094 + 0.3) * r, Math.sin(k * 2.094 + 0.3) * r]); }
    else { const hw = bd.w / 2, hd = bd.d / 2; ring = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]]; }
    for (let k = 0; k < ring.length; k++) {
      const p = ring[k], q = ring[(k + 1) % ring.length], len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      tquad(bd, p, q, 0, h, glassT, cl, Math.max(1, Math.round(len / 3.2)), 0, h / FLOOR);
      // a white band every ten floors
      for (let y = 32; y < h - 5; y += 32) B('flat').quad(W(bd, p[0] * 1.01, y, p[1] * 1.01), W(bd, q[0] * 1.01, y, q[1] * 1.01), W(bd, q[0] * 1.01, y + 0.8, q[1] * 1.01), W(bd, p[0] * 1.01, y + 0.8, p[1] * 1.01), frame);
    }
    const c = W(bd, 0, h, 0);
    for (let k = 0; k < ring.length; k++) { const p = ring[k], q = ring[(k + 1) % ring.length]; fb.tri(c, W(bd, p[0], h, p[1]), W(bd, q[0], h, q[1]), C(0xb8c4cc)); }
    if (shape === 'round') { cyl(fb, c[0], c[2], Math.min(bd.w, bd.d) * 0.3, h, h + 5, C(0xdfe6ea), 10, C(0xc6d0d6)); }
    if (shape === 'square') { lbox(fb, bd, -bd.w * 0.3, bd.w * 0.3, h, h + 7, -bd.d * 0.3, bd.d * 0.3, C(0xdfe6ea)); }
    if (shape === 'tri') { lbox(fb, bd, -3, 3, h, h + 4, -3, 3, C(0xdfe6ea)); }
    lbox(fb, bd, -0.3, 0.3, h, h + 14, -0.3, 0.3, C(0xe0e0e0));
  }

  // ---- the Jaffa clock tower ----
  function drawClockTower(bd) {
    const fb = B('flat'), stone = C(0xf1dfb8), cl = cell('stonewall');
    const box = (r, y0, y1, t = stone) => { for (const [a, b] of [[[-r, -r], [r, -r]], [[r, -r], [r, r]], [[r, r], [-r, r]], [[-r, r], [-r, -r]]]) tquad(bd, a, b, y0, y1, t, cl, 1, 0, (y1 - y0) / 3.2); fb.quad(W(bd, -r, y1, -r), W(bd, r, y1, -r), W(bd, r, y1, r), W(bd, -r, y1, r), t); };
    box(2.6, 0, 3, C(0xe8d2a8)); box(2.2, 3, 11); box(2.4, 11, 11.4, C(0xe8d2a8)); box(2.0, 11.4, 15);
    // clock faces on all four sides
    for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const cx = nx * 2.02, cz = nz * 2.02, P = (u, v) => W(bd, cx + (nz !== 0 ? u : 0), 13.2 + v, cz + (nx !== 0 ? u : 0));
      for (let k = 0; k < 10; k++) { const a0 = k / 10 * Math.PI * 2, a1 = (k + 1) / 10 * Math.PI * 2; fb.tri(P(0, 0), P(Math.cos(a0) * 1.2, Math.sin(a0) * 1.2), P(Math.cos(a1) * 1.2, Math.sin(a1) * 1.2), C(0xffffff)); }
      const hand = (ang, len) => { const q = (u, v) => { const p = P(u, v); return [p[0] + nx * 0.02, p[1], p[2] + nz * 0.02]; }; fb.quad(q(-0.05, 0), q(0.05, 0), q(Math.sin(ang) * len + 0.05, Math.cos(ang) * len), q(Math.sin(ang) * len - 0.05, Math.cos(ang) * len), C(0x222222)); };
      hand(0.9, 0.95); hand(-0.4, 0.65);
    }
    box(1.4, 15, 17, C(0xe8d2a8));
    cone(fb, bd.x, bd.z, 1.5, 17, 18.6, C(0xc9a27a), C(0xb88f66), 4);
    flag(fb, [bd.x, 18.6, bd.z], 2.5);
  }

  function drawRabinMemorial(bd) {
    // an upside-down pyramid of rusty steel standing on a stone base
    const fb = B('flat');
    lbox(fb, bd, -2.2, 2.2, 0, 1.2, -2.2, 2.2, C(0x9a958c));
    const apex = W(bd, 0, 1.2, 0), top = 6.2, r = 3.4;
    const c = [[-r, -r], [r, -r], [r, r], [-r, r]].map(([x, z]) => W(bd, x, top, z));
    for (let k = 0; k < 4; k++) fb.tri(apex, c[k], c[(k + 1) % 4], k % 2 ? C(0x8a4a2a) : C(0x7a3f22));
    fb.quad(c[0], c[1], c[2], c[3], C(0x6a3a20));
  }

  function drawKiosk(bd) {
    // a boulevard kiosk: a little box with a counter on every side and a wide roof for shade
    const fb = B('flat'), hw = bd.w / 2, hd = bd.d / 2;
    const kinds = ['kiosk', 'cafe', 'juice', 'cafe'];
    const sides = [[[hw, -hd], [hw, hd]], [[hw, hd], [-hw, hd]], [[-hw, hd], [-hw, -hd]], [[-hw, -hd], [hw, -hd]]];
    sides.forEach(([a, b], k) => tquad(bd, a, b, 0, 2.8, C(0xffffff), cell('shop_' + kinds[(k + bd.tint) % 4]), 1, 0.003, 0.997));
    lbox(fb, bd, -hw - 1.2, hw + 1.2, 2.8, 3.15, -hd - 1.2, hd + 1.2, C(0x2f6e4a), true);
    lbox(fb, bd, -hw, hw, 3.15, 3.5, -hd, hd, C(0xe8e8e0));
  }

  function drawTree(fb, bd) {
    const kind = bd.kind || 'tree';
    const greens = [C(0x3f8f3f), C(0x4fa04a), C(0x2f7a3a)];
    const box = (half, y0, y1, color) => lbox(fb, at(bd.x, bd.z), -half, half, y0, y1, -half, half, color, true);
    if (kind === 'palm') {
      box(0.17, 0, bd.h, C(0x8a6a48));
      const top = [bd.x, bd.h + 0.3, bd.z];
      for (let k = 0; k < 9; k++) {
        const a = (k / 9) * Math.PI * 2 + bd.x, r = 2.9, droop = k % 2 ? 1.3 : 0.5;
        const tip = [bd.x + Math.cos(a) * r, bd.h - droop, bd.z + Math.sin(a) * r];
        const mid = (s) => [bd.x + Math.cos(a + s) * r * 0.55, bd.h + 0.35, bd.z + Math.sin(a + s) * r * 0.55];
        fb.tri(top, mid(-0.28), tip, greens[k % 3]);
        fb.tri(top, tip, mid(0.28), greens[(k + 1) % 3]);
      }
    } else if (kind === 'ficus') {
      box(0.32, 0, bd.h * 0.45, C(0x6b4a2f));
      box(2.5, bd.h * 0.4, bd.h * 0.85, greens[bd.tint % 3]);
      box(1.7, bd.h * 0.85, bd.h, greens[(bd.tint + 1) % 3]);
    } else {
      box(0.2, 0, bd.h * 0.5, C(0x6b4a2f));
      box(1.25, bd.h * 0.45, bd.h, greens[bd.tint % 3]);
      box(0.8, bd.h * 0.75, bd.h + 0.6, greens[(bd.tint + 2) % 3]);
    }
  }

  function drawStall(fb, bd) {
    const f = bd.face || 1, col = C([0xd94f3d, 0x3d8fd9, 0xe8b23a, 0x4caf6a, 0xf08a4b, 0xffffff][bd.tint % 6]);
    lbox(fb, bd, -0.8, 0.8, 0, 0.9, -1.4, 1.4, C(0x8b6b45));
    const goods = [0xd9362b, 0xf29b1d, 0x5aa832, 0xf2d21d, 0x7a3fa0, 0xe8e2d0];
    for (let k = 0; k < 3; k++) lbox(fb, bd, -0.6, 0.6, 0.9, 1.12 + (k % 2) * 0.1, -1.3 + k * 0.9, -0.5 + k * 0.9, C(goods[(bd.tint + k * 2) % 6]));
    for (const z of [-1.4, 1.4]) lbox(fb, bd, -f * 0.8 - 0.05, -f * 0.8 + 0.05, 0.9, 2.6, z - 0.05, z + 0.05, C(0x555555));
    const p = (lx, y, lz) => W(bd, lx, y, lz);
    fb.quad(p(-f * 0.9, 2.6, -1.6), p(-f * 0.9, 2.6, 1.6), p(f * 1.5, 2.05, 1.6), p(f * 1.5, 2.05, -1.6), col);
  }

  function drawFountain(fb, bd) {
    const rainbow = [0xe53935, 0xfb8c00, 0xfdd835, 0x43a047, 0x1e88e5, 0x8e24aa, 0xd81b60, 0x00acc1];
    const N = 16, ring = (r, y0, y1, colorAt, top) => {
      for (let k = 0; k < N; k++) {
        const a0 = (k / N) * Math.PI * 2, a1 = ((k + 1) / N) * Math.PI * 2;
        const p0 = [bd.x + Math.cos(a0) * r, bd.z + Math.sin(a0) * r], p1 = [bd.x + Math.cos(a1) * r, bd.z + Math.sin(a1) * r];
        fb.quad([p0[0], y0, p0[1]], [p1[0], y0, p1[1]], [p1[0], y1, p1[1]], [p0[0], y1, p0[1]], colorAt(k));
        fb.tri([bd.x, y1, bd.z], [p0[0], y1, p0[1]], [p1[0], y1, p1[1]], top);
      }
    };
    ring(5.6, 0, 0.8, () => C(0xd8d4c8), C(0x58bfd0));
    ring(2.7, 0.8, 2.6, (k) => C(rainbow[k % 8]), C(0xeeeeee));
    ring(2.0, 2.6, 3.7, (k) => C(rainbow[(k + 3) % 8]), C(0xeeeeee));
    ring(1.2, 3.7, 4.5, (k) => C(rainbow[(k + 5) % 8]), C(0x9fe0f0));
  }

  // ======================= café tables, street furniture, the beach =======================
  const UMB = [0xd94f3d, 0x2f7a4c, 0xf6f1e6, 0x2c62b8, 0xe8a417, 0x8a2f4f];
  for (const t of map.cafeTables || []) job(t.x, t.z, () => {
    const fb = B('det');
    post(fb, t.x, t.z, 0.05, 0, 0.72, C(0x444444));
    const top = discPts([t.x, t.z], 0.4, 6).map((q) => [q[0], 0.74, q[1]]);
    for (let i = 1; i + 1 < top.length; i++) fb.tri(top[0], top[i], top[i + 1], C(0xf2f2ec));
    if (t.umbrella) {
      post(fb, t.x, t.z, 0.03, 0.74, 2.5, C(0xdddddd));
      cone(fb, t.x, t.z, 1.25, 2.1, 2.55, C(UMB[t.color % 6]), C(0xffffff), 6);
    }
  });
  for (const s of map.cafes || []) job(s.x, s.z, () => {
    const fb = B('det'), here = at(s.x, s.z, s.yaw), col = C(0x6b4a2f);
    lflat(fb, here, -0.2, 0.2, 0.45, -0.2, 0.2, col);
    lwallX(fb, here, -0.2, 0.2, 0.45, 0.95, -0.22, col);
    lwallX(fb, here, -0.18, 0.18, 0, 0.45, 0.15, C(0x333333));
    lwallX(fb, here, -0.18, 0.18, 0, 0.45, -0.15, C(0x333333));
  });

  for (const s of map.street || []) job(s.x, s.z, () => {
    const fb = B('det'), here = at(s.x, s.z, s.yaw);
    if (s.type === 'lamp') {
      lbox(fb, here, -0.07, 0.07, 0, 7.2, -0.07, 0.07, C(0x7d8288), false, false);
      lwallX(fb, here, -0.05, 0.05, 6.9, 7.0, 0, C(0x7d8288));
      lflat(fb, here, -0.05, 0.05, 6.98, 0, 1.6, C(0x7d8288));
      lbox(fb, here, -0.18, 0.18, 6.75, 6.95, 1.3, 1.9, C(0x5a5f66));
      lflat(B('dglow'), here, -0.14, 0.14, 6.74, 1.35, 1.85, C(0xfff3c4));
    } else if (s.type === 'light') {
      lbox(fb, here, -0.08, 0.08, 0, 5.6, -0.08, 0.08, C(0x2d2f33));
      for (let y = 0.3; y < 2.2; y += 0.6) lbox(fb, here, -0.09, 0.09, y, y + 0.3, -0.09, 0.09, C(0xf2c230), false, false);   // yellow-black base stripes
      lbox(fb, here, -0.05, 0.05, 5.4, 5.5, 0, s.arm || 3, C(0x2d2f33));
      for (const [lz, y] of [[0.15, 2.6], [s.arm || 3, 4.5]]) {
        lbox(fb, here, -0.2, 0.2, y, y + 1.0, lz - 0.17, lz + 0.17, C(0x1b1c1e));
        lwallX(fb, here, -0.32, 0.32, y - 0.1, y + 1.1, lz, C(0xf2c230));
        [[0xe53935, 0.78], [0xf7b500, 0.5], [0x32c45a, 0.22]].forEach(([c, dy], k) => {
          const lit = k === Math.floor(hash(s.x, s.z) * 3);
          for (const sd of [-1, 1]) lwallX(B(lit ? 'dglow' : 'det'), here, -0.09, 0.09, y + dy - 0.09, y + dy + 0.09, lz + sd * 0.19, lit ? C(c) : C(c).multiplyScalar(0.25));
        });
      }
    } else if (s.type === 'bus') {
      // a bus shelter: posts, a roof, a glass back, a bench and a poster; a pole with the round bus sign
      const grey = C(0xb7bcc2);
      for (const lx of [-2, 2]) lbox(fb, here, lx - 0.05, lx + 0.05, 0, 2.5, -0.75, -0.65, grey);
      lbox(fb, here, -2.2, 2.2, 2.5, 2.65, -0.9, 0.7, C(0xe9ecef), true);
      fb.quad(W(here, -2, 0.3, -0.7), W(here, 2, 0.3, -0.7), W(here, 2, 2.4, -0.7), W(here, -2, 2.4, -0.7), C(0x9fc7d9));
      tquad(here, [2.02, -0.75], [2.02, 0.45], 0.25, 2.25, C(0xffffff), cell('poster'), 1, 0.003, 0.997);
      lbox(fb, here, -1.6, 1.0, 0.45, 0.52, -0.65, -0.25, C(0x8a8f96));
      const sx = -2.6, sz = 0.4;
      lbox(fb, here, sx - 0.04, sx + 0.04, 0, 2.9, sz - 0.04, sz + 0.04, C(0x8a8f96));
      cyl(fb, W(here, sx, 0, sz)[0], W(here, sx, 0, sz)[2], 0.32, 2.7, 2.72, C(0xf2c230), 10, C(0xf2c230));
    } else if (s.type === 'bench') {
      const wood = C(0x9a6a3f);
      lbox(fb, here, -0.9, 0.9, 0.42, 0.48, -0.25, 0.2, wood);
      lbox(fb, here, -0.9, 0.9, 0.55, 0.9, -0.28, -0.24, wood);
      for (const x of [-0.75, 0.75]) lbox(fb, here, x - 0.04, x + 0.04, 0, 0.45, -0.22, 0.18, C(0x3a3d40));
    } else if (s.type === 'dumpster') {
      lbox(fb, here, -0.6, 0.6, 0.15, 1.25, -0.75, 0.75, C(0x2e7d32));
      lbox(fb, here, -0.62, 0.62, 1.25, 1.33, -0.78, 0.78, C(0x1f5f24));
      for (const [x, z] of [[-0.45, -0.6], [0.45, -0.6], [-0.45, 0.6], [0.45, 0.6]]) lbox(fb, here, x - 0.07, x + 0.07, 0, 0.15, z - 0.07, z + 0.07, C(0x222222), false, false);
    } else if (s.type === 'bin') {
      lbox(fb, here, -0.28, 0.28, 0.25, 0.95, -0.28, 0.28, C(0x2f7d3a));
      lbox(fb, here, -0.04, 0.04, 0, 0.3, -0.04, 0.04, C(0x555555));
    }
  });

  const beachCols = [0xe53935, 0xfdd835, 0x1e88e5, 0xffffff, 0xfb8c00];
  for (const s of map.beachSpots || []) job(s.x, s.z, () => {
    const fb = B('flat'), here = at(s.x, s.z, 0), x = s.x, z = s.z;
    if (s.type === 'umbrella') {
      const col = C(beachCols[s.color % 5]);
      lbox(fb, here, -0.04, 0.04, 0, 2.2, -0.04, 0.04, C(0xdddddd));
      cone(fb, x, z, 1.5, 1.9, 2.45, col, C(0xffffff), 6);
      lbox(fb, here, 0.5, 1.1, 0.2, 0.32, -0.9, 0.9, C(0xf2f2f2), true);
      lbox(fb, here, -1.1, -0.5, 0.2, 0.32, -0.9, 0.9, C(0x6fb3e0), true);
    } else if (s.type === 'lifeguard') {
      for (const [a, b] of [[-1.3, -1.3], [1.3, -1.3], [1.3, 1.3], [-1.3, 1.3]]) lbox(fb, here, a - 0.1, a + 0.1, 0, 2.2, b - 0.1, b + 0.1, C(0x8a6a48));
      lbox(fb, here, -1.7, 1.7, 2.2, 4.4, -1.7, 1.7, C(0xf4f4f4), true);
      fb.quad([x - 1.72, 3.0, z - 1.2], [x - 1.72, 3.0, z + 1.2], [x - 1.72, 4.0, z + 1.2], [x - 1.72, 4.0, z - 1.2], C(0x2b3d4d));
      lbox(fb, here, -2.1, 2.1, 4.4, 4.6, -2.1, 2.1, C(0x1e88e5), true);
      lbox(fb, here, 1.8, 2.2, 0, 2.2, -0.5, 0.5, C(0x8a6a48));
      lbox(fb, here, -0.05, 0.05, 4.6, 7.4, 1.6, 1.7, C(0xdddddd));
      fb.quad([x, 7.4, z + 1.7], [x, 7.4, z + 3.2], [x, 6.5, z + 3.2], [x, 6.5, z + 1.7], C(0xffffff));
    } else if (s.type === 'shower') {
      lbox(fb, here, -0.5, 0.5, 0, 0.12, -0.5, 0.5, C(0xbdb6a8));
      lbox(fb, here, -0.05, 0.05, 0.12, 2.6, -0.05, 0.05, C(0xc7ccd1));
      lbox(fb, here, -0.04, 0.04, 2.5, 2.58, 0, 0.6, C(0xc7ccd1));
      cyl(fb, x, z + 0.6, 0.12, 2.38, 2.5, C(0xc7ccd1), 6, C(0xc7ccd1));
    } else if (s.type === 'walkway') {
      const half = (s.len || 40) / 2;
      B('tex').quad([x - half, 0.03, z - 1], [x + half, 0.03, z - 1], [x + half, 0.03, z + 1], [x - half, 0.03, z + 1], C(0xffffff), [0, 0], [half, 0], [half, 0.25], [0, 0.25], cell('wood'));
    } else if (s.type === 'bar') {
      // a beach bar: a wooden hut with a straw roof, stools and a few tables with umbrellas
      lbox(fb, here, -2.5, 2.5, 0, 2.6, -2, 2, C(0xa0764a));
      lbox(fb, here, -2.7, -2.5, 0, 1.1, -2, 2, C(0x7a5634));
      const p = (lx, y, lz) => W(here, lx, y, lz);
      for (const sd of [-1, 1]) fb.quad(p(-3.4, 2.6, sd * 2.8), p(3.4, 2.6, sd * 2.8), p(3.4, 3.9, 0), p(-3.4, 3.9, 0), C(0xd8b76a));
      for (let k = 0; k < 4; k++) lbox(fb, here, -3.3, -3.0, 0, 0.75, -1.5 + k, -1.2 + k, C(0x6b4a2f));
      for (let k = 0; k < 3; k++) {
        const tx = x - 6, tz = z - 4 + k * 4;
        cyl(fb, tx, tz, 0.4, 0.72, 0.76, C(0xf0f0ea), 6, C(0xf6f6f0));
        lbox(fb, at(tx, tz), -0.04, 0.04, 0, 2.4, -0.04, 0.04, C(0xdddddd));
        cone(fb, tx, tz, 1.4, 2.0, 2.5, C(0xd8b76a), C(0xc9a75a), 6);
      }
    }
  });

  // boats tied up in the two harbours
  if (map.origin) {
    for (let z = 10; z < map.h - 10; z += 17) {
      if (shoreAt(map, z) !== 'port') continue;
      const c = coastAt(map, z), x = c - 7 - hash(z, 3) * 6;
      job(x, z, () => {
        const fb = B('flat'), here = at(x, z, Math.PI / 2 + (hash(z, 5) - 0.5) * 0.3);
        const hull = C([0xffffff, 0x2c62b8, 0xd23a2e, 0xf2f2f2][Math.floor(hash(z, 1) * 4)]);
        lbox(fb, here, -1.4, 1.4, -0.3, 0.7, -3.5, 3.5, hull);
        fb.tri(W(here, -1.4, 0.7, 3.5), W(here, 1.4, 0.7, 3.5), W(here, 0, 0.7, 5), hull);
        fb.tri(W(here, -1.4, -0.3, 3.5), W(here, 0, 0.7, 5), W(here, -1.4, 0.7, 3.5), hull);
        fb.tri(W(here, 1.4, -0.3, 3.5), W(here, 0, 0.7, 5), W(here, 1.4, 0.7, 3.5), hull);
        lbox(fb, here, -0.9, 0.9, 0.7, 1.9, -1.5, 0.8, C(0xf4f4f4));
        if (hash(z, 7) < 0.5) lbox(fb, here, -0.05, 0.05, 0.7, 8, 1.5, 1.6, C(0xdddddd));
      });
    }
  }

  // ======================= blue street-name signs =======================
  const plates = [];
  for (const r of map.roads) {
    if (!r.name || r.width <= 6) continue;
    let len = 0;
    for (let i = 1; i < r.pts.length; i++) len += Math.hypot(r.pts[i][0] - r.pts[i - 1][0], r.pts[i][1] - r.pts[i - 1][1]);
    if (len < 45) continue;
    plates.push([r, 0]);
    if (len > 220) plates.push([r, r.pts.length - 2]);
  }
  for (const [r, i] of plates) {
    const a = r.pts[i], b = r.pts[i + 1];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 12) continue;
    const dx = (b[0] - a[0]) / len, dz = (b[1] - a[1]) / len, along = i === 0 ? 7 : len - 7;
    const off = r.width / 2 + 1.5;
    const x = a[0] + dx * along - dz * off, z = a[1] + dz * along + dx * off;   // on the right-hand pavement
    if (buildingAt(map, x, z, 0.3) || onRoad(map, x, z, 0.3)) continue;
    job(x, z, () => {
      const uv = signs.take(r.name, r.nameHe);
      if (!uv) return;
      CUR.plates.push([r.name, r.nameHe]);
      lbox(B('flat'), at(x, z), -0.05, 0.05, 0, 3.1, -0.05, 0.05, C(0x8a8f96));
      const [u0, v0, du, dv] = uv, sb = B('sign'), white = C(0xffffff), cl = [0, 0, 1, 1];
      for (const s of [1, -1]) {
        const rx = dx * s, rz = dz * s, ox = -dz * s * 0.04, oz = dx * s * 0.04;
        const L = [x - rx * 1.2 + ox, z - rz * 1.2 + oz], R = [x + rx * 1.2 + ox, z + rz * 1.2 + oz];
        sb.quad([L[0], 2.55, L[1]], [R[0], 2.55, R[1]], [R[0], 3.0, R[1]], [L[0], 3.0, L[1]], white, [u0, v0], [u0 + du, v0], [u0 + du, v0 + dv], [u0, v0 + dv], cl);
      }
    });
  }

  // ======================= building and dropping chunks =======================
  // building one square, a few dozen things at a time, so it can be spread over several frames
  function* chunkBuilder(ch) {
    const ctx = { b: {}, plates: [] };
    for (let i = 0; i < ch.jobs.length; i++) {
      CUR = ctx;
      ch.jobs[i]();
      CUR = null;
      if (i % 40 === 39) yield;
    }
    ch.meshes = [];
    for (const [name, batch] of Object.entries(ctx.b)) {
      if (!batch.n) continue;
      const m = batch.mesh(mats[name]);
      m.userData.chunk = [ch.x, ch.z];
      m.name = name;
      m.userData.detail = name === 'det' || name === 'dglow';
      m.castShadow = name === 'flat' || name === 'tex';
      m.receiveShadow = true;
      m.visible = false;
      group.add(m);
      ch.meshes.push(m);
    }
    ch.plates = ctx.plates;
    ch.gen = null;
  }
  function buildChunk(ch) {
    if (!ch.gen) ch.gen = chunkBuilder(ch);
    while (!ch.gen.next().done && ch.gen);
    ch.gen = null;
  }
  function dropChunk(ch) {
    for (const m of ch.meshes) { group.remove(m); m.geometry.dispose(); }
    for (const [en, he] of ch.plates) signs.give(en, he);
    ch.meshes = null; ch.plates = [];
  }

  // the towers: always there, in a thinner haze, so Azrieli and Shalom stand on the skyline from far away
  {
    const ctx = { b: {}, plates: [] };
    for (const bd of map.buildings) if (bd.h >= TALL && !bd.tree) { CUR = ctx; drawThing(bd); CUR = null; }
    for (const cr of map.cranes || []) { CUR = ctx; drawCrane(cr); CUR = null; }
    const far = { tex: farFog(atlasMaterial(atlasTex)), flat: farFog(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })) };
    far.det = far.flat; far.glow = far.dglow = farFog(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    for (const [name, batch] of Object.entries(ctx.b)) {
      if (!batch.n || !far[name]) continue;
      const m = batch.mesh(far[name]);
      m.frustumCulled = false;
      m.castShadow = m.receiveShadow = true;
      group.add(m);
    }
  }

  // a tower crane: a lattice mast, the long jib and the short counter-jib with its weights, the cab and a hook
  function drawCrane(cr) {
    const fb = B('flat'), col = C(cr.color ? 0xe0412f : 0xf2b632), here = at(cr.x, cr.z, cr.yaw), h = cr.h, j = cr.jib;
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) lbox(fb, here, sx * 0.9 - 0.12, sx * 0.9 + 0.12, 0, h, sz * 0.9 - 0.12, sz * 0.9 + 0.12, col, false, false);
    for (let y = 2; y < h; y += 3) for (const sz of [-1, 1]) lbox(fb, here, -0.9, 0.9, y, y + 0.12, sz * 0.9 - 0.06, sz * 0.9 + 0.06, col, false, false);
    for (let y = 3.5; y < h; y += 3) for (const sx of [-1, 1]) lbox(fb, here, sx * 0.9 - 0.06, sx * 0.9 + 0.06, y, y + 0.12, -0.9, 0.9, col, false, false);
    lbox(fb, here, -1.3, 1.3, h, h + 1.6, -1.6, 1.1, C(0xdddddd));                        // the turntable and cab
    lbox(fb, here, -0.6, 0.6, h + 1.6, h + 4.5, -0.6, 0.6, col, false, true);              // the top peak
    lbox(fb, here, -0.7, 0.7, h + 1.6, h + 2.6, 0, j, col);                                // the jib
    lbox(fb, here, -0.8, 0.8, h + 1.6, h + 2.4, -j * 0.35, 0, col);                        // the counter-jib
    lbox(fb, here, -1.0, 1.0, h + 0.4, h + 1.8, -j * 0.33, -j * 0.22, C(0x8a8a8a));         // concrete weights
    for (const [z0, z1] of [[0.6, j], [-j * 0.33, -0.6]]) { const p = W(here, 0, h + 4.5, z0 > 0 ? 0 : 0); const q = W(here, 0, h + 2.6, z0 > 0 ? z1 : z0); fb.quad([p[0] - 0.05, p[1], p[2]], [p[0] + 0.05, p[1], p[2]], [q[0] + 0.05, q[1], q[2]], [q[0] - 0.05, q[1], q[2]], C(0x555555)); }
    const tz = j * (0.45 + hash(cr.x, cr.z) * 0.4), hy = h * (0.35 + hash(cr.z, cr.x) * 0.4);
    lbox(fb, here, -0.03, 0.03, hy, h + 1.6, tz - 0.03, tz + 0.03, C(0x333333), false, false);   // the hook's cable
    lbox(fb, here, -0.6, 0.6, hy - 0.8, hy, tz - 1.2, tz + 1.2, C(0x9a6a3f));                  // a load of planks on the hook
    lbox(fb, here, -0.5, 0.5, h + 2.6, h + 2.75, j - 1, j, C(0xff2a2a));                       // a red light at the tip
  }

  // called every frame: show the squares near you, build missing ones bit by bit, drop far ones
  let building = null;
  group.userData.cull = (x, z, range) => {
    const t0 = performance.now(), near = range + CHUNK / 2;
    let next = null, nextD = Infinity;
    for (const ch of chunks.values()) {
      const dx = Math.abs(ch.x - x), dz = Math.abs(ch.z - z);
      const visible = dx < near && dz < near;
      if (!ch.meshes && visible) {
        // you could see the hole: build it now (only at the start, or after a jump across the map)
        buildChunk(ch);
        if (building === ch) building = null;
      }
      if (ch.meshes) {
        const detail = visible && Math.hypot(Math.max(0, dx - CHUNK / 2), Math.max(0, dz - CHUNK / 2)) < DETAIL;
        for (const m of ch.meshes) m.visible = m.userData.detail ? detail : visible;
        if (dx > near + CHUNK * 2 || dz > near + CHUNK * 2) dropChunk(ch);
      } else if (dx < near + CHUNK && dz < near + CHUNK && Math.max(dx, dz) < nextD) { nextD = Math.max(dx, dz); next = ch; }
    }
    // the squares just beyond the haze are built ahead of time, a few milliseconds per frame
    if (!building && next) { building = next; next.gen = chunkBuilder(next); }
    while (building && performance.now() - t0 < 5) {
      if (building.gen.next().done || !building.gen) building = null;
    }
    sea.update(x, z);
  };
  group.userData.buildAll = () => { for (const ch of chunks.values()) if (!ch.meshes) buildChunk(ch); };
  group.userData.stats = () => ({ chunks: chunks.size, built: [...chunks.values()].filter((c) => c.meshes).length });
  return group;
}

// The sea: one wide sheet west of the coast, its colour deepening offshore, with moving glints and a
// line of foam that laps the sand. The animation is a tiny bit of shader maths, so it costs nothing on the CPU.
function buildSea(map) {
  const pos = [], off = [], M = 900;
  const coast = [[-M, coastAt(map, 0)], ...map.coast, [map.h + M, coastAt(map, map.h)]];
  const bands = [-3000, -400, -120, -40, -12, -3, 1.5];
  for (let i = 1; i < coast.length; i++) {
    const [z0, x0] = coast[i - 1], [z1, x1] = coast[i];
    for (let k = 1; k < bands.length; k++) {
      const a = bands[k - 1], b = bands[k];
      pos.push(x0 + a, -0.08, z0, x0 + b, -0.08, z0, x1 + b, -0.08, z1, x0 + a, -0.08, z0, x1 + b, -0.08, z1, x1 + a, -0.08, z1);
      off.push(a, b, b, a, b, a);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('shore', new THREE.Float32BufferAttribute(off, 1));
  g.computeVertexNormals();
  const uni = { uTime: { value: 0 } };
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uni.uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float shore;\nvarying float vShore;\nvarying vec2 vW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvShore = shore;\nvW = (modelMatrix * vec4(position, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying float vShore;\nvarying vec2 vW;')
      .replace('#include <color_fragment>', `
        float d = clamp(-vShore / 160.0, 0.0, 1.0);
        vec3 deep = vec3(0.03, 0.20, 0.42), mid = vec3(0.06, 0.40, 0.62), shallow = vec3(0.30, 0.70, 0.74);
        vec3 col = mix(shallow, mid, smoothstep(0.0, 0.18, d));
        col = mix(col, deep, smoothstep(0.15, 1.0, d));
        float w = sin(vW.x * 0.21 + vW.y * 0.07 + uTime * 1.3) + sin(vW.x * 0.13 - vW.y * 0.17 - uTime * 0.9) + sin(vW.y * 0.31 + uTime * 1.7) * 0.5;
        col *= 0.92 + w * 0.035;
        float glint = smoothstep(2.05, 2.4, w + sin(vW.x * 0.9 + vW.y * 0.6 + uTime * 2.3) * 0.6);
        col += vec3(0.55, 0.6, 0.6) * glint * (1.0 - smoothstep(0.0, 0.5, d)) * 0.6;
        float lap = -vShore - 2.0 + sin(vW.y * 0.05 + uTime * 0.8) * 2.0 + sin(vW.y * 0.17 - uTime * 1.1);
        float foam = 1.0 - smoothstep(0.0, 2.6, abs(lap));
        foam += (1.0 - smoothstep(0.0, 1.0, abs(lap - 7.0 - sin(uTime * 0.6 + vW.y * 0.03) * 2.0))) * 0.45;
        col = mix(col, vec3(0.95, 0.97, 0.97), clamp(foam, 0.0, 1.0) * 0.85);
        diffuseColor.rgb = col;`);
  };
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  const t0 = performance.now();
  return { mesh, update: () => { uni.uTime.value = (performance.now() - t0) / 1000; } };
}

// the towers' own haze: thinner than the street-level one, so they show up from across town
function farFog(mat, near = 120, far = 1500) {
  const prev = mat.onBeforeCompile, key = mat.customProgramCacheKey();
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev.call(mat, sh, r);
    sh.uniforms.tFogNear = { value: near };
    sh.uniforms.tFogFar = { value: far };
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <fog_pars_fragment>', '#include <fog_pars_fragment>\nuniform float tFogNear;\nuniform float tFogFar;')
      .replace('#include <fog_fragment>', '#ifdef USE_FOG\n  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, smoothstep(tFogNear, tFogFar, vFogDepth) * 0.85);\n#endif');
  };
  mat.customProgramCacheKey = () => key + 'farfog';
  return mat;
}

// a soft sky: pale at the horizon, deep blue overhead, a warm glow round the sun and a few clouds
export function buildSky() {
  const group = new THREE.Group();
  const geo = new THREE.SphereGeometry(300, 24, 12);
  const pos = geo.attributes.position, col = [];
  const low = C(HORIZON), high = C(0x3d8fdc), warm = C(0xfff1d0), c = new THREE.Color();
  const sunDir = new THREE.Vector3(-150, 170, -90).normalize(), v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.set(pos.getX(i), pos.getY(i), pos.getZ(i)).normalize();
    const t = Math.min(1, Math.max(0, v.y) * 1.7);
    c.copy(low).lerp(high, Math.pow(t, 0.8));
    c.lerp(warm, Math.pow(Math.max(0, v.dot(sunDir)), 6) * 0.7);
    col.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  group.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false })));
  const sun = new THREE.Mesh(new THREE.SphereGeometry(12, 12, 8), new THREE.MeshBasicMaterial({ color: 0xfffbe8, fog: false, depthWrite: false }));
  sun.position.set(-150, 170, -90);
  group.add(sun);
  // clouds: soft white blobs painted once, laid on flat sheets high in the sky
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 128;
  const x = cv.getContext('2d');
  for (let i = 0; i < 14; i++) {
    const cx = 40 + Math.random() * 176, cy = 50 + Math.random() * 40, r = 18 + Math.random() * 26;
    const gr = x.createRadialGradient(cx, cy, 0, cx, cy, r);
    gr.addColorStop(0, 'rgba(255,255,255,.85)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = gr; x.fillRect(0, 0, 256, 128);
  }
  const ct = new THREE.CanvasTexture(cv);
  ct.colorSpace = THREE.SRGBColorSpace;
  const cm = new THREE.MeshBasicMaterial({ map: ct, transparent: true, depthWrite: false, fog: false, opacity: 0.9 });
  for (let i = 0; i < 7; i++) {
    const a = i * 0.9 + 0.4, d = 230, h = 95 + (i % 3) * 25;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(150 + (i % 2) * 70, 60), cm);
    m.position.set(Math.cos(a) * d, h, Math.sin(a) * d);
    m.lookAt(0, h * 0.4, 0);
    group.add(m);
  }
  group.renderOrder = -1;
  return group;
}
export const HORIZON = 0xdcecf4;
