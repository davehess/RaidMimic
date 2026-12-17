// test/inventory-bank-slots.test.js — the character inventory page shows every bank bag.
//
// The guild lead, 2026-12-17: "the website is missing the last 6 bags it looks like on the bank". The page built the
// bank from Bank1..Bank24, and Quarm's bank has 30 slots, so B25..B30 never showed. It now counts up to the highest
// Bank slot the upload carries, at least 30.
//
// Run: npx vitest run test/inventory-bank-slots.test.js

import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { highestSlot } from '../web/lib/inventorySlots.ts';
import { stripJs, ROOT } from './_source-slice.js';

describe('highestSlot', () => {
  it('is at least the minimum, and reaches the highest container seen on its own row or inside it', () => {
    expect(highestSlot([], 'Bank', 30)).toBe(30);
    expect(highestSlot(['Bank3', 'Bank24-Slot1'], 'Bank', 30)).toBe(30);
    expect(highestSlot(['Bank31'], 'Bank', 30)).toBe(31);
    expect(highestSlot(['Bank33-Slot10'], 'Bank', 30)).toBe(33);
  });
  it('reads only its own family and never runs past 100', () => {
    expect(highestSlot(['SharedBank40', 'General50-Slot1', 'Bankx', 'Bank40-Slotx'], 'Bank', 30)).toBe(30);
    expect(highestSlot(['Bank999999'], 'Bank', 30)).toBe(100);
  });
});

describe('the page', () => {
  const page = stripJs(fs.readFileSync(path.join(ROOT, 'web/app/character/[name]/inventory/page.tsx'), 'utf8'));
  it('builds the bank from highestSlot with Quarm\'s 30, not a fixed 24', () => {
    expect(page).toContain("buildContainers('Bank', highestSlot(inv.map((r) => r.slot_label), 'Bank', 30), bankContainers)");
    expect(page).not.toMatch(/buildContainers\('Bank', 24/);
  });
});
