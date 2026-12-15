// Street life: people at café tables, sunbathers and matkot (paddle ball) players on the beach, joggers and
// strollers on the promenade, and dogs out for a walk. It all appears around the player and is tidied away far behind.
// Dogs are scenery like the cats: nothing in the game can hurt them.
import { randomRoadPointNear, buildingAt, onRoad, walkable, coastAt, resolveCircle, shoreAt } from './map.js';
import { spawnPed, PED_CAP } from './ped.js';
import { angleTo } from './geom.js';
import { stepFolk, packedHere } from './folklife.js';
import { pickFrom, mixFor } from './folk.js';
import { zoneAt } from './plan.js';

export const LIFE = { cap: 44, near: 24, far: 95, gone: 140, cafes: 14, beach: 12, prom: 14, dogs: 24 };

function setup(world) {
  if (!world.life) world.life = { groups: [], t: 0, taken: new Set() };
  if (!world.dogs) world.dogs = [];
  if (!world.decor) world.decor = [];
  return world.life;
}

export function stepLife(world, dt) {
  const L = setup(world), p = world.player;
  stepDogs(world, dt);
  L.t -= dt;
  if (L.t > 0) return;
  L.t = 0.4;
  // groups that move (joggers) are where their person is
  for (const g of L.groups) if (g.follow && g.follow.state !== 'dead') { g.x = g.follow.x; g.z = g.follow.z; }
  // tidy away groups far behind, with their people still sitting or playing there
  for (let i = L.groups.length - 1; i >= 0; i--) {
    const g = L.groups[i];
    if (Math.hypot(g.x - p.x, g.z - p.z) < LIFE.gone) continue;
    L.groups.splice(i, 1);
    if (g.seat !== undefined) L.taken.delete(g.seat);
    g.release?.();
    world.decor = world.decor.filter((d) => d.group !== g.id);
    world.peds = world.peds.filter((e) => e.life !== g.id || Math.hypot(e.x - p.x, e.z - p.z) < 100);
  }
  // walkers who own a dog get one at their heel
  for (const d of world.dogs) if (!d.free && (d.owner.state === 'dead' || !world.peds.includes(d.owner))) { d.free = true; d.run = 2; }
  // Tel Aviv has a dog for every second person: walkers bring theirs, and at cafés and on benches it lies under the table
  for (let k = 0; k < 2 && world.dogs.length < LIFE.dogs; k++) {
    for (const ped of world.peds) {
      if (!ped.wantsDog || ped.dog || Math.hypot(ped.x - p.x, ped.z - p.z) > 120) continue;
      const sitting = ped.state === 'sit' && ped.pose === 'chair';
      if (ped.state !== 'walk' && !sitting) continue;
      ped.dog = world.nextId++;
      const small = ped.look && ped.look.smallDog;
      world.dogs.push({ id: ped.dog, x: ped.x + 0.6, z: ped.z, yaw: ped.yaw, owner: ped, free: false, run: 0, moving: false, color: ped.dog % 5, big: !small && (ped.id % 3) === 0, small, lie: sitting });
      break;
    }
  }
  if (!world.autoSpawn || p.dead) return;
  let people = 0, folk = 0;
  const folkIds = new Set();
  for (const g of L.groups) if (g.folk) folkIds.add(g.id);
  for (const e of world.peds) if (e.life && typeof e.life === 'number' && e.state !== 'dead') { if (folkIds.has(e.life)) folk++; else people++; }   // (the beach games and jobs in israel.js count apart)
  // the everyday scenes: market sellers, queues, backgammon, buskers, fans... (sim/folklife.js)
  stepFolk(world, L, folk);
  if (people >= LIFE.cap || world.peds.length >= PED_CAP - 6) return;
  const count = { cafe: 0, beach: 0, prom: 0 };
  for (const g of L.groups) count[g.kind]++;
  const coast = coastAt(world.map, p.z);
  const beachNear = coast > 6 && p.x - coast < LIFE.far + 80;
  const options = [];
  if (count.cafe < (world.map.origin && packedHere(world) ? 4 : LIFE.cafes)) options.push(spawnCafe);
  if (beachNear && count.beach < LIFE.beach) options.push(spawnBeach, spawnBeach);
  if (beachNear && count.prom < LIFE.prom) options.push(spawnPromenade, spawnPromenade);
  if (options.length) world.rng.pick(options)(world, L);
}

function addGroup(world, L, kind, x, z) {
  const g = { id: world.nextId++, kind, x, z };
  L.groups.push(g);
  return g;
}
const decor = (world, g, kind, x, z, yaw, color = 0) => world.decor.push({ id: world.nextId++, group: g.id, kind, x, z, yaw, color });
function sitter(world, g, x, z, yaw, pose, role) {
  const ped = spawnPed(world, x, z, { role, state: 'sit', pose });
  ped.yaw = yaw; ped.seat = { x, z, yaw }; ped.life = g.id;
  return ped;
}
// sand (not the port or rocks), if the map knows
const sandy = (map, z) => typeof shoreAt !== 'function' || shoreAt(map, z) === 'beach';
const crowded = (L, x, z, r) => L.groups.some((g) => Math.hypot(g.x - x, g.z - z) < r);
const inRing = (p, x, z, a, b) => { const d = Math.hypot(x - p.x, z - p.z); return d >= a && d <= b; };

// café tables on the pavement in front of a shop, with people sitting at them
function spawnCafe(world, L) {
  const map = world.map, rng = world.rng, p = world.player;
  if (Array.isArray(map.cafes) && map.cafes.length) {
    // the city gives café seats: put people on the free ones nearby
    for (let i = 0; i < map.cafes.length; i++) {
      const c = map.cafes[i];
      if (L.taken.has(i) || !inRing(p, c.x, c.z, LIFE.near * 0.7, LIFE.far) || rng() < 0.5) continue;
      L.taken.add(i);
      const g = addGroup(world, L, 'cafe', c.x, c.z);
      g.seat = i;
      if (rng() < 0.75) sitter(world, g, c.x, c.z, c.yaw || 0, 'chair', 'cafe');
      return;
    }
    return;
  }
  const s = randomRoadPointNear(map, p.x, p.z, LIFE.near, LIFE.far, rng);
  if (!s || s.road.width < 7) return;
  const side = rng() < 0.5 ? 1 : -1;
  const nx = -Math.cos(s.dir) * side, nz = Math.sin(s.dir) * side, fx = Math.sin(s.dir), fz = Math.cos(s.dir);
  const off = s.road.width / 2 + 2.3;
  // only in front of a building: a shop front
  let front = false;
  for (let o = off + 1.2; o < off + 6 && !front; o += 0.8) front = !!buildingAt(map, s.x + nx * o, s.z + nz * o);
  if (!front || crowded(L, s.x + nx * off, s.z + nz * off, 10)) return;
  const g = addGroup(world, L, 'cafe', s.x + nx * off, s.z + nz * off);
  const tables = 1 + Math.floor(rng() * 3), color = Math.floor(rng() * 4);
  for (let j = 0; j < tables; j++) {
    const tx = g.x + fx * j * 2.6, tz = g.z + fz * j * 2.6;
    if (!walkable(map, tx, tz) || onRoad(map, tx, tz, 0.5) || buildingAt(map, tx, tz, 0.9)) continue;
    decor(world, g, 'table', tx, tz, s.dir, color);
    for (const k of [-1, 1]) {
      const cx = tx + fx * k * 0.75, cz = tz + fz * k * 0.75, yaw = angleTo(cx, cz, tx, tz);
      decor(world, g, 'chair', cx, cz, yaw, color);
      if (rng() < 0.7) sitter(world, g, cx, cz, yaw, 'chair', 'cafe');
    }
  }
}

// sunbathers on towels and matkot pairs on the sand
function spawnBeach(world, L) {
  const map = world.map, rng = world.rng, p = world.player;
  const z = p.z + (rng() * 2 - 1) * (p.x - coastAt(map, p.z) < 120 ? 60 : LIFE.far), cz = coastAt(map, z);
  if (cz <= 6 || !sandy(map, z)) return;
  const x = cz + 9 + rng() * 44;
  // keep clear of the umbrellas, huts and bars the city puts on the sand
  if (Array.isArray(map.beachSpots) && map.beachSpots.some((b) => Math.abs(b.z - z) < 4 && Math.abs(b.x - x) < (b.type === 'walkway' ? 30 : 3.5))) return;
  if (!inRing(p, x, z, 14, LIFE.far + 20) || !walkable(map, x, z) || onRoad(map, x, z, 2) || buildingAt(map, x, z, 2) || crowded(L, x, z, 7)) return;
  const g = addGroup(world, L, 'beach', x, z);
  if (rng() < 0.55) {
    const yaw = rng() * 6.28, n = rng() < 0.6 ? 2 : 1, rx = Math.cos(yaw), rz = -Math.sin(yaw);
    for (let i = 0; i < n; i++) {
      const tx = x + rx * 1.1 * i, tz = z + rz * 1.1 * i;
      decor(world, g, 'towel', tx, tz, yaw, Math.floor(rng() * 6));
      sitter(world, g, tx, tz, yaw, rng() < 0.7 ? 'lie' : 'ground', 'sun');
    }
    if (rng() < 0.5) decor(world, g, 'cooler', x - rx * 1.2, z - rz * 1.2, yaw, Math.floor(rng() * 3));
  } else {
    const yaw = rng() * 6.28, gap = 6 + rng() * 2.5, fx = Math.sin(yaw) * gap / 2, fz = Math.cos(yaw) * gap / 2;
    if (!walkable(map, x - fx, z - fz) || !walkable(map, x + fx, z + fz)) return;
    const a = spawnPed(world, x - fx, z - fz, { role: 'matkot', state: 'play' });
    const b = spawnPed(world, x + fx, z + fz, { role: 'matkot', state: 'play' });
    a.life = b.life = g.id;
    a.mate = b; b.mate = a;
    a.yaw = yaw; b.yaw = yaw + Math.PI;
    a.rally = b.rally = { t0: world.t, period: 0.8 + rng() * 0.35, a, b, last: -1, h: 1.6 + rng() * 1.2 };
  }
}

// joggers and strollers on the seafront promenade
function spawnPromenade(world, L) {
  const map = world.map, rng = world.rng, p = world.player;
  const z = p.z + (rng() * 2 - 1) * LIFE.far, cz = coastAt(map, z);
  if (cz <= 6 || !sandy(map, z)) return;
  const lane = 63.5 + rng() * 11, x = cz + lane;
  if (!inRing(p, x, z, LIFE.near, LIFE.far + 10) || !walkable(map, x, z) || buildingAt(map, x, z, 0.6)) return;
  const dawn = world.hour != null && world.hour >= 5 && world.hour < 8.5;
  const role = rng() < (dawn ? 0.75 : 0.45) ? 'jog' : 'stroll';
  const g = addGroup(world, L, 'prom', x, z);
  const dir = rng() < 0.5 ? 1 : -1, mix = mixFor(zoneAt(map, x, z), 'promenade', world.hour ?? null);
  // strollers often come two or three abreast (same pace, side by side); joggers mostly alone
  const n = role === 'stroll' ? (rng() < 0.45 ? 1 : rng() < 0.7 ? 2 : 3) : rng() < 0.2 ? 2 : 1;
  let speed = 0;
  for (let i = 0; i < n && world.peds.length < PED_CAP - 2; i++) {
    const st = role === 'stroll' ? pickFrom(mix, rng()) : undefined;
    const ped = spawnPed(world, x + i * 0.75, z, st ? { role, style: st } : { role });
    ped.life = g.id; ped.lane = lane + i * 0.75; ped.dir = dir;
    if (i === 0) { speed = ped.speed; g.follow = ped; } else ped.speed = speed;
  }
}

function stepDogs(world, dt) {
  const p = world.player, rng = world.rng;
  const scare = world.events.filter((e) => e.type === 'explosion' || e.type === 'shot' || e.type === 'shotgun');
  for (let i = world.dogs.length - 1; i >= 0; i--) {
    const d = world.dogs[i];
    let tx = d.x, tz = d.z, speed = 0;
    if (!d.free) {
      // trotting a little ahead and to the side of the owner
      const o = d.owner, sy = Math.sin(o.yaw), cy = Math.cos(o.yaw);
      tx = o.x + sy * 0.8 + cy * 0.5; tz = o.z + cy * 0.8 - sy * 0.5;
      const dist = Math.hypot(tx - d.x, tz - d.z);
      speed = dist > 0.2 ? Math.min(dist * 3.5, 9) : 0;
    } else {
      if (Math.hypot(d.x - p.x, d.z - p.z) > 150) { world.dogs.splice(i, 1); continue; }
      if (Math.hypot(d.x - p.x, d.z - p.z) < 4 || scare.some((e) => Math.hypot(e.x - d.x, e.z - d.z) < 25)) { d.run = 2.5; d.yaw = angleTo(p.x, p.z, d.x, d.z) + (rng() - 0.5); }
      if (d.run > 0) { d.run -= dt; speed = 7.5; } else if (rng() < dt * 0.5) d.yaw += (rng() - 0.5) * 2; else speed = 1.2;
      tx = d.x + Math.sin(d.yaw) * 2; tz = d.z + Math.cos(d.yaw) * 2;
    }
    d.moving = speed > 0.1;
    if (!d.moving) continue;
    const a = angleTo(d.x, d.z, tx, tz);
    d.yaw = a;
    const r = resolveCircle(world.map, d.x + Math.sin(a) * speed * dt, d.z + Math.cos(a) * speed * dt, 0.25);
    if (d.free && r.hit) d.yaw += 1.8;
    d.x = r.x; d.z = r.z;
    if (d.park) {
      // dog-park dogs stay inside their park, fence or no fence
      const hw = (d.park.w || 14) / 2 - 0.6, hd = (d.park.d || 10) / 2 - 0.6;
      const cx = Math.max(d.park.x - hw, Math.min(d.park.x + hw, d.x)), cz = Math.max(d.park.z - hd, Math.min(d.park.z + hd, d.z));
      if (cx !== d.x || cz !== d.z) { d.x = cx; d.z = cz; d.yaw += 2.2; d.run = 0; }
    }
  }
}
