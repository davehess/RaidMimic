// test/hate-pipe-melee.test.js — the hate model's own-swing feed from Zeal's melee pipe message (type 11, /pipemelee).
// The agent keeps working from log lines alone; while the message is arriving, the observer's own swing and special-attack
// log lines stand down (they are the same swings) and the message feeds the model instead. Other players stay on the log.
// Everything runs against the real agent: records go in through _pipeMeleeIngest (what Mimic's batch reaches) and log
// lines through the same path the live tail uses. Time is injected: the model's wall clock is `clock`, and pipe/log
// times share one base so list expiry never mixes eras. Names are invented.
//
// Run: npx vitest run test/hate-pipe-melee.test.js

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';

let agent, BASE;
beforeAll(() => {
  agent = createRequire(import.meta.url)('../packages/wolfpack-logsync/index.js');
  BASE = agent.parseEqTimestamp(line(0, 'x')).getTime();
});

const line = (sec, text) => `[Wed Sep 30 22:${String(Math.floor(sec / 60) + 8).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')} 2026] ${text}`;
const MOB = 'a Shissar acolyte';
let clock = 0;
let n = 0;
const NAMES = ['Aldenmar', 'Brackwyn', 'Corvale', 'Rethlan', 'Nyssara', 'Zarrin', 'Taldrith', 'Vessane', 'Orlenne', 'Quillon', 'Harwick', 'Sorrel'];
// A fresh character per test: live builders accumulate for the life of the module, and a record reaches every live builder of that name.
function mk() {
  const b = new agent.EncounterBuilder({ character: NAMES[n++ % NAMES.length] });
  b.hate.now = () => clock;
  return b;
}
function feed(b, sec, text) {
  const l = line(sec, text);
  const ms = agent.parseEqTimestamp(l).getTime();
  clock = ms;
  b._threatLine(l);
  const ev = agent.parseEvent(l, agent.parseEqTimestamp(l));
  if (ev) b.add(ev);
}
// One type 11 record as Mimic forwards it (the keys _zealMeleeNote sends), arriving `sec` seconds after BASE.
function pipe(b, sec, o) {
  clock = BASE + sec * 1000;
  return agent._pipeMeleeIngest([Object.assign({ character: b.character, at: clock, hand: 'primary', result: 'hit', damage: 0, skill_type: 1, target: MOB, anim: null }, o)]);
}
// The hate model's rules: a new entry starts at 20; a swing adds round(typical hit x 0.63 x scale). Until 3 normal hits are
// in the window the first hit stands in as the typical hit, and every test here feeds fewer than 3, so typical = 100 (or 300).
const START = 20, K = 0.63;
const swing = (typical, scale = 1) => Math.round(typical * K * scale);   // 100 -> 63; off hand (0.5) -> 32 (31.5 rounds up)
const snap = (b, sec) => b.hate.snapshot(BASE + sec * 1000);
const me = (b, sec) => (snap(b, sec)[0] || { entries: [] }).entries.find(e => e.name === b.character);

describe('weapon swings from the pipe', () => {
  it('a primary hit and a primary miss each add the per-swing hate', () => {
    const b = mk();
    pipe(b, 0, { damage: 100 });
    expect(me(b, 0).hate).toBe(START + swing(100));
    expect(me(b, 0).damage).toBe(100);
    pipe(b, 1, { result: 'miss', damage: 0 });
    expect(me(b, 1).hate).toBe(START + 2 * swing(100));
    expect(me(b, 1).damage).toBe(100);
    expect(me(b, 1).est).toContain('swing');
  });
  it('an off-hand swing adds half', () => {
    const b = mk();
    pipe(b, 0, { damage: 100 });
    pipe(b, 1, { hand: 'secondary', result: 'miss' });
    expect(me(b, 1).hate).toBe(START + swing(100) + swing(100, 0.5));
  });
  it('an off-hand swing with anim 6 is a weapon swing whatever the skill says, and without anim 6 skill 4 is a special', () => {
    const b = mk();
    pipe(b, 0, { damage: 100 });
    pipe(b, 1, { hand: 'secondary', skill_type: 4, anim: 6, result: 'miss' });
    const afterMiss = START + swing(100) + swing(100, 0.5);
    expect(me(b, 1).hate).toBe(afterMiss);
    pipe(b, 2, { hand: 'secondary', skill_type: 4, anim: null, result: 'miss' });
    expect(me(b, 2).hate).toBe(afterMiss);   // a missed special adds nothing
    pipe(b, 3, { hand: 'secondary', skill_type: 4, anim: 6, damage: 60 });
    expect(me(b, 3).hate).toBe(afterMiss + swing(100, 0.5));   // a weapon hit adds the off-hand swing estimate (the first hit, 100, still stands in), not the 60 damage
  });
});

describe('special attacks from the pipe', () => {
  it('a kick animation on a weapon skill id is a kick: it adds its damage, not the swing estimate', () => {
    const b = mk();
    pipe(b, 0, { damage: 100 });
    pipe(b, 1, { skill_type: 1, anim: 1, damage: 80 });
    expect(me(b, 1).hate).toBe(START + swing(100) + 80);
    expect(me(b, 1).est).toContain('special');
    pipe(b, 2, { skill_type: 3, anim: 11, damage: 40 });
    expect(me(b, 2).hate).toBe(START + swing(100) + 80 + 40);
  });
  it('backstab and bash are specials; a missed one adds nothing', () => {
    const b = mk();
    pipe(b, 0, { damage: 100 });
    pipe(b, 1, { skill_type: 8, damage: 300 });
    expect(me(b, 1).hate).toBe(START + swing(100) + 300);
    pipe(b, 2, { skill_type: 10, damage: 50 });
    expect(me(b, 2).hate).toBe(START + swing(100) + 350);
    pipe(b, 3, { skill_type: 10, result: 'dodge', damage: 0 });
    expect(me(b, 3).hate).toBe(START + swing(100) + 350);
  });
});

describe('the log path steps aside while the pipe is feeding', () => {
  it('own swing, miss and special lines add nothing', () => {
    const b = mk();
    pipe(b, 0, { damage: 100 });
    feed(b, 1, `You slash ${MOB} for 100 points of damage.`);
    feed(b, 2, `You try to slash ${MOB}, but miss!`);
    feed(b, 3, `You bash ${MOB} for 80 points of damage.`);
    expect(me(b, 3).hate).toBe(START + swing(100));
    expect(me(b, 3).damage).toBe(100);
  });
  it('a quiet gap between fights keeps the pipe in charge (no double count at the next pull)', () => {
    const b = mk();
    pipe(b, 0, { damage: 100 });
    // Five minutes later the next fight starts: the log shows the swing before Mimic's next batch of pipe records.
    feed(b, 300, `You slash ${MOB} for 100 points of damage.`);
    expect(me(b, 300).hate).toBe(START + swing(100));
    pipe(b, 302, { damage: 100 });
    expect(me(b, 302).hate).toBe(START + 2 * swing(100));
    expect(me(b, 302).damage).toBe(200);
  });
  it('the log takes back over after 15 seconds of own swings with no pipe message', () => {
    const b = mk();
    pipe(b, 0, { damage: 100 });
    feed(b, 300, `You slash ${MOB} for 100 points of damage.`);   // first own log swing since the pipe: skipped
    feed(b, 310, `You slash ${MOB} for 100 points of damage.`);   // 10 s into the run: still skipped
    expect(me(b, 310).hate).toBe(START + swing(100));
    feed(b, 316, `You slash ${MOB} for 100 points of damage.`);   // 16 s with no pipe message: the log counts
    expect(me(b, 316).hate).toBe(START + 2 * swing(100));
  });
  it('a pipe message inside the run starts it over', () => {
    const b = mk();
    pipe(b, 0, { damage: 100 });
    feed(b, 300, `You slash ${MOB} for 100 points of damage.`);
    pipe(b, 310, { damage: 100 });
    feed(b, 320, `You slash ${MOB} for 100 points of damage.`);   // 20 s after the run began, but only 10 s since the pipe
    expect(me(b, 320).hate).toBe(START + 2 * swing(100));   // two pipe swings only; the log swing at 320 is skipped
  });
  it('another player\'s swings stay on the log', () => {
    const b = mk();
    pipe(b, 0, { damage: 100 });
    feed(b, 1, `Brackwyn hits ${MOB} for 300 points of damage.`);
    feed(b, 2, `Brackwyn tries to hit ${MOB}, but misses!`);
    const e = snap(b, 2)[0].entries.find(x => x.name === 'Brackwyn');
    expect(e.hate).toBe(START + 2 * swing(300));   // the hit and the miss each add round(300 x 0.63); the first hit stands in
    expect(e.damage).toBe(300);
  });
  it('a message with no usable target still stands the log down (nothing is credited twice)', () => {
    const b = mk();
    pipe(b, 0, { target: undefined, damage: 100 });   // no name, no Zeal target: nothing to credit, but the pipe is alive
    feed(b, 1, `You slash ${MOB} for 100 points of damage.`);
    expect(snap(b, 1)).toEqual([]);
  });
});

describe('malformed messages and the snapshot', () => {
  it('a malformed record is ignored without throwing', () => {
    const b = mk();
    expect(() => agent._pipeMeleeIngest([null, 5, 'x', {}, { character: 7 }, { character: b.character, at: 'soon' }])).not.toThrow();
    expect(() => pipe(b, 0, { hand: 42, result: {}, damage: 'abc', skill_type: {}, anim: 'zz', target: 7 })).not.toThrow();
    expect(() => b.hate.onOwnMelee(b.character, MOB, null, BASE)).not.toThrow();
    expect(() => b.hate.onOwnMelee(b.character, MOB, { skill: 'x', anim: {}, damage: -5 }, BASE)).not.toThrow();
    const e = me(b, 1);
    if (e) expect(Number.isFinite(e.hate)).toBe(true);
  });
  it('the snapshot says which source feeds the own swings', () => {
    const b = mk();
    feed(b, 0, `You slash ${MOB} for 100 points of damage.`);
    expect(snap(b, 0)[0].own_melee_source).toBe('log');
    pipe(b, 1, { damage: 100 });
    expect(snap(b, 1)[0].own_melee_source).toBe('pipe');
    clock = BASE + 120 * 1000;   // quiet time alone changes nothing
    expect(snap(b, 120)[0].own_melee_source).toBe('pipe');
    feed(b, 130, `You slash ${MOB} for 100 points of damage.`);
    feed(b, 146, `You slash ${MOB} for 100 points of damage.`);   // 16 s of own log swings, no pipe message
    expect(snap(b, 146)[0].own_melee_source).toBe('log');
  });
});
