// Keeps the streets around the player busy and tidies up what is far away.
import { randomRoadPointNear } from './map.js';
import { spawnVehicle } from './vehicle.js';
import { offLimits } from './surface.js';
import { spawnPed, PED_CAP, pavementOffset } from './ped.js';
import { spawnProps } from './props.js';
import { placeAt, pickFrom, mixFor } from './folk.js';
import { packedHere } from './folklife.js';

// walkers stop appearing a little below the hard limit, leaving room for drivers who jump out and for police on foot
export const CAPS = { peds: 46, vehicles: 40, civilVehicles: 32, weaponPickups: 6 };
const FAR = 220;

function pickType(rng, roadWidth) {
  const r = rng();
  if (r > 0.985 && roadWidth >= 10) return 'tank';   // now and then the army leaves one lying around
  if (r < 0.41) return 'car';
  if (r < 0.53) return 'taxi';
  if (r < 0.59) return 'sherut';
  if (r < 0.70) return 'moped';
  if (r < 0.89) return 'scooter';   // e-scooters everywhere (driving round 3)
  if (r < 0.93) return 'police';
  return roadWidth >= 10 ? 'bus' : 'car';
}

export function stepSpawn(world, dt, fill = false) {
  world.spawnT -= dt;
  if (world.spawnT > 0 && !fill) return;
  world.spawnT = 0.2;
  const p = world.player, map = world.map, rng = world.rng;
  const far = (e) => Math.hypot(e.x - p.x, e.z - p.z) > FAR;

  world.peds = world.peds.filter((e) => !far(e) && !(e.state === 'dead' && e.deadT > 20));
  // an empty police car far from the player is towed away, so fresh ones can come
  const abandoned = (e) => e.type === 'police' && e.driver === null && !e.dead && Math.hypot(e.x - p.x, e.z - p.z) > 60;
  world.vehicles = world.vehicles.filter((e) => e === p.inVehicle || (!far(e) && !(e.dead && e.deadT > 30) && !abandoned(e)));
  world.pickups = world.pickups.filter((e) => !far(e) && !(e.kind === 'cash' && world.t - e.born > 40));
  world.shots = world.shots.filter((s) => world.t - s.t < 0.12);
  world.explosions = world.explosions.filter((e) => world.t - e.t < 1.5);

  // walkers on the pavements (people sitting at cafés or on the beach are counted apart, in life.js);
  // they appear closer in than they used to and are let go sooner, so the streets around you are busier
  world.peds = world.peds.filter((e) => e.life || e.cop || e.state === 'dead' || Math.hypot(e.x - p.x, e.z - p.z) < 165);
  let walkers = 0;
  for (const e of world.peds) if (!e.life) walkers++;
  // busy where the city is busy (main streets, squares, the market, the promenade), quiet side streets, empty ones at night:
  // a spot is taken with the chance of how busy it is (sim/folk.js), and the style comes from the place and the hour
  const hour = world.hour ?? null, night = hour != null && (hour >= 21 || hour < 5);
  // where street life is thick (the market, a match on) the walkers leave room for the sellers, browsers and fans
  const packed = map.origin ? packedHere(world) : false;
  const want = Math.round(CAPS.peds * (night ? 0.75 : 1) * (packed ? 0.5 : 1));
  for (let n = 0, made = 0; n < 8 && made < 3 && walkers < want && world.peds.length < PED_CAP - 4; n++) {
    const s = randomRoadPointNear(map, p.x, p.z, fill ? 8 : 38, 120, rng);
    if (!s) continue;
    const side = rng() < 0.5 ? 1 : -1, off = pavementOffset(s.road) * side;
    const x = s.x - Math.cos(s.dir) * off, z = s.z + Math.sin(s.dir) * off;
    const pl = map.origin ? placeAt(map, x, z, hour) : null;
    if (pl && rng() > pl.busy) continue;
    const style = pl ? pickFrom(mixFor(pl.zone, pl.ctx, hour), rng()) : undefined;
    const lead = spawnPed(world, x, z, style ? { style } : {});
    made++; walkers++;
    // friends, couples, a few colleagues: groups of 2-4 walking together
    if (pl && rng() < (pl.busy > 0.6 ? 0.38 : 0.15) && !lead.tough) {
      const k = rng() < 0.6 ? 1 : rng() < 0.7 ? 2 : 3;
      for (let i = 0; i < k && world.peds.length < PED_CAP - 4; i++) {
        const st = rng() < 0.6 ? lead.style : pickFrom(mixFor(pl.zone, pl.ctx, hour), rng());
        const f = spawnPed(world, x + (i + 1) * 0.6, z, { style: st === 'tough' ? 'local' : st, noTough: true });
        f.lead = lead; f.leadOff = { side: (i % 2 ? -1 : 1) * (0.62 + 0.6 * Math.floor(i / 2)), back: i >= 2 ? 0.9 : 0.1 * i };
        f.arm = null; walkers++;
      }
    }
  }

  let civil = 0;
  for (const v of world.vehicles) if (v.driver !== 'cop' && v.driver !== 'block' && !v.parkSpot) civil++;   // (kerbside parking in parking.js, switched off, had its own cap)
  for (let n = 0; n < 2 && civil < CAPS.civilVehicles && world.vehicles.length < CAPS.vehicles; n++) {
    const s = randomRoadPointNear(map, p.x, p.z, fill ? 14 : 60, 150, rng);
    if (!s) continue;
    if (s.road.width < 9 && rng() < 0.4) continue;   // busier main streets, quieter side streets (same total)
    if (s.road.noCars) continue;   // no traffic on the pedestrian market streets
    let type = pickType(rng, s.road.width);
    if (type === 'police' && world.vehicles.some((o) => o.type === 'police')) type = 'car';
    const parked = type === 'tank' || (type !== 'bus' && type !== 'police' && rng() < 0.3);
    if (type === 'tank' && world.vehicles.some((o) => o.type === 'tank')) type = 'car';
    const flip = rng() < 0.5;
    const yaw = s.dir + (flip ? Math.PI : 0);
    // right-hand side of the direction of travel
    const lane = parked ? s.road.width / 2 + 0.4 : s.road.width >= 9 ? s.road.width / 4 : 1.3;
    const x = s.x - Math.cos(yaw) * lane, z = s.z + Math.sin(yaw) * lane;
    if (world.vehicles.some((o) => Math.hypot(o.x - x, o.z - z) < 9)) continue;
    if (offLimits(map, x, z)) continue;   // never on the beach or the promenade
    if (parked && s.road.width < 7) type = rng() < 0.5 ? 'moped' : 'scooter';
    const v = spawnVehicle(world, type, x, z, yaw, parked ? null : 'ai');
    if (!parked) v.speed = 5;
    civil++;
  }

  spawnProps(world, rng);

  let weapons = 0;
  for (const k of world.pickups) if (k.kind !== 'cash') weapons++;
  if (weapons < CAPS.weaponPickups) {
    const s = randomRoadPointNear(map, p.x, p.z, 25, 120, rng);
    if (s) {
      const r = rng();
      const kind = r < 0.08 ? 'bat' : r < 0.22 ? 'pistol' : r < 0.36 ? 'shotgun' : r < 0.5 ? 'smg' : r < 0.58 ? 'minigun' : r < 0.67 ? 'flame' : r < 0.82 ? 'grenades' : r < 0.91 ? 'rocket' : 'health';
      const off = (s.road.width / 2 + 1.2) * (rng() < 0.5 ? 1 : -1);
      world.pickups.push({ id: world.nextId++, kind, x: s.x - Math.cos(s.dir) * off, z: s.z + Math.sin(s.dir) * off, born: world.t });
    }
  }
}
