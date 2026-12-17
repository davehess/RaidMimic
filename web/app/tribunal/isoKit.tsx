// /office isometric scenes: the projection and the small drawing helpers every theme shares.
// Everything lives on a 10 x 10 floor grid and goes through ONE helper, toIso(gx, gy, z). A theme (officeThemes.tsx)
// supplies what is drawn; the depth sorting, GM walk, selection and panel stay in OfficeSceneIso.tsx.
import type { ComponentType, ReactNode } from 'react';

export const TW = 40, TH = 20;        // half tile: 2:1 diamonds, 80 x 40 px
export const OX = 500, OY = 210;      // screen position of the grid's back corner (gx 0, gy 0)
export const N = 10;                  // floor is N x N tiles
export const WALL = 170;              // wall height in px
// The Tribunal room sits above the hall's right wall (y < 0), the release lair below its right edge (y > 610), and the painted
// stair tower (TribunalRoom.tsx) stands to the right of all three, so the view is wider than the hall's 1000.
export const VB_X = 40, VB_W = 1400, VB_Y = -220, VB_H = 1120;
export const PX = 8.6;                // the release queue's column (gx)

export type Pt = [number, number];
export const toIso = (gx: number, gy: number, z = 0): Pt => [OX + (gx - gy) * TW, OY + (gx + gy) * TH - z];
export const pts = (a: Pt[]) => a.map(p => `${p[0]},${p[1]}`).join(' ');
export const shadeDark = 'rgba(0,0,0,.28)';
export const shadeMid = 'rgba(0,0,0,.12)';
export const lift = 'rgba(255,255,255,.18)';
export const edge = 'rgba(0,0,0,.22)';

// Flat plan (x 0..1000, y 200..600) -> grid cell.
export const deskGrid = (d: { x: number; y: number }) => ({ gx: d.x / 100, gy: (d.y - 200) / 40 });

// Screen position of a point on the two back walls: left wall (local x runs toward the back corner) and right wall.
export const leftWall = (x: number, y: number): Pt => { const [bx, by] = toIso(0, 8.5, WALL); return [bx + x, by - 0.5 * x + y]; };
export const rightWall = (x: number, y: number): Pt => { const [rx, ry] = toIso(0, 0, WALL); return [rx + x, ry + 0.5 * x + y]; };
export const LEFT_T = () => { const [bx, by] = toIso(0, 8.5, WALL); return `matrix(1 -0.5 0 1 ${bx} ${by})`; };
export const RIGHT_T = () => { const [rx, ry] = toIso(0, 0, WALL); return `matrix(1 0.5 0 1 ${rx} ${ry})`; };

// A box on the floor: lit top, plain front (the gy+ face) and dark side (the gx+ face), three tones of one colour.
export function Box({ gx0, gy0, gx1, gy1, z0 = 0, z1, fill }: { gx0: number; gy0: number; gx1: number; gy1: number; z0?: number; z1: number; fill: string }) {
  const top = pts([toIso(gx0, gy0, z1), toIso(gx1, gy0, z1), toIso(gx1, gy1, z1), toIso(gx0, gy1, z1)]);
  const front = pts([toIso(gx0, gy1, z0), toIso(gx1, gy1, z0), toIso(gx1, gy1, z1), toIso(gx0, gy1, z1)]);
  const side = pts([toIso(gx1, gy0, z0), toIso(gx1, gy1, z0), toIso(gx1, gy1, z1), toIso(gx1, gy0, z1)]);
  return (
    <g stroke={edge} strokeWidth="1" strokeLinejoin="round">
      <polygon points={front} fill={fill} />
      <polygon points={side} fill={fill} /><polygon points={side} fill={shadeDark} />
      <polygon points={top} fill={fill} /><polygon points={top} fill={lift} />
    </g>
  );
}

// A point on a box's front face, u across (0..1) and v up (0..1).
export const onFront = (gx0: number, gx1: number, gy: number, z0: number, z1: number, u: number, v: number): Pt =>
  toIso(gx0 + (gx1 - gx0) * u, gy, z0 + (z1 - z0) * v);

/** A prop that is drawn in depth order with the desks, workers and parcels. */
export type Extra = { key: string; d: number; node: ReactNode };

/** What a theme supplies. The scene owns sorting, the GM's walk, selection, labels and the panels. */
export type IsoTheme = {
  id: 'dungeon';
  aria: string;
  /** Page-side box colour and the svg's base fill. */
  bg: string;
  /** Extra CSS for the theme's animation (must switch itself off under prefers-reduced-motion). */
  css?: string;
  /** Everything behind the depth-sorted layer: sky or walls, floor, the board, the release queue's gate. */
  Shell: ComponentType<{ board: [string, string]; parcelsEmpty: boolean }>;
  /** The prop for one desk (no label). idx is the desk's position in DESKS. */
  Desk: ComponentType<{ gx: number; gy: number; empty: boolean; idx: number }>;
  /** Height above the desk's floor point where its name label sits. */
  labelZ: number;
  /** The prop for one release; the scene draws the tag text. */
  Parcel: ComponentType<{ gx: number; gy: number; kind: 'beta' | 'stable'; idx: number }>;
  /** A worker, drawn with its feet at (0,0), about 50 px tall; shirt is its cloth colour. */
  Worker: ComponentType<{ shirt: string; idx?: number }>;
  /** The GM, feet at (0,0). */
  Gm: ComponentType;
  gmName: string;
  /** Free-standing props (brazier, barrels...) sorted in with everything else. */
  extras: Extra[];
};
