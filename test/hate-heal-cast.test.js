// test/hate-heal-cast.test.js — a healer's own heal cast adds heal hate (agent 4.1.20), and a baseline-only row reads
// "no hate yet" in the threat view.
// On this server a healer's log never carries the amount healed: only the healed player sees "You have been healed for N".
// The hate model counted a heal only from a line naming healer AND amount, so a healer on their own PC had no heal hate.
// The cast is what the healer's Mimic knows: the spell, the player targeted when it began (Zeal), the catalog's heal
// amount. It is counted when the cast time has run out, and dropped on a fizzle, an interrupt, out of range or no line of
// sight. Everything runs against the real agent through the log path the live tail uses. Names are invented.
//
// Run: npx vitest run test/hate-heal-cast.test.js

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { createRequire } from 'node:module';

const req = createRequire(import.meta.url);
const { mobKey } = req('../utils/hateMerge.js');
let agent;
beforeAll(() => { agent = req('../packages/wolfpack-logsync/index.js'); });

const MOB = 'A Rathe Councilman';
const BOSS = 'Warlord Gintolaken';
const BASE = 20;
const CH = 750;   // half of the server's 1500 cap: a Complete Heal is far past it
const line = (sec, text) => `[Wed Sep 30 22:${String(Math.floor(sec / 60) + 8).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')} 2026] ${text}`;
let lastMs = 0;
function feed(b, sec, text) {
  const l = line(sec, text);
  lastMs = agent.parseEqTimestamp(l).getTime();
  b._threatLine(l);
  const ev = agent.parseEvent(l, agent.parseEqTimestamp(l));
  if (ev) b.add(ev);
}
const NAMES = ['Aldenmar', 'Corvale', 'Rethlan', 'Nyssara', 'Zarrin', 'Taldrith', 'Vessane', 'Orlenne', 'Quillon', 'Harwick', 'Sorrel', 'Pellam',
  'Dunmere', 'Ysolde', 'Garrick', 'Ilvane', 'Marwen', 'Osric', 'Perrin', 'Tamsin', 'Ulric', 'Wynne', 'Xandor', 'Yarrow'];
let n = 0;
function mk() {
  const b = new agent.EncounterBuilder({ character: NAMES[n++ % NAMES.length] });
  b.hate.swingK = () => 0.5;
  b.hate.mobMaxHp = () => null;
  b.hate.playerLevel = () => 65;
  return b;
}
const target = (b, name, id) => agent._setZealStateForTest(b.character, { target_name: name, target_id: id, updatedAt: Date.now() });
const CATALOG = [
  { name: 'Complete Heal', heal: 7500, heal_fixed: true, cast_ms: 10000 },
  { name: 'Remedy', heal: 438, heal_fixed: false, cast_ms: 1800 },
  { name: 'Celestial Healing', cast_ms: 3500 },                       // a heal over time: no catalog amount
];
beforeEach(() => { agent._overlayTuningForTest({}); agent._setSpellCatalogForTest(CATALOG); agent._statsForTest().hateMerged = null; });
afterEach(() => { agent._overlayTuningForTest({}); agent._setSpellCatalogForTest([]); agent._statsForTest().hateMerged = null;
  for (const c of NAMES) agent._setZealStateForTest(c, null); });

const hateOf = (b, mob, who = b.character) => {
  const l = b.hate.snapshot(lastMs).find(x => x.mob.toLowerCase() === mob.toLowerCase());
  const e = l && l.entries.find(x => x.name === who);
  return e ? e.hate : null;
};
// The tank is on the boss's list (and a second mob's), the healer targets the tank and casts.
function tanked(b) {
  feed(b, 0, `Brackwyn hits ${BOSS} for 1000 points of damage.`);
  feed(b, 1, `Brackwyn hits ${MOB} for 1000 points of damage.`);
  target(b, 'Brackwyn', 77);
}

describe('an own heal cast adds heal hate when its cast time has run out', () => {
  it('a Complete Heal on the tank: half the capped heal hate on every list that holds the tank, a second after the cast ends', () => {
    const b = mk();
    tanked(b);
    feed(b, 2, 'You begin casting Complete Heal.');
    feed(b, 6, `Brackwyn hits ${BOSS} for 10 points of damage.`);
    expect(hateOf(b, BOSS)).toBeNull();                               // still casting
    feed(b, 12, `Brackwyn hits ${BOSS} for 10 points of damage.`);    // the second the cast ends in: an interrupt can still arrive
    expect(hateOf(b, BOSS)).toBeNull();
    feed(b, 13, `Brackwyn hits ${BOSS} for 10 points of damage.`);
    expect(hateOf(b, BOSS)).toBe(BASE + CH);
    expect(hateOf(b, MOB)).toBe(BASE + CH);                           // the server adds heal hate on every mob that hates the healed player
    const e = b.hate.snapshot(lastMs).find(x => x.mob === BOSS).entries.find(x => x.name === b.character);
    expect(e.est).toContain('heal');
  });
  it('a small heal counts its own amount: 1 + two thirds of the catalog heal, halved', () => {
    const b = mk();
    tanked(b);
    feed(b, 2, 'You begin casting Remedy.');
    feed(b, 5, `Brackwyn hits ${BOSS} for 10 points of damage.`);
    expect(hateOf(b, BOSS)).toBe(BASE + 0.5 * (1 + Math.floor(2 * 438 / 3)));
  });
  it('each cast counts once, and a chain adds up', () => {
    const b = mk();
    tanked(b);
    feed(b, 2, 'You begin casting Complete Heal.');
    feed(b, 14, 'You begin casting Complete Heal.');
    feed(b, 26, `Brackwyn hits ${BOSS} for 10 points of damage.`);
    feed(b, 27, `Brackwyn hits ${BOSS} for 10 points of damage.`);
    expect(hateOf(b, BOSS)).toBe(BASE + 2 * CH);
  });
});

describe('a cast that did not land adds nothing', () => {
  const never = (failLine, atSec) => {
    const b = mk();
    tanked(b);
    feed(b, 2, 'You begin casting Complete Heal.');
    feed(b, atSec, failLine);
    feed(b, 20, `Brackwyn hits ${BOSS} for 10 points of damage.`);
    return hateOf(b, BOSS);
  };
  it('interrupted mid-cast', () => { expect(never('Your spell is interrupted.', 8)).toBeNull(); });
  it('fizzled at the start', () => { expect(never('Your spell fizzles!', 2)).toBeNull(); });
  it('interrupted in the very second the cast would have ended', () => { expect(never('Your spell is interrupted.', 12)).toBeNull(); });
  it('the target was out of range when the cast ended', () => { expect(never('Your target is out of range, get closer!', 12)).toBeNull(); });
  it('no line of sight when the cast ended', () => { expect(never('You cannot see your target.', 12)).toBeNull(); });
  it('a LATER spell failing does not take back a heal that landed', () => {
    const b = mk();
    tanked(b);
    feed(b, 2, 'You begin casting Complete Heal.');
    feed(b, 14, 'Your spell fizzles!');                                // the next cast, two seconds after the heal landed
    feed(b, 15, `Brackwyn hits ${BOSS} for 10 points of damage.`);
    expect(hateOf(b, BOSS)).toBe(BASE + CH);
  });
  it('zoning drops a heal still in flight', () => {
    const b = mk();
    tanked(b);
    feed(b, 2, 'You begin casting Complete Heal.');
    feed(b, 5, 'LOADING, PLEASE WAIT...');
    feed(b, 20, `Brackwyn hits ${BOSS} for 10 points of damage.`);
    expect(hateOf(b, BOSS)).toBeNull();
  });
});

describe('what is not counted', () => {
  const cast = (setup, spell = 'Complete Heal') => {
    const b = mk();
    tanked(b);
    setup(b);
    feed(b, 2, `You begin casting ${spell}.`);
    feed(b, 20, `Brackwyn hits ${BOSS} for 10 points of damage.`);
    return hateOf(b, BOSS);
  };
  it('a heal aimed at a mob', () => { expect(cast(b => target(b, BOSS, 9))).toBeNull(); });
  it('no Zeal target at all', () => { expect(cast(b => agent._setZealStateForTest(b.character, null))).toBeNull(); });
  it('a Zeal target that has gone stale', () => {
    expect(cast(b => agent._setZealStateForTest(b.character, { target_name: 'Brackwyn', target_id: 77, updatedAt: Date.now() - 60_000 }))).toBeNull();
  });
  it('a heal with no catalog amount (a heal over time)', () => { expect(cast(() => {}, 'Celestial Healing')).toBeNull(); });
  it('a heal on someone no mob hates', () => { expect(cast(b => target(b, 'Halvard', 78))).toBeNull(); });
  it('switched off by tuning flag_hate_heal_cast = 0, and only by 0', () => {
    expect(cast(() => agent._overlayTuningForTest({ flag_hate_heal_cast: 0 }))).toBeNull();
    expect(cast(() => agent._overlayTuningForTest({ flag_hate_heal_cast: 1 }))).toBe(BASE + CH);
    expect(cast(() => agent._overlayTuningForTest({}))).toBe(BASE + CH);
  });
});

describe('one heal is never counted twice', () => {
  it('a log line for the same heal after the cast was counted adds nothing', () => {
    const b = mk();
    tanked(b);
    feed(b, 2, 'You begin casting Complete Heal.');
    feed(b, 13, `Brackwyn hits ${BOSS} for 10 points of damage.`);
    feed(b, 13, `Brackwyn has been healed by ${b.character} for 5000 points.`);
    expect(hateOf(b, BOSS)).toBe(BASE + CH);
  });
  it('a log line that arrives first carries the real amount and replaces the waiting cast', () => {
    const b = mk();
    tanked(b);
    feed(b, 2, 'You begin casting Complete Heal.');
    feed(b, 12, `Brackwyn has been healed by ${b.character} for 300 points.`);   // the tank was nearly full
    feed(b, 20, `Brackwyn hits ${BOSS} for 10 points of damage.`);
    expect(hateOf(b, BOSS)).toBe(BASE + 0.5 * (1 + 200));
  });
  it('another healer\'s line is still counted for them', () => {
    const b = mk();
    tanked(b);
    feed(b, 2, 'You begin casting Complete Heal.');
    feed(b, 12, 'Brackwyn has been healed by Ostrin for 900 points.');
    feed(b, 13, `Brackwyn hits ${BOSS} for 10 points of damage.`);
    expect(hateOf(b, BOSS, 'Ostrin')).toBe(BASE + 0.5 * 601);
    expect(hateOf(b, BOSS)).toBe(BASE + CH);
  });
});

// Execution trial 2026-12-13: these three lines of the code were not guarded by any assertion.
describe('limits on a heal that is waiting for its cast time', () => {
  it('zoning drops it even when the tank is back on a list before it would have landed', () => {
    const b = mk();
    tanked(b);
    feed(b, 2, 'You begin casting Complete Heal.');
    feed(b, 5, 'LOADING, PLEASE WAIT...');
    feed(b, 6, `Brackwyn hits ${BOSS} for 1000 points of damage.`);     // the tank is on the boss's list again
    feed(b, 14, `Brackwyn hits ${BOSS} for 10 points of damage.`);
    expect(hateOf(b, BOSS)).toBeNull();
  });
  it('a log that went quiet for over a minute counts nothing: too late to place it on the lists of that moment', () => {
    const b = mk();
    tanked(b);
    feed(b, 2, 'You begin casting Complete Heal.');                    // would land at 12
    feed(b, 100, `Brackwyn hits ${BOSS} for 10 points of damage.`);
    expect(hateOf(b, BOSS)).toBeNull();
  });
  // Flame trial 2026-12-13: no interrupt line is printed on a death, and the cast flushed later put the dead healer back
  // at the top of the list.
  it('the healer dying mid-cast drops the heal: a dead healer is not put back on the list', () => {
    const b = mk();
    tanked(b);
    feed(b, 1, `You slash ${BOSS} for 100 points of damage.`);         // the healer has hate of their own
    feed(b, 2, 'You begin casting Complete Heal.');
    feed(b, 5, `You have been slain by ${BOSS}!`);
    feed(b, 14, `Brackwyn hits ${BOSS} for 10 points of damage.`);
    expect(hateOf(b, BOSS)).toBeNull();
  });
  it('the TANK dying mid-cast does not drop it for anyone else the heal was not aimed at', () => {
    const b = mk();
    tanked(b);
    feed(b, 2, 'You begin casting Complete Heal.');
    feed(b, 5, 'Ostrin has been slain by Warlord Gintolaken!');
    feed(b, 13, `Brackwyn hits ${BOSS} for 10 points of damage.`);
    expect(hateOf(b, BOSS)).toBe(BASE + CH);
  });
  // A heal on a full player heals almost nothing, and the server prices heal hate on what was actually healed.
  it('a heal cast on a target at 95% health or more is a top-off and counts nothing; below that it counts the maximum', () => {
    const at = (pct) => {
      const b = mk();
      tanked(b);
      agent._setZealStateForTest(b.character, { target_name: 'Brackwyn', target_id: 77, target_hp_pct: pct, updatedAt: Date.now() });
      feed(b, 2, 'You begin casting Complete Heal.');
      feed(b, 13, `Brackwyn hits ${BOSS} for 10 points of damage.`);
      return hateOf(b, BOSS);
    };
    expect(at(100)).toBeNull();
    expect(at(95)).toBeNull();
    expect(at(94)).toBe(BASE + CH);
    expect(at(40)).toBe(BASE + CH);
  });
  it('the health can come from the target gauge when the state has no target_hp_pct', () => {
    const b = mk();
    tanked(b);
    agent._setZealStateForTest(b.character, { target_name: 'Brackwyn', target_id: 77, gauges: [{ slot: 6, hp_pct: 99 }], updatedAt: Date.now() });
    feed(b, 2, 'You begin casting Complete Heal.');
    feed(b, 13, `Brackwyn hits ${BOSS} for 10 points of damage.`);
    expect(hateOf(b, BOSS)).toBeNull();
  });
  it('at most 8 casts wait at once: the oldest is dropped, so a spam of 9 counts 8', () => {
    const b = mk();
    tanked(b);
    for (let i = 0; i < 9; i++) feed(b, 2, 'You begin casting Remedy.');
    feed(b, 20, `Brackwyn hits ${BOSS} for 10 points of damage.`);
    expect(hateOf(b, BOSS)).toBe(BASE + 8 * 0.5 * (1 + Math.floor(2 * 438 / 3)));
  });
});

// The released overlay writes "no hate yet" when a row's est is the list ['baseline']; the view used to send a yes/no, so the
// words never showed outside tests (agent 4.1.18-4.1.19).
describe('a row that is only the engage baseline reaches the overlay as est ["baseline"]', () => {
  it('from this log or from the raid merge, and no helper field leaks', () => {
    const b = mk();
    const stats = agent._statsForTest();
    // A mob name no other test uses: every builder in this file stays live, and a shared name would mix their rows in.
    const LONE = 'Overseer Halrith';
    target(b, LONE, 900);
    feed(b, 0, `You slash ${LONE} for 100 points of damage.`);              // own: real hate
    b.hate.onTauntAttempt('Brackwyn', LONE, lastMs);                         // Brackwyn: on the list at 20, nothing else
    const now = Date.now();
    b.hate.lists.forEach(l => l.entries.forEach(e => { e.lastHateMs = now; }));
    stats.hateMerged = { at: now, uploaders: 2, shed: false, mobs: [
      { mob: LONE, key: mobKey(LONE), top: 'Ostrin', entries: [{ name: 'Ostrin', hate: 400, src: 'self', est: false }, { name: 'Merrow', hate: 20, src: 'seen', est: true }] },
    ] };
    try {
      const l = agent._hateViewLive(b.character).mobs.find(m => m.mob === LONE);
      const est = (who) => l.entries.find(e => e.name === who).est;
      expect(est('Brackwyn')).toEqual(['baseline']);
      expect(est('Merrow')).toEqual(['baseline']);
      expect(est(b.character)).toBe(false);
      expect(est('Ostrin')).toBe(false);
      expect(l.entries.every(e => !('base' in e))).toBe(true);
    } finally { stats.hateMerged = null; }
  });
});
