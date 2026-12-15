import { buildMap } from './sim/map.js';
import { createWorld, step } from './sim/world.js';
import { heatLevel } from './sim/score.js';
import { turnTowards, wrapAngle } from './sim/geom.js';
import { createInput } from './input.js';
import { createAudio } from './audio.js';
import { createHud } from './hud.js';
import { createCityMap } from './citymap.js';
import { t as tr } from './lang.js';
import { pickStart, createGfxControls } from './gfxmenu.js';
import { createProgressUI } from './ui/menu.js';
import { createShootUI } from './ui/shootui.js';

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
  const world = createWorld(map, (Date.now() % 100000) + 1);
  const gstart = pickStart(isTouch);   // graphics quality and time of day to start with (gfxmenu.js)
  const view = createRenderer(canvas, map, { level: gstart.level, hour: gstart.hour });
  const input = createInput(canvas, $('touch'));
  const audio = createAudio();
  const hud = createHud();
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
  window.__game = { world, input, view, step, cityMap };
  // the save, ranks, shop, achievements, pause menu and life summary (ui/menu.js, sim/progress.js)
  const prog = createProgressUI({ world, input, audio, hud, view, canvas, isTouch, cityMap, openMap });
  window.__game.prog = prog;

  let rotorT = 0;
  function frame(ms) {
    requestAnimationFrame(frame);
    const t = ms / 1000;
    let dt = Math.min(0.1, t - last);
    const frameDt = dt > 0 ? dt : 0.016;
    last = t;
    // hit-stop: a strong blow freezes the action for a few hundredths of a second
    if (running && world.hitStop > 0 && dt > 0) { const h = Math.min(world.hitStop, dt); world.hitStop -= dt; dt -= h * 0.92; }
    gctl.tick(frameDt, running && !document.hidden && !prog.paused);
    if (!running || document.hidden || !(dt > 0)) { if (!running) view.draw(world, input.state.camYaw + t * 0.05, 0.016); return; }
    if (prog.paused) { audio.vehicle(null, 0); prog.idle(frameDt); return; }   // the pause menu: nothing moves
    prog.look(input.state);   // camera speed / invert from the settings
    // a button that has just left the phone screen cannot be let go of, so let go of it here
    if (document.body.classList.contains('phone')) {
      if (!document.body.classList.contains('can-hit')) input.state.attackHeld = false;
      if (!world.player.inVehicle) input.state.boostHeld = input.state.hornHeld = false;
    }
    const inp = input.read(dt);
    if (inp.map) { if (cityMap.isOpen) cityMap.close(); else openMap(); }
    if (cityMap.isOpen) { audio.vehicle(null, 0); return; }
    if (inp.mute) hud.toast(audio.toggleMute() ? 'Sound off' : 'Sound on');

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
      if (idle > 0.8 && sp > 1) st.camYaw = turnTowards(st.camYaw, want, (2.8 + Math.min(3, sp * 0.12)) * dt);
    } else if (idle > 0.8 && inp.moveZ > 0.3 && Math.abs(inp.moveX) > 0.15 && !p.dead) {
      // walking forward and sideways at once curves your path; pure sideways stays a sidestep
      st.camYaw = wrapAngle(st.camYaw - inp.moveX * 1.7 * dt);
    }
    inp.camYaw = st.camYaw;

    world.hour = view.gfx.hour;   // the sim's crowds follow the time of day (sim/folk.js)
    // long frames are cut into steps the game can digest (at most two per frame)
    let first = true, events = [];
    while (dt > 0.0001) {
      const h = Math.min(dt, 0.05);
      step(world, first ? inp : { ...inp, use: false, nextWeapon: false, throwGrenade: false }, h);
      events = events.concat(world.events);
      dt -= h; first = false;
      if (events.length > 400) break;
    }
    world.events = events;
    prog.tick(events, frameDt);   // XP, achievements, autosave, the safe house, the life summary
    for (const e of events) audio.play(e.type, Math.hypot(e.x - p.x, e.z - p.z), e);
    if (world.heli && (rotorT -= frameDt) <= 0) { rotorT = 0.11; audio.play('rotor', Math.hypot(world.heli.x - p.x, world.heli.z - p.z)); }
    const chased = heatLevel(world) > 0 && world.vehicles.some((v) => v.driver === 'cop' && Math.hypot(v.x - p.x, v.z - p.z) < 120);
    audio.ambient(p.inVehicle ? p.inVehicle.speed : 0, !!p.inVehicle, chased);
    audio.vehicle(p.inVehicle, inp.moveZ);
    if (inp.gfx) gctl.cycle();   // P: retro pixels / low / medium / high / auto
    view.draw(world, st.camYaw, frameDt, { pitch: st.camPitch, zoom: st.zoom, cam: st.camMode || 0, back: inp.lookBack });
    hud.update(world, st.camYaw, input.state.touch || isTouch);
    shootUI.update(world, st.camYaw, input.state.touch || isTouch);
    prog.lookDone(st);
  }
  requestAnimationFrame(frame);

  playBtn.disabled = false;
  playBtn.textContent = 'PLAY';
  prog.ready();   // CONTINUE instead of PLAY when there is a save
  playBtn.addEventListener('click', () => {
    audio.unlock();
    $('start').hidden = true;
    $('hud').hidden = false;
    $('touch').hidden = !isTouch;
    input.state.camYaw = world.camYaw;
    input.reset();   // keys pressed on the start screen must not fire in the game
    running = true;
    if (!isTouch) canvas.requestPointerLock?.();
    if (isTouch) document.documentElement.requestFullscreen?.().catch(() => {});
  });
}

boot().catch((e) => { console.error(e); playBtn.textContent = 'Cannot start'; err.textContent = 'Something went wrong while loading. Reload the page.'; });
