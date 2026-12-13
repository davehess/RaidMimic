// test/settings-sidebar.test.js — Mimic's Settings window is a section list on the left and ONE section on the
// right (the guild lead picked option B, 2026-12-03). Pins: every section is reachable from the list, the four
// headings follow the player setup path's order, every deep link (#zeal, #uistudio, #eqdates, the settings-goto
// IPC) lands inside a section the list can select, and the two "Wolf Pack ..." headings went neutral.
//
// Run: npx vitest run test/settings-sidebar.test.js

import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { ROOT, readSource } from './_source-slice.js';

const read = (...p) => readSource(path.join(ROOT, ...p));
// Whole-line comment strip only: a `//`-anywhere strip eats https:// inside strings.
const stripComments = (s) => s.replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '')
  .split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');

const html = stripComments(read('apps', 'mimic', 'settings.html'));
const main = stripComments(read('apps', 'mimic', 'main.js'));
const preload = stripComments(read('apps', 'mimic', 'preload.js'));
const dashboard = stripComments(read('packages', 'wolfpack-logsync', 'dashboard.html'));

// Every top-level <h2 ...> in the body (the one nested in #parserCard rides inside Raid Mimic party's section).
const h2s = [...html.matchAll(/^ {2}<h2\b([^>]*)>([\s\S]*?)<\/h2>/gm)].map((m) => ({
  attrs: m[1],
  text: m[2].replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim(),
  nav: (m[1].match(/data-nav="([^"]*)"/) || [])[1],
  group: (m[1].match(/data-group="([^"]*)"/) || [])[1],
  id: (m[1].match(/\bid="([^"]*)"/) || [])[1],
}));

describe('Settings section list', () => {
  it('finds the 18 sections', () => {
    // +1 2026-12-04: This PC → Files (agent log, Raid Mimic folder); +1 2026-12-06: Game → Steam Deck (Linux only);
    // +1 2026-12-11: This PC → Why Windows warns
    expect(h2s.length).toBe(18);
  });

  it('Steam Deck is its own Game entry, listed only on Linux', () => {
    const deck = h2s.find((h) => h.id === 'deck');
    expect(deck && deck.nav).toBe('Steam Deck');
    expect(deck.group).toBe('Game');
    expect(deck.attrs).toMatch(/data-linux-only/);
    const code = html.replace(/^\s*\/\/.*$/gm, '');
    expect(code).toMatch(/const onLinux = \/\^Linux\/i\.test\(navigator\.platform/);
    expect(code).toMatch(/hasAttribute\('data-linux-only'\) && !onLinux\) n\.removeAttribute\('data-group'\)/);
  });

  it('every section heading carries a list label and group, and each label appears once', () => {
    for (const h of h2s) {
      expect(h.nav, h.text).toBeTruthy();
      expect(h.group, h.text).toBeTruthy();
    }
    const labels = h2s.map((h) => h.nav);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it('the list has the four headings, in the setup path order', () => {
    expect(html).toMatch(/const GROUPS = \['Account', 'Game', 'Overlays', 'This PC'\];/);
    expect([...new Set(h2s.map((h) => h.group))].sort()).toEqual(['Account', 'Game', 'Overlays', 'This PC']);
  });

  it('the list is buttons in a nav with aria-current, arrow keys move, and the narrow form is a dropdown', () => {
    expect(html).toMatch(/createElement\('nav'\)/);
    expect(html).toMatch(/setAttribute\('aria-current', 'true'\)/);
    expect(html).toMatch(/e\.key === 'ArrowDown'/);
    expect(html).toMatch(/e\.key === 'ArrowUp'/);
    expect(html).toMatch(/@media \(max-width: 640px\)[\s\S]*#snavSel\{display:block\}/);
  });

  it('remembers the last section, guarded', () => {
    expect(html).toMatch(/try \{ localStorage\.setItem\(LS_KEY[^}]*\} catch/);
    expect(html).toMatch(/try \{ const saved = localStorage\.getItem\(LS_KEY\)/);
  });

  it('shows one section at a time', () => {
    expect(html).toMatch(/#cols > \.sec\{display:none\}/);
    expect(html).toMatch(/#cols > \.sec\.on\{display:block\}/);
  });
});

describe('Deep links select their section', () => {
  // Every plain-word section main.js or a renderer passes to openSettings / settings-goto.
  const callers = new Set();
  for (const src of [main, dashboard]) {
    for (const m of src.matchAll(/openSettings\('([a-z]{1,20})'\)/g)) callers.add(m[1]);
    for (const m of src.matchAll(/openSettings\("([a-z]{1,20})"\)/g)) callers.add(m[1]);
  }

  it('finds the known callers', () => {
    expect([...callers].sort()).toEqual(['eqdates', 'uistudio', 'zeal']);
  });

  it('every caller target is an element id inside a section the list owns', () => {
    for (const id of callers) {
      const h = h2s.find((x) => x.id === id);
      expect(h, id).toBeTruthy();
      expect(h.nav).toBeTruthy();
    }
  });

  it('the in-page goto selects the section before scrolling, for the hash and for settings-goto', () => {
    expect(html).toMatch(/window\.settingsSelectSection\(el\);\s*el\.scrollIntoView/);
    expect(html).toMatch(/_gotoSection\(\(location\.hash \|\| ''\)\.slice\(1\)\)/);
    expect(html).toMatch(/onSettingsGoto\(\(sec\) => \{[^}]*_gotoSection\(sec\)/);
    expect(preload).toMatch(/onSettingsGoto:\s*\(cb\)\s*=> ipcRenderer\.on\('settings-goto'/);
    expect(main).toMatch(/webContents\.send\('settings-goto', sec\)/);
    expect(main).toMatch(/loadFile\('settings\.html', sec \? \{ hash: sec \} : undefined\)/);
  });

  it('the first paint also opens the hash target (no flash of another section)', () => {
    expect(html).toMatch(/const hash = \(location\.hash \|\| ''\)\.slice\(1\);/);
  });
});

describe('Neutral headings', () => {
  it('no visible "Wolf Pack connection" or "Wolf Pack account" heading remains', () => {
    for (const h of h2s) {
      expect(h.text).not.toMatch(/wolf\s*pack\s+(connection|account)/i);
    }
    expect(h2s.find((h) => h.nav === 'Connection').text).toBe('Connection');
    expect(h2s.find((h) => h.nav === 'Your account').text).toMatch(/^Your account/);
    expect(html).not.toMatch(/<h2[^>]*>\s*Wolf Pack (connection|account)/);
  });

  it('ids and handlers behind the renamed sections did not move', () => {
    for (const id of ['token', 'botUrl', 'hubSel', 'hubBox', 'acctSignInLabel', 'save']) {
      expect(html).toContain(`id="${id}"`);
    }
  });
});
