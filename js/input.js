// Keyboard, mouse, touch and a gamepad, turned into one plain "input" object for the game.
// The keyboard is kept small on purpose (the keys everyone guesses):
//   W A S D / arrows  move and drive          mouse          look (optional: the camera follows by itself)
//   left click / K    hit, shoot              Space          jump / handbrake
//   F or E            get in / out, use things (buy, garage, jobs: main.js picks what fits)
//   Shift             sprint / nitro          Tab or wheel   next weapon (1-9 pick one)
// With a gun out the game locks on to the enemy in front of you by itself (sim/shoot.js stepLock): click / K shoots
// them, a small turn of the mouse moves the lock to someone else, Q picks the next one (Q = camera behind you otherwise).
//   Esc               pause                   M              city map
// Optional, for those who look for them: right mouse aim, R reload (it reloads by itself), G grenade, Q camera behind
// you, C camera view, H horn, B look back, P graphics, T time of day, L language (radio, sound: pause menu).
export function createInput(canvas, touchRoot) {
  const keys = new Set();
  const once = { act: '', nextWeapon: false, prevWeapon: false, throwGrenade: false, gfx: false, radio: false, cam: false, map: false, recentre: false, pause: false };
  const state = { camYaw: 0, camPitch: 0.12, zoom: 1, manualT: -10, mouseT: -10, touch: false, attackHeld: false, mouseHeld: false, jumpHeld: false, boostHeld: false, hornHeld: false, inVehicle: false, mapOpen: false, pad: false };
  const stick = { id: null, ox: 0, oy: 0, x: 0, y: 0 };
  const look = { id: null, x: 0 };
  const stickEl = touchRoot.querySelector('#stick'), knobEl = touchRoot.querySelector('#knob');
  const now = () => performance.now() / 1000;
  const turned = (amount) => { state.camYaw -= amount; state.manualT = now(); };

  const placeStick = () => {
    if (stick.ox) { stickEl.style.left = stick.ox + 'px'; stickEl.style.top = stick.oy + 'px'; stickEl.style.bottom = 'auto'; }
    knobEl.style.transform = `translate(${stick.x * 40}px, ${stick.y * 40}px)`;
  };
  const KEYMAP = { Tab: 'nextWeapon', KeyG: 'throwGrenade', KeyP: 'gfx', KeyC: 'cam', KeyM: 'map', KeyN: 'map', KeyQ: 'recentre' };
  addEventListener('keydown', (e) => {
    if (e.code === 'Tab' || e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    if (e.repeat) return;
    keys.add(e.code);
    state.pad = false;
    if (e.code === 'KeyF' || e.code === 'Enter') once.act = 'F';
    else if (e.code === 'KeyE') once.act = 'E';
    // R: reload on foot; in a vehicle it changes the radio station (the gun reloads by itself)
    else if (e.code === 'KeyR') { if (state.inVehicle) once.radio = true; else once.reload = true; }
    else if (/^Digit[1-9]$/.test(e.code)) once.slot = Number(e.code.slice(5));
    else if (KEYMAP[e.code]) once[KEYMAP[e.code]] = true;
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => { keys.clear(); state.attackHeld = state.mouseHeld = state.jumpHeld = state.boostHeld = state.hornHeld = state.aimHeld = false; stick.id = look.id = null; stick.x = stick.y = 0; placeStick(); });

  // mouse: click the game to capture the pointer, then move to look and click to attack
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse') return;
    // the click that captures the mouse is not also an attack
    if (document.pointerLockElement !== canvas) { canvas.requestPointerLock?.(); return; }
    if (e.button === 0) state.mouseHeld = true;
    if (e.button === 2) state.aimHeld = true;   // right mouse: aim over the shoulder (optional)
  });
  addEventListener('pointerup', (e) => { if (e.pointerType === 'mouse') { if (e.button === 2) state.aimHeld = false; else state.mouseHeld = false; } });
  addEventListener('mouseup', (e) => { if (e.button === 2) state.aimHeld = false; });
  // how far up and down you may look: further while aiming (shots can go up to a balcony or the helicopter);
  // never so far down that the camera stares at the street
  const aiming = () => !!(state.aimHeld || state.aimToggle || state.padAim);
  const pitchMin = () => (aiming() ? -1.05 : -0.35);
  const PITCH_MAX = 0.55;
  const ls = () => state.lookScale || 1;
  addEventListener('mousemove', (e) => {
    if (document.pointerLockElement === canvas || (e.buttons & 2)) {
      if (e.movementX || e.movementY) state.mouseT = now();
      turned(e.movementX * 0.0028 * ls());
      // up/down is gentler than left/right, so the view doesn't end up staring at the road or the sky
      state.camPitch = Math.max(pitchMin(), Math.min(PITCH_MAX, state.camPitch + e.movementY * 0.0014 * ls()));
      if (Math.abs(e.movementY) > 2) state.pitchT = now();
    }
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  // the mouse wheel: on foot it changes the weapon (like in every shooter), in a vehicle it moves the camera in and out
  let wheelT = 0;
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (state.inVehicle) { state.zoom = Math.max(0.55, Math.min(2.2, state.zoom * (e.deltaY > 0 ? 1.1 : 0.9))); return; }
    const t = performance.now();
    if (t - wheelT < 140 || !e.deltaY) return;   // one notch, one weapon (touchpads send lots of small steps)
    wheelT = t;
    if (e.deltaY > 0) once.nextWeapon = true; else once.prevWeapon = true;
  }, { passive: false });

  // touch: left side is the movement stick, right side drags the camera; each finger is tracked by its own id
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;
    state.touch = true;
    if (e.clientX < innerWidth * 0.45 && stick.id === null) {
      stick.id = e.pointerId; stick.ox = e.clientX; stick.oy = e.clientY; stick.x = stick.y = 0;
      placeStick();
    } else if (look.id === null) { look.id = e.pointerId; look.x = e.clientX; look.y = e.clientY; }
  });
  addEventListener('pointermove', (e) => {
    if (e.pointerId === stick.id) {
      let dx = (e.clientX - stick.ox) / 50, dy = (e.clientY - stick.oy) / 50;
      const m = Math.hypot(dx, dy);
      if (m > 1) { dx /= m; dy /= m; }
      stick.x = dx; stick.y = dy;
      placeStick();
    } else if (e.pointerId === look.id) {
      turned((e.clientX - look.x) * 0.007 * ls());
      state.camPitch = Math.max(pitchMin(), Math.min(PITCH_MAX, state.camPitch + (e.clientY - look.y) * 0.005 * ls()));
      look.x = e.clientX; look.y = e.clientY;
    }
  });
  const lift = (e) => {
    if (e.pointerId === stick.id) { stick.id = null; stick.x = stick.y = 0; placeStick(); }
    if (e.pointerId === look.id) look.id = null;
  };
  addEventListener('pointerup', lift);
  addEventListener('pointercancel', lift);

  for (const b of touchRoot.querySelectorAll('.tb')) {
    const act = b.dataset.act;
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      state.touch = true;
      b.classList.add('down');
      if (act === 'attack') state.attackHeld = true; else if (act === 'jump') state.jumpHeld = true; else if (act === 'boost') state.boostHeld = true; else if (act === 'horn') state.hornHeld = true;
      else if (act === 'use') once.act = 'CAR'; else if (act === 'interact') once.act = 'USE';   // (the phone buttons say exactly what they do) else once[act] = true;
    });
    const up = (e) => { e.preventDefault(); b.classList.remove('down'); if (act === 'attack') state.attackHeld = false; if (act === 'jump') state.jumpHeld = false; if (act === 'boost') state.boostHeld = false; if (act === 'horn') state.hornHeld = false; };
    b.addEventListener('pointerup', up);
    b.addEventListener('pointercancel', up);
    b.addEventListener('pointerleave', up);
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  // a gamepad (standard layout): left stick moves / steers, right stick looks, RT shoots (gas in a car), LT aims (brake),
  // A jump / handbrake, B or Y get in / out and use, X reload (in a car: shoot), LB grenade, RB or L3 sprint / nitro, D-pad weapons, Start pause, Back map
  const padWas = [];
  const dz = (a) => (Math.abs(a) < 0.15 ? 0 : (a - Math.sign(a) * 0.15) / 0.85);
  function readPad(dt) {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = pads && Array.from(pads).find((g) => g && g.connected && g.mapping === 'standard');
    if (!gp) return null;
    const b = (i) => !!(gp.buttons[i] && gp.buttons[i].pressed), v = (i) => (gp.buttons[i] ? gp.buttons[i].value : 0);
    const tap = (i) => { const on = b(i), was = padWas[i]; padWas[i] = on; return on && !was; };
    const lx = dz(gp.axes[0] || 0), ly = dz(gp.axes[1] || 0), rx = dz(gp.axes[2] || 0), ry = dz(gp.axes[3] || 0);
    const any = lx || ly || rx || ry || gp.buttons.some((q) => q.pressed);
    if (any) state.pad = true;
    if (!state.pad) return null;
    if (rx || ry) {
      turned(rx * 2.6 * dt * ls());
      state.camPitch = Math.max(pitchMin(), Math.min(PITCH_MAX, state.camPitch + ry * 1.6 * dt * ls()));
      state.mouseT = now();
    }
    if (tap(1) || tap(3)) once.act = 'F';
    if (tap(2) && !state.inVehicle) once.reload = true;
    if (tap(4)) once.throwGrenade = true;
    if (tap(15) || tap(12)) once.nextWeapon = true;
    if (tap(14) || tap(13)) once.prevWeapon = true;
    if (tap(9)) once.pause = true;
    if (tap(8)) once.map = true;
    if (tap(11)) once.recentre = true;
    state.padAim = !state.inVehicle && v(6) > 0.4;
    return { lx, ly, gas: v(7), brakeT: v(6), jump: b(0), boost: b(5) || b(10), fire: state.inVehicle ? b(2) : v(7) > 0.4 };
  }

  function read(dt) {
    const k = (c) => keys.has(c);
    let moveX = (k('KeyD') || k('ArrowRight') ? 1 : 0) - (k('KeyA') || k('ArrowLeft') ? 1 : 0);
    let moveZ = (k('KeyW') || k('ArrowUp') ? 1 : 0) - (k('KeyS') || k('ArrowDown') ? 1 : 0);
    const shift = k('ShiftLeft') || k('ShiftRight');
    let run = true, analog = false;
    if (stick.id !== null) {
      moveX = stick.x; moveZ = -stick.y; analog = true;
      run = Math.hypot(stick.x, stick.y) > 0.55;
    }
    const pad = readPad(dt);
    if (pad && (pad.lx || pad.ly || pad.gas || pad.brakeT)) {
      moveX = pad.lx; analog = true;
      // in a car the triggers are the pedals; on foot the stick moves you
      moveZ = state.inVehicle ? ((pad.gas > 0.05 ? pad.gas : 0) - (pad.brakeT > 0.05 ? pad.brakeT : 0)) || -pad.ly : -pad.ly;
    }
    // out of aim mode the camera settles back into its normal range
    if (state.camPitch < pitchMin()) state.camPitch = Math.min(pitchMin(), state.camPitch + 3 * dt);
    const aim = aiming();
    // In a vehicle the view comes back to its normal height soon after you stop moving the mouse. On foot it stays
    // where you put it (no drifting), unless you play without the mouse: then it settles slowly while you walk.
    const mouseIdle = now() - state.mouseT;
    const settle = state.inVehicle ? now() - (state.pitchT ?? -10) > 0.7 : mouseIdle > 4 && (moveX || moveZ);
    if (!aim && !state.touch && settle) {
      const d = 0.12 - state.camPitch, stepP = (state.inVehicle ? 1.4 : 0.4) * dt;
      state.camPitch += Math.abs(d) <= stepP ? d : Math.sign(d) * stepP;
    }
    const input = {
      moveX, moveZ, run, sprint: shift || !!(pad && pad.boost), camYaw: state.camYaw,
      attack: k('KeyK') || state.attackHeld || (state.mouseHeld && document.pointerLockElement === canvas) || !!(pad && pad.fire),
      jump: k('Space') || state.jumpHeld || !!(pad && pad.jump), brake: k('Space') || state.jumpHeld || !!(pad && pad.jump),
      boost: shift || state.boostHeld || !!(pad && pad.boost),
      // steering: analog from the touch stick or a gamepad (keys are digital); handling preset from the settings (Easy on touch)
      analog, handling: state.handling || (state.touch ? 'easy' : 'normal'),
      horn: k('KeyH') || state.hornHeld, lookBack: k('KeyB'), radio: once.radio, cam: once.cam, map: once.map,
      // F / E (main.js turns this into "use" or "interact"), the rest are one-shot presses
      act: once.act, use: false, interact: false, nextWeapon: once.nextWeapon, prevWeapon: once.prevWeapon, throwGrenade: once.throwGrenade, gfx: once.gfx,
      recentre: once.recentre, pause: once.pause,
      // shooting (sim/combat.js stepAim): aim mode, the up/down of the aim, reload, a weapon picked by number or wheel
      aim, aimPitch: 0.12 - state.camPitch, touchAim: !!state.touch || state.pad, reload: !!(once.reload || state.reloadTap), weaponSlot: once.slot || state.slot || 0,
      // the target lock: Q = next target (main.js keeps Q's camera job for when nothing is locked), a tapped enemy's id
      lockNext: once.recentre, lockPick: state.lockPick || 0,
    };
    once.reload = false; once.slot = 0; state.slot = 0; state.reloadTap = false; state.lockPick = 0;
    once.act = ''; once.nextWeapon = once.prevWeapon = once.throwGrenade = once.gfx = once.radio = once.cam = once.map = once.recentre = once.pause = false;
    return input;
  }

  const reset = () => {
    once.reload = false; once.slot = 0; state.aimHeld = false; once.act = ''; once.radio = once.cam = once.map = once.recentre = once.pause = false; state.hornHeld = false;
    once.nextWeapon = once.prevWeapon = once.throwGrenade = false; state.attackHeld = state.mouseHeld = state.jumpHeld = state.boostHeld = false;
  };
  // after the phone is turned, the stick goes back to its home corner
  addEventListener('resize', () => { stick.ox = 0; stickEl.style.left = stickEl.style.top = stickEl.style.bottom = ''; });
  return { read, state, now, reset, mouseIdle: () => now() - state.mouseT };
}
