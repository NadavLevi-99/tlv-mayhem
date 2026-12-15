// Keyboard, mouse and touch, turned into one plain "input" object for the game.
export function createInput(canvas, touchRoot) {
  const keys = new Set();
  const once = { use: false, nextWeapon: false, throwGrenade: false, mute: false, gfx: false, interact: false, radio: false, cam: false, map: false };
  const state = { camYaw: 0, camPitch: 0.12, zoom: 1, manualT: -10, touch: false, attackHeld: false, mouseHeld: false, jumpHeld: false, boostHeld: false, hornHeld: false, inVehicle: false, mapOpen: false };
  const stick = { id: null, ox: 0, oy: 0, x: 0, y: 0 };
  const look = { id: null, x: 0 };
  const stickEl = touchRoot.querySelector('#stick'), knobEl = touchRoot.querySelector('#knob');
  const now = () => performance.now() / 1000;
  const turned = (amount) => { state.camYaw -= amount; state.manualT = now(); };

  const placeStick = () => {
    if (stick.ox) { stickEl.style.left = stick.ox + 'px'; stickEl.style.top = stick.oy + 'px'; stickEl.style.bottom = 'auto'; }
    knobEl.style.transform = `translate(${stick.x * 40}px, ${stick.y * 40}px)`;
  };
  const KEYMAP = { KeyF: 'use', Enter: 'use', Tab: 'nextWeapon', KeyR: 'nextWeapon', KeyG: 'throwGrenade', KeyM: 'mute', KeyP: 'gfx', KeyE: 'interact', KeyC: 'cam', KeyN: 'map' };
  addEventListener('keydown', (e) => {
    if (e.code === 'Tab' || e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    if (e.repeat) return;
    keys.add(e.code);
    // R changes the radio station in a vehicle, and the weapon on foot (Tab always changes the weapon)
    if (e.code === 'KeyR' && state.inVehicle) once.radio = true;
    else if (KEYMAP[e.code]) once[KEYMAP[e.code]] = true;
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => { keys.clear(); state.attackHeld = state.mouseHeld = state.jumpHeld = state.boostHeld = state.hornHeld = false; stick.id = look.id = null; stick.x = stick.y = 0; placeStick(); });

  // mouse: click the game to capture the pointer, then move to look and click to attack
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse') return;
    // the click that captures the mouse is not also an attack
    if (document.pointerLockElement !== canvas) { canvas.requestPointerLock?.(); return; }
    if (e.button === 0) state.mouseHeld = true;
  });
  addEventListener('pointerup', (e) => { if (e.pointerType === 'mouse') state.mouseHeld = false; });
  addEventListener('mousemove', (e) => {
    if (document.pointerLockElement === canvas || (e.buttons & 2)) {
      turned(e.movementX * 0.0028);
      state.camPitch = Math.max(-0.35, Math.min(0.75, state.camPitch + e.movementY * 0.0022));
    }
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  // the mouse wheel moves the camera closer or further
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); state.zoom = Math.max(0.55, Math.min(2.2, state.zoom * (e.deltaY > 0 ? 1.1 : 0.9))); }, { passive: false });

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
      turned((e.clientX - look.x) * 0.007);
      state.camPitch = Math.max(-0.35, Math.min(0.75, state.camPitch + (e.clientY - look.y) * 0.005));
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
      if (act === 'attack') state.attackHeld = true; else if (act === 'jump') state.jumpHeld = true; else if (act === 'boost') state.boostHeld = true; else if (act === 'horn') state.hornHeld = true; else once[act] = true;
    });
    const up = (e) => { e.preventDefault(); b.classList.remove('down'); if (act === 'attack') state.attackHeld = false; if (act === 'jump') state.jumpHeld = false; if (act === 'boost') state.boostHeld = false; if (act === 'horn') state.hornHeld = false; };
    b.addEventListener('pointerup', up);
    b.addEventListener('pointercancel', up);
    b.addEventListener('pointerleave', up);
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  function read(dt) {
    const k = (c) => keys.has(c);
    let moveX = (k('KeyD') || k('ArrowRight') ? 1 : 0) - (k('KeyA') || k('ArrowLeft') ? 1 : 0);
    let moveZ = (k('KeyW') || k('ArrowUp') ? 1 : 0) - (k('KeyS') || k('ArrowDown') ? 1 : 0);
    const shift = k('ShiftLeft') || k('ShiftRight');
    let run = !shift;
    if (stick.id !== null) {
      moveX = stick.x; moveZ = -stick.y;
      run = Math.hypot(stick.x, stick.y) > 0.55;
    }
    if (k('KeyQ')) turned(-2.4 * dt);
    const input = {
      moveX, moveZ, run, camYaw: state.camYaw,
      attack: k('KeyK') || k('ControlLeft') || state.attackHeld || (state.mouseHeld && document.pointerLockElement === canvas),
      jump: k('Space') || state.jumpHeld, brake: k('Space') || state.jumpHeld,
      boost: shift || state.boostHeld,
      horn: k('KeyH') || state.hornHeld, lookBack: k('KeyB'), radio: once.radio, cam: once.cam, map: once.map,
      use: once.use, interact: once.interact, nextWeapon: once.nextWeapon, throwGrenade: once.throwGrenade, mute: once.mute, gfx: once.gfx,
    };
    once.use = once.nextWeapon = once.throwGrenade = once.mute = once.gfx = once.interact = once.radio = once.cam = once.map = false;
    return input;
  }

  const reset = () => { once.interact = once.radio = once.cam = once.map = false; state.hornHeld = false; once.use = once.nextWeapon = once.throwGrenade = once.mute = false; state.attackHeld = state.mouseHeld = state.jumpHeld = state.boostHeld = false; };
  // after the phone is turned, the stick goes back to its home corner
  addEventListener('resize', () => { stick.ox = 0; stickEl.style.left = stickEl.style.top = stickEl.style.bottom = ''; });
  return { read, state, now, reset };
}
