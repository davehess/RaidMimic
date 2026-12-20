// test/hub-free-sweep.test.js — free (commons) guilds on Raid Mimic (the guild lead, 2026-12-18, DECISIONS §733):
// they may upload parses, and their fights are swept after 9 days. Guild names are invented tags.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { BOT_INDEX, ROOT, readSource, sliceBlock, stripJs } from './_source-slice.js';
import { makeFakePostgrest } from './_fake-postgrest.js';

const nodeRequire = createRequire(BOT_INDEX);
const supabase = nodeRequire('./utils/supabase');
const mimicLink = nodeRequire('./utils/mimicLink');
const sweep = nodeRequire('./utils/hubFreeSweep');
const lockout = nodeRequire('./utils/memberLockout');

const DAY = 86400000;
const NOW = Date.parse('2026-12-18T12:00:00Z');
const iso = (ms) => new Date(ms).toISOString();

// ── the gate, run for real over a fake store ─────────────────────────────────────────────────────────────────────
describe('requireAgentAuth: a commons hub guild may upload parses', () => {
  const DISCORD = '210000000000000009';
  const HUB = 'brackwyn-raiders';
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
    return mimicLink.requireAgentAuth(req, res).then((identity) => ({ identity, res, body: res.body ? JSON.parse(res.body) : null }));
  }
  // every route outside FREE_ROUTES and the parse upload: still refused, and named for the lead's decision
  const STILL_PAID = [
    ['POST', '/api/agent/chat'], ['GET', '/api/agent/target-casts'], ['POST', '/api/agent/threat-snapshot'],
    ['POST', '/api/agent/live-state'], ['POST', '/api/agent/raid-roster'], ['POST', '/api/agent/bosskill'],
    ['POST', '/api/agent/lockout'], ['POST', '/api/agent/historical_chat'], ['POST', '/api/agent/tells'],
  ];

  it('a commons guild session passes POST /api/agent/encounter, scoped to its own guild', async () => {
    const r = await call('POST', '/api/agent/encounter');
    expect(r.res.status).toBeNull();
    expect(r.identity).toMatchObject({ hub_guild: HUB, hub_plan: 'commons', guild_id: HUB });
  });

  it('the spell catalog (game data) is served to a commons guild and to a player with no guild, query string and all', async () => {
    let r = await call('GET', '/api/agent/spell-catalog?since=abc');
    expect(r.res.status).toBeNull();
    expect(r.identity).toMatchObject({ hub_guild: HUB, hub_plan: 'commons' });
    sessionRow = { user_id: 'u-1', discord_id: DISCORD, revoked_at: null, scope: 'player', guild_id: mimicLink.PLAYER_HUB };
    r = await call('GET', '/api/agent/spell-catalog');
    expect(r.res.status).toBeNull();
  });

  it('every other paid route stays refused for commons', async () => {
    for (const [m, u] of STILL_PAID) {
      const r = await call(m, u);
      expect(r.identity, `${m} ${u}`).toBeNull();
      expect(r.res.status, `${m} ${u}`).toBe(403);
      expect(r.body.error, `${m} ${u}`).toBe('hub_scope');
    }
  });

  it('a player with no guild (~player) is still refused the parse upload', async () => {
    sessionRow = { user_id: 'u-1', discord_id: DISCORD, revoked_at: null, scope: 'player', guild_id: mimicLink.PLAYER_HUB };
    const r = await call('POST', '/api/agent/encounter');
    expect(r.identity).toBeNull();
    expect(r.body.error).toBe('plan_required');
  });

  it('a suspended guild ends the session, and a self-hosted guild is still refused', async () => {
    tables.hub_guilds[0].plan = 'self_hosted';
    expect((await call('POST', '/api/agent/encounter')).body.error).toBe('plan_required');
    tables.hub_guilds[0].plan = 'commons';
    tables.hub_guilds[0].suspended_at = iso(NOW);
    expect((await call('POST', '/api/agent/encounter')).res.status).toBe(401);
  });
});

// ── the plan ─────────────────────────────────────────────────────────────────────────────────────────────────────
describe('hubFreeSweep.buildPlan', () => {
  const G = (guild_id, plan) => ({ guild_id, plan });
  it('includes commons guilds only, never wolfpack, ~player or the process guild, and cuts at 9 days', () => {
    const plan = sweep.buildPlan({
      guilds: [G('alpha-crew', 'commons'), G('wolfpack', 'commons'), G('wolfpack', 'managed'), G('paid-crew', 'managed'),
        G('own-box', 'self_hosted'), G('~player', 'commons'), G('Bad Slug', 'commons'), G('home-guild', 'commons'), G('alpha-crew', 'commons')],
      now: NOW, keepDays: 9, processGuildId: 'home-guild',
    });
    expect(plan.map(p => p.guild_id)).toEqual(['alpha-crew']);
    expect(plan[0].cutoff).toBe(iso(NOW - 9 * DAY));
    expect(plan[0].tables.map(t => t.table)).toEqual(['encounter_threat_snapshots', 'encounter_events', 'encounters']);
  });
  it('the keep window comes from hub_free_keep_days, default 9', () => {
    expect(sweep.keepDays({})).toBe(9);
    expect(sweep.keepDays({ hub_free_keep_days: '14' })).toBe(14);
    expect(sweep.keepDays({ hub_free_keep_days: 'x' })).toBe(9);
  });
});

// ── the run ──────────────────────────────────────────────────────────────────────────────────────────────────────
describe('hubFreeSweep.run', () => {
  let db, deleted;
  const old = iso(NOW - 12 * DAY), fresh = iso(NOW - 2 * DAY);
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    db = makeFakePostgrest({
      hub_guilds: [{ guild_id: 'alpha-crew', plan: 'commons' }, { guild_id: 'paid-crew', plan: 'managed' }, { guild_id: 'wolfpack', plan: 'managed' }],
      encounters: [
        { id: 'e1', guild_id: 'alpha-crew', started_at: old }, { id: 'e2', guild_id: 'alpha-crew', started_at: fresh },
        { id: 'e3', guild_id: 'paid-crew', started_at: old }, { id: 'e4', guild_id: 'wolfpack', started_at: old },
      ],
      encounter_threat_snapshots: [{ id: 's1', guild_id: 'alpha-crew', snapshot_at: old }, { id: 's2', guild_id: 'wolfpack', snapshot_at: old }],
      encounter_events: [{ id: 'v1', guild_id: 'alpha-crew', at: old }],
    });
    deleted = [];
    db.del = async (table, qs) => {
      const g = /guild_id=eq\.([^&]+)/.exec(qs)[1];
      const ids = /id=in\.\(([^)]*)\)/.exec(qs)[1].split(',');
      db.tables[table] = db.tables[table].filter(r => !(r.guild_id === g && ids.includes(r.id)));
      ids.forEach(i => deleted.push(`${table}:${i}`));
      return true;
    };
    db.count = async (table, qs) => {
      const g = /guild_id=eq\.([^&]+)/.exec(qs)[1];
      const cut = Date.parse(decodeURIComponent(/=lt\.([^&]+)/.exec(qs)[1]));
      const col = sweep.TABLES.find(t => t.table === table).column;
      return db.tables[table].filter(r => r.guild_id === g && Date.parse(r[col]) < cut).length;
    };
  });
  afterEach(() => vi.restoreAllMocks());

  it('a failed request stops the whole run, armed or not, so a slow database is not hammered', async () => {
    const tick = () => NOW;
    let deletes = 0;
    db.del = async () => { deletes++; return false; };
    const armedRun = await sweep.run(db, { flag_hub_free_sweep: '1' }, { now: tick });
    expect(armedRun.stopped).toBe('error');
    expect(deletes).toBe(1);
    let counts = 0;
    db.count = async () => { counts++; return null; };
    const dryRun = await sweep.run(db, {}, { now: tick });
    expect(dryRun.stopped).toBe('error');
    expect(counts).toBe(1);
  });

  it('asks the database for commons guilds only, as well as filtering in code', async () => {
    const seen = [];
    const select = db.select.bind(db);
    db.select = async (table, qs, opts) => { seen.push(`${table}?${qs}`); return select(table, qs, opts); };
    await sweep.run(db, {}, { now: () => NOW });
    expect(seen.find(s => s.startsWith('hub_guilds?'))).toMatch(/(^|[?&])plan=eq\.commons(&|$)/);
  });

  it('one deadline covers the whole run', async () => {
    let t = NOW;
    const clock = () => (t += 60000);   // every read of the clock is a minute later
    const r = await sweep.run(db, {}, { now: clock, budgetMs: 120000 });
    expect(r.stopped).toBe('budget');
  });

  it('flag off: deletes nothing and logs the would-delete counts once per guild', async () => {
    const r = await sweep.run(db, {}, { now: () => NOW });
    expect(r.armed).toBe(false);
    expect(deleted).toEqual([]);
    expect(r.guilds).toEqual([{ guild_id: 'alpha-crew', tables: { encounter_threat_snapshots: 1, encounter_events: 1, encounters: 1 } }]);
    expect(console.log).toHaveBeenCalledTimes(1);
    expect(String(console.log.mock.calls[0][0])).toMatch(/WOULD delete/);
  });

  it('flag on: deletes only the old rows of the commons guild', async () => {
    const r = await sweep.run(db, { flag_hub_free_sweep: '1' }, { now: () => NOW });
    expect(r.armed).toBe(true);
    expect(deleted.sort()).toEqual(['encounter_events:v1', 'encounter_threat_snapshots:s1', 'encounters:e1']);
    expect(db.tables.encounters.map(e => e.id).sort()).toEqual(['e2', 'e3', 'e4']);
    expect(db.tables.encounter_threat_snapshots.map(e => e.id)).toEqual(['s2']);
  });

  it('is wired into the midnight chain, reading the tuning flag, and never builds a delete without the guild filter', () => {
    const bot = stripJs(readSource(BOT_INDEX));
    expect(bot).toMatch(/require\('\.\/utils\/hubFreeSweep'\)\.run\(supabase, tune/);
    const src = stripJs(fs.readFileSync(path.join(ROOT, 'utils/hubFreeSweep.js'), 'utf8'));
    expect(src).toMatch(/flag_hub_free_sweep/);
    expect(src).toMatch(/`guild_id=eq\.\$\{encodeURIComponent\(guildId\)\}&id=in\./);
  });
});
