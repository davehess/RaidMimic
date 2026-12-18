// test/pop-loot.test.js — the per-event loot tables on /pop/events?v=b (the guild lead, 2026-12-18: "good design for us for
// upgrades in time, we can add this to our wishlisting"). web/lib/popLoot.ts is pure, so these are BEHAVIOUR tests on small
// fixtures: one row per item, the class filter, and how a drop compares with what a character wears. Names are invented.
//
// Run: npx vitest run test/pop-loot.test.js

import { describe, it, expect } from 'vitest';
import { lootRows, upgradeFor, deltaText, slotLabel, classesOf, isGain } from '../web/lib/popLoot.ts';

const ALL = 32767;
const MONK = 64, WARRIOR = 1;
const HEAD = 4, EARS = 2 + 16, PRIMARY = 8192;
let nextId = 1000;
const item = (o = {}) => ({
  id: nextId++, name: null, slots: HEAD, classes: ALL, races: 16383, required_level: 0, itemtype: 10,
  ac: null, hp: null, mana: null, damage: null, delay: null,
  str: null, sta: null, agi: null, dex: null, wis: null, intel: null, cha: null,
  mr: null, cr: null, dr: null, fr: null, pr: null,
  attack: null, haste: null, regen: null, manaregen: null, damageshield: null,
  focus_effect: null, worneffect: null, proc_effect: null, clickeffect: null,
  ...o,
});
const drop = (item_id, effective_chance, multiplier = 1) => ({ item_id, effective_chance, multiplier });

describe('lootRows', () => {
  const helm = item({ name: 'Aldenmar Helm', ac: 20 });
  const warHelm = item({ name: 'Brackwyn Visor', classes: WARRIOR, ac: 25 });
  const gem = item({ name: 'A loose gem', slots: 0 });   // not wearable
  const items = new Map([helm, warHelm, gem].map(i => [i.id, i]));
  const ev = { npcs: [{ npcId: 1, name: 'First mob' }, { npcId: 2, name: 'Second mob' }] };
  const drops = new Map([
    [1, [drop(helm.id, 10), drop(warHelm.id, 5), drop(gem.id, 50), drop(999999, 90)]],
    [2, [drop(helm.id, 25, 2)]],
  ]);

  it('shows an item two mobs drop once, at its best chance, naming both mobs', () => {
    const rows = lootRows(ev, drops, items, null);
    const r = rows.find(x => x.item.id === helm.id);
    expect(rows.filter(x => x.item.id === helm.id)).toHaveLength(1);
    expect(r).toMatchObject({ chance: 25, rolls: 2, from: ['First mob', 'Second mob'] });
  });

  it('skips drops that are not wearable or have no item row', () => {
    const ids = lootRows(ev, drops, items, null).map(r => r.item.id);
    expect(ids).not.toContain(gem.id);
    expect(ids).not.toContain(999999);
  });

  it('filters by class when one is picked, and shows every class when none is', () => {
    expect(lootRows(ev, drops, items, 'Monk').map(r => r.item.id)).toEqual([helm.id]);
    expect(lootRows(ev, drops, items, null).map(r => r.item.id).sort()).toEqual([helm.id, warHelm.id].sort());
  });
});

describe('upgradeFor', () => {
  const curHelm = item({ name: 'Old cap', ac: 5, hp: 10 });
  const equipped = [{ slot: 'Head', item: curHelm }];

  it('says "worn" for the item the character already wears', () => {
    expect(upgradeFor(curHelm, 'Monk', null, equipped)).toEqual({ kind: 'worn' });
  });

  it('compares a better helm with the worn one and names what it replaces', () => {
    const u = upgradeFor(item({ name: 'New cap', ac: 20, hp: 80 }), 'Monk', null, equipped);
    expect(u.kind).toBe('delta');
    expect(u.slot).toBe('Head');
    expect(u.replaces).toBe('Old cap');
    expect(u.gain).toBeGreaterThan(0);
    expect(isGain(u)).toBe(true);
    expect(deltaText(u.diffs)).toMatch(/\+\d+ /);
  });

  it('is blank for an item the class cannot use', () => {
    expect(upgradeFor(item({ classes: WARRIOR, ac: 50 }), 'Monk', null, equipped)).toBeNull();
  });

  it('is blank for a weapon with no like-for-like weapon wielded', () => {
    const sword = item({ slots: PRIMARY, itemtype: 0, damage: 20, delay: 30 });
    expect(upgradeFor(sword, 'Monk', null, equipped)).toBeNull();
  });

  it('for a pair slot, names the pair and replaces the weaker piece', () => {
    const weak = item({ name: 'Weak stud', slots: EARS, hp: 5 });
    const strong = item({ name: 'Strong stud', slots: EARS, hp: 60 });
    const u = upgradeFor(item({ name: 'New stud', slots: EARS, hp: 40 }), 'Monk', null,
      [{ slot: 'Ear1', item: strong }, { slot: 'Ear2', item: weak }]);
    expect(u.slot).toBe('Ears');
    expect(u.replaces).toBe('Weak stud');
  });
});

describe('labels', () => {
  it('reads a pair slot as one word and a class mask as names', () => {
    expect(slotLabel(item({ slots: EARS }))).toBe('Ear');
    expect(classesOf(item())).toBe('All classes');
    expect(classesOf(item({ classes: MONK }))).toMatch(/Monk/);
  });
  it('writes a loss with a minus sign', () => {
    expect(deltaText([{ key: 'ac', label: 'AC', diff: -4, capped: false }])).toBe('−4 AC');
  });
});
