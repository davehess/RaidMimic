// test/raidmimic-dynamic-menu.test.js — the raidmimic.com menu for a signed-in guild leader (the guild lead, 2026-12-17: "the
// menus should be dynamic - i'm already a raid leader"). Runs the pure sectionsFor in web/lib/raidmimicNav.ts.
//
// Run: npx vitest run test/raidmimic-dynamic-menu.test.js

import { describe, it, expect } from 'vitest';
import { RAIDMIMIC_SECTIONS, sectionsFor, sectionOfPath, MENU_NAME_MAX } from '../web/lib/raidmimicNav.ts';
import { shellSectionOf } from '../web/lib/raidmimicShell.ts';

const lead = (id, name, role = 'owner') => ({ guild_id: id, name, role });
const guildPages = (list) => list.find(s => s.key === 'guild').pages;

describe('sectionsFor', () => {
  it('is the static list for no leads, null and undefined', () => {
    expect(sectionsFor([])).toBe(RAIDMIMIC_SECTIONS);
    expect(sectionsFor(null)).toBe(RAIDMIMIC_SECTIONS);
    expect(sectionsFor(undefined)).toBe(RAIDMIMIC_SECTIONS);
  });

  it('gives one lead Manage + settings, Set up, and Start another guild last; drops For guild leaders', () => {
    const pages = guildPages(sectionsFor([lead('ironpaws', 'Iron Paws')]));
    expect(pages.map(p => p.label)).toEqual(['Your guilds', 'Manage Iron Paws', 'Iron Paws settings', 'Set up', 'Start another guild']);
    expect(pages.map(p => p.href)).toContain('/guilds/ironpaws/settings');
    expect(pages.some(p => p.href === '/register')).toBe(false);
    expect(pages[pages.length - 1].href).toBe('/guilds/new');
  });

  it('leaves the other sections untouched', () => {
    const out = sectionsFor([lead('a', 'A')]);
    expect(out.filter(s => s.key !== 'guild')).toEqual(RAIDMIMIC_SECTIONS.filter(s => s.key !== 'guild'));
  });

  it('caps three leads at one Manage link each, and a fourth is left out', () => {
    const pages = guildPages(sectionsFor([lead('a', 'Alpha'), lead('b', 'Bravo'), lead('c', 'Cairn'), lead('d', 'Delta')]));
    expect(pages.map(p => p.label)).toEqual(['Your guilds', 'Manage Alpha', 'Manage Bravo', 'Manage Cairn', 'Set up', 'Start another guild']);
  });

  it('caps a long name and carries an HTML-looking one as plain text', () => {
    const long = 'X'.repeat(80);
    const html = '<b onclick=x()>Hi</b>';
    const p1 = guildPages(sectionsFor([lead('long', long)]));
    expect(p1[1].label.length).toBeLessThanOrEqual('Manage '.length + MENU_NAME_MAX);
    const p2 = guildPages(sectionsFor([lead('h', html)]));
    expect(p2[1].label).toBe(`Manage ${html}`);   // untouched text: React escapes it, nothing is built as HTML
    expect(p2[1].href).toBe('/guilds/h');
    const p3 = guildPages(sectionsFor([lead('a/b?x', 'Odd')]));
    expect(p3[1].href).toBe('/guilds/a%2Fb%3Fx');
  });

  it('keeps the side menu in step: /guilds/<slug> lands in the dynamic Guild section', () => {
    const out = sectionsFor([lead('ironpaws', 'Iron Paws')]);
    expect(sectionOfPath('/guilds/ironpaws', out)?.key).toBe('guild');
    expect(shellSectionOf('/guilds/ironpaws', out)?.pages.map(p => p.label)).toContain('Manage Iron Paws');
    expect(shellSectionOf('/guilds/ironpaws')?.pages.map(p => p.label)).not.toContain('Manage Iron Paws');
  });
});
