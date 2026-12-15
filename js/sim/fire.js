// Fire that spreads: a burning vehicle sets the vehicles parked right next to it alight after a moment,
// and cooks off gas bottles standing beside it.
import { damageVehicle } from './vehicle.js';
import { damageProp } from './props.js';
import { emit } from './score.js';

export const SPREAD = { gap: 3, time: 2, gasGap: 2.5, gasTime: 1.2 };

// rough space between two vehicle bodies (0 when touching)
const gapBetween = (a, b) => Math.max(0, Math.hypot(a.x - b.x, a.z - b.z) - (a.T.len + b.T.len) / 2);

// Spilt fuel: a car with a shot fuel tank (v.leak = seconds of fuel left) leaves a trail of puddles. A spark,
// a flame, a blast or a fire lights one; the fire runs along the trail and, if it catches up, the car goes up.
export const FUEL = { gap: 1.1, max: 90, life: 90, burn: 7, jump: 1.7, jumpTime: 0.18, carGap: 1.2 };
export function igniteAt(world, x, z, r, chance = 1) {
  for (const f of world.fuel || []) {
    if (f.burnT !== null || Math.abs(f.x - x) > r || Math.abs(f.z - z) > r) continue;
    if (Math.hypot(f.x - x, f.z - z) <= r && world.rng() < chance) { f.burnT = world.t; emit(world, 'fuelfire', f.x, f.z); }
  }
}
export function igniteCone(world, x, z, yaw, range, cone) {
  for (const f of world.fuel || []) {
    const d = Math.hypot(f.x - x, f.z - z);
    if (f.burnT !== null || d > range || d < 0.2) continue;
    const a = Math.atan2(f.x - x, f.z - z) - yaw, w = Math.atan2(Math.sin(a), Math.cos(a));
    if (Math.abs(w) < cone + 0.8 / d) { f.burnT = world.t; emit(world, 'fuelfire', f.x, f.z); }
  }
}
function stepFuel(world, dt) {
  const fuel = world.fuel || (world.fuel = []);
  for (const v of world.vehicles) {
    if (!(v.leak > 0) || v.dead) continue;
    v.leak -= dt;
    const last = v.leakAt;
    if (!last || Math.hypot(v.x - last.x, v.z - last.z) > FUEL.gap) {
      // the tank sits at the back
      const x = v.x - Math.sin(v.yaw) * v.T.len * 0.35, z = v.z - Math.cos(v.yaw) * v.T.len * 0.35;
      fuel.push(v.leakAt = { id: world.nextId++, x, z, t: world.t, burnT: null, car: v.id });
      if (fuel.length > FUEL.max) fuel.shift();
    }
  }
  if (!fuel.length) return;
  for (let i = fuel.length - 1; i >= 0; i--) {
    const f = fuel[i];
    if (f.burnT === null) {
      if (world.t - f.t > FUEL.life) { fuel.splice(i, 1); continue; }
      // a burning wreck lights the puddle under it
      for (const b of world.vehicles) if (b.burning && Math.hypot(b.x - f.x, b.z - f.z) < b.T.len / 2 + 0.6) { f.burnT = world.t; break; }
      continue;
    }
    const age = world.t - f.burnT;
    if (age > FUEL.burn) { fuel.splice(i, 1); continue; }
    if (age < FUEL.jumpTime) continue;
    // the flame runs on along the trail
    for (const g of fuel) if (g.burnT === null && Math.abs(g.x - f.x) < FUEL.jump && Math.abs(g.z - f.z) < FUEL.jump && Math.hypot(g.x - f.x, g.z - f.z) < FUEL.jump) g.burnT = world.t;
    // ...and reaches the leaking car
    for (const v of world.vehicles) {
      if (v.dead || v.burning || Math.hypot(v.x - f.x, v.z - f.z) > v.T.len / 2 + FUEL.carGap) continue;
      if (v.leak !== undefined || world.rng() < dt) damageVehicle(world, v, v.hp + v.T.hp, world.player.inVehicle !== v);
    }
    // people standing in it catch fire
    for (const ped of world.peds) if (ped.state !== 'dead' && !(ped.burnT > 0) && Math.abs(ped.x - f.x) < 0.7 && Math.abs(ped.z - f.z) < 0.7 && !ped.safe && !ped.protected && !ped.kid) { ped.burnT = 2; ped.burnBy = false; }
  }
}

export function stepFire(world, dt) {
  stepFuel(world, dt);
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
