// /office isometric themes. Each one is an IsoTheme (isoKit.tsx): the room or landscape, a desk prop, a release prop, a
// worker figure, the GM, and a few free-standing props. The scene (OfficeSceneIso.tsx) owns sorting, selection and panels.
//   OFFICE  (?v=b) the office as it was: teal walls, wooden desks, monitors, parcels.
//   DUNGEON (?v=c) torch-lit stone hall: flagstones, banners, quest board, war tables with scrying crystals, chests.
//   CAMP    (?v=d) open air at dusk: grass and a dirt road, palisade, pines, pavilions with pennants, crates, a gate.
// All original drawing (generic fantasy motifs). Colours come from officeArt.ts, never as hex here.
import type { ReactNode } from 'react';
import { ART } from './officeArt';
import {
  Box, N, PX, WALL, VB_H, VB_W, LEFT_T, RIGHT_T, leftWall, rightWall, onFront, pts, toIso, shadeDark, shadeMid, edge,
  type IsoTheme, type Pt,
} from './isoKit';

// ---- shared pieces ----------------------------------------------------------------------------------------------------
const FLAME_CSS = `@media (prefers-reduced-motion: no-preference){.fx-flame{transform-box:fill-box;transform-origin:50% 100%;animation:fx-flick 1.3s ease-in-out infinite alternate}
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

function Pine({ s = 1, dark = false }: { s?: number; dark?: boolean }) {
  return (
    <g transform={`scale(${s})`}>
      <rect x="-4" y="-18" width="8" height="18" fill={ART.door} />
      {[[-27, -14, -58], [-22, -38, -80], [-16, -60, -102]].map(([w, y, top], i) => (
        <g key={i}>
          <polygon points={`${w},${y} ${-w},${y} 0,${top}`} fill={ART.leaf} />
          <polygon points={`0,${top} ${-w},${y} 0,${y}`} fill={shadeDark} opacity=".5" />
        </g>
      ))}
      {dark && <polygon points="-27,-14 27,-14 0,-102" fill="rgba(0,0,0,.22)" />}
    </g>
  );
}

const Soft = ({ cx, cy, rx, ry }: { cx: number; cy: number; rx: number; ry: number }) => <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill={ART.glow} />;

// ---- OFFICE (?v=b): the original drawing ------------------------------------------------------------------------------
function OfficeShell({ board }: { board: [string, string]; parcelsEmpty: boolean }) {
  const wallL = pts([toIso(0, 0), toIso(0, N), toIso(0, N, WALL), toIso(0, 0, WALL)]);
  const wallR = pts([toIso(0, 0), toIso(N, 0), toIso(N, 0, WALL), toIso(0, 0, WALL)]);
  const baseL = pts([toIso(0, 0), toIso(0, N), toIso(0, N, 10), toIso(0, 0, 10)]);
  const baseR = pts([toIso(0, 0), toIso(N, 0), toIso(N, 0, 10), toIso(0, 0, 10)]);
  const [ox, oy] = toIso(0, 0);
  const mat = pts([toIso(PX - 0.7, 0.6), toIso(PX + 0.7, 0.6), toIso(PX + 0.7, 6.6), toIso(PX - 0.7, 6.6)]);
  const tiles: ReactNode[] = [];
  for (let gx = 0; gx < N; gx++) for (let gy = 0; gy < N; gy++) {
    const p = tile(gx, gy);
    tiles.push(<g key={`${gx}-${gy}`}><polygon points={p} fill={ART.floor} />{(gx + gy) % 2 === 0 && <polygon points={p} fill={ART.floor2} />}</g>);
  }
  return (
    <>
      <polygon points={wallL} fill={ART.wall} /><polygon points={wallL} fill={shadeDark} />
      <polygon points={wallR} fill={ART.wall} /><polygon points={wallR} fill={shadeMid} />
      <polygon points={baseL} fill={shadeDark} /><polygon points={baseR} fill={shadeDark} />
      <line x1={ox} y1={oy - WALL} x2={ox} y2={oy} stroke={edge} strokeWidth="2" />
      {tiles}
      <polygon points={mat} fill="rgba(0,0,0,.14)" />
      <g transform={LEFT_T()}>
        <rect y="30" width="250" height="104" rx="6" fill={ART.frame} />
        <rect x="8" y="38" width="234" height="88" rx="3" fill={ART.chalk} />
        <text x="125" y="78" textAnchor="middle" fill={ART.chalkText} fontSize="18">{board[0]}</text>
        <text x="125" y="106" textAnchor="middle" fill={ART.chalkSub} fontSize="13">{board[1]}</text>
      </g>
      <g transform={RIGHT_T()}>
        <rect x="50" y="40" width="120" height="86" rx="4" fill={ART.sky} />
        <path d="M50 104 Q85 84 112 102 T170 96 V126 H50Z" fill={ART.hill} />
        <rect x="50" y="40" width="120" height="86" rx="4" fill="none" stroke={ART.trim} strokeWidth="5" />
        <line x1="110" y1="40" x2="110" y2="126" stroke={ART.trim} strokeWidth="4" />
        <rect x="290" y="38" width="84" height="132" rx="3" fill={ART.door} />
        <circle cx="362" cy="106" r="4" fill={ART.knob} />
        <text x="332" y="28" textAnchor="middle" fill={ART.paper} fontSize="14">release queue</text>
      </g>
    </>
  );
}

function OfficeDesk({ gx, gy, empty }: { gx: number; gy: number; empty: boolean }) {
  const my = gy - 0.28;              // monitor sits toward the back of the desk
  const sc = [onFront(gx - 0.28, gx + 0.28, my + 0.05, 34, 66, 0.1, 0.1), onFront(gx - 0.28, gx + 0.28, my + 0.05, 34, 66, 0.9, 0.1), onFront(gx - 0.28, gx + 0.28, my + 0.05, 34, 66, 0.9, 0.92), onFront(gx - 0.28, gx + 0.28, my + 0.05, 34, 66, 0.1, 0.92)];
  return (
    <>
      <Box gx0={gx - 0.8} gy0={gy - 0.45} gx1={gx + 0.8} gy1={gy + 0.45} z1={26} fill={ART.desk} />
      <Box gx0={gx - 0.06} gy0={my - 0.04} gx1={gx + 0.06} gy1={my + 0.04} z0={26} z1={34} fill={ART.monitor} />
      <Box gx0={gx - 0.3} gy0={my - 0.05} gx1={gx + 0.3} gy1={my + 0.05} z0={34} z1={68} fill={ART.monitor} />
      <polygon points={pts(sc as Pt[])} fill={ART.screen} opacity={empty ? 0.35 : 1} />
    </>
  );
}

function OfficeParcel({ gx, gy, kind }: { gx: number; gy: number; kind: 'beta' | 'stable' }) {
  const gx0 = gx - 0.35, gx1 = gx + 0.35, gy0 = gy - 0.28, gy1 = gy + 0.28;
  const band = kind === 'beta' ? ART.wait : ART.stable;
  return (
    <>
      <Box gx0={gx0} gy0={gy0} gx1={gx1} gy1={gy1} z1={20} fill={ART.parcel} />
      <polygon points={pts([toIso(gx - 0.07, gy0, 20), toIso(gx + 0.07, gy0, 20), toIso(gx + 0.07, gy1, 20), toIso(gx - 0.07, gy1, 20)])} fill={band} />
      <polygon points={pts([toIso(gx - 0.07, gy1, 0), toIso(gx + 0.07, gy1, 0), toIso(gx + 0.07, gy1, 20), toIso(gx - 0.07, gy1, 20)])} fill={band} />
    </>
  );
}

function OfficeWorker({ shirt }: { shirt: string }) {
  return (
    <g shapeRendering="crispEdges">
      <rect x="-6" y="-16" width="5" height="16" fill={ART.hair} />
      <rect x="1" y="-16" width="5" height="16" fill={ART.hair} />
      <rect x="-9" y="-32" width="18" height="17" fill={shirt} />
      <rect x="-9" y="-32" width="18" height="17" fill={shadeMid} />
      <rect x="-12" y="-31" width="3" height="12" fill={shirt} />
      <rect x="9" y="-31" width="3" height="12" fill={shirt} />
      <rect x="-7" y="-46" width="14" height="14" fill={ART.skin} />
      <rect x="-7" y="-46" width="14" height="5" fill={ART.hair} />
      <rect x="-7" y="-41" width="3" height="4" fill={ART.hair} />
    </g>
  );
}

function OfficeGm() {
  return (
    <>
      <ellipse cy="2" rx="17" ry="6" fill={ART.shadow} />
      <path d="M-15 0 L-10 -32 Q0 -38 10 -32 L15 0Z" fill={ART.gmRobe} />
      <path d="M-4 -32 L0 0 L4 -32Z" fill={ART.gmSash} />
      <circle cy="-42" r="10" fill={ART.skin} />
      <path d="M-13 -44 L0 -68 L13 -44Z" fill={ART.gmRobe} />
      <line x1="21" y1="-58" x2="21" y2="0" stroke={ART.gmStaff} strokeWidth="3" />
      <circle cx="21" cy="-61" r="5" fill={ART.gmOrb} />
    </>
  );
}

export const OFFICE: IsoTheme = {
  id: 'office', aria: 'Isometric office scene with desks, workers, a release queue and a walking game master',
  bg: ART.stone, Shell: OfficeShell, Desk: OfficeDesk, labelZ: 84, Parcel: OfficeParcel, Worker: OfficeWorker, Gm: OfficeGm, gmName: 'GM', extras: [],
};

// ---- DUNGEON (?v=c) ---------------------------------------------------------------------------------------------------
function Torch({ x, y }: { x: number; y: number }) {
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
  id: 'dungeon', aria: 'Isometric torch-lit dungeon hall with a quest board, war tables with scrying crystals, treasure chests behind a portcullis and a walking dungeon master',
  bg: ART.stone, css: FLAME_CSS, Shell: DungeonShell, Desk: DungeonDesk, labelZ: 94, Parcel: DungeonParcel, Worker: DungeonWorker, Gm: DungeonGm, gmName: 'DM',
  extras: dungeonExtras(),
};

// ---- CAMP (?v=d) ------------------------------------------------------------------------------------------------------
const PENNANTS = [ART.banner, ART.gmSash, ART.crystal, ART.torch, ART.menhir, ART.parcel];
const HORIZON = 168;

function Palisade() {
  const logs: { k: string; d: number; x: number; y: number }[] = [];
  for (let i = 0; i < N * 2; i++) {
    const g = i * 0.5 + 0.25;
    if (g < 7.1 || g > 9.5) { const [x, y] = toIso(g, 0); logs.push({ k: `r${i}`, d: g, x, y }); }
    const [x2, y2] = toIso(0, g); logs.push({ k: `l${i}`, d: g, x: x2, y: y2 });
  }
  // the corner post is shared; draw far to near so nearer logs cover farther ones
  logs.sort((a, b) => (a.y - b.y) || (a.x - b.x));
  return (
    <>
      {logs.map((l, i) => (
        <polygon key={l.k} points={`${l.x - 7},${l.y} ${l.x - 7},${l.y - 36} ${l.x},${l.y - 46} ${l.x + 7},${l.y - 36} ${l.x + 7},${l.y}`}
          fill={i % 2 ? ART.desk : ART.door} stroke={edge} strokeWidth="1" />
      ))}
    </>
  );
}

function CampShell({ board }: { board: [string, string]; parcelsEmpty: boolean }) {
  const tiles: ReactNode[] = [];
  for (let gx = 0; gx < N; gx++) for (let gy = 0; gy < N; gy++) {
    const path = gy === 5 || gx === 8, h = hash(gx, gy), p = tile(gx, gy);
    const [cx, cy] = toIso(gx + 0.5, gy + 0.5);
    tiles.push(
      <g key={`${gx}-${gy}`}>
        <polygon points={p} fill={path ? ART.dirt : (gx + gy) % 2 ? ART.grass : ART.grass2} />
        {path && h % 2 === 0 && <polygon points={p} fill="rgba(0,0,0,.07)" />}
        {path && h % 3 === 0 && <ellipse cx={cx + 8} cy={cy + 3} rx="4" ry="2" fill={ART.menhir} />}
        {path && h % 4 === 1 && <ellipse cx={cx - 12} cy={cy - 2} rx="3" ry="1.5" fill={ART.menhir} />}
        {!path && h % 2 === 0 && <path d={`M${cx - 14} ${cy + 4} l-2 -6 M${cx - 14} ${cy + 4} l2 -6 M${cx + 10} ${cy - 4} l-2 -6 M${cx + 10} ${cy - 4} l2 -6`} stroke={ART.leaf} strokeWidth="1.5" />}
        {!path && h === 3 && <circle cx={cx + 14} cy={cy + 5} r="2.5" fill={ART.paper} />}
        {!path && h === 8 && <circle cx={cx - 6} cy={cy - 6} r="2.5" fill={ART.gmSash} />}
      </g>,
    );
  }
  const back: [number, number, number][] = [[0.8, -0.9, 1], [2.6, -1, 1.05], [4.4, -0.85, 0.95], [6.2, -1.1, 1.1], [10.5, -0.9, 1], [-0.9, 0.8, 1], [-1, 2.6, 1.05], [-0.85, 4.4, 0.95], [-1, 6.2, 1.1], [-0.9, 8, 1]];
  back.sort((a, b) => (a[0] + a[1]) - (b[0] + b[1]));
  const [px, py] = toIso(0.4, 0.55);
  const post = [[7.18, 0], [9.42, 0]];
  const gateTop = (g: number) => toIso(g, 0.1, 118);
  const [gtx, gty] = toIso(8.3, 0, 134);
  return (
    <>
      <defs>
        <linearGradient id="camp-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={ART.dusk1} /><stop offset=".55" stopColor={ART.dusk2} /><stop offset="1" stopColor={ART.dusk3} />
        </linearGradient>
      </defs>
      <rect width={VB_W} height={HORIZON + 6} fill="url(#camp-sky)" />
      {[[80, 30], [210, 70], [330, 22], [470, 48], [590, 18], [690, 60], [880, 36], [950, 84], [140, 100]].map(([x, y]) => <circle key={`${x}`} cx={x} cy={y} r="1.6" fill={ART.paper} opacity=".8" />)}
      <circle cx="790" cy={HORIZON - 4} r="38" fill={ART.dusk3} /><circle cx="790" cy={HORIZON - 4} r="52" fill={ART.dusk3} opacity=".25" />
      <path d={`M0 ${HORIZON} L0 ${HORIZON - 34} Q120 ${HORIZON - 70} 250 ${HORIZON - 30} T520 ${HORIZON - 40} T780 ${HORIZON - 26} T1000 ${HORIZON - 44} V${HORIZON}Z`} fill={ART.leaf} />
      <path d={`M0 ${HORIZON} L0 ${HORIZON - 34} Q120 ${HORIZON - 70} 250 ${HORIZON - 30} T520 ${HORIZON - 40} T780 ${HORIZON - 26} T1000 ${HORIZON - 44} V${HORIZON}Z`} fill="rgba(0,0,0,.35)" />
      {Array.from({ length: 18 }, (_, i) => <g key={i} transform={`translate(${i * 58 + 20} ${HORIZON - 12 - (i % 3) * 4})`}><Pine s={0.38} dark /></g>)}
      <rect y={HORIZON} width={VB_W} height={VB_H - HORIZON} fill={ART.grass2} /><rect y={HORIZON} width={VB_W} height={VB_H - HORIZON} fill="rgba(0,0,0,.32)" />
      {back.map(([gx, gy, s]) => { const [x, y] = toIso(gx, gy); return <g key={`${gx}${gy}`} transform={`translate(${x} ${y})`}><ellipse cy="2" rx="24" ry="8" fill={ART.shadow} /><Pine s={s} /></g>; })}
      {tiles}
      <Palisade />
      {/* gate: two posts, a crossbeam and a banner; the release queue's road runs through it */}
      {post.map(([g]) => <Box key={g} gx0={g - 0.12} gx1={g + 0.12} gy0={-0.12} gy1={0.12} z1={116} fill={ART.door} />)}
      <Box gx0={7.1} gx1={9.5} gy0={-0.1} gy1={0.1} z0={100} z1={116} fill={ART.desk} />
      <polygon points={pts([toIso(7.9, 0.14, 98), toIso(8.7, 0.14, 98), toIso(8.7, 0.14, 44), toIso(8.3, 0.14, 56), toIso(7.9, 0.14, 44)])} fill={ART.banner} stroke={edge} />
      <circle cx={toIso(8.3, 0.14, 78)[0]} cy={toIso(8.3, 0.14, 78)[1]} r="6" fill={ART.gmSash} />
      <circle cx={gateTop(7.18)[0]} cy={gateTop(7.18)[1] + 14} r="14" fill={ART.torch} opacity=".14" />
      <rect x={gtx - 56} y={gty - 15} width="112" height="22" rx="6" fill={ART.pill} />
      <text x={gtx} y={gty} textAnchor="middle" fill={ART.paper} fontSize="14">release queue</text>
      {/* notice post at the back corner, fed by the live counts */}
      <g transform={`translate(${px} ${py - 34})`}>
        <rect x="-5" y="0" width="10" height="40" fill={ART.door} />
        <rect x="-5" y="-130" width="10" height="130" fill={ART.door} stroke={edge} />
        <rect x="-112" y="-134" width="224" height="78" rx="5" fill={ART.desk} stroke={edge} strokeWidth="2" />
        <rect x="-102" y="-126" width="204" height="62" rx="2" fill={ART.parchment} />
        <text y="-100" textAnchor="middle" fill={ART.ink} fontSize="17" fontWeight="700">{board[0]}</text>
        <text y="-77" textAnchor="middle" fill={ART.ink} fontSize="13">{board[1]}</text>
        <polygon points="-5,-140 5,-140 0,-150" fill={ART.door} />
        <path d="M-5 -56 L-18 -44 M5 -56 L18 -44" stroke={ART.door} strokeWidth="4" />
      </g>
    </>
  );
}

function CampDesk({ gx, gy, empty, idx }: { gx: number; gy: number; empty: boolean; idx: number }) {
  const A = toIso(gx - 0.75, gy - 0.45, 40), B = toIso(gx + 0.75, gy - 0.45, 40), C = toIso(gx + 0.75, gy + 0.45, 40), D = toIso(gx - 0.75, gy + 0.45, 40);
  const apex = toIso(gx, gy, 86);
  const along = (p: Pt, q: Pt, t: number): Pt => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  const stripes = (p: Pt, q: Pt) => [0, 1, 2, 3].filter(i => i % 2 === 0).map(i => <polygon key={i} points={pts([apex, along(p, q, i / 4), along(p, q, (i + 1) / 4)])} fill={ART.banner} opacity=".85" />);
  const flag = PENNANTS[idx % PENNANTS.length];
  const rug = pts([toIso(gx - 0.75, gy - 0.45), toIso(gx + 0.75, gy - 0.45), toIso(gx + 0.75, gy + 0.45), toIso(gx - 0.75, gy + 0.45)]);
  return (
    <>
      <polygon points={rug} fill={ART.dirt} stroke={edge} />
      <Box gx0={gx - 0.45} gy0={gy - 0.3} gx1={gx + 0.45} gy1={gy + 0.05} z1={18} fill={ART.desk} />
      <polygon points={pts([toIso(gx - 0.3, gy - 0.2, 18), toIso(gx + 0.1, gy - 0.2, 18), toIso(gx + 0.1, gy, 18), toIso(gx - 0.3, gy, 18)])} fill={ART.parchment} />
      {[[-0.75, -0.45], [0.75, -0.45], [0.75, 0.45], [-0.75, 0.45]].map(([dx, dy]) => <Box key={`${dx}${dy}`} gx0={gx + dx - 0.05} gx1={gx + dx + 0.05} gy0={gy + dy - 0.05} gy1={gy + dy + 0.05} z1={42} fill={ART.door} />)}
      <polygon points={pts([apex, D, C])} fill={ART.paper} stroke={edge} strokeWidth="1" />
      <polygon points={pts([apex, C, B])} fill={ART.canvas} stroke={edge} strokeWidth="1" /><polygon points={pts([apex, C, B])} fill={shadeMid} />
      {stripes(D, C)}{stripes(C, B)}
      <line x1={apex[0]} y1={apex[1]} x2={apex[0]} y2={apex[1] - 26} stroke={ART.door} strokeWidth="2.5" />
      <polygon points={`${apex[0]},${apex[1] - 26} ${apex[0] + 26},${apex[1] - 19} ${apex[0]},${apex[1] - 12}`} fill={flag} stroke={edge} opacity={empty ? 0.45 : 1} />
    </>
  );
}

function CampParcel({ gx, gy, kind }: { gx: number; gy: number; kind: 'beta' | 'stable' }) {
  const band = kind === 'beta' ? ART.wait : ART.stable;
  const gy0 = gy - 0.28, gy1 = gy + 0.28;
  return (
    <>
      <Box gx0={gx - 0.35} gy0={gy0} gx1={gx + 0.35} gy1={gy1} z1={20} fill={ART.parcel} />
      <path d={`M${toIso(gx - 0.35, gy1, 7).join(' ')} L${toIso(gx + 0.35, gy1, 7).join(' ')} M${toIso(gx - 0.35, gy1, 14).join(' ')} L${toIso(gx + 0.35, gy1, 14).join(' ')}`} stroke={edge} strokeWidth="1.5" />
      <polygon points={pts([toIso(gx - 0.07, gy0, 20), toIso(gx + 0.07, gy0, 20), toIso(gx + 0.07, gy1, 20), toIso(gx - 0.07, gy1, 20)])} fill={band} />
      <polygon points={pts([toIso(gx - 0.07, gy1, 0), toIso(gx + 0.07, gy1, 0), toIso(gx + 0.07, gy1, 20), toIso(gx - 0.07, gy1, 20)])} fill={band} />
    </>
  );
}

function CampWorker({ shirt }: { shirt: string }) {
  return (
    <g shapeRendering="crispEdges">
      <rect x="-12" y="-36" width="8" height="16" fill={ART.desk} />
      <rect x="-6" y="-16" width="5" height="16" fill={ART.hair} /><rect x="1" y="-16" width="5" height="16" fill={ART.hair} />
      <rect x="-9" y="-32" width="18" height="17" fill={shirt} /><rect x="-9" y="-32" width="18" height="17" fill={shadeMid} />
      <rect x="-9" y="-22" width="18" height="3" fill={ART.door} />
      <rect x="-12" y="-31" width="3" height="12" fill={shirt} /><rect x="9" y="-31" width="3" height="12" fill={shirt} />
      <rect x="-7" y="-46" width="14" height="14" fill={ART.skin} />
      <polygon points="-9,-44 9,-44 2,-60 -2,-60" fill={ART.leaf} /><rect x="3" y="-60" width="2" height="9" fill={ART.torch} />
      <rect x="15" y="-48" width="3" height="48" fill={ART.gmStaff} />
    </g>
  );
}

function CampGm() {
  return (
    <>
      <ellipse cy="2" rx="17" ry="6" fill={ART.shadow} />
      <path d="M-15 0 L-11 -34 Q0 -40 11 -34 L15 0Z" fill={ART.gmRobe} /><path d="M-4 -34 L0 0 L4 -34Z" fill={ART.gmSash} />
      <circle cy="-42" r="10" fill={ART.skin} />
      <path d="M-8 -38 L0 -12 L8 -38Z" fill={ART.paper} />
      <ellipse cy="-48" rx="19" ry="5" fill={ART.gmRobe} /><path d="M-13 -48 L-2 -98 L13 -48Z" fill={ART.gmRobe} />
      <rect x="-13" y="-52" width="26" height="4" fill={ART.gmSash} /><circle cx="2" cy="-72" r="3" fill={ART.gmSash} />
      <line x1="22" y1="-66" x2="22" y2="0" stroke={ART.gmStaff} strokeWidth="3" />
      <circle cx="22" cy="-70" r="6" fill={ART.gmOrb} stroke={edge} />
    </>
  );
}

const campExtras = () => {
  const [fx, fy] = toIso(5.2, 5.2), [cx, cy] = toIso(0.5, 5.3);
  const wheel = (dx: number) => { const [wx, wy] = toIso(0.5 + dx, 5.3 + 0.32, 12); return (
    <g key={dx} transform={`matrix(1 0.5 0 1 ${wx} ${wy})`}>
      <circle r="12" fill="none" stroke={ART.door} strokeWidth="3.5" />
      <path d="M-12 0H12M0 -12V12M-8.5 -8.5L8.5 8.5M8.5 -8.5L-8.5 8.5" stroke={ART.desk} strokeWidth="1.5" /><circle r="2.5" fill={ART.iron} />
    </g>); };
  return [
    { key: 'campfire', d: 10.4, node: (
      <g transform={`translate(${fx} ${fy})`}>
        <Soft cx={0} cy={0} rx={130} ry={62} />
        <circle cy="-16" r="50" fill={ART.torch} opacity=".10" className="fx-glow" />
        <ellipse cy="3" rx="26" ry="10" fill={ART.shadow} />
        {Array.from({ length: 8 }, (_, i) => { const a = i / 8 * Math.PI * 2; return <ellipse key={i} cx={Math.cos(a) * 24} cy={Math.sin(a) * 10 - 2} rx="6" ry="4" fill={ART.menhir} stroke={edge} />; })}
        <rect x="-18" y="-8" width="36" height="6" rx="3" fill={ART.door} transform="rotate(-14)" /><rect x="-18" y="-8" width="36" height="6" rx="3" fill={ART.desk} transform="rotate(14)" />
        <g transform="translate(0 -4)"><Flame s={1.2} /></g>
      </g>) },
    { key: 'cart', d: 5.8, node: (
      <g>
        <ellipse cx={cx} cy={cy + 6} rx="48" ry="16" fill={ART.shadow} />
        <path d={`M${toIso(0, 5.3, 8).join(' ')} L${toIso(-0.8, 5.3, 2).join(' ')}`} stroke={ART.door} strokeWidth="4" />
        <Box gx0={0} gy0={5.0} gx1={1.0} gy1={5.6} z0={10} z1={22} fill={ART.desk} />
        {[0.2, 0.5, 0.8].map((u, i) => { const [sx, sy] = toIso(u, 5.3, 26); return <ellipse key={i} cx={sx} cy={sy} rx="9" ry="7" fill={i % 2 ? ART.parcel : ART.canvas} stroke={edge} />; })}
        {wheel(-0.35)}{wheel(0.35)}
      </g>) },
  ];
};

export const CAMP: IsoTheme = {
  id: 'camp', aria: 'Isometric open-air camp at dusk with a notice post, pavilions with pennants, supply crates at a gate and a wandering wizard',
  bg: ART.dusk1, css: FLAME_CSS, Shell: CampShell, Desk: CampDesk, labelZ: 126, Parcel: CampParcel, Worker: CampWorker, Gm: CampGm, gmName: 'Wizard',
  extras: campExtras(),
};

export const ISO_THEMES = { office: OFFICE, dungeon: DUNGEON, camp: CAMP } as const;
