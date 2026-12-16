// test/zeal-snapshot.test.js: zeal_live_<Character>.json (Zeal /pipefile) parsed for the /live log tab.
// Shapes follow Zeal v1.5.2 named_pipe.cpp: gauges {type,text,value per-mille}, labels {type,value,meta}.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './_source-slice.js';
import {
  parseSnapshot, toHud, isStale, STALE_MS, toNum, decodeSheet, decodeBuffs, decodeGems, decodeAas, decodeTarget, decodePet, rawRows,
} from '../web/lib/zealSnapshot.ts';

const sample = (over = {}) => ({
  v: 1, zeal: '1.5.2', character: 'Corvale', at: 1_000_000, seq: 7,
  player: { zone: 54, location: { x: 1, y: 2, z: 3 }, heading: 12, autoattack: true, spawn_id: 101,
    target_id: 202, target_name: 'a Shik`nar Forager', target_level: 55, target_class: 1 },
  raid: null,
  group: [{ name: 'Aldenmar', spawn_id: 103 }],
  gauges: [
    { type: 1, text: '', value: 640 }, { type: 2, text: '', value: 250 }, { type: 6, text: 'a Shik`nar Forager', value: 880 },
    { type: 11, text: 'Aldenmar*', value: 1000 }, { type: 12, text: 'Brackwyn', value: 455 },
    { type: 13, text: '', value: 0 }, { type: 16, text: '', value: 0 },
  ],
  labels: [
    { type: 17, value: '3200', meta: {} }, { type: 18, value: '5000', meta: {} },
    { type: 124, value: '300', meta: {} }, { type: 125, value: '1200', meta: {} },
  ],
  events: [
    { type: 7, at: 999_000, data: { spawn_id: 9, name: 'Zarrin', killer_name: 'a Shik`nar Forager' } },
    { type: 9, at: 999_500, data: { spell_id: 1, source_name: 'Aldenmar', target_name: 'Corvale', success: true } },
    { type: 10, at: 999_600, data: { name: 'x', faction: 5 } },
  ],
  ...over,
});

describe('parseSnapshot', () => {
  it('accepts the real shape', () => {
    const s = parseSnapshot(JSON.stringify(sample()));
    expect(s.character).toBe('Corvale');
    expect(s.events).toHaveLength(3);
  });
  it('rejects bad JSON, a wrong version and a missing character', () => {
    expect(parseSnapshot('{"v":1,')).toBeNull();
    expect(parseSnapshot('')).toBeNull();
    expect(parseSnapshot(JSON.stringify(sample({ v: 2 })))).toBeNull();
    expect(parseSnapshot(JSON.stringify(sample({ character: '  ' })))).toBeNull();
    expect(parseSnapshot(JSON.stringify(sample({ character: undefined })))).toBeNull();
    expect(parseSnapshot('[1]')).toBeNull();
  });
  it('tolerates null payloads', () => {
    const s = parseSnapshot(JSON.stringify(sample({ player: null, gauges: null, labels: null, events: undefined })));
    const h = toHud(s);
    expect(h.hp.pct).toBeNull();
    expect(h.target).toBeNull();
    expect(h.group).toEqual([]);
  });
});

describe('toHud', () => {
  const h = toHud(parseSnapshot(JSON.stringify(sample())));
  it('reads HP and mana from gauges 1 and 2 (per-mille) and labels 17/18/124/125', () => {
    expect(h.hp).toEqual({ cur: 3200, max: 5000, pct: 64 });
    expect(h.mana).toEqual({ cur: 300, max: 1200, pct: 25 });
  });
  it('reads the target from the player block and gauge 6', () => {
    expect(h.target).toEqual({ name: 'a Shik`nar Forager', hp_pct: 88 });
  });
  it('falls back to the target gauge text when the player block has no target name', () => {
    const s = parseSnapshot(JSON.stringify(sample({ player: { zone: 54 } })));
    expect(toHud(s).target.name).toBe('a Shik`nar Forager');
  });
  it('reads group members from gauges 11-15, dropping empty slots and the leader star', () => {
    expect(h.group).toEqual([
      { name: 'Aldenmar', hp_pct: 100, leader: true },
      { name: 'Brackwyn', hp_pct: 45.5, leader: false },
    ]);
  });
  it('carries zone, autoattack and recent deaths and spells', () => {
    expect(h.zone).toBe(54);
    expect(h.autoattack).toBe(true);
    expect(h.deaths).toEqual([{ name: 'Zarrin', killer: 'a Shik`nar Forager', at: 999_000 }]);
    expect(h.spells).toEqual([{ source: 'Aldenmar', target: 'Corvale', success: true, at: 999_500 }]);
  });
  it('clamps a gauge outside 0-1000', () => {
    const s = parseSnapshot(JSON.stringify(sample({ gauges: [{ type: 1, text: '', value: -3 }, { type: 2, value: 1500 }] })));
    const x = toHud(s);
    expect(x.hp.pct).toBe(0);
    expect(x.mana.pct).toBe(100);
  });
});

describe('isStale', () => {
  const s = parseSnapshot(JSON.stringify(sample()));
  it('is fresh within 5 s and stale after', () => {
    expect(STALE_MS).toBe(5000);
    expect(isStale(s, 1_000_000 + 5000)).toBe(false);
    expect(isStale(s, 1_000_000 + 5001)).toBe(true);
  });
});

// A real /pipefile capture (invented character name): the decoders run on the whole file, not on hand-made shapes.
const real = parseSnapshot(fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'zeal-live-sample.json'), 'utf8'));
const withLabels = (extra) => ({ ...real, labels: [...real.labels, ...extra] });

describe('decodeSheet (real capture)', () => {
  const c = decodeSheet(real);
  it('reads name, last name, title, level, class and deity', () => {
    expect(c).toMatchObject({ name: 'Aldenmar', lastName: 'the Iron Vale', title: 'Sensei', level: 65, className: 'Monk', deity: 'Agnostic' });
  });
  it('reads the seven stats and five resists in order', () => {
    expect(c.stats.map(r => `${r.label} ${r.value}`).join(',')).toBe('STR 278,STA 305,DEX 271,AGI 182,WIS 201,INT 164,CHA 105');
    expect(c.resists.map(r => `${r.label} ${r.value}`).join(',')).toBe('Poison 261,Disease 281,Fire 260,Cold 256,Magic 271');
  });
  it('reads HP, AC, ATK, weight, XP and AA numbers', () => {
    expect(c.hp).toEqual({ cur: 4902, max: 4902 });
    expect(c).toMatchObject({ ac: 1492, atk: 1435, xpPct: 12, aaXpPct: 26, aaBanked: 0, zone: 222 });
    expect(c.weight).toEqual({ cur: 23, max: 278 });
  });
  it('parses numbers defensively: commas, percent signs, blanks and junk', () => {
    expect(toNum('4,902')).toBe(4902);
    expect(toNum('100%')).toBe(100);
    expect(toNum('  ')).toBeNull();
    expect(toNum('abc')).toBeNull();
    expect(toNum(null)).toBeNull();
    expect(decodeSheet(withLabels([{ type: 5, value: '' }])).stats[0].value).toBe(278);   // first match wins; a blank never wins
  });
});

describe('decodeBuffs', () => {
  it('skips empty slots and turns ticks into seconds (6 s a tick)', () => {
    const b = decodeBuffs(real);
    expect(b).toHaveLength(9);
    expect(b[0]).toEqual({ slot: 2, name: 'Frostreaver\'s Blessing', secs: 534 * 6 });
    expect(b.find(x => x.name === 'JourneymanBoots').secs).toBe(858);
    expect(b.some(x => x.name === '')).toBe(false);
  });
  it('keeps a buff with no tick count and clamps a negative one', () => {
    const s = { ...real, labels: [{ type: 45, value: 'Haste', meta: {} }, { type: 46, value: 'Regen', meta: { ticks: -4 } }] };
    expect(decodeBuffs(s)).toEqual([{ slot: 1, name: 'Haste', secs: null }, { slot: 2, name: 'Regen', secs: 0 }]);
  });
});

describe('decodeGems', () => {
  it('reads labels 60-67 with the recast gauge only while it is above zero', () => {
    const s = { ...real, labels: [{ type: 60, value: 'Gate' }, { type: 61, value: '' }, { type: 62, value: 'Harmony' }],
      gauges: [{ type: 26, text: '0', value: 0 }, { type: 28, text: '9', value: 450 }] };
    expect(decodeGems(s)).toEqual([{ gem: 1, spell: 'Gate', recastPct: null }, { gem: 3, spell: 'Harmony', recastPct: 45 }]);
  });
  it('is empty when nothing is memorized', () => expect(decodeGems(real)).toEqual([]));
});

describe('decodeAas', () => {
  it('reads the type-13 list, sorted by name, with rank', () => {
    const a = decodeAas(real);
    expect(a).toHaveLength(30);
    expect(a[0]).toEqual({ id: 81, name: 'Ambidexterity', rank: 1 });
    expect(a.map(x => x.name)).toEqual([...a.map(x => x.name)].sort((x, y) => x.localeCompare(y)));
  });
  it('uses the newest list when Zeal sent two', () => {
    const s = { ...real, events: [
      { type: 13, at: 5, data: {}, list: [{ id: 1, name: 'Old', rank: 1 }] },
      { type: 13, at: 9, data: {}, list: [{ id: 2, name: 'New', rank: 2 }] }] };
    expect(decodeAas(s)).toEqual([{ id: 2, name: 'New', rank: 2 }]);
  });
  it('keeps an array payload out of data and in list when parsing', () => {
    const e = real.events.find(x => x.type === 13);
    expect(e.list.length).toBe(30);
    expect(e.data).toEqual({});
  });
});

describe('decodeTarget', () => {
  it('reads name, spawn id, level, class name and HP from the real file', () => {
    expect(decodeTarget(real)).toMatchObject({ name: 'A Rathe Councilman', spawnId: 109, level: 68, className: 'Warrior', hpPct: 99.9, zone: 222, isNpc: true, distance: null });
  });
  it('measures distance on the ground plane from an object or an array target_loc', () => {
    const at = (loc) => decodeTarget({ ...real, player: { ...real.player, location: { x: 0, y: 0, z: 0 }, target_loc: loc } }).distance;
    expect(at({ x: 3, y: 4, z: 900 })).toBe(5);
    expect(at([6, 8, 0])).toBe(10);
    expect(at({ x: 'a' })).toBeNull();
    expect(at('1,2')).toBeNull();
  });
  it('treats target id 0 as no target id, and no name as no target', () => {
    expect(decodeTarget({ ...real, player: { ...real.player, target_id: 0 } }).spawnId).toBeNull();
    expect(decodeTarget({ ...real, player: { zone: 1 }, gauges: [] })).toBeNull();
  });
  it('knows a player target is not an NPC', () => {
    expect(decodeTarget({ ...real, player: { ...real.player, target_type: 0 } }).isNpc).toBe(false);
  });
});

describe('decodePet and rawRows', () => {
  it('has no pet until label 68 names one, then reads its HP from the pet gauge', () => {
    expect(decodePet(real)).toBeNull();
    const s = withLabels([{ type: 68, value: 'Gobaner' }]);
    expect(decodePet({ ...s, gauges: [{ type: 16, text: '', value: 730 }] })).toEqual({ name: 'Gobaner', hpPct: 73 });
    expect(decodePet({ ...s, gauges: [{ type: 16, text: '', value: -3 }] }).hpPct).toBeNull();
  });
  it('lists what is not decoded and hides what is', () => {
    const keys = rawRows(real).map(r => r.key);
    expect(keys).toContain('label 19 HP %');
    expect(keys).toContain('player heading');
    expect(keys.some(k => k.startsWith('label 17 '))).toBe(false);
    expect(keys.some(k => k.startsWith('label 46'))).toBe(false);
  });
});
