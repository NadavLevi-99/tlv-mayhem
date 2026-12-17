// Which real car model (public/models/cars.glb, render/carglb.js) each vehicle gets and how it is stretched to the
// vehicle's size. Plain logic, no three.js (tests/cars.test.mjs).
// The e-scooters, bicycles, road motorbikes (moped shape 'motorbike') and the tank keep the bodies built in code
// (render/models.js); the city mopeds use the scooter model.
export const BUILT_IN = ['scooter', 'bicycle', 'tank'];
export const BIKES = { moped: 'vespa' };
// which model each body shape uses (variants are picked by the vehicle id), how long / wide it is drawn
// (share of the physics size, the same as the cars built in code) and how tall (share of the even scale)
export const REAL = {
  city: { models: ['hatch'], k: 0.86, kw: 0.9, kh: 1.1 },
  hatch: { models: ['hatch', 'sport2'], k: 0.94, kw: 0.93, kh: 1.1 },
  sedan: { models: ['sedan', 'sport2', 'sedan'], k: 1.05, kw: 0.95, kh: 1.1 },
  suv: { models: ['suv'], k: 1.03, kw: 0.98, kh: 1.05 },
  luxsuv: { models: ['suv'], k: 1.1, kw: 1.02, kh: 1.06 },
  van: { models: ['van'], k: 1.08, kw: 1.04, kh: 0.92 },
  coupe: { models: ['muscle', 'sport'], k: 1.02, kw: 0.97, kh: 0.97 },
  cabrio: { models: ['cabrio'], k: 0.98, kw: 0.96, kh: 1.0 },
  pickup: { models: ['pickup'], k: 1.15, kw: 1.0, kh: 1.0 },
  saloon: { models: ['sedan'], k: 1.14, kw: 0.98, kh: 1.1 },
  taxi: { models: ['sedan'], k: 1.02, kw: 0.95, kh: 1.1 },
  police: { models: ['sport2'], k: 1.02, kw: 0.96, kh: 1.1 },
  policesuv: { models: ['suv'], k: 1.0, kw: 0.98, kh: 1.0 },
  sherut: { models: ['minibus'], k: 1.0, kw: 0.98, kh: 1.0 },
  bus: { models: ['bus'], k: 1.0, kw: 0.98, kh: 0.92, paint: 0xf1f2ee, paint2: 0x1f8a55 },   // white with the green band
};
// the look key for a vehicle: police cars that are SUVs have their own entry
export const realKey = (type, shape) => (type === 'police' ? (shape === 'suv' ? 'policesuv' : 'police') : type === 'taxi' || type === 'sherut' || type === 'bus' ? type : type === 'car' ? shape : null);
// the model name for a look and a vehicle id; null when there is none (the built-in body is used)
export function pickModel(key, id, have) {
  const e = key && REAL[key];
  if (!e) return null;
  const m = e.models[Math.abs(id | 0) % e.models.length];
  return have(m) ? m : null;
}
// how a model is stretched to the vehicle's size: x/y/z scale
export function fitScale(info, key, T) {
  const e = REAL[key], L = T.len * e.k, W = T.wid * e.kw;
  const sx = W / info.wid, sz = L / info.len, sy = ((sx + sz) / 2) * e.kh;
  return { sx, sy, sz, L, W };
}

