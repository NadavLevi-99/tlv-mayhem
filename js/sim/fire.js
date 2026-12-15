// Fire that spreads: a burning vehicle sets the vehicles parked right next to it alight after a moment,
// and cooks off gas bottles standing beside it.
import { damageVehicle } from './vehicle.js';
import { damageProp } from './props.js';
import { emit } from './score.js';

export const SPREAD = { gap: 3, time: 2, gasGap: 2.5, gasTime: 1.2 };

// rough space between two vehicle bodies (0 when touching)
const gapBetween = (a, b) => Math.max(0, Math.hypot(a.x - b.x, a.z - b.z) - (a.T.len + b.T.len) / 2);

export function stepFire(world, dt) {
  const vs = world.vehicles;
  let burning = 0;
  for (const b of vs) if (b.burning) burning++;
  if (!burning) {
    for (const v of vs) v.igniteT = 0;
    for (const g of world.props) g.heatT = 0;
    return;
  }
  for (const v of vs) {
    // parked or crawling vehicles catch; one driving past (or pushing a burning wreck along) does not
    if (v.dead || v.burning || Math.abs(v.speed) > 2) { v.igniteT = 0; continue; }
    let src = null;
    for (const b of vs) if (b.burning && b !== v && gapBetween(v, b) < SPREAD.gap) { src = b; break; }
    if (!src) { v.igniteT = Math.max(0, (v.igniteT || 0) - dt); continue; }
    v.igniteT = (v.igniteT || 0) + dt;
    if (v.igniteT >= SPREAD.time) damageVehicle(world, v, v.hp + v.T.hp, src.byPlayer);
  }
  for (const g of world.props) {
    if (g.boomT !== null) continue;
    let src = null;
    for (const b of vs) if (b.burning && Math.hypot(g.x - b.x, g.z - b.z) < b.T.len / 2 + SPREAD.gasGap) { src = b; break; }
    if (!src) { g.heatT = 0; continue; }
    g.heatT = (g.heatT || 0) + dt;
    if (g.heatT >= SPREAD.gasTime) damageProp(world, g, 999, src.byPlayer);
  }
  // the crackle of flames, now and then, from the nearest fire
  if (world.t >= (world.crackleT || 0)) {
    world.crackleT = world.t + 0.35;
    const p = world.player;
    let best = null, bd = 60;
    for (const b of vs) if (b.burning) { const d = Math.hypot(b.x - p.x, b.z - p.z); if (d < bd) { bd = d; best = b; } }
    if (best) emit(world, 'crackle', best.x, best.z);
  }
}
