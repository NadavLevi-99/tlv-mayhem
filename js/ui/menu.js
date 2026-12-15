// The game's structure around the sandbox: the save (localStorage), Continue / New game on the start screen,
// the pause menu (Esc, the ❚❚ button) with the map, the shop, the wardrobe, achievements, stats and settings,
// and the summary card at the end of a life. The rules live in sim/progress.js; this file only shows them.
import { t, toggleLang, onLang } from '../lang.js';
import {
  loadSave, writeSave, hasProgress, startGame, createTracker, track, holdRespawn, resetProgress, rankInfo, RANKS,
  UNLOCKS, ACHIEVEMENTS, achProgress, owns, canBuy, buy, equip, unlockById, homeSpot, parkOwnCar, repaintOwnCar, giveLoadout, playerLook,
} from '../sim/progress.js';
import { createNotify, money } from './notify.js';
import { ZONES } from '../sim/map.js';

const LIFE_HOLD = 9;   // seconds the summary card waits for a tap before the next life starts by itself

export function createProgressUI({ world, input, audio, hud, view, canvas, isTouch, cityMap, openMap }, doc = document) {
  const $ = (id) => doc.getElementById(id);
  const store = (() => { try { return globalThis.localStorage; } catch { return null; } })();
  const prog = loadSave(store);
  const note = createNotify(doc, audio);
  let tr = null, started = false, paused = false, page = 'main', beachStart = false, lifeHold = 0, lastYaw = null, lastPitch = 0;
  const S = prog.settings;
  audio.setVolume?.(S.sfx, S.music);
  // driving help (Easy / Normal / Pro): kept apart from the save; Easy by default on touch (sim/vehicle.js PRESETS)
  const HANDLING = ['easy', 'normal', 'pro'];
  const handlingLabel = { easy: ['Easy', 'קל'], normal: ['Normal', 'רגיל'], pro: ['Pro', 'מקצועי'] };
  try { const h = store && store.getItem('tlv-handling'); if (HANDLING.includes(h)) input.state.handling = h; } catch { /* private mode */ }
  const handlingNow = () => input.state.handling || (isTouch ? 'easy' : 'normal');

  // only a started game is saved: a page left on the start screen must not overwrite the save
  const save = () => { if (!started) return; prog.money = world.money; writeSave(store, prog); };

  // ---------------- the start screen: CONTINUE or PLAY, New game, where to start ----------------
  const playBtn = $('play');
  const card = $('start') && $('start').querySelector('.card');
  const info = doc.createElement('div'); info.id = 'saveinfo';
  const newBtn = doc.createElement('button'); newBtn.id = 'newgame'; newBtn.className = 'small';
  const whereBtn = doc.createElement('button'); whereBtn.id = 'startwhere'; whereBtn.className = 'small';
  if (playBtn) { playBtn.before(info); playBtn.after(newBtn); newBtn.after(whereBtn); }
  let newArmed = 0;
  const starts = () => UNLOCKS.filter((u) => u.cat === 'start' && owns(prog, u.id));
  function drawStart() {
    const cont = hasProgress(prog);
    const r = rankInfo(prog.xp);
    info.hidden = !cont;
    if (cont) info.innerHTML = `<b>★ ${t(r.en, r.he)}</b> · ${money(prog.money)} · 🏆 ${Object.keys(prog.ach).length}/${ACHIEVEMENTS.length}`;
    if (playBtn && !playBtn.disabled) playBtn.textContent = cont ? t('▶ CONTINUE', 'המשך ◀') : t('PLAY', 'שחק');
    newBtn.hidden = !cont;
    newBtn.textContent = newArmed > performance.now() ? t('Delete progress and start over? Tap again', 'למחוק הכל ולהתחיל מחדש? לחץ שוב') : t('New game', 'משחק חדש');
    newBtn.classList.toggle('danger', newArmed > performance.now());
    const u = unlockById(prog.equip.start);
    whereBtn.textContent = '📍 ' + t('Start from: ', 'מתחילים ב: ') + t(u.en, u.he);
    whereBtn.hidden = starts().length < 2;
  }
  newBtn.addEventListener('click', () => {
    if (newArmed > performance.now()) { newArmed = 0; resetProgress(prog); writeSave(store, prog); drawStart(); playBtn && playBtn.click(); return; }
    newArmed = performance.now() + 4000; drawStart();
    setTimeout(drawStart, 4100);
  });
  whereBtn.addEventListener('click', () => {
    const list = starts(), i = list.findIndex((u) => u.id === prog.equip.start);
    equip(prog, list[(i + 1) % list.length].id);
    writeSave(store, prog); drawStart();
  });
  // the beach button (israelhud.js) puts you on the sand before it presses PLAY: then we don't move you
  doc.addEventListener('click', (e) => { if (e.target && e.target.id === 'beach') beachStart = true; }, true);
  playBtn && playBtn.addEventListener('click', () => {
    if (started) return;
    started = true;
    startGame(world, prog, { beach: beachStart });
    tr = createTracker(world);
    save();
  });

  // ---------------- pause: Esc, the ❚❚ button, leaving the page ----------------
  const pauseBtn = doc.createElement('button');
  pauseBtn.id = 'b-pause'; pauseBtn.textContent = '❚❚'; pauseBtn.title = 'Pause (Esc)';
  $('hud').appendChild(pauseBtn);
  pauseBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); if (started) pause(); });
  addEventListener('keydown', (e) => {
    if (!started) return;
    if (note.lifeOpen && (e.code === 'Space' || e.code === 'Enter' || e.code === 'KeyF')) { endLifeCard(); return; }
    if (e.code !== 'Escape' || e.repeat) return;
    if (cityMap && cityMap.isOpen) return;
    if (!paused) pause();
    else if (page !== 'main') show('main');
    else resume();
  });
  // Esc with a captured mouse only releases the mouse (the page never sees the key): that pauses too
  doc.addEventListener('pointerlockchange', () => {
    if (started && !isTouch && !doc.pointerLockElement && !paused && !(cityMap && cityMap.isOpen)) pause();
  });
  doc.addEventListener('visibilitychange', () => { if (doc.hidden && started) { if (!paused) pause(); save(); } });
  addEventListener('pagehide', save);

  const menu = doc.createElement('div');
  menu.id = 'pmenu'; menu.hidden = true;
  menu.innerHTML = '<div class="pm-panel"><div class="pm-head"><button class="pm-back" aria-label="back">‹</button><h2></h2><button class="pm-x" aria-label="close">✕</button></div><div class="pm-body"></div></div>';
  doc.body.appendChild(menu);
  const panel = menu.querySelector('.pm-panel'), head = menu.querySelector('h2'), body = menu.querySelector('.pm-body');
  menu.querySelector('.pm-x').addEventListener('click', () => resume());
  menu.querySelector('.pm-back').addEventListener('click', () => (page === 'main' ? resume() : show('main')));
  // taps on the dark area around the panel close the menu (not on the wardrobe, where you look at yourself)
  menu.addEventListener('pointerdown', (e) => { if (e.target === menu && page !== 'wardrobe') resume(); });

  function pause() {
    if (paused || !started) return;
    paused = true;
    if (doc.pointerLockElement) doc.exitPointerLock?.();
    save();
    show('main');
    menu.hidden = false;
  }
  function resume() {
    if (!paused) return;
    paused = false;
    menu.hidden = true;
    input.reset();
    lastYaw = null;
    if (!isTouch) { try { const r = canvas.requestPointerLock?.(); r && r.catch && r.catch(() => {}); } catch { /* not allowed right now */ } }
  }

  // ---------------- the pages ----------------
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const rankName = (i) => t(RANKS[i].en, RANKS[i].he);
  function show(p) {
    page = p;
    panel.className = 'pm-panel' + (p === 'wardrobe' ? ' side' : '');
    panel.dir = t('ltr', 'rtl');
    menu.querySelector('.pm-back').style.visibility = p === 'main' ? 'hidden' : 'visible';
    menu.classList.toggle('see', p === 'wardrobe');
    const draw = PAGES[p];
    head.textContent = draw.title();
    body.innerHTML = draw.html();
    body.scrollTop = 0;
    draw.wire && draw.wire();
  }
  const btn = (act, label, cls = '') => `<button class="pm-btn ${cls}" data-act="${act}">${label}</button>`;
  const on = (sel, f) => body.querySelectorAll(sel).forEach((el) => el.addEventListener('click', (e) => f(el, e)));

  const PAGES = {
    main: {
      title: () => t('PAUSED', 'הפסקה'),
      html: () => {
        const r = rankInfo(prog.xp);
        const next = r.next ? `${Math.round(prog.xp).toLocaleString('en-US')} / ${r.next.toLocaleString('en-US')} XP` : t('Top rank!', 'הדרגה הכי גבוהה!');
        return `<div class="pm-rank"><div><small>${t('Rank', 'דרגה')} ${r.i + 1}/${RANKS.length}</small><b>★ ${t(r.en, r.he)}</b></div><div class="pm-money">${money(world.money)}</div>
          <div class="pm-xp"><div style="width:${Math.round(r.frac * 100)}%"></div></div><small class="pm-next">${next}</small></div>
          <div class="pm-grid">
          ${btn('resume', t('▶ Resume', 'המשך ◀'), 'big go')}
          ${cityMap ? btn('map', t('🗺 City map', '🗺 מפת העיר')) : ''}
          ${world.player.inVehicle ? btn('radio', t('📻 Next station', '📻 תחנה הבאה')) + btn('cam', t('🎥 Camera', '🎥 מצלמה')) : ''}
          ${btn('shop', t('🛒 Shop', '🛒 חנות'))}
          ${btn('wardrobe', t('👕 Wardrobe', '👕 ארון בגדים'))}
          ${btn('ach', t(`🏆 Achievements ${Object.keys(prog.ach).length}/${ACHIEVEMENTS.length}`, `🏆 הישגים ${Object.keys(prog.ach).length}/${ACHIEVEMENTS.length}`))}
          ${btn('stats', t('📊 Stats', '📊 סטטיסטיקה'))}
          ${btn('settings', t('⚙ Settings', '⚙ הגדרות'))}
          ${btn('help', t('🎮 Controls', '🎮 מקשים'))}
          ${btn('newgame', t('New game', 'משחק חדש'), 'quiet')}
          </div><p class="pm-note">${t('Your game saves by itself.', 'המשחק נשמר לבד.')}</p>`;
      },
      wire: () => on('.pm-btn', (el) => {
        const a = el.dataset.act;
        if (a === 'resume') resume();
        else if (a === 'radio') { resume(); hud.toast(audio.nextStation(), 2.2); }
        else if (a === 'cam') { input.state.camMode = ((input.state.camMode || 0) + 1) % 3; resume(); }
        else if (a === 'map') { resume(); openMap && openMap(); }
        else show(a);
      }),
    },
    shop: {
      title: () => t('SHOP', 'חנות'),
      html: () => `<p class="pm-note">${t('You have', 'יש לך')} <b class="cash">${money(world.money)}</b>. ${t('Earn more with challenges, jobs and mess. Some things need a higher rank.', 'מרוויחים עוד מאתגרים, עבודות ובלגן. חלק מהדברים דורשים דרגה גבוהה יותר.')}</p>
        ${section(t('Where a new life starts', 'איפה מתחילים חיים חדשים'), ['start'])}
        ${section(t('Start with…', 'להתחיל עם…'), ['loadout'])}
        ${section(t('Home and car', 'בית ואוטו'), ['home', 'car', 'perk'])}
        ${section(t('Your car’s colour', 'הצבע של האוטו שלך'), ['paint'], true)}`,
      wire: wireItems,
    },
    wardrobe: {
      title: () => t('WARDROBE', 'ארון בגדים'),
      html: () => `<p class="pm-note">${t('Just for looks. You can see yourself behind this panel.', 'רק בשביל הסטייל. רואים אותך מאחורי החלון.')} <b class="cash">${money(world.money)}</b></p>
        ${section(t('Shirt', 'חולצה'), ['shirt'], true)}${section(t('Hat', 'כובע'), ['hat'])}${section(t('Sunglasses', 'משקפי שמש'), ['glasses'])}`,
      wire: wireItems,
    },
    ach: {
      title: () => t('ACHIEVEMENTS', 'הישגים'),
      html: () => `<p class="pm-note">${Object.keys(prog.ach).length}/${ACHIEVEMENTS.length} · ${t('each one gives 150 XP', 'כל אחד נותן 150 נקודות')}</p><div class="pm-list">` + ACHIEVEMENTS.map((a) => {
        const got = !!prog.ach[a.id], pr = achProgress(a, prog);
        const bar = !got && pr ? `<div class="pm-pr"><div style="width:${Math.round((pr.have / pr.goal) * 100)}%"></div><span>${pr.have}/${pr.goal}</span></div>` : '';
        return `<div class="pm-ach ${got ? 'got' : ''}"><span class="ic">${got ? '🏆' : '🔒'}</span><div><b>${esc(t(a.en, a.he))}</b><small>${esc(t(a.den, a.dhe))}</small>${bar}</div></div>`;
      }).join('') + '</div>',
    },
    stats: {
      title: () => t('STATS', 'סטטיסטיקה'),
      html: () => {
        const s = prog.stats, n = (v) => Math.round(v || 0).toLocaleString('en-US');
        const hm = (sec) => { sec = Math.round(sec || 0); const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60); return h ? `${h}h ${m}m` : `${m}m`; };
        const rows = [
          [t('Time played', 'זמן משחק'), hm(s.time)], [t('Rank', 'דרגה'), rankName(rankInfo(prog.xp).i)], [t('XP', 'נקודות ניסיון'), n(prog.xp)],
          [t('Money earned', 'כסף שהרווחת'), money(s.earned)], [t('Most money at once', 'הכי הרבה כסף בבת אחת'), money(s.richest)],
          [t('Driven', 'נסעת'), ((s.drove || 0) / 1000).toFixed(1) + ' km'], [t('On foot', 'ברגל'), ((s.walked || 0) / 1000).toFixed(1) + ' km'],
          [t('People knocked down', 'אנשים שהפלת'), n(s.kills)], [t('Cars wrecked', 'מכוניות שריסקת'), n(s.wrecks)], [t('Police taken down', 'שוטרים שהפלת'), n(s.cops)],
          [t('Challenges done', 'אתגרים שהושלמו'), n(s.missions)], [t('Job shifts', 'משמרות עבודה'), n(s.jobs)],
          [t('Escapes', 'בריחות מהמשטרה'), n(s.escapes)], [t('Most stars', 'הכי הרבה כוכבים'), '★'.repeat(s.bestStars || 0) || '–'],
          [t('Best chaos (one life)', 'שיא בלגן (בחיים אחד)'), n(s.bestChaos)], [t('Best combo', 'קומבו הכי טוב'), 'x' + (s.bestCombo || 1)],
          [t('Longest jump', 'הקפיצה הכי ארוכה'), (s.bestAir || 0).toFixed(1) + 's'], [t('Falafels eaten', 'פלאפלים שאכלת'), n(s.falafel)],
          [t('Neighbourhoods seen', 'שכונות שביקרת'), `${Object.keys(s.zones || {}).length}/${Object.keys(ZONES).length}`],
          [t('Times down', 'פעמים שחטפת'), n(s.deaths)], [t('Times arrested', 'פעמים שנעצרת'), n(s.arrests)],
        ];
        return `<div class="pm-stats">${rows.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('')}</div>`;
      },
    },
    settings: {
      title: () => t('SETTINGS', 'הגדרות'),
      html: () => {
        const slider = (id, label, v, min, max, stp) => `<label class="pm-slider"><span>${label}</span><input type="range" id="${id}" min="${min}" max="${max}" step="${stp}" value="${v}"><b id="${id}-v"></b></label>`;
        const gfx = $('gfx');
        return slider('set-sfx', t('Sound effects', 'אפקטים קוליים'), S.sfx, 0, 1, 0.05)
          + slider('set-music', t('Radio / music', 'רדיו / מוזיקה'), S.music, 0, 1, 0.05)
          + slider('set-sens', t('Camera speed', 'מהירות מצלמה'), S.sens, 0.3, 3, 0.1)
          + `<div class="pm-grid two">${btn('invert', (S.invert ? '✓ ' : '') + t('Invert up/down look', 'הפוך מבט למעלה/למטה'), S.invert ? 'onn' : '')}
          ${btn('mute', audio.muted ? t('🔇 Sound is off', '🔇 הקול כבוי') : t('🔊 Sound is on', '🔊 הקול פועל'))}
          ${gfx ? btn('gfx', '🖥 ' + esc(gfx.textContent)) : ''}
          ${btn('lang', t('🌐 Language: English', '🌐 שפה: עברית'))}
          ${btn('handling', t('🚗 Steering help: ', '🚗 עזרה בהיגוי: ') + t(...handlingLabel[handlingNow()]))}</div>`;
      },
      wire: () => {
        const bind = (id, key, fmt) => {
          const el = $(id), out = $(id + '-v');
          const upd = () => { S[key] = Number(el.value); out.textContent = fmt(S[key]); audio.setVolume?.(S.sfx, S.music); };
          el.addEventListener('input', upd); el.addEventListener('change', () => writeSave(store, prog)); upd();
        };
        const pct = (v) => Math.round(v * 100) + '%';
        bind('set-sfx', 'sfx', pct); bind('set-music', 'music', pct); bind('set-sens', 'sens', (v) => v.toFixed(1) + '×');
        on('.pm-btn', (el) => {
          const a = el.dataset.act;
          if (a === 'invert') S.invert = !S.invert;
          else if (a === 'mute') audio.toggleMute();
          else if (a === 'gfx') $('gfx').click();
          else if (a === 'lang') toggleLang(doc);
          else if (a === 'handling') {
            input.state.handling = HANDLING[(HANDLING.indexOf(handlingNow()) + 1) % HANDLING.length];
            try { store && store.setItem('tlv-handling', input.state.handling); } catch { /* private mode */ }
          }
          writeSave(store, prog);
          show('settings');
        });
      },
    },
    help: {
      title: () => t('CONTROLS', 'מקשים'),
      html: () => {
        const src = $(isTouch ? 'taps' : 'keys');
        return `<div class="controls pm-help">${src ? src.innerHTML : ''}</div>
          <p class="pm-note">${t('Esc or the ❚❚ button: pause menu (shop, wardrobe, achievements).', 'Esc או כפתור ❚❚: תפריט (חנות, ארון בגדים, הישגים).')}</p>`;
      },
    },
    newgame: {
      title: () => t('NEW GAME', 'משחק חדש'),
      html: () => `<p class="pm-warn">${t('This deletes your rank, money, unlocks, clothes, stats and achievements. Settings stay.', 'זה מוחק את הדרגה, הכסף, מה שקנית, הבגדים, הסטטיסטיקה וההישגים. ההגדרות נשארות.')}</p>
        <div class="pm-grid two">${btn('no', t('Keep my game', 'לא, תשאיר'), 'go')}${btn('yes', t('Delete and start over', 'למחוק ולהתחיל מחדש'), 'danger')}</div>`,
      wire: () => on('.pm-btn', (el) => {
        if (el.dataset.act === 'no') return show('main');
        resetProgress(prog);
        prog.started = true;
        world.money = prog.money;
        world.safeHouse = null;
        world.vehicles = world.vehicles.filter((v) => !v.mine || v === world.player.inVehicle);
        Object.assign(world.player.weapons, { bat: false, pistol: 0 });
        world.player.weapon = 'fist';
        tr = createTracker(world);
        save();
        hud.toast(t('New game. Welcome to Tel Aviv!', 'משחק חדש. ברוך הבא לתל אביב!'), 2.5);
        resume();
      }),
    },
  };

  // a list of shop items in some categories; swatches for colours
  function section(title, cats, swatch = false) {
    const items = UNLOCKS.filter((u) => cats.includes(u.cat) && !(u.cat === 'start' && u.id === 'start-home' && !owns(prog, 'home')) && !(u.cat === 'hat' && u.rank > rankInfo(prog.xp).i + 3));
    return `<h3>${title}</h3><div class="pm-list">` + items.map((u) => {
      const own = owns(prog, u.id), cb = canBuy(prog, u.id, world.money);
      const slot = ['start', 'paint', 'shirt', 'hat', 'glasses'].includes(u.cat);
      const inUse = slot && prog.equip[u.cat] === u.id;
      let b;
      if (own && inUse) b = `<button class="pm-buy used" disabled>✓ ${t('In use', 'בשימוש')}</button>`;
      else if (own && slot) b = `<button class="pm-buy use" data-id="${u.id}" data-do="use">${t('Use', 'בחר')}</button>`;
      else if (own) b = `<button class="pm-buy used" disabled>✓ ${t('Yours', 'שלך')}</button>`;
      else if (cb.why === 'rank') b = `<button class="pm-buy lock" disabled>🔒 ${t('Rank', 'דרגה')} ${u.rank + 1}<small>${esc(rankName(u.rank))}</small></button>`;
      else if (cb.why === 'needs') b = `<button class="pm-buy lock" disabled>🔒 ${esc(t('Needs: ', 'צריך: ') + t(unlockById(u.needs).en, unlockById(u.needs).he))}</button>`;
      else b = `<button class="pm-buy ${cb.ok ? 'can' : 'poor'}" data-id="${u.id}" data-do="buy">${money(u.price)}</button>`;
      const sw = swatch && typeof u.value === 'number' ? `<span class="sw" style="background:#${u.value.toString(16).padStart(6, '0')}"></span>` : '';
      const d = u.den ? `<small>${esc(t(u.den, u.dhe))}</small>` : '';
      return `<div class="pm-item ${inUse ? 'inuse' : ''}">${sw}<div class="nm"><b>${esc(t(u.en, u.he))}</b>${d}</div>${b}</div>`;
    }).join('') + '</div>';
  }
  function wireItems() {
    on('.pm-buy[data-id]', (el) => {
      const id = el.dataset.id, u = unlockById(id);
      if (el.dataset.do === 'use') { equip(prog, id); after(u, false); return; }
      if (!buy(prog, world, id)) { note.sounds.no(); el.classList.add('shake'); setTimeout(() => el.classList.remove('shake'), 400); hud.toast(t('Not enough money', 'אין מספיק כסף'), 1.5); return; }
      note.sounds.coin();
      after(u, true);
    });
  }
  // what a purchase or a change does right away
  function after(u, bought) {
    const p = world.player;
    if (u.cat === 'home') world.safeHouse = homeSpot(world.map);
    if (u.cat === 'car' && bought) { const v = parkOwnCar(world, prog, { x: p.x, z: p.z, dir: p.yaw }); if (v) hud.toast(t('Your car is parked right by you', 'האוטו שלך חונה ממש לידך'), 2.5); }
    if (u.cat === 'paint') repaintOwnCar(world, prog);
    if (u.cat === 'loadout' && bought && !p.dead) giveLoadout(world, prog);
    p.look = playerLook(prog);
    if (tr) handle(track(prog, tr, world, [], 0));
    save();
    show(page);
  }

  // ---------------- every frame ----------------
  function endLifeCard() { lifeHold = 0; note.hideLife(); }
  function handle(notes) {
    for (const q of notes) {
      if (q.type === 'xp') note.xp(q.n);
      else if (q.type === 'rank') note.rankUp(q);
      else if (q.type === 'ach') note.achievement(q);
      else if (q.type === 'save') save();
      else if (q.type === 'dead') { lifeHold = LIFE_HOLD; note.lifeCard(q.why, q.summary, endLifeCard); }
      else if (q.type === 'respawn') { endLifeCard(); if (q.home) setTimeout(() => hud.toast(t('You wake up at home on Shenkin.', 'התעוררת בבית בשינקין.'), 2.5), 1800); }
      else if (q.type === 'home') hud.toast(q.cleared ? t('🏠 Home! The police lost you.', '🏠 הביתה! המשטרה איבדה אותך.') : t('🏠 Home sweet home', '🏠 בית חם'), 2.5);
      else if (q.type === 'zone') { const z = ZONES[q.zone]; if (z) hud.toast(t('New area: ', 'אזור חדש: ') + t(z[0], z[1]) + ` (${Object.keys(prog.stats.zones).length}/${Object.keys(ZONES).length})`, 2); }
    }
  }
  function tick(events, frameDt) {
    if (!started || !tr) return;
    handle(track(prog, tr, world, events, frameDt));
    if (lifeHold > 0) { lifeHold -= frameDt; holdRespawn(world, lifeHold > 0); if (lifeHold <= 0) note.hideLife(); }
    note.update(prog.xp);
  }
  // camera speed and invert: scale how far the look moved since the last frame
  function look(st) {
    if (lastYaw === null) { lastYaw = st.camYaw; lastPitch = st.camPitch; return; }
    const s = S.sens, dy = st.camYaw - lastYaw, dp = st.camPitch - lastPitch;
    if (s !== 1 && Math.abs(dy) < 1.5) st.camYaw = lastYaw + dy * s;
    if (dp !== 0 && (s !== 1 || S.invert)) st.camPitch = Math.max(-0.35, Math.min(0.75, lastPitch + dp * s * (S.invert ? -1 : 1)));
  }
  function lookDone(st) { lastYaw = st.camYaw; lastPitch = st.camPitch; }
  // while paused: nothing moves; the wardrobe turns the camera round to show you from the front
  let spin = 0;
  function idle(frameDt) {
    note.update(prog.xp);
    if (page !== 'wardrobe') return;
    spin += frameDt * 0.5;
    view.draw(world, world.camYaw + Math.PI + Math.sin(spin) * 0.6, 0.05, { pitch: 0.05, zoom: 0.6, cam: 0 });
  }

  onLang(() => { drawStart(); if (paused) show(page); });
  function ready() { drawStart(); }
  return { ready, tick, idle, look, lookDone, pause, resume, save, prog, get paused() { return paused; }, get page() { return page; }, show };
}
