// test/target-info-eta.test.js — the guild lead, 2026-12-11: "if we can figure out when a mob will reach you ...
// how many seconds until they reach you in a straight line? for knowing how long a camp out could take".
// WpTargetInfo.etaView / npcUnitsPerSec turn a catalog run speed into units a second the way the server does
// (zone/mob.cpp:162,182 int speed steps of 4; zone/mob_movement_manager.cpp:439 int * 0.4 * 1.45 a second;
// zone/mob.cpp:681-703 NPC snare). Run: npx vitest run test/target-info-eta.test.js

import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ROOT } from './_source-slice.js';

const require = createRequire(import.meta.url);
const TI = require(path.join(ROOT, 'apps', 'mimic', 'targetInfoShared.js'));

describe('catalog run speed to units a second', () => {
  it('1.25 is int 52, 30.16 u/s (a player at 100% measured 30.3)', () => {
    expect(TI.npcRunInt(1.25).run).toBe(52);
    expect(TI.npcUnitsPerSec(1.25)).toBeCloseTo(52 * 0.58, 5);
  });
  it('steps of 4: 1.0 is (40+2) -> 40', () => {
    expect(TI.npcRunInt(1.0).run).toBe(40);
  });
  it('0.7 is the player value (28 / walk 12); out of range becomes 1.25; 0 does not move', () => {
    expect(TI.npcRunInt(0.7)).toEqual({ run: 28, walk: 12 });
    expect(TI.npcRunInt(25).run).toBe(52);
    expect(TI.npcUnitsPerSec(0)).toBe(0);
  });
  it('a -50 snare takes 25 int units off 52, rounds to 24', () => {
    expect(TI.npcUnitsPerSec(1.25, 50)).toBeCloseTo(24 * 0.58, 5);
  });
  it('a huge snare never drops below walk speed (52*100/265 = 19 -> 16)', () => {
    expect(TI.npcUnitsPerSec(1.25, 99)).toBeCloseTo(16 * 0.58, 5);
  });
});

describe('etaView', () => {
  const base = { runspeed: 1.25 };
  it('250 units at 1.25 is ~8s and under the 30 s camp: warn', () => {
    const v = TI.etaView({ ...base, dist: 251 });
    expect(v.secs).toBe(8);
    expect(v.camp).toBe(true);
    expect(v.text).toBe('reaches you in ~8s');
    expect(v.tip).toMatch(/Straight line; walls make it longer/);
    expect(v.tip).toMatch(/catalog/);
    expect(v.tip).toMatch(/Camp takes ~30 s/);
  });
  it('exactly the 30 s threshold is neutral, one second less warns', () => {
    const d30 = 30 * 52 * 0.58, d29 = 29 * 52 * 0.58;
    expect(TI.etaView({ ...base, dist: d30 }).camp).toBe(false);
    expect(TI.etaView({ ...base, dist: d29 }).camp).toBe(true);
    expect(TI.etaView({ ...base, dist: d30 }).tip).not.toMatch(/Camp takes/);
  });
  it('a landed snare lengthens it', () => {
    const plain = TI.etaView({ ...base, dist: 400 }).secs, snared = TI.etaView({ ...base, dist: 400, snarePct: 50 }).secs;
    expect(snared).toBeGreaterThan(plain);
    expect(snared).toBe(Math.round(400 / (24 * 0.58)));
  });
  it('a measured speed that reads moving wins over the catalog', () => {
    const v = TI.etaView({ ...base, dist: 100, observed: 10 });
    expect(v.source).toBe('measured');
    expect(v.secs).toBe(10);
    expect(v.tip).toMatch(/measured/);
  });
  it('standing still (observed under 1.5) falls back to the catalog', () => {
    expect(TI.etaView({ ...base, dist: 100, observed: 0.2 }).source).toBe('catalog');
  });
  it('says nothing for unknown / zero speed, rooted, or no distance', () => {
    expect(TI.etaView({ dist: 100 })).toBeNull();
    expect(TI.etaView({ runspeed: 0, dist: 100 })).toBeNull();
    expect(TI.etaView({ ...base, dist: 100, still: true })).toBeNull();
    expect(TI.etaView({ ...base, dist: null })).toBeNull();
  });
});
