// test/command-engaged-boss.test.js — the Command Center's pinned "Engaged" boss block (the guild lead, 2026-12-03).
//
// "As a melee dps I wasn't near the fight, but I should have seen her on the command center the ENTIRE time, and her
// tank (and Ramp if applicable). When is slow falling off? debuffs?" Runs the agent's real engagedPick / engagedUpdate /
// engagedCard / _engagedSnapshot and the overlay's real engagedHtml. Names are invented.
// Rules guarded: the pin comes from the RAID's rows (your own boss target wins since 4.1.47, guarded in
// test/potime-cc-engaged-wall.test.js); it holds while nobody reports the boss and
// lets go on a kill or after 150 s of silence; a tank is never invented; a recast moves a debuff end later, never
// earlier; an ended slow stays as OFF; "none seen" is said instead of "none".
// Run: npx vitest run test/command-engaged-boss.test.js

import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { readSource, ROOT, sliceBlock, evalBlock } from './_source-slice.js';

const agent = readSource(path.join(ROOT, 'packages', 'wolfpack-logsync', 'index.js'));
const block = sliceBlock(agent, 'const ENGAGED_LOST_S = 150;', '// ── end engaged boss');
const NAMES = ['ENGAGED_LOST_S', 'ENGAGED_DEBUFF_MAX', '_engagedFresh', '_engagedKey', 'engagedPick', 'engagedNoteSlain', 'engagedUpdate',
  'engagedCard', '_engagedNoteRelayedRampage', '_remoteRampages', '_engagedSnapshot', '_engaged'];
const pure = evalBlock(block, NAMES);
const { ENGAGED_LOST_S, engagedPick, engagedUpdate, engagedCard, engagedNoteSlain, _engagedFresh, _engagedNoteRelayedRampage, _remoteRampages } = pure;

const T0 = 1_800_000_000_000;
const npc = (name, over = {}) => ({ name, kind: 'npc', raider_count: 8, hp_pct: 90, is_named: true, ambiguous: false, debuffs: [], ...over });
const boss = (n) => n === 'Xegony';
const inp = (rows, over = {}) => ({ rows, at: T0, isBoss: boss, ...over });

describe('engagedPick', () => {
  it('a catalog boss beats a mob with more raiders on it', () => {
    const p = engagedPick([npc('Zarrin the Hollow', { raider_count: 20 }), npc('Xegony', { raider_count: 6 })], boss);
    expect(p.row.name).toBe('Xegony');
    expect(p.boss).toBe(true);
  });
  it('an unlisted named mob needs raiders on it; an add (ambiguous name) never counts', () => {
    expect(engagedPick([npc('Brackwyn the Old', { raider_count: 3 })], boss)).toBeNull();
    expect(engagedPick([npc('Brackwyn the Old', { raider_count: 4 })], boss).row.name).toBe('Brackwyn the Old');
    expect(engagedPick([npc('a fiend', { raider_count: 30, ambiguous: true, is_named: false })], boss)).toBeNull();
  });
  it('skips stale rows, players and rows nobody is on', () => {
    expect(engagedPick([npc('Xegony', { stale: true }), npc('Xegony', { kind: 'player' }), npc('Xegony', { raider_count: 0 })], boss)).toBeNull();
  });
});

describe('the pin', () => {
  it('comes from the raid rows alone: your own target does not matter', () => {
    const st = _engagedFresh();
    const card = engagedUpdate(st, inp([npc('Xegony', { hp_pct: 71 })]), T0);
    expect(card.name).toBe('Xegony');
    expect(card.hp).toBe(71);
    expect(card.hp_age_s).toBeNull();
  });
  it('holds while nobody reports her, and says how long it has been', () => {
    const st = _engagedFresh();
    engagedUpdate(st, inp([npc('Xegony', { hp_pct: 55 })]), T0);
    const card = engagedUpdate(st, inp([]), T0 + 40_000);
    expect(card.name).toBe('Xegony');
    expect(card.hp).toBe(55);
    expect(card.hp_age_s).toBe(40);
  });
  it('a restored (stale) row keeps her pinned and carries the bot\'s own age', () => {
    const st = _engagedFresh();
    engagedUpdate(st, inp([npc('Xegony', { hp_pct: 55 })]), T0);
    const card = engagedUpdate(st, inp([npc('Xegony', { stale: true, stale_secs: 30, raider_count: 0 })]), T0 + 35_000);
    expect(card.hp_age_s).toBe(30);   // the bot saw her 30 s before this poll (T0 + 5 s), not 35 s after our own last row
  });
  it('lets go after 150 s of silence (she resets and repops)', () => {
    const st = _engagedFresh();
    engagedUpdate(st, inp([npc('Xegony', { hp_pct: 55 })]), T0);
    expect(engagedUpdate(st, inp([]), T0 + (ENGAGED_LOST_S - 1) * 1000)).not.toBeNull();
    expect(engagedUpdate(st, inp([]), T0 + (ENGAGED_LOST_S + 1) * 1000)).toBeNull();
  });
  it('a boss last seen nearly dead and then gone is a kill, and so is a slain line', () => {
    const st = _engagedFresh();
    engagedUpdate(st, inp([npc('Xegony', { hp_pct: 2 })]), T0);
    expect(engagedUpdate(st, inp([]), T0 + 3000)).toBeNull();
    const st2 = _engagedFresh();
    engagedUpdate(st2, inp([npc('Xegony', { hp_pct: 40 })]), T0);
    expect(engagedNoteSlain(st2, 'Xegony')).toBe(true);
    expect(engagedUpdate(st2, inp([]), T0 + 1000)).toBeNull();
    expect(engagedNoteSlain(st2, 'a fiend')).toBe(false);
  });
  it('a boss at healthy HP that vanishes stays pinned (not called dead on a guess)', () => {
    const st = _engagedFresh();
    engagedUpdate(st, inp([npc('Xegony', { hp_pct: 60 })]), T0);
    expect(engagedUpdate(st, inp([]), T0 + 20_000)).not.toBeNull();
  });
  it('moves to a catalog boss only when the pinned one is not one, or is no longer reported', () => {
    const st = _engagedFresh();
    engagedUpdate(st, inp([npc('Brackwyn the Old', { raider_count: 6 })]), T0);
    expect(engagedUpdate(st, inp([npc('Brackwyn the Old', { raider_count: 6 }), npc('Xegony', { raider_count: 2 })]), T0 + 2000).name).toBe('Xegony');
    expect(engagedUpdate(st, inp([npc('Brackwyn the Old', { raider_count: 9 }), npc('Xegony', { raider_count: 2 })]), T0 + 4000).name).toBe('Xegony');
  });
});

describe('the tank', () => {
  const rows = (extra = {}) => [npc('Xegony', extra)];
  it('is not invented: no source, no name', () => {
    const st = _engagedFresh();
    expect(engagedUpdate(st, inp(rows()), T0).tank).toBeNull();
  });
  it('a fresh melee connect in a near log wins', () => {
    const st = _engagedFresh();
    const c = engagedUpdate(st, inp(rows({ hit_tanks: ['Corvale'] }), { localTank: () => ({ name: 'Brackwyn', at: T0 - 3000 }) }), T0);
    expect(c.tank).toEqual({ name: 'Brackwyn', age_s: 3, source: 'log' });
  });
  it('else the raid\'s observation, else the heal chain; the last name is kept with its age', () => {
    const st = _engagedFresh();
    expect(engagedUpdate(st, inp(rows({ hit_tanks: ['Corvale'] })), T0).tank.source).toBe('raid');
    const st2 = _engagedFresh();
    expect(engagedUpdate(st2, inp(rows(), { chainTank: () => 'Rethlan' }), T0).tank).toEqual({ name: 'Rethlan', age_s: 0, source: 'chain' });
    const c = engagedUpdate(st2, inp(rows()), T0 + 40_000);
    expect(c.tank).toEqual({ name: 'Rethlan', age_s: 40, source: 'chain' });
  });
  it('a stale connect (over 15 s) is not "the tank right now"', () => {
    const st = _engagedFresh();
    expect(engagedUpdate(st, inp(rows(), { localTank: () => ({ name: 'Brackwyn', at: T0 - 30_000 }) }), T0).tank).toBeNull();
  });
});

describe('the rampage', () => {
  it('shows nothing until one is seen, then the latest victim, from your log or a relayed fire', () => {
    const st = _engagedFresh();
    expect(engagedUpdate(st, inp([npc('Xegony')]), T0).ramp).toBeNull();
    const c = engagedUpdate(st, inp([npc('Xegony')], { rampsFor: () => [{ target: 'Nyssara', at: T0 + 1000 }, { target: 'Zarrin', at: T0 + 5000 }] }), T0 + 6000);
    expect(c.ramp).toEqual({ target: 'Zarrin', age_s: 1 });
  });
  it('a rampage from before the fight began does not belong to it', () => {
    const st = _engagedFresh();
    const c = engagedUpdate(st, inp([npc('Xegony')], { rampsFor: () => [{ target: 'Nyssara', at: T0 - 120_000 }] }), T0);
    expect(c.ramp).toBeNull();
  });
  it('reads the relayed New Rampage fire: victim from the captures, boss label from the key', () => {
    _remoteRampages.clear();
    _engagedNoteRelayedRampage({ name: 'New Rampage', key: 'rampage:{"target":"Corvale"}', captures: { target: 'Corvale' } }, T0);
    _engagedNoteRelayedRampage({ name: 'New Rampage', key: 'rampage:{"target":"Rethlan","boss":"Joran"}', captures: { target: 'Rethlan' } }, T0 + 1);
    _engagedNoteRelayedRampage({ name: 'Death Touch', key: 'x', captures: { target: 'Nobody' } }, T0 + 2);
    expect([..._remoteRampages.keys()].sort()).toEqual(['corvale', 'rethlan']);
    expect(_remoteRampages.get('corvale').boss).toBeNull();
    expect(_remoteRampages.get('rethlan').boss).toBe('joran');
    _remoteRampages.clear();
  });
});

describe('debuffs', () => {
  const d = (name, kind, secs, at = T0) => ({ name, kind, end_ms: at + secs * 1000 });
  it('slow first, then by when each ends; "none seen" is reported, not "none"', () => {
    const st = _engagedFresh();
    const c = engagedUpdate(st, inp([npc('Xegony')], { debuffsFor: () => [d('Malosinia', null, 40), d('Turgur\'s Insects', 'slow', 72), d('Tashanian', null, 20)] }), T0);
    expect(c.debuffs.map(x => x.name)).toEqual(["Turgur's Insects", 'Tashanian', 'Malosinia']);
    expect(c.slow_seen).toBe(true);
    const none = engagedUpdate(_engagedFresh(), inp([npc('Xegony')], { debuffsFor: () => [d('Tashanian', null, 20)] }), T0);
    expect(none.slow_seen).toBe(false);
  });
  it('a recast moves the end later, a lower later reading never moves it earlier', () => {
    const st = _engagedFresh();
    engagedUpdate(st, inp([npc('Xegony')], { debuffsFor: () => [d('Turgur\'s Insects', 'slow', 60)] }), T0);
    let c = engagedUpdate(st, inp([npc('Xegony')], { debuffsFor: () => [d('Turgur\'s Insects', 'slow', 30)] }), T0 + 1000);
    expect(c.debuffs[0].end_ms).toBe(T0 + 60_000);
    c = engagedUpdate(st, inp([npc('Xegony')], { debuffsFor: () => [d('Turgur\'s Insects', 'slow', 90, T0 + 50_000)] }), T0 + 50_000);
    expect(c.debuffs[0].end_ms).toBe(T0 + 140_000);
  });
  it('an ended slow stays as OFF for the whole fight; another debuff goes a minute after it ends', () => {
    const st = _engagedFresh();
    engagedUpdate(st, inp([npc('Xegony')], { debuffsFor: () => [d('Turgur\'s Insects', 'slow', 60), d('Tashanian', null, 20)] }), T0);
    let c = engagedUpdate(st, inp([npc('Xegony')]), T0 + 70_000);
    expect(c.debuffs.map(x => [x.name, x.off])).toEqual([["Turgur's Insects", true], ['Tashanian', true]]);
    c = engagedUpdate(st, inp([npc('Xegony')]), T0 + 100_000);
    expect(c.debuffs.map(x => x.name)).toEqual(["Turgur's Insects"]);
    expect(c.slow_seen).toBe(true);
  });
  it('is capped so the card cannot grow without limit', () => {
    const many = Array.from({ length: 20 }, (_, i) => d('Debuff ' + String(i).padStart(2, '0'), null, 30 + i));
    expect(engagedUpdate(_engagedFresh(), inp([npc('Xegony')], { debuffsFor: () => many }), T0).debuffs.length).toBe(8);
  });
  it('a new boss starts clean: nothing carries over from the last fight', () => {
    const st = _engagedFresh();
    engagedUpdate(st, inp([npc('Xegony')], { debuffsFor: () => [d('Turgur\'s Insects', 'slow', 60)], chainTank: () => 'Rethlan' }), T0);
    engagedNoteSlain(st, 'Xegony');
    const c = engagedUpdate(st, inp([npc('Brackwyn the Old', { raider_count: 6 })]), T0 + 5000);
    expect(c.name).toBe('Brackwyn the Old');
    expect(c.debuffs).toEqual([]);
    expect(c.tank).toBeNull();
  });
});

describe('_engagedSnapshot reads what the agent already holds', () => {
  const prelude = `
    const _extTargetCache = new Map(); const stats = { recentTankHits: [], currentRampages: {}, currentRampage: null };
    const _zealState = {}; const CATALOG_CC_KINDS = ['mez','charm','fear','stun','root','snare','slow','silence'];
    const _spellByNameLower = new Map([['turgur\\'s insects', { cc: ['slow'] }], ['tashanian', { cc: [] }]]);
    let _fetched = 0; function fetchExtendedTarget() { _fetched++; }
    function _isGuestChar() { return false; } function _myFightIsBoss(n) { return n === 'Xegony'; } function _isEnrageBoss() { return false; }
    function chChainSnapshot() { return null; }
    let _local = []; function targetBuffsFor() { return _local; }
  `;
  const env = new Function(prelude + '\n' + block + '\nreturn { _engagedSnapshot, _engaged, _extTargetCache, stats, setLocal: (l) => { _local = l; }, fetched: () => _fetched };')();

  it('pins from the cached rows and ends debuffs from the cache time, minus a restored row\'s age', () => {
    env._extTargetCache.set('aldenmar', { at: T0, payload: { targets: [npc('Xegony', { hp_pct: 80, debuffs: [{ name: "Turgur's Insects", remaining_secs: 100 }, { name: 'Tashanian', remaining_secs: 50 }] })] } });
    const c = env._engagedSnapshot('Aldenmar', T0 + 2000);
    expect(env.fetched()).toBe(1);
    expect(c.name).toBe('Xegony');
    expect(c.debuffs.map(x => [x.name, x.kind, x.end_ms])).toEqual([["Turgur's Insects", 'slow', T0 + 100_000], ['Tashanian', null, T0 + 50_000]]);
    // she goes unreported: the bot restores the row with its own age, which comes off the remaining time
    env._extTargetCache.set('aldenmar', { at: T0 + 30_000, payload: { targets: [npc('Xegony', { stale: true, stale_secs: 30, raider_count: 0, debuffs: [{ name: "Turgur's Insects", remaining_secs: 100 }] })] } });
    const c2 = env._engagedSnapshot('Aldenmar', T0 + 31_000);
    expect(c2.debuffs[0].end_ms).toBe(T0 + 100_000);   // 100 s left when last seen, 30 s ago: ends where it did
  });
  it('a local landing is merged in, debuffs only, and a buff is left out', () => {
    env.setLocal([{ name: 'Tashanian', good: 0, remaining_secs: 90 }, { name: 'Spirit of Wolf', good: 1, remaining_secs: 900 }]);
    const c = env._engagedSnapshot('Aldenmar', T0 + 32_000);
    expect(c.debuffs.map(x => x.name)).toEqual(["Turgur's Insects", 'Tashanian']);
    expect(c.debuffs[1].end_ms).toBe(T0 + 122_000);   // the later of the bot's and our own
  });
  it('no character, no pin', () => {
    expect(env._engagedSnapshot(null, T0)).toBeNull();
  });
});

describe('the overlay card', () => {
  const cmd = readSource(path.join(ROOT, 'apps', 'mimic', 'command.html'));
  const body = sliceBlock(cmd, '  function engClockState(endMs, nowMs){', "    return h + '</div></div>';\n  }");
  const stubs = "var esc = function(s){ return String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\"/g,'&quot;'); };"
    + "var hpClass = function(p){ return p == null ? '' : (p <= 25 ? 'crit' : (p <= 50 ? 'low' : '')); };"
    + "var _isCollapsed = function(){ return false; };"
    + "var secToggle = function(k, label){ return esc(label); };";
  // eslint-disable-next-line no-new-func
  const { engagedHtml, engClockState, engAgeText } = new Function(stubs + body + '\nreturn { engagedHtml, engClockState, engAgeText };')();
  const card = (over = {}) => ({ name: 'Xegony', hp: 63, hp_age_s: null, tank: { name: 'Brackwyn', age_s: 2, source: 'log' }, ramp: null,
    debuffs: [{ name: "Turgur's Insects", kind: 'slow', end_ms: T0 + 72_000 }], slow_seen: true, ...over });

  it('draws the boss, HP, tank and a slow with a clock end, and no ramp when none was seen', () => {
    const h = engagedHtml(card());
    expect(h).toContain('Engaged · Xegony');
    expect(h).toContain('63%');
    expect(h).toContain('Tank <b>Brackwyn</b>');
    expect(h).not.toContain('Ramp');
    expect(h).toContain('data-eng-end="' + (T0 + 72_000) + '"');
    expect(h).not.toContain('none seen');
  });
  it('says "not seen" for a tank nobody saw, "none seen" for a slow nobody saw, and Ramp only when one was', () => {
    const h = engagedHtml(card({ tank: null, slow_seen: false, debuffs: [], ramp: { target: 'Corvale', age_s: 4 } }));
    expect(h).toContain('Tank <b>not seen</b>');
    expect(h).toContain('<span class="nm">Slow</span><span class="cls">none seen</span>');
    expect(h).toContain('Ramp <b>Corvale</b>');
  });
  it('shows an age only when the reading is old, in 10 s steps so the HTML is stable between polls', () => {
    expect(engagedHtml(card({ hp_age_s: 3 }))).not.toContain('last seen');
    expect(engagedHtml(card({ hp_age_s: 47 }))).toContain('last seen 40s ago');
    expect(engagedHtml(card({ hp_age_s: 49 }))).toBe(engagedHtml(card({ hp_age_s: 41 })));
    expect(engAgeText(125)).toBe('2m ago');
    expect(engagedHtml(card({ tank: { name: 'Brackwyn', age_s: 33, source: 'chain' } }))).toContain('30s ago');
  });
  it('escapes names', () => {
    expect(engagedHtml(card({ name: '<b>x</b>' }))).toContain('Engaged · &lt;b&gt;x&lt;/b&gt;');
  });
  it('clocks: m:ss, red under 0:15, OFF once the end has passed', () => {
    expect(engClockState(T0 + 72_000, T0)).toEqual({ text: '1:12', off: false, crit: false });
    expect(engClockState(T0 + 14_000, T0).crit).toBe(true);
    expect(engClockState(T0 - 1000, T0)).toEqual({ text: 'OFF', off: true, crit: true });
  });
  it('the overlay file keeps the verbatim-embed rule: no backtick, template hole or backslash', () => {
    expect(cmd.includes('`') || cmd.includes('${') || cmd.includes('\\')).toBe(false);
  });
});
