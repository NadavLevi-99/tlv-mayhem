// The game's structure around the sandbox: the save (localStorage), Continue / New game on the start screen,
// the pause menu (Esc, the ❚❚ button) with the map, the shop, the wardrobe, achievements, stats and settings,
// and the summary card at the end of a life. The rules live in sim/progress.js; this file only shows them.
import { t, toggleLang, onLang, isHe } from '../lang.js';
import {
  loadSave, writeSave, hasProgress, startGame, createTracker, track, holdRespawn, resetProgress, rankInfo, RANKS,
  UNLOCKS, ACHIEVEMENTS, achProgress, owns, canBuy, buy, equip, unlockById, homeSpot, parkOwnCar, repaintOwnCar, giveLoadout, playerLook,
} from '../sim/progress.js';
import { createNotify, money } from './notify.js';
import { chaseMusicOn, setChaseMusic } from '../chasemusic.js';
import { ZONES } from '../sim/map.js';
import { refreshHomes } from '../sim/progress.js';
import { createHeistUI } from './heistui.js';
import {
  CHARS, charOf, charUnlocked, pickChar, hzOf, careerTier, UPGRADES, upgradeState, buyUpgrade, level, FLATS, flatState, buyFlat, applyGear,
  carModels, pickCarModel, LUX, LUX_COLORS,
} from '../sim/economy.js';
import { goalsNow, careerOf, TIERS, tierName, GOALS } from '../sim/career.js';
import { WANTED, startCarJob, cancelCarJob, carName } from '../sim/heist.js';

const LIFE_HOLD = 9;   // seconds the summary card waits for a tap before the next life starts by itself

export function createProgressUI({ world, input, audio, hud, view, canvas, isTouch, cityMap, openMap }, doc = document) {
  const $ = (id) => doc.getElementById(id);
  const store = (() => { try { return globalThis.localStorage; } catch { return null; } })();
  const prog = loadSave(store);
  const note = createNotify(doc, audio);
  const heistUI = createHeistUI({ world, hud, prog });   // goal line, hot cash, the bag, the car list messages (ui/heistui.js)
  let tr = null, started = false, paused = false, page = 'main', beachStart = false, lifeHold = 0, lastYaw = null, lastPitch = 0;
  const S = prog.settings;
  audio.setVolume?.(S.sfx, S.music);
  // field of view (settings; kept apart from the save like the steering help)
  try { S.fov = Number(store && store.getItem('tlv-fov')) || 64; } catch { S.fov = 64; }
  view.setBaseFov?.(S.fov);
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
  const charBtn = doc.createElement('button'); charBtn.id = 'startchar'; charBtn.className = 'small';
  if (playBtn) { playBtn.before(info); playBtn.before(charBtn); playBtn.after(newBtn); newBtn.after(whereBtn); }
  // who you play: tap to go through the characters you have (sim/economy.js CHARS)
  charBtn.addEventListener('click', () => {
    const list = CHARS.filter((c) => charUnlocked(prog, c.key)), i = list.findIndex((c) => c.key === hzOf(prog).char);
    pickChar(prog, list[(i + 1) % list.length].key);
    writeSave(store, prog); drawStart();
  });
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
    const c = charOf(hzOf(prog).char);
    charBtn.innerHTML = `🎭 ${t('Playing as: ', 'משחק בתור: ')}<b>${t(c.name, c.he)}</b><br><small>${t(c.pen, c.phe)} · ${t('tap to change', 'הקש להחלפה')}</small>`;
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
          ${btn('career', t('🎯 Goals & car list', '🎯 מטרות ורשימת מכוניות'))}
          ${btn('shop', t('🛒 Shop & upgrades', '🛒 חנות ושדרוגים'))}
          ${btn('chars', t('🎭 Character', '🎭 דמות'))}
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
      html: () => `<p class="pm-note">${t('You have', 'יש לך')} <b class="cash">${money(world.money)}</b>. ${t('Rob shops and deliver cars from the list to earn more.', 'שודדים חנויות ומוסרים מכוניות מהרשימה כדי להרוויח עוד.')}</p>
        ${upgradeList()}
        ${flatList()}
        ${section(t('Start with…', 'להתחיל עם…'), ['loadout'])}
        ${section(t('Your own car', 'האוטו שלך'), ['car'])}${carModelList()}
        ${section(t('Your car’s colour', 'הצבע של האוטו שלך'), ['paint'], true)}
        ${section(t('Where a new life starts', 'איפה מתחילים חיים חדשים'), ['start'])}`,
      wire: () => { wireItems(); wireHz(); },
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
          [t('Escapes', 'בריחות מהמשטרה'), n(s.escapes)], [t('Police cars wrecked', 'ניידות שהפלת'), n(s.copTakedowns)], [t('Biggest chase bounty', 'הפרס הכי גדול במרדף'), '₪' + n(s.bestBounty)], [t('Most stars', 'הכי הרבה כוכבים'), '★'.repeat(s.bestStars || 0) || '–'],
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
          + slider('set-fov', t('Field of view', 'שדה ראייה'), S.fov || 64, 50, 90, 1)
          + `<div class="pm-grid two">${btn('invert', (S.invert ? '✓ ' : '') + t('Invert up/down look', 'הפוך מבט למעלה/למטה'), S.invert ? 'onn' : '')}
          ${btn('mute', audio.muted ? t('🔇 Sound is off', '🔇 הקול כבוי') : t('🔊 Sound is on', '🔊 הקול פועל'))}
          ${gfx ? btn('gfx', '🖥 ' + esc(gfx.textContent)) : ''}
          ${btn('lang', t('🌐 Language: English', '🌐 שפה: עברית'))}
          ${btn('handling', t('🚗 Steering help: ', '🚗 עזרה בהיגוי: ') + t(...handlingLabel[handlingNow()]))}
          ${btn('chasemusic', chaseMusicOn(store) ? t('🎵 Chase music: on', '🎵 מוזיקת מרדף: פועלת') : t('🎵 Chase music: off', '🎵 מוזיקת מרדף: כבויה'), chaseMusicOn(store) ? 'onn' : '')}</div>`;
      },
      wire: () => {
        const bind = (id, key, fmt) => {
          const el = $(id), out = $(id + '-v');
          const upd = () => { S[key] = Number(el.value); out.textContent = fmt(S[key]); audio.setVolume?.(S.sfx, S.music); };
          el.addEventListener('input', upd); el.addEventListener('change', () => writeSave(store, prog)); upd();
        };
        const pct = (v) => Math.round(v * 100) + '%';
        bind('set-sfx', 'sfx', pct); bind('set-music', 'music', pct); bind('set-sens', 'sens', (v) => v.toFixed(1) + '×');
        bind('set-fov', 'fov', (v) => { view.setBaseFov?.(v); try { store && store.setItem('tlv-fov', String(v)); } catch { /* private mode */ } return v + '°'; });
        on('.pm-btn', (el) => {
          const a = el.dataset.act;
          if (a === 'invert') S.invert = !S.invert;
          else if (a === 'mute') audio.toggleMute();
          else if (a === 'gfx') $('gfx').click();
          else if (a === 'lang') toggleLang(doc);
          else if (a === 'chasemusic') setChaseMusic(!chaseMusicOn(store), store);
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
    career: {
      title: () => t('WANTED', 'מבוקש'),
      html: () => {
        const c = careerOf(prog), tier = c.tier, top = tier >= GOALS.length;
        const goals = goalsNow(prog).map((g) => {
          const n = g.need >= 1000 ? `${money(g.have)} / ${money(g.need)}` : `${g.have} / ${g.need}`;
          return `<div class="hz-goal ${g.done ? 'done' : ''}"><span class="ic">${g.done ? '✅' : '🎯'}</span><div><b>${esc(t(g.def.en, g.def.he))}</b><small>${n} · ${t('pays', 'משלם')} ${money(g.def.money)} + ${g.def.xp} XP</small>
            <div class="pm-pr"><div style="width:${Math.round(Math.min(1, g.have / g.need) * 100)}%"></div></div></div></div>`;
        }).join('');
        const board = WANTED.map((w) => {
          const got = !!hzOf(prog).board[w.id], open = w.tier <= tier, now = world.carJob && world.carJob.id === w.id;
          const b = got ? `<button class="pm-buy used" disabled>✓ ${t('Delivered', 'נמסר')}</button>`
            : !open ? `<button class="pm-buy lock" disabled>🔒 ${t('Level', 'שלב')} ${w.tier + 1}</button>`
              : now ? `<button class="pm-buy poor" data-car="cancel">${t('Drop it', 'לוותר')}</button>`
                : `<button class="pm-buy can" data-car="${w.id}">${t('Take job', 'לקחת')}</button>`;
          return `<div class="pm-item ${now ? 'inuse' : ''}"><span class="sw" style="background:#${LUX_COLORS[w.color][0].toString(16).padStart(6, '0')}"></span><div class="nm"><b>${esc(carName(w, isHe()))}</b><small>${esc(t(w.en, w.he))} · ${money(w.pay)}</small></div>${b}</div>`;
        }).join('');
        return `<div class="hz-poster"><h4>${t('WANTED', 'מבוקש')}</h4><b>${esc(t(charOf(hzOf(prog).char).name, charOf(hzOf(prog).char).he))}</b>
          <small>${t('Career level', 'שלב בקריירה')} ${Math.min(tier + 1, TIERS.length)}/${TIERS.length}: ${esc(tierName(prog, isHe()))} · ★ ${esc(t(rankInfo(prog.xp).en, rankInfo(prog.xp).he))}</small></div>
          ${top ? `<p class="pm-note">${t('All goals done. You run this city.', 'כל המטרות הושלמו. העיר שלך.')}</p>` : `<h3>${t('Goals now', 'המטרות עכשיו')}</h3>${goals}`}
          <p class="pm-note">${t('Finish all three to reach the next level: bigger shops to rob, more cars on the list, more upgrades.', 'מסיימים את שלושתן ועולים שלב: חנויות גדולות יותר, עוד מכוניות ברשימה, עוד שדרוגים.')}</p>
          <h3>${t('Most wanted cars', 'רשימת המכוניות המבוקשות')} (${Object.keys(hzOf(prog).board).length}/${WANTED.length})</h3><div class="pm-list">${board}</div>`;
      },
      wire: () => on('[data-car]', (el) => {
        if (el.dataset.car === 'cancel') cancelCarJob(world);
        else { cancelCarJob(world); const w = WANTED.find((q) => q.id === el.dataset.car); if (w && startCarJob(world, w)) { const e = world.events[world.events.length - 1]; heistUI.message(t(`The ${carName(w, false)} at ${w.en}. Drop it at the garage. ${money(w.pay)}.`, `ה${carName(w, true)} ב${w.he}. תשאיר במוסך. ${money(w.pay)}.`), t('Uncle Shuki', 'הדוד שוקי')); void e; } }
        show('career');
      }),
    },
    chars: {
      title: () => t('CHARACTER', 'דמות'),
      html: () => `<p class="pm-note">${t('Who do you play? Each one has a small perk.', 'את מי משחקים? לכל אחד יתרון קטן.')}</p><div class="hz-chars">` + CHARS.map((c) => {
        const on = hzOf(prog).char === c.key, open = charUnlocked(prog, c.key), L = c.look;
        const sw = [L.top, L.pants, L.skin, L.hair].map((v) => `<span style="background:#${v.toString(16).padStart(6, '0')}"></span>`).join('');
        return `<button class="hz-char ${on ? 'on' : ''} ${open ? '' : 'lock'}" data-char="${c.key}"><div class="sw">${sw}</div><b>${esc(t(c.name, c.he))}</b><small>${esc(t(c.den, c.dhe))}</small>
          <em>${open ? (on ? '✓ ' : '★ ') + esc(t(c.pen, c.phe)) : '🔒 ' + t('Career level ', 'שלב בקריירה ') + (c.tier + 1)}</em></button>`;
      }).join('') + '</div>',
      wire: () => on('[data-char]', (el) => {
        if (!pickChar(prog, el.dataset.char)) { note.sounds.no(); return; }
        note.sounds.coin();
        applyGear(world, prog); world.player.look = playerLook(prog);
        heistUI.shout(true);
        save(); show('chars');
      }),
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
        world.hotCash = 0; world.carJob = null;
        applyGear(world, prog); refreshHomes(world, prog); world.player.look = playerLook(prog);
        tr = createTracker(world);
        save();
        hud.toast(t('New game. Welcome to Tel Aviv!', 'משחק חדש. ברוך הבא לתל אביב!'), 2.5);
        resume();
      }),
    },
  };

  // the short upgrade list (sim/economy.js): one row each, a level, one big button
  const lockBtn = (tier) => `<button class="pm-buy lock" disabled>🔒 ${t('Career level', 'שלב בקריירה')} ${tier + 1}</button>`;
  function upgradeList() {
    return `<h3>${t('Upgrades', 'שדרוגים')}</h3><div class="pm-list">` + UPGRADES.map((u) => {
      const l = level(prog, u.id), s = upgradeState(prog, u.id, world.money), max = u.price.length;
      const pips = max > 1 ? ' ' + '●'.repeat(l) + '○'.repeat(max - l) : '';
      const b = s.why === 'max' ? `<button class="pm-buy used" disabled>✓ ${max > 1 ? 'MAX' : t('Yours', 'שלך')}</button>` : s.why === 'tier' ? lockBtn(s.tier)
        : `<button class="pm-buy ${s.ok ? 'can' : 'poor'}" data-up="${u.id}">${money(s.price)}</button>`;
      return `<div class="pm-item ${l ? 'inuse' : ''}"><div class="nm"><b>${esc(t(u.en, u.he))}${pips}</b><small>${esc(t(u.den, u.dhe))}</small></div>${b}</div>`;
    }).join('') + '</div>';
  }
  function flatList() {
    const home = unlockById('home');
    const rows = [[home.id, t(home.en, home.he), home.price, owns(prog, 'home') ? 'owned' : canBuy(prog, 'home', world.money).why === 'rank' ? 'rank' : 'ok', 'unlock']]
      .concat(FLATS.map((f) => { const s = flatState(prog, f.id, world.money); return [f.id, t(f.en, f.he), f.price, s.why === 'owned' ? 'owned' : s.why === 'tier' ? 'tier' + f.tier : 'ok', 'flat']; }));
    return `<h3>${t('Places to live (wake up here, lose the police here)', 'דירות (מתעוררים פה, נעלמים מהמשטרה פה)')}</h3><div class="pm-list">` + rows.map(([id, name, price, st, kind]) => {
      const b = st === 'owned' ? `<button class="pm-buy used" disabled>✓ ${t('Yours', 'שלך')}</button>` : st === 'rank' ? `<button class="pm-buy lock" disabled>🔒 ${t('Rank', 'דרגה')} ${home.rank + 1}</button>`
        : st.startsWith('tier') ? lockBtn(Number(st.slice(4))) : `<button class="pm-buy ${world.money >= price ? 'can' : 'poor'}" data-${kind}="${id}">${money(price)}</button>`;
      return `<div class="pm-item ${st === 'owned' ? 'inuse' : ''}"><div class="nm"><b>🏠 ${esc(name)}</b></div>${b}</div>`;
    }).join('') + '</div>';
  }
  function carModelList() {
    if (!owns(prog, 'car')) return '';
    const models = carModels(prog);
    if (models.length < 2) return `<p class="pm-note">${t('Deliver a fancy car from the list and your own car can be one too.', 'תמסור אוטו יוקרה מהרשימה, והאוטו שלך יכול להיות כזה.')}</p>`;
    return '<div class="pm-list">' + models.map((m) => {
      const on = hzOf(prog).carModel === m, name = m ? t(LUX[m].en, LUX[m].he) : t('Everyday car', 'אוטו רגיל');
      return `<div class="pm-item ${on ? 'inuse' : ''}"><div class="nm"><b>🚗 ${esc(name)}</b></div>${on ? `<button class="pm-buy used" disabled>✓ ${t('In use', 'בשימוש')}</button>` : `<button class="pm-buy use" data-model="${m}">${t('Use', 'בחר')}</button>`}</div>`;
    }).join('') + '</div>';
  }
  function wireHz() {
    const fail = (el) => { note.sounds.no(); el.classList.add('shake'); setTimeout(() => el.classList.remove('shake'), 400); hud.toast(t('Not enough money', 'אין מספיק כסף'), 1.5); };
    const done = () => { note.sounds.coin(); applyGear(world, prog); refreshHomes(world, prog); world.player.look = playerLook(prog); save(); show(page); };
    on('[data-up]', (el) => (buyUpgrade(prog, world, el.dataset.up) ? done() : fail(el)));
    on('[data-flat]', (el) => (buyFlat(prog, world, el.dataset.flat) ? done() : fail(el)));
    on('[data-unlock]', (el) => { if (buy(prog, world, el.dataset.unlock)) { after(unlockById(el.dataset.unlock), true); refreshHomes(world, prog); } else fail(el); });
    on('[data-model]', (el) => { if (pickCarModel(prog, el.dataset.model)) { repaintOwnCar(world, prog); done(); } });
  }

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
    if (u.cat === 'home') refreshHomes(world, prog);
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
      else if (q.type === 'respawn') { endLifeCard(); if (q.home) setTimeout(() => hud.toast(q.flat ? t('You wake up in your flat.', 'התעוררת בדירה שלך.') : t('You wake up at home on Shenkin.', 'התעוררת בבית בשינקין.'), 2.5), 1800); }
      else if (q.type === 'home') hud.toast(q.cleared ? t('🏠 Home! The police lost you.', '🏠 הביתה! המשטרה איבדה אותך.') : t('🏠 Home sweet home', '🏠 בית חם'), 2.5);
      else if (q.type === 'zone') { const z = ZONES[q.zone]; if (z) hud.toast(t('New area: ', 'אזור חדש: ') + t(z[0], z[1]) + ` (${Object.keys(prog.stats.zones).length}/${Object.keys(ZONES).length})`, 2); }
    }
  }
  let mapSeen = -1;
  function tick(events, frameDt) {
    if (!started || !tr) return;
    handle(track(prog, tr, world, events, frameDt));
    heistUI.update(events, frameDt);
    // after hud.js has drawn the minimap this frame, and only when it did (it redraws ~8 times a second; drawing the
    // markers every frame on top of an old map smeared them and cost a canvas redraw per frame)
    queueMicrotask(() => { const md = hud.mapDrawn; if (md === undefined || md !== mapSeen) { mapSeen = md; heistUI.drawMap(input.state.camYaw); } });
    if (lifeHold > 0) { lifeHold -= frameDt; holdRespawn(world, lifeHold > 0); if (lifeHold <= 0) note.hideLife(); }
    note.update(prog.xp);
  }
  // camera speed and invert: scale how far the look moved since the last frame
  function look(st) {
    if (lastYaw === null) { lastYaw = st.camYaw; lastPitch = st.camPitch; return; }
    const s = S.sens, dy = st.camYaw - lastYaw, dp = st.camPitch - lastPitch;
    if (s !== 1 && Math.abs(dy) < 1.5) st.camYaw = lastYaw + dy * s;
    // (the limits: input.js; looking up further is allowed while aiming)
    if (dp !== 0 && (s !== 1 || S.invert)) st.camPitch = Math.max(st.aimHeld || st.aimToggle || st.padAim ? -1.05 : -0.35, Math.min(0.55, lastPitch + dp * s * (S.invert ? -1 : 1)));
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
  return { ready, tick, idle, look, lookDone, pause, resume, save, prog, heist: heistUI, get paused() { return paused; }, get page() { return page; }, show };
}
