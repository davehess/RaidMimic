// test/zeal-snapshot.test.js: zeal_live_<Character>.json (Zeal /pipefile) parsed for the /live log tab.
// Shapes follow Zeal v1.5.2 named_pipe.cpp: gauges {type,text,value per-mille}, labels {type,value,meta}.
import { describe, it, expect } from 'vitest';
import { parseSnapshot, toHud, isStale, STALE_MS } from '../web/lib/zealSnapshot.ts';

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
