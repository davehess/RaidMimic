// test/replay-water.test.js — water and lava areas in the 3D replay (web/lib/waterMap.ts decodes EQEmu's water/<zone>.wtr).
//
// The risks pinned here: the traversal convention (the tree is walked in the server's (y, x, z) space, which side is left,
// 1-based child numbers), that a leaf becomes the right convex cell, that only the exposed up-facing surface is drawn, and that
// every cap really cuts. The tree is built by hand so each assertion can be worked out on paper; the real powater.wtr and
// potranquility.wtr were checked once against their base meshes (numbers in the commit), not committed (110 KB and 1.1 MB).
//
// Convention source: EQEmu/Server zone/water_map_v1.cpp, WaterMapV1::ReturnRegionType and BSPReturnRegionType.
//
// Run: npx vitest run test/replay-water.test.js

import { describe, it, expect } from 'vitest';
import {
  parseWaterTree, regionAt, decodeWater, MAX_WTR_NODES, WTR_HEADER_BYTES, WTR_NODE_BYTES,
} from '../web/lib/waterMap.ts';
import { stripJs, readSource, ROOT } from './_source-slice.js';
import path from 'node:path';

// nodes: [{ n: [nx, ny, nz], d, left, right, special }] — node numbers are 1-based, children 1-based, 0 = none; a leaf has left = right = 0.
function wtr(nodes, version = 1) {
  const b = Buffer.alloc(WTR_HEADER_BYTES + nodes.length * WTR_NODE_BYTES);
  b.write('EQEMUWATER', 0, 'latin1');
  b.writeUInt32LE(version, 10);
  b.writeUInt32LE(nodes.length, 14);
  nodes.forEach((x, i) => {
    const o = WTR_HEADER_BYTES + i * WTR_NODE_BYTES;
    b.writeInt32LE(i, o);                                   // node_number: counts from 0 in real files and is ignored
    (x.n || [0, 0, 0]).forEach((v, k) => b.writeFloatLE(v, o + 4 + 4 * k));
    b.writeFloatLE(x.d || 0, o + 16);
    b.writeInt32LE(0, o + 20);
    b.writeInt32LE(x.special || 0, o + 24);
    b.writeInt32LE(x.left || 0, o + 28);
    b.writeInt32LE(x.right || 0, o + 32);
  });
  return b;
}
const leaf = (special) => ({ special });

// Root: z - 10 (tree z is server z). Above z = 10 is normal. Below it, the tree's x is the SERVER's y:
// server y > 0 is water, server y < 0 is lava.
const TREE = [
  { n: [0, 0, 1], d: -10, left: 2, right: 3 },   // 1
  leaf(0),                                         // 2: above the surface
  { n: [1, 0, 0], d: 0, left: 4, right: 5 },      // 3: tree-x = server y
  leaf(1),                                         // 4: water
  leaf(2),                                         // 5: lava
];
const BOX = { min: [-100, -100, -50], max: [100, 100, 50] };
const bounds = (pos) => {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], pos[i + k]); hi[k] = Math.max(hi[k], pos[i + k]); }
  return { lo, hi };
};

describe('traversal convention (water_map_v1.cpp)', () => {
  const t = parseWaterTree(wtr(TREE));
  it('classifies leaves', () => {
    expect(regionAt(t, 5, 20, 0)).toBe(1);
    expect(regionAt(t, 5, -20, 0)).toBe(2);
    expect(regionAt(t, 5, 20, 20)).toBe(0);
  });
  it('walks the tree in (y, x, z): server x and y are swapped', () => {
    // server x = 20, y = -5: lava. A walk in plain (x, y, z) would read x = 20 and say water.
    expect(regionAt(t, 20, -5, 0)).toBe(2);
    expect(regionAt(t, -5, 20, 0)).toBe(1);
  });
  it('distance 0 is normal, positive goes left, negative right', () => {
    expect(regionAt(t, 5, 5, 10)).toBe(0);     // z - 10 == 0
    expect(regionAt(t, 5, 5, 10.5)).toBe(0);   // left leaf, normal
    expect(regionAt(t, 5, 5, 9.5)).toBe(1);    // right, then tree-x = 5 > 0
  });
  it('a missing child on the chosen side is normal', () => {
    const only = parseWaterTree(wtr([{ n: [0, 0, 1], d: 0, left: 0, right: 2 }, leaf(1)]));
    expect(regionAt(only, 0, 0, 5)).toBe(0);
    expect(regionAt(only, 0, 0, -5)).toBe(1);
  });
  it('rejects what is not a version 1 water map', () => {
    expect(parseWaterTree(wtr(TREE, 2))).toBeNull();
    expect(parseWaterTree(Buffer.from('NOTAWATERMAP-----------'))).toBeNull();
    expect(parseWaterTree(wtr(TREE).subarray(0, 60))).toBeNull();
    const big = wtr(TREE); big.writeUInt32LE(MAX_WTR_NODES + 1, 14);
    expect(parseWaterTree(big)).toBeNull();
  });
});

describe('decodeWater', () => {
  it('cuts each liquid leaf to its cell: its top face, in the server frame', () => {
    const g = decodeWater(wtr(TREE), BOX);
    expect(g.leaves).toBe(3);
    expect(g.liquidLeaves).toBe(2);
    expect(g.cells).toBe(2);
    expect(g.kinds).toEqual([1, 2]);
    expect(g.tris).toBe(4);   // two quads, two triangles each
    const water = [], lava = [];
    for (let t = 0; t < g.tris; t++) (g.kind[t] === 1 ? water : lava).push(...g.pos.subarray(9 * t, 9 * t + 9));
    const w = bounds(water), l = bounds(lava);
    expect(w.lo).toEqual([-100, 0, 10]);     // server y > 0: x spans the box, y is half of it, z is the surface
    expect(w.hi).toEqual([100, 100, 10]);
    expect(l.lo).toEqual([-100, -100, 10]);
    expect(l.hi).toEqual([100, 0, 10]);
  });
  it('draws a slanted surface on its plane', () => {
    // 0.6 * y + 0.8 * z < 0 is water, above the plane is normal.
    const g = decodeWater(wtr([{ n: [0.6, 0, 0.8], d: 0, left: 2, right: 3 }, leaf(0), leaf(1)]), BOX);
    expect(g.tris).toBeGreaterThan(0);
    for (let i = 0; i < g.pos.length; i += 3) expect(0.6 * g.pos[i + 1] + 0.8 * g.pos[i + 2]).toBeCloseTo(0, 2);
  });
  it('draws only the exposed surface: water under water is not a sheet', () => {
    const g = decodeWater(wtr([{ n: [0, 0, 1], d: -10, left: 2, right: 3 }, leaf(1), leaf(1)]), BOX);
    expect(g.liquidLeaves).toBe(2);
    expect(g.tris).toBe(0);
  });
  it('a subtree with no liquid is never clipped', () => {
    const g = decodeWater(wtr([{ n: [0, 0, 1], d: -10, left: 2, right: 3 }, leaf(0), leaf(3)]), BOX);   // 3 = zone line
    expect(g.liquidLeaves).toBe(0);
    expect(g.tris).toBe(0);
  });
  it('a cell wholly outside the box is dropped', () => {
    const g = decodeWater(wtr(TREE), { min: [-100, -100, 20], max: [100, 100, 50] });   // above the surface
    expect(g.tris).toBe(0);
  });
  it('caps: triangles and cells, against an uncapped run that has more', () => {
    const full = decodeWater(wtr(TREE), BOX);
    expect(full.tris).toBe(4);
    expect(full.truncated).toBe(false);
    const tris = decodeWater(wtr(TREE), BOX, { maxTris: 2 });
    expect(tris.tris).toBe(2);
    expect(tris.pos.length).toBe(18);
    expect(tris.truncated).toBe(true);
    const cells = decodeWater(wtr(TREE), BOX, { maxCells: 1 });
    expect(cells.truncated).toBe(true);
    expect(cells.cells).toBe(1);
    expect(cells.tris).toBe(2);
  });
  it('answers null for an unreadable file', () => {
    expect(decodeWater(wtr(TREE, 2), BOX)).toBeNull();
  });
});

describe('wiring', () => {
  const agent = stripJs(readSource(path.join(ROOT, 'packages/wolfpack-logsync/index.js')));
  const view = stripJs(readSource(path.join(ROOT, 'web/app/spectator/replay/Replay3D.tsx')));
  const route = stripJs(readSource(path.join(ROOT, 'web/app/api/spectator/water/route.ts')));
  it('the agent serves the raw water map next to the mesh', () => {
    expect(agent).toMatch(/pathname === '\/api\/local\/track\/water'/);
    expect(agent).toMatch(/EQEmu\/maps\/master\/water\//);
  });
  it('the website route is gated like the mesh route', () => {
    expect(route).toMatch(/isGuildMember/);
    expect(route).toMatch(/isZoneShort/);
  });
  it('the view decodes against the wall mesh box and keeps a Water toggle that defaults on', () => {
    expect(view).toMatch(/decodeWater\(await res\.arrayBuffer\(\), srv\)/);
    expect(view).toMatch(/useState\(true\);\s*\/\/ on by default/);
    expect(view).toMatch(/depthWrite: false/);
  });
});
