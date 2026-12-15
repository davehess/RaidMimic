// test/pipe-melee.test.js — Zeal pipe type 11 (the player's own melee swings, /pipemelee).
//  · the Weave hub takes a type-11 swing as a swing (apps/mimic/weave.js) and ignores the chat line of the same swing;
//  · the agent's per-fight summary _pipeMeleeOf (packages/wolfpack-logsync/index.js) counts hands, results and gaps.
// Names are invented. Run: npx vitest run test/pipe-melee.test.js

import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { createRequire } from 'node:module';
import { readSource, sliceBlock, evalBlock, AGENT_INDEX, ROOT } from './_source-slice.js';

const require = createRequire(import.meta.url);
const W = require(path.join(ROOT, 'apps', 'mimic', 'weave.js'));

function mkHub() {
  let t = 100000;
  const sent = [];
  const hub = W.createWeaveHub({ send: (s) => sent.push(s), now: () => t });
  hub.setEnabled(true);
  hub.setConfig('Aldenmar', { character: 'Aldenmar', cls: 'monk', level: 60, twoHDelay: 30 });
  return { hub, sent, step: (ms) => { t += ms; }, eng: () => hub.engines.get('aldenmar').eng };
}
const melee = (data, type = 11) => ({ type, character: 'Aldenmar', data });
const swingData = (o) => Object.assign({ source_id: 1, target_id: 2, target: 'a gnoll', skill_type: 4, damage: 120, result: 'hit', miss: false, hand: 'primary', hand_src: 'animation', t: 5, anim: null }, o);

describe('weave hub: pipe melee (type 11)', () => {
  it('a swing as an object and as a JSON string both drive the engine', () => {
    const a = mkHub();
    expect(a.hub.note(melee(swingData({})))).toBe(true);
    expect(a.eng().last2H).toBe(100000);
    const b = mkHub();
    expect(b.hub.note(melee(JSON.stringify(swingData({})), '11'))).toBe(true);
    expect(b.eng().last2H).toBe(100000);
  });
  it('the secondary hand and a hand-to-hand skill are fist rounds, not 2H', () => {
    const { hub, eng } = mkHub();
    hub.note(melee(swingData({ hand: 'secondary', skill_type: 28, damage: 30 })));
    expect(eng().last2H).toBe(null);
    expect(eng().lastFist).toBe(100000);
  });
  it('a miss is a swing too', () => {
    const { hub, eng } = mkHub();
    expect(hub.note(melee(swingData({ result: 'miss', damage: 0, miss: true })))).toBe(true);
    expect(eng().last2H).toBe(100000);
  });
  it('a chat swing within 5 s after a pipe swing is ignored, one after that counts', () => {
    const { hub, step, eng } = mkHub();
    hub.note(melee(swingData({})));
    step(1700);
    const chat = (text) => hub.note({ type: 0, character: 'Aldenmar', data: JSON.stringify({ type: 265, text }) });
    expect(chat('You crush a gnoll for 120 points of damage.')).toBe(false);
    expect(eng().last2H).toBe(100000);
    step(5000);
    expect(chat('You crush a gnoll for 120 points of damage.')).toBe(true);
    expect(eng().last2H).toBe(106700);
  });
  it('garbage type-11 data is ignored without throwing', () => {
    const { hub, eng } = mkHub();
    for (const d of [null, undefined, 'not json', '[]', 7, {}, swingData({ result: 'invulnerable' }), swingData({ result: 'zzz' })]) {
      expect(() => hub.note(melee(d))).not.toThrow();
      expect(hub.note(melee(d))).toBe(false);
    }
    expect(eng().last2H).toBe(null);
  });
});

describe('agent _pipeMeleeOf', () => {
  const src = readSource(AGENT_INDEX);
  const block = sliceBlock(src, 'const _WEAVE_AUTO = new Set', '// ── end pipe melee ──');
  const { _pipeMeleeOf, _pipeMeleeIngest, _pipeMeleeRing } = evalBlock(
    'const __presses = []; globalThis.__presses = __presses; function _meNotePress(cl, r, at) { __presses.push([cl, r.skill, at]); }\n'
    + block.replace(/^function _weaveOf[\s\S]*?\n}\n/m, ''), ['_pipeMeleeOf', '_pipeMeleeIngest', '_pipeMeleeRing']);

  it('a skill press goes to the cooldowns, never into the swing ring', () => {
    const before = (_pipeMeleeRing.get('brackwyn') || []).length;
    const n = _pipeMeleeIngest([{ character: 'Brackwyn', at: 5000, event: 'press', skill: 'taunt', skill_type: 73 }]);
    expect(n).toBe(0);
    expect((_pipeMeleeRing.get('brackwyn') || []).length).toBe(before);
    expect(globalThis.__presses).toContainEqual(['brackwyn', 'taunt', 5000]);
  });

  const rec = (at, hand, result = 'hit', damage = 100, skill = 4) => ({ at, t: at, hand, result, damage, skill });
  const ring = [
    rec(1000, 'primary'), rec(2000, 'primary', 'miss', 0), rec(3000, 'primary'),
    rec(1500, 'secondary', 'hit', 20, 28), rec(2500, 'secondary', 'parry', 0, 28),
    rec(60000, 'primary'),            // outside the window
    rec(2900, 'unknown'),
  ];
  const logEvents = [
    { type: 'damage', ability: 'crush', ts: '2026-01-01T00:00:01Z' },
    { type: 'avoid', verb: 'crush', ts: '2026-01-01T00:00:02Z' },
    { type: 'avoid', verb: 'kick', ts: '2026-01-01T00:00:02Z' },           // a special: not an auto-attack swing
    { type: 'damage', ability: 'crush', attacker: 'a gnoll', ts: '2026-01-01T00:00:02Z' },   // not the uploader's
  ];

  it('counts by hand and result, medians the gaps, and applies the window', () => {
    const r = _pipeMeleeOf(ring, 0, 10000, logEvents);
    expect(r.swings).toBe(6);
    expect(r.by_hand.primary).toMatchObject({ n: 3, hit: 2, miss: 1, dmg: 200, med_gap_ms: 1000 });
    expect(r.by_hand.secondary).toMatchObject({ n: 2, hit: 1, parry: 1, dmg: 20, med_gap_ms: 1000 });
    expect(r.by_hand.unknown).toEqual({ n: 1, hit: 1, dmg: 100 });
    expect(r.by_skill).toEqual({ 4: 4, 28: 2 });
    expect(r.first_at).toBe(1000);
    expect(r.last_at).toBe(3000);
  });
  it('compares with the log: its own misses and auto-attack swings', () => {
    const r = _pipeMeleeOf(ring, 0, 10000, logEvents);
    expect(r.log_swings).toBe(2);
    expect(r.log_misses).toBe(1);
    const none = _pipeMeleeOf(ring, 0, 10000, []);
    expect(none.log_swings).toBeUndefined();
    expect(none.log_misses).toBeUndefined();
  });
  it('ignores gaps over 10 s and returns undefined for an empty window or ring', () => {
    const r = _pipeMeleeOf([rec(1000, 'primary'), rec(20000, 'primary')], 0, 30000, []);
    expect(r.by_hand.primary.med_gap_ms).toBeUndefined();
    expect(_pipeMeleeOf(ring, 100000, 200000, [])).toBeUndefined();
    expect(_pipeMeleeOf([], 0, 1, [])).toBeUndefined();
    expect(_pipeMeleeOf(undefined, 0, 1, [])).toBeUndefined();
  });
  it('ingest drops junk and keeps well-formed records per character', () => {
    const at = Date.now();
    const n = _pipeMeleeIngest([null, 5, { character: '' }, { character: 'Zarrin', at: 'x' },
      { character: 'Zarrin', at, hand: 'primary', result: 'hit', damage: 10, skill_type: 4 },
      { character: 'Zarrin', at, hand: 'weird', result: 'weird', damage: -5 }]);
    expect(n).toBe(2);
    const ringZ = _pipeMeleeRing.get('zarrin');
    expect(ringZ.length).toBe(2);
    expect(ringZ[1]).toMatchObject({ hand: 'unknown', result: 'hit', damage: 0 });
  });
});
