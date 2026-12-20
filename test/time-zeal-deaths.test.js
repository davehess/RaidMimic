// test/time-zeal-deaths.test.js — Plane of Time kills that print no death line still count (2026-12-17 raid: 11 of 40 Phase 2
// kills printed no "has been slain"; Zeal's death message caught all 11), a kill seen both ways counts once, and Phase 2's
// undead names no longer count into the Phase 1 Undead trial (that raid's 23/14).
// Runs the agent's REAL trials code (sliced from the source). Run: npx vitest run test/time-zeal-deaths.test.js

import { describe, it, expect, beforeEach } from 'vitest';
import { readSource, sliceBlock, stripJs, AGENT_INDEX } from './_source-slice.js';

const agentSrc = readSource(AGENT_INDEX);
const deathBlock = sliceBlock(agentSrc, 'const _DEATH_SLAIN_BY_RX', '  return null;\n}\n');
const mapBlock = sliceBlock(agentSrc, 'function _mapServerXY(loc) {', '\n}\n');
const chatRx = sliceBlock(agentSrc, 'const _ENC_PLAYER_CHAT_RX = ', '\n');
const trialBlock = sliceBlock(agentSrc, 'const TRIALS_ZONE_ID', '// ── end Plane of Time trials');

let T, encState;
const WHO = 'Aldenmar';
const t0 = Date.UTC(2026, 11, 21, 1, 0, 0);
beforeEach(() => {
  encState = new Map();
  T = new Function('_zealState', '_selfTargets', '_encState', '_lastRaidPipe', '_ringSyncOn', '_mapSyncRequest', '_isGuestChar',
    deathBlock + '\n' + mapBlock + '\n' + chatRx + '\n' + trialBlock
    + '\nreturn { note: _trialsNoteLine, zeal: _trialsNoteZealDeath, snap: _trialsSnapshot, trials: _trials };')(
    { [WHO]: { zone: 223, loc: { x: 1100, y: 1250, z: 359 } } }, new Map(), encState, { at: 0, members: [] }, () => false, () => {}, () => false);
});
const phase = (p) => encState.set(WHO.toLowerCase() + '|potimeb', { state: 'running', phase: p, startedAt: t0, deadlineAt: t0 + 7200e3 });
// The log line carries its own stamp (local time, to the second), as EverQuest writes it; `at` defaults to when it is read.
const stamp = (ms) => { const d = new Date(ms); const p = (n) => String(n).padStart(2, '0');
  return `[${['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][d.getDay()]} ${['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getMonth()]} ${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())} ${d.getFullYear()}]`; };
const slain = (mob, now = t0, at = now) => T.note(`${stamp(at)} ${mob} has been slain by Brackwyn!`, WHO, now, true);
const zdied = (raw, now = t0) => T.zeal(WHO, raw, now);
const p3 = (now = t0) => T.snap(WHO, now).p3;
const undeadKills = () => { const r = T.trials.get(WHO.toLowerCase()); return r && r.t.undead ? r.t.undead.kills : 0; };

describe('Zeal deaths count when the log printed no death line', () => {
  it('ten Zeal-only deaths move Phase 3 to wave 2', () => {
    phase(3);
    zdied('#A_Ferocious_Warboar00'); zdied('Deathbringer_Blackheart00');
    for (let i = 0; i < 8; i++) zdied('a_deceiver_of_zek0' + i, t0 + i);
    expect(p3()).toMatchObject({ wave: 2, kills: 0 });
  });
  it('a Phase 1 trial kill seen only by Zeal counts', () => {
    phase(1);
    zdied('an_undead_guardian01');
    expect(undeadKills()).toBe(1);
  });
});

describe('a kill seen both ways counts once', () => {
  it('log line then Zeal message, a second apart', () => {
    phase(3);
    slain('a deceiver of zek', t0);
    zdied('a_deceiver_of_zek03', t0 + 1000);
    expect(p3().kills).toBe(1);
  });
  it('Zeal message then log line', () => {
    phase(1);
    zdied('an_undead_guardian01', t0);
    slain('an undead guardian', t0 + 2000);
    expect(undeadKills()).toBe(1);
  });
  it('two same-name kills, each seen both ways, count two', () => {
    phase(3);
    slain('a deceiver of zek', t0); slain('a deceiver of zek', t0 + 100);
    zdied('a_deceiver_of_zek01', t0 + 500); zdied('a_deceiver_of_zek02', t0 + 600);
    expect(p3().kills).toBe(2);
  });
  it('the same name well apart is two kills', () => {
    phase(3);
    slain('a deceiver of zek', t0);
    zdied('a_deceiver_of_zek01', t0 + 20000);
    expect(p3().kills).toBe(2);
  });
});

describe('wiring', () => {
  it('Zeal death messages in the Plane of Time reach the trials', () => {
    const fn = stripJs(sliceBlock(agentSrc, 'function _zealDeathsFromState(', '\n}\n'));
    expect(fn).toMatch(/Number\(zoneId\) === TRIALS_ZONE_ID\)\s*\{\s*try \{ _trialsNoteZealDeath\(character, d\.name, at\)/);
  });
});

describe('Phase 2 undead do not count into the Phase 1 Undead trial', () => {
  it('counts in Phase 1, not in Phase 2', () => {
    phase(1);
    slain('an undead guardian');
    expect(undeadKills()).toBe(1);
    phase(2);
    slain('an undead guardian', t0 + 10000); zdied('an_undead_protector00', t0 + 20000);
    expect(undeadKills()).toBe(1);
  });
});

// 4.1.45: a Phase 3 or Phase 4 name proves the phase, from Zeal too (a Mimic that missed the phase's opening lines).
describe('a Zeal-only death sets the phase (4.1.45)', () => {
  it('no clock: a Phase 3 add from Zeal starts the clock at Phase 3 and counts', () => {
    zdied('a_deceiver_of_zek00');
    expect(encState.get(WHO.toLowerCase() + '|potimeb')).toMatchObject({ state: 'running', phase: 3 });
    expect(p3()).toMatchObject({ wave: 1, kills: 1 });
  });
  it('a clock left at Phase 1 moves to Phase 3 and counts the kill', () => {
    phase(1);
    zdied('Undead_Pawn_of_Terris00');
    expect(encState.get(WHO.toLowerCase() + '|potimeb').phase).toBe(3);
    expect(p3().kills).toBe(1);
  });
});

// 4.1.46 (Tribunal Flame on 4.1.44): the log is paired with Zeal by when the death happened, not when the tail read the line.
describe('a late log line still pairs with Zeal (4.1.46)', () => {
  it('five kills, Zeal live and the log 15 s behind (a stalled tail), count five', () => {
    phase(3);
    for (let i = 0; i < 5; i++) zdied('a_deceiver_of_zek0' + i, t0 + i * 1000);
    for (let i = 0; i < 5; i++) slain('a deceiver of zek', t0 + 15000 + i * 1000, t0 + i * 1000);
    expect(p3()).toMatchObject({ wave: 1, kills: 5 });
  });
  it('a full wave seen both ways with the log 7 s behind is one wave', () => {
    phase(3);
    const names = ['A Ferocious Warboar', 'Deathbringer Blackheart', ...Array(8).fill('a deceiver of zek')];
    names.forEach((n, i) => zdied(n.replace(/ /g, '_') + '0' + i, t0 + i * 1000));
    names.forEach((n, i) => slain(n, t0 + 7000 + i * 1000, t0 + i * 1000));
    expect(p3()).toMatchObject({ wave: 2, kills: 0 });
  });
  it('a Vallon Zek copy seen both ways, late, is one death', () => {
    phase(4);
    zdied('Vallon_Zek00', t0);
    slain('Vallon Zek', t0 + 12000, t0);
    expect(T.snap(WHO, t0 + 12000).p4.gods.find(g => g.id === 'vallon').deaths).toBe(1);
  });
  it('a stamp hours off (a log clock off) falls back to the read time', () => {
    phase(3);
    zdied('a_deceiver_of_zek00', t0);
    slain('a deceiver of zek', t0 + 1000, t0 - 3 * 3600e3);
    expect(p3().kills).toBe(1);
  });
});
