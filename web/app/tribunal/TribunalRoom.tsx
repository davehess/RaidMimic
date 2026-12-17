'use client';
// The Tribunal, the release lair and the victors' hall, drawn INSIDE the isometric dungeon map (OfficeSceneIso.tsx). The
// story reads one way (the guild lead, 2026-12-17: "The release queue is after going to the tribunal ... on the other side
// of the boss fight we should see those features together"; "It's awkward to see them move up the tower, back down the
// tower, say 'i'm good' then go down and fight the boss"):
//   hall -> the hallway -> up the stairwell's flight to the upper gallery -> the Tribunal (six judges) -> straight on into
//   the boss room, where the release queue waits by the sealed door (the Mimic releases as chests, the queued changes beside
//   them) -> the release's boss -> on into the victors' hall, where each shipped release's changes stand together.
// One map at one scale (DECISIONS §729); see the geometry block below.
// The walker never goes back into the hall. useTribunal() returns `layer`, SVG drawn on top of the hall (it never dims it),
// and `controls`, the Previous/Next stepper and the verdict summary under the scene. A big change fights alone; a normal one
// with its release's party. A `queued` change (its trials run at the stable cut) stands in the lair's queue with its release
// mates: one stepper entry per release, no fight. The walk is a CSS transition on the walker's transform, so only signs,
// speech and HP are React state. With prefers-reduced-motion everything lands at once and nothing auto-advances.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { TRIALS, partyOf, type TribunalCase, type Verdict } from '@/lib/officeTribunal';
import type { OfficeParcel } from '@/lib/officeData';
import { ART } from './officeArt';
import { Torch } from './officeThemes';
import { WALL, edge, pts, toIso, type Pt } from './isoKit';
import { AttackFigure, CLASSES, FRONT, Figure, Monster, attackFrame, PaintedFloor, PaintedWall, Prop, classFigure, facingOf, facingTo, monsterFor, type Facing } from './paintedKit';

const COL: Record<Verdict, string> = { p: ART.vp, g: ART.vg, n: ART.vn, '?': ART.vq };
const SYM: Record<Verdict, string> = { p: '✓', g: '✗', n: '–', '?': '?' };
const WORD: Record<Verdict, string> = { p: 'passed', g: 'guilty', n: 'not needed', '?': 'not yet run' };

type Sign = { v: Verdict } | null;
type Say = { x: number; y: number; text: string } | null;

const short = (t: string) => t.replace(/\s*\(.*\)\s*$/, '');

// ---- one map, one scale (the guild lead's Desk pick B, 2026-12-17: "The scale isn't the same, the doorways don't line up with
// size.. There's no hallway between the two rooms"; DECISIONS §729). Every room uses the hall's projection (toIso) and the
// hall's wall height, so a doorway is the same size everywhere. The hall is on the ground floor; a hallway off its open right
// side leads to a stairwell room, and one flight climbs to the upper floor, which stands one wall height up. The upper floor
// is a gallery behind the hall's back wall: the Tribunal (the biggest room after the hall) leads straight into the boss room,
// and that into the victors' hall (the guild lead: "That room should lead directly into the boss battle room, and then into the
// victor's hall"). Rooms that touch share their edge with no wall between, so the next room shows through; only outside
// edges get walls.
type Box = { gx: number; gy: number; w: number; h: number; z: number };
const UP = WALL;
const TRIB: Box = { gx: 12, gy: -6, w: 7, h: 6, z: UP };
const BOSS: Box = { gx: 5, gy: -6, w: 7, h: 5, z: UP };
const VICT: Box = { gx: 0, gy: -6, w: 5, h: 5, z: UP };
const WELL: Box = { gx: 12, gy: 0, w: 4, h: 6, z: 0 };
const HALLWAY: Box = { gx: 10, gy: 2, w: 2, h: 2, z: 0 };
const onto = (r: Box) => (cx: number, cy: number, z = 0): Pt => toIso(r.gx + cx, r.gy + cy, r.z + z);
const at = onto(TRIB), la = onto(BOSS), va = onto(VICT), wa = onto(WELL);

// A judge's feet on the floor, in trial order from the left round to the right. They sit in a horseshoe round the middle of
// the room, facing the champion who stands at its open end (the guild lead, 2026-12-17: "the tribunal should all be sitting
// facing the middle").
const MIDDLE: [number, number] = [3.3, 2.7];
const SEATS: Pt[] = [160, 186, 212, 238, 264, 290].map(deg => {
  const a = (deg * Math.PI) / 180;
  return at(MIDDLE[0] + 2.3 * Math.cos(a), MIDDLE[1] + 2.3 * Math.sin(a));
});
const SEAT_ORDER = [0, 1, 2, 3, 4, 5].sort((a, b) => SEATS[a][1] - SEATS[b][1] || SEATS[a][0] - SEATS[b][0]);

// Where each shipped release's party stands in the victors' hall (the newest four).
const VSPOTS: Pt[] = [va(2.5, 1.6), va(1.3, 3.1), va(3.7, 3.1), va(2.5, 4.3)];

// The stairwell's one flight: up the room's middle toward the back, from the floor at its front to the Tribunal's front edge
// (one wall height up). Drawn as STEPS treads, then the walker, then the near railing, so a climber passes behind the bars.
const FLIGHT = { gx0: 1, gx1: 3, foot: 5.4, head: 0, steps: 10 };
const stairAt = (t: number): Pt => wa(2, FLIGHT.foot - (FLIGHT.foot - FLIGHT.head) * t, UP * t);

// The walk. STAND: the champion stands at the open end of the judges' horseshoe.
const HOME: Pt = toIso(9.6, 0.4), STAND: Pt = at(3.3, 5.0);
const UP_STAIRS: Pt[] = [HOME, toIso(9.6, 3), toIso(11, 3), wa(0.6, 3.2), wa(0.6, 5.8), wa(2, 5.8), stairAt(0), stairAt(1), at(3.3, 5.6), STAND];
/** A walk along points at an even pace: each leg's time from its length. */
const legs = (pts: Pt[], msPerPx = 3.2): [Pt, number][] =>
  pts.slice(1).map((p, i) => [p, Math.max(160, Math.round(Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]) * msPerPx))]);
// The boss room: the release queue (chests and the waiting changes) along its back wall on the left, the sealed release door
// in the back wall on the right, the fight in the front half; out through its open left side into the victors' hall.
const BOSS_AT: Pt = la(5.2, 2.6);
const FIGHT: [number, number][] = [[3.2, 3.2], [3.6, 4.1], [2.4, 3.8], [2.9, 4.6]];
const fightAt = (k: number): Pt => la(...FIGHT[k % FIGHT.length]);
const chestAt = (i: number): [number, number] => [1.7 + i * 1.05, 0.6];
const queueAt = (k: number): Pt => la(1.9 + Math.min(k, 3) * 0.9, 1.7);
// From the Tribunal into the boss room, and on into the victors' hall, never back through the hall.
const TO_BOSS: Pt[] = [STAND, at(1.2, 4.4), at(-0.6, 3.4), queueAt(0)];
const BOSS_EXIT: Pt = la(0.3, 3.4), VDOOR: Pt = va(4.2, 2.6);
// A judge's reaction to its verdict, once, and never with reduced motion.
const JUDGE_CSS = `@media (prefers-reduced-motion: no-preference){.j-yes{animation:j-yes .7s ease-out}.j-no{animation:j-no .6s ease-in-out}}
@keyframes j-yes{0%,60%,100%{transform:translateY(0)}30%{transform:translateY(-9px)}80%{transform:translateY(-4px)}}
@keyframes j-no{0%,100%{transform:translateX(0)}20%{transform:translateX(-6px)}40%{transform:translateX(6px)}60%{transform:translateX(-4px)}80%{transform:translateX(3px)}}`;
// Where the judges' words appear: just under the Tribunal's front edge.
const SAY: Pt = [at(3.5, 6)[0], at(3.5, 6)[1] + 12];

// A name chip: centred at x, or hanging to one side of x (side 1 = to the right, -1 = to the left).
function Chip({ x, y, text, side = 0 }: { x: number; y: number; text: string; side?: 0 | 1 | -1 }) {
  const w = text.length * 6.6 + 12;
  const x0 = side === 0 ? x - w / 2 : side === 1 ? x + 14 : x - 14 - w;
  return (
    <g pointerEvents="none">
      <rect x={x0} y={y} width={w} height="18" rx="5" fill={ART.pill} />
      <text x={x0 + w / 2} y={y + 13} textAnchor="middle" fill={ART.parchment} fontSize="12">{text}</text>
    </g>
  );
}

/** A room's title chip, centred over its back wall. */
function Title({ p, text }: { p: Pt; text: string }) {
  const w = text.length * 8.6 + 24;
  return (
    <g pointerEvents="none">
      <rect x={p[0] - w / 2} y={p[1] - 34} width={w} height="26" rx="8" fill={ART.pill} />
      <text x={p[0]} y={p[1] - 16} textAnchor="middle" fill={ART.paper} fontSize="16">{text}</text>
    </g>
  );
}

// The Tribunal: the biggest room after the hall, at the right end of the upper gallery. Its back wall runs on into the boss
// room's; its left side is open onto the boss room. The stone face under its front edge is the stairwell's back wall.
function Room() {
  const back = at(TRIB.w / 2, 0, WALL);
  return (
    <>
      <PaintedFloor id="trib" at={at} w={TRIB.w} h={TRIB.h} />
      <PaintedWall side="right" at={at} len={TRIB.w} height={WALL} />
      <Torch x={at(1.4, 0)[0]} y={at(1.4, 0, WALL - 60)[1]} />
      <Torch x={at(5.6, 0)[0]} y={at(5.6, 0, WALL - 60)[1]} />
      <Title p={back} text="The Tribunal" />
    </>
  );
}

// Under the upper floor: the face below the Tribunal's front edge (the stairwell's back wall) and below the boss room's front
// edge where it clears the hall, in the same painted stone; the Tribunal's outer right side in shade.
function UnderFaces() {
  const side = pts([toIso(TRIB.gx + TRIB.w, TRIB.gy, 0), toIso(TRIB.gx + TRIB.w, 0, 0), at(TRIB.w, TRIB.h), at(TRIB.w, 0)]);
  return (
    <>
      <polygon points={side} fill={ART.brick2} stroke={edge} /><polygon points={side} fill="rgba(0,0,0,.45)" />
      <PaintedWall side="right" at={onto({ gx: 10, gy: -1, w: 2, h: 0, z: 0 })} len={2} height={UP} />
      <PaintedWall side="right" at={onto({ gx: TRIB.gx, gy: 0, w: TRIB.w, h: 0, z: 0 })} len={TRIB.w} height={UP} />
    </>
  );
}

// The hallway off the hall's open right side and the stairwell room it leads to, with its one flight up to the Tribunal.
// The flight is stone drawn here until its painted pieces come (DECISIONS §729: flight, landing and near railing as separate
// art); the railing is <StairRail>, drawn after the walker.
function Stairwell() {
  const { gx0, gx1, foot, head, steps } = FLIGHT;
  const g = (t: number) => foot - (foot - head) * t;
  const treads: ReactNode[] = [];
  for (let i = steps - 1; i >= 0; i--) {
    const t0 = i / steps, t1 = (i + 1) / steps, z1 = UP * t1, z0 = UP * t0;
    const top = pts([wa(gx0, g(t1), z1), wa(gx1, g(t1), z1), wa(gx1, g(t0), z1), wa(gx0, g(t0), z1)]);
    const rise = pts([wa(gx0, g(t0), z0), wa(gx1, g(t0), z0), wa(gx1, g(t0), z1), wa(gx0, g(t0), z1)]);
    treads.push(<g key={i}><polygon points={top} fill={ART.stone} /><polygon points={top} fill="rgba(255,255,255,.12)" />
      <polygon points={rise} fill={ART.brick2} /><polygon points={rise} fill="rgba(0,0,0,.25)" /></g>);
  }
  const stringer = pts([wa(gx1, foot, 0), wa(gx1, head, 0), wa(gx1, head, UP), wa(gx1, foot, UP / steps)]);
  return (
    <>
      <PaintedFloor id="hallway" at={onto(HALLWAY)} w={HALLWAY.w} h={HALLWAY.h} />
      <PaintedFloor id="well" at={wa} w={WELL.w} h={WELL.h} />
      {treads}
      <polygon points={stringer} fill={ART.brick2} stroke={edge} /><polygon points={stringer} fill="rgba(0,0,0,.4)" />
    </>
  );
}
function StairRail() {
  const { gx1, foot, head, steps } = FLIGHT;
  const posts = Array.from({ length: steps / 2 + 1 }, (_, k) => {
    const t = k / (steps / 2), p = wa(gx1, foot - (foot - head) * t, UP * t);
    return [p, [p[0], p[1] - 34]] as [Pt, Pt];
  });
  return (
    <g pointerEvents="none">
      {posts.map(([a, b], k) => <line key={k} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={ART.iron} strokeWidth="3" />)}
      <polyline points={pts(posts.map(p => p[1]))} fill="none" stroke={ART.iron} strokeWidth="4" strokeLinecap="round" />
    </g>
  );
}

// The victors' hall: the left end of the upper gallery, each shipped release's changes standing together under its name.
function Victors({ groups }: { groups: { release: string; members: TribunalCase[] }[] }) {
  return (
    <>
      <PaintedFloor id="victors" at={va} w={VICT.w} h={VICT.h} />
      <PaintedWall side="left" at={va} len={VICT.h} height={WALL} />
      <PaintedWall side="right" at={va} len={VICT.w} height={WALL} />
      <polygon points={pts([va(0, 0), va(0, VICT.h), va(0, VICT.h, WALL), va(0, 0, WALL)])} fill="rgba(0,0,0,.14)" pointerEvents="none" />
      <Torch x={va(2.5, 0)[0]} y={va(2.5, 0, WALL - 60)[1]} />
      <Title p={va(VICT.w / 2, 0, WALL)} text="Victors' hall" />
      {groups.map((g, gi) => {
        const [x, y] = VSPOTS[gi];
        const n = g.members.length;
        return (
          <g key={g.release}>
            {g.members.map((m, k) => (
              <g key={m.title} transform={`translate(${x + (k - (n - 1) / 2) * 26} ${y})`}><Hero big={m.big} cls={partyClass(k + gi)} face={facingOf(k + gi)} /></g>
            ))}
            {/* the name over the group, or under its feet for every other group, so neighbouring names never meet */}
            <Chip x={x} y={gi % 2 ? y + 8 : y - (g.members.some(m => m.big) ? 92 : 66)} text={g.release} />
          </g>
        );
      })}
    </>
  );
}

// The boss room: the middle of the upper gallery, between the Tribunal (open on its right) and the victors' hall (open on its
// left). The release queue waits along its back wall on the left; the release's door is in the back wall on the right.
function Lair({ open, release, parcels }: { open: boolean; release: string; parcels: OfficeParcel[] }) {
  const [dx, dy] = la(0, 0);
  const label = la(5.65, 0, WALL - 4);
  return (
    <>
      <PaintedFloor id="lair" at={la} w={BOSS.w} h={BOSS.h} />
      <PaintedWall side="right" at={la} len={BOSS.w} height={WALL} />
      <Torch x={la(3.4, 0)[0]} y={la(3.4, 0, WALL - 60)[1]} />
      <Title p={la(BOSS.w / 2, 0, WALL)} text="Boss room" />
      {/* the release door (painted) in the back wall: sealed with a glowing rune until the release ships, then standing open */}
      <g transform={`matrix(1 .5 0 1 ${dx} ${dy})`}>
        {open
          ? <image href="/tribunal/doorOpen.webp" x={174} y={-128} width={104} height={128} preserveAspectRatio="none" />
          : <image href="/tribunal/doorSealed.webp" x={182} y={-128} width={88} height={128} preserveAspectRatio="none" />}
      </g>
      {!open && (
        <g pointerEvents="none">
          <rect x={label[0] - 78} y={label[1] - 30} width="156" height="26" rx="8" fill={ART.pill} />
          <text x={label[0]} y={label[1] - 12} textAnchor="middle" fill={ART.paper} fontSize="16">{release}</text>
        </g>
      )}
      {/* the release queue: the newest Mimic releases as chests along the back wall, newest on the left */}
      {(() => { const [qx, qy] = la(2.6, 0, WALL - 40); return (
        <g pointerEvents="none">
          <rect x={qx - 64} y={qy - 4} width="128" height="22" rx="7" fill={ART.pill} />
          <text x={qx} y={qy + 12} textAnchor="middle" fill={ART.paper} fontSize="14">release queue</text>
        </g>); })()}
      {parcels.slice(0, 4).map((q, i) => {
        const [cx, cy] = chestAt(i), [x, y] = la(cx, cy + 0.3);
        return (
          <g key={q.tag}>
            <title>{`${q.kind === 'beta' ? 'Beta' : 'Stable'} ${q.tag}`}</title>
            <Prop name={q.kind === 'beta' ? 'chest' : 'chestOpen'} x={x} y={y} w={q.kind === 'beta' ? 50 : 52} />
          </g>
        );
      })}
      {/* the queue's keeper: the Raid Mimic chest at the head of the line, mouth open once the door is */}
      {(() => { const [x, y] = la(0.7, 0.9); return (
        <g transform={`translate(${x} ${y})`} pointerEvents="none">
          <title>Raid Mimic keeps the queue</title>
          <ellipse cy="2" rx="28" ry="9" fill="rgba(0,0,0,.3)" />
          <Figure name={open ? 'mimicOpen' : 'mimicSmile'} h={72} />
        </g>); })()}
      {/* tags after every chest, so a nearer chest never covers a farther chest's tag */}
      {parcels.slice(0, 4).map((q, i) => {
        const [cx, cy] = chestAt(i), [x, y] = la(cx, cy + 0.3, 44);
        // each chest sits 21 px lower than the one before it, so alternate rows 44 px apart keep neighbours clear
        return <Chip key={`tag-${q.tag}`} x={x} y={y - 14 - (i % 2) * 44} text={q.tag} />;
      })}
    </>
  );
}

// A judge on a stone throne, head at (0,0); the sign above and the name below are drawn by the room.
// A judge: the painted stone throne with one of the six seated, hooded judges on it (one robe trim each). Local y = 40 is the floor.
function Judge({ i }: { i: number }) {
  return (
    // The six sit facing the middle of the room (the guild lead, 2026-12-17: "the tribunal should all be sitting facing the
    // middle"): the painted judges face down-left, which is already inward for the three on the right wall; the three on the
    // left wall are mirrored, throne and all.
    <g transform={i < 3 ? 'scale(-1 1)' : undefined}>
      <Prop name="throne" x={0} y={40} w={64} />
      <g transform="translate(0 44)"><Figure name={`judge${i % 6}`} h={74} /></g>
    </g>
  );
}

// ---- the change (a hero) and the release boss (a painted monster, paintedKit.tsx) ----------------------------------------
// Origin is the feet of both, so a position is a spot on the floor. A normal change is a warrior (or the class `cls` names,
// so a party is mixed); a big change, which solos its release, is the paladin, drawn larger. The painted figures face down-left;
// `face` turns one any of six ways, front, back or side view, mirrored or not (the guild lead, 2026-12-17: "We need to get each
// one in different angles"). `atk` 1-3 shows that frame of its attack (the guild lead, 2026-12-17: "we could use attacking
// animations as well") when the figure has an attack sheet; one without keeps its standing pose and only lunges.
function Hero({ big, cls, face = FRONT, atk = 0 }: { big: boolean; cls?: string; face?: Facing; atk?: number }) {
  const name = big ? 'paladin' : (cls ?? 'warrior'), h = big ? 84 : 52;
  const frame = atk ? attackFrame(name, face.view === 'back' || face.view === 'walkBack', atk) : null;
  return (
    <>
      <ellipse cy="2" rx={big ? 22 : 14} ry={big ? 7 : 5} fill="rgba(0,0,0,.3)" />
      {frame ? <AttackFigure frame={frame} h={h} flip={face.flip} /> : <Figure name={name} h={h} flip={face.flip} view={face.view} />}
    </>
  );
}
const partyClass = (k: number) => classFigure(CLASSES[(k * 5 + 1) % CLASSES.length], k);

/** What the ruling says about verdict `k` of trial `ji`, one bubble per line: its own line when the ruling names the round;
 *  on the trial's last verdict, every line the ruling lists without a round (the fixes, told once); and a plain line for a
 *  guilty with nothing written for it. */
function findingsFor(c: TribunalCase, ji: number, k: number, v: Verdict): string[] {
  const list = c.findings?.[ji] ?? [];
  const own = list.filter(f => f.round === k).map(f => f.text);
  const loose = k === c.verdicts[ji].length - 1 ? list.filter(f => f.round === undefined).map(f => f.text) : [];
  const out = [...own, ...loose];
  return out.length ? out : v === 'g' ? ['fixed and tried again.'] : [];
}

/** A speech bubble, wrapped to lines of about 70 characters (at most four). */
function Bubble({ say }: { say: NonNullable<Say> }) {
  const lines: string[] = [];
  for (const word of say.text.split(' ')) {
    const last = lines[lines.length - 1];
    if (last !== undefined && (last + ' ' + word).length <= 70) lines[lines.length - 1] = last + ' ' + word; else lines.push(word);
  }
  const shown = lines.slice(0, 4);
  if (lines.length > 4) shown[3] = shown[3].replace(/\s*\S*$/, ' …');
  const w = Math.min(540, Math.max(...shown.map(l => l.length)) * 7.4 + 24), h = shown.length * 18 + 14;
  return (
    <g transform={`translate(${Math.max(46, Math.min(1434 - w, say.x - w / 2))} ${say.y})`}>
      <rect width={w} height={h} rx="10" fill={ART.bubble} stroke={ART.ink} strokeWidth="1.5" />
      {shown.map((l, i) => <text key={i} x="12" y={22 + i * 18} fill={ART.ink} fontSize="13" fontWeight="700">{l}</text>)}
    </g>
  );
}

/** `focus` is where the story is happening, for the phone camera (OfficeSceneIso.tsx); null when nothing is on. */
export function useTribunal(allCases: TribunalCase[], parcels: OfficeParcel[] = []): { layer: ReactNode; controls: ReactNode; focus: Pt | null } {
  // A release's queued changes are one stepper entry (the party stands together).
  const cases = useMemo(() => allCases.filter((c, i) => c.end !== 'queued' || allCases.findIndex(o => o.end === 'queued' && o.release === c.release) === i), [allCases]);
  const [cur, setCur] = useState(0);
  const [signs, setSigns] = useState<Sign[]>(() => TRIALS.map(() => null));
  const [hero, setHero] = useState<Pt>(HOME);
  const [face, setFace] = useState<Facing>(FRONT);
  const [walkMs, setWalkMs] = useState(0);
  const [heroOn, setHeroOn] = useState(true);
  const [say, setSay] = useState<Say>(null);
  // off = door sealed; live / dead = the party fighting / standing over the boss; left = the party has gone on to the victors' hall.
  const [fight, setFight] = useState<'off' | 'live' | 'dead' | 'left'>('off');
  const [won, setWon] = useState(false);
  // The party's swing: 0 standing, then 1 wind-up, 2 strike, 3 follow-through (attack sheets in paintedKit.tsx).
  const [atk, setAtk] = useState(0);
  const lunge = atk === 2;
  const [hp, setHp] = useState(120);
  const [banner, setBanner] = useState('');
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const auto = useRef(true);
  const n = cases.length;
  const c = cases[cur];
  const party = c ? partyOf(allCases, c) : [];

  const run = useCallback((i: number) => {
    timers.current.forEach(clearTimeout); timers.current = [];
    const f = cases[i];
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const later = (ms: number, fn: () => void) => {
      const id = setTimeout(() => { timers.current = timers.current.filter(t => t !== id); fn(); }, reduce ? 0 : ms);
      timers.current.push(id);
    };
    setSigns(TRIALS.map(() => null)); setSay(null); setFight('off'); setWon(false); setHp(120); setBanner(''); setAtk(0);
    setWalkMs(0); setHero(HOME); setHeroOn(true);
    // The next case starts when this one's story ends, not on a fixed clock: a case with many findings takes a minute to read.
    // Never with reduced motion (every delay is 0 there, so it would spin) or once the viewer has used Previous / Next.
    const next = (ms: number) => { if (!reduce && cases.length > 1) later(ms, () => { if (auto.current) setCur(k => (k + 1) % cases.length); }); };
    if (f.end === 'queued') {
      // Nothing has been judged: the signs say so at once, and the party waits in the queue. No walk, no fight.
      setSigns(TRIALS.map((_, ji) => ({ v: f.verdicts[ji][f.verdicts[ji].length - 1] })));
      setHeroOn(false);
      next(9000);
      return;
    }
    const mine = Math.max(0, partyOf(allCases, f).findIndex(m => m.title === f.title));
    // The walker faces where it is going: in profile across a floor, its back climbing a flight or going into a room, its
    // front coming down, mirrored to the side it heads.
    let at0: Pt = HOME;
    const walk = (path: [Pt, number][], done: () => void) => {
      const [[x, y], ms] = path[0], [fx, fy] = at0;
      at0 = [x, y];
      later(30, () => { setWalkMs(reduce ? 0 : ms); setFace(facingTo(x - fx, y - fy)); setHero([x, y]); });
      // At the end of a walk it stops: the same way round, in a standing pose.
      later(ms + 60, () => {
        if (path.length > 1) { walk(path.slice(1), done); return; }
        setFace(f => ({ view: f.view === 'walkBack' ? 'back' : f.view === 'side' ? 'front' : f.view, flip: f.flip }));
        done();
      });
    };
    walk(legs(UP_STAIRS), () => {
      // Arrived: turn round to face the judges, who sit behind the spot.
      const mid = at(...MIDDLE);
      setFace(facingTo(mid[0] - STAND[0], mid[1] - STAND[1], true));
      // Each verdict in turn: the judge's sign, and what the ruling found when it says (the guild lead, 2026-12-17: "we don't
      // see why they're failing or passing in the tribunal and what gets corrected"). A verdict with words stays up long
      // enough to read.
      let t = 0;
      f.verdicts.forEach((list, ji) => list.forEach((v, k) => {
        t += 550;
        later(t, () => { setSay(null); setSigns(s => s.map((o, i) => (i === ji ? { v } : o))); });
        for (const said of findingsFor(f, ji, k, v)) {
          later(t, () => setSay({ x: SAY[0], y: SAY[1], text: `${TRIALS[ji]}, ${WORD[v]}: ${said}` }));
          t += 3000;
        }
      }));
      later(t + 900, () => {
        if (f.end === 'held') { setSay({ x: SAY[0], y: SAY[1], text: 'Trials not yet run. Waiting in the room.' }); setBanner(f.why); next(6000); return; }
        setSay({ x: SAY[0], y: SAY[1], text: 'Not guilty on every trial it faced.' });
        later(1100, () => {
          setSay(null);
          // Straight on into the boss room's release queue: never back through the hall.
          walk(legs(TO_BOSS), () => {
            setSay({ x: queueAt(0)[0], y: queueAt(0)[1] - 96, text: `In the release queue for ${f.release}` });
            later(1500, () => {
              setSay(null);
              walk([[fightAt(mine), 700]], () => {
                setHeroOn(false); setFight('live');
                const hits = f.big ? 7 : 4;
                for (let k = 1; k <= hits; k++) later(k * 420, () => {
                  setHp(Math.max(0, 120 - 120 * k / hits));
                  setAtk(1); later(110, () => setAtk(2)); later(230, () => setAtk(3)); later(360, () => setAtk(0));
                });
                later(hits * 420 + 400, () => {
                  setFight('dead'); setBanner(f.why);
                  setSay({ x: BOSS_AT[0] - 120, y: BOSS_AT[1] - 60, text: `${f.release} shipped.` });
                  // Out through the far door to the victors' hall, where the party joins its release.
                  later(1300, () => {
                    setSay(null); setFight('left'); setHeroOn(true); setWalkMs(0); setHero(fightAt(mine));
                    walk([[BOSS_EXIT, 900], [VDOOR, 900]], () => { setHeroOn(false); setWon(true); next(5000); });
                  });
                });
              });
            });
          });
        });
      });
    });
  }, [cases, allCases]);

  useEffect(() => {
    if (!cases.length) return;
    run(cur);
    return () => { timers.current.forEach(clearTimeout); };
  }, [cur, run, cases.length]);

  const go = (d: number) => { auto.current = false; setCur(k => (k + d + n) % n); };
  if (!c) return { layer: null, controls: null, focus: null };

  const solo = c.big, queued = c.end === 'queued';
  const bs = solo ? 1.4 : 1;
  // Shipped releases in the victors' hall, newest four. The release now on screen joins only once its fight is won.
  const groups: { release: string; members: TribunalCase[] }[] = [];
  for (const k of allCases) {
    if (k.end !== 'ship') continue;
    if (k.release === c.release && c.end === 'ship' && !won) continue;
    const g = groups.find(x => x.release === k.release);
    if (g) g.members.push(k); else if (groups.length < VSPOTS.length) groups.push({ release: k.release, members: [k] });
  }
  const layer = (
    <>
      <style>{JUDGE_CSS}</style>
      <UnderFaces />
      <Stairwell />
      <Victors groups={groups} />
      <Lair open={fight !== 'off'} release={c.release} parcels={parcels} />
      <Room />
      {SEAT_ORDER.map(i => {
        const [x, y] = SEATS[i], s = signs[i];
        return (
          <g key={i} transform={`translate(${x} ${y - 30})`}>
            {/* a judge reacts to its verdict: a nod for a pass, a shake for guilty (the guild lead, 2026-12-17: "each one can
                have an animation if they approve or disapprove"; drawn poses replace this when their sheet comes) */}
            <g key={s ? s.v : '-'} className={s?.v === 'p' ? 'j-yes' : s?.v === 'g' ? 'j-no' : undefined}>
              <g transform="scale(.75)"><Judge i={i} /></g>
            </g>
            {s && (
              <g>
                <rect x="-14" y="-68" width="28" height="28" rx="6" fill={COL[s.v]} />
                <text y="-48" textAnchor="middle" fill={ART.signText} fontSize="18" fontWeight="700">{SYM[s.v]}</text>
              </g>
            )}
          </g>
        );
      })}
      {TRIALS.map((name, i) => {
        const [x, y] = SEATS[i], w = name.length * 6.4 + 10;
        return (
          <g key={name} pointerEvents="none">
            <rect x={x - w / 2} y={y + 3} width={w} height="18" rx="5" fill={ART.pill} />
            <text x={x} y={y + 16} textAnchor="middle" fill={ART.parchment} fontSize="12">{name}</text>
          </g>
        );
      })}
      {queued && party.map((m, k) => {
        const [x, y] = queueAt(k);
        return <g key={m.title}><g transform={`translate(${x} ${y})`}><Hero big={false} cls={partyClass(k)} face={facingOf(k + 1)} /></g><Chip x={x} y={y - 30} side={1} text={short(m.title)} /></g>;
      })}
      {heroOn && (
        <g style={{ transform: `translate(${hero[0]}px, ${hero[1]}px)`, transition: walkMs ? `transform ${walkMs}ms linear` : 'none' }}>
          <Hero big={c.big} cls={partyClass(Math.max(0, party.findIndex(m => m.title === c.title)))} face={face} />
        </g>
      )}
      {/* the stair's near railing goes over the walker, so a climber passes behind the bars */}
      <StairRail />
      {fight !== 'off' && (
        <>
          {fight !== 'left' && party.map((m, k) => {
            const [x, y] = fightAt(k);
            return (
              <g key={m.title}>
                <g style={{ transform: `translate(${x + (lunge ? 18 : 0)}px, ${y}px)`, transition: 'transform 120ms' }}><Hero big={m.big} cls={partyClass(k)} face={facingTo(BOSS_AT[0] - x, BOSS_AT[1] - y, true)} atk={fight === 'live' ? atk : 0} /></g>
                <Chip x={x} y={y + 6 + (k % 2) * 20} text={short(m.title)} />
              </g>
            );
          })}
          {fight !== 'left' && <g transform={`translate(${BOSS_AT[0]} ${BOSS_AT[1]})`} opacity={fight === 'live' ? 1 : 0.25}>
            <ellipse cy="2" rx={56 * bs} ry={12 * bs} fill="rgba(0,0,0,.4)" />
            <Monster name={monsterFor(c.release, c.big)} h={128 * bs} />
            <g transform={`translate(0 ${-128 * bs - 48})`}>
              <rect x="-96" y="-4" width="192" height="24" rx="8" fill={ART.pill} />
              <text y="13" textAnchor="middle" fill={ART.bossName} fontSize="15">{c.release}</text>
              <rect x="-60" y="26" width="120" height="10" rx="5" fill={ART.hpBack} />
              <rect x="-60" y="26" width={hp} height="10" rx="5" fill={ART.hp} />
            </g>
          </g>}
        </>
      )}
      {say && <Bubble say={say} />}
    </>
  );

  const controls = (
    <>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => go(-1)} className="min-h-[44px] rounded-md border border-border bg-panel px-4 text-text hover:border-accent focus-visible:outline focus-visible:outline-2">Previous</button>
        <span className="flex-1 basis-48 font-bold text-text" aria-live="polite">
          {queued
            ? `${cur + 1} of ${n}: ${c.release}: party of ${party.length} in the release queue · fights when the stable ships`
            : `${cur + 1} of ${n}: ${c.title} → ${c.release}${solo ? ' (solo)' : party.length > 1 ? ` (party of ${party.length})` : ''}`}
        </span>
        <button type="button" onClick={() => go(1)} className="min-h-[44px] rounded-md border border-border bg-panel px-4 text-text hover:border-accent focus-visible:outline focus-visible:outline-2">Next</button>
      </div>
      {/* each trial: its verdicts, then what it found and what was fixed, as the ruling wrote it */}
      <ul className="mt-2 space-y-1 text-sm">
        {TRIALS.map((t, i) => {
          const vs = c.verdicts[i], found = c.findings?.[i] ?? [];
          if (vs.every(v => v === 'n')) return null;
          return (
            <li key={t}>
              <span className="font-bold text-text">{t}</span>{' '}
              <span className="tabular-nums text-dim">{vs.map(v => WORD[v]).join(', then ')}</span>
              {found.length > 0 && <ul className="ml-4 list-disc text-text">{found.map(f => <li key={f.text}>{f.text}</li>)}</ul>}
            </li>
          );
        })}
        {c.verdicts.some(vs => vs.every(v => v === 'n')) && (
          <li className="text-dim">
            Not needed: {TRIALS.filter((_, i) => c.verdicts[i].every(v => v === 'n')).join(', ')}.{c.skipped ? ` ${c.skipped}` : ''}
          </li>
        )}
      </ul>
      {queued
        ? <ul className="mt-1 space-y-1 text-sm text-text">{party.map(m => <li key={m.title}><b>{m.title}</b>: {m.why}</li>)}</ul>
        : banner && <p className="mt-1 text-sm text-text">{banner}</p>}
    </>
  );
  // The camera follows the walker; otherwise it holds on the fight, the queue, the victors' hall or the judges.
  const focus: Pt = heroOn ? hero
    : fight === 'live' || fight === 'dead' ? [(BOSS_AT[0] + fightAt(0)[0]) / 2, BOSS_AT[1] - 30]
    : won ? VSPOTS[0]
    : queued ? queueAt(0)
    : STAND;
  return { layer, controls, focus };
}
