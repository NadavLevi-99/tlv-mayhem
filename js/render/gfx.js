// The look of the game: the WebGL renderer, sun / moon and sky light, haze, the sky dome, the sea's shader,
// the time of day, the night lights, blob shadows and post-processing, all switched by the quality level.
// scene.js draws the game's things; this file decides how they are lit and how the picture is finished.
import * as THREE from 'three';
import { settingsFor, renderScale, gpuClass } from './quality.js';
import { sample, advance, nextSkip, wrapHour } from './daynight.js';
import { createSky } from './sky.js';
import { createSeaMaterial } from './sea.js';
import { createPost } from './post.js';
import { createCityLook, patchPaint, LOOK } from './citylook.js';
import { createNightLights } from './nightlights.js';
import { createBlobs } from './blobs.js';
import { paintMaterials } from './models.js';
import { setSlotUploader } from './citytex.js';
import { OFF } from '../debug.js';

// the debug switchboard (js/debug.js) can take shadows or post-processing out of any level, for measuring
const levelSettings = (l) => { const s = settingsFor(l); return OFF.shadows || OFF.post ? { ...s, shadows: OFF.shadows ? 0 : s.shadows, post: OFF.post ? false : s.post } : s; };

const PIXEL_ROWS = 360;
// A cheaper soft shadow edge for medium (quality.js shadowFilter: 'fast'): four depth lookups blended by where the pixel
// falls between them, instead of the 16-17 lookups of three.js's PCF filters. The edge is a little crisper (about one
// shadow texel of blur instead of three); on built-in laptop graphics it is most of the shadows' cost on screen.
// (three.js's PCF type is used for it; high keeps PCF soft.)
{
  const chunk = THREE.ShaderChunk.shadowmap_pars_fragment, a = chunk.indexOf('#if defined( SHADOWMAP_TYPE_PCF )'), b = chunk.indexOf('#elif defined( SHADOWMAP_TYPE_PCF_SOFT )');
  if (a > 0 && b > a) THREE.ShaderChunk.shadowmap_pars_fragment = chunk.slice(0, a) + `#if defined( SHADOWMAP_TYPE_PCF )
			vec2 texelSize = vec2( 1.0 ) / shadowMapSize;
			vec2 st = shadowCoord.xy * shadowMapSize - 0.5;
			vec2 f = fract( st );
			vec2 uv = ( floor( st ) + 0.5 ) * texelSize;
			shadow = mix(
				mix( texture2DCompare( shadowMap, uv, shadowCoord.z ), texture2DCompare( shadowMap, uv + vec2( texelSize.x, 0.0 ), shadowCoord.z ), f.x ),
				mix( texture2DCompare( shadowMap, uv + vec2( 0.0, texelSize.y ), shadowCoord.z ), texture2DCompare( shadowMap, uv + texelSize, shadowCoord.z ), f.x ),
				f.y );
		` + chunk.slice(b);
}
const EVERYWHERE = new THREE.Sphere(new THREE.Vector3(), 1e9), NOWHERE = new THREE.Sphere(new THREE.Vector3(0, -1e9, 0), 0);

// the graphics chip's name, read from a throwaway canvas before the real renderer is made
export function gpuName() {
  try {
    const c = document.createElement('canvas'), gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return '';
    const e = gl.getExtension('WEBGL_debug_renderer_info');
    const name = e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return String(name || '');
  } catch { return ''; }
}

export function createGfx(canvas, map, opts = {}) {
  let level = opts.level || 'medium', S = levelSettings(level);
  const gpu = opts.gpu ?? gpuName(), chip = gpuClass(gpu);
  // built-in graphics: no multisampling on the screen (it costs a lot of memory traffic there); the picture is smoothed
  // by drawing it a little smaller and letting the browser scale it up, or by FXAA on medium
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: S.canvasAA && chip !== 'weak' && chip !== 'soft', powerPreference: 'high-performance' });
  renderer.setPixelRatio(1);
  renderer.shadowMap.autoUpdate = false;   // redrawn every frame or every other frame, by quality level (render below)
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
  let cityLook = null, seaMesh = null, needsWarm = true;

  let hour = wrapHour(opts.hour ?? 15.5), clock = 0, cssW = 1, cssH = 1, shadowBox = 55, dyn = 1, frameNo = 0, city = null;
  const col = (c, arr) => c.setRGB(arr[0], arr[1], arr[2], THREE.SRGBColorSpace);
  const tmp = new THREE.Color(), right = new THREE.Vector3(), upv = new THREE.Vector3(), dir = new THREE.Vector3(), ctr = new THREE.Vector3();

  function setSize(w, h) {
    cssW = w; cssH = h;
    const k = renderScale(S, w, h, window.devicePixelRatio || 1, PIXEL_ROWS, dyn);
    renderer.setSize(Math.max(2, Math.round(w * k)), Math.max(2, Math.round(h * k)), false);
    const v = renderer.getDrawingBufferSize(new THREE.Vector2());
    if (S.post) post.setSize(v.x, v.y);
  }

  // dynamic resolution: the frame watcher's share of the level's pixels (quality.js createFrameMonitor)
  function setDyn(k) {
    k = Math.min(1, Math.max(0.3, k));
    if (Math.abs(k - dyn) < 0.01) return;
    dyn = k;
    setSize(cssW, cssH);
  }
  // how far the city is drawn and how near its small things have to be (render/city.js reads this every frame)
  function cityView() { if (city) city.userData.view = { range: S.range, detail: S.detail, furniture: S.furniture, signs: S.signs }; }

  function setLevel(next) {
    const before = S;
    level = next; S = levelSettings(next);
    scene.fog.near = S.fog[0]; scene.fog.far = S.fog[1];
    cityView();
    renderer.shadowMap.needsUpdate = true;
    canvas.classList.toggle('sharp', !S.pixel);
    const shadowsChanged = !!before.shadows !== !!S.shadows || before.shadows !== S.shadows;
    sun.castShadow = S.shadows > 0;
    renderer.shadowMap.enabled = S.shadows > 0;
    const filter = S.shadowFilter === 'fast' ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    const filterChanged = renderer.shadowMap.type !== filter;
    renderer.shadowMap.type = filter;
    if (S.shadows) {
      if (sun.shadow.map && sun.shadow.mapSize.x !== S.shadows) { sun.shadow.map.dispose(); sun.shadow.map = null; }
      sun.shadow.mapSize.set(S.shadows, S.shadows);
      shadowBox = S.shadowBox;
      sun.shadow.radius = S.shadows >= 2048 ? 1 : 2;
    }
    if ((shadowsChanged || filterChanged) && before !== S) scene.traverse((o) => { if (o.material) for (const m of [].concat(o.material)) m.needsUpdate = true; });
    if (S.post) post.configure({ levels: S.bloomLevels, msaa: S.msaa, fxaa: S.fxaa }); else post.dispose();
    lights.useFlash(S.flash);
    sky.setClouds(S.clouds);
    setSize(cssW, cssH);
    needsWarm = true;   // (render/scene.js compiles every shader for the new level in one go)
  }

  // the sea sheet comes from city.js; give it the new shader. And the city's own looks (citylook.js).
  function attachCity(c) {
    city = c;
    // the city never moves: without this its ~1000 meshes had their world matrices recomputed every frame
    city.matrixAutoUpdate = false; city.updateMatrix(); city.updateMatrixWorld(true);
    for (const o of city.children) if (o.isMesh && o.geometry.attributes.shore) { o.material = sea.material; seaMesh = o; }
    cityLook = createCityLook(city);
    cityView();
  }
  // shop signs and house numbers: a new one is copied into its slot of the big sign picture on the graphics chip,
  // instead of sending the whole 2048x2048 picture again (that froze the game for a moment) (render/citytex.js)
  // (plain GL calls: three's copyTextureToTexture asks the GPU for its unpack state, a slow round trip each time)
  const gl = renderer.getContext();
  setSlotUploader((tex, img, x, y, mips) => {
    const p = renderer.properties.get(tex);
    if (!p.__webglTexture || tex.version !== p.__version) return false;
    renderer.state.bindTexture(gl.TEXTURE_2D, p.__webglTexture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);   // (the rows come already turned over: { w, h, data })
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, img.w, img.h, gl.RGBA, gl.UNSIGNED_BYTE, img.data);
    if (mips && tex.generateMipmaps) gl.generateMipmap(gl.TEXTURE_2D);
    renderer.state.unbindTexture();
    return true;
  });

  const grade = { exposure: 1, bloom: 0.4, threshold: 1, sat: 1, con: 1, warm: 0, vig: 0.2, lift: [0, 0, 0] };
  function render(world, frameDt = 0.016) {
    renderer.info.reset();
    clock += frameDt;
    // the sun's shadow picture: every frame on high, every other frame on medium (it follows you in whole texels,
    // so a frame-old shadow does not show)
    if (S.shadows && ++frameNo % (S.shadowEvery || 1) === 0) renderer.shadowMap.needsUpdate = true;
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
    // instanced things (people, smoke, sparks, bullet holes...): send only the slots in use to the graphics chip,
    // not the whole buffer of thousands of slots every frame
    // (and on low / retro pixels the flash lights of blasts and gunfire are left out: every lit surface pays for each
    // light in the scene, even a dark one)
    if (!OFF.nightlights) lights.update(world, camera, night, world.t);
    blobs.update(world, S.blobs, Math.min(1, 0.35 + s.keyI * 0.3));
    // (after the night lights and blobs have set their counts for this frame)
    // An empty one (no people of that shape, no sparks just now) still costs a whole draw call's setup: three.js only
    // skips it at the very last step. So it is culled instead: an "everywhere" bounding sphere while it has something
    // to draw, a "nowhere" one while it is empty (instanced meshes that were never culled; it never touches .visible).
    const top = scene.children;
    for (let i = 0; i < top.length; i++) {
      const o = top[i];
      if (o.isPointLight) { o.visible = S.flash; continue; }
      if (!o.isInstancedMesh || !o.visible) continue;
      const n = o.count;
      o.instanceMatrix.clearUpdateRanges(); o.instanceMatrix.addUpdateRange(0, n * 16);
      if (o.instanceColor) { o.instanceColor.clearUpdateRanges(); o.instanceColor.addUpdateRange(0, n * 3); }
      if (!o.frustumCulled) { o.frustumCulled = true; o.userData.emptyCull = true; }
      if (o.userData.emptyCull) o.boundingSphere = n > 0 ? EVERYWHERE : NOWHERE;
    }
    sky.mesh.position.copy(camera.position);
    sky.mesh.visible = !OFF.sky;
    if (seaMesh) seaMesh.visible = !OFF.sea;

    if (S.post) {
      grade.exposure = s.exp; grade.bloom = 0.25 + s.bloom * 0.55; grade.threshold = 1.0 - night * 0.35;
      grade.sat = s.sat; grade.con = s.con; grade.warm = s.warm; grade.vig = 0.2;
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
    renderer, scene, camera, sun, attachCity, render, setSize, setLevel, setDyn, gpu, chip,
    get level() { return level; },
    get dyn() { return dyn; },
    get settings() { return S; },
    get needsWarm() { return needsWarm; }, set needsWarm(v) { needsWarm = v; },
    get hour() { return hour; },
    setHour(h) { hour = wrapHour(h); },
    skipTime() { hour = nextSkip(hour); return hour; },
  };
}
