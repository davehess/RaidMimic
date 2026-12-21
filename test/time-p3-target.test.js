// test/time-p3-target.test.js — Plane of Time Phase 3: your target confirms the wave (the guild lead, 2026-12-21).
// Server script: potimeb/encounters/Phase3.lua at SecretsOTheP/quests b4b932f (WAVES :10-44, SPAWN_LOCS :68, SpawnPhase :105-139,
// SpawnWave :141-205); levels from npc_types 223079-223135. Runs the agent's REAL _p34NoteTarget (sliced from the source).
// Run: npx vitest run test/time-p3-target.test.js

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
    + '\nreturn { target: _p34NoteTarget, snap: _trialsSnapshot, note: _trialsNoteLine };')(
    { [WHO]: { zone: 223, loc: { x: 1100, y: 1250, z: 359 } } }, new Map(), encState, { at: 0, members: [] }, () => false, () => {}, () => false);
});
const phase = (p) => encState.set(WHO.toLowerCase() + '|potimeb', { state: 'running', phase: p, startedAt: t0, deadlineAt: t0 + 7200e3 });
// The pipe's loc is the client's: its x is the server's y (the FRAMES note above _mapServerXY).
const target = (name, o = {}) => T.target(WHO, null, { zone: 223, target_name: name, target_level: o.level, target_hp_pct: o.hp ?? 100,
  target_loc: o.at ? { x: o.at[1], y: o.at[0], z: 357 } : null }, t0 + (o.dt || 0));
const p3 = () => T.snap(WHO, t0).p3;

describe('Phase 3: the target confirms the wave', () => {
  it('an add that exists in one wave only sets that wave', () => {
    phase(3);
    target('Knight_of_Nightmare00');
    expect(p3()).toMatchObject({ wave: 7, kills: 0 });
  });
  it('the deceiver and the dark guardian split by level: 69 is wave 1, 70 is wave 3 or 5', () => {
    phase(3);
    target('a deceiver of zek', { level: 69 });
    expect(p3().wave).toBe(1);
    target('a deceiver of zek', { level: 70 });
    expect(p3().wave).toBe(3);
    target('a warboar of suffering');
    target('a dark guardian of the warlord', { level: 70 });
    expect(p3().wave).toBe(5);
  });
  it('a waiting boss (full health, back in the line) proves nothing; hurt or on the front spot, it does', () => {
    phase(3);
    target('Dreamwarp', { at: [1300, 1070] });
    expect(p3().wave).toBe(1);
    target('Herlsoakian', { at: [1250, 1135] });
    expect(p3().wave).toBe(4);
    target('Champion of Torment', { hp: 87 });
    expect(p3().wave).toBe(8);
  });
  it('forward only, and nothing outside Phase 3', () => {
    phase(3);
    target('Knight of Nightmare');
    target('a pig of war');
    expect(p3().wave).toBe(7);
    phase(2);
    target('Templar of Saryrn');
    phase(3);
    expect(p3().wave).toBe(7);
  });
  it('the wave 9 pair confirms wave 9 straight away', () => {
    phase(3);
    target('Supernatural_Guardian');
    expect(p3()).toMatchObject({ wave: 9, need: 2 });
  });
  it('a box with no clock of its own uses another character\'s running clock (switching boxes keeps the card)', () => {
    encState.set('brackwyn|potimeb', { state: 'running', phase: 3, startedAt: t0, deadlineAt: t0 + 7200e3 });
    target('Knight of Nightmare');
    expect(p3()).toMatchObject({ wave: 7 });
    // its own clock with no deadline (it started from a death) still yields to one that has the deadline
    encState.set(WHO.toLowerCase() + '|potimeb', { state: 'running', phase: 3, startedAt: t0 + 5000, deadlineAt: null });
    target('Templar of Saryrn', { dt: 6000 });
    expect(p3().wave).toBe(8);
  });
  it('the Command Center clock row borrows the same way', () => {
    const fn = stripJs(sliceBlock(agentSrc, 'function _encounterClocksSnapshot(', '\n}\n'));
    expect(fn).toMatch(/entry\.id === 'potimeb' && typeof _potimeLead === 'function' \? \(_potimeLead\(cl\) \|\| own\) : own/);
  });
  it('is wired to the Zeal state', () => {
    const src = stripJs(agentSrc);
    expect(src).toMatch(/_p34NoteTarget\(character, prevState, _zealState\[character\], Date\.now\(\)\)/);
  });
});
