// test/map-council-ports.test.js — the Rathe Council teleport boxes on the Map (the guild lead, 2026-12-13, raid night:
// "draw the teleport boxes on the map").
// The four boxes are TELEPORT_BOUNDS in the server script poearthb/A_Rathe_Councilman.lua (SecretsOTheP/quests 05a3ec0,
// lines 5-10). This pins the copy in map.html to those numbers and runs the real draw function against a recording canvas.
// Run: npx vitest run test/map-council-ports.test.js

import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { readSource, ROOT, sliceBlock, stripJs } from './_source-slice.js';

const MAP = readSource(path.join(ROOT, 'apps', 'mimic', 'map.html'));
const block = sliceBlock(MAP, '  var COUNCIL_PORT_BOXES = [', "ctx.fillText('port', cx, Math.min(cy, ty + px));\n    }\n    ctx.restore();\n  }");

function load(zone) {
  const calls = [];
  const ctx = new Proxy({}, {
    get: (t, k) => (k in t ? t[k] : (...a) => { calls.push([k, ...a]); }),
    set: (t, k, v) => { t[k] = v; return true; },
  });
  const S = { zone, cfg: { text: 1 } };
  // eslint-disable-next-line no-new-func
  const lib = new Function('S', 'ctx', 'wpt', 'hexA', block + '\nreturn { COUNCIL_PORT_BOXES, drawCouncilPorts };')(
    S, ctx, (x, y) => [x, y], (c, a) => c + '@' + a);
  return { lib, calls };
}

describe('Rathe Council teleport boxes', () => {
  it('are the four boxes from the server script', () => {
    expect(load('poearthb').lib.COUNCIL_PORT_BOXES).toEqual([
      { n: 957, s: 861, w: 2248, e: 1925 },
      { n: 564, s: 238, w: 2600, e: 2521 },
      { n: 569, s: 236, w: 1595, e: 1511 },
      { n: -55, s: -132, w: 2180, e: 1855 },
    ]);
  });
  it('draw each box from its four corners in Plane of Earth B', () => {
    const { lib, calls } = load('poearthb');
    lib.drawCouncilPorts({ line: 1 }, { trap: '#e8a04a' });
    const moves = calls.filter(c => c[0] === 'moveTo').map(c => c.slice(1));
    expect(moves).toEqual([[1925, 861], [2521, 238], [1511, 236], [1855, -132]]);
    expect(calls.filter(c => c[0] === 'lineTo')).toHaveLength(12);
    expect(calls.filter(c => c[0] === 'fillText').map(c => c[1])).toEqual(['port', 'port', 'port', 'port']);
  });
  // Torture trial, 2026-12-14: 10px was under the 11px floor, and a raider standing mid-box covered the label.
  it('label at 11px or more, just inside the top edge rather than the middle', () => {
    const { lib, calls } = load('poearthb');
    lib.drawCouncilPorts({ line: 1 }, { trap: '#e8a04a' });
    // wpt is the identity here, so the box's smallest screen y is its s edge; the label sits 11px below it.
    expect(calls.filter(c => c[0] === 'fillText').map(c => c[3])).toEqual([861 + 11, 238 + 11, 236 + 11, -132 + 11]);
  });
  it('draw nothing in any other zone', () => {
    const { lib, calls } = load('poeartha');
    lib.drawCouncilPorts({ line: 1 }, { trap: '#e8a04a' });
    expect(calls).toEqual([]);
  });
  it('are drawn on every repaint, under the spawn dots', () => {
    expect(stripJs(MAP)).toMatch(/if \(planOn\) drawPlannedRoute\(I, CO\);\s*drawCouncilPorts\(I, CO\);/);
  });
});
