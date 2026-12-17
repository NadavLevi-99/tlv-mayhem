// Text and the minimap on top of the 3D view.
import { heatLevel, comboMult } from './sim/score.js';
import { nearestRoad, segsNear, shopNear } from './sim/map.js';
import { createIsraelHud } from './israelhud.js';
import { t } from './lang.js';
import { createDash } from './dash.js';
import { drawChaseMap } from './ui/chaseui.js';

// the one line under the stars (sim/heat.js world.hunt): seen, or hide and how long until they give up
function chaseLine(hunt, searching) {
  if (!hunt) return '';
  if (!searching) return '👁 ' + t('THEY CAN SEE YOU', 'רואים אותך');
  const s = Math.max(1, Math.ceil(hunt.left || 0));
  return t('HIDE! ', 'תתחבא! ') + s + '…';
}

export function createHud(doc = document) {
  const $ = (id) => doc.getElementById(id);
  const el = { hp: $('hp'), weapon: $('weapon'), carhp: $('carhp'), cross: $('cross'), mission: $('mission'), stars: $('stars'), chaos: $('chaos'), money: $('money'),
    street: $('street'), hint: $('hint'), toast: $('toast'), banner: $('banner'), map: $('minimap') };
  const ctx = el.map.getContext('2d');
  // a red hit marker in the middle of the screen, and a short red flash when someone goes down
  const hud = $('hud'), marker = doc.createElement('div'), flash = doc.createElement('div');
  marker.id = 'hitmark'; flash.id = 'killflash';
  hud.appendChild(marker); hud.appendChild(flash);
  let markT = 0, flashT = 0;
  const last = {};
  const set = (k, text, html = false) => { if (last[k] !== text) { last[k] = text; if (html) el[k].innerHTML = text; else el[k].textContent = text; } };
  let best = 0, toastUntil = 0, mapT = 0, streetT = 0, mapDrawn = 0;
  try { best = Number(localStorage.getItem('tlv-mayhem-best')) || 0; } catch { /* private mode */ }
  const saveBest = (score) => {
    if (score <= best) return;
    best = score;
    try { localStorage.setItem('tlv-mayhem-best', String(best)); } catch { /* ignore */ }
  };
  const NAMES = { fist: 'FISTS', bat: 'BAT', pistol: 'PISTOL', smg: 'SMG', shotgun: 'SHOTGUN', minigun: 'MINIGUN', flame: 'FLAMETHROWER', rocket: 'ROCKETS' };
  const NAMES_HE = { fist: 'אגרופים', bat: 'מחבט', pistol: 'אקדח', smg: 'תת-מקלע', shotgun: 'רובה ציד', minigun: 'מיניגאן', flame: 'להביור', rocket: 'טילים' };
  const PICK_HE = { bat: 'מחבט', pistol: 'אקדח +30', smg: 'תת-מקלע +60', rocket: 'משגר טילים +4', shotgun: 'רובה ציד +12', minigun: 'מיניגאן +200', flame: 'להביור +150', grenades: 'רימונים +5', health: 'בריאות', cash: 'כסף' };
  const PICK = { bat: 'Bat', pistol: 'Pistol +30', smg: 'Submachine gun +60', rocket: 'Rocket launcher +4', shotgun: 'Shotgun +12', minigun: 'Minigun +200', flame: 'Flamethrower +150', grenades: 'Grenades +5', health: 'Health', cash: 'Cash' };

  let isr = null;   // the Israeli extras (israelhud.js), made once the toast exists
  function toast(text, seconds = 1.6) { set('toast', text); el.toast.style.opacity = 1; toastUntil = performance.now() + seconds * 1000; }

  isr = createIsraelHud(doc, toast);
  const dash = createDash(doc, hud);
  // tapping (or clicking) the minimap opens the big city map
  let onMapTap = null;
  el.map.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); if (onMapTap) onMapTap(); });

  // phones: only the buttons that can do something right now are on the screen (the rules are in phone.css)
  const cls = (name, on) => { if (last['c-' + name] !== on) { last['c-' + name] = on; doc.body.classList.toggle(name, on); } };
  let creditUntil = 0, streetWas = '', streetUntil = 0, nearCar = false;
  function phoneButtons(p, touch) {
    const v = p.inVehicle, now = performance.now();
    cls('phone', !!touch);
    if (!touch) return;
    creditUntil = creditUntil || now + 10000;
    cls('credit-on', now < creditUntil);
    cls('can-hit', !v || !!v.T.tank || !['fist', 'bat'].includes(p.weapon));   // from a car you can only shoot
    cls('has-bomb', p.weapons.grenades > 0);
    cls('has-swap', Object.keys(p.weapons).some((w) => w !== 'fist' && w !== 'grenades' && p.weapons[w] > 0));
    cls('can-car', !!v || nearCar);
    const use = v ? t('OUT', 'לצאת') : t('CAR', 'רכב'), jump = v ? t('DRIFT', 'דריפט') : t('JUMP', 'קפיצה');
    if (last.useB !== use) { last.useB = use; $('b-use').textContent = use; $('b-jump').textContent = jump; }
  }

  // (written only when it changes: setting .hidden, even to what it already is, makes the browser restyle the page)
  const show = (e, on) => { if (e.hidden === on) e.hidden = !on; };
  function update(world, camYaw, touch) {
    const p = world.player;
    phoneButtons(p, touch);
    saveBest(world.chaos);
    const hp = Math.min(100, Math.max(0, Math.round(p.hp)));
    if (last.hpw !== hp) { last.hpw = hp; el.hp.style.width = hp + '%'; el.hp.style.background = hp > 50 ? '#3ddc5b' : hp > 25 ? '#f0b429' : '#e5484d'; }
    set('weapon', p.inVehicle && p.inVehicle.T.tank ? t('TANK CANNON', 'תותח טנק') : `${t(NAMES[p.weapon], NAMES_HE[p.weapon])}${p.weapons[p.weapon] > 0 && p.weapon !== 'bat' && p.weapon !== 'fist' ? ' ' + p.weapons[p.weapon] : ''}  💣${p.weapons.grenades}`);
    const v = p.inVehicle;
    // the dial (dash.js) shows speed, gear, revs, nitro and damage; the text line only shouts when it burns
    show(el.carhp, !!(v && v.burning));
    // a burning car: a big pulsing GET OUT with the seconds left before it blows (sim/vehicle.js burnTime)
    if (v && v.burning) set('carhp', `<b style="color:#ff5a3c">${t('ON FIRE! GET OUT!', 'בוער! צא מהרכב!')} ${touch ? '' : '(F) '}${Math.max(0, Math.ceil(11 - (v.burnT || 0)))}</b>`, true);
    el.carhp.classList.toggle('fire', !!(v && v.burning));
    if (last.driving !== !!v) { last.driving = !!v; doc.body.classList.toggle('driving', !!v); }
    const boost = !!(v && v.boosting);
    if (last.boost !== boost) { last.boost = boost; doc.body.classList.toggle('boost', boost); }
    if (v) dash.draw(world, performance.now());
    el.cross.classList.toggle('on', !p.dead && (v ? (v.T.tank || ['pistol', 'smg', 'minigun', 'shotgun'].includes(p.weapon)) : !['fist', 'bat'].includes(p.weapon)));
    const level = heatLevel(world);
    // while the police search for you (nobody sees you) the stars blink
    const hunt = world.hunt, searching = level > 0 && hunt && hunt.searching;
    const dim = searching && Math.floor(performance.now() / 280) % 2 === 0;
    cls('wanted', level > 0);
    set('stars', `<span style="opacity:${dim ? 0.25 : 1}">${'★'.repeat(level)}</span><span class="off">${'★'.repeat(5 - level)}</span>${level > 0 ? '<small style="display:block;font-size:.45em;letter-spacing:1px">' + chaseLine(hunt, searching) + '</small>' : ''}`, true);
    const m = world.mission;
    show(el.mission, !(!m || p.dead));
    if (m && m.job) { el.mission.innerHTML = isr.jobBox(world); el.mission.classList.toggle('hurry', m.t < 10); }
    else if (m) {
      const what = m.kind === 'race' ? `🏁 ${t(m.text, m.textHe)}${m.nameHe ? ' · <bdi>' + m.nameHe + '</bdi>' : ''} · ${Math.round(Math.hypot(m.x - p.x, m.z - p.z))} m` : `🎯 ${t(m.text, m.textHe)} ${m.done}/${m.need}`;
      el.mission.innerHTML = `${what} · ${Math.max(0, Math.ceil(m.t))}s · ₪${m.reward}<div class="bar" style="width:${Math.max(0, (m.t / m.total) * 100)}%"></div>`;
      el.mission.classList.toggle('hurry', m.t < 10);
    }
    const mult = comboMult(world);
    set('chaos', `${t('CHAOS', 'בלגן')} ${world.chaos}${touch ? '' : `   ${t('BEST', 'שיא')} ${best}`}${mult > 1 ? `   🔥 ${t('COMBO', 'קומבו')} x${mult}` : ''}`);
    set('money', `₪${world.money}`);

    // what can I do right now
    let hint = '';
    nearCar = false;
    if (!p.dead) {
      if (v && v.burning) hint = touch ? t('GET OUT!', 'צא מהרכב!') : t('GET OUT! (F)', 'צא! (F)');
      else if (!v) {
        const reach = world.vehicles.some((c) => !c.dead && Math.hypot(c.x - p.x, c.z - p.z) < Math.max(3, c.T.len / 2 + 1.5));
        nearCar = reach;   // (on a phone the CAR button itself appears)
        if (reach && !touch) hint = t('F: take it', 'F: קח אותו');
        else if (world.bustT > 0) hint = t('They are arresting you: move!', 'עוצרים אותך: תזוז!');
      }
    }
    set('hint', hint);

    for (const e of world.events) {
      if (e.type === 'hitped') { markT = performance.now() + (e.kill ? 220 : 110); marker.classList.toggle('kill', !!e.kill); }
      if (e.type === 'kill') flashT = performance.now() + 120;
      if (e.type === 'missionStart') toast(t('NEW CHALLENGE: ', 'אתגר חדש: ') + t(e.text, e.textHe), 2.5);
      if (e.type === 'missionDone') toast(`✔ ${t('DONE!', 'בוצע!')} +₪${e.reward}`, 2.5);
      if (e.type === 'missionFail') toast('✘ ' + t('Challenge failed', 'האתגר נכשל'), 2);
      if (e.type === 'helidown') toast(t('HELICOPTER DOWN! +100', 'המסוק הופל! +100'));
      if (e.type === 'redlight' && e.cop) toast(t('RED LIGHT! The police saw that', 'אור אדום! המשטרה ראתה'), 2);
      if (e.type === 'reroute') toast(t('Recalculating route…', 'מחשב מסלול מחדש…'), 1.2);
      if (e.type === 'arrived') toast(t('You have arrived', 'הגעת ליעד'), 1.8);
      if (e.type === 'escaped') toast(t('YOU LOST THEM!', 'ברחת להם!') + (e.bonus ? `  +${e.bonus}` : ''), 2.6);
      if (e.type === 'hotCashLost') toast(t(`The police took the hot cash ₪${e.n}`, `המשטרה החרימה את הכסף החם ₪${e.n}`), 2.6);
      if (e.type === 'pickup') toast('+ ' + t(PICK[e.kind] || e.kind, PICK_HE[e.kind]));
      if (e.type === 'wasted' || e.type === 'busted') {
        saveBest(e.chaos);
        el.banner.innerHTML = `${e.type === 'busted' ? t('ARRESTED', 'נעצרת') : t("YOU'RE DOWN", 'חטפת')}<small>${t('Chaos', 'בלגן')} ${e.chaos} · ${t('best', 'שיא')} ${best}</small>`;
        el.banner.hidden = false;
      }
      if (e.type === 'respawn') { el.banner.hidden = true; toast(t('Back on your feet. Find a weapon.', 'קמת על הרגליים. תמצא נשק.'), 2.5); }
    }
    const nowMs = performance.now();
    const marking = nowMs < markT, flashing = nowMs < flashT;
    if (last.mark !== marking) { last.mark = marking; marker.classList.toggle('on', marking); el.cross.classList.toggle('hit', marking); }
    if (last.flash !== flashing) { last.flash = flashing; flash.classList.toggle('on', flashing); }
    if (toastUntil && performance.now() > toastUntil) { el.toast.style.opacity = 0; toastUntil = 0; }

    const tNow = performance.now();
    if (tNow - streetT > 400) {
      streetT = tNow;
      const n = nearestRoad(world.map, p.x, p.z);
      // a bare number is a road code, not a name people use; Hebrew is isolated so it doesn't scramble the English
      const named = n && n.d < 90 && n.road.name && !/^\d+$/.test(n.road.name);
      const street = named ? t(n.road.name, n.road.nameHe) : '';
      // at a shop's door: its real name; in a famous place: the place's name (sim/places.js map.places)
      const shop = !p.inVehicle && shopNear(world.map, p.x, p.z, 2.6);
      const shopName = shop && (shop.name || shop.nameHe) ? '\u2067' + (shop.nameHe && shop.name ? shop.nameHe + ' · ' + shop.name : shop.nameHe || shop.name) + '\u2069' : '';
      let place = null;
      let pd = 1;
      for (const q of world.map.places || []) { const d = q.r > 0 ? Math.hypot(q.x - p.x, q.z - p.z) / q.r : 2; if (d < pd) { pd = d; place = q; } }
      const where = place ? t(place.name, place.nameHe) : '';
      // shown for a few seconds when it changes, not all the time
      const line = [shopName, street, where !== street ? where : ''].filter(Boolean).join('  —  ');
      // the street you are on stays on screen all the time (the owner asked for this); with no named street nearby
      // the last one stays up
      if (line && line !== streetWas) { streetWas = line; set('street', line); }
      el.street.style.opacity = streetWas ? 1 : 0;
      void streetUntil;
    }
    isr.update(world, touch);
    if (tNow - mapT > 120) { mapT = tNow; drawMap(world, camYaw); mapDrawn++; }
  }

  function drawMap(world, camYaw) {
    const p = world.player, S = 120, c = S / 2, R = 130, s = c / R;
    const fx = Math.sin(camYaw), fz = Math.cos(camYaw);
    const X = (x, z) => c + ((x - p.x) * -fz + (z - p.z) * fx) * s;
    const Y = (x, z) => c - ((x - p.x) * fx + (z - p.z) * fz) * s;
    ctx.clearRect(0, 0, S, S);
    isr.mapUnder(ctx, X, Y, world, R);   // sea and sand
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#8d949e';
    for (const g of segsNear(world.map, p.x, p.z, R)) {
      ctx.lineWidth = Math.max(1.5, g.road.width * s);
      ctx.beginPath(); ctx.moveTo(X(g.ax, g.az), Y(g.ax, g.az)); ctx.lineTo(X(g.bx, g.bz), Y(g.bx, g.bz)); ctx.stroke();
    }
    // the satnav route: a blue line along the streets
    const gps = world.gps;
    if (gps && gps.path) {
      ctx.save();
      ctx.lineJoin = 'round';
      for (const [w, col] of [[5, 'rgba(0,30,60,.7)'], [3, '#3fb4ff']]) {
        ctx.lineWidth = w; ctx.strokeStyle = col; ctx.beginPath();
        ctx.moveTo(X(p.x, p.z), Y(p.x, p.z));
        for (let i = gps.i + 1; i < gps.path.length; i++) {
          const q = gps.path[i];
          ctx.lineTo(X(q[0], q[1]), Y(q[0], q[1]));
          if (Math.abs(q[0] - p.x) > R * 1.6 || Math.abs(q[1] - p.z) > R * 1.6) break;
        }
        ctx.stroke();
      }
      ctx.restore();
    }
    // a waypoint you set on the city map
    if (world.waypoint) {
      let mx = X(world.waypoint.x, world.waypoint.z) - c, my = Y(world.waypoint.x, world.waypoint.z) - c;
      const len = Math.hypot(mx, my), edge = c - 7;
      if (len > edge) { mx *= edge / len; my *= edge / len; }
      ctx.fillStyle = '#c86bff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(c + mx, c + my + 2); ctx.lineTo(c + mx - 5, c + my - 6); ctx.lineTo(c + mx + 5, c + my - 6); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    const dot = (e, color, r) => { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(X(e.x, e.z), Y(e.x, e.z), r, 0, 7); ctx.fill(); };
    for (const k of world.pickups) if (k.kind !== 'cash') dot(k, k.kind === 'health' ? '#ff6b8a' : '#ffd24a', 2.2);
    const blink = Math.floor(performance.now() / 250) % 2 ? '#ff3b30' : '#3b82ff';
    // where the police are searching for you
    const hunt = world.hunt;
    if (hunt && hunt.searching && heatLevel(world) > 0) {
      ctx.save();
      ctx.fillStyle = 'rgba(255,80,60,0.16)'; ctx.strokeStyle = 'rgba(255,80,60,0.85)'; ctx.lineWidth = 1.5; ctx.setLineDash([4, 3]);
      ctx.beginPath(); ctx.arc(X(hunt.x, hunt.z), Y(hunt.x, hunt.z), Math.max(4, hunt.r * s), 0, 7); ctx.fill(); ctx.stroke();
      ctx.restore();
    }
    for (const v of world.vehicles) if (!v.dead && (v.driver === 'cop' || v.driver === 'block')) dot(v, blink, 3.2);
    for (const q of world.peds) if (q.cop && q.state !== 'dead') dot(q, blink, 2.4);
    // the race target: on the map, or an arrow at the edge when it is far
    const m = world.mission;
    if (m && m.kind === 'race') {
      let mx = X(m.x, m.z) - c, my = Y(m.x, m.z) - c;
      const len = Math.hypot(mx, my), edge = c - 7;
      if (len > edge) { mx *= edge / len; my *= edge / len; }
      ctx.fillStyle = '#ffcc33'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(c + mx, c + my, 5, 0, 7); ctx.fill(); ctx.stroke();
    }
    isr.mapOver(ctx, X, Y, world, R);   // garages, food, job target
    drawChaseMap(ctx, X, Y, world, c);   // escape spots and spike strips during a chase (ui/chaseui.js)
    // your safe house (sim/progress.js): a green house, held at the edge when it is far
    if (world.safeHouse) {
      let hx = X(world.safeHouse.x, world.safeHouse.z) - c, hy = Y(world.safeHouse.x, world.safeHouse.z) - c;
      const hl = Math.hypot(hx, hy), edge = c - 7;
      if (hl > edge) { hx *= edge / hl; hy *= edge / hl; }
      ctx.fillStyle = '#35d06a'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(c + hx, c + hy - 6); ctx.lineTo(c + hx + 5, c + hy - 1); ctx.lineTo(c + hx + 3.5, c + hy - 1); ctx.lineTo(c + hx + 3.5, c + hy + 4);
      ctx.lineTo(c + hx - 3.5, c + hy + 4); ctx.lineTo(c + hx - 3.5, c + hy - 1); ctx.lineTo(c + hx - 5, c + hy - 1); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    // you: an arrow pointing where you face
    const a = p.yaw - camYaw;
    ctx.save(); ctx.translate(c, c); ctx.rotate(-a);
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(0, -6); ctx.lineTo(4.5, 5); ctx.lineTo(-4.5, 5); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  // mapDrawn: counts minimap redraws, so things drawn on top of it (ui/heistui.js) are drawn once per redraw, not every frame
  return { update, toast, set onMapTap(f) { onMapTap = f; }, get mapDrawn() { return mapDrawn; } };
}
