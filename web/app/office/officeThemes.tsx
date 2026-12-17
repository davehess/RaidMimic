// /office isometric scene, drawn as a torch-lit dungeon hall (the guild lead's pick, 2026-12-17): flagstones, banners, a
// quest board, war tables with scrying crystals and a portcullis with the beta releases waiting as chests. It is an IsoTheme
// (isoKit.tsx) so the scene (OfficeSceneIso.tsx), which owns sorting, selection and panels, never changes with the art.
// All original drawing (generic fantasy motifs). Colours come from officeArt.ts, never as hex here.
import type { ReactNode } from 'react';
import { ART } from './officeArt';
import {
  Box, N, PX, WALL, LEFT_T, RIGHT_T, leftWall, rightWall, pts, toIso, shadeDark, shadeMid, edge,
  type IsoTheme, type Pt,
} from './isoKit';

export const FLAME_CSS = `@media (prefers-reduced-motion: no-preference){.fx-flame{transform-box:fill-box;transform-origin:50% 100%;animation:fx-flick 1.3s ease-in-out infinite alternate}
.fx-flame.b{animation-duration:1.8s;animation-delay:-.7s}.fx-glow{animation:fx-glow 2.1s ease-in-out infinite alternate}}
@keyframes fx-flick{0%{transform:scale(1,1)}40%{transform:scale(.9,1.12)}100%{transform:scale(1.06,.94)}}
@keyframes fx-glow{from{opacity:.55}to{opacity:1}}`;

const tile = (gx: number, gy: number) => pts([toIso(gx, gy), toIso(gx + 1, gy), toIso(gx + 1, gy + 1), toIso(gx, gy + 1)]);
const hash = (a: number, b: number) => (a * 7 + b * 13 + a * b * 3) % 11;

/** A flame drawn with its base at (0,0), about 36 px tall. */
function Flame({ s = 1, b = false }: { s?: number; b?: boolean }) {
  return (
    <g transform={`scale(${s})`}>
      <path className={`fx-flame${b ? ' b' : ''}`} d="M0 -36 Q10 -22 6 -10 Q0 -3 -6 -10 Q-10 -22 0 -36Z" fill={ART.torch} />
      <path className={`fx-flame${b ? '' : ' b'}`} d="M0 -22 Q5 -14 3 -7 Q0 -3 -3 -7 Q-5 -14 0 -22Z" fill={ART.gmSash} />
    </g>
  );
}

function Barrel({ s = 1 }: { s?: number }) {
  return (
    <g transform={`scale(${s})`}>
      <path d="M-11 0 Q-14 -14 -11 -28 L11 -28 Q14 -14 11 0Z" fill={ART.desk} stroke={edge} />
      <path d="M-13 -8 Q0 -4 13 -8 M-13 -20 Q0 -16 13 -20" fill="none" stroke={ART.iron} strokeWidth="2.5" />
      <ellipse cy="-28" rx="11" ry="5" fill={ART.door} stroke={edge} />
    </g>
  );
}

const Soft = ({ cx, cy, rx, ry }: { cx: number; cy: number; rx: number; ry: number }) => <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill={ART.glow} />;

export function Torch({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <circle cy="-24" r="20" className="fx-glow" fill={ART.torch} opacity=".1" />
      <rect x="-3" y="0" width="6" height="16" fill={ART.iron} />
      <path d="M-9 0 L9 0 L6 -9 L-6 -9Z" fill={ART.iron} />
      <g transform="translate(0 -8)"><Flame /></g>
    </g>
  );
}

function Banner({ x, len = 104 }: { x: number; len?: number }) {
  return (
    <g transform={`translate(${x} 0)`}>
      <rect x="-3" y="0" width="42" height="5" fill={ART.gmSash} />
      <path d={`M0 5 H36 V${len} L18 ${len - 16} L0 ${len}Z`} fill={ART.banner} />
      <path d={`M0 5 H36 V${len} L18 ${len - 16} L0 ${len}Z`} fill={shadeMid} />
      <path d="M18 28 L26 40 L18 52 L10 40Z" fill={ART.gmSash} />
    </g>
  );
}

const brickPath = (x0: number, x1: number) => {
  let d = '';
  for (let r = 1; r < 5; r++) d += `M${x0} ${r * 34}H${x1}`;
  for (let r = 0; r < 5; r++) for (let x = x0 + (r % 2 ? 40 : 0); x < x1; x += 80) d += `M${x} ${r * 34}V${r * 34 + 34}`;
  return d;
};

function DungeonShell({ board }: { board: [string, string]; parcelsEmpty: boolean }) {
  const wallL = pts([toIso(0, 0), toIso(0, N), toIso(0, N, WALL), toIso(0, 0, WALL)]);
  const wallR = pts([toIso(0, 0), toIso(N, 0), toIso(N, 0, WALL), toIso(0, 0, WALL)]);
  const baseL = pts([toIso(0, 0), toIso(0, N), toIso(0, N, 10), toIso(0, 0, 10)]);
  const baseR = pts([toIso(0, 0), toIso(N, 0), toIso(N, 0, 10), toIso(0, 0, 10)]);
  const [ox, oy] = toIso(0, 0);
  const mat = pts([toIso(PX - 0.7, 0.6), toIso(PX + 0.7, 0.6), toIso(PX + 0.7, 6.6), toIso(PX - 0.7, 6.6)]);
  const tiles: ReactNode[] = [];
  for (let gx = 0; gx < N; gx++) for (let gy = 0; gy < N; gy++) {
    const p = tile(gx, gy), h = hash(gx, gy);
    const [cx, cy] = toIso(gx + 0.5, gy + 0.5);
    tiles.push(
      <g key={`${gx}-${gy}`}>
        <polygon points={p} fill={ART.flag} stroke="rgba(0,0,0,.35)" strokeWidth="1.5" />
        {h % 3 === 0 && <polygon points={p} fill="rgba(255,255,255,.05)" />}
        {h % 3 === 1 && <polygon points={p} fill="rgba(0,0,0,.12)" />}
        {h === 4 && <path d={`M${cx - 16} ${cy - 4} l9 5 l-3 7 l10 4`} fill="none" stroke="rgba(0,0,0,.4)" strokeWidth="1.5" />}
        {h === 7 && <path d={`M${cx + 12} ${cy - 6} l-8 4 l4 6`} fill="none" stroke="rgba(0,0,0,.4)" strokeWidth="1.5" />}
      </g>,
    );
  }
  // glow pools on the floor under each wall torch
  const pools = [leftWall(290, WALL), rightWall(40, WALL), rightWall(205, WALL)].map((p, i) => <Soft key={i} cx={p[0] + (i ? -30 : 30)} cy={p[1] + 16} rx={120} ry={56} />);
  return (
    <>
      <polygon points={wallL} fill={ART.brick} />
      <polygon points={wallR} fill={ART.brick} />
      <clipPath id="dg-wl"><polygon points={wallL} /></clipPath>
      <clipPath id="dg-wr"><polygon points={wallR} /></clipPath>
      <g clipPath="url(#dg-wl)"><g transform={LEFT_T()}><path d={brickPath(-100, 360)} stroke={ART.brick2} strokeWidth="3" fill="none" />
        <rect x="-20" y="68" width="76" height="34" fill="rgba(255,255,255,.06)" /><rect x="250" y="102" width="76" height="34" fill="rgba(0,0,0,.16)" /></g></g>
      <g clipPath="url(#dg-wr)"><g transform={RIGHT_T()}><path d={brickPath(-40, 440)} stroke={ART.brick2} strokeWidth="3" fill="none" />
        <rect x="80" y="34" width="76" height="34" fill="rgba(255,255,255,.06)" /><rect x="200" y="102" width="76" height="34" fill="rgba(0,0,0,.16)" /></g></g>
      <polygon points={wallL} fill={shadeDark} /><polygon points={wallR} fill={shadeMid} />
      <polygon points={baseL} fill={shadeDark} /><polygon points={baseR} fill={shadeDark} />
      <line x1={ox} y1={oy - WALL} x2={ox} y2={oy} stroke={edge} strokeWidth="2" />
      {tiles}
      <ellipse cx={toIso(5, 5)[0]} cy={toIso(5, 5)[1]} rx="190" ry="95" fill="none" stroke={ART.torch} strokeWidth="2" strokeDasharray="10 8" opacity=".16" />
      {pools}
      <polygon points={mat} fill={ART.banner} opacity=".5" /><polygon points={mat} fill="none" stroke={ART.gmSash} strokeWidth="2" opacity=".5" />
      {/* left wall: the quest board, fed by the live counts */}
      <g transform={LEFT_T()}>
        <Banner x={-52} len={96} />
        <text x="125" y="22" textAnchor="middle" fill={ART.paper} fontSize="14">quest board</text>
        <rect y="30" width="250" height="104" rx="5" fill={ART.frame} stroke={ART.iron} strokeWidth="3" />
        <rect x="8" y="38" width="234" height="88" fill={ART.door} />
        <rect x="18" y="46" width="214" height="72" rx="2" fill={ART.parchment} />
        <text x="125" y="78" textAnchor="middle" fill={ART.ink} fontSize="18" fontWeight="700">{board[0]}</text>
        <text x="125" y="102" textAnchor="middle" fill={ART.ink} fontSize="13">{board[1]}</text>
        {[[22, 50], [228, 50], [22, 114], [228, 114]].map(([nx, ny]) => <circle key={`${nx}${ny}`} cx={nx} cy={ny} r="3" fill={ART.iron} />)}
        <Torch x={300} y={62} />
      </g>
      {/* right wall: torches, a banner, and the portcullis the release queue waits at */}
      <g transform={RIGHT_T()}>
        <Torch x={40} y={64} />
        <Banner x={96} />
        <Torch x={205} y={64} />
        <path d="M268 170 V84 Q322 18 376 84 V170Z" fill={ART.brick2} stroke={ART.iron} strokeWidth="3" />
        <path d="M278 170 V88 Q322 34 366 88 V170Z" fill={ART.iron} />
        <g stroke={ART.helm} strokeWidth="3" opacity=".55">
          {[290, 306, 322, 338, 354].map(x => <line key={x} x1={x} y1="52" x2={x} y2="170" />)}
          {[84, 112, 140].map(y => <line key={y} x1="278" y1={y} x2="366" y2={y} />)}
        </g>
        <text x="322" y="16" textAnchor="middle" fill={ART.paper} fontSize="14">release queue</text>
      </g>
    </>
  );
}

function DungeonDesk({ gx, gy, empty }: { gx: number; gy: number; empty: boolean }) {
  const mp = [toIso(gx - 0.62, gy - 0.12, 26), toIso(gx + 0.0, gy - 0.12, 26), toIso(gx + 0.0, gy + 0.32, 26), toIso(gx - 0.62, gy + 0.32, 26)];
  const [cx, cy] = toIso(gx + 0.5, gy - 0.2, 36);
  return (
    <>
      <Box gx0={gx - 0.8} gy0={gy - 0.45} gx1={gx + 0.8} gy1={gy + 0.45} z1={26} fill={ART.desk} />
      <polygon points={pts(mp as Pt[])} fill={ART.parchment} stroke={edge} />
      <path d={`M${mp[0][0] + 14} ${mp[0][1] + 8} l14 4 l8 -6 l12 8`} fill="none" stroke={ART.ink} strokeWidth="1.5" opacity=".6" />
      <Box gx0={gx - 0.42} gy0={gy + 0.12} gx1={gx - 0.3} gy1={gy + 0.24} z0={26} z1={34} fill={ART.banner} />
      <Box gx0={gx - 0.2} gy0={gy + 0.02} gx1={gx - 0.08} gy1={gy + 0.14} z0={26} z1={32} fill={ART.crystal} />
      <Box gx0={gx + 0.35} gy0={gy - 0.3} gx1={gx + 0.65} gy1={gy - 0.1} z0={26} z1={36} fill={ART.brick2} />
      <g transform={`translate(${cx} ${cy})`} opacity={empty ? 0.35 : 1}>
        <circle cy="-26" r="19" fill={ART.crystal} opacity=".14" className="fx-glow" />
        <polygon points="0,-46 12,-27 0,-7 -12,-27" fill={ART.crystal} stroke={edge} />
        <polygon points="0,-46 0,-7 -12,-27" fill="rgba(255,255,255,.3)" />
      </g>
    </>
  );
}

function DungeonParcel({ gx, gy, kind }: { gx: number; gy: number; kind: 'beta' | 'stable' }) {
  const band = kind === 'beta' ? ART.wait : ART.stable;
  const gy1 = gy + 0.28;
  return (
    <>
      <Box gx0={gx - 0.35} gy0={gy - 0.28} gx1={gx + 0.35} gy1={gy1} z1={12} fill={ART.desk} />
      <Box gx0={gx - 0.37} gy0={gy - 0.3} gx1={gx + 0.37} gy1={gy1 + 0.02} z0={12} z1={19} fill={ART.door} />
      <polygon points={pts([toIso(gx - 0.07, gy - 0.3, 19), toIso(gx + 0.07, gy - 0.3, 19), toIso(gx + 0.07, gy1 + 0.02, 19), toIso(gx - 0.07, gy1 + 0.02, 19)])} fill={band} />
      <polygon points={pts([toIso(gx - 0.07, gy1 + 0.02, 12), toIso(gx + 0.07, gy1 + 0.02, 12), toIso(gx + 0.07, gy1 + 0.02, 19), toIso(gx - 0.07, gy1 + 0.02, 19)])} fill={band} />
      <polygon points={pts([toIso(gx - 0.07, gy1, 0), toIso(gx + 0.07, gy1, 0), toIso(gx + 0.07, gy1, 12), toIso(gx - 0.07, gy1, 12)])} fill={band} />
      <rect x={toIso(gx, gy1, 9)[0] - 3} y={toIso(gx, gy1, 9)[1] - 3} width="6" height="6" fill={ART.gmSash} stroke={edge} />
    </>
  );
}

function DungeonWorker({ shirt }: { shirt: string }) {
  return (
    <g shapeRendering="crispEdges">
      <path d="M-11 -34 L11 -34 L13 -6 L-13 -6Z" fill={shirt} /><path d="M-11 -34 L11 -34 L13 -6 L-13 -6Z" fill={shadeDark} />
      <rect x="-6" y="-14" width="5" height="14" fill={ART.iron} /><rect x="1" y="-14" width="5" height="14" fill={ART.iron} />
      <rect x="-9" y="-32" width="18" height="18" fill={shirt} />
      <rect x="-9" y="-23" width="18" height="3" fill={ART.hair} /><rect x="-2" y="-24" width="4" height="5" fill={ART.gmSash} />
      <rect x="-7" y="-46" width="14" height="14" fill={ART.skin} />
      <rect x="-8" y="-49" width="16" height="8" fill={ART.helm} /><rect x="-1" y="-56" width="3" height="8" fill={ART.banner} />
      <rect x="-3" y="-40" width="6" height="2" fill={ART.hair} />
      <rect x="12" y="-34" width="3" height="20" fill={ART.blade} /><rect x="10" y="-15" width="7" height="2" fill={ART.gmSash} />
      <circle cx="-14" cy="-22" r="7" fill={ART.desk} stroke={ART.gmSash} strokeWidth="2" />
    </g>
  );
}

function DungeonGm() {
  return (
    <>
      <ellipse cy="2" rx="17" ry="6" fill={ART.shadow} />
      <path d="M-16 0 L-11 -34 Q0 -40 11 -34 L16 0Z" fill={ART.gmRobe} /><rect x="-16" y="-5" width="32" height="3" fill={ART.gmSash} />
      <path d="M-14 -40 Q0 -72 14 -40 L9 -28 L-9 -28Z" fill={ART.gmRobe} /><path d="M-14 -40 Q0 -72 14 -40 L9 -28 L-9 -28Z" fill={shadeMid} />
      <ellipse cy="-38" rx="6.5" ry="8" fill={ART.ink} />
      <circle cx="-2.5" cy="-40" r="1.4" fill={ART.torch} /><circle cx="2.5" cy="-40" r="1.4" fill={ART.torch} />
      <path d="M-6 -34 L0 -14 L6 -34Z" fill={ART.parchment} />
      <line x1="23" y1="-64" x2="23" y2="0" stroke={ART.gmStaff} strokeWidth="3" />
      <polygon points="23,-76 29,-68 23,-60 17,-68" fill={ART.crystal} stroke={edge} />
      <line x1="-10" y1="-24" x2="-22" y2="-20" stroke={ART.gmRobe} strokeWidth="4" />
      <circle cx="-26" cy="-14" r="22" fill={ART.torch} opacity=".16" />
      <rect x="-30" y="-20" width="8" height="11" fill={ART.torch} stroke={ART.iron} strokeWidth="1.5" /><rect x="-31" y="-22" width="10" height="2" fill={ART.iron} />
    </>
  );
}

const dungeonExtras = () => {
  const [bx, by] = toIso(5.2, 5.2);
  const b1 = toIso(0.55, 0.75), b2 = toIso(1.1, 0.5);
  return [
    { key: 'brazier', d: 10.4, node: (
      <g transform={`translate(${bx} ${by})`}>
        <Soft cx={0} cy={4} rx={110} ry={54} />
        <ellipse cy="3" rx="16" ry="6" fill={ART.shadow} />
        <path d="M-12 -12 L-16 0 M12 -12 L16 0 M0 -12 L0 0" stroke={ART.iron} strokeWidth="3" />
        <path d="M-17 -30 L17 -30 L11 -14 L-11 -14Z" fill={ART.iron} stroke={edge} />
        <ellipse cy="-30" rx="17" ry="5" fill={ART.brick2} />
        <g transform="translate(0 -30)"><Flame s={1.1} /></g>
      </g>) },
    { key: 'barrel1', d: 1.3, node: <g transform={`translate(${b1[0]} ${b1[1]})`}><ellipse cy="2" rx="14" ry="5" fill={ART.shadow} /><Barrel /></g> },
    { key: 'barrel2', d: 1.6, node: <g transform={`translate(${b2[0]} ${b2[1]})`}><ellipse cy="2" rx="14" ry="5" fill={ART.shadow} /><Barrel s={0.85} /></g> },
  ];
};

export const DUNGEON: IsoTheme = {
  id: 'dungeon', aria: 'Isometric torch-lit dungeon hall with a quest board, war tables with scrying crystals, treasure chests behind a portcullis, a walking dungeon master and, up in the top right, the Tribunal room with six judges on stone thrones',
  bg: ART.stone, css: FLAME_CSS, Shell: DungeonShell, Desk: DungeonDesk, labelZ: 94, Parcel: DungeonParcel, Worker: DungeonWorker, Gm: DungeonGm, gmName: 'DM',
  extras: dungeonExtras(),
};
