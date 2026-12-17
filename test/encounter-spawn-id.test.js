// The twelve Rathe Councilmen are ONE npc, so a fight keyed by name pools them. The agent now tells the bot WHICH spawn the
// uploader fought: damage is counted per spawn id only while the uploader's live Zeal target is the defender, and the id that
// took the most goes out as encounter.target_spawn_id. A replayed (silent) builder and an untargeted fight send none.
//
// Runs the real EncounterBuilder over the real parser. Names are invented except the mob, which is the catalog's.
//
// Run: npx vitest run test/encounter-spawn-id.test.js

import { describe, it, expect, afterEach } from 'vitest';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const agent = require('../packages/wolfpack-logsync/index.js');
const { EncounterBuilder } = agent;

const ME = 'Aldenmar';
const MOB = 'A Rathe Councilman';
const L = (sec, msg) => `[Thu Dec 17 02:10:${String(sec).padStart(2, '0')} 2026] ${msg}`;
const hit = (sec, amt) => L(sec, `${ME} slashes ${MOB} for ${amt} points of damage.`);

const run = ({ silent = false, target, lines }) => {
  const out = [];
  const b = new EncounterBuilder({ character: ME, silent, onFlush: p => out.push(p) });
  for (const line of lines) {
    if (typeof line === 'function') { line(); continue; }
    const ev = agent.parseEvent(line, agent.parseEqTimestamp(line));
    if (ev) b.add(ev);
  }
  return { b, out };
};
const setTarget = (name, id) => () => agent._setZealStateForTest(ME, { target_name: name, target_id: id });

afterEach(() => agent._setZealStateForTest(ME, null));

describe('per-spawn damage on the builder', () => {
  it('accumulates damage per spawn id while the uploader targets the defender, and the top id wins', () => {
    const { b } = run({ lines: [
      setTarget(MOB, 111), hit(1, 1000), hit(2, 1000),
      setTarget(MOB, 222), hit(3, 5000),
    ] });
    expect(b._topSpawnId(MOB)).toBe(222);
    expect([...b._spawnDmg.get(MOB.toLowerCase())]).toEqual([[111, 2000], [222, 5000]]);
  });

  it('ignores damage while the target is a different mob, has no id, or id 0 ("no target")', () => {
    const { b } = run({ lines: [
      setTarget('A Rathe Archer', 333), hit(1, 1000),
      setTarget(MOB, 0), hit(2, 1000),
      setTarget(MOB, null), hit(3, 1000),
    ] });
    expect(b._topSpawnId(MOB)).toBeUndefined();
  });

  it('a silent (replay) builder counts nothing', () => {
    const { b } = run({ silent: true, lines: [setTarget(MOB, 111), hit(1, 1000), hit(2, 1000)] });
    expect(b._topSpawnId(MOB)).toBeUndefined();
  });

  it('reset() clears it for the next fight', () => {
    const { b } = run({ lines: [setTarget(MOB, 111), hit(1, 1000)] });
    expect(b._topSpawnId(MOB)).toBe(111);
    b.reset();
    expect(b._topSpawnId(MOB)).toBeUndefined();
  });
});

describe('payload.encounter.target_spawn_id', () => {
  const fight = (silent, withTarget) => {
    const lines = [];
    if (withTarget) lines.push(setTarget(MOB, 4242));
    // 14 x 9000 clears the boss-kill share gate (100k); the parser drops single hits far above 10k as noise.
    for (let i = 0; i < 14; i++) lines.push(hit(i, 9000));
    lines.push(L(30, `${MOB} has been slain by ${ME}!`));
    const { b, out } = run({ silent, lines });
    b.flush();
    return out;
  };

  it('is sent when the uploader targeted the boss', () => {
    const out = fight(false, true);
    expect(out.length).toBe(1);
    expect(out[0].encounter.boss_name).toBe(MOB);
    expect(out[0].encounter.target_spawn_id).toBe(4242);
  });

  it('is absent (not 0, not null) when nothing was proven', () => {
    const out = fight(false, false);
    expect(out.length).toBe(1);
    expect('target_spawn_id' in out[0].encounter && out[0].encounter.target_spawn_id !== undefined).toBe(false);
  });

  it('is absent from a silent builder even with a target', () => {
    const out = fight(true, true);
    for (const p of out) expect(p.encounter.target_spawn_id).toBeUndefined();
  });
});

describe('Zeal death list ends the fight on the exact spawn', () => {
  const fightOn = (ids) => {
    const lines = [];
    let s = 0;
    for (const [id, n] of ids) { lines.push(setTarget(MOB, id)); for (let i = 0; i < n; i++) lines.push(hit(s++, 9000)); }
    return run({ lines });
  };

  it('a different councilman dying does not cut the fight', () => {
    const { b, out } = fightOn([[111, 12]]);
    expect(b.noteZealSpawnDead(MOB, 222)).toBe(false);
    expect(out.length).toBe(0);
  });

  it('the raider\'s own most-hit councilman dying flushes the fight as a kill', () => {
    const { b, out } = fightOn([[111, 12], [222, 2]]);
    expect(b.noteZealSpawnDead(MOB, 111)).toBe(true);
    expect(out.length).toBe(1);
    expect(out[0].encounter.target_spawn_id).toBe(111);
  });

  it('refuses id 0, a missing id and an empty fight', () => {
    const { b } = fightOn([[111, 12]]);
    expect(b.noteZealSpawnDead(MOB, 0)).toBe(false);
    expect(b.noteZealSpawnDead(MOB, null)).toBe(false);
    const empty = new EncounterBuilder({ character: ME, onFlush: () => {} });
    expect(empty.noteZealSpawnDead(MOB, 111)).toBe(false);
  });

  it('the death list reaches the live builder after the settle delay, names normalised', async () => {
    const { vi } = await import('vitest');
    vi.useFakeTimers();
    try {
      const { out } = fightOn([[111, 12]]);
      agent._zealDeathsFromState(ME, { zone: 222, deaths: [{ spawn_id: 222, name: 'A_Rathe_Councilman00', type: 1, at: 1 }] }, 2);
      agent._zealDeathsFromState(ME, { zone: 222, deaths: [{ spawn_id: 111, name: '#A Rathe Councilman', type: 1, at: 3 }] }, 4);
      expect(out.length).toBe(0);
      vi.advanceTimersByTime(1600);
      expect(out.length).toBe(1);
      expect(out[0].encounter.target_spawn_id).toBe(111);
    } finally { vi.useRealTimers(); }
  });
});
