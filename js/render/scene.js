// Draws the world each frame. Reads the game state, never changes it.
import * as THREE from 'three';
import { buildCity } from './city.js';
import { createGfx } from './gfx.js';
import { makePerson, posePerson, makeVehicle, charVehicle, makePickup, makeGas, makeHeli, makeCat, mat, BOX, CHARRED } from './models.js';
import { buildingAt } from '../sim/map.js';
import { createDriveFx } from './drive.js';
import { GLASS_MAT, GLASS_FAR, plateMaterial } from './carmodels.js';
import { createRoadFx } from './roadfx.js';
import { createParked } from './parked.js';
import { createCrowd, freezeRiders } from './crowd.js';
import { createIsrael } from './israel.js';
import { createEffects } from './effects.js';
import { createProgressFx } from './progressfx.js';
import { createPoliceFx } from './policefx.js';
import { createShootFx } from './shootfx.js';
import { createAimCam } from './aimcam.js';
import { createActivityFx } from './activityfx.js';
import { createActionFx } from './actionfx.js';
import { OFF } from '../debug.js';
import { createWheels } from './wheels.js';
import { CARMAT } from './carglb.js';
import { BAKED } from './bake.js';

const HELI_SMOKE = 200;   // low on purpose: the pixel look, and fast on phones
const wallAt = (h, y) => !!h && !h.tree && y < h.h;   // a building (not a tree) higher than the camera there

export function createRenderer(canvas, map, opts = {}) {
  // renderer, lights, sky, sea, time of day, post-processing and the quality levels live in render/gfx.js
  const gfx = createGfx(canvas, map, { level: opts.level, hour: opts.hour });
  const { renderer, scene, camera } = gfx;
  const sharp = true;   // shadow flags on meshes; whether shadows are drawn at all is up to the quality level
  const shadowy = (o) => { if (sharp) o.traverse((m) => { if (m.isMesh) m.castShadow = m.receiveShadow = true; }); return o; };
  const city = buildCity(map);
  if (sharp) city.traverse((m) => { if (m.isMesh) { m.receiveShadow = true; m.castShadow = !!m.userData.chunk; } });
  scene.add(city);
  gfx.attachCity(city);

  const pools = { ped: new Map(), veh: new Map(), pick: new Map(), nade: new Map(), gas: new Map(), heli: new Map(), cat: new Map() };
  const playerMesh = shadowy(makePerson('player'));
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 60, 12, 1, true), new THREE.MeshBasicMaterial({ color: 0xffcc33, transparent: true, opacity: 0.4, depthWrite: false, side: THREE.DoubleSide, fog: false }));
  const ring = new THREE.Mesh(new THREE.TorusGeometry(4.5, 0.35, 6, 24), new THREE.MeshBasicMaterial({ color: 0xffcc33 }));
  ring.geometry.rotateX(Math.PI / 2);
  scene.add(beam, ring);
  beam.visible = ring.visible = false;
  // what people shout: scared, angry (the ones who fight back), police
  const SHOUTS = [
    ['יא מטורף!', 'מה אתה עושה?!', 'משטרה!!!', 'וואלה?!', 'אמאלה!', 'חלאס!', 'אוי ואבוי!', 'הצילו!', 'יא חמור!', 'תתקשרו למשטרה!',
      'ברחו!!!', 'מה קורה פה?!', 'די!!!', 'אלוהים!', 'תעזוב אותי!', 'פסיכי!', 'רוצו!', 'בחייאת!', 'מה נסגר?!', 'איזה בלגן!', 'וויי וויי!', 'יאללה מפה!', 'תיזהרו!', 'אני מצלם אותך!'],
    ['בוא בוא!', 'מה אתה רוצה?!', 'עכשיו אתה בצרות!', 'אתה לא יודע עם מי התעסקת!', 'נו, בוא!', 'יא חצוף!'],
    ['עצור! משטרה!', 'ידיים למעלה!', 'לא לזוז!', 'על הרצפה!'],
    // police tactics (sim/copai.js CALL): cover, flank, reloading, rush, tyres, man down, I see him
    ['תפוס מחסה!', 'אני מאגף!', 'מחליף מחסנית!', 'קדימה, עכשיו!', 'תירו בגלגלים!', 'שוטר נפגע!', 'אני רואה אותו!', 'רימון!', 'עליו!!!'],
  ];
  const shoutMats = SHOUTS.map((list) => list.map((t) => {
    const cv = document.createElement('canvas');
    cv.width = 256; cv.height = 64;
    const x = cv.getContext('2d');
    x.fillStyle = 'rgba(255,255,255,.92)';
    x.beginPath(); x.roundRect ? x.roundRect(4, 6, 248, 46, 14) : x.rect(4, 6, 248, 46); x.fill();
    x.beginPath(); x.moveTo(118, 50); x.lineTo(138, 50); x.lineTo(128, 62); x.fill();
    x.fillStyle = '#111'; x.font = 'bold 28px Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.direction = 'rtl';
    x.fillText(t, 128, 30);
    const tx = new THREE.CanvasTexture(cv);
    tx.colorSpace = THREE.SRGBColorSpace;
    return new THREE.SpriteMaterial({ map: tx, depthTest: false, fog: false });
  }));
  const shouts = [];
  scene.add(playerMesh);
  const policeFx = createPoliceFx(scene);   // the helicopter searchlight at night (policefx.js)
  const progFx = createProgressFx(scene, playerMesh);   // your clothes and the safe house marker (progressfx.js)

  // ---- fire, smoke, sparks, debris, marks on the ground, blasts (render/effects.js); all the people (render/crowd.js) ----
  const effects = createEffects(scene, map, sharp);
  // shooting: streaks, flashes, impacts, holes, enemy tells, loose furniture (render/shootfx.js); aim camera (aimcam.js)
  const shootFx = createShootFx(scene, effects, (id) => pools.veh.get(id), sharp);
  const aimCam = createAimCam();
  const actFx = createActivityFx(scene);   // speed cameras (activityfx.js)
  const missionFx = createActionFx(scene);   // action mission letter markers, the boxing ring (actionfx.js)
  const puff = effects.puff, rnd = effects.rnd;
  const partMats = {};   // (particle colours live in effects.js now)
  const crowd = createCrowd(scene, sharp, puff, () => gfx.level);   // (puff: smoke from the football fans' flares; the level sets how much detail)
  const israel = createIsrael(scene, map, sharp);   // Israeli extras: bubbles, job markers, beach, signs (render/israel.js)
  const bled = new Set();
  const tracers = [];
  for (let i = 0; i < 8; i++) {
    const m = new THREE.Mesh(BOX, mat(0xfff2a0, true));
    m.visible = false; scene.add(m); tracers.push(m);
  }
  const seenBoom = new Set();
  let shake = 0, camDist = 6, lastT = 0;
  // driving: ramps, bumps, skid marks, springy bodies; and the chase camera's own state
  if (!partMats.dust) partMats.dust = mat(0xd8c493, true);
  const driveFx = createDriveFx(scene, map, puff);
  const roadFx = createRoadFx(scene, map);   // live traffic lights, satnav arrows
  const parked = createParked(scene, map, sharp);   // kerbside parked cars that are still only data
  const wheels = createWheels(scene, sharp);   // the real cars' wheels, all drawn together (render/wheels.js)
  playerMesh.rotation.order = 'YXZ';
  const cam = { x: 0, y: 0, z: 0, init: false, fov: 64, baseFov: 64, kick: 0, lift: 0, back: 0 };
  // where the driver's eyes are for the hood camera: forward (share of the drawn length, plus metres) and height
  const EYE = { city: [0.2, -0.1, 1.3], hatch: [0.14, -0.14, 1.28], sedan: [0.18, -0.17, 1.27], suv: [0.2, -0.12, 1.5], van: [0.3, 0, 1.6], pickup: [0.26, -0.12, 1.58],
    sherut: [0.42, 0, 1.75], bus: [0.44, 0, 2.4], moped: [0, -0.05, 1.55], scooter: [0, -0.05, 1.6], bicycle: [0, -0.05, 1.6], tank: [0, 0.6, 3.0] };

  function sync(pool, list, make, update, keep) {
    for (const [, o] of pool) o.userData.live = false;
    for (const e of list) {
      if (keep && !keep(e)) continue;
      let o = pool.get(e.id);
      if (!o) { o = make(e); pool.set(e.id, o); scene.add(o); }
      o.userData.live = true;
      update(o, e);
    }
    for (const [id, o] of pool) if (!o.userData.live) { scene.remove(o); pool.delete(id); }
  }

  // Every shader the game can need, compiled in one go: at the start (behind the start screen) and when the quality
  // level changes. Otherwise each one is compiled the first time its thing appears in play (the car models arriving,
  // the first spark, a burnt-out car...): a freeze of 50-250 ms each time on laptop graphics.
  function warmUp() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([0, -50, 0, 0.1, -50, 0, 0, -50, 0.1], 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute([1, 1, 1, 1, 1, 1, 1, 1, 1], 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1], 2));
    const g = new THREE.Group();
    for (const m of [CARMAT, BAKED, GLASS_MAT, GLASS_FAR, CHARRED, plateMaterial(0)]) g.add(new THREE.Mesh(geo, m));
    const inst = new THREE.InstancedMesh(geo, wheels.material, 1); inst.castShadow = inst.receiveShadow = sharp; g.add(inst);
    // the cut-out liveries of the real car models (police band, taxi sign: see-through edges) and a shout bubble
    const livery = new THREE.MeshLambertMaterial({ map: plateMaterial(0).map, transparent: true, alphaTest: 0.05 });
    g.add(new THREE.Mesh(geo, livery), new THREE.Sprite(shoutMats[0][0]), new THREE.Sprite(new THREE.SpriteMaterial({ map: livery.map, transparent: true })));   // (and a speech bubble in the haze)
    g.traverse((o) => { if (o.isMesh && !o.isInstancedMesh) o.castShadow = o.receiveShadow = sharp; });
    scene.add(g);
    // (the lights as they will be drawn: the flash lights are off on low; a different number of lights is a different shader)
    for (const o of scene.children) if (o.isPointLight) o.visible = !!gfx.settings.flash;
    try { renderer.compile(scene, camera); } catch (e) { console.warn('[warm-up]', e); }
    scene.remove(g);
    geo.dispose();   // (not the materials: disposing one would let three.js throw its compiled shader away again)
  }

  function draw(world, camYaw, frameDt, look = {}) {
    if (gfx.needsWarm) { gfx.needsWarm = false; warmUp(); }
    const p = world.player, now = world.t;
    const dt = Math.min(0.1, Math.max(0, now - lastT));
    lastT = now;
    const near = (e, r) => Math.abs(e.x - p.x) < r && Math.abs(e.z - p.z) < r;

    // player
    const riding = p.inVehicle && (p.inVehicle.type === 'moped' || p.inVehicle.type === 'scooter' || p.inVehicle.type === 'bicycle');
    const hood = !!p.inVehicle && (look.cam || 0) === 2;
    playerMesh.visible = (!p.inVehicle || riding) && !hood;
    playerMesh.rotation.z = 0;
    playerMesh.position.set(p.x, p.inVehicle ? 0 : p.y || 0, p.z);
    playerMesh.rotation.y = p.yaw;
    if (riding) {
      // the rider leans and rears up with the bike
      const rv = p.inVehicle, wh = rv.wheelie || 0;
      playerMesh.rotation.x = -wh; playerMesh.rotation.z = rv.lean || 0;
      playerMesh.position.y = (rv.type === 'moped' ? 0.12 : 0.2) + Math.sin(wh) * 0.75 + (rv.y || 0);
      const u = playerMesh.userData;
      u.legL.rotation.x = u.legR.rotation.x = 0; u.armL.rotation.x = u.armR.rotation.x = -1.1;
    } else {
      posePerson(playerMesh, p, now);
      shootFx.posePlayer(playerMesh, p, now);
      if (p.y > 0.05) { const u = playerMesh.userData; u.legL.rotation.x = -0.9; u.legR.rotation.x = 0.5; u.armL.rotation.x = -2.2; }
    }
    for (const w of ['bat', 'pistol', 'smg', 'rocket', 'shotgun', 'minigun', 'flame']) playerMesh.userData[w].visible = p.weapon === w || (w === 'smg' && p.weapon === 'rifle');   // (the rifle borrows the smg's look)
    progFx.update(world);
    policeFx.update(world, gfx.hour);

    crowd.update(world, now, p.x, p.z, camYaw);
    if (!OFF.extras) israel.update(world, now, dt, camYaw);

    sync(pools.veh, world.vehicles, (v) => shadowy(freezeRiders(makeVehicle(v))), (o, v) => {
      const u = o.userData;
      if (v.dead && !u.charred) { charVehicle(o); u.charred = true; }
      if (u.rider && !v.dead) u.rider.visible = v.driver === 'ai';
      if (u.rider2 && !v.dead) u.rider2.visible = v.driver === 'ai' && !v.thrown;
      // far away: just the body (no wheels, glass, plates), fewer draw calls on phones
      const far = !near(v, 85);
      if (far !== u.far) {
        u.far = far;
        if (u.wheels) for (const w of u.wheels) w.visible = !far;
        if (u.glass && !u.charred && !(u.dkey || '').includes('g')) u.glass.material = far || u.shape === 'bus' ? GLASS_FAR : GLASS_MAT;
        if (u.decals) for (const d of u.decals) d.visible = !far;
      }
      driveFx.vehicle(o, v, now, dt, v === p.inVehicle, near(v, 110));
      if (u.turret && !v.dead) u.turret.rotation.y = (v === p.inVehicle ? world.camYaw : v.driver === 'cop' ? Math.atan2(p.x - v.x, p.z - v.z) : v.yaw) - v.yaw;
      if (u.lightA && !v.dead) {
        const on = v.driver === 'cop' || v.driver === 'block';
        const flip = Math.floor(now * 6) % 2 === 0;
        u.lightA.visible = !on || flip; u.lightB.visible = !on || !flip;
      }
      if (!near(v, 110)) return;
      if (v.burning) {
        // it builds up: thick smoke first, then small flames from the bonnet, then the whole car (time to get out)
        const y = v.y || 0, k = Math.min(1, (v.burnT || 0) / (v.wasMine || v === p.inVehicle ? 11 : 8));
        const bx = v.x + Math.sin(v.yaw) * v.T.len * 0.3, bz = v.z + Math.cos(v.yaw) * v.T.len * 0.3;
        const flames = k < 0.25 ? 0 : k < 0.6 ? 1 : 3;
        for (let i = 0; i < flames; i++) puff(Math.random() < 0.5 ? 'fire' : 'hot', (flames > 1 ? v.x : bx) + rnd(flames > 1 ? 0.9 : 0.4), y + 1 + Math.random() * (flames > 1 ? 1.4 : 0.5), (flames > 1 ? v.z : bz) + rnd(flames > 1 ? 1.3 : 0.4), rnd(0.6), 2 + Math.random() * 2 * (0.5 + k), rnd(0.6), 0.5, 0.35 + k * 0.4);
        puff('smoke', bx + rnd(0.6), y + 1.5, bz + rnd(0.6), rnd(0.4), 2.5, rnd(0.4), 1.4, 0.5 + k * 0.5);
      } else if (v === p.inVehicle && v.hp < v.T.hp * 0.5 && Math.random() < (v.hp < v.T.hp * 0.3 ? 0.5 : 0.2)) {
        // a hurt car smokes from under the bonnet
        puff('grey', v.x + Math.sin(v.yaw) * v.T.len * 0.38 + rnd(0.3), (v.y || 0) + 1.1, v.z + Math.cos(v.yaw) * v.T.len * 0.38 + rnd(0.3), rnd(0.4), 1.6, rnd(0.4), 1.1, 0.45);
      } else if (v.dead && v.deadT < 12 && Math.random() < 0.15) {
        puff('smoke', v.x + rnd(0.8), 1.2, v.z + rnd(0.8), rnd(0.3), 1.8, rnd(0.3), 1.6, 0.6);
      }
    }, (v) => near(v, gfx.settings.cars || 230) && !(OFF.traffic && v.driver === 'ai') && !(OFF.parked && !v.driver && !v.dead && v !== p.inVehicle));   // (how far cars are drawn: by quality level, render/quality.js)
    driveFx.events(world);
    roadFx.update(world, now);
    actFx.update(world, now);
    missionFx.update(world, now);
    parked.update(world, now);

    sync(pools.pick, world.pickups, (k) => makePickup(k.kind), (o, k) => {
      o.position.set(k.x, 0, k.z);
      o.userData.spin.rotation.y = now * 2.2 + k.id;
      o.userData.spin.position.y = 0.9 + Math.sin(now * 3 + k.id) * 0.12;
    }, (k) => near(k, 130));

    sync(pools.nade, world.projectiles, (g) => {
      const m = new THREE.Mesh(BOX, mat(g.kind === 'rocket' ? 0xdddddd : 0x2f4f2a));
      if (g.kind === 'rocket') m.scale.set(0.2, 0.2, 1.1); else m.scale.setScalar(0.28);
      return m;
    }, (o, g) => {
      o.position.set(g.x, g.y, g.z);
      if (g.kind === 'rocket') {
        o.rotation.y = g.yaw;
        puff('hot', g.x, g.y, g.z, rnd(0.5), rnd(0.5), rnd(0.5), 0.25, 0.3);
        puff('grey', g.x, g.y, g.z, rnd(0.4), 0.6, rnd(0.4), 0.7, 0.35);
      } else o.rotation.x = now * 9;
    });

    sync(pools.gas, world.props, makeGas, (o, g) => {
      o.position.set(g.x, 0, g.z);
      o.rotation.z = g.boomT !== null ? Math.sin(now * 60) * 0.08 : 0;   // shaking just before it blows
      if (g.boomT !== null) puff('grey', g.x, 1.45, g.z, rnd(1), 3, rnd(1), 0.4, 0.25);
    }, (g) => near(g, 130));
    sync(pools.heli, world.heli ? [world.heli] : [], () => shadowy(makeHeli()), (o, h) => {
      o.position.set(h.x, h.y + Math.sin(now * 1.3) * 0.4, h.z);
      o.rotation.y = h.yaw;
      o.rotation.x = h.leaving ? 0.25 : 0.12;
      o.userData.rotor.rotation.y = now * 25;
      o.userData.light.visible = Math.floor(now * 4) % 2 === 0;
      if (h.hp < HELI_SMOKE) puff('smoke', h.x + rnd(1), h.y + 0.5, h.z + rnd(1), rnd(1), 1, rnd(1), 1.2, 1.1);
    });

    sync(pools.cat, world.cats, (c) => shadowy(makeCat(c.color)), (o, c) => {
      o.position.set(c.x, c.moving ? Math.abs(Math.sin(now * 14 + c.id)) * 0.06 : 0, c.z);
      o.rotation.y = c.yaw;
    }, (c) => near(c, 90) && !OFF.pets);

    // the race target: a tall glowing column you can see over the roofs
    // (also the place of your current goal: world.guide, set by ui/heistui.js)
    const m = world.mission && world.mission.kind === 'race' ? world.mission : world.guide && Number.isFinite(world.guide.x) && !world.mission ? world.guide : null;
    beam.visible = !!m;
    if (beam.visible) {
      // past the edge of sight, draw it at the edge, in the right direction
      const dx = m.x - p.x, dz = m.z - p.z, d = Math.hypot(dx, dz), k = d > 260 ? 260 / d : 1;
      beam.position.set(p.x + dx * k, 30, p.z + dz * k);
      beam.material.opacity = 0.35 + Math.sin(now * 4) * 0.12;
      ring.position.set(m.x, 0.15, m.z);
      ring.rotation.y = now;
    }
    ring.visible = beam.visible;

    // people shouting, in Hebrew
    for (const ev of world.events) {
      if (ev.type !== 'shout' || shouts.length > 7 || shouts.some((q) => q.id === ev.id)) continue;
      const mats = shoutMats[ev.kind || 0] || shoutMats[0];
      const sp = new THREE.Sprite(mats[ev.line % mats.length]);
      sp.scale.set(3.2, 0.8, 1);
      scene.add(sp);
      shouts.push({ sp, id: ev.id, t: 0, x: ev.x, z: ev.z });
    }
    for (let i = shouts.length - 1; i >= 0; i--) {
      const sh = shouts[i];
      sh.t += dt;
      const who = world.peds.find((q) => q.id === sh.id);
      if (who) { sh.x = who.x; sh.z = who.z; }
      sh.sp.position.set(sh.x, 2.4 + sh.t * 0.4, sh.z);
      if (sh.t > 1.8) { scene.remove(sh.sp); shouts.splice(i, 1); }
    }

    // explosions: fireball, shock ring, debris, scorch mark, smoke (render/effects.js)
    for (const ex of world.explosions) {
      if (seenBoom.has(ex.id)) continue;
      seenBoom.add(ex.id);
      const d = Math.hypot(ex.x - p.x, ex.z - p.z);
      effects.explosion(ex, now, d < 70);
      shake = Math.max(shake, Math.max(0, 1.2 - d / 40));
    }
    if (seenBoom.size > 100) { const live = new Set(world.explosions.map((e) => e.id)); for (const id of seenBoom) if (!live.has(id)) seenBoom.delete(id); }
    for (const ev of world.events) {
      if (ev.type === 'die' || ev.type === 'hit') for (let i = 0; i < 8; i++) puff('blood', ev.x, 1, ev.z, rnd(2.5), 1 + Math.random() * 3, rnd(2.5), 0.5, 0.18);
      if (ev.type === 'punch' || ev.type === 'whack') {
        // the blow lands: sparks, a puff of red, and a jolt you can feel when it is yours
        const big = ev.type === 'whack', y = ev.onPlayer ? 1.3 : 1.25;
        for (let i = 0; i < (big ? 10 : 5); i++) puff('spark', ev.x, y, ev.z, rnd(big ? 7 : 4) + (ev.ux || 0) * 4, 1 + Math.random() * 3, rnd(big ? 7 : 4) + (ev.uz || 0) * 4, 0.18, big ? 0.16 : 0.11);
        for (let i = 0; i < (big ? 6 : 2); i++) puff('blood', ev.x, y, ev.z, rnd(2) + (ev.ux || 0) * 3, 1 + Math.random() * 2.5, rnd(2) + (ev.uz || 0) * 3, 0.45, 0.16);
        if (near(ev, 6)) shake = Math.max(shake, big ? 0.32 : 0.12);
      }
      if (ev.type === 'thud') {
        // a body hits the ground (or a wall): dust, and a red mark where the dead land
        const sand = ev.power > 0 && !ev.wall;
        for (let i = 0; i < (ev.power > 6 ? 7 : 3); i++) puff(sand ? 'dust' : 'grey', ev.x + rnd(0.4), ev.wall ? (ev.y || 0.5) + 0.5 : 0.2, ev.z + rnd(0.4), rnd(2.5), 0.8 + Math.random() * 1.5, rnd(2.5), 0.6, 0.3);
        if (ev.dead && !bled.has(ev.id)) { bled.add(ev.id); effects.blood(ev.x, ev.z, now); }
      }
      if (ev.type === 'tackle') { shake = Math.max(shake, 0.35); for (let i = 0; i < 6; i++) puff('dust', ev.x, 0.2, ev.z, rnd(3), 1 + Math.random(), rnd(3), 0.6, 0.3); }
      if (ev.type === 'crash') { for (let i = 0; i < 5; i++) puff('hot', ev.x, 0.8, ev.z, rnd(4), 2 + Math.random() * 3, rnd(4), 0.35, 0.14); if (near(ev, 12)) shake = Math.max(shake, 0.25); }
      if (ev.type === 'hurt') shake = Math.max(shake, 0.3);
      if (ev.type === 'flame') for (let i = 0; i < 3; i++) {
        const a = ev.yaw + rnd(0.35), sp = 9 + Math.random() * 5;
        puff(i ? 'fire' : 'hot', ev.x + Math.sin(ev.yaw) * 0.9, 1.3, ev.z + Math.cos(ev.yaw) * 0.9, Math.sin(a) * sp, 0.5 + Math.random() * 1.5, Math.cos(a) * sp, 0.7, 0.45);
      }
      if (ev.type === 'shotgun') { for (let i = 0; i < 5; i++) puff('hot', ev.x, 1.3, ev.z, rnd(5), 1 + Math.random() * 2, rnd(5), 0.2, 0.12); shake = Math.max(shake, 0.2); }
    }
    if (bled.size > 300) bled.clear();
    if (!OFF.fx) effects.update(world, dt, now, p.x, p.z, camera.position);

    // bullet streaks, muzzle flashes, impacts, holes, tells, flying furniture (render/shootfx.js)
    for (const m of tracers) m.visible = false;
    if (!OFF.fx) shootFx.update(world, now, dt, near);
    // broken (or mended) street furniture: the city redraws that square's furniture layer once
    if (city.userData.refurnish) for (const ev of world.events) if (ev.type === 'furnbreak' || ev.type === 'furnfix' || ev.type === 'furnglass') city.userData.refurnish(ev.x, ev.z);

    // camera behind the player (or their vehicle), pulled in when a building is in the way.
    // In a car it trails on a spring, widens with speed, and shakes on crashes, landings and bumps.
    const v = p.inVehicle;
    const spd = v ? Math.hypot(v.speed, v.slip || 0) : 0;
    for (const ev of world.events) {
      const d = Math.hypot(ev.x - p.x, ev.z - p.z);
      if (ev.type === 'land' && d < 15) shake = Math.max(shake, Math.min(0.9, (ev.hard || 4) / 14));
      else if (ev.type === 'runover' && v) { shake = Math.max(shake, 0.35); cam.kick = Math.max(cam.kick, 0.05); }
      else if ((ev.type === 'curb' || ev.type === 'bump') && v) shake = Math.max(shake, 0.12 + (ev.speed || 0) * 0.008);
      else if (ev.type === 'crash' && d < 12 && v) shake = Math.max(shake, Math.min(1, (ev.hard || 8) / 22));
      else if (ev.type === 'scrape' && v) shake = Math.max(shake, 0.1);
      else if ((ev.type === 'shot' || ev.type === 'shotgun' || ev.type === 'rocket') && d < 2) cam.kick = Math.max(cam.kick, ev.type === 'shot' ? 0.012 : 0.04);
    }
    cam.kick = Math.max(0, cam.kick - frameDt * 0.25);
    // a fast car trembles a little, more on nitro: you feel the speed
    if (v && !v.air && spd > 16) shake = Math.max(shake, Math.min(0.14, (spd - 16) * 0.006) + (v.boosting ? 0.05 : 0));
    // camera modes in a vehicle: 0 chase, 1 far chase, 2 hood; B looks back (smoothly)
    const mode = v ? look.cam || 0 : 0;
    cam.back += ((v && look.back ? 1 : 0) - cam.back) * Math.min(1, frameDt * 9);
    const yawV = camYaw + Math.PI * cam.back;
    const zoom = look.zoom || 1, pitch = (look.pitch ?? 0.12) + (v ? 0.12 : 0.18) + (mode === 1 ? 0.1 : 0) - cam.kick;
    const wantDist = (v ? (7.5 + v.T.len * 0.75 + Math.min(3, spd * 0.08)) * (mode === 1 ? 1.6 : 1) : 4.9) * zoom;
    // the point the camera looks at lags behind a fast car a little, and rises with jumps
    const fx = p.x, fz = p.z, fy = v ? (v.y || 0) : p.y || 0;
    if (!cam.init || Math.hypot(cam.x - fx, cam.z - fz) > 25) { cam.x = fx; cam.z = fz; cam.y = fy; cam.init = true; }
    const follow = v ? Math.min(1, frameDt * 14) : 1;   // (a short trail only: more would feel like lag)
    cam.x += (fx - cam.x) * follow; cam.z += (fz - cam.z) * follow;
    cam.y += (fy - cam.y) * Math.min(1, frameDt * (fy > cam.y ? 6 : 3));
    shake = Math.max(0, shake - frameDt * 1.6);
    if (mode === 2) {
      // from the driver's seat over the bonnet; looking back it is the reversing camera on the back bumper
      const o = pools.veh.get(v.id), u = o ? o.userData : {};
      const e = EYE[u.shape || v.type] || EYE.sedan, L = u.L || v.T.len;
      const sv = Math.sin(v.yaw), cv = Math.cos(v.yaw);
      const rear = cam.back > 0.5;
      const ez = rear ? -L / 2 - 0.15 : L * e[0] + e[1];
      const ey = (rear ? Math.min(1.1, e[2]) : e[2]) + (v.y || 0) + (v.sy || 0) * 0.6;
      const ex = v.x + sv * ez, ezz = v.z + cv * ez;
      const dir = rear ? v.yaw + Math.PI : yawV;
      camera.position.set(ex + rnd(shake * 0.08), ey + rnd(shake * 0.08), ezz + rnd(shake * 0.08));
      camera.lookAt(ex + Math.sin(dir) * 10, ey - 0.55 - ((look.pitch ?? 0.12) - 0.12) * 6 + (v.pitch || 0) * 10 * (rear ? -1 : 1), ezz + Math.cos(dir) * 10);
      camera.rotateZ(-(v.roll || 0) - (v.lean || 0) - (v.sr || 0) * 0.5);
    } else {
      const ty = (v ? 1.6 : 1.5) + (v ? cam.y * 0.85 : fy);
      const cp = Math.cos(pitch), sp = Math.sin(pitch);
      const bx = -Math.sin(yawV), bz = -Math.cos(yawV);
      // walls: march back from the player; the camera stops short of the first wall (checked a little to each side
      // too, so the edge of the view never cuts into a building in a narrow street)
      let dist = wantDist;
      const sxp = -bz * 0.35, szp = bx * 0.35;
      for (let s = 0.75; s <= wantDist; s += 0.35) {
        const x = cam.x + bx * s * cp, z = cam.z + bz * s * cp, y = ty + s * sp;
        // (three plain checks: this runs ~20 times a frame, an array and a closure each time added up)
        if (wallAt(buildingAt(map, x, z, 0.4), y) || wallAt(buildingAt(map, x + sxp, z + szp, 0.25), y) || wallAt(buildingAt(map, x - sxp, z - szp, 0.25), y)) { dist = Math.max(0.8, s - 0.5); break; }
      }
      camDist += (dist - camDist) * (dist < camDist ? 1 : Math.min(1, frameDt * 5));
      // pulled in close (your back to a wall): rise a little so you still see over your own head
      const close = Math.max(0, 1 - camDist / Math.max(1, wantDist * 0.55));
      const cy = Math.max(fy + (v ? 0.35 : 0.5), ty + camDist * sp + close * 0.8);
      // right up against a wall you would only see the back of your own head: leave it out of the picture
      if (!v && camDist < 1.4) playerMesh.visible = false;
      camera.position.set(cam.x + bx * camDist * cp + rnd(shake * 0.5), cy + rnd(shake * 0.4), cam.z + bz * camDist * cp + rnd(shake * 0.5));
      // where it looks: just over the player, never down into the street at your feet
      camera.lookAt(cam.x - bx * 5, Math.max(fy + 0.35, ty + 0.4 - Math.tan(pitch - 0.2) * 5), cam.z - bz * 5);
      // a slight lean into the turn at speed
      const roll = v && !v.air ? Math.max(-0.045, Math.min(0.045, -(v.yawRate || 0) * spd * 0.0035)) : 0;
      cam.roll = (cam.roll || 0) + (roll - (cam.roll || 0)) * Math.min(1, frameDt * 4);
      if (Math.abs(cam.roll) > 1e-4) camera.rotateZ(cam.roll);
    }
    driveFx.streaks(v, camera.position, frameDt);   // speed lines (render/drive.js)
    // wider view at speed, and more with nitro
    const fov = cam.baseFov + (v ? Math.min(16, Math.max(0, spd - 8) * 0.55) * (mode === 2 ? 0.6 : 1) + (v.boosting ? 6 : 0) + (v.turboT > 0 ? 4 : 0) + (mode === 2 ? 6 : 0) : 0);
    cam.fov += (fov - cam.fov) * Math.min(1, frameDt * 3);
    if (Math.abs(camera.fov - cam.fov) > 0.05) { camera.fov = cam.fov; camera.updateProjectionMatrix(); }
    aimCam.apply(camera, world, camYaw, frameDt, cam.fov);   // aiming: over the right shoulder (render/aimcam.js)
    policeFx.applyCam(camera, world, !!world.player.aiming);   // a police car wrecked: a second's cut to the wreck (render/policefx.js)
    wheels.update(pools.veh);
    city.userData.cull(p.x, p.z, 300);
    gfx.render(world, frameDt);   // light, sky, night lights, post-processing (render/gfx.js)
  }

  function resize() {
    const w = window.innerWidth || 1, h = window.innerHeight || 1;
    gfx.setSize(w, h);   // how many pixels each quality level draws (render/quality.js)
    camera.aspect = w / h;
    camera.fov = cam.baseFov = cam.fov = userFov + (w < h ? 14 : 0);   // wider when the phone is held upright
    camera.updateProjectionMatrix();
  }
  // the field of view from the settings (pause menu), for the normal landscape view
  let userFov = 64;
  function setBaseFov(f) { if (Number.isFinite(f) && f >= 45 && f <= 100 && f !== userFov) { userFov = f; resize(); } }
  resize();
  return { draw, resize, setBaseFov, gfx, aim: aimCam.screen, camera, info: () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, level: gfx.level }) };
}
