// /tribunal isometric scene, drawn as a torch-lit dungeon hall (the guild lead's pick, 2026-12-17): flagstones, banners, a
// quest board, war tables with scrying crystals, and the release chest (drawn in the lair, TribunalRoom.tsx). It is an IsoTheme
// (isoKit.tsx) so the scene (OfficeSceneIso.tsx), which owns sorting, selection and panels, never changes with the art.
// All original drawing (generic fantasy motifs). Colours come from officeArt.ts, never as hex here.
import { ART } from './officeArt';
import { N, WALL, LEFT_T, RIGHT_T, leftWall, rightWall, pts, toIso, edge, type IsoTheme } from './isoKit';
import { CLASSES, Figure, PaintedFloor, PaintedTorch, PaintedWall, Prop, classFigure, facingOf } from './paintedKit';

export const FLAME_CSS = `@media (prefers-reduced-motion: no-preference){.fx-flame{transform-box:fill-box;transform-origin:50% 100%;animation:fx-flick 1.3s ease-in-out infinite alternate}
.fx-flame.b{animation-duration:1.8s;animation-delay:-.7s}.fx-glow{animation:fx-glow 2.1s ease-in-out infinite alternate}}
@keyframes fx-flick{0%{transform:scale(1,1)}40%{transform:scale(.9,1.12)}100%{transform:scale(1.06,.94)}}
@keyframes fx-glow{from{opacity:.55}to{opacity:1}}`;


/** A flame drawn with its base at (0,0), about 36 px tall. */
function Flame({ s = 1, b = false }: { s?: number; b?: boolean }) {
  return (
    <g transform={`scale(${s})`}>
      <path className={`fx-flame${b ? ' b' : ''}`} d="M0 -36 Q10 -22 6 -10 Q0 -3 -6 -10 Q-10 -22 0 -36Z" fill={ART.torch} />
      <path className={`fx-flame${b ? '' : ' b'}`} d="M0 -22 Q5 -14 3 -7 Q0 -3 -3 -7 Q-5 -14 0 -22Z" fill={ART.gmSash} />
    </g>
  );
}

const Soft = ({ cx, cy, rx, ry }: { cx: number; cy: number; rx: number; ry: number }) => <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill={ART.glow} />;

// Painted torch (paintedKit.tsx) with the old soft glow behind it; (x, y) is where the bracket meets the wall.
export function Torch({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <circle cy="-24" r="22" className="fx-glow" fill={ART.torch} opacity=".12" />
      <PaintedTorch x={0} y={14} />
    </g>
  );
}

function Banner({ x, len = 104 }: { x: number; len?: number }) {
  const h = len * 0.95, w = h * (144 / 222);
  return <image href="/tribunal/banner.webp" x={x - 6} y={-4} width={w} height={h} preserveAspectRatio="none" />;
}

function DungeonShell({ board }: { board: [string, string]; parcelsEmpty: boolean }) {
  // glow pools on the floor under each wall torch
  const pools = [leftWall(290, WALL), rightWall(40, WALL), rightWall(205, WALL)].map((p, i) => <Soft key={i} cx={p[0] + (i ? -30 : 30)} cy={p[1] + 16} rx={120} ry={56} />);
  // Painted floor and back walls (paintedKit.tsx, option C); the board, banners and torches below are drawn over the walls.
  const at = (cx: number, cy: number, z = 0) => toIso(cx, cy, z);
  return (
    <>
      <PaintedFloor id="hall" at={at} w={N} h={N} />
      <PaintedWall side="left" at={at} len={N} height={WALL} />
      <PaintedWall side="right" at={at} len={N} height={WALL} />
      <polygon points={pts([toIso(0, 0), toIso(0, N), toIso(0, N, WALL), toIso(0, 0, WALL)])} fill="rgba(0,0,0,.12)" pointerEvents="none" />
      <ellipse cx={toIso(5, 5)[0]} cy={toIso(5, 5)[1]} rx="190" ry="95" fill="none" stroke={ART.torch} strokeWidth="2" strokeDasharray="10 8" opacity=".16" />
      {pools}
      {/* left wall: the quest board, fed by the live counts */}
      <g transform={LEFT_T()}>
        <Banner x={-52} len={96} />
        <text x="125" y="22" textAnchor="middle" fill={ART.paper} fontSize="14">quest board</text>
        <rect y="30" width="250" height="104" rx="5" fill={ART.frame} stroke={ART.iron} strokeWidth="3" />
        <rect x="8" y="38" width="234" height="88" fill={ART.door} />
        <rect x="18" y="46" width="214" height="72" rx="2" fill={ART.parchment} />
        {/* Squeezed to the parchment's width when long: the board text is live and its length varies. */}
        <text x="125" y="78" textAnchor="middle" fill={ART.ink} fontSize="16" fontWeight="700"
          {...(board[0].length * 9.8 > 196 ? { textLength: 196, lengthAdjust: 'spacingAndGlyphs' } : {})}>{board[0]}</text>
        <text x="125" y="102" textAnchor="middle" fill={ART.ink} fontSize="12"
          {...(board[1].length * 7.4 > 196 ? { textLength: 196, lengthAdjust: 'spacingAndGlyphs' } : {})}>{board[1]}</text>
        {[[22, 50], [228, 50], [22, 114], [228, 114]].map(([nx, ny]) => <circle key={`${nx}${ny}`} cx={nx} cy={ny} r="3" fill={ART.iron} />)}
        <Torch x={300} y={62} />
      </g>
      {/* right wall: torches and banners. The release queue is no longer here: it waits in the lair, after the Tribunal. */}
      <g transform={RIGHT_T()}>
        <Torch x={40} y={64} />
        <Banner x={96} />
        <Torch x={205} y={64} />
        <Banner x={290} />
      </g>
    </>
  );
}

// A desk is the painted war table (paintedKit.tsx) with its scrying crystal above it, dimmed when nobody works there.
function DungeonDesk({ gx, gy, empty }: { gx: number; gy: number; empty: boolean }) {
  const [fx, fy] = toIso(gx, gy + 0.45);
  const [cx, cy] = toIso(gx + 0.5, gy - 0.2, 36);
  return (
    <>
      {/* mirrored: the painted table's long side runs down-left; the desks stand in rows along the hall (the guild lead,
          2026-12-18: "the tables are turned the wrong way") */}
      <g transform={`translate(${fx} ${fy}) scale(-1 1)`}><Prop name="table" x={0} y={0} w={150} /></g>
      <g transform={`translate(${cx} ${cy})`} opacity={empty ? 0.35 : 1}>
        <circle cy="-26" r="19" fill={ART.crystal} opacity=".14" className="fx-glow" />
        <polygon points="0,-46 12,-27 0,-7 -12,-27" fill={ART.crystal} stroke={edge} />
        <polygon points="0,-46 0,-7 -12,-27" fill="rgba(255,255,255,.3)" />
      </g>
    </>
  );
}

// A release in the queue is a painted chest: closed while it is a beta waiting for its cut, open (gold inside) once stable.
function DungeonParcel({ gx, gy, kind }: { gx: number; gy: number; kind: 'beta' | 'stable' }) {
  const [x, y] = toIso(gx, gy + 0.3);
  return <Prop name={kind === 'beta' ? 'chest' : 'chestOpen'} x={x} y={y} w={kind === 'beta' ? 50 : 52} />;
}

// A worker is one of the painted class figures, picked by its place on the floor so the same report keeps its class.
// Each faces one of six ways, front, back or side, left or right (the guild lead, 2026-12-17: "We need to get each one in
// different angles").
function DungeonWorker({ idx = 0 }: { shirt: string; idx?: number }) {
  return <Figure name={classFigure(CLASSES[(idx * 3) % CLASSES.length], idx)} h={56} {...facingOf(idx)} />;
}

function DungeonGm() {
  return (
    <>
      <ellipse cy="2" rx="17" ry="6" fill={ART.shadow} />
      <circle cx="-14" cy="-26" r="22" fill={ART.torch} opacity=".14" />
      <Figure name="gm" h={64} />
    </>
  );
}


const dungeonExtras = () => {
  const [bx, by] = toIso(5.2, 5.2);
  const b1 = toIso(0.55, 0.75), b2 = toIso(1.1, 0.5);
  return [
    { key: 'brazier', d: 10.4, node: (
      <g>
        <Soft cx={bx} cy={by + 4} rx={110} ry={54} />
        <ellipse cx={bx} cy={by + 3} rx="18" ry="6" fill={ART.shadow} />
        <Prop name="brazier" x={bx} y={by + 2} w={46} />
      </g>) },
    { key: 'barrel1', d: 1.3, node: <Prop name="barrel" x={b1[0]} y={b1[1] + 2} w={26} /> },
    { key: 'barrel2', d: 1.6, node: <Prop name="barrel" x={b2[0]} y={b2[1] + 2} w={22} /> },
  ];
};

export const DUNGEON: IsoTheme = {
  id: 'dungeon', aria: 'Isometric torch-lit dungeon hall with a quest board, war tables with scrying crystals and a walking dungeon master; up in the top right the Tribunal room with six judges on stone thrones; down at the bottom right the lair, where the release queue waits as chests and each release is fought as a boss; and at the bottom left the victors\' hall, where each shipped release\'s changes stand together',
  bg: ART.stone, css: FLAME_CSS, Shell: DungeonShell, Desk: DungeonDesk, labelZ: 94, Parcel: DungeonParcel, Worker: DungeonWorker, Gm: DungeonGm, gmName: 'DM',
  extras: dungeonExtras(),
};
