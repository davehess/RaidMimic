'use client';
// The Tribunal, the release lair and the victors' hall, drawn INSIDE the isometric dungeon map (OfficeSceneIso.tsx). The
// story reads one way (the guild lead, 2026-12-17: "The release queue is after going to the tribunal ... on the other side
// of the boss fight we should see those features together"; "It's awkward to see them move up the tower, back down the
// tower, say 'i'm good' then go down and fight the boss"):
//   hall -> up the stair tower -> the Tribunal (six judges) -> straight down the tower into the lair, where the release
//   queue waits by the sealed door (the Mimic releases as chests, the queued changes beside them) -> the release's boss ->
//   through the lair's far door into the victors' hall, where each shipped release's changes stand together.
// The walker never goes back into the hall. useTribunal() returns `layer`, SVG drawn on top of the hall (it never dims it),
// and `controls`, the Previous/Next stepper and the verdict summary under the scene. A big change fights alone; a normal one
// with its release's party. A `queued` change (its trials run at the stable cut) stands in the lair's queue with its release
// mates: one stepper entry per release, no fight. The walk is a CSS transition on the walker's transform, so only signs,
// speech and HP are React state. With prefers-reduced-motion everything lands at once and nothing auto-advances.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { TRIALS, partyOf, type TribunalCase, type Verdict } from '@/lib/officeTribunal';
import type { OfficeParcel } from '@/lib/officeData';
import { ART } from './officeArt';
import { DUNGEON, Torch } from './officeThemes';
import { edge, pts, type Pt } from './isoKit';
import { CLASSES, Figure, Monster, PaintedFloor, PaintedWall, Prop, classFigure, monsterFor } from './paintedKit';

const COL: Record<Verdict, string> = { p: ART.vp, g: ART.vg, n: ART.vn, '?': ART.vq };
const SYM: Record<Verdict, string> = { p: '✓', g: '✗', n: '–', '?': '?' };
const WORD: Record<Verdict, string> = { p: 'passed', g: 'guilty', n: 'not needed', '?': 'not yet run' };

type Sign = { v: Verdict } | null;
type Say = { x: number; y: number; text: string } | null;

const short = (t: string) => t.replace(/\s*\(.*\)\s*$/, '');

// ---- the Tribunal room: a 5 x 5 tile floor on a stone slab above the hall's right wall, its own little iso grid -----------
const B: Pt = [780, -70], K = 5, THICK = 26, WH = 110;
const at = (cx: number, cy: number, z = 0): Pt => [B[0] + (cx - cy) * 40, B[1] + (cx + cy) * 20 - z];
// A judge's feet on the floor next to a wall, in trial order: three on the left wall, three on the right.
const SEATS: Pt[] = [[0.5, 3.7], [0.5, 2.6], [0.5, 1.5], [1.5, 0.5], [2.6, 0.5], [3.7, 0.5]].map(([cx, cy]) => at(cx, cy));
const SEAT_ORDER = [0, 1, 2, 3, 4, 5].sort((a, b) => SEATS[a][1] - SEATS[b][1] || SEATS[a][0] - SEATS[b][0]);

// ---- the lair: a 6 x 6 floor below the hall's right-front edge: the release queue along its left wall, the sealed release
// door in its right wall, and a doorway at the left end of its left wall out to the victors' hall ------------------------
const LB: Pt = [740, 620], KL = 6;
const la = (cx: number, cy: number, z = 0): Pt => [LB[0] + (cx - cy) * 40, LB[1] + (cx + cy) * 20 - z];
// la(cx, cy) is the hall's toIso(cx + 13.25, cy + 7.25): the lair shares the hall's projection, so a hall prop (the chest)
// draws in it at that offset.
const LAIR_GX = 13.25, LAIR_GY = 7.25;

// ---- the victors' hall: a 5 x 5 floor at the bottom left, past the lair's far door ----------------------------------------
const VB: Pt = [260, 650], KV = 5, VWH = 90;
const va = (cx: number, cy: number, z = 0): Pt => [VB[0] + (cx - cy) * 40, VB[1] + (cx + cy) * 20 - z];
// Where each shipped release's party stands (the newest four), and which way its name chip hangs.
const VSPOTS: Pt[] = [[260, 712], [150, 760], [370, 760], [260, 812]];

const HOME: Pt = [880, 405], DOOR: Pt = [955, 424], TOP: Pt = [950, 30], STAND: Pt = [780, 98], LAIRTOP: Pt = [955, 730];
// The fight takes the lair's front half, clear of the queue at the back: the boss steps out of its door to the right, the
// party faces it from the left, by the way out to the victors' hall.
const BOSS_AT: Pt = la(4.4, 3.2);
const FIGHT: [number, number][] = [[2.4, 4.6], [3.2, 5.3], [1.7, 5.0], [2.6, 5.6]];
const fightAt = (k: number): Pt => la(...FIGHT[k % FIGHT.length]);
// The release queue: chests against the lair's left wall, the waiting changes one step out from them.
const chestAt = (i: number): [number, number] => [0.5, 0.9 + i * 1.1];
const queueAt = (k: number): Pt => la(1.4, 1.3 + Math.min(k, 3) * 0.95);
const LAIR_EXIT: Pt = la(0.4, 5.4), VDOOR: Pt = va(4.6, 0.4);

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

function Room() {
  const L = at(0, K), R = at(K, 0), F = at(K, K), Bt = at(0, 0, WH), Lt = at(0, K, WH), Rt = at(K, 0, WH);
  const wallL = pts([B, L, Lt, Bt]);
  const slabL = pts([L, F, at(K, K, THICK), at(0, K, THICK)]), slabR = pts([F, R, at(K, 0, THICK), at(K, K, THICK)]);
  return (
    <>
      <polygon points={slabL} fill={ART.brick2} stroke={edge} /><polygon points={slabL} fill="rgba(0,0,0,.2)" />
      <polygon points={slabR} fill={ART.brick2} stroke={edge} /><polygon points={slabR} fill="rgba(0,0,0,.35)" />
      <PaintedFloor id="trib" at={at} w={K} h={K} />
      <PaintedWall side="left" at={at} len={K} height={WH} />
      <PaintedWall side="right" at={at} len={K} height={WH} />
      <polygon points={wallL} fill="rgba(0,0,0,.14)" pointerEvents="none" />
      <Torch x={B[0]} y={Bt[1] + 40} />
      <rect x={B[0] - 76} y={Bt[1] - 36} width="152" height="26" rx="8" fill={ART.pill} />
      <text x={B[0]} y={Bt[1] - 18} textAnchor="middle" fill={ART.paper} fontSize="16">The Tribunal</text>
      {/* the doorway at the room's right corner, where the tower's stair comes up */}
      <path d={`M${R[0] - 40} ${R[1] + 4} V${R[1] - 22} Q${R[0] - 22} ${R[1] - 46} ${R[0] - 4} ${R[1] - 22} V${R[1] + 4}Z`} fill={ART.ink} stroke={ART.iron} strokeWidth="2" />
    </>
  );
}

// The stair tower: a painted cutaway (web/public/tribunal/tower.webp, 750 x 2000, original art made for this page with the
// guild lead's prompt, 2026-12-17) with three landings, each with a door on its left. It is scaled so the landings sit on the
// Tribunal floor (top), the hall floor (middle) and the lair floor (bottom); TOWER_* below are measured on the image.
const TOWER_S = 0.78, TOWER_X = 848, TOWER_Y = -549;
function Tower() {
  return <image href="/tribunal/tower.webp" x={TOWER_X} y={TOWER_Y} width={750 * TOWER_S} height={2000 * TOWER_S} preserveAspectRatio="none" />;
}

// The victors' hall: each shipped release's changes standing together under their release's name.
function Victors({ groups }: { groups: { release: string; members: TribunalCase[] }[] }) {
  const L = va(0, KV), R = va(KV, 0), F = va(KV, KV), Bt = va(0, 0, VWH), Lt = va(0, KV, VWH), Rt = va(KV, 0, VWH);
  const wallL = pts([VB, L, Lt, Bt]);
  const slabL = pts([L, F, va(KV, KV, THICK), va(0, KV, THICK)]), slabR = pts([F, R, va(KV, 0, THICK), va(KV, KV, THICK)]);
  return (
    <>
      <polygon points={slabL} fill={ART.brick2} stroke={edge} /><polygon points={slabL} fill="rgba(0,0,0,.2)" />
      <polygon points={slabR} fill={ART.brick2} stroke={edge} /><polygon points={slabR} fill="rgba(0,0,0,.35)" />
      <PaintedFloor id="victors" at={va} w={KV} h={KV} />
      <PaintedWall side="left" at={va} len={KV} height={VWH} />
      <PaintedWall side="right" at={va} len={KV} height={VWH} arches={[4.4]} />
      <polygon points={wallL} fill="rgba(0,0,0,.14)" pointerEvents="none" />
      {/* banners of the shipped releases on the back walls */}
      <g transform={`matrix(-1 .5 0 1 ${VB[0]} ${VB[1]})`}><image href="/tribunal/banner.webp" x={-110} y={-86} width={34} height={52} transform="scale(-1 1)" /></g>
      <Torch x={VB[0]} y={Bt[1] + 34} />
      <rect x={VB[0] - 74} y={Bt[1] - 34} width="148" height="26" rx="8" fill={ART.pill} />
      <text x={VB[0]} y={Bt[1] - 16} textAnchor="middle" fill={ART.paper} fontSize="16">Victors&apos; hall</text>
      {groups.map((g, gi) => {
        const [x, y] = VSPOTS[gi];
        const n = g.members.length;
        return (
          <g key={g.release}>
            {g.members.map((m, k) => (
              <g key={m.title} transform={`translate(${x + (k - (n - 1) / 2) * 26} ${y})`}><Hero big={m.big} cls={partyClass(k + gi)} /></g>
            ))}
            <Chip x={x} y={y - (g.members.some(m => m.big) ? 92 : 66)} text={g.release} />
          </g>
        );
      })}
    </>
  );
}

function Lair({ open, release, parcels }: { open: boolean; release: string; parcels: OfficeParcel[] }) {
  const L = la(0, KL), R = la(KL, 0), F = la(KL, KL), Bt = la(0, 0, WH), Lt = la(0, KL, WH), Rt = la(KL, 0, WH);
  const wallL = pts([LB, L, Lt, Bt]);
  const slabL = pts([L, F, la(KL, KL, THICK), la(0, KL, THICK)]), slabR = pts([F, R, la(KL, 0, THICK), la(KL, KL, THICK)]);
  const [px, py] = la(3, 0, WH);
  return (
    <>
      <polygon points={slabL} fill={ART.cave} stroke={edge} /><polygon points={slabL} fill="rgba(0,0,0,.25)" />
      <polygon points={slabR} fill={ART.cave} stroke={edge} /><polygon points={slabR} fill="rgba(0,0,0,.4)" />
      <PaintedFloor id="lair" at={la} w={KL} h={KL} />
      <PaintedWall side="left" at={la} len={KL} height={WH} arches={[5.4]} />
      <PaintedWall side="right" at={la} len={KL} height={WH} />
      <polygon points={wallL} fill="rgba(0,0,0,.2)" pointerEvents="none" />
      <Torch x={LB[0]} y={Bt[1] + 42} />
      {/* the release door (painted): sealed with a glowing rune until the release ships, then standing open */}
      <g transform={`matrix(1 .5 0 1 ${LB[0]} ${LB[1]})`}>
        {open
          ? <image href="/tribunal/doorOpen.webp" x={74} y={-104} width={86} height={106} preserveAspectRatio="none" />
          : <image href="/tribunal/doorSealed.webp" x={80} y={-104} width={72} height={106} preserveAspectRatio="none" />}
      </g>
      {[[0.9, 4.6], [4.8, 5.3]].map(([cx, cy]) => { const [x, y] = la(cx, cy); return (
        <g key={`${cx}`} transform={`translate(${x} ${y})`}>
          <circle cy="-20" r="22" fill={ART.crystal} opacity=".12" className="fx-glow" />
          <polygon points="-10,0 -5,-30 2,0" fill={ART.crystal} /><polygon points="0,0 7,-42 14,0" fill={ART.crystal} /><polygon points="7,-42 14,0 7,0" fill="rgba(255,255,255,.3)" />
        </g>); })}
      {!open && (
        <g pointerEvents="none">
          <rect x={px - 78} y={py - 40} width="156" height="26" rx="8" fill={ART.pill} />
          <text x={px} y={py - 22} textAnchor="middle" fill={ART.paper} fontSize="16">{release}</text>
        </g>
      )}
      {/* the doorway out to the victors' hall is the painted arch at the far end of the left wall (arches={[5.4]} above) */}
      {/* the release queue: the newest Mimic releases as chests along the left wall, newest at the back */}
      {(() => { const [qx, qy] = la(0, 4.3, WH - 8); return (
        <g pointerEvents="none">
          <rect x={qx - 64} y={qy - 4} width="128" height="22" rx="7" fill={ART.pill} />
          <text x={qx} y={qy + 12} textAnchor="middle" fill={ART.paper} fontSize="14">release queue</text>
        </g>); })()}
      {/* the queue's keeper: the Raid Mimic chest in the back corner by the newest release, mouth open once the door is */}
      {(() => { const [x, y] = la(1.7, 0.55); return (
        <g transform={`translate(${x} ${y})`} pointerEvents="none">
          <title>Raid Mimic keeps the queue</title>
          <ellipse cy="2" rx="28" ry="9" fill="rgba(0,0,0,.3)" />
          <Figure name={open ? 'mimicOpen' : 'mimicSmile'} h={72} />
        </g>); })()}
      {parcels.slice(0, 4).map((q, i) => {
        const [cx, cy] = chestAt(i);
        return (
          <g key={q.tag}>
            <title>{`${q.kind === 'beta' ? 'Beta' : 'Stable'} ${q.tag}`}</title>
            <DUNGEON.Parcel gx={cx + LAIR_GX} gy={cy + LAIR_GY} kind={q.kind} idx={i} />
          </g>
        );
      })}
      {/* tags after every chest, so a nearer chest never covers a farther chest's tag */}
      {parcels.slice(0, 4).map((q, i) => {
        const [cx, cy] = chestAt(i), [x, y] = la(cx, cy, 10);
        return <Chip key={`tag-${q.tag}`} x={x - 22} y={y - 2} side={-1} text={q.tag} />;
      })}
    </>
  );
}

// A judge on a stone throne, head at (0,0); the sign above and the name below are drawn by the room.
// A judge: the painted stone throne with one of the six seated, hooded judges on it (one robe trim each). Local y = 40 is the floor.
function Judge({ i }: { i: number }) {
  return (
    <>
      <Prop name="throne" x={0} y={40} w={64} />
      <g transform="translate(0 44)"><Figure name={`judge${i % 6}`} h={74} /></g>
    </>
  );
}

// ---- the change (a hero) and the release boss (a painted monster, paintedKit.tsx) ----------------------------------------
// Origin is the feet of both, so a position is a spot on the floor. A normal change is a warrior (or the class `cls` names,
// so a party is mixed); a big change, which solos its release, is the paladin, drawn larger.
function Hero({ big, cls }: { big: boolean; cls?: string }) {
  return (
    <>
      <ellipse cy="2" rx={big ? 22 : 14} ry={big ? 7 : 5} fill="rgba(0,0,0,.3)" />
      <Figure name={big ? 'paladin' : (cls ?? 'warrior')} h={big ? 84 : 52} />
    </>
  );
}
const partyClass = (k: number) => classFigure(CLASSES[(k * 5 + 1) % CLASSES.length], k);

function Bubble({ say }: { say: NonNullable<Say> }) {
  const w = Math.min(520, say.text.length * 7.4 + 24);
  return (
    <g transform={`translate(${Math.max(6, Math.min(994 - w, say.x - w / 2))} ${say.y})`}>
      <rect width={w} height="30" rx="10" fill={ART.bubble} stroke={ART.ink} strokeWidth="1.5" />
      <text x="12" y="20" fill={ART.ink} fontSize="13" fontWeight="700">{say.text}</text>
    </g>
  );
}

export function useTribunal(allCases: TribunalCase[], parcels: OfficeParcel[] = []): { layer: ReactNode; controls: ReactNode } {
  // A release's queued changes are one stepper entry (the party stands together).
  const cases = useMemo(() => allCases.filter((c, i) => c.end !== 'queued' || allCases.findIndex(o => o.end === 'queued' && o.release === c.release) === i), [allCases]);
  const [cur, setCur] = useState(0);
  const [signs, setSigns] = useState<Sign[]>(() => TRIALS.map(() => null));
  const [hero, setHero] = useState<Pt>(HOME);
  const [walkMs, setWalkMs] = useState(0);
  const [heroOn, setHeroOn] = useState(true);
  const [say, setSay] = useState<Say>(null);
  // off = door sealed; live / dead = the party fighting / standing over the boss; left = the party has gone on to the victors' hall.
  const [fight, setFight] = useState<'off' | 'live' | 'dead' | 'left'>('off');
  const [won, setWon] = useState(false);
  const [lunge, setLunge] = useState(false);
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
    setSigns(TRIALS.map(() => null)); setSay(null); setFight('off'); setWon(false); setHp(120); setBanner(''); setLunge(false);
    setWalkMs(0); setHero(HOME); setHeroOn(true);
    if (f.end === 'queued') {
      // Nothing has been judged: the signs say so at once, and the party waits in the queue. No walk, no fight.
      setSigns(TRIALS.map((_, ji) => ({ v: f.verdicts[ji][f.verdicts[ji].length - 1] })));
      setHeroOn(false);
      return;
    }
    const mine = Math.max(0, partyOf(allCases, f).findIndex(m => m.title === f.title));
    const walk = (path: [Pt, number][], done: () => void) => {
      const [[x, y], ms] = path[0];
      later(30, () => { setWalkMs(reduce ? 0 : ms); setHero([x, y]); });
      later(ms + 60, () => (path.length > 1 ? walk(path.slice(1), done) : done()));
    };
    walk([[DOOR, 500], [TOP, 1500], [STAND, 900]], () => {
      let t = 0;
      f.verdicts.forEach((list, ji) => list.forEach(v => {
        t += 550;
        later(t, () => {
          setSigns(s => s.map((o, k) => (k === ji ? { v } : o)));
          if (v === 'g') setSay({ x: B[0], y: 112, text: `${TRIALS[ji]}: guilty, fixed and tried again` });
        });
      }));
      later(t + 900, () => {
        if (f.end === 'held') { setSay({ x: B[0], y: 112, text: 'Trials not yet run. Waiting in the room.' }); setBanner(f.why); return; }
        setSay({ x: B[0], y: 112, text: 'Not guilty on every trial it faced.' });
        later(1100, () => {
          setSay(null);
          // Straight down the tower into the lair's release queue: never back through the hall.
          walk([[TOP, 900], [LAIRTOP, 2000], [queueAt(0), 900]], () => {
            setSay({ x: queueAt(0)[0], y: queueAt(0)[1] - 96, text: `In the release queue for ${f.release}` });
            later(1500, () => {
              setSay(null);
              walk([[fightAt(mine), 700]], () => {
                setHeroOn(false); setFight('live');
                const hits = f.big ? 7 : 4;
                for (let k = 1; k <= hits; k++) later(k * 420, () => {
                  setHp(Math.max(0, 120 - 120 * k / hits));
                  setLunge(true); later(140, () => setLunge(false));
                });
                later(hits * 420 + 400, () => {
                  setFight('dead'); setBanner(f.why);
                  setSay({ x: BOSS_AT[0] - 120, y: BOSS_AT[1] - 60, text: `${f.release} shipped.` });
                  // Out through the far door to the victors' hall, where the party joins its release.
                  later(1300, () => {
                    setSay(null); setFight('left'); setHeroOn(true); setWalkMs(0); setHero(fightAt(mine));
                    walk([[LAIR_EXIT, 900], [VDOOR, 700]], () => { setHeroOn(false); setWon(true); });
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

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || n < 2) return;
    const id = setInterval(() => { if (auto.current) setCur(k => (k + 1) % n); }, 30000);
    return () => clearInterval(id);
  }, [n]);

  const go = (d: number) => { auto.current = false; setCur(k => (k + d + n) % n); };
  if (!c) return { layer: null, controls: null };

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
      <Tower />
      <Victors groups={groups} />
      <Lair open={fight !== 'off'} release={c.release} parcels={parcels} />
      <Room />
      {SEAT_ORDER.map(i => {
        const [x, y] = SEATS[i], s = signs[i];
        return (
          <g key={i} transform={`translate(${x} ${y - 30})`}>
            <g transform="scale(.75)"><Judge i={i} /></g>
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
        return <g key={m.title}><g transform={`translate(${x} ${y})`}><Hero big={false} cls={partyClass(k)} /></g><Chip x={x} y={y - 30} side={1} text={short(m.title)} /></g>;
      })}
      {heroOn && (
        <g style={{ transform: `translate(${hero[0]}px, ${hero[1]}px)`, transition: walkMs ? `transform ${walkMs}ms linear` : 'none' }}>
          <Hero big={c.big} />
        </g>
      )}
      {fight !== 'off' && (
        <>
          {fight !== 'left' && party.map((m, k) => {
            const [x, y] = fightAt(k);
            return (
              <g key={m.title}>
                <g style={{ transform: `translate(${x + (lunge ? 18 : 0)}px, ${y}px)`, transition: 'transform 120ms' }}><Hero big={m.big} cls={partyClass(k)} /></g>
                <Chip x={x} y={y + 6 + (k % 2) * 20} text={short(m.title)} />
              </g>
            );
          })}
          {fight !== 'left' && <g transform={`translate(${BOSS_AT[0]} ${BOSS_AT[1]})`} opacity={fight === 'live' ? 1 : 0.25}>
            <ellipse cy="2" rx={56 * bs} ry={12 * bs} fill="rgba(0,0,0,.4)" />
            <Monster name={monsterFor(c.release)} h={128 * bs} />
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
      <p className="mt-2 text-xs text-dim">
        {TRIALS.map((t, i) => `${t}: ${c.verdicts[i].map(v => WORD[v]).join(', then ')}`).join(' · ')}
      </p>
      {queued
        ? <ul className="mt-1 space-y-1 text-sm text-text">{party.map(m => <li key={m.title}><b>{m.title}</b>: {m.why}</li>)}</ul>
        : banner && <p className="mt-1 text-sm text-text">{banner}</p>}
    </>
  );
  return { layer, controls };
}
