// The people of Tel Aviv: who walks where, and what they wear. Pure logic (no DOM, no three.js).
// A person's look comes from a STYLE (yoga set, all black, hipster, tech worker, beachwear, soldier on leave...)
// picked from the neighbourhood's mix and the hour, and the person's own stable dice (their id), so the same
// person always looks the same. Skin tones are mixed the same way everywhere and never depend on the style.
// No brands or logos anywhere: colours and shapes only.
import { zoneAt, toXZ } from './plan.js';
import { coastAt, nearestRoad, shoreAt } from './map.js';

const dice = (id, k) => { const v = Math.sin(id * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };

export const SKIN_TONES = [0xf3d0b0, 0xe8b98f, 0xd4a072, 0xb67d52, 0x8d5a3a, 0x5e3b25];
const HAIR = { black: 0x141110, dark: 0x2a1d14, brown: 0x5a3a22, light: 0x9a6a3a, blond: 0xd0aa62, red: 0x9a3e1e, grey: 0xa9a7a3, white: 0xe2e0dc };
const NATURAL = [HAIR.black, HAIR.dark, HAIR.dark, HAIR.brown, HAIR.brown, HAIR.light, HAIR.blond, HAIR.red];

// palettes
const PASTEL = [0xd9c2e9, 0xbfe3d0, 0xf3c6c6, 0xc8d8f0, 0xf2e3b8, 0xe9d6c6];
const SPORTY = [0x111111, 0x2c3e50, 0x6b7f5a, 0x7a2f3b, 0xc9b8a6, 0x8fa3b8, 0xe7dccb, 0x4d4a6b];
const BRIGHT = [0xd94f4f, 0x4f86d9, 0xf2f2f2, 0xe8b23a, 0x58b368, 0xf08a4b, 0x2bb3b1, 0xff8fb0, 0x9fd36b, 0x1f3f7a, 0xffffff, 0x3a3a3a];
const THRIFT = [0xc99a2e, 0x6b4a2a, 0x5c6b3c, 0x7a2e2e, 0x2f4f5a, 0xb5653a, 0x8a7a5a, 0x3b3b3b];
const LINEN = [0xf4efe4, 0xe9dfc9, 0xd8c8a8, 0xf8f6f0, 0xcdbfa3, 0xb9c4b0];
const DENIM = [0x3a5a8a, 0x2d4a73, 0x5b7aa6, 0x24406b];
const OFFICE = [0xf2f2f2, 0xc8d8f0, 0xdfe6ee, 0xb7c3cf, 0x2f3b4f, 0x8a95a5];
const DARK = [0x1a1a1f, 0x232733, 0x2f2f38, 0x3a3f4a];
const NEON = [0xff5a1f, 0x2bb3b1, 0xf4e04d, 0xff8fb0, 0x111111, 0x7be04a, 0x3d7bff];
const SWIM = [0xe53935, 0x1e88e5, 0x111111, 0xff7eb6, 0x43a047, 0xfdd835, 0xff8a3d, 0x26c6da];
const OLIVE = 0x5d6b3e, OLIVE_DARK = 0x4b5733;

const pick = (arr, u) => arr[Math.floor(u * arr.length) % arr.length];

// Every style: who (female share, older share, heavier share), how fast, and what they wear (dress(L, u) fills it in).
// u(k) is that person's own dice.
export const STYLES = {
  local: { female: 0.5, old: 0.12, heavy: 0.15, dress(L, u) {
    L.top = pick(BRIGHT, u(1)); L.legs = L.female ? pick(['long', 'shorts', 'skirt', 'long'], u(2)) : pick(['long', 'shorts', 'shorts'], u(2));
    L.pants = L.legs === 'skirt' ? pick(BRIGHT.concat(DARK), u(3)) : pick(DENIM.concat([0x3b3b3b, 0xc8b48a, 0x6b5a45]), u(3));
    L.long = u(4) < 0.2; if (u(5) < 0.18) L.carry.push('phone'); if (u(6) < 0.15) L.carry.push('coffee'); if (u(7) < 0.16) L.carry.push(L.female ? 'handbag' : 'backpack');
    if (!L.female && u(8) < 0.1) { L.hat = 'kippah'; L.hatC = pick([0x1a1a1a, 0xf2f2f2, 0x1f3f7a, 0x6a4c93, 0x2e7d32], u(9)); }   // a knitted kippah, everyday
    else if (u(8) < 0.22) { L.hat = 'cap'; L.hatC = pick(BRIGHT, u(9)); }
  } },
  yoga: { female: 0.85, old: 0.05, heavy: 0.03, speed: 1.08, dress(L, u) {
    // the matching athleisure set: top and leggings in the same colour, white trainers, bun, iced coffee or a tote
    const c = pick(SPORTY.concat(PASTEL), u(1));
    L.top = c; L.pants = L.female ? c : 0x1a1a1a; L.legs = L.female ? 'leggings' : 'shorts'; L.topKind = L.female ? 'tank' : 'tee';
    L.shoe = 0xf4f4f4; if (L.female) L.hair.kind = u(2) < 0.6 ? 'bun' : 'pony';
    if (u(3) < 0.5) L.carry.push('icecoffee'); if (u(4) < 0.4) L.carry.push('tote'); else if (u(4) < 0.55) L.carry.push('mat');
    if (u(5) < 0.4) L.glasses = 'sun';
  } },
  black: { female: 0.55, old: 0.06, heavy: 0.08, dress(L, u) {
    L.top = pick([0x111111, 0x161616, 0x1c1c1f], u(1)); L.pants = 0x141414; L.shoe = 0x0e0e0e;
    L.legs = L.female ? pick(['long', 'skirt', 'dress', 'long'], u(2)) : 'long'; L.long = u(3) < 0.35;
    if (u(4) < 0.3) L.glasses = 'sun'; if (u(5) < 0.25) L.carry.push('tote'); if (u(6) < 0.2) L.carry.push('phone');
    if (L.female && u(7) < 0.4) L.hair.kind = 'long';
  } },
  jeansTee: { female: 0.12, old: 0.05, heavy: 0.15, dress(L, u) {
    // short jeans and a t-shirt, trainers: the default Tel Aviv guy
    L.top = pick(BRIGHT, u(1)); L.legs = 'shorts'; L.pants = pick(DENIM, u(2)); L.shoe = pick([0xf2f2f2, 0x222222, 0x3a5a8a], u(3));
    if (u(4) < 0.22) { L.hat = u(5) < 0.3 ? 'capBack' : 'cap'; L.hatC = pick(BRIGHT, u(6)); }
    if (u(7) < 0.25) L.carry.push('phone'); if (!L.female && u(8) < 0.3) L.beard = 'stubble';
  } },
  boho: { female: 0.75, old: 0.1, heavy: 0.06, dress(L, u) {
    L.top = pick(LINEN, u(1)); L.pants = pick(LINEN, u(2)); L.legs = L.female ? pick(['longskirt', 'long', 'dress'], u(3)) : 'long';
    L.shoeKind = 'sandal'; L.shoe = 0x8a6a48; L.long = u(4) < 0.4;
    if (u(5) < 0.3) { L.hat = 'sunhat'; L.hatC = 0xe8d6a8; } if (u(6) < 0.45) L.carry.push('tote'); if (L.female) L.hair.kind = u(7) < 0.6 ? 'long' : 'curly';
  } },
  oversize: { female: 0.6, old: 0.02, heavy: 0.05, dress(L, u) {
    // oversized tee and bike shorts
    L.top = pick(BRIGHT.concat(PASTEL), u(1)); L.topKind = 'big'; L.legs = L.female ? 'bike' : 'shorts'; L.pants = L.female ? 0x151515 : pick(DARK, u(2));
    L.shoe = 0xf4f4f4; if (u(3) < 0.35) L.carry.push('tote'); else if (u(3) < 0.6) L.carry.push('icecoffee');
    if (u(4) < 0.3) L.glasses = 'sun';
  } },
  hipster: { female: 0.45, old: 0.04, heavy: 0.06, dress(L, u) {
    L.top = pick(THRIFT, u(1)); L.pants = pick(THRIFT.concat(DENIM), u(2)); L.legs = L.female ? pick(['long', 'skirt', 'long'], u(3)) : 'long';
    if (u(4) < 0.5) { L.hat = 'beanie'; L.hatC = pick(THRIFT, u(5)); }
    if (!L.female) L.beard = u(6) < 0.45 ? 'stache' : u(6) < 0.85 ? 'beard' : null;
    L.tattoo = u(7) < 0.55; if (u(8) < 0.6) L.carry.push('tote'); if (u(9) < 0.25) L.carry.push('camera'); if (u(10) < 0.35) L.glasses = 'round';
    L.shoe = pick([0x6b4a2a, 0x222222, 0xe8e0d0], u(11));
  } },
  skater: { female: 0.25, old: 0, heavy: 0.03, speed: 1.1, dress(L, u) {
    L.top = pick(BRIGHT.concat(THRIFT), u(1)); L.topKind = 'big'; L.legs = u(2) < 0.5 ? 'long' : 'shorts'; L.pants = pick([0x3b3b3b, 0x6b5a45, 0x24406b, 0xc8b48a], u(3));
    if (u(4) < 0.6) { L.hat = u(5) < 0.5 ? 'capBack' : 'beanie'; L.hatC = pick(BRIGHT, u(6)); } L.carry.push('board'); L.shoe = pick([0x222222, 0xb03a2e, 0xf2f2f2], u(7));
  } },
  tech: { female: 0.4, old: 0.04, heavy: 0.15, speed: 1.05, dress(L, u) {
    // business casual near the towers: chinos, a light shirt, lanyard, laptop backpack, coffee to go
    L.top = pick(OFFICE, u(1)); L.pants = pick([0xc8b48a, 0x2f3b4f, 0x8a8f99, 0x3b3b3b], u(2)); L.legs = 'long'; L.long = u(3) < 0.35; L.topKind = 'shirt';
    L.lanyard = u(4) < 0.75; if (u(5) < 0.7) L.carry.push('backpack'); if (u(6) < 0.35) L.carry.push('coffee'); if (u(7) < 0.3) L.glasses = 'round';
    L.shoe = pick([0xf2f2f2, 0x3a3a3a, 0x6b4a2a], u(8)); if (!L.female && u(9) < 0.4) L.beard = 'stubble';
  } },
  suit: { female: 0.3, old: 0.1, heavy: 0.18, speed: 1.08, dress(L, u) {
    L.top = pick([0x1f2633, 0x2b2f3a, 0x3a3f4a, 0x2a2a2a], u(1)); L.pants = L.top; L.legs = L.female && u(2) < 0.4 ? 'skirt' : 'long'; L.long = true; L.topKind = 'jacket';
    L.collar = 0xf4f4f4; L.lanyard = u(3) < 0.35; L.carry.push(u(4) < 0.5 ? 'laptop' : 'phone'); L.shoe = 0x15110e;
  } },
  elegant: { female: 0.7, old: 0.15, heavy: 0.05, speed: 0.92, dress(L, u) {
    L.top = pick([0xf6f1e7, 0x1a1a1a, 0xc23b3b, 0x2f4f7a, 0xe8c8b8, 0x6a8a6a], u(1)); L.pants = L.top;
    L.legs = L.female ? pick(['dress', 'dress', 'longskirt', 'long'], u(2)) : 'long'; if (!L.female) { L.pants = pick([0xe9dfc9, 0x2a2a2a, 0x8a8f99], u(3)); L.topKind = 'shirt'; }
    L.glasses = u(4) < 0.7 ? 'sun' : null; if (L.female && u(5) < 0.55) L.carry.push('shopbags'); else if (u(5) < 0.7) L.carry.push('handbag');
    L.shoe = L.female ? pick([0xc8a878, 0x111111, 0xb03a2e], u(6)) : 0x6b4a2a; if (L.female) L.hair.kind = 'long';
    L.smallDog = u(7) < 0.35;
  } },
  beach: { female: 0.5, old: 0.08, heavy: 0.1, speed: 0.9, dress(L, u) {
    // beachwear (sporty): swimsuits, board shorts, a sarong, flip-flops; paddles, a surfboard, a towel
    const c = pick(SWIM, u(1));
    L.topKind = 'swim'; L.legs = 'swim'; L.top = L.female ? c : L.skin; L.pants = c; L.shoeKind = 'flip'; L.shoe = pick(SWIM, u(2));
    if (L.female && u(3) < 0.3) L.sarong = pick(PASTEL.concat(SWIM), u(4));
    if (u(5) < 0.55) L.glasses = 'sun'; if (u(6) < 0.25) { L.hat = 'sunhat'; L.hatC = 0xf2e2b0; }
    const k = u(7); if (k < 0.22) L.carry.push('paddles'); else if (k < 0.34) L.carry.push('surf'); else if (k < 0.55) L.carry.push('towel');
  } },
  runner: { female: 0.45, old: 0.08, heavy: 0, speed: 1, dress(L, u) {
    L.top = pick(NEON, u(1)); L.topKind = L.female ? 'tank' : u(2) < 0.5 ? 'tank' : 'tee'; L.pants = 0x151515; L.legs = L.female && u(3) < 0.5 ? 'leggings' : 'shorts';
    L.shoe = pick(NEON, u(4)); if (u(5) < 0.4) { L.hat = u(6) < 0.5 ? 'cap' : 'band'; L.hatC = pick([0xffffff, 0x111111, 0xff5a1f], u(7)); }
    if (L.female) L.hair.kind = 'pony'; if (u(8) < 0.5) L.glasses = 'sun'; L.watch = true;
  } },
  cyclist: { female: 0.3, old: 0.05, heavy: 0.02, dress(L, u) {
    L.top = pick(NEON, u(1)); L.topKind = 'tee'; L.pants = 0x111111; L.legs = 'bike'; L.hat = 'helmet'; L.hatC = pick([0xffffff, 0x111111, 0xd94f4f, 0x3d7bff], u(2)); L.glasses = 'sun';
  } },
  oldman: { female: 0, old: 1, heavy: 0.45, speed: 0.72, dress(L, u) {
    // shorts, a short-sleeved button shirt or a white vest, sandals; a newspaper; at the backgammon board
    L.top = u(1) < 0.3 ? 0xf6f6f2 : pick([0xd8c8a8, 0xc8d8f0, 0xe8e2d0, 0x9fb4a0, 0xb8a6c8], u(1)); L.topKind = u(1) < 0.3 ? 'tank' : 'shirt';
    L.legs = u(2) < 0.6 ? 'shorts' : 'long'; L.pants = pick([0xc8b48a, 0x8a7a5a, 0x6b6f78, 0x2f3b4f], u(3)); L.shoeKind = 'sandal'; L.shoe = 0x5a3a22;
    if (u(4) < 0.35) { L.hat = u(5) < 0.5 ? 'cap' : 'flat'; L.hatC = pick([0xf2f2f2, 0x6b5a45, 0x2f3b4f], u(6)); } if (u(7) < 0.4) L.carry.push('paper');
    if (u(8) < 0.3) L.beard = 'stache'; if (u(9) < 0.25) L.glasses = 'round';
  } },
  oldwoman: { female: 1, old: 1, heavy: 0.4, speed: 0.7, dress(L, u) {
    L.top = pick([0xc27ba0, 0x7a9cc6, 0xe0c080, 0x9a6ab0, 0xd88a6a, 0x6fa88a, 0xf0e0e8], u(1)); L.legs = u(2) < 0.55 ? 'longskirt' : 'long';
    L.pants = pick([0x2f3b4f, 0x5a4a5a, 0x6b5a45, 0x3b3b3b], u(3)); L.hair.kind = 'short'; L.hair.c = u(4) < 0.4 ? HAIR.grey : u(4) < 0.7 ? 0x8a3e2a : HAIR.white;
    if (u(5) < 0.4) L.carry.push('trolley'); else if (u(5) < 0.75) L.carry.push('handbag'); if (u(6) < 0.4) L.glasses = 'round';
  } },
  religious: { female: 0.5, old: 0.15, heavy: 0.15, dress(L, u) {
    // part of the normal mix: kippah or a black hat, white shirt, tzitzit; modest skirts and head coverings
    if (!L.female) {
      L.top = 0xf6f6f2; L.topKind = 'shirt'; L.pants = 0x15151a; L.legs = 'long'; L.long = u(1) < 0.6; L.tzitzit = true;
      if (u(2) < 0.35) { L.hat = 'fedora'; L.hatC = 0x111111; } else { L.hat = 'kippah'; L.hatC = u(3) < 0.6 ? 0x111111 : pick([0x1f3f7a, 0xf2f2f2, 0x6a4c93], u(4)); }
      L.beard = u(5) < 0.6 ? 'beard' : null; L.shoe = 0x111111;
    } else {
      L.top = pick([0x2f3b4f, 0x6b7f9a, 0xe8e2d0, 0x5a4a6a, 0x1a1a1f], u(1)); L.long = true; L.legs = 'longskirt'; L.pants = pick([0x1f2633, 0x2f2f38, 0x3a4a6a], u(2));
      L.hat = u(3) < 0.8 ? 'scarf' : null; L.hatC = pick([0x6a3a5a, 0x2f4f5a, 0x8a6a48, 0x1a1a1a, 0x5a6a8a], u(4)); L.shoe = 0x1a1a1a;
      if (u(5) < 0.3) L.carry.push('stroller'); else if (u(5) < 0.55) L.carry.push('handbag');
    }
  } },
  soldier: { female: 0.3, old: 0, heavy: 0.03, speed: 1.05, safe: true, dress(L, u) {
    // a soldier going home for the weekend: olive uniform, boots, the huge backpack
    L.top = OLIVE; L.pants = OLIVE; L.legs = 'long'; L.long = u(1) < 0.5; L.shoe = 0x1a1a1a; L.shoeKind = 'boot'; L.uniform = true;
    L.carry.push(u(2) < 0.75 ? 'bigpack' : 'duffel'); if (u(3) < 0.25) L.carry.push('phone'); if (L.female) L.hair.kind = 'pony';
    L.belt = OLIVE_DARK;
  } },
  parent: { female: 0.6, old: 0.02, heavy: 0.08, speed: 0.85, safe: true, dress(L, u) {
    // a mum or dad with a stroller or a baby in a carrier (protected scenery)
    STYLES[u(1) < 0.5 ? 'yoga' : 'local'].dress(L, (k) => u(k + 20));
    L.carry = L.carry.filter((c) => c === 'icecoffee' || c === 'coffee');
    L.carry.push(u(2) < 0.72 ? 'stroller' : 'babycarrier');
    L.babyC = pick([0xbfe3d0, 0xf3c6c6, 0xc8d8f0, 0xf2e3b8], u(3));
  } },
  tourist: { female: 0.5, old: 0.25, heavy: 0.2, speed: 0.8, dress(L, u) {
    L.top = pick(BRIGHT.concat(PASTEL), u(1)); L.legs = 'shorts'; L.pants = pick([0xc8b48a, 0x8a8f99, 0x6b7f5a, 0x3a5a8a], u(2));
    L.hat = u(3) < 0.45 ? 'sunhat' : u(3) < 0.7 ? 'cap' : null; L.hatC = u(3) < 0.45 ? 0xf2e2b0 : pick(BRIGHT, u(4));
    L.carry.push('camera'); if (u(5) < 0.55) L.carry.push('backpack'); if (u(6) < 0.3) { L.shoeKind = 'sandal'; L.socks = true; }
    if (u(7) < 0.5) L.glasses = 'sun';
  } },
  shopper: { female: 0.65, old: 0.35, heavy: 0.25, speed: 0.75, dress(L, u) {
    STYLES.local.dress(L, (k) => u(k + 30));
    L.carry = L.carry.filter((c) => c !== 'backpack');
    if (u(1) < 0.4) L.carry.push('trolley'); else L.carry.push('shopbags');
  } },
  vendor: { female: 0.2, old: 0.25, heavy: 0.35, dress(L, u) {
    L.top = pick([0xf2f2f2, 0x3a3a3a, 0xd94f4f, 0x4f86d9, 0x58b368, 0xe8b23a], u(1)); L.legs = u(2) < 0.5 ? 'long' : 'shorts'; L.pants = pick([0x3b3b3b, 0x6b5a45, 0x2d3a55], u(3));
    L.apron = pick([0xf4f4f0, 0x2e7d32, 0x1f3f7a, 0x8a3b1e], u(4)); if (u(5) < 0.35) { L.hat = 'cap'; L.hatC = pick(BRIGHT, u(6)); }
    if (!L.female && u(7) < 0.4) L.beard = 'stubble';
  } },
  busker: { female: 0.35, old: 0.1, heavy: 0.05, dress(L, u) {
    STYLES[u(1) < 0.5 ? 'boho' : 'hipster'].dress(L, (k) => u(k + 40));
    L.carry = ['guitar'];
  } },
  downluck: { female: 0.2, old: 0.35, heavy: 0, speed: 0.7, dress(L, u) {
    // someone having a hard time: worn layers, plain and dignified
    L.top = pick([0x5a5248, 0x4a4f55, 0x6b5a45, 0x3f4a3a], u(1)); L.long = true; L.legs = 'long'; L.pants = pick([0x3b3b3b, 0x4a3b2a, 0x2d3a55], u(2));
    L.shoe = 0x3a332c; if (u(3) < 0.5) { L.hat = 'beanie'; L.hatC = pick([0x3a3a3a, 0x5a3a2a, 0x2f3b4f], u(4)); } if (!L.female) L.beard = 'beard';
  } },
  night: { female: 0.55, old: 0.02, heavy: 0.06, dress(L, u) {
    // going out: dark clothes, a shirt or a dress, a drink in hand
    L.top = pick([0x111111, 0xf2f2f2, 0x7a2e2e, 0x2a2a3a, 0xc23b3b, 0x1f3f7a], u(1)); L.pants = pick([0x111111, 0x24406b, 0x2a2a2a], u(2));
    L.legs = L.female ? pick(['dress', 'skirt', 'long'], u(3)) : 'long'; if (L.female) L.pants = L.legs === 'dress' ? L.top : L.pants;
    if (u(4) < 0.4) L.carry.push('beer'); L.tattoo = u(5) < 0.25; if (L.female) L.hair.kind = 'long';
  } },
  courier: { female: 0.1, old: 0, heavy: 0.05, dress(L, u) {
    L.top = 0x5ec8f2; L.pants = 0x2f2f38; L.legs = 'long'; L.hat = 'helmet'; L.hatC = 0x2a8fc0;
  } },
  fanY: { female: 0.25, old: 0.05, heavy: 0.2, dress(L, u) { fan(L, u, 0xf2d01e, 0x1f4fa8); } },
  fanR: { female: 0.25, old: 0.05, heavy: 0.2, dress(L, u) { fan(L, u, 0xd42a2a, 0xf4f4f4); } },
  steward: { female: 0.2, old: 0.05, heavy: 0.3, dress(L, u) { L.top = 0xd8ff3a; L.topKind = 'tee'; L.pants = 0x1f2633; L.legs = 'long'; L.long = u(1) < 0.3; } },
  artik: { female: 0, old: 0.1, heavy: 0.2, dress(L) { L.top = 0xffffff; L.hat = 'cap'; L.hatC = 0xffffff; L.legs = 'shorts'; L.pants = 0x24406b; } },
  cop: { female: 0.2, old: 0, heavy: 0.1, dress(L) {
    L.top = 0x8fb8e8; L.pants = 0x1c2b4a; L.legs = 'long'; L.hat = 'cap'; L.hatC = 0x1c2b4a; L.shoe = 0x111111; L.copBits = true; L.belt = 0x111111;
  } },
  tough: { female: 0, old: 0, heavy: 0.2, dress(L, u) {
    L.top = u(1) < 0.5 ? 0x111111 : 0xf2f2f2; L.topKind = 'tank'; L.pants = 0x2f2f38; L.legs = 'long'; L.hair.kind = u(2) < 0.5 ? 'buzz' : 'short'; L.hair.c = HAIR.black;
    if (u(3) < 0.6) L.glasses = 'sun'; L.tattoo = u(4) < 0.5; L.beard = u(5) < 0.5 ? 'stubble' : null;
  } },
};
function fan(L, u, main, second) {
  // football fans: club colours only (no names, no crests): shirt, scarf, sometimes a flag or a drum
  const flip = u(1) < 0.25;
  L.top = flip ? second : main; L.sleeve = flip ? main : (u(2) < 0.4 ? second : main); L.legs = u(3) < 0.6 ? 'shorts' : 'long';
  L.pants = pick([0x24406b, 0x2f2f38, 0x3b3b3b, 0xf2f2f2], u(4)); L.scarf = [main, second];
  if (u(5) < 0.3) { L.hat = u(6) < 0.5 ? 'cap' : 'beanie'; L.hatC = u(6) < 0.5 ? main : second; }
  if (u(7) < 0.18) L.carry.push('flag'); L.flagC = [main, second];
}

// what each kind of person does to the pace
export const styleSpeed = (style) => (STYLES[style] && STYLES[style].speed) || 1;
export const isSafeStyle = (style) => !!(STYLES[style] && STYLES[style].safe);

// The look of one person: stable for an id and a style.
export function makeLook(id, style = 'local') {
  const S = STYLES[style] || STYLES.local;
  const u = (k) => dice(id, 300 + k);
  const female = u(0) < S.female, old = u(90) < S.old, heavy = u(91) < S.heavy;
  const L = {
    style, female, old, heavy,
    skin: SKIN_TONES[Math.floor(dice(id, 7) * SKIN_TONES.length) % SKIN_TONES.length],   // mixed everywhere, whatever the style
    tall: (female ? 0.94 : 1) * (0.95 + u(92) * 0.1) * (old ? 0.97 : 1), wide: heavy ? 1.12 : 0.97 + u(93) * 0.06,
    hair: { kind: female ? pick(['long', 'long', 'short', 'bun', 'pony', 'curly'], u(94)) : pick(['short', 'short', 'short', 'curly', 'buzz', 'bald'], u(94)), c: pick(NATURAL, u(95)) },
    top: 0xf2f2f2, topKind: 'tee', sleeve: null, long: false, collar: null, pants: 0x2d3a55, legs: 'long', sarong: null,
    shoe: pick([0x222222, 0xf2f2f2, 0x6b4a2a, 0x3a5a8a], u(96)), shoeKind: 'sneaker', socks: false,
    hat: null, hatC: 0x2a2a2a, glasses: null, beard: null, tattoo: false, lanyard: false, tzitzit: false, apron: null, scarf: null, uniform: false,
    carry: [], smallDog: false, watch: false, belt: null,
  };
  if (old) { L.hair.c = u(97) < 0.7 ? HAIR.grey : HAIR.white; if (!female && u(98) < 0.45) L.hair.kind = 'bald'; }
  if (!female && !old && u(99) < 0.12) L.beard = u(89) < 0.5 ? 'beard' : 'stubble';
  S.dress(L, u);
  if (!L.sleeve) L.sleeve = L.top;
  L.safe = !!S.safe;
  L.speed = S.speed || 1;
  // only one big thing in the hands
  const big = ['stroller', 'trolley', 'surf', 'guitar'];
  const firstBig = L.carry.find((c) => big.includes(c));
  if (firstBig) L.carry = L.carry.filter((c) => !big.includes(c) || c === firstBig).filter((c) => c !== 'shopbags' || firstBig !== 'trolley');
  if (L.carry.includes('stroller') || L.carry.includes('trolley')) L.carry = L.carry.filter((c) => c !== 'icecoffee' && c !== 'coffee' && c !== 'phone' && c !== 'shopbags' && c !== 'paper');
  return L;
}

// ---- where: the neighbourhood mixes ----
// weights per style; 'ctx' places (the beach, the market, Rothschild, nightlife) sit on top of the zones
export const MIX = {
  center: { local: 3, black: 1.5, yoga: 1.5, oversize: 1, jeansTee: 1.5, elegant: 0.6, tech: 0.8, oldwoman: 0.6, oldman: 0.6, hipster: 0.6, religious: 0.6, soldier: 0.45, tourist: 0.8, parent: 0.6, runner: 0.25, skater: 0.3, boho: 0.5 },
  florentin: { hipster: 4, skater: 2, black: 2, oversize: 2, local: 2, jeansTee: 1, boho: 1, oldman: 0.5, oldwoman: 0.4, religious: 0.35, soldier: 0.35, tourist: 0.3, parent: 0.3 },
  nevetzedek: { elegant: 4, boho: 2.5, tourist: 2, black: 1.5, local: 1, yoga: 1, parent: 0.5, religious: 0.3, hipster: 0.5 },
  north: { parent: 2.5, yoga: 3, local: 2, oldman: 1.1, oldwoman: 1.3, jeansTee: 1, runner: 0.6, religious: 0.45, tech: 0.5, soldier: 0.35, black: 0.6, elegant: 0.5 },
  kerem: { oldman: 3, oldwoman: 2.5, local: 2, tourist: 1, religious: 0.8, jeansTee: 1, hipster: 0.6, soldier: 0.3 },
  towers: { suit: 3, tech: 4, local: 1, soldier: 1.2, black: 0.5, yoga: 0.4, religious: 0.4 },
  sarona: { tech: 2, elegant: 1.5, tourist: 1.5, parent: 1, local: 1, yoga: 1, suit: 0.6, soldier: 0.4 },
  jaffa: { local: 3, tourist: 3, oldman: 1.1, oldwoman: 1, religious: 0.6, boho: 0.7, hipster: 0.7, jeansTee: 0.8, elegant: 0.4, parent: 0.4 },
  namal: { parent: 2, runner: 2, local: 2, tourist: 1.5, yoga: 1.5, elegant: 0.6, oldman: 0.6, oldwoman: 0.5, cyclist: 0.4 },
  // places on top of the zones
  beach: { beach: 5, runner: 2.5, yoga: 1.5, tourist: 1.5, local: 1, jeansTee: 1, oversize: 0.8, oldman: 0.5, parent: 0.4, cyclist: 0.5, soldier: 0.2 },
  promenade: { runner: 3, yoga: 2.5, local: 1.5, tourist: 2, parent: 1, oldman: 0.8, oldwoman: 0.6, jeansTee: 1, beach: 1.2, cyclist: 0.6, elegant: 0.4, soldier: 0.3 },
  market: { shopper: 4, oldwoman: 1.5, local: 2, tourist: 1.5, religious: 0.7, jeansTee: 1, hipster: 0.6, soldier: 0.35, oldman: 0.8, parent: 0.3 },
  rothschild: { tech: 4, yoga: 1.5, black: 1, local: 1, parent: 0.7, elegant: 0.8, oversize: 0.8, runner: 0.3, soldier: 0.3, religious: 0.3 },
  nightlife: { night: 5, black: 2, hipster: 1, jeansTee: 1, oversize: 0.6, local: 0.6, soldier: 0.2 },
};

const NIGHT_LESS = { parent: 0.1, oldman: 0.25, oldwoman: 0.15, tech: 0.3, suit: 0.15, shopper: 0.2, tourist: 0.5, beach: 0.15, yoga: 0.5 };
export const isNight = (hour) => hour != null && (hour >= 21 || hour < 5);
export const isDawn = (hour) => hour != null && hour >= 5 && hour < 8.5;

// the mix for a place and hour
export function mixFor(zone, ctx, hour) {
  let m = { ...(MIX[ctx] || MIX[zone] || MIX.center) };
  if (ctx === 'rothschild' || ctx === 'market') for (const [k, v] of Object.entries(MIX[zone] || {})) m[k] = (m[k] || 0) + v * 0.25;   // a bit of the area too
  if (isNight(hour)) {
    for (const k of Object.keys(m)) if (NIGHT_LESS[k]) m[k] *= NIGHT_LESS[k];
    if (ctx === 'nightlife' || ctx === 'rothschild' || zone === 'florentin' || zone === 'center') m.night = (m.night || 0) + 4;
  }
  if (isDawn(hour) && (ctx === 'promenade' || ctx === 'beach' || zone === 'namal' || zone === 'north')) m.runner = (m.runner || 0) * 3 + 2;
  return m;
}

export function pickFrom(mix, u) {
  let total = 0;
  for (const v of Object.values(mix)) total += v;
  let x = u * total;
  for (const [k, v] of Object.entries(mix)) { x -= v; if (x <= 0) return k; }
  return 'local';
}

// ---- where the city is busy ----
const HOT_STREET = /Dizengoff|Rothschild|Allenby|King George|Ibn Gabirol|Ben Yehuda|Herzl|Shenkin|Sheinkin|Nahalat|Carmel|Levinsky|Yefet|Florentin|Namal|Square|Kikar|HaYarkon|Hayarkon|Shabazi|Jaffa|Yerushalayim|Bograshov|Frishman|Gordon|Basel|Weizmann|Arlozorov|Neve Shaanan/i;
const NIGHT_STREET = /Rothschild|Dizengoff|Florentin|Allenby|Lilienblum|Levinsky|Abarbanel|Vital|Herzl|Nahalat|Shenkin|Sheinkin|Namal/i;
const ROTHSCHILD = /Rothschild/i;

// famous busy places (filled in once per map): [x, z, radius, ctx]
export function hotPlaces(map) {
  if (map._hot) return map._hot;
  const hot = [];
  const at = (lat, lon, r, kind) => { if (map.origin) { const [x, z] = toXZ(map, lat, lon); hot.push({ x, z, r, kind }); } };
  for (const p of map.plazas || []) hot.push({ x: p.x, z: p.z, r: Math.max(p.w, p.d) * 0.6 + 15, kind: 'plaza' });
  if (map.dizCenter) hot.push({ x: map.dizCenter.x, z: map.dizCenter.z, r: 45, kind: 'plaza' });
  at(32.0975, 34.7735, 140, 'namal');         // the old port
  at(32.0583, 34.7735, 70, 'market');         // Levinsky market
  at(32.0592, 34.7781, 90, 'station');        // around the old central station
  at(32.0665, 34.7705, 60, 'crafts');         // Nahalat Binyamin craft fair
  at(32.0710, 34.7865, 110, 'sarona');
  for (const v of map.venues || []) hot.push({ x: v.x, z: v.z, r: 120, kind: 'venue' });
  map._hot = hot;
  return hot;
}

function marketNear(map, x, z, r = 22) {
  const s = map.stallSpots;
  if (!s || !s.length) return false;
  if (!map._stallGrid) {
    map._stallGrid = new Map();
    for (const q of s) { const k = Math.floor(q.x / 50) + ',' + Math.floor(q.z / 50); if (!map._stallGrid.has(k)) map._stallGrid.set(k, []); map._stallGrid.get(k).push(q); }
  }
  const cx = Math.floor(x / 50), cz = Math.floor(z / 50);
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const list = map._stallGrid.get((cx + i) + ',' + (cz + j));
    if (list) for (const q of list) if (Math.abs(q.x - x) < r && Math.abs(q.z - z) < r) return true;
  }
  return false;
}

// what kind of place a spot is: { zone, ctx, road, busy (0..1, how busy that spot is now) }
export function placeAt(map, x, z, hour = null) {
  const zone = zoneAt(map, x, z);
  const n = nearestRoad(map, x, z);
  const name = (n && n.road && n.road.name) || '';
  const wide = n && n.road.width >= 9;
  let ctx = null;
  const coast = coastAt(map, z);
  if (coast > 6 && x - coast < 90 && x - coast > 0 && shoreAt(map, z) === 'beach') ctx = x - coast > 58 ? 'promenade' : 'beach';
  else if (marketNear(map, x, z) || /Levinsky|HaCarmel/i.test(name) && marketNear(map, x, z, 60)) ctx = 'market';
  else if (ROTHSCHILD.test(name)) ctx = 'rothschild';
  if (isNight(hour) && ctx !== 'beach' && NIGHT_STREET.test(name)) ctx = 'nightlife';
  let busy = HOT_STREET.test(name) || wide ? 0.85 : 0.4;
  let hotKind = null;
  for (const h of hotPlaces(map)) if (Math.abs(h.x - x) < h.r && Math.abs(h.z - z) < h.r && Math.hypot(h.x - x, h.z - z) < h.r) { busy = 1; hotKind = h.kind; if (h.kind === 'market' && !ctx) ctx = 'market'; break; }
  if (ctx === 'market' || ctx === 'promenade' || ctx === 'rothschild') busy = 1;
  if (isNight(hour)) busy = ctx === 'nightlife' ? 0.95 : hotKind ? 0.5 : HOT_STREET.test(name) ? 0.35 : 0.06;
  else if (hour != null && hour >= 5 && hour < 7) busy *= ctx === 'promenade' ? 1 : 0.45;
  return { zone, ctx, road: n ? n.road : null, busy, hot: hotKind };
}

// the style for someone appearing at (x, z) at this hour; u in 0..1
export function styleAt(map, x, z, hour, u) {
  const pl = placeAt(map, x, z, hour);
  return pickFrom(mixFor(pl.zone, pl.ctx, hour), u);
}

// ---- what market sellers and others call out (Hebrew; the bubble draws right to left) ----
export const CALLS = {
  vendor: ['עשר שקל!', 'אבטיח! אבטיח!', 'תפוזים! תפוזים!', 'הכל בעשר!', 'מנגו מתוק!', 'בוא בוא, טעם!', 'עגבניות בחמש!', 'תותים! תותים!', 'זול זול זול!', 'יאללה, שלושה בעשר!'],
  thanks: ['תודה רבה!', 'בתיאבון!', 'שיהיה בכיף!'],
  craft: ['עבודת יד!', 'הכל מקומי!', 'מתנה יפה!'],
  argue: ['זאת החניה שלי!', 'אני הייתי פה קודם!', 'אתה רציני?!', 'יא אחי, חיכיתי פה רבע שעה!', 'תזיז את האוטו!', 'מה אתה צועק?!', 'ראיתי אותה ראשון!'],
  butt: ['הוא צודק!', 'מה אתם צועקים?!', 'תתביישו!', 'יאללה, תתפשרו!', 'יש חניה ברחוב ליד!', 'אני הייתי מזיז!'],
  tavla: ['שש בש!', 'מארס!', 'יאללה, תזרוק!', 'דו שש!'],
  fans: ['יאללה!', 'אלופים!', 'הופה הופה!', 'עוד גול!', 'רק ניצחון!', 'שירו שירו!', 'אוהבים אותך!'],
  taunt: ['לא שומעים אתכם!', 'מה אתם שרים שם?!', 'תלכו הביתה!', 'השנה זה שלנו!'],
  cats: ['פסס פסס פסס', 'בואי חמודה'],
  selfie: ['צ\'יז!', 'עוד אחת!'],
  queue: ['פלאפל אחד בבקשה!', 'עם הכל!', 'בלי חריף!'],
};
