// test/time-phases-3-4.test.js — Plane of Time Phases 3 and 4 in the Command Center's trials card.
//
// Server scripts: potimeb/encounters/Phase3.lua and Phase4.lua, potimeb/223077.lua at SecretsOTheP/quests b4b932f; NPC names from
// npc_types 223000-223144. Runs the agent's REAL _trialsNoteLine / _trialsSnapshot / _trialsReset (sliced from the source) and
// the overlay's REAL trialsHtml. Run: npx vitest run test/time-phases-3-4.test.js

import { describe, it, expect, beforeEach } from 'vitest';
import path from 'node:path';
import { readSource, sliceBlock, AGENT_INDEX, ROOT } from './_source-slice.js';

const agentSrc = readSource(AGENT_INDEX);
const deathBlock = sliceBlock(agentSrc, 'const _DEATH_SLAIN_BY_RX', '  return null;\n}\n');
const mapBlock = sliceBlock(agentSrc, 'function _mapServerXY(loc) {', '\n}\n');
const chatRx = sliceBlock(agentSrc, 'const _ENC_PLAYER_CHAT_RX = ', '\n');
const trialBlock = sliceBlock(agentSrc, 'const TRIALS_ZONE_ID', '// ── end Plane of Time trials');

let zeal, selfT, encState, T;
const WHO = 'Aldenmar';
const t0 = Date.UTC(2026, 11, 21, 1, 0, 0);
beforeEach(() => {
  zeal = { [WHO]: { zone: 223, loc: { x: 1100, y: 1250, z: 359 } } };
  selfT = new Map(); encState = new Map();
  T = new Function('_zealState', '_selfTargets', '_encState', '_lastRaidPipe', '_ringSyncOn', '_mapSyncRequest', '_isGuestChar',
    deathBlock + '\n' + mapBlock + '\n' + chatRx + '\n' + trialBlock
    + '\nreturn { note: _trialsNoteLine, snap: _trialsSnapshot, reset: _trialsReset, P3_WAVES, P4_GODS, p34: _p34 };')(
    zeal, selfT, encState, { at: 0, members: [] }, () => false, () => {}, () => false);
});
const phase = (p, startedAt = t0) => encState.set(WHO.toLowerCase() + '|potimeb', { state: 'running', phase: p, startedAt, deadlineAt: t0 + 7200e3 });
const line = (text) => `[Sun Dec 20 20:00:00 2026] ${text}`;
const say = (text, now = t0) => T.note(line(text), WHO, now, true);
const slain = (mob, now = t0) => say(`${mob} has been slain by Brackwyn!`, now);
const p3 = (now = t0) => T.snap(WHO, now).p3;
const p4 = (now = t0) => T.snap(WHO, now).p4;
const adds = (n) => { for (let i = 0; i < n; i++) slain('a deceiver of zek'); };

describe('Phase 3 waves (Phase3.lua :233-241)', () => {
  it('has nine waves, the server order of bosses, the last pair two', () => {
    expect(T.P3_WAVES).toHaveLength(9);
    expect(T.P3_WAVES[0].slice(0, 2)).toEqual(['A Ferocious Warboar', 'Deathbringer Blackheart']);
    expect(T.P3_WAVES[8].slice(0, 2)).toEqual(['Avatar of the Elements', 'Supernatural Guardian']);
  });
  it('ten deaths move to the next wave', () => {
    phase(3);
    slain('A Ferocious Warboar'); slain('Deathbringer Blackheart'); adds(7);
    expect(p3()).toMatchObject({ wave: 1, kills: 9, need: 10, done: false });
    adds(1);
    expect(p3()).toMatchObject({ wave: 2, kills: 0 });
    expect(p3().bosses.map(b => b.name)).toEqual(['Xeroan Xi`Geruonask', 'Kraksmaal Fir`Dethsin']);
    expect(p3().next).toEqual(['A Deadly Warboar', 'Deathbringer Skullsmash']);
  });
  it('a later wave\'s boss (or its shadow) puts a count that missed deaths right', () => {
    phase(3);
    adds(4);
    slain('Shadow of Herlsoakian');   // wave 4: six wave-1 deaths were never seen
    expect(p3()).toMatchObject({ wave: 4, kills: 1 });
    slain('Deathbringer Blackheart');  // a late line from an earlier wave does not move it back
    expect(p3()).toMatchObject({ wave: 4, kills: 1 });
  });
  it('the last pair both down clears the phase, and nothing after it counts', () => {
    phase(3);
    slain('Avatar of the Elements');
    expect(p3()).toMatchObject({ wave: 9, kills: 1, need: 2, done: false, next: null });
    slain('Shadow of the Guardian');
    expect(p3().done).toBe(true);
    adds(3);
    expect(p3()).toMatchObject({ wave: 9, kills: 2, done: true });
  });
  it('ignores names that are not Phase 3\'s, and counts nothing outside Phase 3', () => {
    phase(3);
    slain('a flame mephit'); slain('an undead guardian');
    expect(p3().seen).toBe(false);
    phase(5);
    adds(5);   // a late Phase 3 line in Phase 5 does not move the clock back or count
    phase(3);
    expect(p3()).toMatchObject({ wave: 1, kills: 0, seen: false });
  });
  it('a new attempt (a new clock) starts the count again', () => {
    phase(3);
    adds(12);
    expect(p3().wave).toBe(2);
    phase(3, t0 + 5000);
    expect(p3()).toMatchObject({ wave: 1, kills: 0 });
  });
  it('↺ forgets the Phase 3 count only', () => {
    phase(3);
    adds(3);
    expect(T.reset('p3')).toBe(1);
    expect(p3()).toMatchObject({ wave: 1, kills: 0, seen: false });
  });
  it('shows your target\'s health on the current pair', () => {
    phase(3);
    selfT.set(WHO.toLowerCase(), new Map([['x', { name: 'Deathbringer Blackheart', hp_pct: 41.6, seen_at: t0 }]]));
    expect(p3().bosses[1]).toEqual({ name: 'Deathbringer Blackheart', hp_pct: 42 });
  });
});

describe('Phase 4 gods (Phase4.lua)', () => {
  it('reads how many gods are up from the hourglass line (one hour per god, GetAdditionalHours)', () => {
    phase(4);
    say('As the path before you opens up in a swirl of mystical energy, the faded image of an hourglass appears. You have three additional hours.');
    expect(p4().up).toBe(3);
  });
  it('a pasted hourglass line in chat does not count', () => {
    phase(4);
    say("Brackwyn tells the raid, 'the faded image of an hourglass appears. You have two additional hours.'");
    expect(p4().up).toBeNull();
  });
  it('marks a god down on its death; Vallon only on the third (two copies at 50%)', () => {
    phase(4);
    slain('Saryrn'); slain('Vallon Zek'); slain('Vallon Zek');
    const g = Object.fromEntries(p4().gods.map(x => [x.id, x]));
    expect(g.saryrn.dead).toBe(true);
    expect(g.vallon).toMatchObject({ dead: false, deaths: 2, need: 3 });
    expect(p4().dead).toBe(1);
    slain('Vallon Zek');
    expect(p4().gods.find(x => x.id === 'vallon').dead).toBe(true);
    expect(p4().dead).toBe(2);
  });
  it('is null outside Phase 4, and Phase 3 data does not leak into it', () => {
    phase(3);
    expect(T.snap(WHO, t0).p4).toBeNull();
    phase(4);
    expect(T.snap(WHO, t0).p3).toBeNull();
  });
});

// ── the overlay ──────────────────────────────────────────────────────────────────────────────────────────────────
const cmd = readSource(path.join(ROOT, 'apps', 'mimic', 'command.html'));
const uiBlock = sliceBlock(cmd, '  var _expandedSections = {};', "    return h + '</div>';\n  }");
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const ui = new Function('esc', '_collapsedSections', 'visArmed', 'localStorage', uiBlock + '\nreturn trialsHtml;')(esc, {}, () => false, { getItem: () => null, setItem: () => {} });

describe('trialsHtml in Phases 3 and 4', () => {
  it('Phase 3: the wave, the count, the pair and what comes next', () => {
    phase(3);
    adds(13);
    const h = ui(T.snap(WHO, t0), t0);
    expect(h).toContain('⚔ Phase 3 · wave 2/9');
    expect(h).toContain('<b>3/10 dead</b>');
    expect(h).toContain('Xeroan Xi`Geruonask · ?');
    expect(h).toContain('Next: A Deadly Warboar + Deathbringer Skullsmash with eight adds');
    expect(h).toContain('data-trial-reset="p3"');
    expect(h).not.toContain('No Phase 3 death seen yet');
  });
  it('Phase 3 before any death says the count has not started', () => {
    phase(3);
    expect(ui(T.snap(WHO, t0), t0)).toContain('No Phase 3 death seen yet');
  });
  it('Phase 4: gods down, how many were up, and each live god\'s hint', () => {
    phase(4);
    say('the faded image of an hourglass appears. You have four additional hours.');
    slain('Terris Thule');
    const h = ui(T.snap(WHO, t0), t0);
    expect(h).toContain('⚔ Phase 4 · gods 1/4 down');
    expect(h).toContain('4 up at the start');
    expect(h).toContain('Terris Thule ✓');
    expect(h).not.toContain('Adds at 90%');
    expect(h).toContain('Adds at 95%, 50% and 10%');
    expect(h).toContain('his third death is the real one');
  });
  it('Phase 5 keeps only the clock', () => {
    phase(5);
    const h = ui(T.snap(WHO, t0), t0);
    expect(h).toContain('⚔ Plane of Time · phase 5');
    expect(h).not.toContain('gods');
  });
});

// 4.1.44: a Mimic that missed the phase's opening lines (started late, restarted, or died and came back after the speech) finds its
// phase from the first Phase 3 or Phase 4 death; these names spawn in no other phase (Phase1-6.lua spawn ids vs npc_types).
describe('the phase from a death (4.1.44)', () => {
  const enc = () => encState.get(WHO.toLowerCase() + '|potimeb');
  it('no clock yet: a Phase 3 add starts one at Phase 3 and counts', () => {
    slain('a deceiver of zek');
    expect(enc()).toMatchObject({ state: 'running', phase: 3, deadlineAt: null });
    expect(p3()).toMatchObject({ wave: 1, kills: 1, seen: true });
  });
  it('a shadow of a later wave starts it at that wave', () => {
    slain('Shadow of Dreamwarp');
    expect(p3()).toMatchObject({ wave: 8, kills: 1 });
  });
  it('a clock still at Phase 2 moves to 3, then a god moves it to 4', () => {
    phase(2);
    slain('A Dark Guardian of the Warlord');
    expect(enc().phase).toBe(3);
    expect(enc().deadlineAt).toBe(t0 + 7200e3);   // the clock's deadline is kept
    slain('Saryrn');
    expect(enc().phase).toBe(4);
    expect(p4().gods.find(g => g.id === 'saryrn').dead).toBe(true);
  });
  it('never moves back, and Phase 5 is left alone', () => {
    phase(4);
    slain('a deceiver of zek');
    expect(enc().phase).toBe(4);
    phase(5);
    slain('Vallon Zek');
    expect(enc().phase).toBe(5);
  });
  // Tribunal Flame, 2026-12-20: Phase 2 spawns two mobs of this name (Phase2.lua:50-51, npc 223064 / 223065).
  it('A Ferocious Warboar proves no phase: a Phase 2 kill leaves the clock at Phase 2, and it starts no clock', () => {
    phase(2);
    slain('A Ferocious Warboar');
    expect(enc().phase).toBe(2);
    encState.clear();
    slain('A Ferocious Warboar');
    expect(enc()).toBeUndefined();
  });
  it('in Phase 3 the Warboar still counts as wave 1\'s boss', () => {
    phase(3);
    slain('A Ferocious Warboar');
    expect(p3()).toMatchObject({ wave: 1, kills: 1 });
  });
  it('a death that is not Phase 3 or 4 starts nothing', () => {
    slain('an undead guardian');
    expect(enc()).toBeUndefined();
  });
});
