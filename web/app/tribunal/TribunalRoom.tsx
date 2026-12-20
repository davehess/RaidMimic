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
import { AttackFigure, CLASSES, FRONT, Figure, Monster, PROP_SIZE, attackFrame, PaintedFloor, PaintedWall, Prop, classFigure, facingOf, facingTo, monsterFor, type Facing } from './paintedKit';

const COL: Record<Verdict, string> = { p: ART.vp, g: ART.vg, n: ART.vn, '?': ART.vq };
const SYM: Record<Verdict, string> = { p: '✓', g: '✗', n: '–', '?': '?' };
const WORD: Record<Verdict, string> = { p: 'passed', g: 'guilty', n: 'not needed', '?': 'not yet run' };

type Sign = { v: Verdict } | null;
type Say = { x: number; y: number; text: string } | null;

const short = (t: string) => t.replace(/\s*\(.*\)\s*$/, '');
const trunc = (t: string, n: number) => (t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t);
/** The agent version(s) in a title: `(agent 4.1.43 to 4.1.45)` gives `4.1.43–4.1.45`. */
const agentVer = (t: string) => { const m = /\(agent ([\d.]+)(?: to ([\d.]+))?\)/.exec(t); return m ? (m[2] ? `${m[1]}–${m[2]}` : m[1]) : ''; };
/** Which trials a change has passed so far: the last verdict of each is a pass. */
const passedOf = (c: TribunalCase) => c.verdicts.map(l => l[l.length - 1] === 'p');
/** How the party's members are told apart (?party=a roster, ?party=b name plates; neither: a plain name chip). */
export type PartyMode = 'a' | 'b' | undefined;

// ---- one map, one scale (the guild lead's Desk pick B, 2026-12-17: "The scale isn't the same, the doorways don't line up with
// size.. There's no hallway between the two rooms"; DECISIONS §729). Every room uses the hall's projection (toIso) and the
// hall's wall height, so a doorway is the same size everywhere. The hall is on the ground floor; a hallway off its open right
// side leads to a stairwell room, and one flight climbs to the upper floor, which stands one wall height up. The upper floor
// is a gallery behind the hall's back wall: the Tribunal (the biggest room after the hall) leads straight into the boss room,
// and that into the victors' hall (the guild lead: "That room should lead directly into the boss battle room, and then into the
// victor's hall"). Only a room's back edges get walls, so nothing in front of the viewer is hidden.
// Walls between the rooms (the guild lead, 2026-12-18: "put a wall in between the tribunal and the boss battle and the final
// releases. Move the final releases to the top left around a corner from the boss battle and have it battle the boss to get
// past it"): the Tribunal's left wall is a stone wall with an arched doorway into the boss room; the boss room's own left wall
// holds the release door, the boss stands in front of it, and the victors' hall lies behind that wall, around the corner at
// the top left, set forward so it shows past the wall's end.
type Box = { gx: number; gy: number; w: number; h: number; z: number };
const UP = WALL;
const TRIB: Box = { gx: 12, gy: -6, w: 7, h: 6, z: UP };
const BOSS: Box = { gx: 0, gy: -6, w: 12, h: 5, z: UP };
const VICT: Box = { gx: -5, gy: -3, w: 5, h: 5, z: UP };
// The release door in the boss room's left wall, as cells from the wall's front end (gy -1) toward the back.
const DOOR = { from: 0.1, len: 2.2 };
// The arched doorway in the Tribunal's left wall: the painted arch covers the wall's front ARCH cells.
const ARCH = 4.8;
const WELL: Box = { gx: 12, gy: 0, w: 4, h: 6, z: 0 };
const HALLWAY: Box = { gx: 10, gy: 2, w: 2, h: 2, z: 0 };
const onto = (r: Box) => (cx: number, cy: number, z = 0): Pt => toIso(r.gx + cx, r.gy + cy, r.z + z);
const at = onto(TRIB), la = onto(BOSS), va = onto(VICT), wa = onto(WELL);

// A judge's feet on the floor, in trial order from the back. The six sit in one line along the back wall (the guild lead,
// 2026-12-18: "the tribunal could all be in a line in this format"), facing out over the room to the champion standing in
// front of them; the painted judges already face that way.
const MIDDLE: [number, number] = [3.5, 1.2];
const SEATS: Pt[] = [0, 1, 2, 3, 4, 5].map(i => at(0.75 + i * 1.1, 1.2));
const SEAT_ORDER = [0, 1, 2, 3, 4, 5];
// The imp scribe: beside the last judge while the trial runs; by the quest board, beside the dungeon master, to read it out.
const IMP_DESK: Pt = at(6.6, 3.5), IMP_BOARD: Pt = toIso(1.1, 2.2);

// Where each shipped release's party stands in the victors' hall (the newest four).
const VSPOTS: Pt[] = [va(2.5, 1.5), va(1.3, 3.0), va(3.7, 3.0), va(2.5, 4.3)];

// The stairwell's one flight: up the room's middle toward the back, from the floor at its front to the Tribunal's front edge
// (one wall height up). Drawn as STEPS treads, then the walker, then the near railing, so a climber passes behind the bars.
const FLIGHT = { gx0: 1, gx1: 3, foot: 5.4, head: 0, steps: 10 };
const stairAt = (t: number): Pt => wa(2, FLIGHT.foot - (FLIGHT.foot - FLIGHT.head) * t, UP * t);

// The walk. STAND: the champion stands in front of the judges' line.
const HOME: Pt = toIso(9.6, 0.4), STAND: Pt = at(3.6, 4.3);
const UP_STAIRS: Pt[] = [HOME, toIso(9.6, 3), toIso(11, 3), wa(0.6, 3.2), wa(0.6, 5.8), wa(2, 5.8), stairAt(0), stairAt(1), at(3.3, 5.6), STAND];
/** A walk along points at an even pace: each leg's time from its length. */
const legs = (pts: Pt[], msPerPx = 3.2): [Pt, number][] =>
  pts.slice(1).map((p, i) => [p, Math.max(160, Math.round(Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]) * msPerPx))]);
// The boss room: the release queue (the chests and the waiting changes) along its back wall, kept clear of the corner the
// Tribunal's wall hides; the boss guards the release door in the left wall, so a release fights its way to the victors' hall.
const BOSS_AT: Pt = la(1.5, 3.9);
const FIGHT: [number, number][] = [[3.6, 3.3], [3.9, 4.4], [2.9, 2.6], [3.0, 4.7]];
const fightAt = (k: number): Pt => la(...FIGHT[k % FIGHT.length]);
const chestAt = (i: number): [number, number] => [3.3 + i * 1.45, 0.7];
const queueAt = (k: number): Pt => la(4.4 + Math.min(k, 3) * 0.9, 2.7);   // where a walker stops at the queue
// The muster (the guild lead, 2026-12-20: the queued betas are a raid getting ready for the stable's boss): up to eight in
// two rows on the floor in front of the chests, back row on the even places, centred on the room's right half. A front
// hero stands a diagonal step from the back hero beside it, so labels hung under every pair of feet clear the heads below.
const MUSTER_MAX = 8;
const musterAt = (k: number, n: number): Pt => {
  const cols = Math.ceil(Math.min(n, MUSTER_MAX) / 2), row = k % 2, col = Math.floor(k / 2);
  return la(6.5 - (cols - 1) * 1.15 + col * 2.3, row ? 4.7 : 2.2);
};
const MUSTER_MID: Pt = la(6.5, 3.4);
// The class each place in a party wears, and one meaning colour per class (the --wp-* slots).
const partyClassName = (k: number) => CLASSES[(k * 5 + 1) % CLASSES.length];
const wpc = (n: string) => `rgb(var(--wp-${n}))`;
const CLASS_COL: Record<string, string> = {
  warrior: wpc('orange'), paladin: wpc('bone'), shadowknight: wpc('red'), cleric: wpc('bone'), druid: wpc('green'), shaman: wpc('green'),
  ranger: wpc('green'), rogue: wpc('gold'), bard: wpc('gold'), monk: wpc('orange'), wizard: wpc('blue'), magician: wpc('blue'),
  enchanter: wpc('purple'), necromancer: wpc('purple'),
};
const classCol = (k: number) => CLASS_COL[partyClassName(k)] ?? ART.parchment;
const cap = (t: string) => t.replace(/^./, c => c.toUpperCase());
// The party's buffing: the caster hops and glows, the target gets a rising ring. Classes are toggled on the DOM by a timer
// (never React state), so the map is not re-rendered; nothing at all with reduced motion.
const MUSTER_CSS = `.mglow,.mfx{opacity:0;transform-box:fill-box;transform-origin:center}
@media (prefers-reduced-motion: no-preference){.m-src .mh{animation:m-hop 1s ease-out}.m-src .mglow{animation:m-glow 1s ease-out}.m-dst .mfx{animation:m-rise 1.2s ease-out}}
@keyframes m-hop{0%,100%{transform:translateY(0)}25%{transform:translateY(-8px)}}
@keyframes m-glow{0%{opacity:0;transform:scale(.6)}30%{opacity:.9}100%{opacity:0;transform:scale(1.7)}}
@keyframes m-rise{0%{opacity:0;transform:translateY(0) scale(.7)}30%{opacity:1}100%{opacity:0;transform:translateY(-38px) scale(1.2)}}`;
// From the Tribunal through the arch into the boss room, and on into the victors' hall, never back through the hall.
const TO_BOSS: Pt[] = [STAND, at(1.4, 3.9), at(-0.6, 3.9), la(9, 2.8), queueAt(0)];
// Through the release door: its middle, then the victors' side of it, then into the hall.
const DOOR_CY = BOSS.h - DOOR.from - DOOR.len / 2, VICT_CY = DOOR_CY + BOSS.gy - VICT.gy;
const BOSS_EXIT: Pt = la(0.4, DOOR_CY), VIN: Pt = va(VICT.w - 0.5, VICT_CY), VDOOR: Pt = va(3.4, VICT_CY + 1.2);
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

/** Six pips, one per trial in TRIALS order: gold when the change has passed that trial so far, hollow otherwise. */
function Pips({ x, y, pass }: { x: number; y: number; pass: boolean[] }) {
  return (
    <g transform={`translate(${x - 20} ${y})`}>
      {pass.map((ok, i) => (
        <circle key={i} cx={i * 8} cy="0" r="3" fill={ok ? ART.wait : 'none'} stroke={ART.wait} strokeWidth="1.2" pointerEvents="all">
          <title>{`${TRIALS[i]}: ${ok ? 'passed' : 'at the stable cut'}`}</title>
        </circle>
      ))}
    </g>
  );
}

/** A party member's label under its feet: lines of text on a plate, six pips under it. `y` is the hero's feet. The rows of the
 *  muster are far enough apart that a back-row label ends before the front-row head below it begins. */
function Plate({ x, y, lines, color, pass }: { x: number; y: number; lines: string[]; color: string; pass: boolean[] }) {
  const w = Math.max(...lines.map((l, i) => l.length * (i ? 6.7 : 7.2)), 36) + 10, h = lines.length * 14 + 5, top = y + 8;
  return (
    <g pointerEvents="none">
      <rect x={x - w / 2} y={top} width={w} height={h} rx="5" fill={ART.pill} />
      {lines.map((l, i) => <text key={i} x={x} y={top + 14 + i * 14 - (i ? 1 : 0)} textAnchor="middle" fill={color} fontSize={i ? 11 : 12} fontWeight={i ? 400 : 700}>{l}</text>)}
      <Pips x={x} y={top + h + 6} pass={pass} />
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
  // The left wall: plain stone at the back, then the painted arch, its front foot on the wall's front end. The arch is
  // painted for a back wall (its top falls to the right), so it is mirrored to run up-right along this left wall (the
  // guild lead, 2026-12-18: "door is rotated in the tribunal area").
  const [fx, fy] = at(0, TRIB.h), aw = ARCH * 40, ah = aw * (PROP_SIZE.arch[1] / PROP_SIZE.arch[0]);
  return (
    <>
      <PaintedFloor id="trib" at={at} w={TRIB.w} h={TRIB.h} />
      <PaintedWall side="left" at={at} len={TRIB.h - ARCH + 0.2} height={WALL} />
      <image href="/tribunal/arch.webp" x={-fx - aw} y={fy - ah} width={aw} height={ah} preserveAspectRatio="none" transform="scale(-1 1)" />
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
// The flight and its near railing are the painted pieces (2026-12-18 sheet, DECISIONS §729), each fitted to the box the
// flight fills; the railing is <StairRail>, drawn after the walker so a climber passes behind the bars.
function Stairwell() {
  const { gx0, gx1, foot, head } = FLIGHT;
  const x0 = wa(gx0, foot)[0], x1 = wa(gx1, head)[0], y0 = wa(gx0, head, UP)[1] - 6, y1 = wa(gx1, foot)[1] + 4;
  return (
    <>
      <PaintedFloor id="hallway" at={onto(HALLWAY)} w={HALLWAY.w} h={HALLWAY.h} />
      <PaintedFloor id="well" at={wa} w={WELL.w} h={WELL.h} />
      <image href="/tribunal/stairR.webp" x={x0} y={y0} width={x1 - x0} height={y1 - y0} preserveAspectRatio="none" />
    </>
  );
}
function StairRail() {
  const { gx1, foot, head } = FLIGHT;
  const x0 = wa(gx1, foot)[0] - 8, x1 = wa(gx1, head)[0] + 8, y0 = wa(gx1, head, UP)[1] - 48, y1 = wa(gx1, foot)[1] + 6;
  return <image href="/tribunal/railR.webp" x={x0} y={y0} width={x1 - x0} height={y1 - y0} preserveAspectRatio="none" pointerEvents="none" />;
}

// The victors' hall: behind the boss room's left wall, at the top left, each shipped release's changes standing together
// under its name. It sits behind the hall's left wall, so nothing below its floor shows.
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

// The boss room: the long middle of the upper gallery, through the arch from the Tribunal. The release queue waits along its
// back wall; the release's door is in its left wall, with the victors' hall behind it.
function Lair({ open, fighting, release, parcels }: { open: boolean; fighting: boolean; release: string; parcels: OfficeParcel[] }) {
  // The release door stands in the left wall, its foot DOOR.from cells back from the wall's front end. The painted door is
  // drawn for a left-hand wall already (the guild lead, 2026-12-18: "the door is facing the wrong way" on the back wall).
  const [dx, dy] = la(0, BOSS.h - DOOR.from), dw = DOOR.len * 40;
  const label = la(0, DOOR_CY, 150);
  return (
    <>
      <PaintedFloor id="lair" at={la} w={BOSS.w} h={BOSS.h} />
      <PaintedWall side="right" at={la} len={BOSS.w} height={WALL} />
      <PaintedWall side="left" at={la} len={BOSS.h} height={WALL} />
      <Torch x={la(3.4, 0)[0]} y={la(3.4, 0, WALL - 60)[1]} />
      <Title p={la(5, 0, WALL)} text="Boss room" />
      {/* the release door: sealed with a glowing rune until the release's boss falls, then standing open */}
      {(() => { const [pw, ph] = PROP_SIZE[open ? 'doorOpen' : 'doorSealed'], w = open ? dw * pw / PROP_SIZE.doorSealed[0] : dw, h = dw * ph / PROP_SIZE.doorSealed[0];
        return <image href={`/tribunal/${open ? 'doorOpen' : 'doorSealed'}.webp`} x={dx} y={dy - h} width={w} height={h} preserveAspectRatio="none" />; })()}
      {!open && (
        <g pointerEvents="none">
          <rect x={label[0] - 78} y={label[1] - 30} width="156" height="26" rx="8" fill={ART.pill} />
          <text x={label[0]} y={label[1] - 12} textAnchor="middle" fill={ART.paper} fontSize="16">{release}</text>
        </g>
      )}
      {/* the release queue: the newest Mimic releases as chests along the back wall, newest on the left */}
      {(() => { const [qx, qy] = la(5, 0, WALL - 40); return (
        <g pointerEvents="none">
          <rect x={qx - 64} y={qy - 4} width="128" height="22" rx="7" fill={ART.pill} />
          <text x={qx} y={qy + 12} textAnchor="middle" fill={ART.paper} fontSize="14">release queue</text>
        </g>); })()}
      {parcels.slice(0, 4).map((q, i) => {
        const [cx, cy] = chestAt(i), [x, y] = la(cx, cy + 0.3);
        // mirrored, so the lock faces out of the back wall into the room (the guild lead, 2026-12-18: "the chests are
        // turned the wrong way")
        return (
          <g key={q.tag} transform={`translate(${x} ${y}) scale(-1 1)`}>
            <title>{`${q.kind === 'beta' ? 'Beta' : 'Stable'} ${q.tag}`}</title>
            <ellipse cy="-1" rx="22" ry="7" fill="rgba(0,0,0,.3)" />
            <Prop name={q.kind === 'beta' ? 'chest' : 'chestOpen'} x={0} y={0} w={q.kind === 'beta' ? 50 : 52} />
          </g>
        );
      })}
      {/* the queue's keeper: the Raid Mimic chest at the head of the line, mouth open while its release fights. The painted
          chest's lowest point is its front corner, so it stands on that corner with its shadow under the whole base (the
          guild lead, 2026-12-18: "the mimic icon is floating") */}
      {(() => { const [x, y] = la(2.3, 1.0); return (
        <g transform={`translate(${x} ${y})`} pointerEvents="none">
          <title>Raid Mimic keeps the queue</title>
          <ellipse cy="-6" rx="34" ry="13" fill="rgba(0,0,0,.35)" />
          <Figure name={fighting ? 'mimicOpen' : 'mimicSmile'} h={72} />
        </g>); })()}
    </>
  );
}
// The chests' tags, drawn over everything but speech: each on the back wall above its own chest, off the floor so the queued
// party never stands on one (the guild lead, 2026-12-20: the heroes' names covered the tags). A beta reads `β12` (its full tag
// is the tooltip); the stable keeps its number.
const tagText = (q: OfficeParcel) => (q.kind === 'beta' ? `β${/-beta\.(\d+)$/.exec(q.tag)?.[1] ?? q.tag}` : q.tag);
function LairTags({ parcels }: { parcels: OfficeParcel[] }) {
  return (
    <>
      {parcels.slice(0, 4).map((q, i) => {
        // the chest stands a cell out from the wall, so its place on the wall is a cell back along the diagonal
        const [x, y] = la(chestAt(i)[0] - 1.0, 0, 46), t = tagText(q), w = t.length * 7.2 + 14;
        return (
          <g key={`tag-${q.tag}`}>
            <title>{`${q.kind === 'beta' ? 'Beta' : 'Stable'} ${q.tag}`}</title>
            <rect x={x - w / 2} y={y - 18} width={w} height="20" rx="5" fill={ART.pill} />
            <text x={x} y={y - 3} textAnchor="middle" fill={ART.parchment} fontSize="13" fontWeight="700">{t}</text>
          </g>
        );
      })}
    </>
  );
}

// A judge: the painted stone throne with one of the six seated, hooded judges on it (one robe trim each). Local y = 40 is the
// floor; the sign above and the name below are drawn by the room.
// Waiting, it sits still; once its verdict is in, it holds its pose (2026-12-18 sheet): an open hand with a light for a
// pass, pointing for guilty. The posed sheet draws throne and judge together, sized so the throne matches the idle one.
function Judge({ i, v }: { i: number; v?: Verdict }) {
  if (v === 'p' || v === 'g') return <g transform="translate(-6 41)"><Figure name={`judge${v === 'p' ? 'Y' : 'N'}${i % 6}`} h={100} /></g>;
  return (
    <g>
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

/** ?party=a: a compact raid window under the scene. Tapping or hovering a row rings that hero; tapping a hero picks its row. */
function Roster({ party, hi, setHi }: { party: TribunalCase[]; hi: number; setHi: (k: number) => void }) {
  return (
    <ul className="mt-2 divide-y divide-border rounded-lg border border-border bg-panel text-sm" aria-label="Party roster">
      {party.map((m, k) => {
        const pass = passedOf(m), got = pass.filter(Boolean).length;
        return (
          <li key={m.title} className={k === hi ? 'bg-accent/15' : ''}>
            <button type="button" aria-pressed={k === hi} onClick={() => setHi(k === hi ? -1 : k)} onPointerEnter={e => { if (e.pointerType === 'mouse') setHi(k); }}
              className="flex min-h-[44px] w-full flex-wrap items-center gap-x-2 gap-y-1 px-2 py-1.5 text-left focus-visible:outline focus-visible:outline-2">
              <b className="w-6 shrink-0 text-center tabular-nums text-text">{k + 1}</b>
              <i className="h-3 w-3 shrink-0 rounded-sm" style={{ background: classCol(k) }} />
              <span className="flex-1 text-text sm:w-28 sm:flex-none">{cap(partyClassName(k))}</span>
              <span className="order-3 flex min-w-0 basis-full items-center gap-2 pl-8 sm:order-none sm:basis-0 sm:flex-1 sm:pl-0">
                <span className="min-w-0 flex-1 text-text">{short(m.title)}</span>
                <span className="flex shrink-0 items-center gap-1">
                  {pass.map((ok, i) => (
                    <i key={i} title={`${TRIALS[i]}: ${ok ? 'passed' : 'at the stable cut'}`} className="h-2.5 w-2.5 rounded-full border"
                      style={{ borderColor: ART.wait, background: ok ? ART.wait : 'transparent' }} />
                  ))}
                </span>
              </span>
              <span className="whitespace-nowrap text-right tabular-nums text-dim sm:w-28">{got} of 6 trials</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** `focus` is where the story is happening, for the phone camera (OfficeSceneIso.tsx); null when nothing is on. */
export function useTribunal(allCases: TribunalCase[], parcels: OfficeParcel[] = [], mode: PartyMode = undefined): { layer: ReactNode; controls: ReactNode; focus: Pt | null } {
  // A release's queued changes are one stepper entry (the party stands together), and it comes first: the next stable, at a
  // glance on load (the guild lead, 2026-12-20). The other cases keep their order.
  const cases = useMemo(() => {
    const one = allCases.filter((c, i) => c.end !== 'queued' || allCases.findIndex(o => o.end === 'queued' && o.release === c.release) === i);
    return [...one.filter(c => c.end === 'queued'), ...one.filter(c => c.end !== 'queued')];
  }, [allCases]);
  const [cur, setCur] = useState(0);
  // The party member picked on the map or in the roster (?party=a).
  const [hi, setHi] = useState(-1);
  const musterRef = useRef<SVGGElement>(null);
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
  // The imp scribe (2026-12-18 sheet): where it is and which frame it shows (paintedKit.tsx FIG_W `imp<n>`).
  const [imp, setImp] = useState<{ at: 'desk' | 'board'; f: number }>({ at: 'desk', f: 0 });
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
    setImp({ at: 'desk', f: 0 });
    setWalkMs(0); setHero(HOME); setHeroOn(true);
    // The next case starts when this one's story ends, not on a fixed clock: a case with many findings takes a minute to read.
    // Never with reduced motion (every delay is 0 there, so it would spin) or once the viewer has used Previous / Next.
    const next = (ms: number) => { if (!reduce && cases.length > 1) later(ms, () => { if (auto.current) setCur(k => (k + 1) % cases.length); }); };
    if (f.end === 'queued') {
      // Nothing has been judged: the signs say so at once, and the party waits in the queue. No walk, no fight.
      // A judge's sign is a pass only when every member of the party has passed that trial so far.
      const mates = partyOf(allCases, f);
      setSigns(TRIALS.map((_, ji) => ({ v: mates.every(m => passedOf(m)[ji]) ? 'p' : '?' })));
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
        // the imp writes each verdict down, its scroll a little longer every time
        later(t, () => { setSay(null); setSigns(s => s.map((o, i) => (i === ji ? { v } : o))); setImp(m => ({ at: 'desk', f: m.f ? 0 : 1 })); });
        for (const said of findingsFor(f, ji, k, v)) {
          later(t, () => setSay({ x: SAY[0], y: SAY[1], text: `${TRIALS[ji]}, ${WORD[v]}: ${said}` }));
          t += 3000;
        }
      }));
      // The ruling done, the imp vanishes in a puff and reappears by the quest board, beside the dungeon master, to read it
      // out to the hall; then back to its place by the judges.
      const puff = (to: 'desk' | 'board', t0: number) => {
        later(t0, () => setImp(m => ({ ...m, f: 3 }))); later(t0 + 220, () => setImp(m => ({ ...m, f: 4 })));
        later(t0 + 440, () => setImp({ at: to, f: 4 })); later(t0 + 660, () => setImp({ at: to, f: 5 }));
        later(t0 + 880, () => setImp({ at: to, f: to === 'board' ? 6 : 0 }));
      };
      puff('board', t + 300); puff('desk', t + 4800);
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
                    walk([[BOSS_EXIT, 900], [VIN, 500], [VDOOR, 700]], () => { setHeroOn(false); setWon(true); next(5000); });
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

  // The queued party buff each other in turn: one caster, one target, every 2.5 s, by toggling classes on the DOM.
  const musterN = c && c.end === 'queued' ? Math.min(party.length, MUSTER_MAX) : 0;
  useEffect(() => {
    setHi(-1);
    if (musterN < 2 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let i = 0;
    const offs: ReturnType<typeof setTimeout>[] = [];
    const id = setInterval(() => {
      const root = musterRef.current;
      if (!root) return;
      const a = i % musterN, b = (a + 1 + (Math.floor(i / musterN) % (musterN - 1))) % musterN;
      i++;
      const src = root.querySelector(`[data-m="${a}"]`), dst = root.querySelector(`[data-m="${b}"]`);
      src?.classList.add('m-src'); dst?.classList.add('m-dst');
      offs.push(setTimeout(() => { src?.classList.remove('m-src'); dst?.classList.remove('m-dst'); }, 1300));
    }, 2500);
    return () => { clearInterval(id); offs.forEach(clearTimeout); };
  }, [musterN, cur]);

  const go = (d: number) => { auto.current = false; setCur(k => (k + d + n) % n); };
  if (!c) return { layer: null, controls: null, focus: null };

  const solo = c.big, queued = c.end === 'queued';
  const muster = queued ? party.slice(0, MUSTER_MAX) : [];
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
      <Lair open={fight === 'dead' || fight === 'left'} fighting={fight !== 'off'} release={c.release} parcels={parcels} />
      <Room />
      {SEAT_ORDER.map(i => {
        const [x, y] = SEATS[i], s = signs[i];
        return (
          <g key={i} transform={`translate(${x} ${y - 30})`}>
            {/* a judge reacts to its verdict: a nod for a pass, a shake for guilty (the guild lead, 2026-12-17: "each one can
                have an animation if they approve or disapprove"), then holds its drawn pose */}
            <g key={s ? s.v : '-'} className={s?.v === 'p' ? 'j-yes' : s?.v === 'g' ? 'j-no' : undefined}>
              <g transform="scale(.75)"><Judge i={i} v={s?.v} /></g>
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
      {(() => { const [x, y] = imp.at === 'desk' ? IMP_DESK : IMP_BOARD; return (
        <g transform={`translate(${x} ${y})`} pointerEvents="none">
          <title>The imp scribe</title>
          {imp.f !== 4 && <ellipse cy="1" rx="11" ry="4" fill="rgba(0,0,0,.3)" />}
          <Figure name={`imp${imp.f}`} h={50} />
        </g>); })()}
      {queued && (
        <>
          <style>{MUSTER_CSS}</style>
          <g ref={musterRef}>
            {/* the back row first, so the front row stands over it */}
            {muster.map((m, k) => ({ m, k })).sort((a, b) => (a.k % 2) - (b.k % 2)).map(({ m, k }) => {
              const [x, y] = musterAt(k, muster.length);
              return (
                <g key={m.title} transform={`translate(${x} ${y})`} data-m={k}>
                  <title>{m.title}</title>
                  {hi === k && <ellipse cy="2" rx="24" ry="9" fill="none" stroke={ART.wait} strokeWidth="2.5" />}
                  <ellipse className="mglow" cy="2" rx="22" ry="8" fill="none" stroke={ART.wait} strokeWidth="2.5" />
                  <g className="mh"><Hero big={false} cls={partyClass(k)} face={facingOf(k + 1)} /></g>
                  <g className="mfx" pointerEvents="none">
                    <ellipse cy="-10" rx="18" ry="7" fill="none" stroke={ART.wait} strokeWidth="2" />
                    <path d="M-14 -22 l3 -5 l3 5 l-3 5z M10 -34 l3 -5 l3 5 l-3 5z M-2 -44 l2 -4 l2 4 l-2 4z" fill={ART.wait} />
                  </g>
                  {mode === 'a' && <rect x="-18" y="-58" width="36" height="62" fill="transparent" style={{ cursor: 'pointer' }} onClick={() => setHi(h => (h === k ? -1 : k))} />}
                </g>
              );
            })}
          </g>
          {/* the labels, under the figures' feet */}
          {muster.map((m, k) => {
            const [x, y] = musterAt(k, muster.length), pass = passedOf(m);
            return mode === 'a'
              ? <Plate key={m.title} x={x} y={y} lines={[String(k + 1)]} color={classCol(k)} pass={pass} />
              : mode === 'b'
                ? <Plate key={m.title} x={x} y={y} lines={[trunc(short(m.title), 14), agentVer(m.title)].filter(Boolean)} color={classCol(k)} pass={pass} />
                : <Plate key={m.title} x={x} y={y} lines={[trunc(short(m.title), 14)]} color={ART.parchment} pass={pass} />;
          })}
        </>
      )}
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
      <LairTags parcels={parcels} />
      {say && <Bubble say={say} />}
    </>
  );

  const controls = (
    <>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => go(-1)} className="min-h-[44px] rounded-md border border-border bg-panel px-4 text-text hover:border-accent focus-visible:outline focus-visible:outline-2">Previous</button>
        <span className="flex-1 basis-48 font-bold text-text" aria-live="polite">
          {queued
            ? `${cur + 1} of ${n}: Next stable · ${c.release} · party of ${party.length} getting ready`
            : `${cur + 1} of ${n}: ${c.title} → ${c.release}${solo ? ' (solo)' : party.length > 1 ? ` (party of ${party.length})` : ''}`}
        </span>
        <button type="button" onClick={() => go(1)} className="min-h-[44px] rounded-md border border-border bg-panel px-4 text-text hover:border-accent focus-visible:outline focus-visible:outline-2">Next</button>
      </div>
      {/* each trial: its verdicts, then what it found and what was fixed, as the ruling wrote it */}
      {!queued && <ul className="mt-2 space-y-1 text-sm">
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
      </ul>}
      {queued
        ? mode === 'a' ? <Roster party={muster} hi={hi} setHi={setHi} /> : <ul className="mt-2 space-y-1 text-sm text-text">{party.map(m => <li key={m.title}><b>{m.title}</b>: {m.why}</li>)}</ul>
        : banner && <p className="mt-1 text-sm text-text">{banner}</p>}
    </>
  );
  // The camera follows the walker; otherwise it holds on the fight, the queue, the victors' hall or the judges.
  const focus: Pt = heroOn ? hero
    : fight === 'live' || fight === 'dead' ? [(BOSS_AT[0] + fightAt(0)[0]) / 2, BOSS_AT[1] - 30]
    : won ? VSPOTS[0]
    : queued ? MUSTER_MID
    : STAND;
  return { layer, controls, focus };
}
