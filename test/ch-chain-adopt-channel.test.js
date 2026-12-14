// test/ch-chain-adopt-channel.test.js — a CH chain called in ANY custom channel is read by the overlay.
//
// The guild lead, 2026-12-11: the game's chat showed a live chain in a custom channel the overlay did not read ("waiting for CH
// calls"), because the agent read a custom channel only when its NAME said chain. Now a channel is adopted by its CONTENT too:
// 3 chain-shaped calls from at least 2 speakers within 30 s. Read locally only, never uploaded. The Command Center's healer mana
// takes the caller's % from those calls. Names are invented.
//
// Mutation-checked (by hand, 2026-12-11): require 1 speaker instead of 2 in _chChannelLine and "one speaker spamming" fails; make
// CH_ADOPT_CALLS 2 and "not read until the third call" fails.
//
// Run: npx vitest run test/ch-chain-adopt-channel.test.js

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRequire } from 'node:module';
import path from 'node:path';
import { readSource, sliceBlock, stripJs, ROOT } from './_source-slice.js';

const agent = createRequire(import.meta.url)('../packages/wolfpack-logsync/index.js');

const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const z2 = n => String(n).padStart(2, '0');
const T0 = new Date(2026, 11, 11, 22, 53, 0).getTime();
function stamp(sec) {
  const d = new Date(T0 + sec * 1000);
  return `[${DAY[d.getDay()]} ${MON[d.getMonth()]} ${z2(d.getDate())} ${z2(d.getHours())}:${z2(d.getMinutes())}:${z2(d.getSeconds())} ${d.getFullYear()}]`;
}
let watched;
const lineAt = (sec, who, chan, body) => `${stamp(sec)} ${who} ${who === 'You' ? 'tell' : 'tells'} ${chan}, '${body}'`;
function feed(sec, who, chan, body) {
  vi.setSystemTime(T0 + sec * 1000 + 500);
  watched.lastSeen = Date.now();
  agent.trackChChainLine(lineAt(sec, who, chan, body), 'Corvale');
}
const nums = () => agent.chChainSnapshot();
const lets = () => agent.chChainLettersSnapshot();

beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(T0); agent._resetChChainForTest();
  watched = { character: 'Corvale', lastSeen: Date.now() };
  agent._setWatchedLogsForTest([watched]);
});
afterEach(() => {
  vi.useRealTimers(); agent._setWatchedLogsForTest([]); agent._resetChChainForTest();
});

describe('adopting a channel by what it carries', () => {
  it('a channel named nothing like a chain is not read until the third call from a second speaker', () => {
    feed(0, 'Aldenmar', 'Fr:11', '666 - CH - Brackwyn - 78%');
    feed(1, 'Corvale', 'Fr:11', '777 - CH - Brackwyn - 79%');
    expect(nums()).toBeNull();                                  // two calls: not yet
    feed(4, 'Rethlan', 'Fr:11', '111 - CH - Brackwyn (73%)');
    const s = nums();
    expect(Object.keys(s.slots).sort()).toEqual(['1', '6', '7']);   // the first two were replayed, not lost
    expect(s.slots[6]).toMatchObject({ name: 'Aldenmar', mana: 78 });
    expect(s.slots[1].mana).toBe(73);
    expect(s.channel).toBe('Fr');
    feed(6, 'Aldenmar', 'Fr:11', '222 - CH - Brackwyn - 70%');  // and it keeps being read
    expect(nums().slots[2]).toMatchObject({ mana: 70 });
  });
  it('one speaker spamming calls never adopts a channel', () => {
    for (let i = 0; i < 6; i++) feed(i, 'Aldenmar', 'Fr:11', (i % 3 + 1) * 111 + ' - CH - Brackwyn - 78%');
    expect(nums()).toBeNull();
  });
  it('three calls spread over more than 30 s do not adopt', () => {
    feed(0, 'Aldenmar', 'Fr:11', '666 - CH - Brackwyn');
    feed(20, 'Corvale', 'Fr:11', '777 - CH - Brackwyn');
    feed(45, 'Rethlan', 'Fr:11', '111 - CH - Brackwyn');
    expect(nums()).toBeNull();
  });
  it('ordinary talk in a custom channel adopts nothing', () => {
    for (let i = 0; i < 5; i++) feed(i, i % 2 ? 'Aldenmar' : 'Corvale', 'Fr:11', 'pull in 5 ' + i);
    expect(nums()).toBeNull();
  });
  it('a channel whose name says chain (hyphen or prefix) is read from the first call', () => {
    feed(0, 'Aldenmar', 'Bcqc-heals:6', '666 - CH - Brackwyn - 78%');
    expect(nums().slots[6]).toMatchObject({ name: 'Aldenmar', mana: 78 });
    expect(nums().channel).toBe('Bcqc-heals');
  });
  it('adoption is per channel and forgotten on reset', () => {
    for (const [i, w] of [[0, 'Aldenmar'], [1, 'Corvale'], [2, 'Rethlan']]) feed(i, w, 'Fr:11', (i + 1) * 111 + ' - CH - Brackwyn');
    expect(nums()).not.toBeNull();
    agent._resetChChainForTest();
    feed(10, 'Aldenmar', 'Fr:11', '666 - CH - Brackwyn');
    expect(nums()).toBeNull();
    feed(11, 'Aldenmar', 'Other:3', '666 - CH - Brackwyn');
    expect(nums()).toBeNull();
  });
});

describe('numbers and letters in one channel', () => {
  it('are two chains, kept apart', () => {
    const calls = [['Aldenmar', '111 - CH - Brackwyn - 80%'], ['Corvale', 'BBB - CH - Brackwyn - 60%'], ['Rethlan', '222 - CH - Brackwyn - 70%'],
      ['Aldenmar', 'AAA - CH - Brackwyn - 90%'], ['Corvale', '333 - CH - Brackwyn - 50%']];
    calls.forEach(([w, b], i) => feed(i, w, 'Fr:11', b));
    expect(Object.keys(nums().slots).sort()).toEqual(['1', '2', '3']);
    expect(Object.keys(lets().slots).sort()).toEqual(['1', '2']);
    expect(lets().slots[2]).toMatchObject({ name: 'Corvale', label: 'B', mana: 60 });
    expect(lets().channel).toBe('Fr');
  });
  it('your own letter call selects letters; your own number call selects numbers', () => {
    for (const [i, w] of [[0, 'Aldenmar'], [1, 'Rethlan'], [2, 'Aldenmar']]) feed(i, w, 'Fr:11', (i + 1) * 111 + ' - CH - Brackwyn');
    expect(agent.chChainOwnKind()).toBeNull();                  // you have not called yet
    feed(5, 'You', 'Fr:11', 'BBB - CH - Brackwyn - 88%');
    expect(agent.chChainOwnKind()).toBe('letters');
    feed(8, 'You', 'Fr:11', '444 - CH - Brackwyn - 87%');
    expect(agent.chChainOwnKind()).toBe('numbers');             // the freshest own call wins
  });
});

describe('local only: a chain line is never an upload', () => {
  // The privacy filter drops every custom-channel line, plain, hyphenated and outgoing, before any queue sees it.
  const dropped = [
    "[Thu Dec 11 22:53:54 2026] Aldenmar tells Fr:11, '666 - CH - Brackwyn - 78%'",
    "[Thu Dec 11 22:53:54 2026] Aldenmar tells Bcqc-heals:6, '666 - CH - Brackwyn - 78%'",
    "[Thu Dec 11 22:53:55 2026] You tell Fr:11, 'BBB - CH - Brackwyn - 78%'",
    "[Thu Dec 11 22:53:55 2026] You tell Bcqc-heals:6, 'BBB - CH - Brackwyn'",
  ];
  for (const l of dropped) {
    it('shouldKeep drops: ' + l.slice(28), () => {
      expect(agent.shouldKeep(l)).toBe(false);
    });
  }
  it('reading the chain makes no network call', () => {
    const calls = [];
    const real = global.fetch;
    global.fetch = (...a) => { calls.push(a); return Promise.reject(new Error('no network in test')); };
    try {
      for (const [i, w] of [[0, 'Aldenmar'], [1, 'Corvale'], [2, 'Rethlan']]) feed(i, w, 'Fr:11', (i + 1) * 111 + ' - CH - Brackwyn - 70%');
      expect(nums()).not.toBeNull();
    } finally { global.fetch = real; }
    expect(calls).toEqual([]);
  });
});

describe('Command Center healer mana', () => {
  const mana = () => agent._serializeCommandCenterState().healer_mana.map(h => [h.name, h.pct]).sort();
  it('takes the caller\'s % from calls in an adopted channel', () => {
    for (const [i, w] of [[0, 'Aldenmar'], [1, 'Corvale'], [2, 'Rethlan']]) feed(i, w, 'Fr:11', (i + 1) * 111 + ' - CH - Brackwyn - ' + (70 + i) + '%');
    expect(mana()).toEqual([['Aldenmar', 70], ['Corvale', 71], ['Rethlan', 72]]);
  });
  it('takes it from the letters chain too', () => {
    feed(0, 'Aldenmar', 'Bcqc-heals:6', 'AAA - CH - Brackwyn - 66%');
    expect(mana()).toEqual([['Aldenmar', 66]]);
  });
  it('an unadopted channel adds nothing', () => {
    feed(0, 'Aldenmar', 'Fr:11', '666 - CH - Brackwyn - 78%');
    feed(1, 'Corvale', 'Fr:11', '777 - CH - Brackwyn - 79%');
    expect(mana()).toEqual([]);
  });
});

describe('the overlay\'s pick between the two chains', () => {
  const HTML = readSource(path.join(ROOT, 'apps', 'mimic', 'chchain.html'));
  const pick = new Function(sliceBlock(HTML, '  function chKindPick(', '\n  var _kindPref') + '\nreturn chKindPick;')();
  it('Auto follows what you call on; numbers when unknown', () => {
    expect(pick('auto', 'letters', true, true)).toBe('letters');
    expect(pick('auto', 'numbers', true, true)).toBe('numbers');
    expect(pick('auto', null, true, true)).toBe('numbers');
  });
  it('a pick overrides Auto', () => {
    expect(pick('numbers', 'letters', true, true)).toBe('numbers');
    expect(pick('letters', 'numbers', true, true)).toBe('letters');
  });
  it('a chain that is not running is never chosen', () => {
    expect(pick('numbers', null, false, true)).toBe('letters');
    expect(pick('letters', 'letters', true, false)).toBe('numbers');
  });
  // The guild lead, 2026-12-13: "ch overlay should be able to show both chains".
  const shrink = new Function(sliceBlock(HTML, '  function chKindPick(', '\n  var CH_KIND_NEXT') + '\nreturn chKindShrink;')();
  const next = new Function(sliceBlock(HTML, '  var CH_KIND_NEXT', '\n  var _kindPref') + '\nreturn CH_KIND_NEXT;')();
  it('Both collapses neither chain; the other picks still collapse the one you are not on', () => {
    expect(shrink('both', 'letters', true, true)).toBe('');
    expect(shrink('both', null, true, true)).toBe('');
    expect(shrink('auto', 'letters', true, true)).toBe('letters');
    expect(shrink('numbers', null, true, true)).toBe('numbers');
    expect(shrink('auto', null, true, false)).toBe('');   // one chain running: nothing to collapse
  });
  it('the chip cycles Auto, Both, Numbers, Letters and back', () => {
    let p = 'auto'; const seen = [p];
    for (let i = 0; i < 4; i++) { p = next[p]; seen.push(p); }
    expect(seen).toEqual(['auto', 'both', 'numbers', 'letters', 'auto']);
    expect(stripJs(HTML)).toMatch(/chip\.addEventListener\('click', function \(\) \{ chKindSet\(CH_KIND_NEXT\[_kindPref\] \|\| 'auto'\); \}\);/);
  });
  // Execution trial, 2026-12-14: only the pure helpers were tested, so the overlay could still collapse a chain on screen.
  it('on screen: Both sets neither collapse class and the chip reads Both; Auto collapses the chain you are not on', () => {
    const cls = new Set(), chip = { style: {}, textContent: '' }, attrs = {};
    const doc = {
      body: { classList: { toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)) } },
      getElementById: (id) => (id === 'kindchip' ? chip : id === 'letters' ? { setAttribute: (k) => { attrs[k] = 1; }, removeAttribute: (k) => { delete attrs[k]; } } : null),
    };
    const N = { channel: 'Bcqc-heals', slots: { 1: {}, 2: {} }, beat_ms: 3000 }, L = { slots: { 1: {} } };
    const src = sliceBlock(HTML, '  function chKindPick(', "' ▸' : '';\n  }");
    // eslint-disable-next-line no-new-func
    const k = new Function('document', '_last', '_lastLetters', src + '\nreturn { applyKind, set: function (p, o) { _kindPref = p; _chOwn = o; } };')(doc, N, L);
    k.set('both', 'letters'); k.applyKind();
    expect([...cls]).toEqual([]);
    expect(chip.textContent).toBe('Bcqc-heals · Both');
    k.set('auto', 'letters'); k.applyKind();
    expect([...cls]).toEqual(['kind-letters']);
    expect(chip.textContent).toBe('Bcqc-heals · Auto: letters');
    k.set('numbers', null); k.applyKind();
    expect([...cls]).toEqual(['kind-numbers']);
    expect(chip.textContent).toBe('Bcqc-heals · Numbers');
  });
  it('Both is remembered across restarts', () => {
    expect(stripJs(HTML)).toMatch(/_kp === 'both'\) _kindPref = _kp/);
  });
});
