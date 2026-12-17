// /office Tribunal themes: the same court-then-arena logic as TribunalArena.tsx, drawn in a fantasy setting.
//   DUNGEON_ARENA (?v=c): judges on stone thrones in a torch-lit court, the boss fight in a cavern lair.
//   CAMP_ARENA    (?v=d): judges before standing stones, the boss fight in a forest clearing.
// Only the drawing changes; verdicts, walking, HP and reduced-motion behaviour stay in TribunalArena. Original art.
import type { ComponentType, ReactNode } from 'react';
import type { TribunalCase } from '@/lib/officeTribunal';
import { ART } from './officeArt';

export type ArenaTheme = {
  id: 'dungeon' | 'camp';
  aria: string;
  css: string;
  /** Everything behind the judges, hero and boss, in the 1000 x 460 arena box. */
  Backdrop: ComponentType;
  /** One judge's seat and figure, head at (0,0); the sign above and the name below are drawn by the arena. */
  Judge: ComponentType<{ i: number }>;
  Boss: ComponentType<{ c: TribunalCase }>;
};

const edge = 'rgba(0,0,0,.25)';
const FLAME_CSS = `@media (prefers-reduced-motion: no-preference){.ta-flame{transform-box:fill-box;transform-origin:50% 100%;animation:ta-flick 1.3s ease-in-out infinite alternate}
.ta-pulse{animation:ta-pulse 2.4s ease-in-out infinite alternate}}
@keyframes ta-flick{0%{transform:scale(1,1)}40%{transform:scale(.9,1.12)}100%{transform:scale(1.06,.94)}}
@keyframes ta-pulse{from{opacity:.5}to{opacity:1}}`;

function Torch({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <circle cy="-16" r="22" fill={ART.torch} opacity=".1" className="ta-pulse" />
      <rect x="-3" y="0" width="6" height="26" fill={ART.iron} />
      <path d="M-9 0 L9 0 L6 -8 L-6 -8Z" fill={ART.iron} />
      <path className="ta-flame" d="M0 -34 Q9 -22 5 -10 Q0 -6 -5 -10 Q-9 -22 0 -34Z" fill={ART.torch} />
      <path className="ta-flame" d="M0 -22 Q5 -15 2.5 -9 Q0 -6 -2.5 -9 Q-5 -15 0 -22Z" fill={ART.gmSash} />
    </g>
  );
}

const pine = (x: number, y: number, s: number, key: string, dark = 0): ReactNode => (
  <g key={key} transform={`translate(${x} ${y}) scale(${s})`}>
    <rect x="-4" y="-16" width="8" height="16" fill={ART.door} />
    {[[-27, -14, -56], [-22, -36, -78], [-16, -58, -100]].map(([w, yy, top], i) => <polygon key={i} points={`${w},${yy} ${-w},${yy} 0,${top}`} fill={ART.leaf} />)}
    {dark > 0 && <polygon points="-27,-14 27,-14 0,-100" fill={`rgba(0,0,0,${dark})`} />}
  </g>
);

// ---- DUNGEON ----------------------------------------------------------------------------------------------------------
function DungeonBackdrop() {
  const crack = 'M0 0 l10 8 l-4 8 l12 6';
  return (
    <>
      {/* court: brick wall, flagstones, a raised dais under the thrones */}
      {Array.from({ length: 6 }, (_, r) => Array.from({ length: 6 }, (_, k) => (
        <rect key={`${r}-${k}`} x={k * 92 + (r % 2 ? 46 : 0) - 46} y={r * 36} width="88" height="32" rx="3" fill={(r + k) % 3 ? ART.brick : ART.brick2} />
      )))}
      <rect x="500" width="500" height="216" fill={ART.cave} />
      <path d="M500 0 H1000 V120 L960 70 L940 150 L900 80 L860 170 L820 90 L780 140 L740 60 L700 160 L660 80 L620 130 L580 70 L540 150 L500 100Z" fill={ART.iron} opacity=".8" />
      {[[560, 108], [650, 150], [760, 130], [850, 170], [930, 122]].map(([x, h]) => <polygon key={x} points={`${x - 12},${h - 40} ${x + 12},${h - 40} ${x},${h + 6}`} fill={ART.iron} />)}
      {Array.from({ length: 6 }, (_, r) => Array.from({ length: 11 }, (_, k) => (
        <rect key={`f${r}-${k}`} x={k * 46} y={216 + r * 41} width="45" height="40" fill={ART.flag} stroke="rgba(0,0,0,.35)" strokeWidth="1.5" opacity={(r + k) % 2 ? 0.92 : 1} />
      )))}
      <rect x="500" y="216" width="500" height="244" fill={ART.caveFloor} />
      {[[560, 260, 30], [640, 400, 24], [720, 330, 18], [880, 270, 26], [940, 420, 20], [780, 430, 22]].map(([x, y, r]) => <ellipse key={`${x}${y}`} cx={x} cy={y} rx={r} ry={r * 0.4} fill="rgba(0,0,0,.28)" />)}
      <g transform="translate(920 400)">
        {[[-30, 0, 22], [0, -6, 28], [30, 2, 20], [-12, -22, 16], [14, -24, 14]].map(([x, y, r]) => <ellipse key={`${x}${y}`} cx={x} cy={y} rx={r} ry={r * 0.45} fill={ART.gmSash} stroke={edge} />)}
        <ellipse cx="-30" cy="-30" rx="10" ry="6" fill={ART.paper} />
      </g>
      <path transform="translate(690 408)" d={crack} fill="none" stroke="rgba(0,0,0,.4)" strokeWidth="2" />
      {/* the gate between court and lair */}
      <path d="M452 216 V110 Q500 40 548 110 V216Z" fill={ART.brick2} stroke={ART.iron} strokeWidth="4" />
      <path d="M464 216 V114 Q500 56 536 114 V216Z" fill={ART.iron} />
      <g stroke={ART.helm} strokeWidth="3" opacity=".5">{[476, 488, 500, 512, 524].map(x => <line key={x} x1={x} y1="70" x2={x} y2="216" />)}{[110, 150, 190].map(y => <line key={y} x1="464" y1={y} x2="536" y2={y} />)}</g>
      {/* lights: torches in the court, glowing crystals in the lair */}
      <Torch x={24} y={92} /><Torch x={178} y={92} /><Torch x={322} y={92} />
      {[[580, 190], [940, 200]].map(([x, y]) => (
        <g key={x} transform={`translate(${x} ${y})`}>
          <circle cy="-22" r="26" fill={ART.crystal} opacity=".1" className="ta-pulse" />
          <polygon points="-12,0 -6,-34 2,0" fill={ART.crystal} /><polygon points="0,0 8,-48 16,0" fill={ART.crystal} /><polygon points="8,-48 16,0 8,0" fill="rgba(255,255,255,.3)" />
        </g>
      ))}
      <rect x="24" y="134" width="452" height="66" rx="4" fill={ART.brick2} /><rect x="24" y="134" width="452" height="10" rx="4" fill="rgba(255,255,255,.1)" />
    </>
  );
}

function DungeonJudge({ i }: { i: number }) {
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

function DungeonBoss({ c }: { c: TribunalCase }) {
  const brute = (
    <>
      <ellipse cy="58" rx="48" ry="10" fill="rgba(0,0,0,.4)" />
      <ellipse cx="-46" cy="24" rx="12" ry="28" fill={ART.boss} stroke={edge} /><ellipse cx="46" cy="24" rx="12" ry="28" fill={ART.boss} stroke={edge} />
      <path d="M-38 56 Q-46 6 -26 -8 L26 -8 Q46 6 38 56Z" fill={ART.boss} stroke={edge} />
      <path d="M-38 56 Q-46 6 -26 -8 L26 -8 Q46 6 38 56Z" fill="rgba(0,0,0,.25)" />
      <rect x="-30" y="30" width="60" height="8" fill={ART.iron} /><rect x="-5" y="29" width="10" height="10" fill={ART.gmSash} />
      <circle cy="-30" r="22" fill={ART.boss} stroke={edge} />
      <path d="M-18 -44 Q-38 -46 -33 -66 Q-24 -54 -12 -50Z M18 -44 Q38 -46 33 -66 Q24 -54 12 -50Z" fill={ART.paper} stroke={edge} />
      <circle cx="-8" cy="-34" r="7" fill={ART.torch} opacity=".3" /><circle cx="8" cy="-34" r="7" fill={ART.torch} opacity=".3" />
      <circle cx="-8" cy="-34" r="3" fill={ART.torch} /><circle cx="8" cy="-34" r="3" fill={ART.torch} />
      <rect x="-10" y="-20" width="20" height="7" fill={ART.ink} />
      <path d="M-8 -20 l3 5 l3 -5 M2 -20 l3 5 l3 -5" fill={ART.paper} />
    </>
  );
  return (
    <g transform={`scale(${c.big ? 1.25 : 0.8})`}>
      {c.big && [-66, 66].map(dx => <g key={dx} transform={`translate(${dx} 20) scale(.6)`}>{brute}</g>)}
      {brute}
    </g>
  );
}

// ---- CAMP -------------------------------------------------------------------------------------------------------------
const H = 112; // horizon

function CampBackdrop() {
  const back: ReactNode[] = [];
  for (let i = 0; i < 20; i++) back.push(pine(i * 52 + 14, H + 4 - (i % 3) * 3, 0.42, `b${i}`, 0.38));
  const clearing: [number, number, number][] = [[535, 150, 1.0], [590, 135, 0.8], [960, 150, 1.0], [915, 132, 0.8], [700, 126, 0.7], [880, 124, 0.7], [545, 245, 1.15], [965, 250, 1.2], [610, 380, 1.35], [980, 400, 1.4], [520, 420, 1.4]];
  return (
    <>
      <defs>
        <linearGradient id="ta-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={ART.dusk1} /><stop offset=".6" stopColor={ART.dusk2} /><stop offset="1" stopColor={ART.dusk3} /></linearGradient>
      </defs>
      <rect width="1000" height={H + 6} fill="url(#ta-sky)" />
      {[[60, 16], [150, 56], [300, 10], [420, 40], [520, 14], [690, 30], [830, 12], [940, 50]].map(([x, y]) => <circle key={`${x}`} cx={x} cy={y} r="1.5" fill={ART.paper} opacity=".7" />)}
      <circle cx="820" cy="74" r="22" fill={ART.paper} opacity=".9" />
      {back}
      <rect y={H + 4} width="1000" height={460 - H - 4} fill={ART.grass2} />
      {[[0, 240, 60], [300, 330, 80], [120, 420, 70]].map(([x, y, r]) => <ellipse key={`${x}${y}`} cx={x + 160} cy={y} rx={r * 2} ry={r * 0.35} fill={ART.grass} opacity=".6" />)}
      {/* court: a dirt ring on the grass */}
      <ellipse cx="250" cy="150" rx="236" ry="40" fill={ART.dirt} opacity=".85" /><ellipse cx="250" cy="150" rx="236" ry="40" fill="none" stroke={ART.menhir} strokeWidth="2" strokeDasharray="4 14" opacity=".7" />
      {/* lair: a clearing ringed by pines */}
      <ellipse cx="810" cy="320" rx="210" ry="96" fill={ART.grass} /><ellipse cx="810" cy="320" rx="210" ry="96" fill="none" stroke={ART.leaf} strokeWidth="3" strokeDasharray="2 12" />
      {[0, 1, 2, 3, 4, 5, 6, 7].map(k => { const a = k / 8 * Math.PI * 2; return <ellipse key={k} cx={810 + Math.cos(a) * 130} cy={320 + Math.sin(a) * 58} rx="9" ry="5" fill={ART.menhir} stroke={edge} />; })}
      {clearing.sort((a, b) => a[1] - b[1]).map(([x, y, s], i) => pine(x, y, s, `c${i}`))}
      <g transform="translate(540 200)">{[0, 1, 2].map(k => <g key={k} transform={`translate(${k * 12} ${k % 2 * 6})`}><rect x="-1.5" y="-6" width="3" height="6" fill={ART.paper} /><path d="M-6 -6 Q0 -14 6 -6Z" fill={ART.banner} /></g>)}</g>
    </>
  );
}

function CampJudge({ i }: { i: number }) {
  return (
    <>
      <path d="M-21 44 L-17 -18 L-7 -30 L10 -27 L18 -14 L21 44Z" fill={ART.menhir} stroke={edge} strokeWidth="1.5" />
      <path d="M2 -28 L10 -27 L18 -14 L21 44 L2 44Z" fill="rgba(0,0,0,.2)" />
      <path d="M-17 -6 Q-9 0 -13 8 Q-19 4 -17 -6Z" fill={ART.leaf} /><path d={`M${i % 2 ? 9 : 12} 28 l5 -6 l5 6 l-5 6Z`} fill={ART.gmSash} opacity=".7" />
      <path d="M-16 38 L-12 10 Q0 4 12 10 L16 38Z" fill={ART.leaf} /><rect x="-13" y="16" width="26" height="3" fill={ART.gmSash} />
      <path d="M-15 6 Q-17 -20 0 -22 Q17 -20 15 6 Q0 -4 -15 6Z" fill={ART.leaf} /><path d="M-15 6 Q-17 -20 0 -22 Q17 -20 15 6 Q0 -4 -15 6Z" fill="rgba(0,0,0,.2)" />
      <circle cy="-3" r="9" fill={ART.judgeSkin} />
      <path d="M-6 -22 L-10 -34 M6 -22 L10 -34 M-10 -34 L-15 -32 M10 -34 L15 -32" stroke={ART.paper} strokeWidth="2.5" fill="none" />
      <path d="M-7 2 L0 16 L7 2Z" fill={ART.paper} />
    </>
  );
}

function CampBoss({ c }: { c: TribunalCase }) {
  const treant = (
    <>
      <ellipse cy="58" rx="46" ry="10" fill="rgba(0,0,0,.35)" />
      <path d="M-30 56 L-34 6 Q-30 -10 -18 -14 L18 -14 Q30 -10 34 6 L30 56Z" fill={ART.desk} stroke={edge} />
      <path d="M2 -14 L18 -14 Q30 -10 34 6 L30 56 L2 56Z" fill="rgba(0,0,0,.25)" />
      <path d="M-30 4 Q-62 -8 -66 -36 M-26 20 Q-58 24 -64 50 M30 4 Q62 -8 66 -36 M26 20 Q58 24 64 50" fill="none" stroke={ART.door} strokeWidth="9" strokeLinecap="round" />
      <circle cy="-34" r="21" fill={ART.desk} stroke={edge} />
      {[[-15, -48, 12], [0, -54, 13], [15, -48, 12], [-25, -40, 10], [25, -40, 10]].map(([x, y, r]) => <circle key={`${x}${y}`} cx={x} cy={y} r={r} fill={ART.leaf} stroke={edge} />)}
      <circle cx="-8" cy="-34" r="6" fill={ART.torch} opacity=".3" /><circle cx="8" cy="-34" r="6" fill={ART.torch} opacity=".3" />
      <circle cx="-8" cy="-34" r="2.8" fill={ART.torch} /><circle cx="8" cy="-34" r="2.8" fill={ART.torch} />
      <path d="M-8 -22 Q0 -16 8 -22" fill="none" stroke={ART.ink} strokeWidth="2.5" />
      <path d="M-26 40 Q-20 30 -12 38 M12 30 Q20 22 28 32" fill="none" stroke={ART.leaf} strokeWidth="5" />
    </>
  );
  return (
    <g transform={`scale(${c.big ? 1.25 : 0.8})`}>
      {c.big && [-70, 70].map(dx => <g key={dx} transform={`translate(${dx} 22) scale(.55)`}>{treant}</g>)}
      {treant}
    </g>
  );
}

export const DUNGEON_ARENA: ArenaTheme = {
  id: 'dungeon', aria: 'Tribunal of six judges on stone thrones in a torch-lit court, and a cavern lair for the boss fight', css: FLAME_CSS,
  Backdrop: DungeonBackdrop, Judge: DungeonJudge, Boss: DungeonBoss,
};
export const CAMP_ARENA: ArenaTheme = {
  id: 'camp', aria: 'Tribunal of six judges before standing stones, and a forest clearing for the boss fight', css: FLAME_CSS,
  Backdrop: CampBackdrop, Judge: CampJudge, Boss: CampBoss,
};
