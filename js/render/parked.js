// The parked cars that are still only data (sim/parking.js): drawn as instanced bodies, one draw call per
// car shape. The ones close to you are real vehicles and drawn like any other.
import * as THREE from 'three';
import { parkingSpots, spotsNear, PARK_SHAPES, PARKING_ON } from '../sim/parking.js';
import { parkedGeometry, parkedBikeGeometry, paintOf } from './models.js';

const RANGE = 160, PER_SHAPE = 160, BIKES = 80;

export function createParked(scene, map, sharp) {
  if (!PARKING_ON) return { update() {} };   // switched off
  parkingSpots(map);   // work them out now, while the game loads
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const meshes = {};
  const make = (key, geo, n) => {
    const m = new THREE.InstancedMesh(geo, mat, n);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false; m.count = 0;
    if (sharp) { m.castShadow = true; m.receiveShadow = true; }
    scene.add(m); meshes[key] = m;
  };
  for (const s of new Set(PARK_SHAPES)) make(s, parkedGeometry(s), PER_SHAPE);
  make('bike', parkedBikeGeometry(), BIKES);
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _c = new THREE.Color();
  let lastX = 1e9, lastZ = 1e9, lastT = -1;

  function update(world, now) {
    const p = world.player;
    // only every so often, or after moving: the set changes slowly
    if (Math.abs(p.x - lastX) + Math.abs(p.z - lastZ) < 6 && now - lastT < 0.5 && now >= lastT) return;
    lastX = p.x; lastZ = p.z; lastT = now;
    for (const k in meshes) meshes[k].count = 0;
    for (const s of spotsNear(map, p.x, p.z, RANGE)) {
      if (s.live || s.gone) continue;
      const m = s.type === 'car' ? meshes[s.shape] : meshes.bike;
      if (m.count >= (s.type === 'car' ? PER_SHAPE : BIKES)) continue;
      // half up on the kerb: tilted a little, the kerb side higher
      _e.set(0, s.yaw, s.tilt);
      _q.setFromEuler(_e);
      _p.set(s.x, s.tilt ? 0.08 : 0, s.z);
      _m.compose(_p, _q, _s);
      m.setMatrixAt(m.count, _m);
      m.setColorAt(m.count, s.type === 'car' ? _c.setHex(paintOf(s.paint)) : _c.setHex(0xffffff));
      m.count++;
    }
    for (const k in meshes) {
      meshes[k].instanceMatrix.needsUpdate = true;
      if (meshes[k].instanceColor) meshes[k].instanceColor.needsUpdate = true;
    }
  }
  return { update };
}
