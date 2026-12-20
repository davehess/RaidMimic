// Painted tiles for the Tribunal rooms (the guild lead picked option C on the Decision Desk, 2026-12-17: "Painted tiles C").
// The sprites are cut from one original tile sheet made for this page with the guild lead's prompt (web/public/tribunal/:
// floor0-3, wallL0-2 and wallR0-2 where 2 is the arch, torch). Every room keeps its own projection `at(cx, cy, z)`; these
// helpers only decide which picture goes where, so the room stays data and the live figures still sort in depth on top.
//
// Measured on the sheet (crop origin = top-left of each saved file):
//   floor: a 2 x 2 flagstone block; top vertex at (102, 0); its diamond is 204 wide, so it covers 2 x 2 cells at 160/204.
//   wallL (the back-left wall, its top edge rising to the right): face bottom from (24, 274) at its front end to (168, 202)
//     at its back end, i.e. 144 px of run per segment; wallR mirrors it: (24, 201) at its back end to (168, 274) in front.
//   Both faces are 203 px tall at scale 1, so a wall of height h uses scale h / 203 and covers 144 * s / 40 cells per piece.
import type { ReactNode } from 'react';
import type { Pt } from './isoKit';

type At = (cx: number, cy: number, z?: number) => Pt;
const SRC = '/tribunal/';
const FLOOR_W = 206, FLOOR_H = 116, FLOOR_TOP: Pt = [102, 0], FLOOR_SPAN = 204;
const WALL_W = 196, WALL_H = 276, WALL_FACE = 203, WALL_RUN = 144;
const L_BACK: Pt = [168, 202], R_BACK: Pt = [24, 201];
const pick = (a: number, b: number, n: number) => ((a * 7 + b * 13 + a * b * 3) % n + n) % n;

/** A floor of w x h cells drawn from the 2 x 2 painted blocks, clipped to the room so an odd size does not spill. */
export function PaintedFloor({ id, at, w, h }: { id: string; at: At; w: number; h: number }) {
  const s = 160 / FLOOR_SPAN;
  const clip = [at(0, 0), at(w, 0), at(w, h), at(0, h)].map(p => p.join(',')).join(' ');
  const tiles: ReactNode[] = [];
  for (let cy = 0; cy < h; cy += 2) for (let cx = 0; cx < w; cx += 2) {
    const [x, y] = at(cx, cy);
    tiles.push(<image key={`${cx}-${cy}`} href={`${SRC}floor${pick(cx, cy, 4)}.webp`} x={x - FLOOR_TOP[0] * s} y={y - FLOOR_TOP[1] * s}
      width={FLOOR_W * s} height={FLOOR_H * s} preserveAspectRatio="none" />);
  }
  return (
    <>
      <clipPath id={`pf-${id}`}><polygon points={clip} /></clipPath>
      <g clipPath={`url(#pf-${id})`}>{tiles}</g>
    </>
  );
}

/** A back wall of `len` cells and height `height`, made of painted pieces. side 'left' runs along cy at cx = 0 (back corner
 *  at cy = 0); 'right' runs along cx at cy = 0. `arches` lists cell offsets whose piece is the arched one. The far pieces
 *  are drawn first, so a nearer piece's edge covers the seam. */
export function PaintedWall({ side, at, len, height, arches = [] }: { side: 'left' | 'right'; at: At; len: number; height: number; arches?: number[] }) {
  const s = height / WALL_FACE;
  const run = (WALL_RUN * s) / 40;                         // cells one piece covers
  const starts: number[] = [];
  for (let a = 0; a < len - 0.01; a += run) starts.push(Math.min(a, Math.max(0, len - run)));
  const pieces = starts.map((a, i) => {
    const arch = arches.some(c => c >= a && c < a + run);
    const v = arch ? 2 : pick(i, side === 'left' ? 1 : 2, 2);
    const [bx, by] = side === 'left' ? at(0, a) : at(a, 0);   // the piece's back end on the floor line
    const anchor = side === 'left' ? L_BACK : R_BACK;
    return (
      <image key={`${side}-${i}`} href={`${SRC}wall${side === 'left' ? 'L' : 'R'}${v}.webp`} x={bx - anchor[0] * s} y={by - anchor[1] * s}
        width={WALL_W * s} height={WALL_H * s} preserveAspectRatio="none" />
    );
  });
  return <>{pieces}</>;
}

// Props cut from the props sheet (same art, 2026-12-17), saved at half size. [width, height] of each file.
export const PROP_SIZE = {
  table: [296, 246], chest: [180, 178], chestOpen: [188, 212], throne: [192, 292], brazier: [162, 188], barrel: [120, 160],
  banner: [144, 222], stool: [124, 132], board: [198, 244], doorSealed: [202, 302], doorOpen: [244, 302],
  // the stairwell pieces (2026-12-18): a flight rising up-right, its railing, and an arched doorway for a left-hand wall
  stairR: [416, 400], railR: [268, 400], arch: [289, 400],
} as const;
export type PropName = keyof typeof PROP_SIZE;

/** One prop standing on the floor point (x, y): its bottom centre sits there; w is the width drawn. */
export function Prop({ name, x, y, w, opacity }: { name: PropName; x: number; y: number; w: number; opacity?: number }) {
  const [pw, ph] = PROP_SIZE[name];
  const s = w / pw;
  return <image href={`${SRC}${name}.webp`} x={x - w / 2} y={y - (ph - 6) * s} width={w} height={ph * s} opacity={opacity} preserveAspectRatio="none" />;
}

// Figures cut from the character and monster sheets (same art, 2026-12-17), each saved 160 px tall (monsters 300). The
// many-eyed floating monster on the sheet was left out on purpose: it is too close to another game's own creature.
// Fourteen: callers step through it with a multiplier coprime to 14 (officeThemes.tsx, TribunalRoom.tsx), so every class shows.
export const CLASSES = ['warrior', 'cleric', 'wizard', 'rogue', 'ranger', 'bard', 'enchanter', 'necromancer', 'monk', 'shaman', 'paladin', 'shadowknight', 'druid', 'magician'] as const;
const FIG_W: Record<string, number> = {
  // standing, front and back (`R`), a matched set (2026-12-17); the front replaced the first character sheets
  warrior: 132, cleric: 116, wizard: 103, rogue: 117, ranger: 115, bard: 96, enchanter: 120, necromancer: 134, monk: 77, shaman: 115,
  paladin: 148, shadowknight: 147,
  warriorF: 128, clericF: 112, wizardF: 98, rogueF: 111, rangerF: 108, bardF: 93, enchanterF: 116, necromancerF: 101, monkF: 64,
  shamanF: 111, paladinF: 152, shadowknightF: 150,
  warriorR: 144, clericR: 116, wizardR: 104, rogueR: 135, rangerR: 124, bardR: 88, enchanterR: 115, necromancerR: 133, monkR: 80,
  shamanR: 113, paladinR: 136, shadowknightR: 134,
  warriorFR: 140, clericFR: 110, wizardFR: 95, rogueFR: 128, rangerFR: 121, bardFR: 85, enchanterFR: 118, necromancerFR: 104,
  monkFR: 67, shamanFR: 110, paladinFR: 131, shadowknightFR: 135,
  gm: 125, judge0: 98, judge1: 95, judge2: 98, judge3: 96, judge4: 95, judge5: 98,
  // the Raid Mimic chest, painted from the logo (2026-12-17): smiling while the lair door is sealed, mouth open in a fight
  mimicSmile: 136, mimicOpen: 130,
  // each judge on its throne, approving (Y, an open hand with a light) or condemning (N, pointing), 2026-12-18
  judgeY0: 105, judgeY1: 105, judgeY2: 105, judgeY3: 105, judgeY4: 105, judgeY5: 105,
  judgeN0: 113, judgeN1: 115, judgeN2: 114, judgeN3: 114, judgeN4: 115, judgeN5: 116,
  // the imp scribe (2026-12-18): 0 writing, 1 scroll to the floor, 2 startled, 3 vanishing, 4 smoke, 5 appearing, 6 reading
  // out; `impB<n>` the same facing up-right
  imp0: 126, imp1: 133, imp2: 139, imp3: 120, imp4: 119, imp5: 125, imp6: 132,
  impB0: 126, impB1: 134, impB2: 134, impB3: 120, impB4: 122, impB5: 120, impB6: 134,
  // back views, facing up-right (2026-12-17): `<class>B` and `<class>FB`
  warriorB: 133, clericB: 119, wizardB: 113, rogueB: 126, rangerB: 129, bardB: 87, enchanterB: 129, necromancerB: 137, monkB: 92,
  shamanB: 119, paladinB: 140, shadowknightB: 138,
  warriorFB: 136, clericFB: 122, wizardFB: 100, rogueFB: 124, rangerFB: 119, bardFB: 83, enchanterFB: 118, necromancerFB: 103,
  monkFB: 79, shamanFB: 105, paladinFB: 125, shadowknightFB: 131,
  // side profiles, walking left (2026-12-17): `<class>S` and `<class>FS`
  warriorS: 122, clericS: 118, wizardS: 117, rogueS: 128, rangerS: 137, bardS: 108, enchanterS: 129, necromancerS: 142, monkS: 87,
  shamanS: 120, paladinS: 154, shadowknightS: 157,
  warriorFS: 114, clericFS: 113, wizardFS: 103, rogueFS: 127, rangerFS: 128, bardFS: 99, enchanterFS: 123, necromancerFS: 104,
  monkFS: 79, shamanFS: 108, paladinFS: 152, shadowknightFS: 148,
  // the orange monk's standing set (front, back, walking back, side), male and female
  monkO: 74, monkOR: 71, monkOB: 81, monkOS: 81, monkOF: 68, monkOFR: 62, monkOFB: 74, monkOFS: 81,
  // the thirteen races (full sets, 2026-12-18), male and female: front, standing back (R), walking back (B), side (S); each
  // in the classes it can play (RACES below), sized by FIG_SCALE
  barbarian: 100, barbarianR: 101, barbarianS: 67, barbarianB: 107, barbarianF: 95, barbarianFR: 100, barbarianFS: 69, barbarianFB: 103,
  erudite: 90, eruditeR: 95, eruditeS: 73, eruditeB: 105, eruditeF: 89, eruditeFR: 96, eruditeFS: 72, eruditeFB: 104,
  woodelf: 94, woodelfR: 110, woodelfS: 110, woodelfB: 98, woodelfF: 92, woodelfFR: 110, woodelfFS: 110, woodelfFB: 99,
  highelf: 97, highelfR: 97, highelfS: 77, highelfB: 108, highelfF: 94, highelfFR: 97, highelfFS: 75, highelfFB: 108,
  darkelf: 97, darkelfR: 96, darkelfS: 74, darkelfB: 112, darkelfF: 98, darkelfFR: 98, darkelfFS: 76, darkelfFB: 111,
  halfelf: 78, halfelfR: 66, halfelfS: 57, halfelfB: 83, halfelfF: 76, halfelfFR: 64, halfelfFS: 58, halfelfFB: 82,
  dwarf: 123, dwarfR: 123, dwarfS: 57, dwarfB: 132, dwarfF: 124, dwarfFR: 125, dwarfFS: 58, dwarfFB: 133,
  troll: 110, trollR: 106, trollS: 89, trollB: 121, trollF: 102, trollFR: 107, trollFS: 81, trollFB: 115,
  ogreW: 113, ogreWR: 113, ogreWS: 105, ogreWB: 121, ogreWF: 104, ogreWFR: 112, ogreWFS: 103, ogreWFB: 113,
  halfling: 107, halflingR: 106, halflingS: 100, halflingB: 126, halflingF: 107, halflingFR: 106, halflingFS: 99, halflingFB: 126,
  gnome: 116, gnomeR: 117, gnomeS: 100, gnomeB: 114, gnomeF: 112, gnomeFR: 114, gnomeFS: 99, gnomeFB: 116,
  iksar: 96, iksarR: 77, iksarS: 91, iksarB: 107, iksarF: 88, iksarFR: 92, iksarFS: 85, iksarFB: 97,
  vahshir: 116, vahshirR: 119, vahshirS: 102, vahshirB: 124, vahshirF: 112, vahshirFR: 112, vahshirFS: 100, vahshirFB: 125,
};
// How tall a figure stands next to a human (1): the big races bigger, the small ones smaller. Cut at one scale per sheet,
// the halfling, gnome and dwarf brought down to their size in the game.
const FIG_SCALE: Record<string, number> = {
  barbarian: 1.12, barbarianR: 1.09, barbarianS: 1.1, barbarianB: 1.05, barbarianF: 1.09, barbarianFR: 1.07, barbarianFS: 1.06, barbarianFB: 1.03,
  erudite: 0.99, eruditeR: 0.96, eruditeS: 0.97, eruditeB: 0.94, eruditeF: 0.96, eruditeFR: 0.94, eruditeFS: 0.94, eruditeFB: 0.91,
  woodelf: 0.94, woodelfR: 0.93, woodelfS: 0.93, woodelfB: 0.89, woodelfF: 0.91, woodelfFR: 0.89, woodelfFS: 0.9, woodelfFB: 0.86,
  highelf: 0.99, highelfR: 0.97, highelfS: 0.97, highelfB: 0.94, highelfF: 0.97, highelfFR: 0.95, highelfFS: 0.96, highelfFB: 0.91,
  darkelf: 1.01, darkelfR: 0.97, darkelfS: 1.0, darkelfB: 0.96, darkelfF: 0.97, darkelfFR: 0.95, darkelfFS: 0.96, darkelfFB: 0.93,
  halfelf: 0.99, halfelfR: 0.97, halfelfS: 0.97, halfelfB: 0.94, halfelfF: 0.96, halfelfFR: 0.93, halfelfFS: 0.94, halfelfFB: 0.9,
  dwarf: 0.76, dwarfR: 0.75, dwarfS: 0.75, dwarfB: 0.71, dwarfF: 0.72, dwarfFR: 0.71, dwarfFS: 0.72, dwarfFB: 0.67,
  troll: 1.19, trollR: 1.18, trollS: 1.08, trollB: 1.13, trollF: 1.2, trollFR: 1.17, trollFS: 1.09, trollFB: 1.12,
  ogreW: 1.23, ogreWR: 1.18, ogreWS: 1.19, ogreWB: 1.12, ogreWF: 1.21, ogreWFR: 1.15, ogreWFS: 1.18, ogreWFB: 1.09,
  halfling: 0.62, halflingR: 0.61, halflingS: 0.63, halflingB: 0.59, halflingF: 0.62, halflingFR: 0.61, halflingFS: 0.62, halflingFB: 0.58,
  gnome: 0.59, gnomeR: 0.58, gnomeS: 0.59, gnomeB: 0.57, gnomeF: 0.59, gnomeFR: 0.58, gnomeFS: 0.59, gnomeFB: 0.56,
  iksar: 1.0, iksarR: 0.97, iksarS: 0.98, iksarB: 0.96, iksarF: 0.99, iksarFR: 0.96, iksarFS: 0.97, iksarFB: 0.94,
  vahshir: 1.04, vahshirR: 1.04, vahshirS: 1.04, vahshirB: 0.97, vahshirF: 1.01, vahshirFR: 0.99, vahshirFS: 1.01, vahshirFB: 0.93,
};
// The races each class may be drawn as besides human, from the server's race / class table (classic through Planes of
// Power) and the race sheets so far (the guild lead, 2026-12-18: "more races from EQ ... different classes that make sense
// for each one"). The druid and the magician have no human figure yet, so they are always their race. The ogre warrior is
// `ogreW`: `ogre` is the boss a big change fights.
const RACES: Record<string, string[]> = {
  warrior: ['ogreW', 'vahshir', 'dwarf'], cleric: ['highelf'], ranger: ['woodelf'], bard: ['halfelf'],
  enchanter: ['erudite'], wizard: ['erudite'], necromancer: ['darkelf'], monk: ['iksar'], shaman: ['barbarian'],
  paladin: ['dwarf', 'highelf'], shadowknight: ['troll'], druid: ['halfling'], magician: ['gnome'],
};

// Attack frames, one sheet per character (2026-12-17): `<figure>A1..3` facing down-left and `<figure>K1..3` facing up-right
// (wind-up, strike, follow-through). Cut at one scale per sheet so a figure keeps its size mid-swing: [width, height, feet x]
// at the scale where a standing figure is 160 tall; the feet sit at the bottom edge.
const ATK: Record<string, [number, number, number]> = {
  warriorA1: [109, 196, 73], warriorA2: [185, 160, 128], warriorA3: [174, 160, 97], warriorK1: [125, 190, 68],
  warriorK2: [190, 166, 62], warriorK3: [180, 166, 62], warriorFA1: [127, 184, 72], warriorFA2: [169, 160, 119],
  warriorFA3: [165, 160, 107], warriorFK1: [130, 181, 65], warriorFK2: [180, 164, 55], warriorFK3: [168, 158, 52],
  paladinA1: [165, 160, 110], paladinA2: [257, 150, 169], paladinA3: [201, 160, 121], paladinK1: [173, 162, 73],
  paladinK2: [252, 157, 79], paladinK3: [182, 163, 71], paladinFA1: [161, 160, 106], paladinFA2: [225, 152, 148],
  paladinFA3: [182, 160, 117], paladinFK1: [161, 161, 65], paladinFK2: [222, 159, 70], paladinFK3: [175, 161, 65],
  shadowknightA1: [131, 172, 67], shadowknightA2: [217, 159, 142], shadowknightA3: [205, 160, 138],
  shadowknightK1: [138, 170, 79], shadowknightK2: [224, 161, 89], shadowknightK3: [203, 162, 81],
  shadowknightFA1: [122, 168, 65], shadowknightFA2: [208, 151, 129], shadowknightFA3: [169, 160, 96],
  shadowknightFK1: [140, 165, 80], shadowknightFK2: [219, 155, 89], shadowknightFK3: [167, 161, 72],
  rogueA1: [161, 160, 84], rogueA2: [203, 153, 139], rogueA3: [175, 160, 108], rogueK1: [158, 163, 90],
  rogueK2: [202, 168, 52], rogueK3: [203, 163, 95], rogueFA1: [138, 159, 65], rogueFA2: [207, 147, 125],
  rogueFA3: [210, 160, 118], rogueFK1: [144, 163, 94], rogueFK2: [202, 157, 59], rogueFK3: [178, 164, 79],
  // the second batch: front rows drawn facing right were mirrored so every front frame faces down-left; each sheet is scaled by
  // its shortest front frame, since a raised staff or a spell makes the follow-through taller than the body. The shaman's
  // ground ring sits under the feet, so those frames stand a little high.
  rangerA1: [119, 162, 55], rangerA2: [150, 163, 76], rangerA3: [206, 160, 126], rangerK1: [127, 160, 61], rangerK2: [151, 182, 68], rangerK3: [195, 181, 73],
  rangerFA1: [114, 160, 68], rangerFA2: [125, 171, 78], rangerFA3: [216, 160, 143], rangerFK1: [121, 158, 60], rangerFK2: [133, 179, 54], rangerFK3: [219, 176, 73],
  // the monk in two outfits (2026-12-18 sheets): grey / white like its standing figure, and orange with a headband (`monkO`)
  // with its own standing set, so a monk no longer changes clothes when it swings
  monkA1: [99, 156, 58], monkA2: [147, 152, 84], monkA3: [129, 160, 82], monkK1: [99, 155, 59], monkK2: [145, 152, 53], monkK3: [135, 157, 51],
  monkFA1: [77, 155, 43], monkFA2: [115, 154, 68], monkFA3: [124, 160, 71], monkFK1: [83, 153, 40], monkFK2: [118, 157, 30], monkFK3: [120, 154, 51],
  monkOA1: [112, 154, 49], monkOA2: [148, 153, 94], monkOA3: [147, 160, 61], monkOK1: [109, 153, 60], monkOK2: [134, 154, 50], monkOK3: [146, 156, 66],
  monkOFA1: [108, 154, 49], monkOFA2: [136, 156, 84], monkOFA3: [142, 160, 65], monkOFK1: [102, 153, 60], monkOFK2: [121, 156, 37], monkOFK3: [143, 156, 62],
  bardA1: [125, 162, 64], bardA2: [183, 160, 64], bardA3: [161, 160, 66], bardK1: [115, 169, 56], bardK2: [170, 167, 68], bardK3: [137, 168, 103],
  bardFA1: [128, 164, 61], bardFA2: [174, 160, 110], bardFA3: [169, 164, 104], bardFK1: [117, 166, 56], bardFK2: [176, 163, 73], bardFK3: [152, 164, 65],
  clericA1: [151, 199, 69], clericA2: [188, 175, 128], clericA3: [164, 160, 104], clericK1: [139, 185, 68], clericK2: [199, 172, 62], clericK3: [152, 170, 50],
  clericFA1: [137, 189, 64], clericFA2: [194, 164, 113], clericFA3: [152, 160, 74], clericFK1: [142, 183, 82], clericFK2: [199, 168, 56], clericFK3: [141, 166, 53],
  wizardA1: [149, 181, 89], wizardA2: [239, 163, 173], wizardA3: [241, 160, 172], wizardK1: [131, 169, 61], wizardK2: [217, 173, 52], wizardK3: [234, 166, 68],
  wizardFA1: [144, 183, 84], wizardFA2: [221, 166, 156], wizardFA3: [229, 160, 166], wizardFK1: [114, 172, 43], wizardFK2: [200, 180, 50], wizardFK3: [216, 168, 62],
  enchanterA1: [134, 160, 75], enchanterA2: [241, 179, 156], enchanterA3: [224, 160, 133], enchanterK1: [126, 164, 56], enchanterK2: [240, 175, 90], enchanterK3: [224, 164, 95],
  enchanterFA1: [137, 160, 74], enchanterFA2: [206, 182, 137], enchanterFA3: [201, 160, 110], enchanterFK1: [129, 161, 58], enchanterFK2: [189, 187, 57], enchanterFK3: [200, 161, 95],
  necromancerA1: [162, 182, 62], necromancerA2: [264, 160, 184], necromancerA3: [216, 164, 143], necromancerK1: [156, 181, 65], necromancerK2: [245, 170, 71], necromancerK3: [146, 174, 64],
  necromancerFA1: [151, 174, 45], necromancerFA2: [257, 160, 200], necromancerFA3: [219, 163, 162], necromancerFK1: [165, 177, 66], necromancerFK2: [248, 185, 60], necromancerFK3: [116, 179, 50],
  shamanA1: [159, 169, 88], shamanA2: [218, 160, 84], shamanA3: [184, 162, 84], shamanK1: [150, 171, 76], shamanK2: [217, 154, 118], shamanK3: [185, 168, 96],
  shamanFA1: [141, 170, 63], shamanFA2: [225, 164, 106], shamanFA3: [189, 160, 96], shamanFK1: [138, 170, 61], shamanFK2: [236, 156, 119], shamanFK3: [189, 164, 96],
};
/** The attack frame `frame` (1-3) for figure `name` facing `back` or front, or null when it has no attack sheet yet. */
export function attackFrame(name: string, back: boolean, frame: number): string | null {
  const k = `${name}${back ? 'K' : 'A'}${frame}`;
  return k in ATK ? k : null;
}
/** An attack frame with the feet at (0, 0), scaled like a standing figure `h` tall. */
export function AttackFigure({ frame, h, flip = false }: { frame: string; h: number; flip?: boolean }) {
  const [w, fh, ax] = ATK[frame], s = h / 160;
  return <image href={`${SRC}${frame}.webp`} x={-ax * s} y={-fh * s} width={w * s} height={fh * s} preserveAspectRatio="none" transform={flip ? 'scale(-1 1)' : undefined} />;
}

/** Which view a figure shows. Standing: `front` (facing down-left) and `back` (up-right). Walking: `walkBack` (up-right, mid
 *  step) and `side` (profile, walking left); a walker coming down uses the standing front. `flip` mirrors any of them. */
export type Facing = { view: 'front' | 'back' | 'walkBack' | 'side'; flip: boolean };
export const FRONT: Facing = { view: 'front', flip: false };
/** The facing for moving by (dx, dy) on screen: the side profile along the floor (an iso axis is 2:1, so a shallow move),
 *  the back going up a steeper line (a flight up, into a room), the front coming down; mirrored to the side it heads.
 *  `still` gives a standing pose looking that way instead (no profile: the side sheet is mid-stride). */
export const facingTo = (dx: number, dy: number, still = false): Facing =>
  !still && Math.abs(dy) <= 0.6 * Math.abs(dx) ? { view: 'side', flip: dx > 0 }
  : dy < 0 ? { view: still ? 'back' : 'walkBack', flip: dx < 0 } : { view: 'front', flip: dx > 0 };
/** One of four standing facings, picked by `n`, for figures standing about (workers, victors, the queue). */
export const facingOf = (n: number): Facing => ({ view: Math.floor(n / 2) % 2 ? 'back' : 'front', flip: n % 2 === 1 });
const SUFFIX = { front: '', back: 'R', walkBack: 'B', side: 'S' } as const;
// Every class has a female figure. The first female sheet was used only where it read as female (the guild lead,
// 2026-12-17: the monk, shadow knight and rogue "don't have femininity ... most just added a braid"); those four were redrawn
// the same day. A class missing from FIG_W's `<class>F` entries falls back to the male figure.
/** An integer hash that spreads consecutive n (a plain multiply leaves n mod 7 in a fixed pattern). */
const mix = (n: number) => { let h = Math.imul(n + 1, 0x9e3779b1); h ^= h >>> 15; h = Math.imul(h, 0x85ebca6b); return (h ^ (h >>> 13)) >>> 0; };
/** A class figure, female for two in three `n`. Not `n % 2`: the callers pick the class with an odd multiplier mod 14, so
 *  parity followed the class and half the classes could never be drawn female. */
export const classFigure = (cls: string, n: number) => {
  // about three in seven are one of the class's other races (a spread hash of n, since a caller's n for one class shares
  // its residue mod 14)
  const races = RACES[cls] ?? [], h = mix(n);
  // a race is female on the same rule as a class (every race set has its `<race>F` row)
  if (races.length && (!(cls in FIG_W) || h % 7 < 3)) {
    const race = races[(h >>> 3) % races.length];
    return n % 3 !== 0 && `${race}F` in FIG_W ? `${race}F` : race;
  }
  // a monk wears one of its two outfits, by its place, so the same worker keeps its clothes. By n / 14, for the same reason
  // as above.
  const base = cls === 'monk' && Math.floor(n / 14) % 2 === 0 ? 'monkO' : cls;
  return n % 3 !== 0 && `${base}F` in FIG_W ? `${base}F` : base;
};
const MON_W: Record<string, number> = { golem: 253, automaton: 248, drake: 318, lich: 214, fireling: 225, beetle: 384, ogre: 335 };

/** A character standing with its feet at (0, 0), `h` px tall. */
export function Figure({ name, h: h0, flip = false, view = 'front' }: { name: string; h: number; flip?: boolean; view?: Facing['view'] }) {
  // a figure with no walking-away sheet yet (the races) walks away in its standing back view
  const file = [`${name}${SUFFIX[view]}`, ...(view === 'walkBack' ? [`${name}R`] : [])].find(f => f in FIG_W) ?? name;
  const h = h0 * (FIG_SCALE[file] ?? 1);
  const w = (FIG_W[file] ?? 120) * (h / 160);
  return <image href={`${SRC}${file}.webp`} x={-w / 2} y={-h} width={w} height={h} preserveAspectRatio="none" transform={flip ? 'scale(-1 1)' : undefined} />;
}

/** The monster a release is fought as: a big change fighting alone meets the ogre; otherwise the bot is a clockwork
 *  automaton, the website a stone golem, Mimic a drake, the log reader (agent) the stone beetle, a relay a fire elemental,
 *  anything else a lich. */
export function monsterFor(release: string, big = false): string {
  if (big) return 'ogre';
  if (/^bot/i.test(release)) return 'automaton';
  if (/^web/i.test(release)) return 'golem';
  if (/^agent/i.test(release)) return 'beetle';
  if (/^mimic/i.test(release)) return 'drake';
  if (/relay/i.test(release)) return 'fireling';
  return 'lich';
}
export function Monster({ name, h }: { name: string; h: number }) {
  const w = (MON_W[name] ?? 240) * (h / 300);
  return <image href={`${SRC}${name}.webp`} x={-w / 2} y={-h} width={w} height={h} preserveAspectRatio="none" />;
}

/** The painted wall torch, its bracket at (0, 0). */
export function PaintedTorch({ x, y, s = 0.42 }: { x: number; y: number; s?: number }) {
  return <image href={`${SRC}torch.webp`} x={x - 37 * s} y={y - 110 * s} width={74 * s} height={152 * s} preserveAspectRatio="none" />;
}
