import { buildMap } from './sim/map.js';
import { createWorld, step } from './sim/world.js';
import { heatLevel } from './sim/score.js';
import { wrapAngle } from './sim/geom.js';
import { createInput } from './input.js';
import { createAudio } from './audio.js';
import { createHud } from './hud.js';
import { createCityMap } from './citymap.js';
import { t as tr } from './lang.js';
import { pickStart, createGfxControls } from './gfxmenu.js';
import { createProgressUI } from './ui/menu.js';
import { createShootUI } from './ui/shootui.js';
import { createPoliceAudio } from './policeaudio.js';
import { createChaseMusic } from './chasemusic.js';
import { createChaseUI } from './ui/chaseui.js';
import { nearbyAction } from './sim/israel.js';
import { createControlsUI } from './ui/controls.js';
import { DEBUG } from './debug.js';

const $ = (id) => document.getElementById(id);
const canvas = $('game'), playBtn = $('play'), err = $('err');
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
$('keys').hidden = isTouch; $('taps').hidden = !isTouch;

async function loadMap() {
  try {
    const res = await fetch('data/tlv.json');
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return buildMap(await res.json());
  } catch (e) {
    console.warn('map file not available, using the built-in street grid', e);
    return buildMap(null);
  }
}

async function boot() {
  let createRenderer;
  try {
    const probe = document.createElement('canvas');
    if (!(probe.getContext('webgl2') || probe.getContext('webgl'))) throw new Error('no WebGL');
    ({ createRenderer } = await import('./render/scene.js'));
  } catch (e) {
    console.error(e);
    playBtn.textContent = 'Cannot start';
    err.textContent = 'This browser cannot show 3D graphics. Try Chrome or Safari on a newer device.';
    return;
  }
  const map = await loadMap();
  const world = createWorld(map, DEBUG.seed || (Date.now() % 100000) + 1);
  world.off = DEBUG.off;   // the debug switchboard (debug.js): empty unless ?off=... is in the address
  world.noChallenges = true;   // the career goals (ui/heistui.js guide) say what to do; no random timed challenges on top
  const gstart = pickStart(isTouch);   // graphics quality and time of day to start with (gfxmenu.js)
  const view = createRenderer(canvas, map, { level: gstart.level, hour: gstart.hour });
  const input = createInput(canvas, $('touch'));
  const audio = createAudio();
  const hud = createHud();
  const policeAudio = createPoliceAudio(audio);   // siren, radio chirps (policeaudio.js)
  const chaseMusic = createChaseMusic(audio), chaseUI = createChaseUI();   // chase music, the chase meter and banners
  const shootUI = createShootUI({ input, view, isTouch });   // crosshair, ammo, hit arrows, AIM/RELOAD, weapon wheel (ui/shootui.js)
  const gctl = createGfxControls(view, hud, gstart, isTouch);
  // the big city map (N, the MAP button, or a tap on the minimap); the game waits while it is open
  const cityMap = createCityMap(document, map, { toast: hud.toast, onClose: () => { input.reset(); if (!isTouch && running) canvas.requestPointerLock?.(); } });
  const openMap = () => { if (!running) return; document.exitPointerLock?.(); cityMap.open(world); };
  hud.onMapTap = openMap;
  // phones: the speed dial is the horn
  const dial = $('dash');
  dial.addEventListener('pointerdown', (e) => { e.preventDefault(); input.state.hornHeld = true; });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) dial.addEventListener(ev, () => { input.state.hornHeld = false; });
  const CAMS = [['Chase camera', 'מצלמה רגילה'], ['Far camera', 'מצלמה רחוקה'], ['Driver view', 'מבט נהג']];
  input.state.camYaw = world.camYaw;
  addEventListener('resize', view.resize);
  addEventListener('orientationchange', () => setTimeout(view.resize, 200));

  let running = false, last = 0;
  // handy for testing from the browser console
  window.__game = { world, input, view, step, cityMap, debug: DEBUG };
  // the save, ranks, shop, achievements, pause menu and life summary (ui/menu.js, sim/progress.js)
  const prog = createProgressUI({ world, input, audio, hud, view, canvas, isTouch, cityMap, openMap });
  window.__game.prog = prog;
  // the key reminder strip, the controls card, the 30-second first-play tutorial (ui/controls.js)
  const controls = createControlsUI({ world, input, hud, view, isTouch, prog });
  window.__game.controls = controls;

  let rotorT = 0;
  function frame(ms) {
    requestAnimationFrame(frame);
    const t = ms / 1000;
    let dt = Math.min(0.1, t - last);
    const frameDt = dt > 0 ? dt : 0.016;
    last = t;
    // hit-stop: a strong blow freezes the action for a few hundredths of a second
    if (running && world.hitStop > 0 && dt > 0) { const h = Math.min(world.hitStop, dt); world.hitStop -= dt; dt -= h * 0.92; }
    if (running && world.slowMo > 0 && dt > 0) { world.slowMo -= dt; dt *= 0.35; }   // a clean escape: a moment of slow motion (sim/pursuit.js)
    // slow motion for a moment: the last enemy of a fight going down, a huge smash (sim sets world.slowMo seconds)
    if (running && world.slowMo > 0 && dt > 0 && !prog.paused) { world.slowMo -= frameDt; dt *= 0.35; }
    gctl.tick(frameDt, running && !document.hidden && !prog.paused);
    if (!running || document.hidden || !(dt > 0)) { if (!running) view.draw(world, input.state.camYaw + t * 0.05, 0.016); return; }
    if (prog.paused) { audio.vehicle(null, 0); prog.idle(frameDt); return; }   // the pause menu: nothing moves
    prog.look(input.state);   // camera speed / invert from the settings
    // a button that has just left the phone screen cannot be let go of, so let go of it here
    if (document.body.classList.contains('phone')) {
      if (!document.body.classList.contains('can-hit')) input.state.attackHeld = false;
      if (!world.player.inVehicle) input.state.boostHeld = input.state.hornHeld = false;
    }
    // the game asked the camera to face somewhere (walking into a kiosk: the counter)
    if (Number.isFinite(world.lookYaw)) { input.state.camYaw = world.lookYaw; input.state.camPitch = 0.12; input.state.manualT = performance.now() / 1000; world.lookYaw = null; }
    const inp = input.read(dt);
    if (inp.pause) { prog.pause(); return; }
    // F or E: get in / out of a car or use what is here (food, garage, jobs, the kiosk): either key does the right thing.
    // F thinks "car" first (a car within reach, or getting out), E thinks "use" first; each falls back to the other.
    if (inp.act === 'CAR') inp.use = true;
    else if (inp.act === 'USE') inp.interact = true;
    else if (inp.act) {
      const p0 = world.player, a = p0.dead ? null : nearbyAction(world), useful = a && a.type !== 'info';
      const carNear = !p0.inVehicle && world.vehicles.some((c) => !c.dead && Math.hypot(c.x - p0.x, c.z - p0.z) < Math.max(3, c.T.len / 2 + 1.5));
      // a door you can walk into or a shop you can hold up wins over a car that happens to be parked nearby
      const doorHere = a && ((a.type === 'mission' && (!a.retry || p0.inVehicle || !carNear)) || (!p0.inVehicle && (a.type === 'enter' || a.type === 'rob' || a.type === 'exit')));   // (mission: a letter marker / Retry, in a car too)
      const carFirst = inp.act === 'F' && !doorHere && (carNear || (p0.inVehicle && !(a && a.type === 'garage')));
      if (useful && !carFirst) inp.interact = true; else inp.use = true;
    }
    if (inp.map) { if (cityMap.isOpen) cityMap.close(); else openMap(); }
    if (cityMap.isOpen) { audio.vehicle(null, 0); return; }

    // the camera drifts back behind you when you are not steering it yourself
    const p = world.player, st = input.state;
    st.inVehicle = !!p.inVehicle;
    if (inp.radio && p.inVehicle) hud.toast(audio.nextStation(), 2.2);
    if (inp.cam && p.inVehicle) { st.camMode = ((st.camMode || 0) + 1) % 3; hud.toast(tr(...CAMS[st.camMode])); }
    const idle = input.now() - st.manualT;
    if (p.inVehicle) {
      const v = p.inVehicle;
      // follow where the car is going: in a drift that is the slide, not the nose; quicker at speed
      const sp = Math.abs(v.speed), sx = Math.sin(v.yaw), cz = Math.cos(v.yaw);
      let want = v.yaw;
      if (v.speed > 5 && Math.abs(v.slip || 0) > 1) want = v.yaw + wrapAngle(Math.atan2(sx * v.speed - cz * v.slip, cz * v.speed + sx * v.slip) - v.yaw) * 0.6;
      // a soft spring: quick to swing round behind you, no snapping (and no waiting: it starts at once)
      if (idle > 0.8 && sp > 1) st.camYaw = wrapAngle(st.camYaw + wrapAngle(want - st.camYaw) * (1 - Math.exp(-(3.5 + Math.min(4, sp * 0.15)) * dt)));
    } else if ((st.touch || st.pad ? idle > 0.8 : input.mouseIdle() > 1.5 && idle > 0.8) && inp.moveZ > 0.3 && Math.abs(inp.moveX) > 0.15 && !p.dead) {
      // walking forward and sideways at once curves your path (that is how you turn without a mouse);
      // pure sideways stays a sidestep, and while you use the mouse the camera is all yours
      st.camYaw = wrapAngle(st.camYaw - inp.moveX * 1.9 * dt);
    }
    // Q: the camera straight behind you again
    if (inp.recentre && !p.dead && !p.lock) { st.camYaw = p.inVehicle ? p.inVehicle.yaw : p.yaw; st.camPitch = 0.12; st.manualT = -10; }
    inp.camYaw = st.camYaw;

    world.hour = view.gfx.hour;   // the sim's crowds follow the time of day (sim/folk.js)
    // long frames are cut into steps the game can digest (at most two per frame)
    let first = true, events = [];
    while (dt > 0.0001) {
      const h = Math.min(dt, 0.05);
      step(world, first ? inp : { ...inp, use: false, nextWeapon: false, prevWeapon: false, throwGrenade: false }, h);
      events = events.concat(world.events);
      dt -= h; first = false;
      if (events.length > 400) break;
    }
    world.events = events;
    prog.tick(events, frameDt);   // XP, achievements, autosave, the safe house, the life summary
    const OFF = DEBUG.off;
    if (!OFF.audio) {
    for (const e of events) audio.play(e.type, Math.hypot(e.x - p.x, e.z - p.z), e);
    if (world.heli && (rotorT -= frameDt) <= 0) { rotorT = 0.11; audio.play('rotor', Math.hypot(world.heli.x - p.x, world.heli.z - p.z)); }
    audio.ambient(p.inVehicle ? p.inVehicle.speed : 0, !!p.inVehicle, false);   // (the old siren is off: policeaudio.js has the police sounds)
    policeAudio.update(world, st.camYaw, frameDt);
    chaseMusic.update(world, frameDt);
    audio.vehicle(p.inVehicle, inp.moveZ);
    }
    if (inp.gfx) gctl.cycle();   // P: retro pixels / low / medium / high / auto
    view.draw(world, st.camYaw, frameDt, { pitch: st.camPitch, zoom: st.zoom, cam: st.camMode || 0, back: inp.lookBack });
    if (!OFF.hud) {
    hud.update(world, st.camYaw, input.state.touch || isTouch);
    chaseUI.update(world, input.state.touch || isTouch);
    shootUI.update(world, st.camYaw, input.state.touch || isTouch);
    }
    prog.lookDone(st);
    controls.update(world, frameDt, inp);
  }
  requestAnimationFrame(frame);

  playBtn.disabled = false;
  playBtn.textContent = 'PLAY';
  prog.ready();   // CONTINUE instead of PLAY when there is a save
  playBtn.addEventListener('click', () => {
    if (!DEBUG.off.audio) audio.unlock();   // (?off=audio: the sound never starts, for measuring)
    $('start').hidden = true;
    $('hud').hidden = false;
    $('touch').hidden = !isTouch;
    input.state.camYaw = world.camYaw;
    input.reset();   // keys pressed on the start screen must not fire in the game
    running = true;
    controls.start();
    if (!isTouch) canvas.requestPointerLock?.();
    if (isTouch) document.documentElement.requestFullscreen?.().catch(() => {});
  });
}

boot().catch((e) => { console.error(e); playBtn.textContent = 'Cannot start'; err.textContent = 'Something went wrong while loading. Reload the page.'; });
