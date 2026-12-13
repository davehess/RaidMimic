// test/parse-timeline-tab.test.js — the parse page's default (tabbed) layout carries the damage chart and the full fight
// timeline. The tabbed redesign (web 2.2.7) left both in the old layout only, and live ran without them for weeks (the guild
// lead, 2026-12-10: "website is missing our fight timeline"). Source-text checks, comments stripped.
// Run: npx vitest run test/parse-timeline-tab.test.js
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, stripJs } from './_source-slice.js';

const page = stripJs(fs.readFileSync(path.join(ROOT, 'web/app/parses/[id]/page.tsx'), 'utf8'));
const tabbed = stripJs(fs.readFileSync(path.join(ROOT, 'web/components/parse-result/TabbedResult.tsx'), 'utf8'));

describe('parse page: chart and timeline in the tabbed layout', () => {
  it('the page hands the damage chart and the full fight log to TabbedResult', () => {
    const call = page.slice(page.indexOf('<TabbedResult'), page.indexOf('/>', page.indexOf('<FightEventLog embedded')) + 2);
    expect(call).toMatch(/chart=\{[\s\S]*<DamageCurve/);
    expect(call).toMatch(/timeline=\{[\s\S]*<FightEventLog embedded[^>]*deaths=\{deaths\}[^>]*events=\{raidEvents\}[^>]*fires=\{fireEvents\}/);
  });
  it('TabbedResult shows the chart in the Damage tab and the full log in the Timeline tab when given', () => {
    expect(tabbed).toMatch(/cur\.key === 'timeline' && timeline \? timeline/);
    expect(tabbed).toMatch(/cur\.key === 'damage' && chart \? <div[^>]*>\{chart\}<\/div>/);
  });
});
