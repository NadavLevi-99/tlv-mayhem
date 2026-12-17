// Gas bottles: the grey cooking-gas cylinders that stand outside Tel Aviv buildings.
// Shoot one, hit it, burn it, ram it or blow up something next to it, and a moment later it goes off,
// which can set off the next one: chain reactions.
import { randomRoadPointNear, buildingAt } from './map.js';
import { explode } from './combat.js';

export const GAS = { hp: 25, radius: 7, fuse: 0.25, max: 16 };
// a red fuel drum: a bigger bang that also leaves the ground burning (the explosion lights spilt fuel)
export const BARREL = { hp: 30, radius: 9.5, fuse: 0.35 };

export function spawnGas(world, x, z, kind = 'gas') {
  const g = { id: world.nextId++, kind, x, z, hp: kind === 'barrel' ? BARREL.hp : GAS.hp, boomT: null, byPlayer: false };
  world.props.push(g);
  return g;
}
export const spawnBarrel = (world, x, z) => spawnGas(world, x, z, 'barrel');

export function damageProp(world, g, dmg, byPlayer) {
  if (g.boomT !== null || dmg <= 0) return;
  g.hp -= dmg;
  if (byPlayer) g.byPlayer = true;
  if (g.hp <= 0) g.boomT = world.t + (g.kind === 'barrel' ? BARREL.fuse : GAS.fuse);
}

export function stepProps(world) {
  for (const v of world.vehicles) {
    if (v.dead || Math.abs(v.speed) < 4) continue;
    for (const g of world.props) {
      if (Math.hypot(g.x - v.x, g.z - v.z) < v.T.len / 2 + 0.5) damageProp(world, g, 999, v === world.player.inVehicle);
    }
  }
  const due = world.props.filter((g) => g.boomT !== null && world.t >= g.boomT);
  if (!due.length) return;
  world.props = world.props.filter((g) => !due.includes(g));
  for (const g of due) { if (g.byPlayer) world.stats.gas++; explode(world, g.x, g.z, g.kind === 'barrel' ? BARREL.radius : GAS.radius, g.byPlayer); }
}

// keep a few bottles standing near the player, against the building walls beside the pavement
export function spawnProps(world, rng) {
  const p = world.player;
  world.props = world.props.filter((g) => Math.hypot(g.x - p.x, g.z - p.z) < 200);
  if (world.props.length >= GAS.max) return;
  const s = randomRoadPointNear(world.map, p.x, p.z, 30, 130, rng);
  if (!s) return;
  const side = rng() < 0.5 ? 1 : -1;
  for (let off = s.road.width / 2 + 2.5; off < s.road.width / 2 + 9; off += 0.5) {
    const x = s.x - Math.cos(s.dir) * off * side, z = s.z + Math.sin(s.dir) * off * side;
    if (buildingAt(world.map, x, z, 0.6)) {
      const back = off - 0.6;
      const bx = s.x - Math.cos(s.dir) * back * side, bz = s.z + Math.sin(s.dir) * back * side;
      if (!buildingAt(world.map, bx, bz, 0.35)) {
        // now and then a red fuel drum instead (gunplay: something big to shoot in a fight)
        if (rng() < 0.25) { spawnBarrel(world, bx, bz); return; }
        spawnGas(world, bx, bz);
        // they usually stand in pairs
        const px = bx + Math.sin(s.dir) * 0.75, pz = bz + Math.cos(s.dir) * 0.75;
        if (!buildingAt(world.map, px, pz, 0.35)) spawnGas(world, px, pz);
      }
      return;
    }
  }
}
