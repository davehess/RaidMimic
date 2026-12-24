// test/dashboard-panes.test.js: the dashboard's tab groups (no long scroll) and the Group & raid window's one question
// (the guild lead, 2026-12-24). The functions are sliced out of dashboard.html and RUN.
//
// Run: npx vitest run test/dashboard-panes.test.js
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, sliceBlock, stripJs } from './_source-slice.js';

const html = fs.readFileSync(path.join(ROOT, 'packages', 'wolfpack-logsync', 'dashboard.html'), 'utf8');
const code = stripJs(html);
// One top-level function: from its first line to its closing brace (one-liners included).
const fn = (src, name) => { const h = 'function ' + name + '('; const i = src.indexOf(h); const nl = src.indexOf('\n', i); return src.slice(i, nl).endsWith('}') ? src.slice(i, nl) : sliceBlock(src, h, '\n}'); };
const load = (names, pre = '') => new Function(pre + names.map((n) => fn(html, n)).join('\n') + '\nreturn {' + names.join(',') + '};')();

describe('Group & raid: when it asks', () => {
  const { wpTogetherAskDue: due, wpTogetherLabel: label } = load(['wpTogetherAskDue', 'wpTogetherLabel'], 'var WP_TG_ASK_REST_MS = 14 * 86400000;');
  const NOW = 1e12, DAY = 86400000;
  const s = (share, rest = {}) => ({ partyShare: { on: false, waiting: false, people: 6, can: true, ...share }, ...rest });
  it('asks in a group with sharing off, and rests two weeks after an answer', () => {
    expect(due(s({}), 0, NOW)).toBe(true);
    expect(due(s({}), NOW - 13 * DAY, NOW)).toBe(false);
    expect(due(s({}), NOW - 15 * DAY, NOW)).toBe(true);
  });
  it('stays quiet when the answer could do nothing or is already given', () => {
    expect(due(s({ on: true }), 0, NOW)).toBe(false);
    expect(due(s({ people: 1 }), 0, NOW)).toBe(false);
    expect(due(s({ can: false }), 0, NOW)).toBe(false);
    expect(due(s({}, { raidCode: { code: 'BC-7KQ2' } }), 0, NOW)).toBe(false);
    expect(due(s({}, { partyView: { status: 'joined' } }), 0, NOW)).toBe(false);
    expect(due({}, 0, NOW)).toBe(false);
  });
  it('the button says what is running', () => {
    expect(label({})).toBe('🐺 Group & raid');
    expect(label(s({ on: true }))).toBe('🐺 Group & raid · on');
    expect(label({ partyView: { status: 'joined', members: 5 } })).toBe('🐺 Group & raid · 5 sharing');
    expect(label({ raidCode: { code: 'BC-7KQ2' }, partyView: { status: 'joined' } })).toContain('BC-7KQ2');
  });
  it('only the Share button turns sharing on', () => {
    expect(fn(code, 'wpTogetherAskYes')).toMatch(/wpPtShare\(true\)/);
    for (const f of ['wpTogetherPaint', 'wpTogetherAskDone', 'wpTogetherOpen']) expect(fn(code, f)).not.toMatch(/wpPtShare\(/);
  });
});

describe('tab groups', () => {
  const { wpPaneOf } = load(['wpPaneOf']);
  const PANES = new Function(html.slice(html.indexOf('var WP_PANES = {'), html.indexOf("var WP_PANE_KEY")) + 'return WP_PANES;')();
  it('every #id a group names exists on the page', () => {
    for (const defs of Object.values(PANES)) for (const [, ms] of defs) for (const m of ms) if (m[0] === '#') expect(html, m).toMatch(new RegExp('id="' + m.slice(1) + '"|id=.' + m.slice(1)));
  });
  it('a card no group names still has a group, so a new card is never lost', () => {
    const card = { id: 'brandNew', getAttribute: () => null, closest: () => null };
    for (const [tab, defs] of Object.entries(PANES)) {
      const name = wpPaneOf(defs, card, 'A brand new card');
      expect(name === 'A brand new card' || defs.some((d) => d[0] === name), tab).toBe(true);   // its own chip, or the tab's catch-all
    }
  });
});
