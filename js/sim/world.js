// The whole game state and the one function that moves it forward in time.
import { clamp, makeRng, turnTowards } from './geom.js';
import { nearestRoad, nearestHospital, resolveCircle } from './map.js';
import { emit } from './score.js';
import { attack, throwGrenade, nextWeapon, stepProjectiles, stepPickups, stepAim } from './combat.js';
import { stepDebris } from './debris.js';
import { stepVehicles, tryEnterExit } from './vehicle.js';
import { stepPeds } from './ped.js';
import { stepHeat } from './heat.js';
import { stepSpawn } from './spawn.js';
import { stepProps } from './props.js';
import { stepHeli } from './heli.js';
import { stepMissions, newStats } from './missions.js';
import { stepCats } from './cats.js';
import { stepCast } from './cast.js';
import { stepLife } from './life.js';
import { stepFire } from './fire.js';
import { stepIsrael } from './israel.js';
import { stepActivities } from './activities.js';
import { stepHeist } from './heist.js';
import { stepGear } from './economy.js';
import { stepActions } from './actions.js';
import { capCrewHeat } from './crews.js';

export const MAX_DT = 0.05;
export const WALK_SPEED = 4, RUN_SPEED = 8, SPRINT_SPEED = 10.5;   // (Shift sprints)
export const RESPAWN_DELAY = 3;

// in the real game (not in the small test worlds) you always have a pistol on you: robbing works from minute one
function starterGun(world) { const p = world.player; if (world.autoSpawn && !(p.weapons.pistol > 0)) { p.weapons.pistol = 36; if (p.weapon === 'fist') p.weapon = 'pistol'; } }
const freshWeapons = () => ({ fist: true, bat: false, pistol: 0, shotgun: 0, smg: 0, minigun: 0, flame: 0, rocket: 0, grenades: 0 });

export function createWorld(map, seed = 1, opts = {}) {
  const rng = makeRng(seed);
  const world = {
    map, t: 0, rng, nextId: 1,
    peds: [], vehicles: [], projectiles: [], props: [], heli: null, cats: [], stats: newStats(), mission: null, explosions: [], pickups: [], shots: [], events: [],
    heat: 0, chaos: 0, money: 0, lastCrimeT: -1000, camYaw: 0,
    autoSpawn: opts.populate !== false, spawnT: 0, copSpawnT: 0, blockT: 0, bustT: 0, busted: false, respawnT: 0, deathWhy: '',
  };
  // start on Dizengoff if the map has it
  let start = null;
  const diz = map.roads.filter((r) => /Dizengoff/i.test(r.name)).sort((a, b) => b.pts.length - a.pts.length)[0];
  if (diz) { const m = diz.pts[Math.floor(diz.pts.length / 2)]; start = nearestRoad(map, m[0], m[1]); }
  if (!start) start = nearestRoad(map, map.w / 2, map.h / 2);
  world.player = {
    id: 0, x: start.x, z: start.z, yaw: start.dir, hp: 100, inVehicle: null,
    weapons: freshWeapons(), weapon: 'fist', cooldown: 0, attackT: -10, dead: false, walkPhase: 0, moving: false,
  };
  world.camYaw = start.dir;
  if (opts.populate !== false) {
    // something to play with right at the start
    const kinds = ['bat', 'pistol', 'shotgun', 'grenades', 'smg', 'flame', 'rocket'];
    kinds.forEach((kind, i) => {
      const a = start.dir + (i - 3) * 0.6;
      const r = resolveCircle(map, start.x + Math.sin(a) * 7, start.z + Math.cos(a) * 7, 0.4);
      world.pickups.push({ id: world.nextId++, kind, x: r.x, z: r.z, born: 0 });
    });
    for (let i = 0; i < 60; i++) stepSpawn(world, 0, true);
  }
  starterGun(world);
  return world;
}

export const JUMP_TIME = 0.6, JUMP_HEIGHT = 1.1;
function stepPlayerOnFoot(world, input, dt) {
  const p = world.player;
  if (p.downT > 0) {
    // knocked down (a tackle, a blast): slide to a stop and get back up
    p.downT -= dt; p.moving = false; p.y = 0;
    const k = Math.max(0, 1 - 6 * dt);
    p.kvx = (p.kvx || 0) * k; p.kvz = (p.kvz || 0) * k;
    const r = resolveCircle(world.map, p.x + p.kvx * dt, p.z + p.kvz * dt, 0.4);
    p.x = r.x; p.z = r.z;
    return;
  }
  if (input.jump && world.t - (p.jumpT ?? -10) > JUMP_TIME + 0.1) { p.jumpT = world.t; emit(world, 'jump', p.x, p.z); }
  const k = (world.t - (p.jumpT ?? -10)) / JUMP_TIME;
  p.y = k >= 0 && k < 1 ? 4 * JUMP_HEIGHT * k * (1 - k) : 0;
  const f = clamp(input.moveZ || 0, -1, 1), r = clamp(input.moveX || 0, -1, 1);
  const mag = Math.min(1, Math.hypot(f, r));
  p.moving = mag > 0.1;
  if (!p.moving) {
    if (p.aiming) p.yaw = turnTowards(p.yaw, world.camYaw, 14 * dt);
    else if (Number.isFinite(p.faceYaw)) p.yaw = turnTowards(p.yaw, p.faceYaw, 14 * dt);   // fighting a locked target (combat.js)
    // standing still: still make sure nothing left us inside a wall or in the sea
    const res = resolveCircle(world.map, p.x, p.z, 0.4);
    p.x = res.x; p.z = res.z;
    return;
  }
  const cy = world.camYaw;
  let dx = f * Math.sin(cy) - r * Math.cos(cy), dz = f * Math.cos(cy) + r * Math.sin(cy);
  const len = Math.hypot(dx, dz) || 1;
  dx /= len; dz /= len;
  const speed = (input.run && !p.aiming ? (input.sprint ? SPRINT_SPEED : RUN_SPEED) : WALK_SPEED) * mag;   // aiming: you walk and strafe
  const res = resolveCircle(world.map, p.x + dx * speed * dt, p.z + dz * speed * dt, 0.4);
  p.x = res.x; p.z = res.z;
  p.yaw = turnTowards(p.yaw, p.aiming ? cy : Number.isFinite(p.faceYaw) ? p.faceYaw : Math.atan2(dx, dz), 12 * dt);   // (faceYaw: run and gun at the lock)
  p.walkPhase += speed * dt * 1.8;
}

export function killPlayer(world, why) {
  const p = world.player;
  if (p.dead) return;
  p.dead = true; p.hp = 0;
  if (p.inVehicle) { p.inVehicle.driver = null; p.inVehicle = null; }
  world.respawnT = RESPAWN_DELAY;
  world.deathWhy = why;
  emit(world, why, p.x, p.z, { chaos: world.chaos });
}

export function respawn(world) {
  const p = world.player;
  const h = nearestHospital(world.map, p.x, p.z);
  const r = resolveCircle(world.map, h.x, h.z, 0.4);
  Object.assign(p, { x: r.x, z: r.z, hp: 100, dead: false, inVehicle: null, weapons: freshWeapons(), weapon: 'fist', cooldown: 0, downT: 0 });
  starterGun(world);
  world.heat = 0; world.chaos = 0; world.bustT = 0; world.busted = false;
  world.money = Math.floor(world.money / 2);
  world.lastCrimeT = -1000;
  emit(world, 'respawn', p.x, p.z);
}

const NO_OFF = Object.freeze({});
export function step(world, input, dt) {
  const off = world.off || NO_OFF;   // the debug switchboard (js/debug.js): normally empty
  dt = clamp(Number.isFinite(dt) ? dt : 0, 0, MAX_DT);
  world.t += dt;
  world.events.length = 0;
  const p = world.player;
  if (Number.isFinite(input.camYaw)) world.camYaw = input.camYaw;

  if (p.dead) {
    world.respawnT -= dt;
    if (world.respawnT <= 0) respawn(world);
  } else {
    p.cooldown = Math.max(0, p.cooldown - dt);
    if (input.use) tryEnterExit(world);
    if (input.nextWeapon) nextWeapon(p);
    const boxing = !!world.box;   // a fist fight at the fight club: click and Space are punches and blocks there (sim/boxing.js)
    if (!boxing) stepAim(world, input, dt);   // aim mode, reload, recoil, weapon keys (combat.js)
    if (input.attack && !boxing) attack(world);
    if (input.throwGrenade && !boxing) throwGrenade(world);
    if (!p.inVehicle) stepPlayerOnFoot(world, boxing ? { ...input, jump: false, run: false } : input, dt);
  }
  stepVehicles(world, input, dt);
  stepActivities(world, dt);   // speed cameras, stunt jumps (activities.js)
  stepProjectiles(world, dt);
  capCrewHeat(world);   // a fight with a rival crew stays between you and them (crews.js)
  if (!off.simpolice) { stepHeat(world, dt); stepHeli(world, dt); }
  if (!off.simprops) { stepProps(world); stepDebris(world, dt); }   // (debris.js: street furniture flying about)
  stepCats(world, dt);
  if (world.autoSpawn && !off.simcrews) stepMissions(world, dt);
  if (!off.simpeds) { stepPeds(world, dt); stepLife(world, dt); }
  stepIsrael(world, input, dt);
  stepGear(world, dt);    // upgrades on your car, body armour, the character's perk (economy.js)
  if (!off.simcrews) {
    stepHeist(world, dt);   // hold-ups, the alarm, hot cash, the fancy-car list (heist.js)
    stepActions(world, input, dt);   // rival crews, action missions, races, the fight club (actions.js)
  }
  if (!off.simprops) stepFire(world, dt);
  stepPickups(world);
  if (world.autoSpawn) { stepSpawn(world, dt); stepCast(world, dt); }

  if (!p.dead) {
    if (world.busted) killPlayer(world, 'busted');
    else if (p.hp <= 0) killPlayer(world, 'wasted');
  }
  world.busted = false;
}
