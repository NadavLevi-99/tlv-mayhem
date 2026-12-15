// Driving looks: ramps and speed bumps on the streets, skid marks, the springy car bodies,
// steering and spinning wheels, tyre smoke, sand dust, sparks and damage smoke.
// Only reads the game state.
import * as THREE from 'three';
import { features } from '../sim/surface.js';
import { SURFACES } from '../sim/surface.js';
import { damageBody, looseBumper } from './models.js';

const SKIDS = 1400;   // skid mark pieces kept (oldest are reused): they stay on the road a good while

function buildFeatures(map) {
  const pos = [], col = [];
  const c = new THREE.Color();
  const quad = (a, b, d, e, hex) => {
    c.setHex(hex);
    pos.push(...a, ...b, ...d, ...a, ...d, ...e);
    for (let i = 0; i < 6; i++) col.push(c.r, c.g, c.b);
  };
  const f = features(map);
  for (const r of f.ramps) {
    const s = Math.sin(r.yaw), co = Math.cos(r.yaw);
    // local (across, up, along from the low end) to world
    const P = (x, y, a) => [r.x - co * x + s * (a - r.len / 2), y, r.z + s * x + co * (a - r.len / 2)];
    const hw = r.wid / 2, L = r.len, H = r.h, B = r.len + r.back;
    const site = r.kind === 'site';
    const top = site ? [0xe8742a, 0xf2f2f2] : [0xd9bd84, 0xceb179];
    const side = site ? 0x6a5a48 : 0xc2a66e;
    const n = 6;
    for (let i = 0; i < n; i++) {   // the slope in stripes
      const a0 = (L * i) / n, a1 = (L * (i + 1)) / n;
      quad(P(-hw, H * a0 / L + 0.02, a0), P(hw, H * a0 / L + 0.02, a0), P(hw, H * a1 / L + 0.02, a1), P(-hw, H * a1 / L + 0.02, a1), top[i % 2]);
    }
    quad(P(-hw, H + 0.02, L), P(hw, H + 0.02, L), P(hw, 0.02, B), P(-hw, 0.02, B), side);
    for (const x of [-hw, hw]) {
      // the two sides: a triangle up and a triangle down, as quads with a repeated corner
      quad(P(x, 0.02, 0), P(x, H + 0.02, L), P(x, 0.02, L), P(x, 0.02, 0), side);
      quad(P(x, 0.02, L), P(x, H + 0.02, L), P(x, 0.02, B), P(x, 0.02, L), side);
    }
    if (site) for (const x of [-hw - 0.3, hw + 0.3]) {   // a pair of striped warning posts
      for (let k = 0; k < 4; k++) {
        const y0 = k * 0.3, y1 = y0 + 0.3, a = -0.6;
        quad(P(x - 0.1, y0, a), P(x + 0.1, y0, a), P(x + 0.1, y1, a), P(x - 0.1, y1, a), k % 2 ? 0xf2f2f2 : 0xd8262a);
      }
    }
  }
  for (const b of f.bumps) {
    const s = Math.sin(b.yaw), co = Math.cos(b.yaw);
    const P = (x, y, a) => [b.x - co * x + s * a, y, b.z + s * x + co * a];
    const hw = b.wid / 2, d = 0.45, n = Math.max(2, Math.round(b.wid / 0.6));
    for (let i = 0; i < n; i++) {
      const x0 = -hw + (b.wid * i) / n, x1 = -hw + (b.wid * (i + 1)) / n, hex = i % 2 ? 0x1a1a1a : 0xf2c417;
      quad(P(x0, 0.16, -d * 0.4), P(x1, 0.16, -d * 0.4), P(x1, 0.16, d * 0.4), P(x0, 0.16, d * 0.4), hex);
      quad(P(x0, 0.05, -d), P(x1, 0.05, -d), P(x1, 0.16, -d * 0.4), P(x0, 0.16, -d * 0.4), hex);
      quad(P(x0, 0.16, d * 0.4), P(x1, 0.16, d * 0.4), P(x1, 0.05, d), P(x0, 0.05, d), hex);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  return mesh;
}

export function createDriveFx(scene, map, puff) {
  scene.add(buildFeatures(map));

  // skid marks: one mesh, a ring of quads reused oldest-first
  const skPos = new Float32Array(SKIDS * 12);
  const skIdx = new Uint16Array(SKIDS * 6);
  for (let i = 0; i < SKIDS; i++) skIdx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
  const skGeo = new THREE.BufferGeometry();
  skGeo.setAttribute('position', new THREE.BufferAttribute(skPos, 3).setUsage(THREE.DynamicDrawUsage));
  skGeo.setIndex(new THREE.BufferAttribute(skIdx, 1));
  const skids = new THREE.Mesh(skGeo, new THREE.MeshBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
  skids.frustumCulled = false;
  scene.add(skids);
  let skNext = 0, skDirty = false;
  function mark(a, b, w) {
    const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
    const nx = (-dz / l) * w, nz = (dx / l) * w, o = skNext * 12, y = 0.07;
    skPos.set([a[0] + nx, y, a[1] + nz, a[0] - nx, y, a[1] - nz, b[0] - nx, y, b[1] - nz, b[0] + nx, y, b[1] + nz], o);
    skNext = (skNext + 1) % SKIDS; skDirty = true;
  }
  const rnd = (a) => (Math.random() - 0.5) * 2 * a;

  // every frame, for each vehicle mesh
  function vehicle(o, v, now, dt, isMine, close) {
    const u = o.userData;
    // two wheels lean into turns and lift the front on a wheelie (pivoting on the back wheel)
    const wh = v.wheelie || 0;
    // (a car left half up on the kerb sits tilted until somebody moves it)
    const tilt = v.tilt && v.parkSpot && v.driver === null ? v.tilt : 0;
    o.position.set(v.x, (v.y || 0) + Math.sin(wh) * 0.65 + (tilt ? 0.08 : 0), v.z);
    o.rotation.set(-(v.pitch || 0) - wh, v.yaw, (v.roll || 0) + (v.lean || 0) + tilt);
    const body = u.body;
    if (!body) return;
    // dents: the body is squashed in on the side that was hit
    const dm = v.dmg;
    if (dm && !v.dead) {
      if (u.dver !== dm.ver) {
        u.dver = dm.ver;
        body.scale.set(1 - 0.05 * (dm.l + dm.s), 1 - 0.035 * Math.max(dm.f, dm.r, dm.l, dm.s), 1 - 0.07 * (dm.f + dm.r));
        body.position.x = (dm.s - dm.l) * v.T.wid * 0.025;
        body.position.z = (dm.r - dm.f) * v.T.len * 0.035;
        body.rotation.y = (dm.f - dm.r) * (dm.l - dm.s) * 0.06;
        // a bumper hanging by one corner
        for (const [key, end] of [['f', 1], ['r', -1]]) {
          const hang = dm[key] > 0.5 && dm[key] <= 0.8 && u.shell;
          const slot = key === 'f' ? 'hangF' : 'hangR';
          if (hang && !u[slot]) {
            const m = u[slot] = looseBumper(u.col, v.T.wid);
            m.position.set(0.12, 0.32, end * ((u.L || v.T.len) / 2 - 0.02));
            m.rotation.set(0.12 * end, 0, 0.24);
            body.add(m);
          } else if (!hang && u[slot]) { body.remove(u[slot]); u[slot] = null; }
        }
      }
    } else if (u.dver !== undefined) {
      u.dver = undefined;
      body.scale.set(1, 1, 1); body.position.x = body.position.z = 0; body.rotation.y = 0;
      for (const slot of ['hangF', 'hangR']) if (u[slot]) { body.remove(u[slot]); u[slot] = null; }
    }
    if (!v.dead) damageBody(o, v);
    const sp = Math.abs(v.speed);
    let ry = (v.sy || 0) * 0.6, rx = -(v.sp || 0), rz = -(v.sr || 0);
    if (isMine && v.surf && !v.air) {   // the road surface shakes the body
      const k = SURFACES[v.surf].rumble * Math.min(1, sp / 12);
      if (k > 0) { ry += Math.sin(now * 47) * 0.025 * k; rx += Math.sin(now * 33 + 1) * 0.012 * k; rz += Math.sin(now * 29) * 0.012 * k; }
    }
    body.position.y = ry; body.rotation.x = rx; body.rotation.z = rz;
    if (!close || v.dead) return;
    // wheels: front ones steer, all of them roll
    if (u.wheels) {
      let steer = v.steer || 0;
      if (v.driver !== 'player') {
        const turn = u.lastYaw === undefined || dt <= 0 ? 0 : Math.atan2(Math.sin(v.yaw - u.lastYaw), Math.cos(v.yaw - u.lastYaw)) / dt;
        steer = Math.max(-1, Math.min(1, -turn / Math.max(1.5, sp * 0.25)));
      }
      u.lastYaw = v.yaw;
      u.spin = ((u.spin || 0) + (v.speed * dt) / (u.wheelR * 0.5)) % (Math.PI * 2);
      for (const w of u.wheels) { w.rotation.x = u.spin; w.rotation.y = w.userData.front ? -steer * 0.5 : 0; }
    }
    // tyre smoke, skid marks, sand dust: at the back wheels
    const s = Math.sin(v.yaw), c = Math.cos(v.yaw), hl = v.T.len / 2 - 0.7, hw = v.T.wid / 2 - 0.15;
    const slide = Math.abs(v.slip || 0);
    const skidding = !v.air && (v.y || 0) < 0.15 && ((sp > 3 && (slide > 2 || v.drifting)) || v.burnout) && v.surf !== 'sand';
    u.trail = u.trail || [null, null];
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1;
      const wx = v.x - s * hl - c * hw * side, wz = v.z - c * hl + s * hw * side;
      if (skidding) {
        const last = u.trail[i];
        if (last && Math.hypot(wx - last[0], wz - last[1]) > 0.35) { mark(last, [wx, wz], 0.13); u.trail[i] = [wx, wz]; }
        else if (!last) u.trail[i] = [wx, wz];
        if (Math.random() < (v.burnout ? 0.9 : 0.35)) puff('grey', wx, 0.25, wz, rnd(0.8), 0.8 + Math.random() * 0.6, rnd(0.8), v.burnout ? 1.4 : 0.7, v.burnout ? 0.55 : 0.28 + Math.min(0.25, slide * 0.025));
      } else u.trail[i] = null;
      if (isMine && v.surf === 'sand' && sp > 4 && !v.air && Math.random() < 0.6) puff('dust', wx, 0.25, wz, rnd(1.5) - s * sp * 0.15, 1 + Math.random(), rnd(1.5) - c * sp * 0.15, 0.8, 0.45);
    }
    if (isMine && v.boosting) {
      const bx = v.x - s * v.T.len / 2, bz = v.z - c * v.T.len / 2;
      for (let i = 0; i < 2; i++) puff(i ? 'fire' : 'hot', bx, 0.5 + (v.y || 0), bz, -s * 8 + rnd(1), 0.3, -c * 8 + rnd(1), 0.22, 0.32);
    }
    // damage: grey smoke below half, black smoke below a quarter (fire is drawn when it burns)
    const hp = v.hp / v.T.hp;
    // steam from under the bonnet once it is badly knocked about
    if (!v.burning && hp < 0.75 && hp >= 0.5 && Math.random() < 0.25) {
      const fx = v.x + s * v.T.len * 0.36, fz = v.z + c * v.T.len * 0.36;
      puff('dust', fx + rnd(0.3), 0.95 + (v.y || 0), fz + rnd(0.3), rnd(0.3), 1.4, rnd(0.3), 0.8, 0.32);
    }
    if (!v.burning && hp < 0.5) {
      const fx = v.x + s * v.T.len * 0.38, fz = v.z + c * v.T.len * 0.38;
      if (hp < 0.25) { if (Math.random() < 0.5) puff('smoke', fx + rnd(0.3), 1.1 + (v.y || 0), fz + rnd(0.3), rnd(0.4), 2.2, rnd(0.4), 1.3, 0.55); }
      else if (Math.random() < 0.35) puff('grey', fx + rnd(0.3), 1 + (v.y || 0), fz + rnd(0.3), rnd(0.3), 1.6, rnd(0.3), 1, 0.4);
    }
  }

  // speed lines: thin streaks of air hanging in the world just ahead and to the sides; the car rushes past them.
  // They show from about 70 km/h and thicken with speed and nitro. One instanced mesh.
  const NS = 44;
  const stMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, fog: false });
  const streak = new THREE.InstancedMesh(new THREE.BoxGeometry(0.06, 0.06, 1), stMat, NS);
  streak.frustumCulled = false; streak.count = 0;
  streak.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(streak);
  const st = Array.from({ length: NS }, () => ({ x: 0, y: 0, z: 0, live: false }));
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _e = new THREE.Euler();
  function streaks(v, cam, dt) {
    if (!v) { stMat.opacity = 0; streak.count = 0; return; }
    const spd = !v.dead ? Math.hypot(v.speed, v.slip || 0) : 0;
    const k = Math.max(0, Math.min(1, (spd - 19) / 20)) + (v && v.boosting ? 0.35 : 0) + (v && v.draft > 0.5 ? 0.2 : 0);
    stMat.opacity += (Math.min(0.55, k * 0.5) - stMat.opacity) * Math.min(1, dt * 4);
    if (stMat.opacity < 0.02) { streak.count = 0; return; }
    const s = Math.sin(v.yaw), c = Math.cos(v.yaw);
    const vx = s * v.speed - c * (v.slip || 0), vz = c * v.speed + s * (v.slip || 0);
    _e.set(0, Math.atan2(vx, vz), 0); _q.setFromEuler(_e);
    const len = Math.min(5, 0.6 + spd * 0.09) * (v.boosting ? 1.4 : 1);
    let n = 0;
    for (const q of st) {
      const ax = q.x - cam.x, az = q.z - cam.z, along = ax * s + az * c;
      if (!q.live || along < -2 || along > 45 || Math.abs(ax * c - az * s) > 12) {
        // a fresh one out ahead, round the edge of the view
        const a = Math.random() * Math.PI * 2, r = 2.2 + Math.random() * 4.5, d = 14 + Math.random() * 28;
        q.x = v.x + s * d - c * Math.cos(a) * r; q.z = v.z + c * d + s * Math.cos(a) * r; q.y = Math.max(0.25, 1.5 + Math.sin(a) * r * 0.6); q.live = true;
      }
      _p.set(q.x, q.y, q.z);
      _m.compose(_p, _q, _s.set(1, 1, len));
      streak.setMatrixAt(n++, _m);
      if (n >= Math.round(NS * Math.min(1, 0.4 + k))) break;
    }
    streak.count = n;
    streak.instanceMatrix.needsUpdate = true;
  }

  // things that happen to the driving: sparks off walls, dust on landing
  function events(world) {
    for (const ev of world.events) {
      if (ev.type === 'bumperoff' || ev.type === 'glass') for (let i = 0; i < (ev.type === 'glass' ? 6 : 10); i++) puff(ev.type === 'glass' ? 'spark' : 'dark', ev.x, 0.5, ev.z, rnd(3), 1 + Math.random() * 2, rnd(3), 0.6, ev.type === 'glass' ? 0.08 : 0.2);
      if (ev.type === 'scrape') for (let i = 0; i < 4; i++) puff('hot', ev.x, 0.6, ev.z, rnd(5), 1 + Math.random() * 3, rnd(5), 0.25, 0.1);
      else if (ev.type === 'land' || ev.type === 'curb') for (let i = 0; i < (ev.type === 'land' ? 8 : 3); i++) puff('grey', ev.x + rnd(1.5), 0.3, ev.z + rnd(1.5), rnd(3), 0.8 + Math.random(), rnd(3), 0.7, 0.5);
    }
    if (skDirty) { skGeo.attributes.position.needsUpdate = true; skDirty = false; }
  }

  return { vehicle, events, streaks };
}
