// test/hub-buff-landings.test.js — a guild on raidmimic.com gets buff landings, sealed to its own guild (the guild lead,
// 2026-12-18, DECISIONS §733: "They should get the whole product"). Names and guild tags are invented.
//
// Three layers: the gate (requireAgentAuth over a fake store), the real POST /api/agent/buff_casts and GET
// /api/agent/target-buffs handlers sliced out of index.js and driven over an in-memory buff_casts table that honours the
// guild_id filter (a read that dropped it would show), and comment-stripped source assertions for the pieces that cannot
// be driven (the queue short-circuit, the zone map, the memory pools).
//
// Run: npx vitest run test/hub-buff-landings.test.js
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { BOT_INDEX, readSource, sliceBlock, stripJs } from './_source-slice.js';

const nodeRequire = createRequire(BOT_INDEX);
const supabase = nodeRequire('./utils/supabase');
const mimicLink = nodeRequire('./utils/mimicLink');
const lockout = nodeRequire('./utils/memberLockout');

const DISCORD = '210000000000000011';
const HUB = 'brackwyn-raiders';
const OTHER_HUB = 'corvale-crew';
const HOME = 'wolfpack';

// ── the gate ─────────────────────────────────────────────────────────────────────────────────────────────────────
describe('requireAgentAuth: buff-landing routes', () => {
  let sessionRow, tables, saved;
  beforeEach(() => {
    saved = {};
    for (const k of ['isEnabled', 'select', 'update']) saved[k] = supabase[k];
    supabase.isEnabled = () => true;
    supabase.update = async () => [];
    lockout._setForTest([]);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    sessionRow = { user_id: 'u-1', discord_id: DISCORD, revoked_at: null, guild_id: HUB };
    tables = {
      hub_guilds: [{ guild_id: HUB, suspended_at: null, plan: 'commons' }],
      hub_players: [{ discord_id: DISCORD, player_id: 'p-1', display_name: 'Aldenmar', deleted_at: null }],
      hub_memberships: [{ guild_id: HUB, player_id: 'p-1', role: 'member', left_at: null }],
    };
    supabase.select = async (table) => (table === 'mimic_sessions' ? [sessionRow] : tables[table] || []);
  });
  afterEach(() => {
    for (const k of Object.keys(saved)) supabase[k] = saved[k];
    vi.restoreAllMocks();
    lockout._setForTest([]);
  });
  function call(method, url) {
    const req = { method, url, headers: { authorization: `Bearer wpms_${crypto.randomBytes(32).toString('hex')}` }, socket: { remoteAddress: '203.0.113.9' } };
    const res = { status: null, body: '', writeHead(s) { this.status = s; }, end(b) { this.body = b || ''; } };
    return mimicLink.requireAgentAuth(req, res).then((identity) => ({ identity, res }));
  }
  const OPENED = [['POST', '/api/agent/buff_casts'], ['GET', '/api/agent/target-buffs?name=a%20mob'], ['GET', '/api/agent/raid-buff-queue?class=Cleric']];

  it('a commons guild passes the buff write and both reads', async () => {
    for (const [m, u] of OPENED) {
      const r = await call(m, u);
      expect(r.res.status, `${m} ${u}`).toBeNull();
      expect(r.identity, `${m} ${u}`).toMatchObject({ hub_guild: HUB, hub_plan: 'commons' });
    }
  });
  it('a managed guild passes them too, and self_hosted does not', async () => {
    tables.hub_guilds[0].plan = 'managed';
    expect((await call('POST', '/api/agent/buff_casts')).res.status).toBeNull();
    tables.hub_guilds[0].plan = 'self_hosted';
    expect((await call('POST', '/api/agent/buff_casts')).res.status).toBe(403);
  });
  it('a ~player session (no guild) does not pass any of them', async () => {
    sessionRow = { user_id: 'u-1', discord_id: DISCORD, revoked_at: null, scope: 'player', guild_id: mimicLink.PLAYER_HUB };
    for (const [m, u] of OPENED) {
      const r = await call(m, u);
      expect(r.identity, `${m} ${u}`).toBeNull();
      expect(r.res.status, `${m} ${u}`).toBe(403);
    }
  });
  it('the casting relay stays closed to a hub guild', async () => {
    const r = await call('GET', '/api/agent/target-casts?name=a%20mob');
    expect(r.identity).toBeNull();
    expect(r.res.status).toBe(403);
  });
});

// ── the real handlers over a guild-honouring store ───────────────────────────────────────────────────────────────
const bot = readSource(BOT_INDEX);
const writerBlock = sliceBlock(bot, 'const _JUNK_SPELL_RX', '// "Buffs feel laggy" report');
const readerBlock = sliceBlock(bot, 'const TARGET_BUFFS_CACHE_MS', '// ── Remote overlay tuning');

function makeStore() {
  const rows = [];
  const fake = {
    rows, selects: [], coverage: [], mgb: [], liveZoneCalls: 0, nameZoneCalls: 0,
    isEnabled: () => true,
    async rpc(fn, params) {
      if (fn !== 'insert_buff_casts') return null;
      for (const r of params.p_rows) rows.push({ ...r });
      return params.p_rows.length;
    },
    async select(table, qs) {
      fake.selects.push({ table, qs });
      if (table !== 'buff_casts') return [];
      const q = new URLSearchParams(qs);
      const g = (q.get('guild_id') || '').replace(/^eq\./, '');
      const t = (q.get('target') || '').replace(/^ilike\./, '').toLowerCase();
      return rows.filter(r => (!g || r.guild_id === g) && r.target.toLowerCase() === t).sort((a, b) => (a.cast_at < b.cast_at ? 1 : -1));
    },
  };
  return fake;
}
function build(store) {
  const fakeRequire = (m) => (m === './utils/supabase' ? store : m === './utils/ttlCache' ? nodeRequire('./utils/ttlCache') : nodeRequire(m));
  const env = { SUPABASE_GUILD_ID: HOME };
  // eslint-disable-next-line no-new-func
  return new Function('require', 'process', 'mimicLink', 'console', '_recordBuffCoverage', '_mgbService', '_trackUpload',
    '_liveZoneMap', '_nameZoneCount', '_zoneScopeKeepForName', '_idScopeKeep',
    `${writerBlock}\n${readerBlock}\nreturn { _handleAgentBuffCasts, _handleAgentTargetBuffs, _targetBuffsRelayCache, _targetBuffsRelayCacheHub };`)(
    fakeRequire, { env }, { requireAgentAuth: async () => store.identity }, { log() {}, warn() {}, error() {} },
    (g, who, casts) => store.coverage.push({ g, n: casts.length }),
    () => ({ noteLandings: (r) => store.mgb.push(...r) }),
    () => {},
    async () => { store.liveZoneCalls++; return new Map([['aldenmar', { zone_name: 'Wolf Pack Zone', zone_id: 1 }]]); },
    async () => { store.nameZoneCalls++; return 1; }, () => true, () => true);
}
const res = () => ({ status: null, body: '', writeHead(s) { this.status = s; }, end(b) { this.body = b || ''; } });
const post = (casts) => ({ method: 'POST', url: '/api/agent/buff_casts', headers: {}, ...Readable.from([Buffer.from(JSON.stringify({ casts }))]) });
function postReq(casts) {
  const r = Readable.from([Buffer.from(JSON.stringify({ casts }))]);
  r.method = 'POST'; r.url = '/api/agent/buff_casts'; r.headers = {};
  return r;
}
const getReq = (name) => ({ method: 'GET', url: `/api/agent/target-buffs?name=${encodeURIComponent(name)}`, headers: {} });
const landing = (target, spell, observer) => ({ target, spell_id: 100, spell_name: spell, dur_ticks: 100, cast_at: new Date().toISOString(), observer });

describe('buff landings are sealed to the session\'s guild', () => {
  let store, h;
  beforeEach(() => { store = makeStore(); h = build(store); });

  it('a hub write carries the hub guild id, never the process guild or one from the body', async () => {
    store.identity = { discord_id: DISCORD, hub_guild: HUB, guild_id: HUB, hub_plan: 'commons' };
    const c = landing('a gnoll', 'Slow', 'Aldenmar'); c.guild_id = HOME;
    const r = res();
    await h._handleAgentBuffCasts(postReq([c]), r);
    expect(r.status).toBe(200);
    expect(store.rows).toHaveLength(1);
    expect(store.rows[0].guild_id).toBe(HUB);
    expect(store.coverage).toEqual([{ g: HUB, n: 1 }]);
  });

  it('a hub write never looks up an unknown spell name (the name memo has no cap); a Wolf Pack write still does', async () => {
    const spellReads = () => store.selects.filter(s => s.table === 'eqemu_spells').length;
    store.identity = { discord_id: DISCORD, hub_guild: HUB, guild_id: HUB };
    const made = (i) => { const c = landing('a gnoll', `Made Up Spell ${i}`, 'Aldenmar'); c.spell_id = 0; return c; };
    await h._handleAgentBuffCasts(postReq([made(1), made(2), made(3)]), res());
    expect(spellReads()).toBe(0);
    expect(store.rows).toHaveLength(3);   // still stored, just unresolved
    store.identity = { discord_id: DISCORD, guild_id: null };
    await h._handleAgentBuffCasts(postReq([made(4)]), res());
    expect(spellReads()).toBe(1);
  });

  it('a Wolf Pack write still carries the process guild and still feeds the MGB detector; a hub write does not', async () => {
    store.identity = { discord_id: DISCORD, guild_id: null };
    await h._handleAgentBuffCasts(postReq([landing('a gnoll', 'Slow', 'Corvale')]), res());
    expect(store.rows[0].guild_id).toBe(HOME);
    expect(store.mgb).toHaveLength(1);
    store.identity = { discord_id: DISCORD, hub_guild: HUB, guild_id: HUB };
    await h._handleAgentBuffCasts(postReq([landing('a gnoll', 'Tash', 'Corvale')]), res());
    expect(store.mgb).toHaveLength(1);   // unchanged
  });

  it('a hub read never returns another guild\'s rows, in either direction', async () => {
    store.identity = { discord_id: DISCORD, guild_id: null };
    await h._handleAgentBuffCasts(postReq([landing('a gnoll', 'Wolf Slow', 'Corvale')]), res());
    store.identity = { discord_id: DISCORD, hub_guild: OTHER_HUB, guild_id: OTHER_HUB };
    await h._handleAgentBuffCasts(postReq([landing('a gnoll', 'Other Hub Tash', 'Zarrin')]), res());
    store.identity = { discord_id: DISCORD, hub_guild: HUB, guild_id: HUB };
    await h._handleAgentBuffCasts(postReq([landing('a gnoll', 'Hub Malo', 'Aldenmar')]), res());

    const names = async (identity) => {
      store.identity = identity;
      const r = res();
      await h._handleAgentTargetBuffs(getReq('a gnoll'), r);
      return JSON.parse(r.body).buffs.map(b => b.name).sort();
    };
    expect(await names({ discord_id: DISCORD, hub_guild: HUB, guild_id: HUB })).toEqual(['Hub Malo']);
    expect(await names({ discord_id: DISCORD, hub_guild: OTHER_HUB, guild_id: OTHER_HUB })).toEqual(['Other Hub Tash']);
    expect(await names({ discord_id: DISCORD, guild_id: null })).toEqual(['Wolf Slow']);
  });

  it('the relay cache is keyed by guild: a Wolf Pack answer is not served to a hub guild within the window', async () => {
    store.identity = { discord_id: DISCORD, guild_id: null };
    await h._handleAgentBuffCasts(postReq([landing('a gnoll', 'Wolf Slow', 'Corvale')]), res());
    const r1 = res(); await h._handleAgentTargetBuffs(getReq('a gnoll'), r1);
    expect(JSON.parse(r1.body).buffs).toHaveLength(1);
    store.identity = { discord_id: DISCORD, hub_guild: HUB, guild_id: HUB };
    const r2 = res(); await h._handleAgentTargetBuffs(getReq('a gnoll'), r2);   // same name, same window
    expect(JSON.parse(r2.body).buffs).toEqual([]);
    expect([...h._targetBuffsRelayCache.keys()].map(k => k.split('|')[0])).toEqual([HOME]);
    expect([...h._targetBuffsRelayCacheHub.keys()].map(k => k.split('|')[0])).toEqual([HUB]);
  });

  it('a hub session sending many distinct names cannot push Wolf Pack\'s cached answer out', async () => {
    store.identity = { discord_id: DISCORD, guild_id: null };
    await h._handleAgentTargetBuffs(getReq('the hot mob'), res());
    const homeKeys = [...h._targetBuffsRelayCache.keys()];
    store.identity = { discord_id: DISCORD, hub_guild: HUB, guild_id: HUB };
    for (let i = 0; i < 250; i++) await h._handleAgentTargetBuffs(getReq(`made up ${i}`), res());   // past the 200 cap
    expect([...h._targetBuffsRelayCache.keys()]).toEqual(homeKeys);
  });

  it('a hub read skips the name-zone lookup (unbounded memo, one read per name); Wolf Pack still uses it', async () => {
    store.identity = { discord_id: DISCORD, hub_guild: HUB, guild_id: HUB };
    await h._handleAgentTargetBuffs(getReq('a gnoll'), res());
    expect(store.nameZoneCalls).toBe(0);
    store.identity = { discord_id: DISCORD, guild_id: null };
    await h._handleAgentTargetBuffs(getReq('a gnoll'), res());
    expect(store.nameZoneCalls).toBe(1);
  });

  it('a hub read never consults Wolf Pack\'s live-state zone map', async () => {
    store.identity = { discord_id: DISCORD, hub_guild: HUB, guild_id: HUB };
    await h._handleAgentTargetBuffs(getReq('a gnoll'), res());
    expect(store.liveZoneCalls).toBe(0);
    store.identity = { discord_id: DISCORD, guild_id: null };
    await h._handleAgentTargetBuffs(getReq('a gnoll2'), res());
    expect(store.liveZoneCalls).toBe(1);
  });
});

// ── what cannot be driven ────────────────────────────────────────────────────────────────────────────────────────
describe('source: the queue, the memory pools, shedding and retention', () => {
  const clean = stripJs(bot);
  it('the raid-buff-queue answers a hub guild an empty queue before any bot-wide cache is read', () => {
    const block = stripJs(sliceBlock(bot, 'async function _handleAgentRaidBuffQueue', 'const rb = require'));
    expect(block).toMatch(/if \(identity\.hub_guild\) \{[\s\S]*buff_queue: \[\], debuff_queue: \[\]/);
    expect(block).not.toMatch(/_rbqBundleCache/);
  });
  it('the handlers take their guild from the session, and no handler reads the bare process guild any more', () => {
    const w = stripJs(writerBlock);
    const r = stripJs(readerBlock);
    expect(w).toMatch(/const guildId = _buffGuildId\(identity\);/);
    expect(r).toMatch(/const guildId = _buffGuildId\(identity\);/);
    expect(w).not.toMatch(/process\.env\.SUPABASE_GUILD_ID \|\| 'wolfpack'\s*;\s*\n\s*\/\/?\s*Resolved/);
    expect(r).not.toMatch(/process\.env\.SUPABASE_GUILD_ID/);
    expect(r).toMatch(/guild_id=eq\.\$\{encodeURIComponent\(guildId\)\}&target=ilike/);
    expect(r).toMatch(/const cacheKey = guildId \+ '\|'/);
    expect(r).toMatch(/identity\.hub_guild \? new Map\(\) : await _liveZoneMap\(\)/);
  });
  it('the MGB detector, one bot-wide pool, is fed only by the home guild', () => {
    expect(stripJs(writerBlock)).toMatch(/if \(!identity\.hub_guild\) try \{ _mgbService\(\)\.noteLandings\(resolved\); \}/);
  });
  it('the route keeps its shed flag and its per-uploader budget in front of the handler', () => {
    expect(clean).toMatch(/req\.url === '\/api\/agent\/buff_casts'\) \{\s*if \(await _isShedded\('buff_casts', res\)\) return;\s*if \(await _overBudget\('buff_casts', req, res\)\) return;/);
    expect(clean).toMatch(/buff_casts:\s+\{ perMin: 240, durable: true \}/);
  });
  it('the 7-day sweep is by time alone (it covers hub rows), and the free-guild sweep leaves buff_casts to it', () => {
    const sweepBlock = stripJs(sliceBlock(bot, "supabase.del('buff_casts'", ');'));
    expect(sweepBlock).toMatch(/cast_at=lt\./);
    expect(sweepBlock).not.toMatch(/guild_id/);
    const free = nodeRequire('./utils/hubFreeSweep');
    expect(free.TABLES.map(t => t.table)).not.toContain('buff_casts');
    expect(free.DEFAULT_KEEP_DAYS).toBe(9);
  });
});
