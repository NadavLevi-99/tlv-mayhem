// Fire, smoke, sparks, blood puffs, flying debris, marks left on the ground, shock rings and fireballs.
// Everything is pooled and capped, and the many little boxes are instanced meshes: a handful of draw calls in all.
import * as THREE from 'three';
import { BOX } from './models.js';
import { coastAt, onRoad } from '../sim/map.js';

const KIND = { fire: 0xff8a1e, hot: 0xffe066, smoke: 0x3a3a3a, grey: 0x888888, blood: 0xb01818, dust: 0xd8ccb0, spark: 0xfff6c8, dark: 0x1d1b1a, ember: 0xff4a1a,
  wood: 0x8a5a2e, water: 0xd8f0ff, glass: 0xbfe6f2, brass: 0xd8a83a, plaster: 0xe8e2d4, sand: 0xe2cc98, paper: 0xf4f1e8, melon: 0xe0445a, juice: 0xf2a21d };
const RISES = { smoke: 1, grey: 1, dust: 1, dark: 1 };
const PARTS = 900, DECALS = 90, DEBRIS = 90, RINGS = 6, BALLS = 8;

export function createEffects(scene, map, sharp) {
  const M = new THREE.Matrix4(), S = new THREE.Vector3(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), C = new THREE.Color();
  const instanced = (n, material) => {
    const m = new THREE.InstancedMesh(BOX, material, n);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.setColorAt(0, C.setHex(0xffffff));
    m.instanceColor.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false; m.count = 0;
    scene.add(m);
    return m;
  };

  // ---- particles: little flying boxes (swap-remove arrays, no allocation per frame) ----
  const pm = instanced(PARTS, new THREE.MeshBasicMaterial({ color: 0xffffff }));
  const px = new Float32Array(PARTS), py = new Float32Array(PARTS), pz = new Float32Array(PARTS), vx = new Float32Array(PARTS), vy = new Float32Array(PARTS), vz = new Float32Array(PARTS);
  const life = new Float32Array(PARTS), max = new Float32Array(PARTS), size = new Float32Array(PARTS), grav = new Float32Array(PARTS), col = new Uint32Array(PARTS), rise = new Uint8Array(PARTS);
  let np = 0;
  function puff(kind, x, y, z, ax, ay, az, l, s) {
    if (np >= PARTS) return;
    const i = np++;
    px[i] = x; py[i] = y; pz[i] = z; vx[i] = ax; vy[i] = ay; vz[i] = az; life[i] = max[i] = l; size[i] = s;
    rise[i] = RISES[kind] ? 1 : 0;
    grav[i] = rise[i] ? -1.5 : kind === 'ember' ? 3 : 9;
    col[i] = KIND[kind] ?? 0xffffff;
  }
  function stepParts(dt, eye) {
    for (let i = 0; i < np; i++) {
      life[i] -= dt;
      if (life[i] <= 0) {
        const j = --np;
        px[i] = px[j]; py[i] = py[j]; pz[i] = pz[j]; vx[i] = vx[j]; vy[i] = vy[j]; vz[i] = vz[j];
        life[i] = life[j]; max[i] = max[j]; size[i] = size[j]; grav[i] = grav[j]; col[i] = col[j]; rise[i] = rise[j];
        i--; continue;
      }
      vy[i] -= grav[i] * dt;
      if (rise[i]) { vx[i] *= 1 - dt * 0.6; vz[i] *= 1 - dt * 0.6; }
      px[i] += vx[i] * dt; py[i] = Math.max(0.05, py[i] + vy[i] * dt); pz[i] += vz[i] * dt;
      const k = life[i] / max[i];
      let s = size[i] * (rise[i] ? 1.6 - k * 0.8 : 0.3 + k * 0.7);
      // smoke right in front of the camera would fill the screen with big grey boxes: it shrinks away there
      if (rise[i] && eye) s *= Math.max(0, Math.min(1, (Math.hypot(px[i] - eye.x, py[i] - eye.y, pz[i] - eye.z) - 2.5) / 6));
      M.makeScale(s, s, s); M.setPosition(px[i], py[i], pz[i]);
      pm.setMatrixAt(i, M);
      // fire cools to red and then dark as it dies
      let c = col[i];
      if (c === KIND.fire && k < 0.35) c = k < 0.15 ? 0x5a2a1a : 0xc83a14;
      pm.setColorAt(i, C.setHex(c));
    }
    pm.count = np;
    pm.instanceMatrix.needsUpdate = true; pm.instanceColor.needsUpdate = true;
  }

  // ---- marks on the ground: blood and scorch, a ring buffer ----
  const dm = instanced(DECALS, new THREE.MeshLambertMaterial({ color: 0xffffff }));
  dm.receiveShadow = sharp;
  const decals = [];
  let dNext = 0;
  const groundY = (x, z) => {
    if (x < coastAt(map, z) + 62) return -0.04;   // sand
    if (onRoad(map, x, z, 0)) return 0.06;
    return onRoad(map, x, z, 3.2) ? 0.02 : -0.13;
  };
  function mark(x, z, w, d, rot, hex, now, ttl = 50) {
    const k = dNext++ % DECALS;
    decals[k] = { x, z, w, d, rot, hex, born: now, ttl, y: groundY(x, z) + 0.004 * (k % 6) };
  }
  function stepDecals(now) {
    let n = 0;
    for (const m of decals) {
      if (!m) continue;
      const age = now - m.born;
      if (age > m.ttl || age < 0) continue;
      const k = Math.min(1, (m.ttl - age) / 6) * Math.min(1, 0.4 + age * 6);   // spreads out quickly, shrinks away at the end
      Q.setFromAxisAngle(P.set(0, 1, 0), m.rot);
      M.compose(P.set(m.x, m.y, m.z), Q, S.set(m.w * k, 0.02, m.d * k));
      dm.setMatrixAt(n, M); dm.setColorAt(n, C.setHex(m.hex)); n++;
    }
    dm.count = n;
    dm.instanceMatrix.needsUpdate = true; dm.instanceColor.needsUpdate = true;
  }
  function blood(x, z, now, big = 1) {
    mark(x, z, 0.9 * big, 0.7 * big, Math.random() * 3, 0x7a0e0e, now);
    for (let i = 0; i < 2; i++) mark(x + rnd(0.6 * big), z + rnd(0.6 * big), 0.3, 0.3, Math.random() * 3, 0x8e1414, now);
  }
  function scorch(x, z, r, now) {
    mark(x, z, r * 0.55, r * 0.55, Math.random() * 3, 0x151312, now, 70);
    mark(x, z, r * 0.75, r * 0.3, Math.random() * 3, 0x24201c, now, 70);
    for (let i = 0; i < 4; i++) { const a = Math.random() * 6.28, d = r * (0.3 + Math.random() * 0.25); mark(x + Math.sin(a) * d, z + Math.cos(a) * d, r * 0.18, r * 0.18, a, 0x1d1a17, now, 70); }
  }

  // ---- debris: chunks that fly, spin, bounce and settle ----
  const bm = instanced(DEBRIS, new THREE.MeshLambertMaterial({ color: 0xffffff }));
  bm.castShadow = sharp;
  const chunks = [];
  let bNext = 0;
  function debris(x, y, z, n, power, hexes) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.28, sp = power * (0.4 + Math.random() * 0.8);
      chunks[bNext++ % DEBRIS] = { x: x + rnd(0.5), y: y + Math.random(), z: z + rnd(0.5), vx: Math.sin(a) * sp, vy: 5 + Math.random() * power, vz: Math.cos(a) * sp,
        rx: Math.random() * 6, ry: Math.random() * 6, wx: rnd(14), wy: rnd(14), s: 0.12 + Math.random() * 0.28, hex: hexes[i % hexes.length], t: 0, rest: false };
    }
  }
  function stepDebris(dt) {
    let n = 0;
    for (const c of chunks) {
      if (!c || c.t > 9) continue;
      c.t += dt;
      if (!c.rest) {
        c.vy -= 22 * dt;
        c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt;
        c.rx += c.wx * dt; c.ry += c.wy * dt;
        if (c.y < c.s / 2) {
          c.y = c.s / 2;
          if (c.vy < -2.5) { c.vy *= -0.38; c.vx *= 0.6; c.vz *= 0.6; c.wx *= 0.6; c.wy *= 0.6; }
          else { c.rest = true; c.rx = Math.round(c.rx / 1.5708) * 1.5708; }
        }
      }
      const k = c.t > 8 ? 9 - c.t : 1;
      Q.setFromEuler(E.set(c.rx, c.ry, 0));
      M.compose(P.set(c.x, c.y, c.z), Q, S.set(c.s * k, c.s * 0.7 * k, c.s * 1.2 * k));
      bm.setMatrixAt(n, M); bm.setColorAt(n, C.setHex(c.hex)); n++;
    }
    bm.count = n;
    bm.instanceMatrix.needsUpdate = true; bm.instanceColor.needsUpdate = true;
  }

  // ---- shock rings on the ground and fireballs that swell, then rise and darken ----
  const ringGeo = new THREE.RingGeometry(0.82, 1, 28).rotateX(-Math.PI / 2);
  const rings = [];
  for (let i = 0; i < RINGS; i++) {
    const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xfff1c8, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    m.visible = false; scene.add(m); rings.push({ m, t: 9, r: 1 });
  }
  const ballGeo = new THREE.IcosahedronGeometry(1, 1);
  const balls = [];
  for (let i = 0; i < BALLS; i++) {
    const outer = new THREE.Mesh(ballGeo, new THREE.MeshBasicMaterial({ color: 0xff9a2a, transparent: true, depthWrite: false }));
    const core = new THREE.Mesh(ballGeo, new THREE.MeshBasicMaterial({ color: 0xfff3b0, transparent: true, depthWrite: false }));
    outer.visible = core.visible = false; scene.add(outer, core);
    balls.push({ outer, core, t: 9, r: 1, x: 0, y: 0, z: 0 });
  }
  let ringNext = 0, ballNext = 0;
  // one light that flashes with the blasts (always in the scene, so the shaders never change)
  const light = new THREE.PointLight(0xffa040, 0, 45, 1.6);
  scene.add(light);
  let lightT = 9, lightMax = 0;

  const rnd = (a) => (Math.random() - 0.5) * 2 * a;
  const GAS_DEBRIS = [0xb8bec4, 0x8a9096, 0xd8352a, 0x2a2a2a], CAR_DEBRIS = [0x2a2a2a, 0x1c1a18, 0x5a5a5a, 0x8a8a8a, 0x3a3a3a], STREET_DEBRIS = [0x6a6660, 0x8a8478, 0x3a3836, 0xb5aa96];

  function explosion(ex, now, nearPlayer) {
    const y = ex.y || 0, r = ex.radius || 8;
    const b = balls[ballNext++ % BALLS];
    Object.assign(b, { t: 0, r, x: ex.x, y: y + 1.1, z: ex.z });
    if (!y) {
      const ring = rings[ringNext++ % RINGS];
      ring.t = 0; ring.r = r; ring.m.position.set(ex.x, 0.12, ex.z);
      scorch(ex.x, ex.z, r, now);
    }
    light.position.set(ex.x, y + 3, ex.z); lightT = 0; lightMax = Math.min(18, 8 + r);
    const gas = r < 7.5 && r > 6.5, many = nearPlayer ? 1 : 0.5;
    for (let i = 0; i < 34 * many; i++) puff(i % 3 ? 'fire' : 'hot', ex.x + rnd(1), 0.8 + y + Math.random(), ex.z + rnd(1), rnd(10), 3 + Math.random() * 10, rnd(10), 0.5 + Math.random() * 0.6, 0.75);
    for (let i = 0; i < 22 * many; i++) puff('spark', ex.x, 1 + y, ex.z, rnd(22), 4 + Math.random() * 14, rnd(22), 0.35 + Math.random() * 0.4, 0.13);
    for (let i = 0; i < 18 * many; i++) puff(i % 2 ? 'smoke' : 'dark', ex.x + rnd(2), 1.5 + y + Math.random() * 2, ex.z + rnd(2), rnd(2.5), 2.5 + Math.random() * 3.5, rnd(2.5), 1.8 + Math.random() * 1.6, 1.4);
    for (let i = 0; i < 10 * many; i++) puff('ember', ex.x, 1.5 + y, ex.z, rnd(8), 6 + Math.random() * 8, rnd(8), 1.2 + Math.random(), 0.12);
    if (!y) debris(ex.x, 0.5, ex.z, Math.round((gas ? 10 : 14) * many), r * 1.1, gas ? GAS_DEBRIS : r >= 8 ? CAR_DEBRIS : STREET_DEBRIS);
  }

  function stepBlasts(dt) {
    for (const g of rings) {
      if (g.t > 0.5) { g.m.visible = false; continue; }
      g.t += dt;
      const k = Math.min(1, g.t / 0.45);
      g.m.visible = true;
      g.m.scale.setScalar(0.5 + g.r * 1.8 * Math.sqrt(k));
      g.m.material.opacity = 0.85 * (1 - k);
    }
    for (const b of balls) {
      if (b.t > 1.6) { b.outer.visible = b.core.visible = false; continue; }
      b.t += dt;
      const t = b.t, grow = Math.min(1, t / 0.18);
      const rr = b.r * (0.25 + 0.35 * grow) * (t > 0.5 ? Math.max(0.2, 1 - (t - 0.5) / 1.3) : 1);
      const yy = b.y + (t > 0.25 ? (t - 0.25) * 4.5 : 0);   // the fireball rises
      b.outer.visible = b.core.visible = true;
      b.outer.position.set(b.x, yy, b.z); b.core.position.set(b.x, yy - rr * 0.1, b.z);
      b.outer.scale.setScalar(rr); b.core.scale.setScalar(rr * 0.62 * Math.max(0, 1 - t / 0.7));
      b.outer.rotation.y = t * 2;
      b.outer.material.color.setHex(t < 0.3 ? 0xffb43a : t < 0.7 ? 0xf26a1e : 0x6a2a14);
      b.outer.material.opacity = t < 0.8 ? 0.92 : Math.max(0, 0.92 * (1 - (t - 0.8) / 0.8));
      b.core.material.opacity = 0.95;
      b.core.visible = t < 0.7;
      if (t > 0.3 && Math.random() < 0.5) puff('smoke', b.x + rnd(rr * 0.5), yy, b.z + rnd(rr * 0.5), rnd(1), 3, rnd(1), 2.5, 1.2);
    }
    lightT += dt;
    light.intensity = lightT < 0.6 ? lightMax * 30 * (1 - lightT / 0.6) : 0;
  }

  // ---- the smoke column over a wreck, burning people ----
  function stepSmoke(world, dt, px, pz) {
    for (const v of world.vehicles) {
      if (!v.dead || v.deadT > 50 || Math.abs(v.x - px) > 130 || Math.abs(v.z - pz) > 130) continue;
      const rate = v.deadT < 15 ? 7 : 3;
      if (Math.random() < rate * dt) puff(Math.random() < 0.5 ? 'smoke' : 'dark', v.x + rnd(0.7), 1.3, v.z + rnd(0.7), rnd(0.5) + 0.4, 3 + Math.random() * 1.5, rnd(0.5), 4 + Math.random() * 2, 1);
      if (v.deadT < 8 && Math.random() < 6 * dt) puff('fire', v.x + rnd(0.8), 0.8, v.z + rnd(0.8), rnd(0.4), 1.5 + Math.random(), rnd(0.4), 0.5, 0.45);
    }
    for (const e of world.peds) {
      if (!(e.burnT > 0) || Math.abs(e.x - px) > 80 || Math.abs(e.z - pz) > 80) continue;
      if (Math.random() < 0.7) puff(Math.random() < 0.5 ? 'fire' : 'hot', e.x + rnd(0.25), 0.6 + Math.random() * 1.2 + (e.y || 0), e.z + rnd(0.25), rnd(0.5), 2.5, rnd(0.5), 0.4, 0.3);
    }
  }

  function update(world, dt, now, px, pz, eye) {
    stepSmoke(world, dt, px, pz);
    stepParts(dt, eye);
    stepDecals(now);
    stepDebris(dt);
    stepBlasts(dt);
  }

  return { puff, update, explosion, blood, mark, debris, rnd };
}
