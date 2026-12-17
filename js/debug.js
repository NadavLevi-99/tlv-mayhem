// The debug switchboard: turn single things off to measure what each one costs (.work/perf2/bench2.cjs).
// In the address:  ?off=crowd,traffic,shadows   (names below)   ?cars=glb|proc|box   ?seed=123 (the same city every time)
// While playing (browser console): __game.debug.off.crowd = true   (the "live" ones change at once; the others need
// a reload because they are left out while the city is built).
// Nothing is off normally: every check in the game is a plain property read on an empty object, so it costs nothing.
// The sim reads the same object as world.off (main.js sets it), so sim files never touch the page.
export const SWITCHES = {
  // drawing
  crowd: 'live: the 3D people',
  pets: 'live: dogs and cats',
  extras: 'live: street life extras (café tables, towels, beach things, speech bubbles, job markers, surfers)',
  traffic: 'live: traffic cars are not drawn',
  parked: 'live: parked / empty vehicles are not drawn',
  signs: 'reload: shop signs with real names and street-name signs',
  plates: 'reload: house-number plates',
  furniture: 'reload: street furniture (chairs, tables, bins, lamps, hydrants, bike docks...)',
  stalls: 'reload: market stalls',
  details: 'reload: building details (balconies, AC units, roof clutter, laundry, flags)',
  trees: 'reload: trees',
  parks: 'reload: park and key-place details (fountains, benches, statues...)',
  markings: 'reload: road markings and bike lanes',
  shadows: 'live: real shadows (medium / high)',
  post: 'live: post-processing (bloom, colour grading, FXAA)',
  nightlights: 'live: night lights (street lamps, windows, headlight glow)',
  sky: 'live: the sky dome and clouds',
  sea: 'live: the sea',
  fx: 'live: particles and effects (smoke, sparks, bullet streaks, impacts)',
  // the game's own work (sim)
  simcrews: 'live: rival crews, action missions, races, fight club, heists',
  simpolice: 'live: police, wanted level, chases, helicopter',
  simpeds: 'live: people walking about (they stand still)',
  simtraffic: 'live: traffic driving (cars stand still)',
  simprops: 'live: prop physics (flying furniture, gas cans, fire)',
  audio: 'live: all sound (engine, radio, chase music, police)',
  hud: 'live: HUD, minimap, GPS, chase meter, crosshair',
};

export const OFF = Object.create(null);
export const DEBUG = { off: OFF, cars: '', seed: 0, switches: SWITCHES };

try {
  const q = new URLSearchParams(globalThis.location?.search || '');
  for (const k of (q.get('off') || '').split(',')) if (k && k in SWITCHES) OFF[k] = true;
  if (/^(glb|proc|box)$/.test(q.get('cars') || '')) DEBUG.cars = q.get('cars');
  if (q.get('cars') === '0') DEBUG.cars = 'proc';   // (the older switch)
  const s = parseInt(q.get('seed'), 10);
  if (s > 0) DEBUG.seed = s;
} catch { /* not in a page */ }
