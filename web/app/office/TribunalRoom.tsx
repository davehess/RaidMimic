'use client';
// The Tribunal and the release lair, drawn INSIDE the isometric dungeon map (OfficeSceneIso.tsx). Two stone rooms hang off a
// stair tower at the hall's right corner: the Tribunal at the top (six judges on thrones) and the lair at the bottom right
// (a sealed iron door, the release boss's floor). useTribunal() returns `layer`, SVG drawn on top of the hall (it never
// dims it), and `controls`, the Previous/Next stepper and the verdict summary under the scene.
// A change that passes walks down to the beta queue by the portcullis and waits for its release; when the release ships it
// goes down the tower into the lair and fights the release's boss, with its whole party if it is a normal change or alone
// if it is big. A change still `queued` (its trials run at the stable cut) just stands in the beta queue with its release
// mates, facing the sealed lair door: one stepper entry per release, no fight. The walk is a CSS transition on the walker's
// transform, so only signs, speech and HP are React state. With prefers-reduced-motion everything lands at once and nothing
// auto-advances.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { TRIALS, partyOf, type TribunalCase, type Verdict } from '@/lib/officeTribunal';
import { ART } from './officeArt';
import { Torch } from './officeThemes';
import { edge, pts, type Pt } from './isoKit';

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

// ---- the lair: a 6 x 6 floor below the hall's right-front edge, with the sealed release door in its back right wall ------------
const LB: Pt = [740, 620], KL = 6;
const la = (cx: number, cy: number, z = 0): Pt => [LB[0] + (cx - cy) * 40, LB[1] + (cx + cy) * 20 - z];

const HOME: Pt = [880, 405], DOOR: Pt = [955, 424], TOP: Pt = [950, 30], STAND: Pt = [780, 98], LAIRTOP: Pt = [955, 730];
const BOSS_AT: Pt = [860, 724];
const fightAt = (k: number): Pt => [700 - k * 70, 726];
// Standing places in the hall's beta queue, on the free floor at the hall's front tip below the chests; `side` is the way
// each name chip points so the chips never cover a neighbour.
const QUEUE: { p: Pt; side: 1 | -1 }[] = [{ p: [545, 580], side: 1 }, { p: [610, 550], side: 1 }, { p: [480, 550], side: -1 }, { p: [545, 520], side: -1 }];
const queueAt = (k: number): Pt => QUEUE[Math.min(k, QUEUE.length - 1)].p;

const brickLines = (len: number) => {
  let d = '';
  for (let r = 0; r < 4; r++) {
    d += `M0 ${-r * 34}H${len}`;
    for (let x = r % 2 ? 40 : 0; x < len; x += 80) d += `M${x} ${-r * 34}V${-r * 34 - 34}`;
  }
  return d;
};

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
  const wallL = pts([B, L, Lt, Bt]), wallR = pts([B, R, Rt, Bt]);
  const slabL = pts([L, F, at(K, K, THICK), at(0, K, THICK)]), slabR = pts([F, R, at(K, 0, THICK), at(K, K, THICK)]);
  const tiles: ReactNode[] = [];
  for (let cx = 0; cx < K; cx++) for (let cy = 0; cy < K; cy++) {
    const p = pts([at(cx, cy), at(cx + 1, cy), at(cx + 1, cy + 1), at(cx, cy + 1)]);
    tiles.push(<polygon key={`${cx}${cy}`} points={p} fill={ART.flag} stroke="rgba(0,0,0,.35)" strokeWidth="1.5" opacity={(cx + cy) % 2 ? 0.92 : 1} />);
  }
  return (
    <>
      <polygon points={slabL} fill={ART.brick2} stroke={edge} /><polygon points={slabL} fill="rgba(0,0,0,.2)" />
      <polygon points={slabR} fill={ART.brick2} stroke={edge} /><polygon points={slabR} fill="rgba(0,0,0,.35)" />
      {tiles}
      <clipPath id="tr-wl"><polygon points={wallL} /></clipPath>
      <clipPath id="tr-wr"><polygon points={wallR} /></clipPath>
      <polygon points={wallL} fill={ART.brick} /><polygon points={wallR} fill={ART.brick} />
      <g clipPath="url(#tr-wl)"><path transform={`matrix(-1 .5 0 1 ${B[0]} ${B[1]})`} d={brickLines(K * 40)} stroke={ART.brick2} strokeWidth="3" fill="none" /></g>
      <g clipPath="url(#tr-wr)"><path transform={`matrix(1 .5 0 1 ${B[0]} ${B[1]})`} d={brickLines(K * 40)} stroke={ART.brick2} strokeWidth="3" fill="none" /></g>
      <polygon points={wallL} fill="rgba(0,0,0,.28)" /><polygon points={wallR} fill="rgba(0,0,0,.12)" />
      <line x1={B[0]} y1={B[1]} x2={Bt[0]} y2={Bt[1]} stroke={edge} strokeWidth="2" />
      <Torch x={B[0]} y={Bt[1] + 40} />
      <rect x={B[0] - 76} y={Bt[1] - 36} width="152" height="26" rx="8" fill={ART.pill} />
      <text x={B[0]} y={Bt[1] - 18} textAnchor="middle" fill={ART.paper} fontSize="16">The Tribunal</text>
      {/* the doorway at the room's right corner, where the tower's stair comes up */}
      <path d={`M${R[0] - 40} ${R[1] + 4} V${R[1] - 22} Q${R[0] - 22} ${R[1] - 46} ${R[0] - 4} ${R[1] - 22} V${R[1] + 4}Z`} fill={ART.ink} stroke={ART.iron} strokeWidth="2" />
    </>
  );
}

// The stair tower: from the hall's right corner up to the Tribunal and down to the lair, switchback flights between.
function Tower() {
  let d = '';
  for (let i = 0; i < 18; i++) d += `${i ? 'L' : 'M'}${i % 2 ? 936 : 974} ${742 - i * 40} `;
  return (
    <>
      <polygon points="896,412 918,402 918,440 896,428" fill={ART.flag} stroke={edge} strokeWidth="1.5" />
      <rect x="916" y="30" width="76" height="722" fill={ART.brick} stroke={edge} strokeWidth="2" />
      <rect x="916" y="30" width="76" height="722" fill="rgba(0,0,0,.22)" />
      <path d={d} fill="none" stroke={ART.brick2} strokeWidth="17" strokeLinejoin="round" />
      <path d={d} fill="none" stroke={ART.flag} strokeWidth="12" strokeLinejoin="round" />
      <path d={d} fill="none" stroke="rgba(255,255,255,.18)" strokeWidth="12" strokeDasharray="2 7" strokeLinejoin="round" />
      <path d="M938 436 V410 Q955 386 972 410 V436Z" fill={ART.ink} stroke={ART.iron} strokeWidth="3" />
      <path d="M938 752 V726 Q955 702 972 726 V752Z" fill={ART.ink} stroke={ART.iron} strokeWidth="3" />
    </>
  );
}

function Lair({ open, release }: { open: boolean; release: string }) {
  const L = la(0, KL), R = la(KL, 0), F = la(KL, KL), Bt = la(0, 0, WH), Lt = la(0, KL, WH), Rt = la(KL, 0, WH);
  const wallL = pts([LB, L, Lt, Bt]), wallR = pts([LB, R, Rt, Bt]);
  const slabL = pts([L, F, la(KL, KL, THICK), la(0, KL, THICK)]), slabR = pts([F, R, la(KL, 0, THICK), la(KL, KL, THICK)]);
  const tiles: ReactNode[] = [];
  for (let cx = 0; cx < KL; cx++) for (let cy = 0; cy < KL; cy++) {
    const p = pts([la(cx, cy), la(cx + 1, cy), la(cx + 1, cy + 1), la(cx, cy + 1)]);
    tiles.push(<polygon key={`${cx}${cy}`} points={p} fill={ART.caveFloor} stroke="rgba(0,0,0,.4)" strokeWidth="1.5" opacity={(cx + cy) % 2 ? 0.9 : 1} />);
  }
  const [px, py] = la(3, 0, WH);
  return (
    <>
      <polygon points={slabL} fill={ART.cave} stroke={edge} /><polygon points={slabL} fill="rgba(0,0,0,.25)" />
      <polygon points={slabR} fill={ART.cave} stroke={edge} /><polygon points={slabR} fill="rgba(0,0,0,.4)" />
      {tiles}
      <clipPath id="lr-wl"><polygon points={wallL} /></clipPath>
      <clipPath id="lr-wr"><polygon points={wallR} /></clipPath>
      <polygon points={wallL} fill={ART.brick} /><polygon points={wallR} fill={ART.brick} />
      <g clipPath="url(#lr-wl)"><path transform={`matrix(-1 .5 0 1 ${LB[0]} ${LB[1]})`} d={brickLines(KL * 40)} stroke={ART.brick2} strokeWidth="3" fill="none" /></g>
      <g clipPath="url(#lr-wr)"><path transform={`matrix(1 .5 0 1 ${LB[0]} ${LB[1]})`} d={brickLines(KL * 40)} stroke={ART.brick2} strokeWidth="3" fill="none" /></g>
      <polygon points={wallL} fill="rgba(0,0,0,.3)" /><polygon points={wallR} fill="rgba(0,0,0,.1)" />
      <line x1={LB[0]} y1={LB[1]} x2={Bt[0]} y2={Bt[1]} stroke={edge} strokeWidth="2" />
      <Torch x={LB[0]} y={Bt[1] + 42} />
      {/* the release door: sealed (iron, a glowing seal) until the release ships, then open onto the dark */}
      <g transform={`matrix(1 .5 0 1 ${LB[0]} ${LB[1]})`}>
        <path d="M80 0 V-62 Q120 -108 160 -62 V0Z" fill={open ? ART.ink : ART.iron} stroke={ART.helm} strokeWidth="3" />
        {open ? (
          <path d="M92 0 V-58 Q120 -92 148 -58 V0Z" fill={ART.crystal} opacity=".25" className="fx-glow" />
        ) : (
          <>
            <g stroke={ART.helm} strokeWidth="3" opacity=".6"><line x1="120" y1="-100" x2="120" y2="0" /><line x1="80" y1="-22" x2="160" y2="-22" /><line x1="80" y1="-48" x2="160" y2="-48" /></g>
            <circle cx="120" cy="-36" r="13" fill={ART.torch} stroke={ART.iron} strokeWidth="3" className="fx-glow" />
            <path d="M120 -44 L127 -36 L120 -28 L113 -36Z" fill={ART.iron} />
          </>
        )}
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
    </>
  );
}

// A judge on a stone throne, head at (0,0); the sign above and the name below are drawn by the room.
function Judge({ i }: { i: number }) {
  return (
    <>
      <path d="M-25 40 V-24 Q0 -44 25 -24 V40Z" fill={ART.brick} stroke={edge} strokeWidth="1.5" />
      <path d="M-18 40 V-20 Q0 -36 18 -20 V40Z" fill={ART.brick2} />
      <rect x="-30" y="16" width="9" height="24" fill={ART.brick} stroke={edge} /><rect x="21" y="16" width="9" height="24" fill={ART.brick} stroke={edge} />
      <circle cy="-38" r="4" fill={ART.gmSash} />
      <path d="M-16 38 L-12 10 Q0 4 12 10 L16 38Z" fill={ART.judgeRobe} /><rect x="-13" y="16" width="26" height="3" fill={ART.gmSash} />
      <path d="M-15 6 Q-17 -20 0 -22 Q17 -20 15 6 Q0 -4 -15 6Z" fill={ART.judgeRobe} /><path d="M-15 6 Q-17 -20 0 -22 Q17 -20 15 6 Q0 -4 -15 6Z" fill="rgba(0,0,0,.25)" />
      <circle cy="-3" r="9" fill={ART.judgeSkin} />
      {i % 2 === 0 && <path d="M-7 2 L0 16 L7 2Z" fill={ART.parchment} />}
    </>
  );
}

// ---- the change (a hero) and the release boss (an original stone golem) -------------------------------------------------
// Origin is the feet of both, so a position is a spot on the floor.
function Hero({ big }: { big: boolean }) {
  const s = big ? 1.6 : 1;
  return (
    <g transform={`translate(0 ${-32 * s}) scale(${s})`}>
      <ellipse cy="32" rx="15" ry="5" fill="rgba(0,0,0,.3)" />
      <rect x="-11" y="2" width="22" height="28" rx="9" fill={ART.ship} />
      <circle cy="-8" r="11" fill={ART.skin} />
      {big ? (
        <>
          <path d="M-12 -10 Q0 -28 12 -10 L12 -6 L-12 -6Z" fill={ART.helm} />
          <rect x="-2" y="-30" width="4" height="10" fill={ART.plume} />
          <path d="M-24 4 Q-26 22 -15 30 Q-6 22 -8 4Z" fill={ART.shield} stroke={ART.shieldRim} strokeWidth="1.5" />
          <rect x="14" y="-22" width="4" height="34" fill={ART.blade} /><rect x="9" y="10" width="14" height="4" fill={ART.shield} />
        </>
      ) : (
        <>
          <path d="M-11 -10 Q0 -24 11 -10 Q6 -16 0 -15 Q-6 -16 -11 -10Z" fill={ART.hair} />
          <rect x="13" y="-4" width="3" height="22" fill={ART.bladeSmall} />
        </>
      )}
    </g>
  );
}

function Golem({ s }: { s: number }) {
  return (
    <g transform={`scale(${s}) translate(0 -58)`}>
      <ellipse cy="58" rx="54" ry="11" fill="rgba(0,0,0,.4)" />
      <rect x="-30" y="26" width="24" height="32" rx="4" fill={ART.brick2} stroke={edge} /><rect x="6" y="26" width="24" height="32" rx="4" fill={ART.brick2} stroke={edge} />
      <rect x="-64" y="-16" width="22" height="52" rx="7" fill={ART.brick} stroke={edge} /><rect x="42" y="-16" width="22" height="52" rx="7" fill={ART.brick} stroke={edge} />
      <rect x="-68" y="32" width="30" height="22" rx="5" fill={ART.brick2} stroke={edge} /><rect x="38" y="32" width="30" height="22" rx="5" fill={ART.brick2} stroke={edge} />
      <path d="M-44 32 L-36 -24 L36 -24 L44 32Z" fill={ART.brick} stroke={edge} strokeWidth="1.5" />
      <path d="M0 -24 L36 -24 L44 32 L0 32Z" fill="rgba(0,0,0,.25)" />
      <path d="M-30 -10 l10 12 l-6 8 M22 6 l-8 8 l8 8" fill="none" stroke={ART.brick2} strokeWidth="2.5" />
      <circle cy="4" r="16" fill={ART.crystal} opacity=".3" className="fx-glow" />
      <polygon points="0,-10 10,4 0,18 -10,4" fill={ART.crystal} stroke={edge} /><polygon points="0,-10 0,18 -10,4" fill="rgba(255,255,255,.3)" />
      <rect x="-22" y="-56" width="44" height="32" rx="6" fill={ART.brick} stroke={edge} /><rect x="-22" y="-56" width="44" height="32" rx="6" fill="rgba(0,0,0,.15)" />
      <rect x="-14" y="-44" width="10" height="5" fill={ART.torch} /><rect x="4" y="-44" width="10" height="5" fill={ART.torch} />
      <rect x="-12" y="-32" width="24" height="4" fill={ART.ink} />
      <path d="M-22 -56 L-14 -66 L-6 -56 M6 -56 L14 -66 L22 -56" fill={ART.gmSash} stroke={edge} />
    </g>
  );
}

function Bubble({ say }: { say: NonNullable<Say> }) {
  const w = Math.min(520, say.text.length * 7.4 + 24);
  return (
    <g transform={`translate(${Math.max(6, Math.min(994 - w, say.x - w / 2))} ${say.y})`}>
      <rect width={w} height="30" rx="10" fill={ART.bubble} stroke={ART.ink} strokeWidth="1.5" />
      <text x="12" y="20" fill={ART.ink} fontSize="13" fontWeight="700">{say.text}</text>
    </g>
  );
}

export function useTribunal(allCases: TribunalCase[]): { layer: ReactNode; controls: ReactNode } {
  // A release's queued changes are one stepper entry (the party stands together).
  const cases = useMemo(() => allCases.filter((c, i) => c.end !== 'queued' || allCases.findIndex(o => o.end === 'queued' && o.release === c.release) === i), [allCases]);
  const [cur, setCur] = useState(0);
  const [signs, setSigns] = useState<Sign[]>(() => TRIALS.map(() => null));
  const [hero, setHero] = useState<Pt>(HOME);
  const [walkMs, setWalkMs] = useState(0);
  const [heroOn, setHeroOn] = useState(true);
  const [say, setSay] = useState<Say>(null);
  const [fight, setFight] = useState<'off' | 'live' | 'dead'>('off');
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
    setSigns(TRIALS.map(() => null)); setSay(null); setFight('off'); setHp(120); setBanner(''); setLunge(false);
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
        setSay({ x: B[0], y: 112, text: 'Not guilty on every trial it faced. To the beta queue!' });
        later(1100, () => {
          setSay(null);
          walk([[TOP, 900], [DOOR, 1300], [queueAt(0), 1100]], () => {
            setSay({ x: queueAt(0)[0], y: queueAt(0)[1] - 100, text: `Queued for ${f.release}` });
            later(1600, () => {
              setSay(null);
              walk([[DOOR, 1100], [LAIRTOP, 1400], [fightAt(mine), 900]], () => {
                setHeroOn(false); setFight('live');
                const hits = f.big ? 7 : 4;
                for (let k = 1; k <= hits; k++) later(k * 420, () => {
                  setHp(Math.max(0, 120 - 120 * k / hits));
                  setLunge(true); later(140, () => setLunge(false));
                });
                later(hits * 420 + 400, () => { setFight('dead'); setSay({ x: 420, y: 660, text: `${f.release} shipped.` }); setBanner(f.why); });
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
  const layer = (
    <>
      <Lair open={fight !== 'off'} release={c.release} />
      <Tower />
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
        return <g key={m.title}><g transform={`translate(${x} ${y})`}><Hero big={false} /></g><Chip x={x} y={y - 28} side={QUEUE[Math.min(k, QUEUE.length - 1)].side} text={short(m.title)} /></g>;
      })}
      {heroOn && (
        <g style={{ transform: `translate(${hero[0]}px, ${hero[1]}px)`, transition: walkMs ? `transform ${walkMs}ms linear` : 'none' }}>
          <Hero big={c.big} />
        </g>
      )}
      {fight !== 'off' && (
        <>
          {party.map((m, k) => {
            const [x, y] = fightAt(k);
            return (
              <g key={m.title}>
                <g style={{ transform: `translate(${x + (lunge ? 18 : 0)}px, ${y}px)`, transition: 'transform 120ms' }}><Hero big={m.big} /></g>
                <Chip x={x} y={y + 6 + (k % 2) * 20} text={short(m.title)} />
              </g>
            );
          })}
          <g transform={`translate(${BOSS_AT[0]} ${BOSS_AT[1]})`} opacity={fight === 'dead' ? 0.25 : 1}>
            <Golem s={bs} />
            <g transform={`translate(0 ${-118 * bs - 52})`}>
              <rect x="-96" y="-4" width="192" height="24" rx="8" fill={ART.pill} />
              <text y="13" textAnchor="middle" fill={ART.bossName} fontSize="15">{c.release}</text>
              <rect x="-60" y="26" width="120" height="10" rx="5" fill={ART.hpBack} />
              <rect x="-60" y="26" width={hp} height="10" rx="5" fill={ART.hp} />
            </g>
          </g>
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
            ? `${cur + 1} of ${n}: ${c.release}: party of ${party.length} waiting · fights when the stable ships`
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
