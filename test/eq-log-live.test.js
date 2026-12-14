// test/eq-log-live.test.js — the pure log reducer behind /live "My log file". Line shapes come from the agent's own
// parser (packages/wolfpack-logsync/index.js parseEvent: melee, non-melee, "has been slain by") and its fixtures:
// "tells the raid,  '" with two spaces (test/callout-dismissals.test.js), "You have entered" (test/inventory*),
// "You have slain" (test/faction-kill-attribution.test.js).
import { describe, it, expect } from 'vitest';
import {
  parseLine, reduce, tick, initialState, fightNow, takenNow, characterFromLogName,
  FIGHT_GAP_MS, MAX_FIGHTS, MAX_CALLOUTS,
} from '../web/lib/eqLogLive.ts';

const L = (msg) => `[Wed Dec 14 21:10:01 2026] ${msg}`;
const run = (events, t0 = 1_000_000) => {
  let s = initialState();
  events.forEach(([msg, dt]) => { const ev = parseLine(L(msg)); if (ev) s = reduce(s, ev, t0 + dt); });
  return s;
};

describe('parseLine', () => {
  it('zone', () => expect(parseLine(L('You have entered Plane of Knowledge.'))).toEqual({ kind: 'zone', zone: 'Plane of Knowledge' }));
  it('your melee, with and without a crit tag', () => {
    expect(parseLine(L('You slash a gnoll for 45 points of damage.'))).toEqual({ kind: 'dealt', target: 'a gnoll', amount: 45, nonMelee: false });
    expect(parseLine(L('You crush Lord Nagafen for 120 (30) points of damage.'))).toMatchObject({ target: 'Lord Nagafen', amount: 120 });
    expect(parseLine(L('You kick a gnoll for 1 point of damage.'))).toMatchObject({ amount: 1 });
  });
  it('your spell damage worded as a swing', () => {
    expect(parseLine(L('You hit a gnoll for 300 points of non-melee damage.'))).toMatchObject({ amount: 300, nonMelee: true });
  });
  it('non-melee on a mob', () => {
    expect(parseLine(L('A jord militis was hit by non-melee for 150 points of damage.'))).toEqual({ kind: 'dealt', target: 'A jord militis', amount: 150, nonMelee: true });
  });
  it('damage taken', () => {
    expect(parseLine(L('a gnoll hits YOU for 9 points of damage.'))).toEqual({ kind: 'taken', attacker: 'a gnoll', amount: 9 });
    expect(parseLine(L('Lord Nagafen slashes YOU for 410 points of damage.'))).toMatchObject({ attacker: 'Lord Nagafen', amount: 410 });
  });
  it('does not mistake others hitting others, or you being the attacker, for damage taken', () => {
    expect(parseLine(L('Wulvgeng hits orc centurion for 47 points of damage.'))).toBeNull();
    expect(parseLine(L('You hit a gnoll for 5 points of damage.'))).toMatchObject({ kind: 'dealt' });
  });
  it('casting, with a backtick possessive spell', () => {
    expect(parseLine(L('You begin casting Minor Shielding.'))).toEqual({ kind: 'cast', spell: 'Minor Shielding' });
    expect(parseLine(L('You begin casting Tunare`s Request.'))).toEqual({ kind: 'cast', spell: 'Tunare`s Request' });
  });
  it('death and kills', () => {
    expect(parseLine(L('You have been slain by a gnoll!'))).toEqual({ kind: 'death', by: 'a gnoll' });
    expect(parseLine(L('You have slain a gnoll!'))).toEqual({ kind: 'kill', target: 'a gnoll' });
    expect(parseLine(L('a gnoll has been slain by YOU!'))).toEqual({ kind: 'kill', target: 'a gnoll' });
    expect(parseLine(L('a gnoll has been slain by Corvale!'))).toBeNull();
  });
  it('raid say with one or two spaces after the comma', () => {
    expect(parseLine(L("Fargan tells the raid,  'Fargan 001, Bwavair 002,'"))).toEqual({ kind: 'callout', name: 'Fargan', text: 'Fargan 001, Bwavair 002,' });
    expect(parseLine(L("Corvale tells the raid, 'Gravel Rain'"))).toEqual({ kind: 'callout', name: 'Corvale', text: 'Gravel Rain' });
    expect(parseLine(L("You tell your raid, 'ready'"))).toEqual({ kind: 'callout', name: 'You', text: 'ready' });
  });
  it('ignores guild chat, junk and lines with no timestamp', () => {
    expect(parseLine(L("Corvale tells the guild, 'hi'"))).toBeNull();
    expect(parseLine('You have entered Plane of Knowledge.')).toBeNull();
    expect(parseLine('')).toBeNull();
  });
  it('tolerates a trailing carriage return', () => {
    expect(parseLine(L('You have entered Vex Thal.') + '\r')).toMatchObject({ zone: 'Vex Thal' });
  });
});

describe('reduce: fights and DPS', () => {
  it('sums your damage and divides by the fight length', () => {
    const s = run([['You slash a gnoll for 100 points of damage.', 0], ['You slash a gnoll for 300 points of damage.', 4000]]);
    expect(s.target).toBe('a gnoll');
    expect(fightNow(s, 1_000_000 + 4000)).toEqual({ target: 'a gnoll', dmg: 400, secs: 4, dps: 100 });
  });
  it('a one-hit fight is over at least one second, not a divide by zero', () => {
    const s = run([['You slash a gnoll for 90 points of damage.', 0]]);
    expect(fightNow(s, 1_000_000).dps).toBe(90);
  });
  it('a fight ends after 8 s without your damage and lands in the history', () => {
    let s = run([['You slash a gnoll for 100 points of damage.', 0], ['You slash a gnoll for 100 points of damage.', 2000]]);
    expect(fightNow(s, 1_000_000 + 2000 + FIGHT_GAP_MS)).not.toBeNull();
    s = tick(s, 1_000_000 + 2000 + FIGHT_GAP_MS + 1);
    expect(s.fight).toBeNull();
    expect(s.fights).toEqual([{ target: 'a gnoll', dmg: 200, secs: 2, dps: 100 }]);
  });
  it('the next hit after the gap starts a new fight', () => {
    const s = run([['You slash a gnoll for 100 points of damage.', 0], ['You slash a bat for 50 points of damage.', 20000]]);
    expect(s.fights).toHaveLength(1);
    expect(s.fight.target).toBe('a bat');
    expect(s.fight.dmg).toBe(50);
  });
  it('keeps only the last five fights, newest first', () => {
    const ev = [];
    for (let i = 0; i < 7; i++) ev.push([`You slash mob${i} for 10 points of damage.`, i * 20000]);
    const s = tick(run(ev), 1_000_000 + 7 * 20000);
    expect(s.fights).toHaveLength(MAX_FIGHTS);
    expect(s.fights[0].target).toBe('mob6');
  });
  it('spell damage counts only on the mob you are fighting', () => {
    const s = run([
      ['You slash a gnoll for 100 points of damage.', 0],
      ['a gnoll was hit by non-melee for 200 points of damage.', 1000],
      ['A bat was hit by non-melee for 999 points of damage.', 1500],
    ]);
    expect(s.fight.dmg).toBe(300);
  });
  it('a kill does not end the fight on its own, a death does', () => {
    let s = run([['You slash a gnoll for 100 points of damage.', 0], ['You have slain a gnoll!', 500]]);
    expect(s.kills).toBe(1);
    expect(s.fight).not.toBeNull();
    s = run([['You slash a gnoll for 100 points of damage.', 0], ['You have been slain by a gnoll!', 500]]);
    expect(s.deaths).toBe(1);
    expect(s.fight).toBeNull();
    expect(s.fights).toHaveLength(1);
  });
  it('a zone change closes the fight and clears the target', () => {
    const s = run([['You slash a gnoll for 100 points of damage.', 0], ['You have entered The Overthere.', 1000]]);
    expect(s.zone).toBe('The Overthere');
    expect(s.target).toBeNull();
    expect(s.fights).toHaveLength(1);
  });
});

describe('reduce: damage taken, casts, callouts', () => {
  it('damage taken counts the last 10 s and ranks attackers', () => {
    const s = run([
      ['a gnoll hits YOU for 10 points of damage.', 0],
      ['a bat bites YOU for 30 points of damage.', 4000],
      ['a gnoll hits YOU for 15 points of damage.', 8000],
    ]);
    expect(takenNow(s, 1_000_000 + 9000)).toEqual({ total: 55, top: [{ name: 'a bat', amt: 30 }, { name: 'a gnoll', amt: 25 }] });
    expect(takenNow(s, 1_000_000 + 12_000)).toEqual({ total: 45, top: [{ name: 'a bat', amt: 30 }, { name: 'a gnoll', amt: 15 }] });
    expect(tick(s, 1_000_000 + 30_000).taken).toEqual([]);
  });
  it('remembers the last cast', () => {
    expect(run([['You begin casting Minor Shielding.', 0], ['You begin casting Lull.', 100]]).cast.spell).toBe('Lull');
  });
  it('keeps the last 8 callouts, newest first', () => {
    const ev = [];
    for (let i = 0; i < 10; i++) ev.push([`Corvale tells the raid, 'call ${i}'`, i * 100]);
    const s = run(ev);
    expect(s.callouts).toHaveLength(MAX_CALLOUTS);
    expect(s.callouts[0].text).toBe('call 9');
  });
  it('never mutates the state it was given', () => {
    const a = initialState();
    const frozen = JSON.stringify(a);
    reduce(a, { kind: 'dealt', target: 'x', amount: 5, nonMelee: false }, 1);
    expect(JSON.stringify(a)).toBe(frozen);
  });
});

describe('characterFromLogName', () => {
  it('reads the character from a log file name', () => {
    expect(characterFromLogName('eqlog_Aldenmar_pq.proj.txt')).toBe('Aldenmar');
    expect(characterFromLogName('EQLOG_Aldenmar_PQ.PROJ.TXT')).toBe('Aldenmar');
    expect(characterFromLogName('eqlog_Aldenmar_pq.proj.txt.bak')).toBeNull();
    expect(characterFromLogName('dbg.txt')).toBeNull();
  });
});
