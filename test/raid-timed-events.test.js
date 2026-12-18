// test/raid-timed-events.test.js — POST /api/agent/timed-events (the raid's timed events, Plane of Time first; DECISIONS §734).
// utils/raidTimedEvents.js runs for real against an in-memory stand-in for the supabase client; the handler is sliced from index.js.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import { readSource, sliceBlock, stripJs, stripSql, BOT_INDEX } from './_source-slice.js';

const require_ = createRequire(import.meta.url);
const te = require_('../utils/raidTimedEvents.js');
const mimicLink = require_('../utils/mimicLink.js');

const T0 = Date.parse('2026-12-18T01:30:00Z');
const MIN = 60 * 1000, HOUR = 60 * MIN;
const iso = (ms) => new Date(ms).toISOString();
const ev = (over = {}) => ({ zone: 'potimeb', event: 'phase_open', phase: 2, seen_at: iso(T0), ends_at: iso(T0 + 39_000), cite: 'potimeb/223077.lua:1275', ...over });
const clean = (over, now = T0) => te.validatePost({ events: [ev(over)] }, now).events[0];

function fakeSupabase() {
  const sb = { rows: [], upserts: [], dels: [], fail: { upsert: false, select: false }, enabled: true,
    isEnabled: () => sb.enabled, guildId: () => 'wolfpack',
    async select(t, qs) { if (sb.fail.select) return null; const g = /guild_id=eq\.([^&]+)/.exec(qs)[1]; return sb.rows.filter(r => r.guild_id === decodeURIComponent(g)).map(r => ({ ...r })); },
    async upsert(t, rows, on) { sb.upserts.push({ t, rows, on }); if (sb.fail.upsert) return null;
      for (const r of rows) { const i = sb.rows.findIndex(x => x.guild_id === r.guild_id && x.zone === r.zone && x.event === r.event); if (i >= 0) sb.rows[i] = { ...r }; else sb.rows.push({ ...r }); } return true; },
    async del(t, qs) { sb.dels.push({ t, qs }); const cut = decodeURIComponent(/ends_at=lt\.(.+)$/.exec(qs)[1]); sb.rows = sb.rows.filter(r => !(r.ends_at < cut)); return true; },
  };
  return sb;
}
let sb, store;
beforeEach(() => { sb = fakeSupabase(); store = te.create({ supabase: sb, flushMs: 1, now: () => T0 }); });
afterEach(() => store.reset());
const post = (events, g = 'wolfpack', now = T0) => store.post(g, te.validatePost({ events }, now).events, now);
const snap = (g = 'wolfpack') => store.snapshot(g);

describe('validation', () => {
  it('accepts the contract shape and keeps times as epoch ms', () => {
    expect(clean()).toMatchObject({ zone: 'potimeb', event: 'phase_open', phase: 2, seen_at: T0, ends_at: T0 + 39_000, cite: 'potimeb/223077.lua:1275' });
    expect(clean({ event: 'instance_clock', phase: null, ends_at: iso(T0 + 2 * HOUR) })).toMatchObject({ event: 'instance_clock', phase: null });
  });
  it('rejects a bad zone, event, phase, time, or shape (the event is dropped, not the batch)', () => {
    const bad = [{ zone: 'poair' }, { event: 'boom' }, { phase: 0 }, { phase: 7 }, { phase: 1.5 }, { phase: null }, { seen_at: 'x' }, { ends_at: 5 },
      { seen_at: iso(T0 + 11 * MIN), ends_at: iso(T0 + 12 * MIN) }, { seen_at: iso(T0 - 13 * HOUR - MIN), ends_at: iso(T0 - 12 * HOUR) },
      { ends_at: iso(T0 - 2 * MIN) }, { ends_at: iso(T0 + 13 * HOUR + MIN) }, { cite: 5 }, null];
    for (const b of bad) expect(te.validatePost({ events: [b === null ? null : ev(b)] }, T0).events).toEqual([]);
    expect(te.validatePost({ events: [ev({ phase: 0 }), ev()] }, T0).events).toHaveLength(1);
  });
  it('edges just inside are accepted; the cite is capped; an instance_clock needs no phase', () => {
    expect(clean({ seen_at: iso(T0 + 2 * MIN), ends_at: iso(T0 + 2 * MIN + 1000) })).toBeTruthy();
    expect(clean({ ends_at: iso(T0 + 2 * MIN) })).toBeTruthy();
    expect(clean({ ends_at: iso(T0 - MIN) })).toBeTruthy();
    expect(clean({ cite: 'x'.repeat(500) }).cite).toHaveLength(200);
    expect(clean({ event: 'instance_clock', phase: null })).toBeTruthy();
  });
  it('no single report can pin the board: a phase_open more than 2 min out, or a report from 2+ min in the future, is dropped', () => {
    // the Trial of Lashing's attack: phase 6 "opening" in 12 h would have outranked every honest report all night
    expect(te.validatePost({ events: [ev({ phase: 6, ends_at: iso(T0 + 12 * HOUR) })] }, T0).events).toEqual([]);
    expect(te.validatePost({ events: [ev({ ends_at: iso(T0 + 2 * MIN + 1000) })] }, T0).events).toEqual([]);
    expect(te.validatePost({ events: [ev({ event: 'instance_clock', phase: null, seen_at: iso(T0 + 3 * MIN), ends_at: iso(T0 + HOUR) })] }, T0).events).toEqual([]);
    // the instance clock may legitimately be hours out
    expect(clean({ event: 'instance_clock', phase: 3, ends_at: iso(T0 + 11 * HOUR) })).toBeTruthy();
  });
  it('a bad body or too many events is an error', () => {
    expect(te.validatePost(null, T0).error).toBeTruthy();
    expect(te.validatePost({ events: 'x' }, T0).error).toBeTruthy();
    expect(te.validatePost({ events: new Array(21).fill(ev()) }, T0).error).toBe('too many events');
    expect(te.validatePost({ events: new Array(20).fill(ev()) }, T0).events).toHaveLength(20);
  });
});

describe('merge rule', () => {
  it('phase_open: the same phase within 90 s keeps the first report and only bumps reports', async () => {
    await post([ev()]);
    await post([ev({ ends_at: iso(T0 + 39_000 + 89_000), seen_at: iso(T0 + 60_000) })]);
    expect(snap()).toHaveLength(1);
    expect(snap()[0]).toMatchObject({ ends_at: iso(T0 + 39_000), reports: 2 });
  });
  it('phase_open: the same phase more than 90 s apart is a new run and replaces', async () => {
    await post([ev()]);
    await post([ev({ ends_at: iso(T0 + 39_000 + 91_000), seen_at: iso(T0 + 60_000) })]);
    expect(snap()[0]).toMatchObject({ ends_at: iso(T0 + 130_000), reports: 1 });
  });
  it('phase_open: a higher phase replaces; a lower live phase is ignored', async () => {
    await post([ev({ phase: 2 })]);
    await post([ev({ phase: 3, ends_at: iso(T0 + 100_000) })]);
    expect(snap()[0]).toMatchObject({ phase: 3, ends_at: iso(T0 + 100_000) });
    await post([ev({ phase: 2, ends_at: iso(T0 + 110_000) })]);
    expect(snap()[0]).toMatchObject({ phase: 3, reports: 1 });
  });
  it('phase_open: a stored phase more than 60 s past loses to any report', async () => {
    await post([ev({ phase: 4, ends_at: iso(T0 + 10_000) })]);
    const later = T0 + 10_000 + 61_000;
    await store.post('wolfpack', te.validatePost({ events: [ev({ phase: 1, seen_at: iso(later), ends_at: iso(later + 30_000) })] }, later).events, later);
    expect(snap()[0]).toMatchObject({ phase: 1, reports: 1 });
    // 59 s past is not stale
    const s2 = te.create({ supabase: sb });
    await s2.post('g', te.validatePost({ events: [ev({ phase: 4, ends_at: iso(T0 + 10_000) })] }, T0).events, T0);
    const t59 = T0 + 10_000 + 59_000;
    await s2.post('g', te.validatePost({ events: [ev({ phase: 1, seen_at: iso(t59), ends_at: iso(t59 + 30_000) })] }, t59).events, t59);
    expect(s2.snapshot('g')[0].phase).toBe(4);
    s2.reset();
  });
  it('instance_clock: the newest seen_at wins; an older one only bumps reports', async () => {
    const close = (seen, ends) => ev({ event: 'instance_clock', phase: null, seen_at: iso(seen), ends_at: iso(ends) });
    await post([close(T0, T0 + 3 * HOUR)]);
    await post([close(T0 + 5 * MIN, T0 + 3 * HOUR + 7 * MIN)], 'wolfpack', T0 + 5 * MIN);
    expect(snap()[0]).toMatchObject({ ends_at: iso(T0 + 3 * HOUR + 7 * MIN), reports: 2 });
    await post([close(T0 + MIN, T0 + 3 * HOUR - 5 * MIN)], 'wolfpack', T0 + 5 * MIN);
    expect(snap()[0]).toMatchObject({ ends_at: iso(T0 + 3 * HOUR + 7 * MIN), reports: 3 });
  });
  it('events and guilds are separate rows; guild scoping holds', async () => {
    await post([ev(), ev({ event: 'instance_clock', phase: null, ends_at: iso(T0 + HOUR) })]);
    await post([ev({ phase: 5, ends_at: iso(T0 + 5000) })], 'other-guild');
    expect(snap().map(r => r.event)).toEqual(['instance_clock', 'phase_open']);
    expect(snap('other-guild')).toHaveLength(1);
    expect(snap('other-guild')[0].phase).toBe(5);
    expect(snap('wolfpack').find(r => r.event === 'phase_open').phase).toBe(2);
    expect(snap('nobody')).toEqual([]);
  });
});

describe('write-through and prune', () => {
  it('upserts on guild_id,zone,event, batched; a failed save is retried; a guild is read before its first write', async () => {
    sb.rows.push({ guild_id: 'wolfpack', zone: 'potimeb', event: 'phase_open', phase: 3, seen_at: iso(T0 - 1000), ends_at: iso(T0 + 600_000), cite: null, reports: 4, updated_at: iso(T0 - 1000) });
    await post([ev({ phase: 2 })]);
    expect(snap()[0]).toMatchObject({ phase: 3, reports: 4 });   // the stored higher phase came back and won
    await post([ev({ event: 'instance_clock', phase: null, ends_at: iso(T0 + HOUR) })]);
    sb.fail.upsert = true;
    await store.flushAll();
    expect(sb.upserts[0].on).toBe('guild_id,zone,event');
    sb.fail.upsert = false;
    await store.flushAll();
    expect(sb.upserts.length).toBe(2);
    expect(sb.rows.find(r => r.event === 'instance_clock')).toBeTruthy();
  });
  it('prune removes rows more than 24 h past ends_at from memory and the table, and keeps the rest', async () => {
    await post([ev({ ends_at: iso(T0 + 20_000) }), ev({ event: 'instance_clock', phase: null, ends_at: iso(T0 + HOUR) })]);
    await store.flushAll();
    const later = T0 + 20_000 + 24 * HOUR + MIN;
    expect(await store.prune(later)).toBe(true);
    expect(snap().map(r => r.event)).toEqual(['instance_clock']);
    expect(sb.dels[0].qs).toMatch(/^ends_at=lt\./);
    expect(sb.rows.map(r => r.event)).toEqual(['instance_clock']);
  });
});

describe('route wiring (real index.js)', () => {
  const src = readSource(BOT_INDEX);
  const block = sliceBlock(src, 'async function _handleAgentTimedEvents(', '// GET /api/agent/replay-window');
  function build(identity, body) {
    const ml = { requireAgentAuth: async () => identity };
    const _ptsJson = (res, code, obj) => { res.code = code; res.json = obj; };
    const _ptsReadBody = async () => (body === 'tooBig' ? { tooBig: true } : { text: typeof body === 'string' ? body : JSON.stringify(body) });
    const tracked = [];
    const h = new Function('mimicLink', '_ptsJson', '_ptsReadBody', '_buffGuildId', '_trackUpload', 'require', block + '\nreturn _handleAgentTimedEvents;')(
      ml, _ptsJson, _ptsReadBody, (i) => i.hub_guild || 'wolfpack', (t) => tracked.push(t), () => ({ ...te, instance: () => store }));
    return { h, tracked };
  }
  it('stores under the identity\'s guild; a hub identity lands in its own guild, never ours', async () => {
    const T = Date.now();
    const e = ev({ seen_at: iso(T), ends_at: iso(T + 39_000) });
    const a = build({ discord_id: 'u1' }, { character: 'Aldenmar', agent_version: '3.9.1', events: [e] }); const r1 = {}; await a.h({ url: '/x' }, r1);
    expect(r1).toMatchObject({ code: 200, json: { ok: true, stored: 1 } });
    expect(a.tracked[0]).toMatchObject({ endpoint: 'timed_events', character: 'Aldenmar' });
    const b = build({ discord_id: 'u2', hub_guild: 'rig-test' }, { events: [e] }); await b.h({ url: '/x' }, {});
    expect(snap('wolfpack')).toHaveLength(1); expect(snap('rig-test')).toHaveLength(1);
  });
  it('400 for bad json / bad body, 413 too big, nothing for an unauthenticated caller', async () => {
    const r = {}; await build({ discord_id: 'u1' }, '{no').h({ url: '/x' }, r); expect(r.code).toBe(400);
    const r2 = {}; await build({ discord_id: 'u1' }, { events: 'x' }).h({ url: '/x' }, r2); expect(r2.code).toBe(400);
    const r3 = {}; await build({ discord_id: 'u1' }, 'tooBig').h({ url: '/x' }, r3); expect(r3.code).toBe(413);
    const r4 = {}; await build(null, { events: [ev()] }).h({ url: '/x' }, r4); expect(r4.code).toBeUndefined();
    expect(snap()).toEqual([]);
  });
  it('is shed-able, budgeted, not durable, wired shed→budget→handler, flushed at shutdown, pruned at midnight', () => {
    const gate = sliceBlock(src, 'const _SHED_KINDS = new Set([', '// ── Per-uploader admission-control budgets');
    const { _SHED_KINDS, _SHED_NEVER } = new Function(gate + '\nreturn { _SHED_KINDS, _SHED_NEVER };')();
    expect(_SHED_KINDS.has('timed_events')).toBe(true);
    expect(_SHED_NEVER.has('timed_events')).toBe(false);
    const budgets = new Function(sliceBlock(src, 'const _BUDGET_DEFAULTS = {', '\n};') + '\nreturn _BUDGET_DEFAULTS;')();
    expect(budgets.timed_events).toEqual({ perMin: 20, durable: false });
    const code = stripJs(src);
    expect(code).toMatch(/=== '\/api\/agent\/timed-events'\) \{\n\s+if \(await _isShedded\('timed_events'[^\n]*\) return;\n\s+if \(await _overBudget\('timed_events', req, res\)\) return;\n\s+try \{ return await _handleAgentTimedEvents\(req, res\); \}/);
    expect(code).toMatch(/require\('\.\/utils\/raidTimedEvents'\)\.flushAll\(\)/);
    expect(code).toMatch(/await require\('\.\/utils\/raidTimedEvents'\)\.prune\(\)/);
  });
  it('hub sessions are refused: the route is in neither the free nor the paid hub list, nor the guest list', () => {
    const all = [...(mimicLink.FREE_ROUTES || []), ...(mimicLink.PAID_HUB_ROUTES || []), ...(mimicLink.GUEST_RAID_VIEW_ROUTES || [])];
    expect(all.length).toBeGreaterThan(5);
    expect(all.some(r => String(Array.isArray(r) ? r[1] : r).includes('timed-events'))).toBe(false);
  });
});

describe('migration 20261218200000_raid_timed_events.sql', () => {
  const sql = stripSql(fs.readFileSync(new URL('../supabase/migrations/20261218200000_raid_timed_events.sql', import.meta.url), 'utf8'));
  it('one current row per guild/zone/event, RLS on, idempotent, nothing destructive', () => {
    expect(sql).toMatch(/create unique index if not exists \w+ on public\.raid_timed_events \(guild_id, zone, event\)/);
    expect(sql).toMatch(/alter table public\.raid_timed_events enable row level security/);
    expect(sql).toMatch(/create table if not exists public\.raid_timed_events/);
    expect(sql).not.toMatch(/\b(delete|drop|truncate)\b/i);
    expect(sql).not.toMatch(/create policy/i);
    expect(sql).toMatch(/comment on table public\.raid_timed_events is '.*§734/);
  });
});
