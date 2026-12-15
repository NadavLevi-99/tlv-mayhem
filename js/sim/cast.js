// The regulars: a few original Tel Aviv characters with a name, a fixed look and their own lines. One or two of them
// are always somewhere around you. Not based on real people or on anyone from TV; the football fan has colours only.
import { randomRoadPointNear } from './map.js';
import { spawnPed, PED_CAP, pavementOffset } from './ped.js';
import { offLimits } from './surface.js';
import { say } from './jobs.js';

const man = { female: false, old: false, heavy: false, tall: 1, wide: 1, topKind: 'tee', long: false, legs: 'long', shoe: 0xf2f2f2, shoeKind: 'sneaker' };
const woman = { ...man, female: true, tall: 0.95, wide: 0.98 };
export const CAST = [
  { key: 'liran', name: 'לירן', speed: 0.9, look: { ...man, top: 0x8c8c8c, pants: 0x3a5a8a, hair: { kind: 'short', c: 0x2a1d14 }, beard: 'stubble' },
    lines: ['וואלה.', 'אני סתם עובר פה.', 'זורם.', 'מה נסגר?', 'יש לי עשרים חולצות כאלה.', 'אני לא קשור.'] },
  { key: 'simo', name: 'סימו מהקיוסק', speed: 0.8, look: { ...man, heavy: true, wide: 1.14, top: 0xf2e3b8, apron: 0x2e7d32, pants: 0x3b3b3b, hair: { kind: 'bald', c: 0xa9a7a3 }, beard: 'stache', hat: 'flat', hatC: 0x7a2e2e },
    lines: ['מי לקח לי את הארטיק?', 'בלי כסף אין מסטיק!', 'אני פה מאז שהיה פה חול.', 'קפה שחור פותר הכול.', 'אל תיגע בעיתון אם לא קונים!'] },
  { key: 'rami', name: 'רמי חניה', speed: 1.15, look: { ...man, top: 0xff8a3d, topKind: 'shirt', legs: 'shorts', pants: 0xc8b48a, hair: { kind: 'curly', c: 0x9a3e1e }, glasses: 'round', socks: true, shoeKind: 'sandal', shoe: 0x6b4a2a },
    lines: ['שעה וחצי אני מסתובב!', 'זה כחול־לבן או אדום־לבן?', 'מצאתי חניה! בחולון.', 'מישהו יוצא פה?', 'עוד דוח אחד ואני עובר לאופניים.'] },
  { key: 'omer', name: 'עומר סטורי', speed: 0.85, look: { ...man, top: 0xff8fb0, topKind: 'big', legs: 'shorts', pants: 0xf4f4f4, hair: { kind: 'curly', c: 0xd0aa62 }, glasses: 'sun', hat: 'capBack', hatC: 0x2bb3b1 }, phone: true,
    lines: ['חברים, אתם לא מאמינים מה קורה פה!', 'רגע, עוד פעם, לא יצא טוב.', 'תגיבו למטה!', 'האור פה מטורף.', 'מישהו יכול לצלם אותי?'] },
  { key: 'mika', name: 'מיקה קורקינט', speed: 1.3, look: { ...woman, top: 0x6a4c93, long: true, topKind: 'jacket', legs: 'leggings', pants: 0x151515, hair: { kind: 'pony', c: 0x9a3e1e }, hat: 'helmet', hatC: 0xf4e04d, shoe: 0x2bb3b1 },
    lines: ['זוזו, אני באיחור!', 'מי גנב לי את הקורקינט?!', 'שתי דקות מפה. תמיד.', 'קסדה, חבר׳ה, קסדה!', 'אני מכירה קיצור.'] },
  { key: 'koral', name: 'קורל מהיציע', speed: 1.1, look: { ...woman, top: 0xf2c81e, sleeve: 0x151515, pants: 0x151515, legs: 'shorts', hair: { kind: 'long', c: 0x141110 }, scarf: [0xf2c81e, 0x151515], flagC: [0xf2c81e, 0x151515], carry: ['flag'] },
    lines: ['יאללה, צהוב־שחור!', 'איבדתי את הקול כבר במחצית.', 'השופט עיוור, אני אומרת לך!', 'השנה זה קורה!', 'איך הגעתי לתל אביב?!'] },
];

function makeCast(world, c, x, z) {
  const ped = spawnPed(world, x, z, { style: 'local', noTough: true });
  const look = { ...ped.look, sleeve: null, collar: null, hat: null, glasses: null, beard: null, tattoo: false, lanyard: false, apron: null, scarf: null, socks: false, carry: [], smallDog: false, ...c.look };
  look.hair = { ...c.look.hair }; look.carry = [...(c.look.carry || [])];
  if (!look.sleeve) look.sleeve = look.top;
  Object.assign(ped, { look, cast: c.key, arm: null, wantsDog: false, phone: !!c.phone, speed: 1.3 * c.speed });
  return ped;
}

export function stepCast(world, dt) {
  const p = world.player, C = (world.cast ||= { t: 2, next: world.nextId % CAST.length, line: 0, sayT: 0 });
  C.sayT -= dt;
  if ((C.t -= dt) <= 0) {
    C.t = 4;
    const here = world.peds.filter((e) => e.cast);
    if (here.length < 2 && world.peds.length < PED_CAP - 6) {
      while (here.some((e) => e.cast === CAST[C.next].key)) C.next = (C.next + 1) % CAST.length;
      const s = randomRoadPointNear(world.map, p.x, p.z, 24, 60, world.rng);
      if (s) {
        const off = pavementOffset(s.road), x = s.x - Math.cos(s.dir) * off, z = s.z + Math.sin(s.dir) * off;
        if (!offLimits(world.map, x, z)) { makeCast(world, CAST[C.next], x, z); C.next = (C.next + 1) % CAST.length; }
      }
    }
  }
  if (C.sayT > 0) return;
  for (const e of world.peds) {
    if (!e.cast || e.state !== 'walk' || e.lying || Math.hypot(e.x - p.x, e.z - p.z) > 18) continue;
    const c = CAST.find((q) => q.key === e.cast);
    say(world, e.x, e.z, `${c.name}: ${c.lines[C.line++ % c.lines.length]}`, { id: e.id });
    C.sayT = 7;
    break;
  }
}
