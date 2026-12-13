// Spread rings (the guild lead, 2026-12-11): a ring round players, per fight, for targeted AE nukes, and the names too close
// served to the Command Center. Runs the agent's real _spread* functions, the Map's real pure helpers and the overlay's real
// spreadHtml. Names are invented.
import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { readSource, ROOT, sliceBlock } from './_source-slice.js';

const agent = readSource(path.join(ROOT, 'packages', 'wolfpack-logsync', 'index.js'));
const cmd = readSource(path.join(ROOT, 'apps', 'mimic', 'command.html'));
const map = readSource(path.join(ROOT, 'apps', 'mimic', 'map.html'));

const T0 = 1_765_000_000_000;
const block = sliceBlock(agent, 'const SPREAD_STICKY_MS = ', '  } catch { return null; }\n}');

function load(env = {}) {
  const e = {
    _zealState: {}, _overlayTuning: {}, _lastRaidPipe: null,
    _mapPos: (loc) => loc && Number.isFinite(Number(loc.x)) ? { x: Number(loc.x), y: Number(loc.y), z: 0 } : null,
    MAP_CORPSE_RE: /[`'’]s\s+corpse\d*$/i, ...env,
  };
  // eslint-disable-next-line no-new-func
  return new Function(...Object.keys(e), block + '\nreturn { _spreadClusters, _spreadGuildTable, _spreadLocalClean, _spreadResolve, _spreadPickBoss, _spreadFor, _spreadLocal, _spreadSeen, SPREAD_STICKY_MS };')(...Object.values(e));
}
const P = (name, x, y) => ({ name, x, y });

describe('_spreadClusters', () => {
  const { _spreadClusters } = load();
  it('lists a close pair as one cluster with its distance', () => {
    const r = _spreadClusters([P('Aldenmar', 0, 0), P('Brackwyn', 30, 40), P('Corvale', 500, 0)], 60);
    expect(r.clusters).toEqual([{ names: ['Aldenmar', 'Brackwyn'], min_dist: 50 }]);
    expect(r.too_close).toEqual(['Aldenmar', 'Brackwyn']);
    expect(r.tracked).toBe(3);
  });
  it('chains three into one cluster although the ends are further apart than the radius', () => {
    const r = _spreadClusters([P('Aldenmar', 0, 0), P('Brackwyn', 40, 0), P('Corvale', 80, 0), P('Rethlan', 400, 400)], 45);
    expect(r.clusters.length).toBe(1);
    expect(r.clusters[0].names).toEqual(['Aldenmar', 'Brackwyn', 'Corvale']);
    expect(r.clusters[0].min_dist).toBe(40);
  });
  it('counts exactly the radius as too close, and a hair past it as spread', () => {
    expect(_spreadClusters([P('Aldenmar', 0, 0), P('Brackwyn', 50, 0)], 50).too_close.length).toBe(2);
    expect(_spreadClusters([P('Aldenmar', 0, 0), P('Brackwyn', 50.1, 0)], 50).too_close.length).toBe(0);
  });
  it('puts the biggest cluster first', () => {
    const r = _spreadClusters([P('Nyssara', 900, 0), P('Zarrin', 910, 0), P('Aldenmar', 0, 0), P('Brackwyn', 10, 0), P('Corvale', 20, 0)], 30);
    expect(r.clusters.map(c => c.names.length)).toEqual([3, 2]);
  });
  it('gives nothing for empty input, no radius, or junk rows', () => {
    expect(_spreadClusters([], 50).clusters).toEqual([]);
    expect(_spreadClusters(null, 50).clusters).toEqual([]);
    expect(_spreadClusters([P('Aldenmar', 0, 0), P('Brackwyn', 1, 1)], 0).clusters).toEqual([]);
    const junk = [null, {}, P('', 0, 0), P('Aldenmar', null, 0), P('Brackwyn', 'x', 0), P('Corvale', NaN, 0), P('Rethlan', 0, 0), P('rethlan', 1, 1)];
    const r = _spreadClusters(junk, 50);
    expect(r.tracked).toBe(1);   // the repeated name counts once, the rest are skipped
    expect(r.clusters).toEqual([]);
  });
});

describe('configuration', () => {
  const g = load();
  it('reads the guild table from an object or a JSON string and drops junk entry by entry', () => {
    const t = g._spreadGuildTable({ spread_rings: { 'Quarm': { spell: 'Storm Comet', radius: 60 }, bad: { radius: 0 }, worse: { radius: 9999 },
      str: 'x', long: { spell: 'y'.repeat(100), radius: 20 } } });
    expect(Object.keys(t).sort()).toEqual(['long', 'quarm']);
    expect(t.quarm).toEqual({ spell: 'Storm Comet', radius: 60 });
    expect(t.long.spell.length).toBe(40);
    expect(g._spreadGuildTable({ spread_rings: JSON.stringify({ quarm: { spell: 'Storm Comet', radius: 60 } }) }).quarm.radius).toBe(60);
  });
  it('ignores a guild value that is not JSON, not an object, or missing', () => {
    for (const v of ['{nope', '[1,2]', 7, null, undefined, '"x"']) expect(Object.keys(g._spreadGuildTable({ spread_rings: v }))).toEqual([]);
    expect(Object.keys(g._spreadGuildTable(null))).toEqual([]);
  });
  const guild = { quarm: { spell: 'Storm Comet', radius: 60 } };
  it('the player\'s own radius wins; a blank one uses the guild\'s; their OFF switches it off; no radius anywhere is off', () => {
    const local = (e) => g._spreadLocalClean({ Quarm: e });
    expect(g._spreadResolve('Quarm', local({ on: true, radius: 40, spell: 'Comet' }), guild)).toEqual({ spell: 'Comet', radius: 40, source: 'local' });
    expect(g._spreadResolve('quarm', local({ on: true, radius: null, spell: '' }), guild)).toEqual({ spell: 'Storm Comet', radius: 60, source: 'guild' });
    expect(g._spreadResolve('quarm', local({ on: false, radius: 40 }), guild)).toBeNull();
    expect(g._spreadResolve('quarm', null, guild)).toEqual({ spell: 'Storm Comet', radius: 60, source: 'guild' });
    expect(g._spreadResolve('quarm', local({ on: true, radius: null }), {})).toBeNull();
    expect(g._spreadResolve('someone else', null, guild)).toBeNull();
  });
  it('a config that names a known spell and gives no radius gets the server\'s radius; a configured radius still wins', () => {
    expect(g._spreadGuildTable({ spread_rings: { quarm: { spell: 'Storm Comet' } } }).quarm).toEqual({ spell: 'Storm Comet', radius: 30 });
    expect(g._spreadGuildTable({ spread_rings: { a: { spell: 'meteor storm' }, b: { spell: 'Comet of Flames' } } }).a.radius).toBe(80);
    expect(g._spreadGuildTable({ spread_rings: { quarm: { spell: 'Storm Comet', radius: 45 } } }).quarm.radius).toBe(45);
    expect(Object.keys(g._spreadGuildTable({ spread_rings: { quarm: { spell: 'Mystery Nuke' }, other: {} } }))).toEqual([]);
    const local = g._spreadLocalClean({ Quarm: { on: true, radius: null, spell: 'Meteor Storm' } });
    expect(g._spreadResolve('quarm', local, {})).toEqual({ spell: 'Meteor Storm', radius: 80, source: 'local' });
    expect(g._spreadResolve('quarm', local, { quarm: { spell: '', radius: 60 } }).radius).toBe(60);
  });
  it('cleans the local table: bad radius becomes blank, bad on becomes follow-the-guild', () => {
    const t = g._spreadLocalClean({ A: { on: 'yes', radius: 'abc', spell: 5 }, B: 3, C: { on: true, radius: '45' } });
    expect(t.a).toEqual({ on: null, radius: null, spell: '' });
    expect(t.b).toBeUndefined();
    expect(t.c.radius).toBe(45);
  });
});

describe('the active fight', () => {
  const g = load();
  const cfgOf = (b) => (b === 'quarm' || b === 'lord nagafen' ? { radius: 60 } : null);
  it('is your target when it has a config, and remembers it', () => {
    const r = g._spreadPickBoss('Quarm', null, cfgOf, T0);
    expect(r.boss).toBe('quarm');
    expect(r.seen).toEqual({ boss: 'quarm', at: T0 });
  });
  it('stays on the last configured boss for 10 minutes after you target something else, then lets go', () => {
    const seen = { boss: 'quarm', at: T0 };
    expect(g._spreadPickBoss('a crystalline add', seen, cfgOf, T0 + 9 * 60_000).boss).toBe('quarm');
    expect(g._spreadPickBoss(null, seen, cfgOf, T0 + g.SPREAD_STICKY_MS).boss).toBe('quarm');
    expect(g._spreadPickBoss('a crystalline add', seen, cfgOf, T0 + g.SPREAD_STICKY_MS + 1).boss).toBeNull();
  });
  it('a new configured target replaces the remembered one, and a remembered boss whose config went away is dropped', () => {
    expect(g._spreadPickBoss('Lord Nagafen', { boss: 'quarm', at: T0 }, cfgOf, T0 + 1000).boss).toBe('lord nagafen');
    expect(g._spreadPickBoss(null, { boss: 'gone', at: T0 }, cfgOf, T0 + 1000).boss).toBeNull();
  });
});

describe('_spreadFor (the block the Map and the Command Center share)', () => {
  const tuning = { spread_rings: { quarm: { spell: 'Storm Comet', radius: 60 } } };
  const st = (o = {}) => ({ updatedAt: T0, loc: { x: 0, y: 0 }, target_name: 'Quarm', target_type: 1,
    group_members: [{ name: 'Brackwyn', loc: { x: 30, y: 0 } }], ...o });
  const raid = (members, at = T0) => ({ at, members });
  const m = (name, x, y, o = {}) => ({ name, loc_x: x, loc_y: y, loc_z: 0, ...o });

  it('is null with no configuration at all (the feature is off)', () => {
    expect(load({ _zealState: { Aldenmar: st() } })._spreadFor('Aldenmar', T0)).toBeNull();
  });
  it('lists who is too close, marks you, and carries the config that applies', () => {
    const g = load({ _zealState: { Aldenmar: st() }, _overlayTuning: tuning, _lastRaidPipe: raid([m('Corvale', 500, 500), m('Rethlan', 520, 500)]) });
    const r = g._spreadFor('Aldenmar', T0);
    expect(r).toMatchObject({ boss: 'quarm', spell: 'Storm Comet', radius: 60, source: 'guild', you_too_close: true, too_close: ['Corvale', 'Rethlan', 'Aldenmar', 'Brackwyn'] });
    expect(r.clusters.map(c => c.names)).toEqual([['Corvale', 'Rethlan'], ['Aldenmar', 'Brackwyn']]);   // equal size: the closer pair first
  });
  it('skips stale positions and raiders at 0 health or with no position', () => {
    const roster = raid([m('Corvale', 10, 0), m('Rethlan', 20, 0, { hp_pct: 0 }), m('Nyssara', null, null), m('Zarrin', 0, 0, { loc_z: 0 })]);
    const g = load({ _zealState: { Aldenmar: st({ group_members: [] }) }, _overlayTuning: tuning, _lastRaidPipe: roster });
    expect(g._spreadFor('Aldenmar', T0).too_close).toEqual(['Aldenmar', 'Corvale']);
    const stale = load({ _zealState: { Aldenmar: st({ group_members: [] }) }, _overlayTuning: tuning, _lastRaidPipe: raid([m('Corvale', 10, 0)], T0 - 11_000) });
    expect(stale._spreadFor('Aldenmar', T0).too_close).toEqual([]);
    const oldSelf = load({ _zealState: { Aldenmar: st({ updatedAt: T0 - 11_000 }) }, _overlayTuning: tuning, _lastRaidPipe: raid([m('Corvale', 10, 0)]) });
    expect(oldSelf._spreadFor('Aldenmar', T0).too_close).toEqual([]);
  });
  it('says all spread when nobody is close, and uses the player\'s own radius over the guild\'s', () => {
    const g = load({ _zealState: { Aldenmar: st() }, _overlayTuning: tuning });
    g._spreadLocal.set('aldenmar', g._spreadLocalClean({ quarm: { on: true, radius: 20, spell: 'Comet' } }));
    const r = g._spreadFor('Aldenmar', T0);
    expect(r).toMatchObject({ source: 'local', radius: 20, spell: 'Comet', too_close: [], you_too_close: false });
  });
  it('keeps the fight up after you retarget, for 10 minutes, and goes quiet after', () => {
    const states = { Aldenmar: st() };
    const g = load({ _zealState: states, _overlayTuning: tuning });
    expect(g._spreadFor('Aldenmar', T0)).not.toBeNull();
    states.Aldenmar = st({ target_name: 'a crystalline add' });
    expect(g._spreadFor('Aldenmar', T0 + 5 * 60_000)).not.toBeNull();
    expect(g._spreadFor('Aldenmar', T0 + 11 * 60_000)).toBeNull();
  });
  it('never throws into a poll', () => {
    const g = load({ _zealState: { Aldenmar: st() }, _overlayTuning: tuning, _mapPos: () => { throw new Error('boom'); } });
    expect(g._spreadFor('Aldenmar', T0)).toBeNull();
  });
});

describe('the Map\'s helpers', () => {
  // eslint-disable-next-line no-new-func
  const { spreadCfgClean, spreadRingSpec } = new Function(sliceBlock(map, '// ── pure helpers', '// ── end pure helpers ──')
    + '\nreturn { spreadCfgClean, spreadRingSpec };')();
  it('draws nothing without a spread block or a usable radius', () => {
    expect(spreadRingSpec(null)).toBeNull();
    expect(spreadRingSpec({ radius: 0 })).toBeNull();
    expect(spreadRingSpec({ radius: 9999 })).toBeNull();
  });
  it('labels the ring once and knows who is too close, whatever the case', () => {
    const s = spreadRingSpec({ spell: 'Storm Comet', radius: 60, too_close: ['Aldenmar'] });
    expect(s.label).toBe('Storm Comet · 60');
    expect(s.near.aldenmar).toBe(true);
    expect(spreadRingSpec({ radius: 12.34, too_close: [] }).label).toBe('Spread · 12.3');
  });
  it('cleans the saved table', () => {
    const t = spreadCfgClean({ Quarm: { on: true, radius: '60', spell: 'x' }, bad: 4, '': { on: true } });
    expect(Object.keys(t)).toEqual(['quarm']);
    expect(t.quarm).toEqual({ on: true, radius: 60, spell: 'x' });
  });
});

describe('the Command Center card', () => {
  const stubs = "var esc = function(s){ return String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\"/g,'&quot;'); };";
  const helpers = sliceBlock(cmd, '  function _isCollapsed(key){', "         + (col ? '▸' : '▾') + ' ' + esc(label) + cnt + '</span>';\n  }");
  const card = sliceBlock(cmd, '  function spreadHtml(a, me){', "    return h + '</div></div>';\n  }");
  const html = (collapsed) => {
    // eslint-disable-next-line no-new-func
    return new Function(stubs + 'var _collapsedSections = ' + JSON.stringify(collapsed) + ';' + helpers + card + '\nreturn spreadHtml;')();
  };
  const a = { boss: 'quarm', spell: 'Storm Comet', radius: 60, source: 'guild', you_too_close: false,
    clusters: [{ names: ['Corvale', 'Rethlan', 'Zarrin'], min_dist: 12.4 }, { names: ['Aldenmar', 'Brackwyn'], min_dist: 30 }],
    too_close: ['Corvale', 'Rethlan', 'Zarrin', 'Aldenmar', 'Brackwyn'] };

  it('lists each cluster on one line with its closest distance, and counts them in the head', () => {
    const h = html({})(a, 'Nyssara');
    expect(h).toContain('Spread out · Storm Comet (60)');
    expect(h).toContain('5 too close');
    expect(h).toContain('<span class="nm">Corvale · Rethlan · Zarrin</span><span class="d">12.4</span>');
    expect(h).not.toContain('YOU');
  });
  it('puts your cluster first, highlights your name and shows a YOU chip, even folded', () => {
    const mine = { ...a, you_too_close: true };
    const h = html({})(mine, 'Aldenmar');
    expect(h.indexOf('<b>Aldenmar</b>')).toBeLessThan(h.indexOf('Corvale'));
    expect(h).toContain('class="row hot me"');
    expect(html({ spread: true })(mine, 'Aldenmar')).toContain('<span class="aer-n da-chip up">YOU</span>');
    expect(html({ spread: true })(mine, 'Aldenmar')).not.toContain('Corvale');
  });
  it('says All spread in green when nobody is too close, and escapes names', () => {
    expect(html({})({ ...a, clusters: [], too_close: [] }, 'x')).toContain('da-chip up">All spread');
    expect(html({})({ ...a, clusters: [{ names: ['<b>x</b>', 'y'], min_dist: 1 }], too_close: ['<b>x</b>', 'y'] }, 'z')).toContain('&lt;b&gt;x');
  });
});
