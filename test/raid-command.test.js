// test/raid-command.test.js — the /live Command Center variant's pure helpers, plus the no-raw-HTML rule.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, stripJs } from './_source-slice.js';
import * as rc from '../web/lib/raidCommand.ts';

const NOW = 1_000_000;
const P = (name, o = {}) => ({ name, dmg: 0, heal: 0, took: 0, threat: 0, ...o });

describe('pickCallouts', () => {
  it('a fire under 20s is the big one, older ones follow, over 2 min is dropped', () => {
    const fires = [
      { text: 'old', at: NOW - 200_000 },
      { text: 'b', at: NOW - 30_000 },
      { text: 'new', at: NOW - 4_000 },
      { text: 'c', at: NOW - 60_000 },
    ];
    const r = rc.pickCallouts(fires, NOW);
    expect(r.latest.text).toBe('new');
    expect(r.latest.ageSec).toBe(4);
    expect(r.older.map(f => f.text)).toEqual(['b', 'c']);
  });
  it('no big callout when the newest is 20s or older; caps older at 4', () => {
    const fires = Array.from({ length: 7 }, (_, i) => ({ text: `f${i}`, at: NOW - 25_000 - i * 1000 }));
    const r = rc.pickCallouts(fires, NOW);
    expect(r.latest).toBeNull();
    expect(r.older).toHaveLength(4);
    expect(r.older[0].text).toBe('f0');
  });
});

describe('lowHealth', () => {
  it('lowest first, caps at 12 with +N more, counts the full ones', () => {
    const roster = [
      ...Array.from({ length: 14 }, (_, i) => ({ name: `h${i}`, hp: 10 + i })),
      { name: 'a', hp: 100 }, { name: 'b', hp: 100 }, { name: 'c', hp: 100 },
    ];
    const r = rc.lowHealth(roster);
    expect(r.low).toHaveLength(12);
    expect(r.low[0].name).toBe('h0');
    expect(r.more).toBe(2);
    expect(r.full).toBe(3);
  });
  it('tones: red under 35, gold under 70, green otherwise', () => {
    expect([rc.hpTone(34), rc.hpTone(35), rc.hpTone(69), rc.hpTone(70)]).toEqual(['red', 'gold', 'gold', 'green']);
  });
});

describe('threatBars', () => {
  it('top 5 by threat, bars relative to the top, first is "on", zero threat excluded', () => {
    const players = [P('a', { threat: 50 }), P('b', { threat: 100 }), P('z', { threat: 0 }),
      ...['c', 'd', 'e', 'f'].map((n, i) => P(n, { threat: 10 + i }))];
    const r = rc.threatBars(players);
    expect(r).toHaveLength(5);
    expect(r[0]).toMatchObject({ name: 'b', pct: 100, on: true });
    expect(r[1]).toMatchObject({ name: 'a', pct: 50, on: false });
    expect(r.some(x => x.name === 'z')).toBe(false);
  });
  it('is empty when nobody has threat', () => {
    expect(rc.threatBars([P('a'), P('b')])).toEqual([]);
  });
});

describe('damageBars and activeTimers', () => {
  it('damage bars are relative to the top row, top 10', () => {
    const players = Array.from({ length: 12 }, (_, i) => P(`p${i}`, { dmg: 1000 - i * 100 }));
    const r = rc.damageBars(players);
    expect(r).toHaveLength(10);
    expect(r[0].pct).toBe(100);
    expect(r[4].pct).toBe(60);
  });
  it('timers: expired dropped, soonest first, under 10s flagged', () => {
    const t = (spell, ms) => ({ spell, target: 'x', caster: 'y', endsAt: NOW + ms });
    const r = rc.activeTimers([t('late', 60_000), t('gone', -1), t('soon', 5_000)], NOW);
    expect(r.map(x => x.spell)).toEqual(['soon', 'late']);
    expect(r.map(x => x.soon)).toEqual([true, false]);
  });
});

describe('CommandView source', () => {
  it('renders only React text, and RaidWatch gates it on v=cc', () => {
    const view = stripJs(fs.readFileSync(path.join(ROOT, 'web/app/live/CommandView.tsx'), 'utf8'));
    const watch = stripJs(fs.readFileSync(path.join(ROOT, 'web/app/live/RaidWatch.tsx'), 'utf8'));
    expect(view).not.toMatch(/innerHTML|dangerouslySetInnerHTML/);
    expect(watch).toMatch(/variant === 'cc'/);
    expect(watch).toMatch(/variant !== 'cc'/);
  });
});

describe('readCc', () => {
  it('cuts strings, drops extra keys, clamps hp, non-array rows become []', () => {
    const cc = rc.readCc({
      at: NOW, x: 1, loc: [1, 2, 3],
      engaged: { name: 'B'.repeat(200), hp: 150, enrage: true, dt_at: null, loc: 'x' },
      council: { seen: 3, down: 1, warn: 'w'.repeat(500), rows: 'nope' },
      healers: [{ name: 'h', mana: -5 }, { name: 'k', mana: 'x' }],
    });
    expect(cc.engaged.name).toHaveLength(64);
    expect(cc.engaged.hp).toBe(100);
    expect(cc.engaged).not.toHaveProperty('loc');
    expect(cc).not.toHaveProperty('x');
    expect(cc).not.toHaveProperty('loc');
    expect(cc.council.warn).toHaveLength(120);
    expect(cc.council.rows).toEqual([]);
    expect(cc.healers).toEqual([{ name: 'h', mana: 0 }]);
    expect(rc.readCc('junk')).toBeNull();
    expect(rc.readCc({ engaged: null })).toBeNull();
  });
  it('caps rows at 12 and drops bad ids', () => {
    const rows = Array.from({ length: 20 }, (_, i) => ({ id: i + 1, hp: 50 }));
    rows[0].id = 0;
    expect(rc.readCc({ at: 1, council: { rows } }).council.rows).toHaveLength(11);
  });
});

describe('councilLines', () => {
  const R = (id, o = {}) => ({ id, hp: 80, root_end: null, slow_end: null, mez: null, mez_end: null, dead_at: null, back_at: null, wipe_at: null, ...o });
  it('hp ascending, dead last, labels follow id order', () => {
    const r = rc.councilLines([R(30, { hp: 10 }), R(10, { hp: 90 }), R(20, { dead_at: 1, back_at: NOW + 250_000 }), R(40, { hp: 5 })], NOW);
    expect(r.map(x => x.id)).toEqual([40, 30, 10, 20]);
    expect(r.map(x => x.label)).toEqual(['Councilman 4', 'Councilman 3', 'Councilman 1', 'Councilman 2']);
    expect(r[3].chips[0].text).toBe('dead · back in 4:10');
  });
  it('chips: root and slow countdowns, root off, mez, wipe', () => {
    const r = rc.councilLines([
      R(1, { root_end: NOW + 41_000, slow_end: NOW + 5_000, mez: 'no', wipe_at: NOW + 182_000 }),
      R(2, { root_end: NOW - 30_000, mez: 'ok' }),
      R(3, { root_end: NOW - 90_000 }),
    ], NOW);
    const by = Object.fromEntries(r.map(x => [x.id, x.chips]));
    expect(by[1]).toEqual([
      { text: 'root 0:41', tone: 'plain' }, { text: 'slow 0:05', tone: 'red' },
      { text: 'NO MEZ', tone: 'red' }, { text: 'wipe 3:02', tone: 'plain' }]);
    expect(by[2]).toEqual([{ text: 'root off', tone: 'red' }, { text: 'mez ok', tone: 'green' }]);
    expect(by[3]).toEqual([]);
  });
  it('hp tone thresholds', () => {
    expect([rc.councilHpTone(19), rc.councilHpTone(49), rc.councilHpTone(50)]).toEqual(['red', 'gold', 'green']);
  });
});
