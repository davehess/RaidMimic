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
  it('damage share of the raid total, top 10', () => {
    const players = Array.from({ length: 12 }, (_, i) => P(`p${i}`, { dmg: 100 }));
    const r = rc.damageBars(players);
    expect(r).toHaveLength(10);
    expect(r[0].pct).toBe(8);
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
