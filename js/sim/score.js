// Heat (how hard the police chase you), chaos score, and the list of things that happened this step.
export const HEAT_LEVELS = [0, 20, 60, 120, 200, 300];
export const COPS_PER_LEVEL = [0, 1, 2, 4, 6, 8];
export const MAX_HEAT = 360;

export function heatLevel(world) {
  let level = 0;
  for (let i = 0; i < HEAT_LEVELS.length; i++) if (world.heat >= HEAT_LEVELS[i]) level = i;
  return level;
}

export function addHeat(world, amount) {
  if (amount <= 0) return;
  world.heat = Math.min(MAX_HEAT, world.heat + amount);
  world.lastCrimeT = world.t;
}

// Chaos that comes quickly after more chaos counts double, triple... up to five times: a combo.
export const COMBO_TIME = 3;
export function comboMult(world) {
  return world.t - (world.comboT ?? -1e9) < COMBO_TIME ? Math.min(5, 1 + Math.floor(((world.combo || 1) - 1) / 3)) : 1;
}

export function crime(world, heat, chaos) {
  addHeat(world, heat);
  if (chaos > 0) {
    world.combo = world.t - (world.comboT ?? -1e9) < COMBO_TIME ? (world.combo || 0) + 1 : 1;
    world.comboT = world.t;
    world.chaos += chaos * comboMult(world);
  }
}

export function emit(world, type, x, z, extra) {
  world.events.push({ type, x, z, ...extra });
}
