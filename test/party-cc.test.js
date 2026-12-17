// test/party-cc.test.js — the Command Center summary a member's Mimic puts on its party `pub` frame (`cc`).
// What can go wrong unseen: a council row carrying where a councilman stands (position, ring clock, range); a `cc`
// sent when there is nothing to show; a frame over the relay's 32 KB cap that loses DPS/roster instead of `cc`.
// Names are invented. Run: npx vitest run test/party-cc.test.js
import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { readSource, sliceBlock, evalBlock, AGENT_INDEX } from './_source-slice.js';

const require = createRequire(import.meta.url);
const agent = require('../packages/wolfpack-logsync/index.js');
const src = readSource(AGENT_INDEX);
const block = sliceBlock(src, 'const PARTY_CC_MAX', 'return any ? out : null;\n}');
const { partyCcFrom } = evalBlock(`const PARTY_NAME_RX = /^[A-Za-z']{1,24}$/;\n${block}`, ['partyCcFrom']);
const NOW = 1_800_000_000_000;

describe('partyCcFrom', () => {
  it('turns a council card with ring data into rows with no position keys', () => {
    const council = { seen: 12, down: 1, weaken: { until: NOW + 5000 }, low: { id: 7, hp: 18 }, rows: [
      { id: 7, hp: 18, root_end: NOW + 9000, slow_end: null, ring: { clock: 3, mez: true, wipe_at: NOW + 600000 } },
      { id: 8, hp: 90, ring: { clock: 4, mez: false, wipe_at: null }, x: 1, y: 2, loc: { x: 1 }, dist: 40 },
      { id: 9, dead_at: NOW - 1000, back_at: NOW + 60000 } ] };
    const cc = partyCcFrom({ council }, NOW);
    expect(cc.council.rows.map((r) => r.mez)).toEqual(['ok', 'no', null]);
    expect(cc.council.warn).toBe('hold dps: one at 18%');
    expect(cc.council.weaken_until).toBe(NOW + 5000);
    const json = JSON.stringify(cc);
    for (const k of ['"x"', '"y"', '"z"', '"loc"', '"dist"', '"clock"', '"radius"', '"ae_range"']) expect(json).not.toContain(k);
    // The ten-minute hate wipe is a TIME (when the councilman resets), not a position, so it rides along.
    expect(cc.council.rows.map((r) => r.wipe_at)).toEqual([NOW + 600000, null, null]);
  });
  it('maps the other cards onto the contract', () => {
    const cc = partyCcFrom({ engaged: { name: 'Lady Vox', hp: 55.4 }, enrage: { enraged: true }, deathtouch: { seconds: 30 }, mt: { name: 'Aldenmar', hp_pct: 80 },
      defensives: [{ name: 'Brackwyn', kind: 'DA', state: 'up', seconds: 10 }], healers: [{ name: 'Corvale', pct: 42 }],
      rez: [{ name: 'Rethlan', state: 'needs', dead_ms: 5000 }, { name: 'Zarrin', state: 'rezzed', dead_ms: 1 }] }, NOW);
    expect(cc.engaged).toEqual({ name: 'Lady Vox', hp: 55, enrage: true, dt_at: NOW + 30000 });
    expect(cc.mt).toEqual({ name: 'Aldenmar', hp: 80 });
    expect(cc.defensives[0]).toEqual({ name: 'Brackwyn', what: 'DA up', until: NOW + 10000 });
    expect(cc.healers).toEqual([{ name: 'Corvale', mana: 42 }]);
    expect(cc.rez).toEqual([{ name: 'Rethlan', at: NOW - 5000 }]);
  });
  it('is null when everything is empty', () => {
    expect(partyCcFrom({ engaged: null, mt: null, council: null, defensives: [], healers: [], rez: [] }, NOW)).toBeNull();
    expect(partyCcFrom({}, NOW)).toBeNull();
  });
});

describe('partyBuildPub carries cc', () => {
  const state = { healers: [{ name: 'Corvale', pct: 42 }] };
  it('omits cc when everything is empty, adds it when not', () => {
    expect(agent.partyBuildPub({ roster: [{ name: 'Aldenmar', hp: 50 }], ccState: { healers: [] } }, NOW).cc).toBeUndefined();
    expect(agent.partyBuildPub({ roster: [{ name: 'Aldenmar', hp: 50 }], ccState: state }, NOW).cc.healers).toHaveLength(1);
  });
  it('drops cc first when the frame is over 32 KB, keeping perPlayer and timers', () => {
    const perPlayer = {};
    for (let i = 0; i < 80; i++) perPlayer['Aldenmar' + String.fromCharCode(97 + (i % 26)) + String.fromCharCode(97 + ((i / 26) | 0))] = { dmg: 1e9 + i, heal: 1, took: 1, threat: 1 };
    const timers = Array.from({ length: 100 }, (_, i) => ({ kind: 'debuff', spell: ('Spell number ' + i + ' ').padEnd(60, 'x'), target: 'a'.padEnd(60, 'b'), caster: 'Corvale', endsAt: NOW + 60000 + i }));
    const ccState = { defensives: Array.from({ length: 20 }, (_, i) => ({ name: 'Brackwyn' + String.fromCharCode(97 + i), kind: 'D'.repeat(50), state: 'up', seconds: 5 })), healers: state.healers };
    const mk = (n, withCc) => agent.partyBuildPub({ perPlayer, timers: timers.slice(0, n), character: 'Corvale', fires, roster, ccState: withCc ? ccState : null }, NOW);
    const fires = Array.from({ length: 20 }, (_, i) => ({ name: 'x'.repeat(120), at: NOW - i }));
    const roster = Array.from({ length: 80 }, (_, i) => ({ name: 'Zarrin' + String.fromCharCode(97 + (i % 26)) + String.fromCharCode(97 + ((i / 26) | 0)), hp: 5 }));
    const cap = 32 * 1024 - 512;
    let n = 1;
    while (n < 99 && mk(n + 1, true).cc) n++;   // the largest count where cc still fits
    // one more timer: with cc the frame is over the cap, without it the frame is not
    const over = mk(n + 1, true), plain = mk(n + 1, false);
    expect(JSON.stringify({ ...plain, cc: partyCcFromForTest(ccState) }).length).toBeGreaterThan(cap);
    expect(over.cc).toBeUndefined();
    expect(Object.keys(over.perPlayer).length).toBe(80);
    expect(over.timers.length).toBe(n + 1);
    expect(mk(n, true).cc).toBeDefined();
  });
});
function partyCcFromForTest(st) { return partyCcFrom(st, NOW); }
