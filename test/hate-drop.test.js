// test/hate-drop.test.js — the hate model's inferred "hate drop" (docs: a boss script sets its current target's hate to 1%).
// Nothing is logged when it happens; the boss just turns to someone else. HateModel.onMobSwing watches who the mob swings at
// and, when the mob's scripted-mechanics row says it drops hate, cuts the old target to max(1, floor(hate x pct / 100)) once
// the switch is confirmed (2 distinct log seconds on the new target, no swing back at the old one). Two tiers: the model
// driven directly, and one end-to-end run through real log lines with a scripted-mechanics dataset loaded.
// Names are invented.
//
// Run: npx vitest run test/hate-drop.test.js

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let agent;
beforeAll(() => { agent = createRequire(import.meta.url)('../packages/wolfpack-logsync/index.js'); });
afterEach(() => { agent._overlayTuningForTest({}); agent._questScriptedResetForTest(); });

const MOB = 'Warlord Gintolaken';
const T0 = Date.parse('2026-09-30T22:00:00Z');
const t = (sec) => T0 + sec * 1000;
const DROP = { hateDrop: true, pct: 1 };
const model = () => new agent.HateModel({ spellHate: () => null, mobMaxHp: () => null, mobLevel: () => null, swingK: () => 0.5 });
// A list with these hates (the model has no public setter; the fields are the model's own).
function seed(m, hates) {
  const list = m._list(MOB, t(0), true);
  for (const [name, h] of Object.entries(hates)) m._ensure(list, name, t(0), null).hate = h;
  return list;
}
const hateOf = (m, name) => m.lists.get(agent.HateModel._key(MOB)).entries.get(name).hate;
const swings = (m, who, secs, opts) => secs.forEach(s => m.onMobSwing(MOB, who, t(s), opts));
const TANK = 'Aldenmar', SECOND = 'Brackwyn', THIRD = 'Corvale';

describe('onMobSwing — the model', () => {
  it('cuts the old target to 1% once the mob has swung at the new one in two distinct seconds', () => {
    const m = model();
    seed(m, { [TANK]: 60000, [SECOND]: 30000, [THIRD]: 10000 });
    swings(m, TANK, [1, 2, 3], DROP);
    swings(m, SECOND, [4, 5], DROP);
    expect(hateOf(m, TANK)).toBe(600);
    expect(hateOf(m, SECOND)).toBe(30000);
    expect(hateOf(m, THIRD)).toBe(10000);
    expect(m.notes.some(n => n.kind === 'hate_drop' && n.player === TANK && n.est === true)).toBe(true);
    expect(m.lists.get(agent.HateModel._key(MOB)).entries.get(TANK).est.has('hate_drop')).toBe(true);
  });

  it('a stray swing at another player between swings at the tank changes nothing (rampage shape)', () => {
    const m = model();
    seed(m, { [TANK]: 60000, [SECOND]: 30000 });
    swings(m, TANK, [1, 2], DROP);
    swings(m, SECOND, [3], DROP);
    swings(m, TANK, [4], DROP);
    swings(m, SECOND, [5], DROP);
    swings(m, TANK, [6], DROP);
    expect(hateOf(m, TANK)).toBe(60000);
    expect(m.notes.length).toBe(0);
  });

  it('two swings at the new target in the SAME second are not confirmed yet', () => {
    const m = model();
    seed(m, { [TANK]: 60000, [SECOND]: 30000 });
    swings(m, TANK, [1], DROP);
    swings(m, SECOND, [5, 5, 5], DROP);
    expect(hateOf(m, TANK)).toBe(60000);
    swings(m, SECOND, [6], DROP);
    expect(hateOf(m, TANK)).toBe(600);
  });

  it('a taunt already put the new target on top: the model agrees with the server, nothing is cut', () => {
    const m = model();
    seed(m, { [TANK]: 60000, [SECOND]: 30000 });
    swings(m, TANK, [1], DROP);
    m.onTauntSuccess(SECOND, MOB, t(3));
    expect(hateOf(m, SECOND)).toBe(60010);
    swings(m, SECOND, [4, 5], DROP);
    expect(hateOf(m, TANK)).toBe(60000);
  });

  it('without hateDrop it only tracks', () => {
    const m = model();
    seed(m, { [TANK]: 60000, [SECOND]: 30000 });
    swings(m, TANK, [1], null);
    swings(m, SECOND, [4, 5, 6], null);
    expect(hateOf(m, TANK)).toBe(60000);
    expect(m.notes.length).toBe(0);
  });

  it('the old target dying before the switch confirms throws nothing and re-creates nothing', () => {
    const m = model();
    seed(m, { [TANK]: 60000, [SECOND]: 30000 });
    swings(m, TANK, [1], DROP);
    m.onPlayerDeath(TANK, t(2));
    expect(() => swings(m, SECOND, [4, 5], DROP)).not.toThrow();
    expect(m.lists.get(agent.HateModel._key(MOB)).entries.has(TANK)).toBe(false);
    expect(hateOf(m, SECOND)).toBe(30000);
  });

  it('floors at 1: hate 50 -> 1 (floor 0.5 is 0, the model keeps 1)', () => {
    const m = model();
    seed(m, { [TANK]: 50, [SECOND]: 30 });
    swings(m, TANK, [1], DROP);
    swings(m, SECOND, [4, 5], DROP);
    expect(hateOf(m, TANK)).toBe(1);
  });

  it('uses the mechanic row pct, and never builds a list from a swing', () => {
    const m = model();
    m.onMobSwing(MOB, TANK, t(1), DROP);
    expect(m.lists.size).toBe(0);
    seed(m, { [TANK]: 1000, [SECOND]: 500 });
    swings(m, TANK, [1], { hateDrop: true, pct: 5 });
    swings(m, SECOND, [3, 4], { hateDrop: true, pct: 5 });
    expect(hateOf(m, TANK)).toBe(50);
  });

  it('a new target with no entry gets the baseline one, and the old target still falls', () => {
    const m = model();
    seed(m, { [TANK]: 60000 });
    swings(m, TANK, [1], DROP);
    swings(m, THIRD, [4, 5], DROP);
    expect(hateOf(m, TANK)).toBe(600);
    expect(hateOf(m, THIRD)).toBe(20);
  });

  it('the tracking is gone with the list (mob death), so a switch is not carried to the next one', () => {
    const m = model();
    seed(m, { [TANK]: 60000, [SECOND]: 30000 });
    swings(m, TANK, [1], DROP);
    swings(m, SECOND, [3], DROP);
    m.onMobDeath(MOB);
    seed(m, { [TANK]: 60000, [SECOND]: 30000 });
    swings(m, SECOND, [8], DROP);
    expect(hateOf(m, TANK)).toBe(60000);
  });

  it('flag_hate_drop_infer = 0 turns the cut off; absent or non-numeric leaves it on', () => {
    for (const [tuning, want] of [[{ flag_hate_drop_infer: 0 }, 60000], [{}, 600], [{ flag_hate_drop_infer: 'off' }, 600], [{ flag_hate_drop_infer: 1 }, 600]]) {
      agent._overlayTuningForTest(tuning);
      const m = model();
      seed(m, { [TANK]: 60000, [SECOND]: 30000 });
      swings(m, TANK, [1], DROP);
      swings(m, SECOND, [4, 5], DROP);
      expect(hateOf(m, TANK)).toBe(want);
    }
  });
});

describe('end to end — log lines and the scripted-mechanics dataset', () => {
  const line = (sec, text) => `[Wed Sep 30 22:${String(Math.floor(sec / 60) + 8).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')} 2026] ${text}`;
  let lastMs = 0;
  function feed(b, sec, text) {
    const l = line(sec, text);
    lastMs = agent.parseEqTimestamp(l).getTime();
    b._threatLine(l);
    const ev = agent.parseEvent(l, agent.parseEqTimestamp(l));
    if (ev) b.add(ev);
  }
  const load = (rows) => {
    const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hd-')), 'qs.json');
    fs.writeFileSync(f, JSON.stringify({ fetched_at: '2026-12-01T00:00:00Z', entries: [], mechanics: rows }));
    expect(agent.loadQuestScriptedFromDisk(f)).toBe(true);
  };
  const GINT = { zone: 'poearthb', npc_id: null, npc_name: MOB, script: 'poearthb/#Warlord_Gintolaken.lua', mechanics: [{ type: 'hate_drop', pct: 1, every_s: 45, script: 'poearthb/#Warlord_Gintolaken.lua:35' }] };
  function fight(b) {
    b.hate.swingK = () => 0.5;
    for (let i = 0; i < 6; i++) feed(b, i, `Brackwyn hits ${MOB} for 600 points of damage.`);
    feed(b, 6, `Corvale hits ${MOB} for 600 points of damage.`);
  }
  const entry = (b, name) => (b.hate.snapshot(lastMs).find(l => l.mob === MOB) || { entries: [] }).entries.find(e => e.name === name);

  it('the tank falls to 1% after the boss turns to the second player', () => {
    load([GINT]);
    const b = new agent.EncounterBuilder({ character: 'Zarrin' });
    fight(b);
    const before = entry(b, 'Brackwyn').hate;
    expect(before).toBeGreaterThan(1000);
    feed(b, 10, `${MOB} hits Brackwyn for 900 points of damage.`);
    feed(b, 11, `${MOB} tries to hit Brackwyn, but misses!`);
    feed(b, 20, `${MOB} hits Corvale for 700 points of damage.`);
    expect(entry(b, 'Brackwyn').hate).toBe(before);   // one second on the new target: not yet
    feed(b, 21, `${MOB} tries to hit Corvale, but Corvale dodges!`);
    expect(entry(b, 'Brackwyn').hate).toBe(Math.max(1, Math.floor(before / 100)));
    expect(entry(b, 'Corvale').hate).toBeLessThan(before);
  });

  it('a mob with no hate_drop row keeps the old target as it was', () => {
    load([Object.assign({}, GINT, { npc_name: 'Someone Else' })]);
    const b = new agent.EncounterBuilder({ character: 'Zarrin' });
    fight(b);
    const before = entry(b, 'Brackwyn').hate;
    feed(b, 10, `${MOB} hits Brackwyn for 900 points of damage.`);
    feed(b, 20, `${MOB} hits Corvale for 700 points of damage.`);
    feed(b, 21, `${MOB} hits Corvale for 700 points of damage.`);
    expect(entry(b, 'Brackwyn').hate).toBe(before);
  });

  it('YOU as the target counts as the observer', () => {
    load([GINT]);
    const b = new agent.EncounterBuilder({ character: 'Zarrin' });
    b.hate.swingK = () => 0.5;
    for (let i = 0; i < 6; i++) feed(b, i, `You slash ${MOB} for 600 points of damage.`);
    feed(b, 6, `Corvale hits ${MOB} for 600 points of damage.`);
    const before = entry(b, 'Zarrin').hate;
    expect(before).toBeGreaterThan(1000);
    feed(b, 10, `${MOB} hits YOU for 900 points of damage.`);
    feed(b, 20, `${MOB} tries to hit Corvale, but misses!`);
    feed(b, 21, `${MOB} hits Corvale for 700 points of damage.`);
    expect(entry(b, 'Zarrin').hate).toBe(Math.floor(before / 100));
  });
});
