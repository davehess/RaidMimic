// test/mobinfo-snare-chip.test.js — Target Info says "snare / root immune", not "Unsnareable"; and an immunity only some
// same-name bodies carry is a dashed chip naming those classes (2026-12-17).
//
// The guild lead, 2026-10-15: "This mob is immune to runspeed changes but it doesn't say it anywhere until you cast
// on him." The flag was there as the catalog label "Unsnareable"; the chip now shows the game's own words and the
// game's message as its tooltip. The label stays the data contract — only what the chip shows changes.
//
// Run: npx vitest run test/mobinfo-snare-chip.test.js

import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, sliceBlock, evalBlock, stripJs } from './_source-slice.js';

const html = fs.readFileSync(path.join(ROOT, 'apps', 'mimic', 'mobinfo.html'), 'utf8');
const esc = sliceBlock(html, '  function esc(s){', '\n');
const block = sliceBlock(html, '  var WARN_SPECS = {', "+esc(s ? s[0] : label)+'</span>';\n  }\n");
const { specChip } = evalBlock(esc + block, ['specChip']);

describe('Target Info special-ability chips', () => {
  it('shows Unsnareable in the game\'s words, with the game\'s message as the tooltip', () => {
    const h = specChip('Unsnareable');
    // root too (2026-12-17): the server refuses root and run-speed spells on the same flag (EQMacEmu zone/spells.cpp)
    expect(h).toContain('>Snare / root immune<');
    expect(h).toContain('title="Your target is immune to changes in its movement: roots, snares');
    expect(h).toContain('class="chip imm"');
  });
  // The guild lead, 2026-10-16: "ADD IN A CARD for SILENCES or SILENCES(AOE)". The bot adds the label (bot 3.1.286).
  it('a silencing mob gets a warning card, AoE or single, with a tooltip', () => {
    const ae = specChip('Silences (AoE)');
    expect(ae).toContain('class="chip warn"');
    expect(ae).toContain('>Silences (AoE)<');
    expect(ae).toContain('title="This mob casts an area silence');
    expect(specChip('Silences')).toContain('class="chip warn"');
  });
  it('leaves every other label as it was', () => {
    expect(specChip('Unslowable')).toBe('<span class="chip imm">Unslowable</span>');
    expect(specChip('Enrage')).toBe('<span class="chip warn">Enrage</span>');
  });
  it('both chip rows (Stats tab and the summary) go through specChip', () => {
    const s = stripJs(html);
    expect(s).toMatch(/specChips \+= specChip\(slab\);/);
    expect(s).toMatch(/chips \+= lab === 'Area Rampage' \? aeChip\(mob\) : specChip\(lab\);/);   // the one chip with a reach in it (2026-11-15)
    expect(s).not.toMatch(/'<span class="'\+specClass\((slab|lab)\)\+'">'/);
  });
});

describe('an immunity only some same-name bodies carry (bot pack 14, specials_some)', () => {
  const someBlock = sliceBlock(html, '  function someChips(mob){', '\n    return out;\n  }\n');
  const { someChips } = evalBlock(esc + block + someBlock, ['someChips']);
  it('names the classes, is dashed, and is not stated as a fact', () => {
    const h = someChips({ specials_some: [{ label: 'Unmezzable', classes: ['warrior', 'shadow knight'], n: 3, of: 6 },
      { label: 'Unsnareable', classes: ['rogue', 'wizard', 'magician'], n: 3, of: 6 }] });
    expect(h).toContain('class="chip imm some"');
    expect(h).toContain('>Unmezzable: warrior, shadow knight only<');
    expect(h).toContain('>Snare / root immune: rogue, wizard, magician only<');
    expect(h).toContain('only the warrior, shadow knight types (3 of 6)');
    expect(someChips({ specials: ['Summon'] })).toBe('');
  });
  it('both chip rows draw them', () => {
    expect((stripJs(html).match(/\+= someChips\(mob\);/g) || []).length).toBe(2);
  });
});
