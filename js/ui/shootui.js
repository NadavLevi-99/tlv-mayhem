// What shooting looks like on the screen: a crosshair that blooms with recoil and movement and sits where your
// aim really is, ammo (magazine | carried) and a reload ring, red arrows showing where hits came from with an
// edge flash, and on phones: an AIM button (optional; HIT with auto-aim always works), RELOAD, a weapon wheel
// (hold SWAP), tap an enemy to snap the aim to them, and the aim slowing down over a target.
import { t } from '../lang.js';
import { GUNS, magOf, assistPick, aimSlow, EYE_Y } from '../sim/shoot.js';

const ORDER = ['fist', 'bat', 'pistol', 'shotgun', 'smg', 'minigun', 'flame', 'rocket'];
const ICON = { fist: '✊', bat: '🏏', pistol: 'P', shotgun: 'SG', smg: 'SMG', minigun: 'MG', flame: '🔥', rocket: '🚀' };
const CSS = `
#cross { display: none !important; }
#xh { position: fixed; left: 50%; top: 42%; width: 0; height: 0; pointer-events: none; display: none; z-index: 5; }
#xh.on { display: block; }
#xh i { position: absolute; background: #fff; box-shadow: 0 0 2px #000, 0 0 1px #000; }
#xh .u, #xh .d { width: 2px; height: 8px; left: -1px; } #xh .l, #xh .r { width: 8px; height: 2px; top: -1px; }
#xh .c { width: 3px; height: 3px; left: -1.5px; top: -1.5px; border-radius: 50%; }
#xh.aim i { background: #ffe9a8; } #xh.over i { background: #ff5a4a; }
#xh .am { position: absolute; left: 22px; top: 14px; font: bold 13px/1 system-ui, sans-serif; color: #fff; text-shadow: 0 0 3px #000; white-space: nowrap; }
#xh .am.low { color: #ffb02e; } #xh .am.out { color: #ff5a4a; }
#xh .rl { position: absolute; left: -17px; top: -17px; width: 34px; height: 34px; border-radius: 50%; display: none;
  -webkit-mask: radial-gradient(circle, transparent 13px, #000 14px); mask: radial-gradient(circle, transparent 13px, #000 14px); }
#xh .hs { position: absolute; left: -40px; top: -42px; width: 80px; text-align: center; font: 900 14px system-ui, sans-serif; color: #ff3b30; text-shadow: 0 0 3px #000; opacity: 0; transition: opacity .25s; }
#xh .hs.on { opacity: 1; transition: none; }
#hitdirs { position: fixed; left: 50%; top: 50%; width: 0; height: 0; pointer-events: none; z-index: 5; }
#hitdirs b { position: absolute; left: -22px; top: -150px; width: 44px; height: 26px; transform-origin: 22px 150px; opacity: 0;
  background: radial-gradient(ellipse at 50% 100%, rgba(255,40,30,.95), rgba(255,40,30,0) 70%); clip-path: polygon(50% 0, 100% 100%, 0 100%); }
#hurtedge { position: fixed; inset: 0; pointer-events: none; z-index: 4; opacity: 0; box-shadow: inset 0 0 90px 30px rgba(220,20,10,.75); transition: opacity .35s; }
#lowhp { position: fixed; inset: 0; pointer-events: none; z-index: 3; opacity: 0; background: radial-gradient(ellipse at center, rgba(0,0,0,0) 55%, rgba(150,0,0,.45)); transition: opacity .5s; }
#b-aim { width: 58px; height: 58px; right: calc(max(18px, env(safe-area-inset-right)) + 104px); bottom: 118px; font-size: 12px; background: rgba(240,200,60,.35); }
#b-aim.lit { background: rgba(255,214,70,.8); color: #000; }
#b-reload { width: 46px; height: 46px; right: calc(max(18px, env(safe-area-inset-right)) + 4px); bottom: 200px; font-size: 10px; }
#wwheel { position: fixed; inset: 0; pointer-events: none; z-index: 9; display: none; background: rgba(0,0,0,.25); }
#wwheel.on { display: block; }
#wwheel div { position: absolute; width: 64px; height: 64px; margin: -32px 0 0 -32px; border-radius: 50%; background: rgba(0,0,0,.6); border: 2px solid rgba(255,255,255,.5);
  color: #fff; font: bold 15px/64px system-ui, sans-serif; text-align: center; }
#wwheel div small { position: absolute; left: 0; right: 0; bottom: 6px; font-size: 9px; line-height: 1; opacity: .8; }
#wwheel div.no { opacity: .3; } #wwheel div.sel { background: rgba(255,214,70,.9); color: #000; border-color: #fff; }
`;

export function createShootUI({ doc = document, input, view, isTouch }) {
  const st = doc.createElement('style'); st.textContent = CSS; doc.head.appendChild(st);
  const hud = doc.getElementById('hud'), touch = doc.getElementById('touch');
  const xh = doc.createElement('div'); xh.id = 'xh';
  xh.innerHTML = '<i class="u"></i><i class="d"></i><i class="l"></i><i class="r"></i><i class="c"></i><span class="am"></span><span class="rl"></span><span class="hs"></span>';
  hud.appendChild(xh);
  const part = (c) => xh.querySelector('.' + c);
  const [U, D, L, R] = ['u', 'd', 'l', 'r'].map(part), AM = part('am'), RL = part('rl'), HS = part('hs');
  const dirs = doc.createElement('div'); dirs.id = 'hitdirs'; hud.appendChild(dirs);
  const arrows = [];
  for (let i = 0; i < 4; i++) { const b = doc.createElement('b'); dirs.appendChild(b); arrows.push({ el: b, t: 0, a: 0, fx: 0, fz: 0 }); }
  let arrowNext = 0;
  const edge = doc.createElement('div'); edge.id = 'hurtedge'; hud.appendChild(edge);
  const low = doc.createElement('div'); low.id = 'lowhp'; hud.appendChild(low);
  const hitmark = doc.getElementById('hitmark');

  // phone buttons: AIM (a toggle) and RELOAD
  const mk = (id, text) => { const b = doc.createElement('button'); b.className = 'tb'; b.id = id; b.textContent = text; touch.appendChild(b); return b; };
  const bAim = mk('b-aim', 'AIM'), bReload = mk('b-reload', 'RELOAD');
  const press = (b, fn) => { b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); input.state.touch = true; fn(); }); b.addEventListener('contextmenu', (e) => e.preventDefault()); };
  press(bAim, () => { input.state.aimToggle = !input.state.aimToggle; });
  press(bReload, () => { input.state.reloadTap = true; });

  // the weapon wheel: hold SWAP, slide to a weapon, let go
  const wheel = doc.createElement('div'); wheel.id = 'wwheel'; doc.body.appendChild(wheel);
  const slots = ORDER.map((w) => { const d = doc.createElement('div'); d.innerHTML = ICON[w] + '<small></small>'; wheel.appendChild(d); return d; });
  let holdT = null, wheelOn = false, pick = -1, cx = 0, cy = 0, lastWorld = null;
  const bSwap = doc.getElementById('b-weapon');
  const openWheel = () => {
    if (!lastWorld) return;
    const p = lastWorld.player, r = bSwap.getBoundingClientRect();
    cx = Math.min(innerWidth - 120, Math.max(120, r.left + r.width / 2 - 110)); cy = Math.min(innerHeight - 120, Math.max(120, r.top + r.height / 2));
    slots.forEach((d, i) => {
      const a = (i / ORDER.length) * Math.PI * 2 - Math.PI / 2, w = ORDER[i];
      d.style.left = cx + Math.cos(a) * 95 + 'px'; d.style.top = cy + Math.sin(a) * 95 + 'px';
      const have = w === 'fist' || (w === 'bat' ? p.weapons.bat : p.weapons[w] > 0);
      d.classList.toggle('no', !have); d.classList.toggle('sel', w === p.weapon);
      d.querySelector('small').textContent = GUNS[w] && have ? (GUNS[w].mag === Infinity ? p.weapons[w] : p.weapons[w]) : '';
    });
    wheel.classList.add('on'); wheelOn = true; pick = -1;
  };
  if (bSwap) {
    bSwap.addEventListener('pointerdown', () => { holdT = setTimeout(openWheel, 330); });
    const end = () => {
      clearTimeout(holdT);
      if (wheelOn) { wheel.classList.remove('on'); wheelOn = false; if (pick >= 0) input.state.slot = pick + 1; }
    };
    bSwap.addEventListener('pointerup', end); bSwap.addEventListener('pointercancel', end);
    addEventListener('pointermove', (e) => {
      if (!wheelOn) return;
      const dx = e.clientX - cx, dy = e.clientY - cy;
      if (Math.hypot(dx, dy) < 30) { pick = -1; }
      else { let a = Math.atan2(dy, dx) + Math.PI / 2; if (a < 0) a += Math.PI * 2; pick = Math.round(a / (Math.PI * 2 / ORDER.length)) % ORDER.length; }
      slots.forEach((d, i) => d.classList.toggle('sel', i === pick));
    });
    bSwap.addEventListener('pointerleave', () => { if (!wheelOn) clearTimeout(holdT); });
  }

  // tap an enemy (quick tap on the right half): the aim snaps to them
  const canvas = doc.getElementById('game');
  let tap = null;
  canvas.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse' && e.clientX > innerWidth * 0.45) tap = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId }; });
  addEventListener('pointerup', (e) => {
    if (!tap || e.pointerId !== tap.id) return;
    const ok = performance.now() - tap.t < 260 && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 14;
    const tx = tap.x, ty = tap.y;
    tap = null;
    if (ok && lastWorld) snapTo(lastWorld, tx, ty);
  });
  function snapTo(world, sx, sy) {
    const p = world.player, cam = view.camera;
    if (!cam || !GUNS[p.weapon] || p.dead) return;
    let best = null, bd = 80;
    const v = { x: 0, y: 0, z: 0 };
    for (const e of world.peds) {
      if (e.state === 'dead' || e.safe || e.protected || e.kid || e.soldier) continue;
      if (Math.abs(e.x - p.x) > 60 || Math.abs(e.z - p.z) > 60) continue;
      const P = cam.position.clone().set(e.x, (e.y || 0) + 1.2, e.z).project(cam);
      if (P.z > 1) continue;
      const x = (P.x + 1) / 2 * innerWidth, y = (1 - P.y) / 2 * innerHeight, d = Math.hypot(x - sx, y - sy);
      if (d < bd) { bd = d; best = e; }
    }
    void v;
    if (!best) return;
    const dh = Math.hypot(best.x - p.x, best.z - p.z) || 1;
    input.state.camYaw = Math.atan2(best.x - p.x, best.z - p.z);
    input.state.camPitch = Math.max(-1.05, Math.min(0.75, 0.12 - Math.atan2((best.y || 0) + 1.2 - EYE_Y, dh)));
    input.state.manualT = performance.now() / 1000;
  }

  let hsT = 0, edgeT = 0;
  const last = {};
  function update(world, camYaw, touchNow) {
    lastWorld = world;
    const p = world.player, g = GUNS[p.weapon], tank = p.inVehicle && p.inVehicle.T.tank;
    const show = !p.dead && (!!g || tank);
    xh.classList.toggle('on', show);
    const touchUI = touchNow || isTouch;
    bAim.style.display = touchUI && g && !p.dead ? '' : 'none';
    bReload.style.display = touchUI && g && g.mag !== Infinity && !p.dead ? '' : 'none';
    if (!g && input.state.aimToggle) input.state.aimToggle = false;
    bAim.classList.toggle('lit', !!input.state.aimToggle);
    // aim slows down over a target (sticky aim), only while aiming
    let over = false;
    if (p.aiming && !p.dead) {
      const o = [p.x, (p.inVehicle ? (p.inVehicle.y || 0) + 1.35 : (p.y || 0) + EYE_Y), p.z];
      over = !!assistPick(world, o, camYaw, p.aimPitch || 0, 0.01, false, p.inVehicle, 60);
    }
    input.state.lookScale = aimSlow(over, touchUI);
    if (show) {
      const a = view.aim || { x: 0, y: 0.16 };
      const left = ((a.x + 1) / 2) * 100, top = ((1 - a.y) / 2) * 100;
      const pos = left.toFixed(2) + ',' + top.toFixed(2);
      if (last.pos !== pos) { last.pos = pos; xh.style.left = left + '%'; xh.style.top = top + '%'; if (hitmark) { hitmark.style.left = left + '%'; hitmark.style.top = top + '%'; } }
      // the gap follows the real spread (radians) at this field of view
      const fov = ((view.camera && view.camera.fov) || 64) * Math.PI / 180;
      const gap = Math.round(4 + ((p.spread || 0) / Math.tan(fov / 2)) * (innerHeight / 2));
      if (last.gap !== gap) { last.gap = gap; U.style.top = -gap - 8 + 'px'; D.style.top = gap + 'px'; L.style.left = -gap - 8 + 'px'; R.style.left = gap + 'px'; }
      xh.classList.toggle('aim', !!p.aiming); xh.classList.toggle('over', over);
      let am = '';
      if (g && !tank) {
        const mag = magOf(p, p.weapon), tot = p.weapons[p.weapon] || 0;
        am = g.mag === Infinity ? String(tot) : `${mag} | ${Math.max(0, tot - mag)}`;
        AM.classList.toggle('low', g.mag !== Infinity && mag > 0 && mag <= Math.ceil(g.mag / 4));
        AM.classList.toggle('out', mag === 0);
        if (mag === 0 && tot > 0 && !(p.reloadT > 0)) am += touchUI ? '' : '  R';
      }
      if (last.am !== am) { last.am = am; AM.textContent = am; }
      // the reload ring fills up
      const rl = p.reloadT > 0 && p.reloadMax ? 1 - p.reloadT / p.reloadMax : -1;
      if (rl >= 0) { RL.style.display = 'block'; RL.style.background = `conic-gradient(#ffd24a ${Math.round(rl * 360)}deg, rgba(255,255,255,.2) 0)`; }
      else if (RL.style.display !== 'none') RL.style.display = 'none';
    }
    const now = performance.now();
    for (const e of world.events) {
      if (e.type === 'headshot') { hsT = now + 450; HS.textContent = t('HEADSHOT', 'בראש!'); }
      if (e.type === 'hurt') {
        edgeT = now + 160 + Math.min(300, (e.amount || 5) * 15);
        if (e.fx !== undefined) { const ar = arrows[arrowNext++ % arrows.length]; ar.t = now + 900; ar.fx = e.fx; ar.fz = e.fz; }
      }
    }
    HS.classList.toggle('on', now < hsT);
    const ed = now < edgeT;
    if (last.edge !== ed) { last.edge = ed; edge.style.opacity = ed ? 1 : 0; edge.style.transition = ed ? 'none' : ''; }
    for (const ar of arrows) {
      const left = ar.t - now;
      if (left <= 0) { if (ar.el.style.opacity !== '0') ar.el.style.opacity = 0; continue; }
      // where it came from, turned to the way the camera looks (up on screen = straight ahead)
      const ang = Math.atan2(ar.fx - p.x, ar.fz - p.z) - camYaw;
      ar.el.style.transform = `rotate(${(-ang * 180) / Math.PI}deg)`;
      ar.el.style.opacity = Math.min(1, left / 400);
    }
    const lowHp = !p.dead && p.hp < 30;
    if (last.low !== lowHp) { last.low = lowHp; low.style.opacity = lowHp ? 1 : 0; }
  }
  return { update };
}
