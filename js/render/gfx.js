// The look of the game: the WebGL renderer, sun / moon and sky light, haze, the sky dome, the sea's shader,
// the time of day, the night lights, blob shadows and post-processing, all switched by the quality level.
// scene.js draws the game's things; this file decides how they are lit and how the picture is finished.
import * as THREE from 'three';
import { settingsFor, renderScale } from './quality.js';
import { sample, advance, nextSkip, wrapHour } from './daynight.js';
import { createSky } from './sky.js';
import { createSeaMaterial } from './sea.js';
import { createPost } from './post.js';
import { createCityLook, patchPaint, LOOK } from './citylook.js';
import { createNightLights } from './nightlights.js';
import { createBlobs } from './blobs.js';
import { paintMaterials } from './models.js';

const PIXEL_ROWS = 360;

export function createGfx(canvas, map, opts = {}) {
  let level = opts.level || 'medium', S = settingsFor(level);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: S.canvasAA, powerPreference: 'high-performance' });
  renderer.setPixelRatio(1);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.info.autoReset = false;   // post-processing draws several passes: count the whole frame

  const scene = new THREE.Scene();
  scene.background = new THREE.Color();
  scene.fog = new THREE.Fog(0xdcecf4, 80, 290);
  const camera = new THREE.PerspectiveCamera(64, 1, 0.3, 1600);   // far: the towers stay on the skyline across town
  const hemi = new THREE.HemisphereLight(0xffffff, 0xd9d4cc, 1.8);
  const sun = new THREE.DirectionalLight(0xfff2dc, 2.6);
  scene.add(hemi, sun, sun.target);
  Object.assign(sun.shadow.camera, { near: 1, far: 260 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  const sky = createSky();
  scene.add(sky.mesh);
  const sea = createSeaMaterial();
  const post = createPost(renderer);
  const lights = createNightLights(scene, map);
  const blobs = createBlobs(scene, map);
  for (const m of paintMaterials()) patchPaint(m);
  let cityLook = null;

  let hour = wrapHour(opts.hour ?? 15.5), clock = 0, cssW = 1, cssH = 1, shadowBox = 55;
  const col = (c, arr) => c.setRGB(arr[0], arr[1], arr[2], THREE.SRGBColorSpace);
  const tmp = new THREE.Color(), right = new THREE.Vector3(), upv = new THREE.Vector3(), dir = new THREE.Vector3(), ctr = new THREE.Vector3();

  function setSize(w, h) {
    cssW = w; cssH = h;
    const k = renderScale(S, w, h, window.devicePixelRatio || 1, PIXEL_ROWS);
    renderer.setSize(Math.max(2, Math.round(w * k)), Math.max(2, Math.round(h * k)), false);
    const v = renderer.getDrawingBufferSize(new THREE.Vector2());
    if (S.post) post.setSize(v.x, v.y);
  }

  function setLevel(next) {
    const before = S;
    level = next; S = settingsFor(next);
    canvas.classList.toggle('sharp', !S.pixel);
    const shadowsChanged = !!before.shadows !== !!S.shadows || before.shadows !== S.shadows;
    sun.castShadow = S.shadows > 0;
    renderer.shadowMap.enabled = S.shadows > 0;
    if (S.shadows) {
      if (sun.shadow.map && sun.shadow.mapSize.x !== S.shadows) { sun.shadow.map.dispose(); sun.shadow.map = null; }
      sun.shadow.mapSize.set(S.shadows, S.shadows);
      shadowBox = S.shadowBox;
      sun.shadow.radius = S.shadows >= 2048 ? 1 : 2;
    }
    if (shadowsChanged && before !== S) scene.traverse((o) => { if (o.material) for (const m of [].concat(o.material)) m.needsUpdate = true; });
    if (S.post) post.configure({ levels: S.bloomLevels, msaa: S.msaa, fxaa: S.fxaa }); else post.dispose();
    lights.useFlash(S.flash);
    sky.setClouds(S.clouds);
    setSize(cssW, cssH);
  }

  // the sea sheet comes from city.js; give it the new shader. And the city's own looks (citylook.js).
  function attachCity(city) {
    for (const o of city.children) if (o.isMesh && o.geometry.attributes.shore) o.material = sea.material;
    cityLook = createCityLook(city);
  }

  const grade = { exposure: 1, bloom: 0.4, threshold: 1, sat: 1, con: 1, warm: 0, vig: 0.2, lift: [0, 0, 0] };
  function render(world, frameDt = 0.016) {
    renderer.info.reset();
    clock += frameDt;
    hour = advance(hour, frameDt);
    const s = sample(hour), p = world.player, night = s.night;

    // light, haze and sky for this hour
    col(hemi.color, s.hs); col(hemi.groundColor, s.hg); hemi.intensity = s.hemiI;
    col(sun.color, s.key); sun.intensity = s.keyI;
    col(scene.fog.color, s.hor); scene.background.copy(scene.fog.color);
    const U = sky.uniforms;
    col(U.uTop.value, s.sky); col(U.uHor.value, s.hor); col(U.uSunCol.value, s.key);
    U.uSunDir.value.set(...s.sunDir); U.uMoonDir.value.set(...s.moonDir);
    U.uNight.value = night; U.uSun.value = s.sun; U.uTime.value = clock;
    U.uCloud.value = 0.4 + 0.08 * Math.sin(hour * 0.7);
    const su = sea.uniforms;
    su.uTime.value = clock; su.uSunDir.value.set(...s.keyDir).normalize();
    col(su.uSunCol.value, s.key).multiplyScalar(s.keyIsSun ? s.keyI * 0.45 : s.keyI * 0.9);
    su.uTop.value.copy(U.uTop.value); su.uHor.value.copy(U.uHor.value);
    LOOK.uNightK.value = night; LOOK.uGlow.value = 1 + night * 2.2; LOOK.uDim.value = 1 - night * 0.6;
    LOOK.uTop.value.copy(U.uTop.value); LOOK.uHor.value.copy(U.uHor.value);
    LOOK.uKeyDir.value.copy(su.uSunDir.value); col(LOOK.uKeyCol.value, s.key).multiplyScalar(s.keyI * 0.5);

    // the sun follows you, so its shadow box always covers what you see; on high the box tightens when you are slow
    dir.set(...s.keyDir).normalize();
    if (S.shadows) {
      const v = p.inVehicle, spd = v ? Math.abs(v.speed) : 0;
      const want = S.shadowBox + (S.shadows >= 2048 ? Math.min(30, spd * 1.1) : 0);
      shadowBox += (want - shadowBox) * Math.min(1, frameDt * 2);
      const c = sun.shadow.camera;
      if (Math.abs(c.right - shadowBox) > 0.5) { c.left = c.bottom = -shadowBox; c.right = c.top = shadowBox; c.updateProjectionMatrix(); }
      // snap to whole shadow-map texels, so the shadow edges do not crawl as you move
      const texel = (shadowBox * 2) / S.shadows;
      right.set(0, 1, 0).cross(dir).normalize(); upv.copy(dir).cross(right).normalize();
      ctr.set(p.x, 0, p.z);
      const a = Math.round(ctr.dot(right) / texel) * texel - ctr.dot(right), b = Math.round(ctr.dot(upv) / texel) * texel - ctr.dot(upv);
      ctr.addScaledVector(right, a).addScaledVector(upv, b);
      sun.target.position.copy(ctr);
      sun.position.copy(ctr).addScaledVector(dir, 120);
    } else {
      sun.target.position.set(p.x, 0, p.z);
      sun.position.set(p.x + dir.x * 120, dir.y * 120, p.z + dir.z * 120);
    }

    if (cityLook) cityLook.update();
    lights.update(world, camera, night, world.t);
    blobs.update(world, S.blobs, Math.min(1, 0.35 + s.keyI * 0.3));
    sky.mesh.position.copy(camera.position);

    if (S.post) {
      grade.exposure = s.exp; grade.bloom = 0.25 + s.bloom * 0.55; grade.threshold = 1.0 - night * 0.35;
      grade.sat = s.sat; grade.con = s.con; grade.warm = s.warm; grade.vig = 0.2 + night * 0.15;
      grade.lift[0] = Math.max(0, s.warm) * 0.012; grade.lift[1] = 0.004 * night; grade.lift[2] = 0.025 * night;
      post.render(scene, camera, grade, clock);
    } else {
      renderer.toneMappingExposure = s.exp;
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
    }
  }

  setLevel(level);
  return {
    renderer, scene, camera, sun, attachCity, render, setSize, setLevel,
    get level() { return level; },
    get hour() { return hour; },
    setHour(h) { hour = wrapHour(h); },
    skipTime() { hour = nextSkip(hour); return hour; },
  };
}
