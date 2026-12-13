// Map ⚙ batch 2 (the guild lead, 2026-12-02): event points follow Not up; Fill / opacity and an own color for the quiet
// ring types; labels that no longer vanish; US "color"; Planned route Off; Levels / Spawn height fade or hide.
//
// ringQuiet, aggroRing, heightKeep, planModeOf and mergeMapCfg all run as written (source slices), the first two against a
// recording canvas. Text assertions run over comment-stripped source.
//
// Mutation-checked: ringQuiet without the `p.event` clause turns "an event point is Not up" red; aggroRing ignoring
// `look.color` turns "an untargetable ring draws in its own color" red; heightKeep always returning 0.4 turns the Hide
// assertions red.
//
// Run: npx vitest run test/map-batch2.test.js

import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { readSource, sliceBlock, stripJs, ROOT } from './_source-slice.js';

const MAP_HTML = readSource(path.join(ROOT, 'apps', 'mimic', 'map.html'));
const CODE = stripJs(MAP_HTML);

const baseCfg = () => ({ ringUp: 'fill', ringUntarget: 'faint', ringNotUp: 'faint', ringUpA: null, ringUntargetA: 0.15, ringNotUpA: 0.15,
  col: { aggro: '#e5534b', ringUntarget: '#8fa3bf' }, ink: 1.75 });
const S = { cfg: baseCfg(), view: { scale: 1 } };

const helpers = sliceBlock(MAP_HTML, '  var AGGRO_TARGET_COL = (function () {', '(hidden && hidden[zone + \'|\' + p.id]));\n  }');
const H = new Function('CLASS_HEX', 'S', helpers + '\nreturn { ringQuiet };')({ enchanter: '#a371f7' }, S);
const look0 = { target: false, hover: false };

function ringRun(look, ar = 100, as = 0) {
  const calls = [];
  const ctx = new Proxy({}, {
    get: (_, k) => (k === 'lineWidth' || k === 'strokeStyle' || k === 'fillStyle' ? undefined : (...a) => calls.push([k, ...a])),
    set: (_, k, v) => { if (k === 'strokeStyle' || k === 'fillStyle') calls.push([k, v]); return true; },
  });
  const src = sliceBlock(MAP_HTML, 'function aggroRing(x, y, ar, as, kind, cc, now, look) {', '    if (rs && rs.mez) mezZzz(x, y, now);\n  }');
  const fn = new Function('ctx', 'S', 'AGGRO_COL', 'AGGRO_TARGET_COL', 'inkStyle', 'ringState', 'calmRadius', 'hexA', 'calmBand', 'mezZzz',
    src + '\nreturn aggroRing;')(
    ctx, S, { kos: 'aggro' }, '#a371f7',
    () => ({ ringFill: 0.1, ringLine: 0.8, ringW: 2 }), () => null, (r) => r, (hex, a) => hex + '@' + a, () => {}, () => {});
  fn(50, 50, ar, as, 'kos', null, 0, look);
  return calls;
}
const fills = (c) => c.filter(x => x[0] === 'fillStyle').map(x => x[1]);
const strokes = (c) => c.filter(x => x[0] === 'strokeStyle').map(x => x[1]);

describe('1. script-spawned (event) points follow Not up', () => {
  it('an event point with nothing seen up is quiet on the Not up setting, timer or not', () => {
    S.cfg = { ...baseCfg(), ringNotUp: 'outline' };
    const r = H.ringQuiet(look0, { event: true, npcs: [{}] }, null, null, null);
    expect(r.idle).toBe('outline');
    expect(r.idleKind).toBe('notup');
    expect(r.alpha).toBe(0.15);
  });
  it('seen up it is a normal ring; untargetable keeps the Untargetable setting; a plain point is not quiet', () => {
    S.cfg = baseCfg();
    expect(H.ringQuiet(look0, { event: true, npcs: [{}] }, {}, { name: 'x' }, null).idle).toBe(null);
    const u = H.ringQuiet(look0, { event: true, npcs: [{ untarget: true }] }, null, null, null);
    expect(u.idle).toBe('faint');
    expect(u.idleKind).toBe('untarget');
    expect(H.ringQuiet(look0, { npcs: [{}] }, null, null, null).idle).toBe(null);
  });
});

describe('2. Filled option, strength and the untargetable color reach the canvas', () => {
  it('a quiet ring can be Filled, at its own strength', () => {
    expect(fills(ringRun({ ...look0, up: 'fill', idle: 'fill', alpha: 0.3 }))).toEqual(['#e5534b@0.3']);
    expect(fills(ringRun({ ...look0, up: 'fill', idle: 'outline', alpha: 0.3 }))).toEqual([]);
    expect(fills(ringRun({ ...look0, up: 'fill', idle: 'faint', alpha: 0.3 }))).toEqual([]);
  });
  it('an Up ring takes its own strength, else the Line strength default', () => {
    expect(fills(ringRun({ ...look0, up: 'fill', idle: null, alpha: 0.5 }))).toEqual(['#e5534b@0.5']);
    expect(fills(ringRun({ ...look0, up: 'fill', idle: null, alpha: null }))).toEqual(['#e5534b@0.1']);
    expect(fills(ringRun({ ...look0, up: 'outline', idle: null, alpha: 0.5 }))).toEqual([]);
  });
  it('Faint: the line follows the strength, capped at the old 0.3', () => {
    expect(strokes(ringRun({ ...look0, up: 'fill', idle: 'faint', alpha: 0.1 }))).toEqual(['#e5534b@0.2']);
    expect(strokes(ringRun({ ...look0, up: 'fill', idle: 'faint', alpha: 0.9 }))).toEqual(['#e5534b@0.3']);
  });
  it('an untargetable ring draws in its own color; a target ring stays purple; Not up keeps the danger color', () => {
    const own = ringRun({ ...look0, up: 'fill', idle: 'fill', alpha: 0.2, color: '#8fa3bf' });
    expect(fills(own)).toEqual(['#8fa3bf@0.2']);
    expect(strokes(own)).toEqual(['#8fa3bf@0.8']);
    expect(strokes(ringRun({ target: true, hover: false, up: 'fill', idle: 'outline', color: '#8fa3bf' }))).toEqual(['#a371f7@0.8']);
    expect(strokes(ringRun({ ...look0, up: 'fill', idle: 'outline', color: null }))).toEqual(['#e5534b@0.8']);
  });
  it('ringQuiet hands the untargetable color and each type its own strength', () => {
    S.cfg = { ...baseCfg(), ringUpA: 0.4, ringUntargetA: 0.2, ringNotUpA: 0.6 };
    expect(H.ringQuiet(look0, { npcs: [{ untarget: true }] }, null, null, null)).toMatchObject({ idleKind: 'untarget', alpha: 0.2, color: '#8fa3bf' });
    expect(H.ringQuiet(look0, { npcs: [{}] }, null, null, 'window')).toMatchObject({ idleKind: 'notup', alpha: 0.6, color: null });
    expect(H.ringQuiet(look0, { npcs: [{}] }, null, null, null)).toMatchObject({ idle: null, alpha: 0.4, color: null });
    S.cfg = baseCfg();
  });
});

describe('settings: merge, schemes, controls', () => {
  const schemeSrc = sliceBlock(MAP_HTML, '  var CFG_SHOW = [', '    return c;\n  }\n  // Picking a scheme');
  const M = new Function('FACING_DEFAULT', 'TAIL_STEPS', 'TAIL_DEFAULT', 'ORIENT_DEFAULT', 'COMPASS_DEFAULT', 'facingFrom', 'orientFrom', 'compassFrom', 'huntMode', 'spreadCfgClean',
    schemeSrc + '\nreturn { mergeMapCfg, mapCfgDefaults, MAP_SCHEMES, CFG_COLS };')(
    'arrow', [0, 10, 30], 30, 'north', 'rose', () => 'arrow', () => 'north', () => 'rose', () => 'off', () => ({}));
  it('the new settings validate: strengths 0-1, Hide only as "hide", Filled for the quiet two', () => {
    const d = M.mapCfgDefaults();
    expect(d).toMatchObject({ ringUp: 'fill', ringUntarget: 'faint', ringNotUp: 'faint', ringUpA: null, ringUntargetA: 0.15, ringNotUpA: 0.15, heightOutside: 'fade' });
    const c = M.mergeMapCfg({ ringUpA: 0.5, ringUntargetA: 1.5, ringNotUpA: 'x', heightOutside: 'hide', ringUntarget: 'fill', ringNotUp: 'fill' });
    expect(c).toMatchObject({ ringUpA: 0.5, ringUntargetA: 0.15, ringNotUpA: 0.15, heightOutside: 'hide', ringUntarget: 'fill', ringNotUp: 'fill' });
    expect(M.mergeMapCfg({ heightOutside: 'gone', ringNotUp: 'bogus' })).toMatchObject({ heightOutside: 'fade', ringNotUp: 'faint' });
    expect(M.mergeMapCfg({ planMode: 'off' }).planMode).toBe('off');
  });
  it('every scheme has the untargetable color, and it is listed under Colors', () => {
    expect(M.MAP_SCHEMES.default.ringUntarget).toBe('#8fa3bf');
    expect(M.MAP_SCHEMES.contrast.ringUntarget).toBe('#9ad0ff');
    expect(M.MAP_SCHEMES.cb.ringUntarget).toBe('#999999');
    expect(M.CFG_COLS.map(r => r[0])).toContain('ringUntarget');
    expect(M.mapCfgDefaults().col.ringUntarget).toBe('#8fa3bf');
  });
  it('each ring type has a Fill slider, and the quiet two a Filled option', () => {
    for (const k of ['Up', 'Untarget', 'NotUp']) expect(MAP_HTML).toContain('id="cfgRing' + k + 'A"');
    expect(MAP_HTML).toMatch(/id="cfgRingUntarget"><option value="fill">Filled/);
    expect(MAP_HTML).toMatch(/id="cfgRingNotUp"><option value="fill">Filled/);
  });
});

describe('3. labels that vanish', () => {
  it('the long rows have short labels and options', () => {
    expect(CODE).toContain('<span class="bl">Named mobs</span><select id="cfgHunt"><option value="off">Off</option><option value="spawns">Spawn points</option><option value="mobs">The mobs</option>');
    expect(CODE).toContain('<span class="bl">Walls</span><select id="cfgWallMode">');
    expect(CODE).toContain('<span class="bl">Route plan</span>');
    expect(CODE).toContain('<span class="bl">View</span><select id="cfgBlindView">');
  });
  it('a label keeps a minimum width, and a select cannot take the whole row', () => {
    expect(CODE).toMatch(/#cfg \.row \.bl\{[^}]*min-width:5\.5em/);
    expect(CODE).toMatch(/#cfg \.row select\{[^}]*max-width:\d+%/);
  });
});

describe('4. US spelling', () => {
  it('no visible "colour": none in markup text, titles or JS strings', () => {
    // Whole-line comments are gone (stripJs); what is left that says colour is an identifier, a trailing comment or a stored key.
    const left = CODE.split('\n').filter(l => /colour/i.test(l)).filter(l => !/\/\/.*colour/i.test(l) && !/legColour/.test(l) && !/^\s*\*|^\s*\/\*/.test(l));
    expect(left).toEqual([]);
    expect(MAP_HTML).toContain('<div class="grp">Colors</div>');
    expect(MAP_HTML).toContain('<option value="cb">Color-blind safe</option>');
    expect(MAP_HTML).toContain('<option value="one">One color</option>');
    expect(MAP_HTML).toContain('<span class="bl">Color</span><input type="color" id="cfgBg">');
  });
});

describe('5. Planned route: Off', () => {
  const planModeOf = new Function(sliceBlock(MAP_HTML, '  function planModeOf(data, cfg) {', '\n  }') + '\nreturn planModeOf;')();
  it('accepts off, full and min; anything else follows the file\'s default', () => {
    expect(planModeOf(null, { planMode: 'off' })).toBe('off');
    expect(planModeOf(null, { planMode: 'min' })).toBe('min');
    expect(planModeOf({ default: 'min' }, { planMode: null })).toBe('min');
    expect(planModeOf(null, { planMode: 'bogus' })).toBe('full');
  });
  it('Off is the select\'s first option and gates both draw calls', () => {
    expect(CODE).toContain('<select id="cfgPlanMode"><option value="off">Off</option><option value="full">Full clear</option><option value="min">Minimal</option></select>');
    expect(CODE).toMatch(/var planOn = SH\.plannedRoute && planModeOf\(PLAN_DATA, C\) !== 'off';/);
    expect(CODE).toContain('if (planOn) drawPlannedRoute(I, CO);');
    expect(CODE).toContain('if (planOn) drawPlannedStops(CO);');
    expect(CODE).not.toMatch(/if \(SH\.plannedRoute\) drawPlanned/);
  });
});

describe('6. Levels and Spawn height: fade or hide', () => {
  const heightKeep = new Function(sliceBlock(MAP_HTML, '  function inLevelRange(z, selfZ, range) {', '\n  }') + '\n' + sliceBlock(MAP_HTML, '  function heightKeep(z, selfZ, range, mode) {', '\n  }') + '\nreturn heightKeep;')();
  it('inside the band is 1; outside is 0.4 on Fade (today) and 0 on Hide', () => {
    expect(heightKeep(10, 0, 100, 'fade')).toBe(1);
    expect(heightKeep(10, 0, 100, 'hide')).toBe(1);
    expect(heightKeep(250, 0, 100, 'fade')).toBe(0.4);
    expect(heightKeep(250, 0, 100, 'hide')).toBe(0);
    expect(heightKeep(-250, 0, 100, 'hide')).toBe(0);
  });
  it('the "all" end of the slider (range 0) and an unknown height still show everything', () => {
    expect(heightKeep(9999, 0, 0, 'hide')).toBe(1);
    expect(heightKeep(null, 0, 100, 'hide')).toBe(1);
    expect(heightKeep(250, null, 100, 'hide')).toBe(1);
  });
  it('the select exists and Hide is applied to walls, the spawn points that feed dots, rings and names, traps and name labels', () => {
    expect(MAP_HTML).toContain('id="cfgHeightOutside"><option value="fade">Fade</option><option value="hide">Hide</option>');
    expect(CODE).toContain("var hideOut = C.heightOutside === 'hide';");
    expect(CODE).toContain('pass < (lvOn && !hideOut ? 2 : 1)');
    expect(CODE).toContain('if (!bright && hideOut) continue;');
    expect(CODE).toMatch(/if \(!heightKeep\(p0\.z, sz, range, C\.heightOutside\) && String\(p0\.id\) !== tgtPid/);
    expect(CODE).toMatch(/!heightKeep\(trw\.z, sz, range, C\.heightOutside\)/);
    expect(CODE).toContain("S.cfg.heightOutside === 'hide') continue;");
  });
});
