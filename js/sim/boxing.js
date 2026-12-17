// The fight club: one-on-one fist fights with the same few keys. Click = jab, hold the click and let go = a heavy
// punch; Space = block (the first moment of a press is a dodge: a punch landing then misses); WASD to move round
// your opponent, you always face them. Stamina for both, health bars for both, knockdowns with a count, three
// rounds or a knockout, a crowd cheering in Hebrew. No weapons inside the ring (your gun goes away until the end).
// Opponents have styles and always tell before a heavy punch (ped.tellT: the renderer shows it).
// world.box = { x, z, r, opp, foe, round, roundT, rest, php, ohp, pst, ost, kd, score, out }. Pure logic.
// Started and finished by sim/actions.js ('box' mission); the opponent and crowd peds are run from sim/crews.js crewPed.
import { angleTo, turnTowards } from './geom.js';
import { resolveCircle } from './map.js';
import { emit } from './score.js';
import { spawnPed, knockPed, PED_CAP } from './ped.js';
import { makeLook } from './folk.js';
import { makeRoom } from './crews.js';

// jab / heavy: damage, wind-up (s), stamina; speed m/s; aggr: how often they attack; block: chance to cover up
export const STYLES = {
  brawler: { hp: 90, speed: 3.0, jab: [6, 0.22, 10], heavy: [14, 0.6, 22], aggr: 0.6, block: 0.2, heavyShare: 0.35, gap: 1.0, keep: 1.4 },
  jabber: { hp: 80, speed: 4.0, jab: [5, 0.16, 8], heavy: [11, 0.55, 20], aggr: 0.75, block: 0.3, heavyShare: 0.15, gap: 0.7, keep: 1.8 },
  heavy: { hp: 120, speed: 2.5, jab: [7, 0.3, 12], heavy: [20, 0.85, 28], aggr: 0.5, block: 0.15, heavyShare: 0.55, gap: 1.3, keep: 1.4 },
  champ: { hp: 130, speed: 3.6, jab: [7, 0.17, 9], heavy: [17, 0.6, 22], aggr: 0.72, block: 0.45, heavyShare: 0.35, gap: 0.8, keep: 1.6 },
};
// the ladder: invented fighters, a champion at the top
export const LADDER = [
  { en: 'Benny the Bulldozer', he: 'בני הבולדוזר', style: 'brawler', bet: 100, prize: 400, colour: 0xd42a2a },
  { en: 'Quick Ziv', he: 'זיו הזריז', style: 'jabber', bet: 200, prize: 700, colour: 0x2a6bd4 },
  { en: 'Big Shaul', he: 'שאול הענק', style: 'heavy', bet: 400, prize: 1200, colour: 0x2f2f38 },
  { en: 'Rona, the champion', he: 'רונה האלופה', style: 'champ', bet: 800, prize: 2500, colour: 0xf2c417, female: true, champ: true },
];
export const PLAYER = { hp: 100, jab: [7, 0.12, 10], heavy: [18, 0.42, 24], heavyHold: 0.3, regen: 22, blockCost: 6, dodge: 0.28, reach: 2.0 };
export const ROUND = { time: 45, rest: 3, rounds: 3, count: 3, getUp: 0.4, kdLose: 3 };
const CHEERS = ['יאללה!', 'תן לו!', 'איזה מכה!', 'קום! קום!', 'אלוף!', 'עוד אחד!', 'יא מלך!', 'בום!', 'שמאלית! שמאלית!', 'תחזיק מעמד!'];

// set up the ring and the fight. Returns world.box or null.
export function startBox(world, x, z, rung) {
  const p = world.player, F = LADDER[Math.max(0, Math.min(LADDER.length - 1, rung))], S = STYLES[F.style];
  if (p.inVehicle) return null;
  makeRoom(world, 10);
  if (world.peds.length > PED_CAP - 10) return null;
  const B = { x, z, r: 4.2, round: 1, roundT: ROUND.time, rest: 0, php: PLAYER.hp, ohp: S.hp, ohp0: S.hp, pst: 100, ost: 100, kd: { p: 0, o: 0 }, score: { p: 0, o: 0 },
    rung, fighter: F, style: F.style, weapon: p.weapon, held: false, holdT: 0, pw: null, ow: null, block: false, blockT: 0, count: 0, counting: null, out: null, crowd: [], cheerT: 1, oCd: 1.2 };
  // you on one side, them on the other
  const r = resolveCircle(world.map, x - 2, z, 0.4);
  p.x = r.x; p.z = r.z; p.weapon = 'fist'; p.downT = 0; p.aiming = false;
  const o = spawnPed(world, x + 2, z, { style: 'tough', noTough: true });
  const L = makeLook(o.id, 'tough');
  L.topKind = 'tank'; L.top = F.colour; L.sleeve = F.colour; L.legs = 'shorts'; L.pants = F.colour; L.hat = null; L.glasses = null; L.carry = [];
  if (F.female) { L.female = true; L.beard = null; L.hair = { kind: 'pony', c: L.hair.c }; }
  if (F.style === 'heavy') { L.heavy = true; L.wide = 1.18; L.tall = 1.06; }
  Object.assign(o, { boxer: 'opp', life: 'box', look: L, state: 'box', hp: 999, tough: true, arm: null, gun: false, phone: false, wantsDog: false, yaw: -Math.PI / 2 });
  B.opp = o.id;
  // the crowd round the ring
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.2, q = resolveCircle(world.map, x + Math.sin(a) * 6.6, z + Math.cos(a) * 6.6, 0.3);
    const c = spawnPed(world, q.x, q.z, { noTough: true });
    Object.assign(c, { boxer: 'crowd', life: 'box', state: 'box', yaw: angleTo(c.x, c.z, x, z), act: i % 3 === 0 ? 'fan' : null, arm: null, phone: false, wantsDog: false });
    B.crowd.push(c.id);
  }
  p.yaw = angleTo(p.x, p.z, o.x, o.z);
  world.lookYaw = p.yaw;
  world.box = B;
  emit(world, 'boxStart', x, z, { en: F.en, he: F.he });
  return B;
}
export function endBox(world) {
  const B = world.box, p = world.player;
  if (!B) return;
  const ids = new Set([B.opp, ...B.crowd]);
  world.peds = world.peds.filter((q) => !ids.has(q.id));
  if (p.weapons[B.weapon] || B.weapon === 'fist') p.weapon = B.weapon;
  p.downT = 0;
  world.box = null;
}
const oppOf = (world, B) => world.peds.find((q) => q.id === B.opp);

// the opponent and the crowd (called from sim/crews.js crewPed for ped.boxer). Always true: handled here.
export function stepBoxer(world, ped, dt) {
  const B = world.box, p = world.player;
  ped.moving = false;
  if (!B) { ped.state = 'walk'; ped.boxer = null; ped.life = null; return false; }
  if (ped.boxer === 'crowd') {
    ped.yaw = turnTowards(ped.yaw, angleTo(ped.x, ped.z, B.x, B.z), 3 * dt);
    ped.walkPhase = (ped.walkPhase || 0) + dt * 2;
    return true;
  }
  if (B.out || B.rest > 0 || B.counting || ped.lying || ped.upT > 0) return true;
  const S = STYLES[B.style], d = Math.hypot(p.x - ped.x, p.z - ped.z);
  ped.yaw = angleTo(ped.x, ped.z, p.x, p.z);
  // a punch on its way
  if (B.ow) {
    if (world.t < B.ow.at) return true;
    landOnPlayer(world, B, ped, B.ow, d);
    B.ow = null; ped.tellT = null;
    B.oCd = S.gap * (0.8 + world.rng() * 0.5);
    return true;
  }
  // covering up while you wind up a big one
  if (B.oBlockT > 0) { B.oBlockT -= dt; return true; }
  B.oCd -= dt;
  B.ost = Math.min(100, B.ost + 16 * dt);
  // move: in to range, round you a little, back off after a flurry (the quick ones)
  const want = S.keep;
  if (d > want + 0.25) step(world, ped, p.x, p.z, S.speed, dt);
  else if (d < want - 0.4) step(world, ped, ped.x * 2 - p.x, ped.z * 2 - p.z, S.speed * 0.7, dt);
  else { const a = angleTo(ped.x, ped.z, p.x, p.z) + (Math.sin(world.t * 0.8 + ped.id) > 0 ? 1.57 : -1.57); step(world, ped, ped.x + Math.sin(a), ped.z + Math.cos(a), S.speed * 0.35, dt); }
  ped.yaw = angleTo(ped.x, ped.z, p.x, p.z);
  if (B.oCd <= 0 && d < PLAYER.reach + 0.3 && !(p.downT > 0)) {
    if (world.rng() < S.aggr) {
      const heavy = world.rng() < S.heavyShare && B.ost > S.heavy[2];
      const [dmg, wind, cost] = heavy ? S.heavy : S.jab;
      B.ost -= cost;
      B.ow = { heavy, dmg, at: world.t + wind };
      ped.windStart = world.t; ped.windT = B.ow.at;
      if (heavy) { ped.tellT = B.ow.at; ped.tellFrom = world.t; emit(world, 'copaim', ped.x, ped.z, { id: ped.id, until: ped.tellT, box: true }); }
    } else B.oCd = 0.4;
  }
  return true;
}
function step(world, q, tx, tz, speed, dt) {
  const a = angleTo(q.x, q.z, tx, tz);
  let x = q.x + Math.sin(a) * speed * dt, z = q.z + Math.cos(a) * speed * dt;
  const B = world.box, dx = x - B.x, dz = z - B.z, dd = Math.hypot(dx, dz);
  if (dd > B.r) { x = B.x + dx / dd * B.r; z = B.z + dz / dd * B.r; }
  const r = resolveCircle(world.map, x, z, 0.35);
  q.x = r.x; q.z = r.z; q.moving = true; q.walkPhase = (q.walkPhase || 0) + speed * dt * 1.8;
}
function landOnPlayer(world, B, ped, w, d) {
  const p = world.player;
  ped.swingT = world.t;
  if (d > PLAYER.reach + 0.4 || world.t - B.dodgeT < PLAYER.dodge) { emit(world, 'swing', ped.x, ped.z, { miss: true }); return; }
  let dmg = w.dmg;
  if (B.block && B.pst > 0) { dmg *= 0.2; B.pst = Math.max(0, B.pst - (w.heavy ? 26 : 10)); emit(world, 'block', p.x, p.z); }
  B.php -= dmg; B.score.o += dmg;
  emit(world, w.heavy ? 'whack' : 'punch', p.x, p.z, { onPlayer: true, box: true });
  emit(world, 'hurt', p.x, p.z, { fx: ped.x, fz: ped.z, amount: dmg });
  if (w.heavy && !B.block) { const k = 0.7 / (d || 1), r = resolveCircle(world.map, p.x + (p.x - ped.x) * k, p.z + (p.z - ped.z) * k, 0.4); p.x = r.x; p.z = r.z; }
  if (B.php <= 0) knockdown(world, B, 'p');
}
function landOnOpp(world, B, o, w) {
  const p = world.player, S = STYLES[B.style], d = Math.hypot(p.x - o.x, p.z - o.z);
  if (d > PLAYER.reach + 0.3) { emit(world, 'swing', p.x, p.z, { miss: true }); return; }
  let dmg = w.dmg;
  const covered = B.oBlockT > 0;
  if (covered) { dmg *= 0.2; B.ost = Math.max(0, B.ost - (w.heavy ? 24 : 8)); emit(world, 'block', o.x, o.z); }
  // a jab breaks their wind-up now and then; a heavy one always does
  if (B.ow && !covered && (w.heavy || world.rng() < 0.35)) { B.ow = null; o.tellT = null; B.oCd = 0.6; }
  B.ohp -= dmg; B.score.p += dmg;
  o.hitT = world.t;
  emit(world, w.heavy ? 'whack' : 'punch', o.x, o.z, { box: true });
  emit(world, 'hitped', o.x, o.z, { kill: false, box: true });
  if (w.heavy && !covered) knockPed(world, o, (o.x - p.x) / (d || 1) * 2.5, 0, (o.z - p.z) / (d || 1) * 2.5);
  void S;
  if (B.ohp <= 0) knockdown(world, B, 'o');
}
function knockdown(world, B, who) {
  const p = world.player, o = oppOf(world, B);
  B.kd[who]++;
  B.ow = null; B.pw = null; if (o) o.tellT = null;
  B.counting = { who, t: ROUND.count };
  if (who === 'p') { p.downT = ROUND.count + 0.2; emit(world, 'boxDown', p.x, p.z, { you: true, n: B.kd.p }); }
  else if (o) { knockPed(world, o, (o.x - p.x) * 0.8, 3, (o.z - p.z) * 0.8); o.downT = ROUND.count + 2; emit(world, 'boxDown', o.x, o.z, { you: false, n: B.kd.o }); }
  B.score[who === 'p' ? 'o' : 'p'] += 20;
}

// you in the ring, every step. Returns 'win' | 'lose' | null
export function stepBoxing(world, input, dt) {
  const B = world.box, p = world.player;
  if (!B) return 'lose';
  const o = oppOf(world, B);
  if (!o) return 'win';
  if (p.dead) return 'lose';
  p.weapon = 'fist';
  // keep inside the ropes
  const dx = p.x - B.x, dz = p.z - B.z, dd = Math.hypot(dx, dz);
  if (dd > B.r) { p.x = B.x + dx / dd * B.r; p.z = B.z + dz / dd * B.r; }
  if (!(p.downT > 0)) p.yaw = angleTo(p.x, p.z, o.x, o.z);
  // the crowd
  B.cheerT -= dt;
  if (B.cheerT <= 0) {
    B.cheerT = 1.4 + world.rng() * 1.6;
    const c = world.peds.find((q) => q.id === B.crowd[Math.floor(world.rng() * B.crowd.length)]);
    if (c) emit(world, 'say', c.x, c.z, { id: c.id, text: CHEERS[Math.floor(world.rng() * CHEERS.length)], mood: 3 });
  }
  if (B.out) return B.out;
  // a count after a knockdown: back up, or out
  if (B.counting) {
    B.counting.t -= dt;
    if (B.counting.t > 0) return null;
    const who = B.counting.who;
    B.counting = null;
    if (B.kd[who] >= ROUND.kdLose) return (B.out = who === 'p' ? 'lose' : 'win');
    if (who === 'p') { B.php = PLAYER.hp * ROUND.getUp; p.downT = 0; } else { B.ohp = B.ohp0 * ROUND.getUp; o.downT = Math.min(o.downT, 0.1); }
    return null;
  }
  // between rounds
  if (B.rest > 0) {
    B.rest -= dt;
    if (B.rest <= 0) { B.round++; B.roundT = ROUND.time; B.pst = B.ost = 100; emit(world, 'boxRound', B.x, B.z, { n: B.round }); }
    return null;
  }
  B.roundT -= dt;
  if (B.roundT <= 0) {
    if (B.round >= ROUND.rounds) return (B.out = B.score.p >= B.score.o ? 'win' : 'lose');   // on points
    B.rest = ROUND.rest; B.pw = B.ow = null; o.tellT = null;
    emit(world, 'boxBell', B.x, B.z, { n: B.round });
    return null;
  }
  if (p.downT > 0) return null;
  // block (Space) / dodge (the start of a press)
  const blockNow = !!input.jump;
  if (blockNow && !B.block) B.dodgeT = world.t;
  B.block = blockNow && B.pst > 0;
  if (B.block) B.pst = Math.max(0, B.pst - PLAYER.blockCost * dt);
  else B.pst = Math.min(100, B.pst + PLAYER.regen * dt * (B.pw ? 0.3 : 1));
  // punches: a click is a jab; hold, then let go, for a heavy one
  const S = STYLES[B.style];
  if (input.attack && !B.held) { B.held = true; B.holdT = 0; }
  else if (input.attack) {
    B.holdT += dt;
    // they see a big one coming and cover up (some of them)
    if (B.holdT > 0.2 && !B.sawHold) { B.sawHold = true; if (world.rng() < S.block && !B.ow) B.oBlockT = 0.8; }
  } else if (B.held) {
    B.held = false; B.sawHold = false;
    const heavy = B.holdT >= PLAYER.heavyHold;
    const [dmg, wind, cost] = heavy ? PLAYER.heavy : PLAYER.jab;
    if (!B.pw && !B.block && B.pst >= cost * 0.5) {
      B.pst = Math.max(0, B.pst - cost);
      B.pw = { heavy, dmg: B.pst > 0 ? dmg : dmg * 0.6, at: world.t + wind };
      if (!heavy && world.rng() < S.block * 0.5 && !B.ow) B.oBlockT = 0.3;
      p.attackT = world.t; p.punchHeavy = heavy;
      emit(world, 'swing', p.x, p.z, { box: true, heavy });
    }
  }
  if (B.pw && world.t >= B.pw.at) { landOnOpp(world, B, o, B.pw); B.pw = null; }
  return null;
}
