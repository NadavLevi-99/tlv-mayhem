// Fewer draw calls for things that never move inside themselves: the plain-coloured pieces of a model (a scooter
// rider frozen on the bike, a fuel drum, a moped's boxes) are merged into ONE mesh with the colours stored per corner.
// It looks the same (same light, same colours, same shadows), but the graphics chip gets one job instead of 5-20.
// The merged shape is cached by a key, so a street full of couriers shares a handful of shapes.
import * as THREE from 'three';

// one material for every merged piece: plain colours per corner, lit like the old one-colour pieces
export const BAKED = new THREE.MeshLambertMaterial({ vertexColors: true });
const cache = new Map();
const _m = new THREE.Matrix4(), _inv = new THREE.Matrix4(), _c = new THREE.Color(), _n = new THREE.Matrix3(), _v = new THREE.Vector3();

// can this mesh be merged? one plain colour (Lambert, no picture, not see-through, no colours of its own)
export function plain(o) {
  const m = o.material;
  return !!(o.isMesh && o.visible && !o.isInstancedMesh && m && !Array.isArray(m) && m.isMeshLambertMaterial && m.side === THREE.FrontSide && !m.map && !m.transparent && !m.vertexColors && !o.geometry.morphAttributes.position && o.geometry.attributes.position);
}

// Merge `meshes` (descendants of `root`) into one mesh hung on `root`; they are taken out of the model.
// key: cache key for the merged shape (the same key must mean the same pieces in the same places), null for none,
// or 'auto' (worked out from the pieces' shapes, colours and places: always right, a little slower).
// Returns the new mesh (or null when there was nothing to merge).
export function bake(root, meshes, key = 'auto') {
  meshes = meshes.filter(plain);
  if (meshes.length < 2) return null;
  root.updateWorldMatrix(true, true);
  _inv.copy(root.matrixWorld).invert();
  if (key === 'auto') {
    let s = '';
    for (const o of meshes) {
      _m.multiplyMatrices(_inv, o.matrixWorld);
      s += o.geometry.id + ':' + o.material.color.getHexString();
      for (const e of _m.elements) s += ',' + Math.round(e * 1000);
      s += ';';
    }
    key = s;
  }
  let geo = key && cache.get(key);
  if (!geo) {
    let n = 0;
    for (const o of meshes) { const g = o.geometry; n += g.index ? g.index.count : g.attributes.position.count; }
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
    let k = 0;
    for (const o of meshes) {
      const g = o.geometry, P = g.attributes.position, N = g.attributes.normal, I = g.index;
      _m.multiplyMatrices(_inv, o.matrixWorld);
      _n.getNormalMatrix(_m);
      _c.copy(o.material.color);
      const cnt = I ? I.count : P.count, flip = _m.determinant() < 0;   // (a mirrored piece: keep its faces facing out)
      for (let i = 0; i < cnt; i++, k++) {
        const ii = flip ? i - (i % 3) + [0, 2, 1][i % 3] : i, j = I ? I.getX(ii) : ii;
        _v.fromBufferAttribute(P, j).applyMatrix4(_m); pos[k * 3] = _v.x; pos[k * 3 + 1] = _v.y; pos[k * 3 + 2] = _v.z;
        if (N) { _v.fromBufferAttribute(N, j).applyMatrix3(_n).normalize(); nor[k * 3] = _v.x; nor[k * 3 + 1] = _v.y; nor[k * 3 + 2] = _v.z; }
        col[k * 3] = _c.r; col[k * 3 + 1] = _c.g; col[k * 3 + 2] = _c.b;
      }
    }
    geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.computeBoundingSphere();
    geo.userData.baked = true;
    if (key) { if (cache.size > 300) cache.clear(); cache.set(key, geo); }
  }
  let cast = false, receive = false;
  for (const o of meshes) { cast = cast || o.castShadow; receive = receive || o.receiveShadow; if (o.parent) o.parent.remove(o); }
  const mesh = new THREE.Mesh(geo, BAKED);
  mesh.castShadow = cast; mesh.receiveShadow = receive;
  mesh.matrixAutoUpdate = false;   // (it sits at the root's own origin)
  root.add(mesh);
  return mesh;
}

// the plain meshes directly hung on `parent` (not inside its sub-groups)
export const plainChildren = (parent) => parent.children.filter(plain);
