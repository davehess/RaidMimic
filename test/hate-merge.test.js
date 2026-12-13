// test/hate-merge.test.js — the raid-wide hate merge (utils/hateMerge.js) and its wiring in the bot.
//
// Run: npx vitest run test/hate-merge.test.js

import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { readSource, stripJs, BOT_INDEX, sliceBlock } from './_source-slice.js';

const require = createRequire(import.meta.url);
const { createStore, noteHateUpload, mergeHateLists } = require('../utils/hateMerge.js');

const G = 'g';
const T0 = 1_000_000;
const e = (name, hate, extra = {}) => ({ name, hate, est: [], pet_owner: null, ...extra });
const list = (mob, ...entries) => ({ mob, entries });

function merged(store, now = T0, opts) { return mergeHateLists(store, G, now, opts); }
function entry(m, mob, name) { return m.mobs.find(x => x.key === mob).entries.find(x => x.name === name); }

describe('hate merge', () => {
  it('self beats seen', () => {
    const s = createStore();
    noteHateUpload(s, G, 'Aldenmar', [list('a gnoll', e('Aldenmar', 100), e('Brackwyn', 50))], T0);
    noteHateUpload(s, G, 'Brackwyn', [list('a gnoll', e('Brackwyn', 70), e('Aldenmar', 900))], T0);
    const m = merged(s);
    expect(entry(m, 'a gnoll', 'Brackwyn')).toMatchObject({ hate: 70, src: 'self', est: false });
    expect(entry(m, 'a gnoll', 'Aldenmar')).toMatchObject({ hate: 100, src: 'self' });
  });

  it('seen is the max across observers, est follows the chosen observer', () => {
    const s = createStore();
    noteHateUpload(s, G, 'Aldenmar', [list('a gnoll', e('Corvale', 40, { est: ['dot'] }))], T0);
    noteHateUpload(s, G, 'Brackwyn', [list('a gnoll', e('Corvale', 65.44))], T0);
    const c = entry(merged(s), 'a gnoll', 'Corvale');
    expect(c).toMatchObject({ hate: 65.4, src: 'seen', est: false, seen_by: 2 });
    noteHateUpload(s, G, 'Brackwyn', [list('a gnoll', e('Corvale', 10))], T0);
    expect(entry(merged(s), 'a gnoll', 'Corvale')).toMatchObject({ hate: 40, est: true });
  });

  it('ignores a stale uploader', () => {
    const s = createStore();
    noteHateUpload(s, G, 'Aldenmar', [list('a gnoll', e('Corvale', 999))], T0);
    noteHateUpload(s, G, 'Brackwyn', [list('a gnoll', e('Corvale', 5))], T0 + 40000);
    const m = merged(s, T0 + 45000);
    expect(m.uploaders).toBe(1);
    expect(entry(m, 'a gnoll', 'Corvale').hate).toBe(5);
  });

  it('drops an uploader from the store after 2 minutes, but not before', () => {
    const s = createStore();
    noteHateUpload(s, G, 'Aldenmar', [list('a gnoll', e('Corvale', 999))], T0);
    noteHateUpload(s, G, 'Brackwyn', [list('a gnoll', e('Corvale', 5))], T0 + 110000);
    expect(Object.keys(s[G]).sort()).toEqual(['aldenmar', 'brackwyn']);
    noteHateUpload(s, G, 'Brackwyn', [list('a gnoll', e('Corvale', 5))], T0 + 125000);
    expect(Object.keys(s[G])).toEqual(['brackwyn']);
  });

  it('counts a pet of the uploader as self', () => {
    const s = createStore();
    noteHateUpload(s, G, 'Rethlan', [list('a gnoll', e('Nyssara`s pet', 30, { pet_owner: 'Rethlan' }))], T0);
    noteHateUpload(s, G, 'Zarrin', [list('a gnoll', e('Nyssara`s pet', 80, { pet_owner: 'Rethlan' }))], T0);
    expect(entry(merged(s), 'a gnoll', 'Nyssara`s pet')).toMatchObject({ hate: 30, src: 'self', pet_owner: 'Rethlan' });
  });

  it('clamps: 13 mobs -> 12, 41 entries -> 40, NaN hate and long names dropped', () => {
    const s = createStore();
    const lists = Array.from({ length: 13 }, (_, i) => list('mob ' + i, e('Aldenmar', 1)));
    noteHateUpload(s, G, 'Aldenmar', lists, T0);
    expect(merged(s).mobs).toHaveLength(12);
    const many = Array.from({ length: 41 }, (_, i) => e('P' + i, i));
    many.push(e('Bad', NaN), e('x'.repeat(65), 1));
    noteHateUpload(s, G, 'Aldenmar', [list('big', ...many)], T0);
    const big = merged(s).mobs[0];
    expect(big.entries).toHaveLength(40);
    expect(big.entries.some(x => x.name === 'Bad')).toBe(false);
    noteHateUpload(s, G, 'Aldenmar', [list('m', e('Bad', NaN), e('x'.repeat(65), 1))], T0);
    expect(merged(s).mobs[0].entries).toHaveLength(0);
  });

  it('drops non-array input and keeps uploader count bounded', () => {
    const s = createStore();
    expect(noteHateUpload(s, G, 'Aldenmar', 'nope', T0)).toBe(false);
    for (let i = 0; i < 90; i++) noteHateUpload(s, G, 'Raider' + i, [], T0 + i);
    expect(Object.keys(s[G]).length).toBe(80);
  });

  it('normalises the mob key and filters with the mobs option', () => {
    const s = createStore();
    noteHateUpload(s, G, 'Aldenmar', [list('#A_Gnoll ', e('Aldenmar', 1)), list('a bat', e('Aldenmar', 2))], T0);
    const all = merged(s);
    expect(all.mobs.map(m => m.key).sort()).toEqual(['a bat', 'a gnoll']);
    const f = merged(s, T0, { mobs: ['A_gnoll'] });
    expect(f.mobs.map(m => m.key)).toEqual(['a gnoll']);
  });

  it('sorts entries by hate then name, mobs by newest upload', () => {
    const s = createStore();
    noteHateUpload(s, G, 'Aldenmar', [list('old mob', e('Aldenmar', 1))], T0);
    noteHateUpload(s, G, 'Brackwyn', [list('new mob', e('Zed', 5), e('Amy', 5), e('Max', 9), e('Low', 1))], T0 + 1000);
    const m = merged(s, T0 + 2000);
    expect(m.mobs.map(x => x.key)).toEqual(['new mob', 'old mob']);
    expect(m.mobs[0].entries.map(x => x.name)).toEqual(['Max', 'Amy', 'Zed', 'Low']);
    expect(m.mobs[0].top).toBe('Max');
  });
});

describe('hate merge wiring (comments stripped)', () => {
  const src = stripJs(readSource(BOT_INDEX));
  it('the snapshot handler notes the upload and keeps hate out of the row', () => {
    const h = sliceBlock(src, 'async function _handleAgentThreatSnapshot(req, res) {', '\n}\n');
    expect(h).toMatch(/noteHateUpload\(/);
    expect(h).not.toMatch(/\.\.\.\s*payload/);
    const row = sliceBlock(h, 'const row = {', '\n  };');
    expect(row).not.toMatch(/hate/);
  });
  it('the merged route exists, is shed-gated and logs with its prefix', () => {
    expect(src).toMatch(/req\.url\.startsWith\('\/api\/agent\/hate-merged'\)/);
    expect(src).toMatch(/_isShedded\('threat_snapshot', res, \{[^}]*shed: true/);
    expect(src).toMatch(/console\.error\('\[hate-merged\]/);
  });
  it('the direct hate-lists POST is shed- and budget-gated and only notes the lists in memory', () => {
    const i = src.indexOf("req.url === '/api/agent/hate-lists'");
    expect(i).toBeGreaterThan(0);
    const route = src.slice(i, i + 400);
    expect(route).toMatch(/_isShedded\('threat_snapshot', res\)/);
    expect(route).toMatch(/_overBudget\('threat_snapshot', req, res\)/);
    const h = src.indexOf('async function _handleAgentHateLists');
    const body = src.slice(h, src.indexOf('\n}\n', h));
    expect(body).toMatch(/noteHateUpload\(_hateStore/);
    expect(body).not.toMatch(/fightFiles|\.insert\(|\.upsert\(|\.from\(/);
  });
});
