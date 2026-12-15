// Live traffic lights (red/amber/green on the real signal poles, matching what the cars obey)
// and the satnav's arrows on the road ahead. Two instanced meshes: two draw calls in all.
import * as THREE from 'three';
import { signals, lightFor } from '../sim/traffic.js';

const MAX_LAMPS = 540;   // 90 poles x 2 heads x 3 lamps
const MAX_ARROWS = 18;
const COLORS = { red: [0xff3b2f, 0x4a1210], amber: [0xffb21e, 0x4a3410], green: [0x3ef06a, 0x10401c] };
const ORDER = ['red', 'amber', 'green'];   // top to bottom, as city.js draws the heads

export function createRoadFx(scene, map) {
  const sig = signals(map);
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color(), _y = new THREE.Vector3(0, 1, 0);

  // a little box over each lamp, slightly bigger than the painted one under it
  const lamps = new THREE.InstancedMesh(new THREE.BoxGeometry(0.22, 0.21, 0.44), new THREE.MeshBasicMaterial({ color: 0xffffff }), MAX_LAMPS);
  lamps.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  lamps.frustumCulled = false;
  lamps.count = 0;
  scene.add(lamps);
  let lampT = -1, lastX = 1e9, lastZ = 1e9;
  const near = [];

  function updateLamps(t, px, pz) {
    // which poles are close: looked up again only after moving a bit
    if (Math.abs(px - lastX) + Math.abs(pz - lastZ) > 20) {
      lastX = px; lastZ = pz; near.length = 0;
      for (const p of sig.poles) if (Math.abs(p.x - px) < 140 && Math.abs(p.z - pz) < 140) near.push(p);
      near.sort((a, b) => Math.hypot(a.x - px, a.z - pz) - Math.hypot(b.x - px, b.z - pz));
      if (near.length > MAX_LAMPS / 6) near.length = MAX_LAMPS / 6;
    }
    let n = 0;
    for (const p of near) {
      const state = lightFor(p.sig, p.ax, t);
      const cs = Math.cos(p.yaw), sn = Math.sin(p.yaw);
      _q.setFromAxisAngle(_y, p.yaw);
      for (const [lz, y] of [[0.15, 2.6], [p.arm, 4.5]]) {
        for (let k = 0; k < 3; k++) {
          const dy = [0.78, 0.5, 0.22][k];
          _p.set(p.x + lz * sn, y + dy, p.z + lz * cs);
          _m.compose(_p, _q, _s.set(1, 1, 1));
          lamps.setMatrixAt(n, _m);
          const on = ORDER[k] === state;
          lamps.setColorAt(n, _c.setHex(COLORS[ORDER[k]][on ? 0 : 1]));
          n++;
        }
      }
    }
    lamps.count = n;
    lamps.instanceMatrix.needsUpdate = true;
    if (lamps.instanceColor) lamps.instanceColor.needsUpdate = true;
  }

  // satnav chevrons: flat arrows lying on the road
  const shape = new THREE.Shape();
  shape.moveTo(0, 0.9); shape.lineTo(1.1, -0.3); shape.lineTo(0.6, -0.3); shape.lineTo(0, 0.35); shape.lineTo(-0.6, -0.3); shape.lineTo(-1.1, -0.3); shape.closePath();
  const ag = new THREE.ShapeGeometry(shape);
  ag.rotateX(-Math.PI / 2);   // lying flat, pointing along +z
  const arrowMat = new THREE.MeshBasicMaterial({ color: 0x38b6ff, transparent: true, opacity: 0.7, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  const arrows = new THREE.InstancedMesh(ag, arrowMat, MAX_ARROWS);
  arrows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  arrows.frustumCulled = false;
  arrows.count = 0;
  scene.add(arrows);

  function updateArrows(world, now) {
    const g = world.gps, p = world.player;
    if (!g || !g.path || p.dead) { arrows.count = 0; return; }
    const path = g.path;
    let n = 0, next = 5, acc = 0;   // an arrow every 9 m, the first 5 m ahead
    for (let i = g.i; i < path.length - 1 && n < MAX_ARROWS && acc < 170; i++) {
      let [ax, az] = path[i];
      const [bx, bz] = path[i + 1];
      if (i === g.i) {
        // start from where you are along the first piece
        const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
        const t = l2 > 0 ? Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.z - az) * dz) / l2)) : 0;
        ax += dx * t; az += dz * t;
      }
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.01) continue;
      _q.setFromAxisAngle(_y, Math.atan2(bx - ax, bz - az));
      while (next <= acc + len && n < MAX_ARROWS) {
        const t = (next - acc) / len;
        _p.set(ax + (bx - ax) * t, 0.09, az + (bz - az) * t);
        const pulse = 1 + 0.12 * Math.sin(now * 5 - next * 0.15);
        _m.compose(_p, _q, _s.set(pulse, 1, pulse));
        arrows.setMatrixAt(n++, _m);
        next += 9;
      }
      acc += len;
    }
    arrows.count = n;
    arrows.instanceMatrix.needsUpdate = true;
  }

  function update(world, now) {
    const p = world.player;
    if (now - lampT > 0.2 || now < lampT) { lampT = now; updateLamps(world.t, p.x, p.z); }
    updateArrows(world, now);
  }
  return { update };
}
