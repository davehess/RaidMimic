// test/mobinfo-attack-suggest.test.js — Target Info's attack-speed chip and Suggested line (the guild lead, 2026-12-02:
// "mob attack speed into the target info ... suggest Warrior or knight tank, CH or fast heals ... use our past kills
// and who tanked"). The bot sends hits_every_s / max_dps_est / slows / drains_mana / mem_blur / tank_history on the mob
// row (utils/mobCombat.js, estimates); the overlay turns them into a chip and at most three suggestion chips.
//
// Warlord Gintolaken's real row: delay 1.1 s, dual wield, 2212 max -> 4,022/s estimated; a slow (Storm Comet) and,
// from the server's script, hate drops.
//
// Mutation-checked (by hand, 2026-12-03): move fastS to 1.0 and "1.2 s is fast" fails; make histMin 1 and
// "under three kills never leads" fails.
//
// Run: npx vitest run test/mobinfo-attack-suggest.test.js

import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, sliceBlock, evalBlock, stripJs } from './_source-slice.js';

const html = fs.readFileSync(path.join(ROOT, 'apps', 'mimic', 'mobinfo.html'), 'utf8');
const esc = sliceBlock(html, '  function esc(s){', '\n');
const block = sliceBlock(html, '  var ATTACK_TUNE = {', "return out ? '<div class=\"spec\">' + out + '</div>' : '';\n  }\n");
const { ATTACK_TUNE, attackChip, suggestions, suggestHtml } = evalBlock(esc + block, ['ATTACK_TUNE', 'attackChip', 'suggestions', 'suggestHtml']);

const GINTO = { hits_every_s: 1.1, max_dps_est: 4022, specials: ['Enrage', 'Area Rampage'], slows: true, drains_mana: false, mem_blur: false };
const plain = { hits_every_s: 2, max_dps_est: 300, specials: [] };
const texts = (m, s) => suggestions(m, s).map((x) => x.t);

describe('attackChip', () => {
  it('says how often and how hard', () => {
    const h = attackChip(GINTO);
    expect(h).toContain('Hits every 1.1 s · up to 4,022/s');
    expect(h).toContain('title="');
  });
  it('1.2 s is fast (warn); 1.8 s is plain', () => {
    expect(attackChip({ hits_every_s: 1.2 })).toContain('chip warn');
    expect(attackChip({ hits_every_s: 1.3 })).toContain('chip warn');
    expect(attackChip({ hits_every_s: 1.8, max_dps_est: 500 })).not.toContain('warn');
  });
  it('without a damage estimate it still gives the speed', () => {
    expect(attackChip({ hits_every_s: 2 })).toContain('>Hits every 2 s<');
  });
  it('draws nothing for an older bot, no delay, or no mob', () => {
    for (const m of [{}, { hits_every_s: null }, { hits_every_s: 0 }, null]) expect(attackChip(m)).toBe('');
  });
});

describe('suggestions: tank', () => {
  it('hate drops or mem blur or a slow -> Knight', () => {
    expect(texts({ ...plain, mem_blur: true })[0]).toBe('Tank: Knight (hate drops)');
    expect(texts({ ...plain, slows: true })[0]).toBe('Tank: Knight (slows the tank)');
    expect(texts(plain, [{ type: 'hate_wipe' }])[0]).toBe('Tank: Knight (hate drops)');
    expect(texts(plain, [{ type: 'hate_drop' }])[0]).toBe('Tank: Knight (hate drops)');
  });
  it('very high damage, rampage or flurry -> Warrior', () => {
    expect(texts({ ...plain, max_dps_est: ATTACK_TUNE.heavyDps })[0]).toBe('Tank: Warrior (hits hard)');
    expect(texts({ ...plain, specials: ['Rampage'] })[0]).toBe('Tank: Warrior (rampage)');
    expect(texts({ ...plain, specials: ['Flurry'] })[0]).toBe('Tank: Warrior (flurry)');
  });
  it('both reasons are both said', () => {
    expect(texts(GINTO, [{ type: 'hate_drop' }])[0]).toBe('Tank: Knight (hate drops, slows the tank) · Warrior (hits hard, rampage)');
  });
  it('three or more past kills lead, with the rule reasons after', () => {
    const m = { ...GINTO, tank_history: { kills: 6, wipes: 0, sample: 6, by_class: { WAR: { kills: 5, wipes: 0 }, SHD: { kills: 1, wipes: 0 } } } };
    const t = texts(m)[0];
    expect(t.indexOf('Tank: Past kills: Warrior 5, Shadow Knight 1')).toBe(0);
    expect(t).toContain('Knight (slows the tank)');
    expect(t).not.toContain('small sample');
  });
  it('under three kills never leads and is marked a small sample', () => {
    const m = { ...plain, mem_blur: true, tank_history: { kills: 2, wipes: 0, sample: 2, by_class: { WAR: { kills: 2, wipes: 0 } } } };
    const t = texts(m)[0];
    expect(t).toBe('Tank: Knight (hate drops) · Past kills: Warrior 2 (small sample)');
    expect(t.indexOf('Past kills')).toBeGreaterThan(0);
  });
  it('history alone, small, still shows with the warning; never the word "better"', () => {
    const m = { ...plain, tank_history: { kills: 1, wipes: 0, sample: 1, by_class: { PAL: { kills: 1, wipes: 0 } } } };
    expect(texts(m)).toEqual(['Tank: Past kills: Paladin 1 (small sample)']);
    expect(JSON.stringify(suggestions(m))).not.toMatch(/better|best class/i);
  });
  it('wipes are named', () => {
    const m = { ...plain, tank_history: { by_class: { SHD: { kills: 1, wipes: 2 } } } };
    expect(texts(m)[0]).toBe('Tank: Past kills: Shadow Knight 1 (2 wipes)');
  });
  it('a history with no read tank (empty by_class) adds nothing', () => {
    expect(suggestions({ ...plain, tank_history: { kills: 4, wipes: 0, sample: 0, by_class: {} } })).toEqual([]);
  });
});

describe('suggestions: heals and defensive', () => {
  it('heavy steady melee -> CH chain', () => {
    expect(texts({ ...plain, max_dps_est: 1500 })).toContain('Heals: CH chain');
  });
  it('hate drops -> Fast heals; mana drain adds "watch healer mana"', () => {
    expect(texts({ ...plain, mem_blur: true })).toContain('Heals: Fast heals');
    expect(texts({ ...plain, drains_mana: true })).toEqual(['Heals: Fast heals, watch healer mana']);
  });
  it('heavy melee WITH hate drops gets both', () => {
    expect(texts({ ...plain, max_dps_est: 1500, mem_blur: true })).toContain('Heals: CH chain · Fast heals');
  });
  it('Defensive at pull from the threshold up, with a warn chip and a why', () => {
    const d = suggestions({ ...plain, max_dps_est: ATTACK_TUNE.defensiveDps }).find((x) => x.t === 'Defensive at pull');
    expect(d.warn).toBe(true);
    expect(d.why).toContain('2,000/s');
    expect(suggestions({ ...plain, max_dps_est: ATTACK_TUNE.defensiveDps - 1 }).some((x) => x.t === 'Defensive at pull')).toBe(false);
  });
  it('Gintolaken gets all three', () => {
    expect(texts(GINTO, [{ type: 'hate_drop' }]).map((t) => t.split(':')[0])).toEqual(['Tank', 'Heals', 'Defensive at pull']);
  });
  it('a plain mob, an older bot, or no mob gets no line at all', () => {
    for (const m of [plain, {}, null, { specials: [] }]) expect(suggestions(m)).toEqual([]);
    expect(suggestHtml(plain)).toBe('');
    expect(suggestHtml(null)).toBe('');
  });
});

describe('suggestHtml', () => {
  it('one chip each, every one with a tooltip, in a spec row', () => {
    const h = suggestHtml(GINTO, [{ type: 'hate_drop' }]);
    expect(h.startsWith('<div class="spec">')).toBe(true);
    expect((h.match(/class="chip sug/g) || []).length).toBe(3);
    expect((h.match(/title="/g) || []).length).toBe(3);
    expect(h).toContain('chip sug warn');
  });
  it('escapes', () => {
    expect(suggestHtml({ ...GINTO, tank_history: { by_class: { '<i>x': { kills: 5 } } } })).not.toContain('<i>');
  });
});

describe('wiring', () => {
  const s = stripJs(html);
  it('the Stats tab draws the chip with the others and the suggestions under them', () => {
    expect(s).toMatch(/chips \+= scriptChips\(mi\.script_mechanics\);\s*chips \+= councilWindowChip\(mi\.council_window\);\s*chips \+= attackChip\(mob\);/);
    expect(s).toMatch(/spec \+= suggestHtml\(mob, mi\.script_mechanics\);/);
  });
  it('the agent passes the whole catalog row on, live and past, so the new keys ride along', () => {
    const a = stripJs(fs.readFileSync(path.join(ROOT, 'packages', 'wolfpack-logsync', 'index.js'), 'utf8'));
    expect(a).toMatch(/mob:\s+cached && cached\.mob \? _pickMobBody\(cached\.mob, st, selfChar, myZoneId, Date\.now\(\)\) : null/);
    expect(a).toMatch(/mob: cached \? cached\.mob : null,\s*loading: !cached,/);
  });
});
