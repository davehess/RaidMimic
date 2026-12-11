// Water and lava areas for the 3D replay, decoded from EQEmu's public water maps.
//
// Source: https://github.com/EQEmu/maps (water/<zone>.wtr), GPLv2-or-later; what this produces is DERIVED from
// those files and carries the same licence. Plain geometry only: no textures, no client art. The pure parts, with no
// React, no three.js and no Node modules, so the website, the Mimic page and the tests share one decoder. Both hosts
// hand the raw .wtr bytes to the page and the page decodes (one copy of the rules instead of a port in the agent).
//
// FILE (little endian): "EQEMUWATER" (10 bytes), u32 version, then for version 1 a u32 node count and `count` nodes
// of 36 bytes: i32 node_number, f32 normal[3], f32 split_distance, i32 region, i32 special, i32 left, i32 right.
// Version 2 is a different layout (regions with boxes); it is not read, and decodeWater answers null for it.
//
// TRAVERSAL, checked 2026-12-11 against EQEmu/Server zone/water_map_v1.cpp (and zone/water_map.cpp for the header):
//   * `ReturnRegionType(location)` calls `BSPReturnRegionType(1, glm::vec3(location.y, location.x, location.z))`:
//     the tree is walked in the space (y, x, z) of the SERVER-frame position, so x and y are SWAPPED. That server frame
//     is the one the collision mesh, the spawn table and a decoded raider are in (lib/zoneMesh.ts).
//   * Node numbers are 1-based and the root is node 1: `BSP_Root[node_number - 1]`. The file's own node_number field
//     counts from 0 and is never read, so it is ignored here too. left and right are 1-based the same way.
//   * A node with left == 0 and right == 0 is a leaf, and its `special` is the region type.
//   * Otherwise distance = dot(normal, p) + split_distance. distance > 0 goes LEFT, distance < 0 goes RIGHT, and
//     distance == 0 is "normal" (not liquid). A missing child (index 0) on the chosen side is also "normal".
//
// REGION TYPES (water_map.h WaterRegionType): 0 normal, 1 water, 2 lava, 3 zone line, 4 PvP, 5 slime, 6 ice, 7 v-water.
// Only 1, 2, 5, 6 and 7 are drawn.
//
// CELLS. A leaf is a convex region: the intersection of the half-spaces on its root-to-leaf path. Each liquid leaf is
// built by clipping the zone's bounding box with those half-spaces, then only its UP-FACING faces whose far side is NOT
// the same liquid are kept: the surface. (Whole cells would stack hundreds of sheets inside a zone that is mostly
// water, which reads as fog.) A cell the box cuts off completely, or that clips to a sliver, is dropped.
//
// CAPS: bytes, nodes, liquid cells and output triangles are all capped; a cap that bites sets `truncated`.

export const WTR_MAGIC = 'EQEMUWATER';
export const WTR_HEADER_BYTES = 18;     // magic 10 + version 4 + count 4
export const WTR_NODE_BYTES = 36;
export const MAX_WTR_BYTES = 8 * 1024 * 1024;
export const MAX_WTR_NODES = 200_000;
export const MAX_WATER_CELLS = 6000;    // liquid leaves clipped
export const MAX_WATER_TRIS = 40_000;   // triangles in the answer (36 bytes each in memory)

export const REGION_NORMAL = 0;
export const REGION_WATER = 1;
export const REGION_LAVA = 2;
export const REGION_SLIME = 5;
export const REGION_ICE = 6;
export const REGION_VWATER = 7;
const LIQUID = new Set([REGION_WATER, REGION_LAVA, REGION_SLIME, REGION_ICE, REGION_VWATER]);
export const isLiquid = (region: number) => LIQUID.has(region);

export type WaterTree = {
  n: number;
  nx: Float32Array; ny: Float32Array; nz: Float32Array; d: Float32Array;
  special: Int32Array; left: Int32Array; right: Int32Array;   // left/right as in the file: 1-based, 0 = none
};

/** Parse a version-1 water map. null: not a water map, another version, or truncated. */
export function parseWaterTree(buf: ArrayBuffer | Uint8Array): WaterTree | null {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (u8.length < WTR_HEADER_BYTES || u8.length > MAX_WTR_BYTES) return null;
  for (let i = 0; i < WTR_MAGIC.length; i++) if (u8[i] !== WTR_MAGIC.charCodeAt(i)) return null;
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (dv.getUint32(10, true) !== 1) return null;
  const n = dv.getUint32(14, true);
  if (n < 1 || n > MAX_WTR_NODES || WTR_HEADER_BYTES + n * WTR_NODE_BYTES > u8.length) return null;
  const t: WaterTree = {
    n, nx: new Float32Array(n), ny: new Float32Array(n), nz: new Float32Array(n), d: new Float32Array(n),
    special: new Int32Array(n), left: new Int32Array(n), right: new Int32Array(n),
  };
  for (let i = 0; i < n; i++) {
    const o = WTR_HEADER_BYTES + i * WTR_NODE_BYTES;   // +0 node_number: unused
    t.nx[i] = dv.getFloat32(o + 4, true); t.ny[i] = dv.getFloat32(o + 8, true); t.nz[i] = dv.getFloat32(o + 12, true);
    t.d[i] = dv.getFloat32(o + 16, true);
    t.special[i] = dv.getInt32(o + 24, true);   // +20 region: unused by the server
    t.left[i] = dv.getInt32(o + 28, true); t.right[i] = dv.getInt32(o + 32, true);
  }
  return t;
}

/** The region type at a SERVER-frame position, exactly as the server answers it (x and y swapped inside). */
export function regionAt(t: WaterTree, x: number, y: number, z: number): number {
  return regionInSpace(t, y, x, z);
}

// p is already in the tree's own space (the server's (y, x, z)).
function regionInSpace(t: WaterTree, px: number, py: number, pz: number): number {
  let node = 1;
  for (let guard = 0; guard <= t.n; guard++) {
    if (node < 1 || node > t.n) return REGION_NORMAL;
    const i = node - 1;
    if (t.left[i] === 0 && t.right[i] === 0) return t.special[i];
    const dist = px * t.nx[i] + py * t.ny[i] + pz * t.nz[i] + t.d[i];
    if (dist === 0) return REGION_NORMAL;
    const next = dist > 0 ? t.left[i] : t.right[i];
    if (next === 0) return REGION_NORMAL;
    node = next;
  }
  return REGION_NORMAL;   // a cycle in a corrupt file
}

type Pt = [number, number, number];
type Face = Pt[];
const EPS = 1e-3;

// Clip a convex polyhedron (a list of convex faces) to the half-space sign * (n.p + d) >= 0.
function clipSolid(faces: Face[], n: Pt, d: number, sign: 1 | -1): Face[] | null {
  const f = (p: Pt) => sign * (n[0] * p[0] + n[1] * p[1] + n[2] * p[2] + d);
  const out: Face[] = [];
  const onPlane: Pt[] = [];
  let coplanar = false, cut = false;
  for (const face of faces) {
    const poly: Face = [];
    let allOn = true;
    for (let i = 0; i < face.length; i++) {
      const a = face[i], b = face[(i + 1) % face.length];
      const fa = f(a), fb = f(b);
      if (Math.abs(fa) > EPS) allOn = false;
      if (fa >= -EPS) { poly.push(a); if (Math.abs(fa) <= EPS) onPlane.push(a); }
      if ((fa > EPS && fb < -EPS) || (fa < -EPS && fb > EPS)) {
        const k = fa / (fa - fb);
        const q: Pt = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
        poly.push(q); onPlane.push(q); cut = true;
      }
    }
    if (allOn) coplanar = true;
    if (poly.length >= 3) out.push(poly);
  }
  if (out.length < 4) return null;
  if (cut && !coplanar) {
    // The cap: the points the plane touched, ordered around their centre in the plane.
    const uniq: Pt[] = [];
    for (const p of onPlane) if (!uniq.some(q => Math.abs(q[0] - p[0]) + Math.abs(q[1] - p[1]) + Math.abs(q[2] - p[2]) < EPS)) uniq.push(p);
    if (uniq.length >= 3) {
      const c: Pt = [0, 0, 0];
      for (const p of uniq) { c[0] += p[0]; c[1] += p[1]; c[2] += p[2]; }
      c[0] /= uniq.length; c[1] /= uniq.length; c[2] /= uniq.length;
      // An in-plane basis: u is any direction not parallel to the normal.
      const a: Pt = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
      let u: Pt = [n[1] * a[2] - n[2] * a[1], n[2] * a[0] - n[0] * a[2], n[0] * a[1] - n[1] * a[0]];
      const ul = Math.hypot(u[0], u[1], u[2]) || 1;
      u = [u[0] / ul, u[1] / ul, u[2] / ul];
      const v: Pt = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
      const ang = (p: Pt) => {
        const r: Pt = [p[0] - c[0], p[1] - c[1], p[2] - c[2]];
        return Math.atan2(r[0] * v[0] + r[1] * v[1] + r[2] * v[2], r[0] * u[0] + r[1] * u[1] + r[2] * u[2]);
      };
      uniq.sort((p, q) => ang(p) - ang(q));
      out.push(uniq);
    }
  }
  return out;
}

function boxFaces(lo: Pt, hi: Pt): Face[] {
  const [x0, y0, z0] = lo, [x1, y1, z1] = hi;
  return [
    [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]],
    [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]],
    [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]],
    [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]],
    [[x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1]],
    [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]],
  ];
}

export type WaterBounds = { min: [number, number, number]; max: [number, number, number] };
export type WaterGeometry = {
  tris: number;
  pos: Float32Array;      // 9 numbers a triangle, SERVER frame (the same as the wall mesh)
  kind: Uint8Array;       // the region type of each triangle's cell
  leaves: number;         // leaves in the tree
  liquidLeaves: number;   // leaves whose region is drawn
  cells: number;          // liquid leaves that survived the clip
  kinds: number[];        // distinct region types drawn, ascending
  truncated: boolean;     // a cap bit: the picture is partial
};
export type DecodeOptions = { maxCells?: number; maxTris?: number };

/**
 * The water surfaces inside a SERVER-frame box (the wall mesh's bounds). null for a file that is not a readable v1 map.
 * An empty result (tris 0) is a zone with no liquid, or none inside the box.
 */
export function decodeWater(buf: ArrayBuffer | Uint8Array | WaterTree, bounds: WaterBounds, opt: DecodeOptions = {}): WaterGeometry | null {
  const t = buf instanceof Uint8Array || buf instanceof ArrayBuffer ? parseWaterTree(buf) : buf;
  if (!t) return null;
  const maxCells = opt.maxCells ?? MAX_WATER_CELLS, maxTris = opt.maxTris ?? MAX_WATER_TRIS;
  const n = t.n;
  const isLeaf = (i: number) => t.left[i] === 0 && t.right[i] === 0;
  const child = (c: number) => (c >= 1 && c <= n ? c - 1 : -1);

  // Which subtrees hold any drawn liquid: a preorder from the root, then one reverse pass.
  const order: number[] = [];
  const seen = new Uint8Array(n);
  const stack = [0];
  while (stack.length) {
    const i = stack.pop() as number;
    if (seen[i]) continue;   // a corrupt file may point twice at one node
    seen[i] = 1; order.push(i);
    if (!isLeaf(i)) { const l = child(t.left[i]), r = child(t.right[i]); if (l >= 0) stack.push(l); if (r >= 0) stack.push(r); }
  }
  const has = new Uint8Array(n);
  let leaves = 0, liquidLeaves = 0;
  for (let k = order.length - 1; k >= 0; k--) {
    const i = order[k];
    if (isLeaf(i)) { leaves++; if (isLiquid(t.special[i])) { has[i] = 1; liquidLeaves++; } }
    else { const l = child(t.left[i]), r = child(t.right[i]); has[i] = (l >= 0 && has[l]) || (r >= 0 && has[r]) ? 1 : 0; }
  }

  const pos: number[] = [];
  const kind: number[] = [];
  const kindSet = new Set<number>();
  let cells = 0, truncated = false, visited = 0;
  // The tree's space is the server's (y, x, z): the box is swapped to match, the answer swapped back.
  const box = boxFaces([bounds.min[1], bounds.min[0], bounds.min[2]], [bounds.max[1], bounds.max[0], bounds.max[2]]);

  const work: Array<{ i: number; solid: Face[] }> = has[0] ? [{ i: 0, solid: box }] : [];
  while (work.length) {
    const { i, solid } = work.pop() as { i: number; solid: Face[] };
    if (isLeaf(i)) {
      if (visited++ >= maxCells) { truncated = true; break; }
      const region = t.special[i];
      const before = pos.length / 9;
      surfaceFaces(t, solid, region, pos);
      const added = pos.length / 9 - before;
      if (added) { cells++; for (let k = 0; k < added; k++) kind.push(region); kindSet.add(region); }
      if (pos.length / 9 >= maxTris) { truncated = true; break; }
      continue;
    }
    const nrm: Pt = [t.nx[i], t.ny[i], t.nz[i]];
    const sides: Array<[number, 1 | -1]> = [[child(t.left[i]), 1], [child(t.right[i]), -1]];
    for (const [c, sign] of sides) {
      if (c < 0 || !has[c]) continue;
      const clipped = clipSolid(solid, nrm, t.d[i], sign);
      if (clipped) work.push({ i: c, solid: clipped });
    }
  }
  let tris = pos.length / 9;
  if (tris > maxTris) { tris = maxTris; truncated = true; }
  return {
    tris, pos: new Float32Array(pos.slice(0, tris * 9)), kind: Uint8Array.from(kind.slice(0, tris)),
    leaves, liquidLeaves, cells, kinds: [...kindSet].sort((a, b) => a - b), truncated,
  };
}

// The up-facing, exposed faces of one convex cell, fanned into triangles, written back in the server frame.
function surfaceFaces(t: WaterTree, solid: Face[], region: number, out: number[]) {
  const c: Pt = [0, 0, 0];
  let m = 0;
  for (const f of solid) for (const p of f) { c[0] += p[0]; c[1] += p[1]; c[2] += p[2]; m++; }
  if (!m) return;
  c[0] /= m; c[1] /= m; c[2] /= m;
  for (const f of solid) {
    // Newell's normal, then turned to point away from the cell's middle.
    let nx = 0, ny = 0, nz = 0;
    for (let i = 0; i < f.length; i++) {
      const a = f[i], b = f[(i + 1) % f.length];
      nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]);
    }
    const len = Math.hypot(nx, ny, nz);
    if (len < 1) continue;   // a sliver under about a square unit
    const fc: Pt = [0, 0, 0];
    for (const p of f) { fc[0] += p[0]; fc[1] += p[1]; fc[2] += p[2]; }
    fc[0] /= f.length; fc[1] /= f.length; fc[2] /= f.length;
    const s = (fc[0] - c[0]) * nx + (fc[1] - c[1]) * ny + (fc[2] - c[2]) * nz < 0 ? -1 : 1;
    nx = (s * nx) / len; ny = (s * ny) / len; nz = (s * nz) / len;
    if (nz < 0.5) continue;   // a wall or an underside
    // The far side of this face: if it is the same liquid, the face is inside the water and not a surface.
    if (regionInSpace(t, fc[0] + nx * 0.5, fc[1] + ny * 0.5, fc[2] + nz * 0.5) === region) continue;
    for (let i = 1; i + 1 < f.length; i++) {
      for (const p of [f[0], f[i], f[i + 1]]) out.push(p[1], p[0], p[2]);   // back to the server frame
    }
  }
}
