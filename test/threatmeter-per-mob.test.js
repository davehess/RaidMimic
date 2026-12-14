// test/threatmeter-per-mob.test.js — the Threat Meter overlay draws a per-mob hate list (Target / All) from
// /api/state `hateView`, and falls back to the fight-wide table when the agent sends none.
// Runs the real functions out of apps/mimic/threatmeter.html (evalBlock), so a comment cannot satisfy it.
//
// Run: npx vitest run test/threatmeter-per-mob.test.js

import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { readSource, sliceBlock, evalBlock, stripJs, ROOT } from './_source-slice.js';

const HTML = readSource(path.join(ROOT, 'apps', 'mimic', 'threatmeter.html'));
const block = sliceBlock(HTML, 'function esc(s)', '// ── hate view END');
const { buildBody, pickMob, hideMob } = evalBlock(block, ['buildBody', 'pickMob', 'hideMob']);

const e = (name, hate, extra) => Object.assign({ name, hate, src: 'self', est: false, pet_owner: null }, extra || {});

// A raid boss: a warrior holds it, a cleric and a wizard are below, a pet too. Two adds beside it.
const BOSS = {
  mob: 'a frenzied shik`nar', key: 'a frenzied shik`nar', top: 'Aldenmar', age_ms: 900,
  entries: [
    e('Aldenmar', 18234.5),
    e('Rex', 12000, { pet_owner: 'Corvale', src: 'seen' }),
    e('Brackwyn', 9100),
    e('Nyssara', 7400, { est: true }),
    e('Rethlan', 6000), e('Zarrin', 5000), e('Tavik', 4000), e('Ilsa', 3000), e('Marn', 2000),
    e('Orrin', 500),
  ],
};
const ADD1 = { mob: 'a shik`nar guard', key: 'a shik`nar guard', top: 'Rethlan', age_ms: 1200,
  entries: [e('Rethlan', 4000), e('Aldenmar', 3000), e('Brackwyn', 2000), e('Zarrin', 1500), e('Nyssara', 800)] };
const ADD2 = { mob: 'a shik`nar scout', key: 'a shik`nar scout', top: 'Zarrin', age_ms: 3000, entries: [e('Zarrin', 2500)] };

const state = (over) => ({
  character: 'Nyssara',
  currentEncounterThreat: { bossName: 'Fight Boss', perPlayer: { Aldenmar: { total: 9000 }, Brackwyn: { total: 4000 } } },
  hateView: Object.assign({ at: 1, source: 'merged', me: 'Nyssara', target: 'a shik`nar guard', mobs: [ADD1, BOSS, ADD2] }, over || {}),
});

const rowCount = (html) => (html.match(/class="row /g) || []).length;

describe('threat meter per-mob views', () => {
  it('target view picks the list of your target', () => {
    const b = buildBody(state(), 'target', null);
    expect(b.view).toBe('target');
    expect(b.boss).toBe('a shik`nar guard');
    expect(b.html).toContain('Rethlan');
    expect(b.html).not.toContain('Orrin');
  });

  it('a pinned mob wins over your target, and an unknown pin is ignored', () => {
    const pinned = buildBody(state(), 'target', 'a frenzied shik`nar');
    expect(pinned.boss).toBe('a frenzied shik`nar');
    expect(pinned.chips).toContain('data-mob=""'); // the un-pin chip
    expect(buildBody(state(), 'target', 'gone').boss).toBe('a shik`nar guard');
    expect(pickMob(state().hateView, null).pinned).toBe(false);
  });

  it('with no target match the first mob is shown', () => {
    expect(buildBody(state({ target: null }), 'target', null).boss).toBe('a shik`nar guard');
  });

  it('with no target on the list the view stays on the mob last shown while it is up (a healer on a tank)', () => {
    pickMob.last = null;
    const hv = (mobs) => state({ target: 'Aldenmar', mobs }).hateView;
    const first = pickMob(hv([ADD1, BOSS, ADD2])).mob;
    // the agent orders mobs by most recent hit, so the order changes every poll: the shown mob must not
    expect(pickMob(hv([BOSS, ADD2, ADD1])).mob).toBe(first);
    expect(pickMob(hv([ADD2, ADD1, BOSS])).mob).toBe(first);
    // it died (left the list): move to the first one, then stay there
    const rest = [BOSS, ADD2, ADD1].filter(m => m !== first);
    const next = pickMob(hv(rest)).mob;
    expect(next).toBe(rest[0]);
    expect(pickMob(hv([rest[1], rest[0]])).mob).toBe(next);
    // targeting a mob still wins, and becomes the one it stays on
    const other = rest[1];
    expect(pickMob(state({ target: other.mob, mobs: rest }).hateView).mob).toBe(other);
    expect(pickMob(hv(rest)).mob).toBe(other);
    pickMob.last = null;
  });

  it('chips list the other mobs with who is on top, escaped', () => {
    const b = buildBody(state(), 'target', null);
    expect(b.chips).toContain('frenzied shik`nar');
    expect(b.chips).toContain('<i>→ Aldenmar</i>');   // the arrow says "is on": the name alone read as part of the mob's name
    expect(b.chips).not.toContain('shik`nar guard');
    const evil = state({ mobs: [{ mob: '<b>x</b>', key: '"k"', top: '<i>', entries: [e('<img>', 5)] }], target: null });
    const html = buildBody(evil, 'target', null).html + buildBody(evil, 'all', null).html;
    expect(html).not.toContain('<img>');
    expect(html).toContain('&lt;img&gt;');
  });

  it("a test server's #hatelist number sits next to the model's, with the melee bonus and a feign", () => {
    const withSrv = Object.assign({}, ADD2, { entries: [
      e('Zarrin', 2500, { server_hate: 2600, server_bonus: 2250 }),
      e('Aldenmar', 0, { src: 'server', server_hate: 900, server_feigned: true }),
    ] });
    const html = buildBody(state({ target: 'a shik`nar scout', mobs: [withSrv] }), 'target', null).html;
    expect(html).toContain('<span class="srv">srv 3k +2k</span>');   // the meter's own k rounding; exact values go to the grading file
    expect(html).toContain('srv 900 FD');
    expect(buildBody(state(), 'target', null).html).not.toContain('class="srv"');   // live: no #hatelist, no column
  });
  it('gap readout shows only when you are not on top', () => {
    const below = buildBody(state(), 'target', 'a frenzied shik`nar').html;
    expect(below).toContain('to top');
    expect(below).toContain('−10.8k to top'); // 18234.5 - 7400
    const onTop = buildBody(state({ me: 'Aldenmar' }), 'target', 'a frenzied shik`nar').html;
    expect(onTop).not.toContain('to top');
    expect(onTop).toMatch(/class="row hv me leader"/);
  });

  it('top row is marked as having aggro and pet rows carry the owner', () => {
    const html = buildBody(state(), 'target', 'a frenzied shik`nar').html;
    // Says what it is (Mimic's count) rather than claiming aggro the server picks with its melee-range bonus (Torture trial).
    expect(html).toMatch(/class="row hv leader" title="most hate \(Mimic's count; the server also favours melee range\)"/);
    expect(html).toContain('Rex (Corvale)');
  });

  it('est and seen rows get the dim class, self rows do not', () => {
    const html = buildBody(state(), 'target', 'a frenzied shik`nar').html;
    const rows = html.split('<div class="row ').slice(1);
    const byName = (n) => rows.find(r => r.includes('>' + n));
    expect(byName('Nyssara')).toMatch(/^hv me dim/); // est
    expect(byName('Rex')).toMatch(/^hv dim/);        // seen
    expect(byName('Brackwyn')).not.toMatch(/dim/);
  });

  it('a baseline-only row is quiet and says so; a row with real hate is not', () => {
    const boss = { mob: 'a lone orc', key: 'a lone orc', top: 'Aldenmar', age_ms: 1,
      entries: [e('Aldenmar', 900, { est: ['swing'] }), e('Brackwyn', 20, { est: ['baseline'] })] };
    const html = buildBody(state({ mobs: [boss], target: 'a lone orc' }), 'target', null).html;
    const rows = html.split('<div class="row ').slice(1);
    const byName = (n) => rows.find(r => r.includes('>' + n));
    expect(byName('Brackwyn')).toMatch(/^hv[^"]* base/);
    // In words on the row itself, and no number: a locked overlay shows no tooltip, and a bare "20" read as a guess.
    expect(byName('Brackwyn')).toContain('<span class="gap">no hate yet</span>');
    expect(byName('Brackwyn')).toContain('<span class="total">–</span>');
    expect(byName('Brackwyn')).toContain('width:0%');
    expect(byName('Aldenmar')).not.toMatch(/^[^"]*base/);
    expect(byName('Aldenmar')).not.toContain('no hate yet');
    expect(byName('Aldenmar')).toContain('<span class="total">900</span>');
  });

  it('hateViewOff forces the Fight view and hides the switch; clearing it brings the saved view back', () => {
    const on = buildBody(Object.assign(state(), { hateViewOff: true }), 'all', null);
    expect(on.view).toBe('fight');
    expect(on.off).toBe(true);
    expect(on.html).toContain('Aldenmar');                       // the fight-wide table, not the per-mob lists
    expect(on.html).not.toContain('mobhd');
    const off = buildBody(Object.assign(state(), { hateViewOff: false }), 'all', null);
    expect(off.view).toBe('all');
    expect(off.off).toBe(false);
    expect(buildBody(state(), 'all', null).view).toBe('all');    // absent: nothing changes
    const src = stripJs(HTML);
    expect(src).toContain("ctlEl.style.display = (b.hasHate && !b.off) ? 'flex' : 'none'");
    expect(src).toContain("getElementById('offnote').style.display = (b.off && b.hasHate) ? 'block' : 'none'");
    expect(src).toContain('Showing the whole fight. Per-mob lists are switched off for now.');
    expect(src).not.toMatch(/setItem\([^)]*hateViewOff/);        // the saved choice is never overwritten
  });

  it('target view shows 8 rows, then you as an extra row after a divider', () => {
    const boss = Object.assign({}, BOSS, { entries: BOSS.entries.concat([e('Nyssara', 100)]).filter(x => !(x.name === 'Nyssara' && x.est)) });
    // Nyssara now sits last (11th of 10 entries listed): 9 others, you at the bottom.
    const html = buildBody(state({ mobs: [boss], target: boss.mob }), 'target', null).html;
    expect(rowCount(html)).toBe(9);
    expect(html).toContain('class="divider"');
    expect(html.indexOf('divider')).toBeLessThan(html.lastIndexOf('Nyssara'));
    // and with you inside the top 8 there is no divider
    expect(buildBody(state(), 'target', 'a frenzied shik`nar').html).not.toContain('divider');
    expect(rowCount(buildBody(state(), 'target', 'a frenzied shik`nar').html)).toBe(8);
  });

  it('all view caps each mob at 3 rows plus your row, and 6 mobs', () => {
    const b = buildBody(state(), 'all', null);
    expect(b.view).toBe('all');
    // ADD1: top 3 (Rethlan, Aldenmar, Brackwyn) + Nyssara (4th+); BOSS: 3 + Nyssara; ADD2: Zarrin only.
    expect(rowCount(b.html)).toBe(4 + 4 + 1);
    expect(b.html).not.toContain('Zarrin</span><span class="gap');
    const many = Array.from({ length: 9 }, (_, i) => ({ mob: 'mob ' + i, key: 'mob ' + i, top: 'Zarrin', entries: [e('Zarrin', 10)] }));
    expect((buildBody(state({ mobs: many }), 'all', null).html.match(/class="mobhd/g) || []).length).toBe(6);
  });

  it('fight view and a missing hateView give the fight table, unchanged', () => {
    const fight = buildBody(state(), 'fight', null);
    expect(fight.view).toBe('fight');
    expect(fight.html).toContain('Aldenmar');
    expect(fight.html).toContain('class="bar"');
    for (const hv of [undefined, null, { mobs: [] }]) {
      const s = state(); s.hateView = hv;
      const b = buildBody(s, 'target', null);
      expect(b.hasHate).toBe(false);
      expect(b.view).toBe('fight');
      expect(b.html).toBe(fight.html);
    }
    expect(buildBody({}, 'target', null).empty).toBe(true);
  });

  it('source tag says in words whose lists these are: the whole raid when merged, my log only otherwise', () => {
    expect(buildBody(state(), 'target', null).source).toBe('whole raid');
    expect(buildBody(state({ source: 'local' }), 'target', null).source).toBe('my log only');
  });
});

describe('threat meter markup', () => {
  const js = stripJs(HTML.slice(HTML.indexOf('<script>')));
  it('view switch and chips are real buttons, choice is kept in localStorage inside try/catch', () => {
    expect(HTML).toMatch(/<button type="button" data-v="target">/);
    expect(js).toMatch(/localStorage\.setItem\([^)]*\)/);
    expect(js).toMatch(/try \{ localStorage\.setItem/);
    expect(js).toMatch(/try \{ var _sv = localStorage\.getItem/);
  });
});

// The guild lead, 2026-12-13, mid-raid: "threat shows mounts and needs to have an X on rows".
describe('mounts and the chip ✕', () => {
  const MOUNT = { mob: 'Thebob`s Mount', key: 'thebob`s mount', top: 'Dafeet', age_ms: 500, entries: [e('Dafeet', 900)] };
  it('a player\'s mount never shows: not as a chip, not in All, not as the picked list', () => {
    const s = state({ mobs: [MOUNT, ADD1, BOSS, ADD2], target: null });
    const t = buildBody(s, 'target', null);
    expect(t.chips).not.toContain('Mount');
    expect(t.boss).not.toBe('Thebob`s Mount');
    expect(buildBody(s, 'all', null).html).not.toContain('Mount');
    const apos = { ...MOUNT, mob: "Thebob's Mount", key: "thebob's mount" };
    expect(buildBody(state({ mobs: [apos, ADD1] }), 'target', null).chips).not.toContain('Mount');
  });
  it('every chip but your target has a ✕; pressing it hides that mob until it is hit again', () => {
    const t = buildBody(state(), 'target', null);
    expect(t.chips).toContain('data-x="a frenzied shik`nar"');
    // Your target: no ✕. Pin another mob so the target is drawn as a chip at all (Execution trial, 2026-12-14: unpinned,
    // the target is the shown list and never a chip, so this line could not fail).
    const pinned = buildBody(state(), 'target', 'a frenzied shik`nar');
    expect(pinned.chips).toContain('data-mob="a shik`nar guard"');
    expect(pinned.chips).not.toContain('data-x="a shik`nar guard"');
    expect(pinned.chips).toContain('data-x="a shik`nar scout"');
    const now = Date.now();
    hideMob('a frenzied shik`nar', now);
    expect(buildBody(state(), 'target', null).chips).not.toContain('frenzied');
    // hit again after the press (its list is younger than the press): back on the strip
    const hitAgain = { ...BOSS, age_ms: 0 };
    hideMob('a frenzied shik`nar', now - 5000);
    expect(buildBody(state({ mobs: [ADD1, hitAgain, ADD2] }), 'target', null).chips).toContain('frenzied');
  });
  it('a hidden mob you then target is shown anyway', () => {
    hideMob('a shik`nar scout', Date.now());
    expect(buildBody(state({ target: 'a shik`nar scout' }), 'target', null).boss).toBe('a shik`nar scout');
  });
});
