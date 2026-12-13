// test/ext-target-mob-list.test.js — the canonical targeted-mobs list behind Extended Target's untargeted rows.
//
// The guild lead, 2026-12-11: "the countdown should only start when nobody is targetting that mob … keep my tab targetted
// mobs for a certain timeframe or within a certain distance if they were stationary", then "a canonical list of these
// mobs as they're being targetted by raid, group, or a solo person should be available locally, and married up with the
// rest of the raid's information if the zone matches". The agent holds the list (the Map's remembered-mobs rules, ported:
// map.html is the original); extarget.html draws it.
//
// Names are invented. Run: npx vitest run test/ext-target-mob-list.test.js

import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, readSource, sliceBlock, stripJs, AGENT_INDEX } from './_source-slice.js';

const agentSrc = readSource(AGENT_INDEX);
const mapHtml = fs.readFileSync(path.join(ROOT, 'apps', 'mimic', 'map.html'), 'utf8');
const xtHtml = fs.readFileSync(path.join(ROOT, 'apps', 'mimic', 'extarget.html'), 'utf8');

function fresh() {
  const block = sliceBlock(agentSrc, '// ── Canonical targeted-mobs list', '\n// ── "My parses" proxy')
    + '\n' + sliceBlock(agentSrc, 'function _mapEngagedOrder(a, b) {', '\n}\n');
  // eslint-disable-next-line no-new-func
  return new Function('_mapZoneShort', '_mapServerXY', '_zealState',
    block + '\nreturn { _mobListNoteSelf, _mobListForget, _extWithMobList, _extSelfWithCountdown, _mobMems, _mobMotion, MOBS_RM };')(
    (z) => (Number(z) > 0 ? 'tz' + Number(z) : null),
    (l) => (l && Number.isFinite(Number(l.x)) && Number.isFinite(Number(l.y)) ? { x: Number(l.y), y: Number(l.x), z: Number(l.z) || 0 } : null),
    {});
}
const T0 = 1_700_000_000_000;
const URL12 = '/api/extended-target?scope=raid&hold=12&near=0';
// A Zeal frame for the character: target + where it stands, where I stand.
const frame = (name, id, hp, tx, ty, me) => ({ zone: 1, target_name: name, target_id: id, target_hp_pct: hp, target_type: 1,
  target_loc: { x: ty, y: tx, z: 0 }, loc: { x: me[1], y: me[0], z: 0 } });
// Tab A (0..900 ms), then B (1000..1900), then C (2000..) on the same spot, as 300 ms frames.
function tab(s, seq, ME = [0, 0]) {
  for (const [name, id, hp, x, y, from, to] of seq) for (let t = from; t <= to; t += 300) s._mobListNoteSelf('Aldenmar', frame(name, id, hp, x, y, ME), T0 + t);
}
const cur = (name, id, hp) => ({ name, kind: 'npc', spawn_id: id, hp_pct: hp, local: true, raider_count: 1, raiders: ['Aldenmar'] });
const answer = (s, targets, now, url = URL12, same = true) =>
  s._extWithMobList({ targets }, 'Aldenmar', { zone: 1 }, 'raid', url, T0 + now, same);
const untgt = (p) => p.targets.filter(t => t.untargeted);

describe('merge: tab A, B, C', () => {
  it('shows the current target on top and the two earlier ones below it, oldest reading first on a tie', () => {
    const s = fresh();
    tab(s, [['a gnoll', 11, 60, 10, 10, 0, 900], ['a gnoll', 12, 60, 50, 50, 1000, 1900], ['a gnoll', 13, 60, 90, 90, 2000, 2900]]);
    const p = answer(s, [cur('a gnoll', 13, 60)], 3000);
    expect(p.targets.map(t => t.spawn_id)).toEqual([13, 11, 12]);
    expect(p.targets[0].untargeted).toBeUndefined();
    expect(untgt(p).every(t => t.local && t.raider_count === 0)).toBe(true);
  });
  it('the lower-health one goes first (the Map\'s Engaged order)', () => {
    const s = fresh();
    tab(s, [['a gnoll', 11, 80, 10, 10, 0, 900], ['a gnoll', 12, 30, 50, 50, 1000, 1900], ['a gnoll', 13, 60, 90, 90, 2000, 2900]]);
    expect(untgt(answer(s, [cur('a gnoll', 13, 60)], 3000)).map(t => t.spawn_id)).toEqual([12, 11]);
  });
  it('a mob another raider targets is a normal row: no countdown, and the local copy does not double it', () => {
    const s = fresh();
    tab(s, [['a gnoll', 11, 60, 10, 10, 0, 900], ['a gnoll', 13, 60, 90, 90, 1000, 1900]]);
    const botRow = { name: 'a gnoll', kind: 'npc', spawn_id: 11, hp_pct: 55, raider_count: 2, raiders: ['Brackwyn', 'Corvale'] };
    const p = answer(s, [cur('a gnoll', 13, 60), botRow], 3000);
    expect(p.targets.map(t => t.spawn_id)).toEqual([13, 11]);
    expect(untgt(p)).toEqual([]);
    expect(p.targets[1].hp_pct).toBe(55);
  });
  it('no duplicate when the bot row has the name but no spawn id', () => {
    const s = fresh();
    tab(s, [['a gnoll', 11, 60, 10, 10, 0, 900], ['a gnoll', 13, 60, 90, 90, 1000, 1900]]);
    const p = answer(s, [cur('a gnoll', 13, 60), { name: 'a gnoll', kind: 'npc', spawn_id: null, hp_pct: 60, raider_count: 1, raiders: ['Corvale'] }], 3000);
    expect(p.targets.filter(t => /gnoll/.test(t.name)).length).toBe(2);
  });
  it('the same spawn tabbed twice is one entry', () => {
    const s = fresh();
    tab(s, [['a gnoll', 11, 60, 10, 10, 0, 900], ['a gnoll', 12, 60, 50, 50, 1000, 1900], ['a gnoll', 11, 50, 10, 10, 2000, 2900], ['a gnoll', 13, 60, 90, 90, 3000, 3900]]);
    const ids = untgt(answer(s, [cur('a gnoll', 13, 60)], 4000)).map(t => t.spawn_id);
    expect(ids.sort()).toEqual([11, 12]);
  });
});

describe('countdown', () => {
  it('starts RM.LOST_MS after the last targeting and runs for the keep window', () => {
    const s = fresh();
    tab(s, [['a gnoll', 11, 60, 10, 10, 0, 900], ['a gnoll', 13, 60, 90, 90, 1000, 5900]]);
    const r = untgt(answer(s, [cur('a gnoll', 13, 60)], 6000))[0];
    expect(r.untargeted_at).toBe(T0 + 900 + 2000);   // last frame of 11 at +900, plus the 2 s grace
    expect(r.keep_ms).toBe(12000);
  });
  it('drops the row at 0', () => {
    const s = fresh();
    tab(s, [['a gnoll', 11, 60, 10, 10, 0, 900], ['a gnoll', 13, 60, 90, 90, 1000, 1900]]);
    expect(untgt(answer(s, [cur('a gnoll', 13, 60)], 900 + 2000 + 11999)).length).toBe(1);
    expect(untgt(answer(s, [cur('a gnoll', 13, 60)], 900 + 2000 + 12000)).length).toBe(0);
    expect(Object.keys(s._mobMems.get('aldenmar|raid').mobs)).toEqual(['i:13']);
  });
  it('honours the 30 s option and ignores a value that is not offered', () => {
    const s = fresh();
    tab(s, [['a gnoll', 11, 60, 10, 10, 0, 900], ['a gnoll', 13, 60, 90, 90, 1000, 1900]]);
    expect(untgt(answer(s, [cur('a gnoll', 13, 60)], 20000, '/x?hold=30&near=0')).length).toBe(1);
    expect(untgt(answer(s, [cur('a gnoll', 13, 60)], 20000, '/x?hold=7&near=0')).length).toBe(0);
  });
  it('a death removes the mob at once, and a corpse in my window does too', () => {
    const s = fresh();
    tab(s, [['a gnoll', 11, 60, 10, 10, 0, 900], ['a gnoll', 13, 60, 90, 90, 1000, 1900]]);
    s._mobListForget('tz1', 11, 'a gnoll', T0 + 2500);
    expect(untgt(answer(s, [cur('a gnoll', 13, 60)], 3000)).length).toBe(0);
    const s2 = fresh();
    tab(s2, [['a gnoll', 11, 5, 10, 10, 0, 900], ["a gnoll's corpse", 11, 0, 10, 10, 1000, 1300], ['a gnoll', 13, 60, 90, 90, 1600, 1900]]);
    expect(untgt(answer(s2, [cur('a gnoll', 13, 60)], 3000)).length).toBe(0);
  });
  it('a new zone forgets everything', () => {
    const s = fresh();
    tab(s, [['a gnoll', 11, 60, 10, 10, 0, 900]]);
    s._mobListNoteSelf('Aldenmar', { ...frame('a bat', 99, 90, 0, 0, [0, 0]), zone: 2 }, T0 + 1000);
    expect(Object.keys(s._mobMems.get('aldenmar|raid').mobs)).toEqual(['i:99']);
  });
});

describe('keep still mobs nearby', () => {
  const NEAR = '/x?hold=12&near=100';
  function setup(me) {
    const s = fresh();
    // a still gnoll seen over 1.5 s, then tabbed away from to a second mob (me at `me`)
    tab(s, [['a gnoll', 11, 60, 10, 10, 0, 1500], ['a gnoll', 13, 60, 90, 90, 1800, 2400]], me);
    return s;
  }
  it('holds a stationary mob while I am within the distance, past the keep window', () => {
    const s = setup([20, 20]);
    const r = untgt(answer(s, [cur('a gnoll', 13, 60)], 60000, NEAR));
    expect(r.length).toBe(1);
    expect(r[0]).toMatchObject({ spawn_id: 11, kept_near: true, motion: 'still' });
  });
  it('releases it when I walk away: a fresh full window from the last moment it was held, then it drops', () => {
    const s = setup([20, 20]);
    answer(s, [cur('a gnoll', 13, 60)], 60000, NEAR);                       // held at +60 s
    s._mobListNoteSelf('Aldenmar', frame('a gnoll', 13, 60, 90, 90, [900, 900]), T0 + 61000);   // I am now far away
    const r = untgt(answer(s, [cur('a gnoll', 13, 60)], 62000, NEAR));
    expect(r[0]).toMatchObject({ kept_near: false, untargeted_at: T0 + 60000 });
    expect(untgt(answer(s, [cur('a gnoll', 13, 60)], 60000 + 12000, NEAR)).length).toBe(0);
  });
  it('does not hold a mob that was seen moving', () => {
    const s = fresh();
    for (let t = 0, x = 10; t <= 2400; t += 300, x += 10) s._mobListNoteSelf('Aldenmar', frame('a gnoll', 11, 60, x, 10, [x, 10]), T0 + t);   // ~33 units/s
    tab(s, [['a gnoll', 13, 60, 90, 90, 2700, 3000]], [20, 20]);
    expect(s._mobMotion(s._mobMems.get('aldenmar|raid').mobs['i:11']).kind).not.toBe('still');
    const r = untgt(answer(s, [cur('a gnoll', 13, 60)], 30000, NEAR));
    expect(r.length).toBe(0);   // 12 s keep over: not held
  });
  it('with no position for the mob only the timer applies', () => {
    const s = fresh();
    for (let t = 0; t <= 900; t += 300) s._mobListNoteSelf('Aldenmar', { zone: 1, target_name: 'a gnoll', target_id: 11, target_hp_pct: 60, target_type: 1, loc: { x: 0, y: 0, z: 0 } }, T0 + t);
    tab(s, [['a gnoll', 13, 60, 90, 90, 1200, 1500]], [0, 0]);
    expect(untgt(answer(s, [cur('a gnoll', 13, 60)], 60000, NEAR)).length).toBe(0);
  });
  it('off (0) is the plain timer even for a still mob in reach', () => {
    const s = setup([20, 20]);
    expect(untgt(answer(s, [cur('a gnoll', 13, 60)], 60000, '/x?hold=12&near=0')).length).toBe(0);
  });
});

describe('marrying the bot rows', () => {
  it('married only while the bot is scoped to my zone', () => {
    const s = fresh();
    s._mobListNoteSelf('Aldenmar', frame('a gnoll', 13, 60, 90, 90, [0, 0]), T0);
    answer(s, [cur('a gnoll', 13, 60), { name: 'a bat', kind: 'npc', spawn_id: 7, hp_pct: 50, raider_count: 3, raiders: ['Corvale'] }], 500, URL12, false);
    expect(Object.keys(s._mobMems.get('aldenmar|raid').mobs)).toEqual(['i:13']);
    answer(s, [cur('a gnoll', 13, 60), { name: 'a bat', kind: 'npc', spawn_id: 7, hp_pct: 50, raider_count: 3, raiders: ['Corvale'] }], 600, URL12, true);
    expect(Object.keys(s._mobMems.get('aldenmar|raid').mobs).sort()).toEqual(['i:13', 'i:7']);
  });
  it('a raider\'s target that nobody holds any more counts down too', () => {
    const s = fresh();
    s._mobListNoteSelf('Aldenmar', frame('a gnoll', 13, 60, 90, 90, [0, 0]), T0);
    answer(s, [cur('a gnoll', 13, 60), { name: 'a bat', kind: 'npc', spawn_id: 7, hp_pct: 50, raider_count: 1, raiders: ['Corvale'] }], 500);
    const r = untgt(answer(s, [cur('a gnoll', 13, 60)], 1500));
    expect(r.map(t => t.spawn_id)).toEqual([7]);
    expect(r[0].untargeted_at).toBe(T0 + 500 + 2000);
  });
});

describe('Self view follows the same rule', () => {
  it('every row but my current target counts down; the current one has no bar', () => {
    const s = fresh();
    tab(s, [['a gnoll', 11, 60, 10, 10, 0, 900], ['a gnoll', 13, 60, 90, 90, 1000, 3900]]);
    const p = s._extSelfWithCountdown({ scope: 'self', keep_secs: 60, targets: [
      { name: 'a gnoll', kind: 'npc', spawn_id: 13, hp_pct: 60, seen_secs: 0 }, { name: 'a gnoll', kind: 'npc', spawn_id: 11, hp_pct: 60, seen_secs: 3 }] },
    'Aldenmar', { zone: 1 }, '/x?scope=self&near=0', T0 + 3950);
    expect(p.targets[0].untargeted).toBeUndefined();
    expect(p.targets[1]).toMatchObject({ untargeted: true, keep_ms: 60000 });
  });
});

describe('source rules', () => {
  const clean = stripJs(xtHtml);
  it('the RM constants here agree with map.html\'s originals', () => {
    const m = /var RM = \{([^}]*)\}/.exec(stripJs(mapHtml));
    const mapRm = Object.fromEntries(m[1].split(',').map(p => p.split(':').map(x => x.trim())).map(([k, v]) => [k, Number(v)]));
    const s = fresh();
    for (const k of ['SAMPLES', 'WINDOW_MS', 'GAP_MS', 'LOST_MS', 'STILL_SPEED', 'APPROACH_COS', 'EXPIRE_MS', 'STILL_EXPIRE_MS', 'MAX']) expect(s.MOBS_RM[k], k).toBe(mapRm[k]);
  });
  it('the untargeted rows are ordered by the Map\'s own _mapEngagedOrder', () => {
    expect(stripJs(agentSrc)).toContain('rows.sort((a, b) => _mapEngagedOrder(proxy(a), proxy(b)))');
  });
  it('both keep options are shared preferences in the setup bundle, and the overlay stores them in try/catch', () => {
    const bundle = stripJs(fs.readFileSync(path.join(ROOT, 'apps', 'mimic', 'setupBundle.js'), 'utf8'));
    expect(bundle).toContain("['wp_ext_hold_secs', 'extarget', 'holdSecs', ONE_OF([12, 30, 60, 120])]");
    expect(bundle).toContain("['wp_ext_near_dist', 'extarget', 'nearDist', ONE_OF([0, 100, 200, 400])]");
    expect(clean).toMatch(/try \{ localStorage\.setItem\('wp_ext_hold_secs', String\(_hold\)\); \} catch \(e\) \{\}/);
    expect(clean).toMatch(/try \{ localStorage\.setItem\('wp_ext_near_dist', String\(_near\)\); \} catch \(e\) \{\}/);
  });
  it('the agent serves the list on the Extended Target route and at /api/mobs, and forgets on a death', () => {
    const a = stripJs(agentSrc);
    expect(a).toContain("req.url.indexOf('/api/mobs') === 0");
    expect(a).toContain('_mobListForget(zone, ev.spawn_id, ev.name, now)');
    expect(a).toContain('_mobListNoteSelf(character, st, Date.now())');
  });
  it('☠ killed posts to the Map\'s own route, and the buttons are armed for the hover handshake', () => {
    expect(clean).toContain("'/api/map-kill'");
    expect(clean).toContain('class="killbtn" data-wp-interact');
  });
  it('the keep selects are real <select>s (the preload arms them) with nothing under 11px', () => {
    expect(clean).toContain('<select id="holdSel"');
    expect(clean).toContain('<select id="nearSel"');
    const css = clean.slice(clean.indexOf('.holdbar{'), clean.indexOf('body.wp-in-canvas .holdbar'));
    expect(css.length).toBeGreaterThan(100);
    expect(css).not.toMatch(/font-size:\s*([0-9]|10)px/);
  });
});
