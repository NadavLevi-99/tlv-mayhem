// The chase on screen (builder chase2): a small meter under the stars (time, police cars wrecked, the bounty
// growing), short banners for what is happening (a new star, TAKEDOWN ×2, a roadblock ahead, a PIT warning,
// escaped / caught), and the escape spots on the minimap (drawChaseMap, called from hud.js drawMap).
import { t } from '../lang.js';
import { heatLevel } from '../sim/score.js';

const money = (n) => '₪' + Math.round(n).toLocaleString('en-US');
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const ICON = { garage: '🔧', home: '🏠', market: '🍉', park: '🌳', under: '🌉' };

export function createChaseUI(doc = document) {
  const $ = (id) => doc.getElementById(id);
  const stars = $('stars'), hud = $('hud');
  const box = doc.createElement('div');
  box.id = 'chasebox';
  box.style.cssText = 'font:700 13px system-ui,sans-serif;color:#fff;text-shadow:0 1px 2px #000,0 0 4px #000;margin-top:2px;white-space:nowrap;display:none';
  if (stars && stars.parentNode) stars.parentNode.insertBefore(box, stars.nextSibling); else hud.appendChild(box);
  const ban = doc.createElement('div');
  ban.id = 'chasebanner';
  ban.style.cssText = 'position:absolute;left:50%;top:21%;transform:translateX(-50%);text-align:center;pointer-events:none;font:900 26px system-ui,sans-serif;'
    + 'color:#fff;text-shadow:0 2px 3px #000,0 0 10px rgba(0,0,0,.8);opacity:0;transition:opacity .25s;white-space:nowrap;z-index:6';
  hud.appendChild(ban);
  let banUntil = 0, banPri = 0, last = '';

  function banner(html, sec = 2, pri = 1, color = '#fff') {
    const now = performance.now();
    if (now < banUntil && pri < banPri) return;
    banPri = pri; banUntil = now + sec * 1000;
    ban.innerHTML = html; ban.style.color = color; ban.style.opacity = 1;
  }
  const small = (s) => `<div style="font-size:15px;font-weight:700;margin-top:2px">${s}</div>`;

  function update(world, touch) {
    const c = world.chase, level = heatLevel(world), p = world.player;
    for (const e of world.events) {
      switch (e.type) {
        case 'chaseStage': banner(`${'★'.repeat(e.level)}` + small(t(e.en, e.he)), e.level >= 2 ? 2.4 : 1.8, 2, '#ffcf33'); break;
        case 'copTakedown': banner(`${t('TAKEDOWN!', 'הפלה!')}${e.combo > 1 ? ` ×${e.combo}` : ''}` + small(`+${money(e.cash)} ${t('on your bounty', 'לפרס שלך')}`), 1.8, 4, e.combo > 1 ? '#ff8a3d' : '#ff5a4a'); break;
        case 'copcrash': if (e.out && e.near) banner(t('They crashed!', 'הם התרסקו!') + small('+₪40'), 1.4, 2, '#ffb44a'); break;
        case 'setpiece':
          if (e.kind === 'roadblock') banner('🚧 ' + t('ROADBLOCK AHEAD', 'מחסום לפניך') + small(t('Take the gap, or ram the small car', 'תעבור ברווח, או תנגח את הניידת הקטנה')), 2.4, 3, '#ffd34a');
          else if (e.kind === 'spikes') banner('⚠ ' + t('SPIKE STRIP AHEAD', 'דוקרנים בכביש') + small(t('Swerve through the gap!', 'תסטה לרווח!')), 2.4, 3, '#ffd34a');
          else if (e.kind === 'ambush') banner('🚨 ' + t('From a side street!', 'מרחוב צדדי!'), 1.5, 2, '#9cc8ff');
          break;
        case 'pittell': if (p.inVehicle) banner('⚠ ' + t('THEY WILL RAM YOU', 'הם עומדים לנגוח') + small(t('Brake or swerve!', 'תבלום או תסטה!')), 1.1, 3, '#ff6a5a'); break;
        case 'heliFuel': banner('🚁 ' + t('The helicopter has to refuel!', 'המסוק הולך לתדלק!') + small(t('Now: lose them!', 'עכשיו: תברח!')), 2.4, 3, '#7dd3ff'); break;
        case 'spiked': banner(t('Flat tyres!', 'פנצ׳ר!'), 1.4, 3, '#ff6a5a'); break;
        case 'spotSeen': banner(t('They can see you here!', 'רואים אותך פה!') + small(t('Lose them first, then come back', 'קודם תברח מהעיניים, ואז תחזור')), 1.8, 2, '#ffcf33'); break;
        case 'escaped': banner(t('ESCAPED!', 'ברחת!') + small((e.via ? t(`Hid at: ${e.en}`, `התחבאת: ${e.he}`) + '  ' : '') + (e.bounty ? `+${money(e.bounty)}` : '')), 2.8, 5, '#58e07a'); break;
        case 'bountyLost': banner(t('Bounty lost', 'הפרס אבד') + small(money(e.n)), 2.4, 5, '#ff6a5a'); break;
        default:
      }
    }
    if (performance.now() > banUntil && ban.style.opacity !== '0') ban.style.opacity = 0;
    // the meter
    const on = !!(c && c.on && level > 0 && !p.dead);
    let html = '';
    if (on) {
      const parts = [`⏱ ${clock(world.t - c.t0)}`];
      if (c.takedowns) parts.push(`💥 ${c.takedowns}`);
      parts.push(`<span style="color:#7dff9a">${money(c.bounty || 0)}</span>`);
      html = parts.join('  ');
      const g = c.goal;
      if (g) html += `<div style="font-size:11px;opacity:.9;color:#7dff9a">${ICON[g.kind] || '★'} ${t(g.en, g.he)} ${g.d < 30 ? Math.round(g.d) : g.d < 100 ? Math.round(g.d / 5) * 5 : Math.round(g.d / 10) * 10} m${touch ? '' : ' · ' + t('hide there unseen', 'תתחבא שם בלי שיראו')}</div>`;
    }
    if (html !== last) { last = html; box.innerHTML = html; box.style.display = html ? '' : 'none'; }
  }
  return { update, banner };
}

// the escape spots on the minimap: flashing green rings (held at the edge when far), the strips in red.
// X, Y: world to map pixels; c: the map's centre (pixels)
export function drawChaseMap(ctx, X, Y, world, c) {
  const ch = world.chase;
  if (!ch || !ch.on || heatLevel(world) === 0) return;
  const blink = Math.floor(performance.now() / 300) % 2 === 0;
  ctx.save();
  for (const q of ch.spots || []) {
    let mx = X(q.x, q.z) - c, my = Y(q.x, q.z) - c;
    const len = Math.hypot(mx, my), edge = c - 8, far = len > edge;
    if (far) { mx *= edge / len; my *= edge / len; }
    const goal = q === ch.goal;
    ctx.lineWidth = goal ? 2.5 : 1.5;
    ctx.strokeStyle = blink || !goal ? '#3dff7a' : '#c8ffd8';
    ctx.fillStyle = 'rgba(40,220,110,0.25)';
    ctx.beginPath(); ctx.arc(c + mx, c + my, goal ? 6 : 4.5, 0, 7); ctx.fill(); ctx.stroke();
    if (goal) {
      ctx.font = '700 9px system-ui,sans-serif'; ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 2.5; ctx.textAlign = 'center';
      const s = Math.round(q.d) + 'm';
      const ty = c + my + (my > 0 ? -9 : 15);
      ctx.strokeText(s, c + mx, ty); ctx.fillText(s, c + mx, ty);
    }
  }
  ctx.strokeStyle = '#ff3b30'; ctx.lineWidth = 3;
  for (const s of world.spikes || []) {
    const ax = Math.sin(s.yaw + Math.PI / 2) * s.half, az = Math.cos(s.yaw + Math.PI / 2) * s.half;
    ctx.beginPath(); ctx.moveTo(X(s.x - ax, s.z - az), Y(s.x - ax, s.z - az)); ctx.lineTo(X(s.x + ax, s.z + az), Y(s.x + ax, s.z + az)); ctx.stroke();
  }
  ctx.restore();
}
