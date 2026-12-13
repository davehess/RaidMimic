// The server's spell hate rule (utils/spellHate.js) against the hate-list deltas measured on a local server on
// 2026-12-11: a level-65 caster on level-55 dummies with 2,000,000 HP (so the mob-HP "standard" hate sits at its 1200 cap).
// Each row: the spell's catalog data (eqemu_spells, game data) and the delta the server's hate list showed per cast.
// Resisted casts showed the same delta as landed ones, so one expected value covers both.
import { describe, it, expect } from 'vitest';
const { spellHateDescriptor, spellHateAmount } = require('../utils/spellHate');

const S = (id, name, eff, base, max, formula, bd = 0, bdf = 0) =>
  ({ id, name, buffduration: bd, buffdurationformula: bdf, raw: { eff, base, max, formula } });
const PAD = (a, fill) => a.concat(Array(12 - a.length).fill(fill));
const row = (id, name, eff, base, max, formula, bd, bdf) =>
  S(id, name, PAD(eff, 254), PAD(base, 0), PAD(max, 0), PAD(formula, 100), bd, bdf);

const SPELLS = {
  cancelMagic:   row(48, 'Cancel Magic', [27], [1], [0], [100]),
  holyMight:     row(123, 'Holy Might', [21, 0], [6000, -10], [55, 60], [100, 102]),
  flameLick:     row(239, 'Flame Lick', [10, 0, 10, 10, 10, 10, 10, 10, 10, 1], [0, -1, 0, 0, 0, 0, 0, 0, 0, -12], [0, 3], [100, 101], 8, 2),
  ensnare:       row(512, 'Ensnare', [10, 3], [0, -40], [0, -56], [100, 102], 140, 9),
  malosini:      row(1577, 'Malosini', [46, 47, 50, 48, 46], [0, -10, -10, -10, -10], [0, 60, 60, 60, 60], [100, 102, 102, 102, 102], 205, 10),
  turgur:        row(1588, "Turgur's Insects", [10, 11, 35], [0, 85, 16], [0, 25, 0], [100, 102, 100], 65, 7),
  pyrocruor:     row(1617, 'Pyrocruor', [0], [-111], [0], [100], 18, 1),
  sunstrike:     row(1658, 'Sunstrike', [0], [-1615], [1615], [100, 0, 0, 0]),
  tashanian:     row(1702, 'Tashanian', [36, 50], [1, -9], [0, 43], [100, 101], 140, 9),
  jolt:          row(1741, 'Jolt', [92], [-500], [0], [100]),
  requiem:       row(3066, 'Requiem of Time', [11], [80], [45], [101], 10, 1),
  shockOfMagic:  row(3191, 'Shock of Magic', [0], [-1200], [3000], [123]),
  greaterFetter: row(3194, 'Greater Fetter', [10, 99], [0, -10000], [0, 0], [100, 100], 30, 2),
  forceOfAkilae: row(3245, 'Force of Akilae', [21], [4000], [65], [100]),
  wordOfMorell:  row(3359, 'Word of Morell', [31], [1], [65], [100], 1, 5),
  terrorOfThule: row(3405, 'Terror of Thule', [92], [600], [0], [100]),
};
const DUMMY = { mobMaxHp: 2000000, mobLevel: 55 };
const hate = (k, ctx = {}) => spellHateAmount(spellHateDescriptor(SPELLS[k], 65), { ...DUMMY, ...ctx }).hate;

describe('spell hate matches the measured hate-list deltas (L65 caster, 2M HP dummies)', () => {
  it.each([
    ['cancelMagic', 1], ['pyrocruor', 111], ['forceOfAkilae', 1200], ['holyMight', 1260], ['sunstrike', 1615],
    ['greaterFetter', 10], ['ensnare', 1200], ['jolt', -500], ['turgur', 1200], ['malosini', 40],
    ['terrorOfThule', 600], ['flameLick', 1203], ['tashanian', 1210], ['wordOfMorell', 1200],
  ])('%s adds %i', (k, want) => {
    // Malosini was cast by a shaman, the rest by their own classes; only the bard cap depends on the class.
    expect(hate(k)).toBe(want);
  });
  it('a bard song is capped at 40 (Requiem of Time measured 40)', () => {
    expect(hate('requiem', { bard: true })).toBe(40);
    expect(hate('requiem')).toBe(1200);                       // the same spell from a non-bard: the full standard hate
    expect(hate('requiem', { bard: true, mobLevel: 15 })).toBe(1200);   // the cap only applies to mobs level 20 and up
  });
  it('a random-damage nuke stays inside the measured range (Shock of Magic: 1303..2984 seen)', () => {
    const hx = spellHateDescriptor(SPELLS.shockOfMagic, 65);
    expect(hx.r).toBe(1);
    expect(spellHateAmount(hx, { ...DUMMY, damage: 'lo' }).hate).toBe(1201);
    expect(spellHateAmount(hx, { ...DUMMY, damage: 'hi' }).hate).toBe(3000);
    for (const seen of [1899, 2653, 1884, 1303, 2984]) {
      expect(seen).toBeGreaterThanOrEqual(1201);
      expect(seen).toBeLessThanOrEqual(3000);
    }
  });
});

describe('the mob-HP part and the caps', () => {
  it('the standard part is max HP / 15, floored at 25, capped at 1200', () => {
    expect(hate('wordOfMorell', { mobMaxHp: 9000 })).toBe(600);
    expect(hate('wordOfMorell', { mobMaxHp: 100 })).toBe(25);
    expect(hate('wordOfMorell', { mobMaxHp: 50000 })).toBe(1200);
  });
  it('an unknown mob HP is guessed at the cap and marked', () => {
    const r = spellHateAmount(spellHateDescriptor(SPELLS.wordOfMorell, 65), {});
    expect(r).toEqual({ hate: 1200, est: true });
  });
  it('a pet is capped at 100 and a proc or click at 400 of non-damage hate; damage and instant hate stay on top', () => {
    expect(hate('holyMight', { pet: true })).toBe(160);
    expect(hate('holyMight', { proc: true })).toBe(460);
    expect(hate('terrorOfThule', { proc: true })).toBe(600);
  });
  it('a bard damage song adds its damage and no non-damage hate', () => {
    expect(hate('flameLick', { bard: true })).toBe(3);
  });
  it("Harm Touch carries the server's level bonus over 40 (20 a level, at most 400)", () => {
    const ht = row(88, 'Harm Touch', [0], [-1], [0], [10]);
    const unholy = row(2821, 'Harm Touch', [0], [-1], [0], [14]);   // the Unholy Aura HT: formula 10 too
    expect(spellHateAmount(spellHateDescriptor(ht, 65), DUMMY).hate).toBe(1 + 650 + 400);
    expect(spellHateAmount(spellHateDescriptor(ht, 50), DUMMY).hate).toBe(1 + 500 + 200);
    expect(spellHateAmount(spellHateDescriptor(ht, 40), DUMMY).hate).toBe(1 + 400);
    expect(spellHateAmount(spellHateDescriptor(unholy, 65), DUMMY).hate).toBe(1 + 650 + 400);
    const other = row(9999, 'Not Harm Touch', [0], [-1], [0], [10]);
    expect(spellHateAmount(spellHateDescriptor(other, 65), DUMMY).hate).toBe(651);
  });
  it('beneficial-only spells add nothing', () => {
    const heal = row(13, 'Complete Heal', [0], [7500], [0], [100]);
    expect(spellHateDescriptor(heal, 65)).toBe(null);
  });
});
