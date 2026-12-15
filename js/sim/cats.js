// Tel Aviv street cats: they wander the pavements, and scatter when you come close or something blows up.
// They are scenery: nothing in the game can hurt them.
import { randomRoadPointNear, walkable } from './map.js';

const MAX_CATS = 10;

export function stepCats(world, dt) {
  const p = world.player, rng = world.rng;
  world.cats = world.cats.filter((c) => Math.hypot(c.x - p.x, c.z - p.z) < 150);
  if (world.autoSpawn && world.cats.length < MAX_CATS && rng() < dt * 2) {
    const s = randomRoadPointNear(world.map, p.x, p.z, 25, 100, rng);
    if (s) {
      const off = (s.road.width / 2 + 1.8) * (rng() < 0.5 ? 1 : -1);
      const x = s.x - Math.cos(s.dir) * off, z = s.z + Math.sin(s.dir) * off;
      if (walkable(world.map, x, z)) world.cats.push({ id: world.nextId++, x, z, yaw: rng() * 6.28, run: 0, sit: rng() * 4, color: Math.floor(rng() * 4) });
    }
  }
  const scare = world.events.filter((e) => e.type === 'explosion' || e.type === 'shot');
  for (const c of world.cats) {
    const dp = Math.hypot(c.x - p.x, c.z - p.z);
    if (dp < 4 || scare.some((e) => Math.hypot(e.x - c.x, e.z - c.z) < 25)) { c.run = 2.5; c.yaw = Math.atan2(c.x - p.x, c.z - p.z) + (rng() - 0.5); }
    let speed = 0;
    if (c.run > 0) { c.run -= dt; speed = 7; }
    else if ((c.sit -= dt) < 0) {
      speed = 0.9;
      if (c.sit < -3) { c.sit = 2 + rng() * 5; c.yaw += (rng() - 0.5) * 2; }
    }
    c.moving = speed > 0;
    if (!speed) continue;
    const nx = c.x + Math.sin(c.yaw) * speed * dt, nz = c.z + Math.cos(c.yaw) * speed * dt;
    if (walkable(world.map, nx, nz)) { c.x = nx; c.z = nz; } else c.yaw += 1.8;
  }
}
