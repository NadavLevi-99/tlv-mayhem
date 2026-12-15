// At five stars a police helicopter joins the chase: it circles above you and fires down.
// Guns and rockets can bring it down, which is worth a lot of chaos.
import { heatLevel, emit, crime } from './score.js';
import { damagePlayer, explode } from './combat.js';
import { damageVehicle } from './vehicle.js';

export const HELI = { hp: 400, height: 24, speed: 20, reload: 1.1, hit: 0.45, dmg: 7, range: 60, again: 45 };

export function stepHeli(world, dt) {
  const p = world.player, level = heatLevel(world);
  world.heliT = (world.heliT || 0) - dt;
  let h = world.heli;
  if (!h && level >= 5 && world.heliT <= 0 && !p.dead) {
    const a = world.rng() * Math.PI * 2;
    h = world.heli = { id: world.nextId++, x: p.x + Math.sin(a) * 140, z: p.z + Math.cos(a) * 140, y: HELI.height, yaw: 0, hp: HELI.hp, shootT: world.t + 3, leaving: false, ang: a };
  }
  if (!h) return;
  if (level < 4 || p.dead) h.leaving = true;
  // circle the player, or sweep wider circles round where you were last seen, or fly off when it is over
  const hunt = world.hunt, lost = !!(hunt && hunt.searching);
  const ox = lost ? hunt.x : p.x, oz = lost ? hunt.z : p.z, rad = lost ? Math.max(30, hunt.r * 0.8) : 22;
  h.ang += dt * (lost ? 0.25 : 0.35);
  const tx = h.leaving ? h.x + Math.sin(h.yaw) * 100 : ox + Math.sin(h.ang) * rad;
  const tz = h.leaving ? h.z + Math.cos(h.yaw) * 100 : oz + Math.cos(h.ang) * rad;
  const dx = tx - h.x, dz = tz - h.z, d = Math.hypot(dx, dz);
  const sp = Math.min(d, HELI.speed * (h.leaving ? 1.5 : 1) * dt);
  if (d > 0.01) { h.x += (dx / d) * sp; h.z += (dz / d) * sp; }
  if (!h.leaving) h.yaw = lost ? Math.atan2(dx, dz) : Math.atan2(p.x - h.x, p.z - h.z);
  if (h.leaving && Math.hypot(h.x - p.x, h.z - p.z) > 220) { world.heli = null; return; }
  if (!h.leaving && !lost && world.t >= h.shootT && Math.hypot(p.x - h.x, p.z - h.z) < HELI.range) {
    h.shootT = world.t + HELI.reload;
    const hit = world.rng() < HELI.hit;
    const ox = hit ? 0 : (world.rng() - 0.5) * 6, oz = hit ? 0 : (world.rng() - 0.5) * 6;
    world.shots.push({ ax: h.x, az: h.z, bx: p.x + ox, bz: p.z + oz, t: world.t, fromY: h.y });
    emit(world, 'copshot', h.x, h.z);
    if (hit) {
      if (p.inVehicle) damageVehicle(world, p.inVehicle, HELI.dmg * 1.5, false);
      else damagePlayer(world, HELI.dmg);
    }
  }
}

export function damageHeli(world, dmg, byPlayer) {
  const h = world.heli;
  if (!h || dmg <= 0) return;
  h.hp -= dmg;
  emit(world, 'crash', h.x, h.z);
  if (h.hp > 0) return;
  world.heli = null;
  world.heliT = HELI.again;
  emit(world, 'helidown', h.x, h.z);
  world.explosions.push({ id: world.nextId++, x: h.x, z: h.z, radius: 6, t: world.t, y: h.y });
  explode(world, h.x, h.z, 10, byPlayer);
  if (byPlayer) crime(world, 0, 100);
}
