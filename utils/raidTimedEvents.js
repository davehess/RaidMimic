// utils/raidTimedEvents.js — the raid's timed events (POST /api/agent/timed-events), stored beside the spawn timers.
//
// DECISIONS §734 (the guild lead, 2026-12-18): "these timed events should have their own spots on the database along with
// spawn timers". First case: Plane of Time (zone potimeb). An agent that hears an event reports it; the bot keeps ONE current
// row per guild | zone | event, in memory (ONE bot replica, CLAUDE.md), written through to raid_timed_events (migration
// 20261218200000), batched every FLUSH_MS. The boards and /live read snapshot(guildId); neither reads a client.
//
// An EVENT is { zone, event, phase, seen_at, ends_at, cite, reports, updated_at }:
//   phase_open      phase N opens at ends_at
//   instance_clock  the instance's fail timer runs out at ends_at (223077.lua failTime). Through Phase 3 that closes the
//                   instance; from Phase 4 it RENEWS the phase instead (fail with zonePhase >= 4 → RenewLatePhase,
//                   223077.lua:760-783, :1127-1130), so a reader labels it by `phase`, never as a close.
// Merge rule (mergeEvent):
//   phase_open      a HIGHER phase replaces; so does any report once the stored ends_at is more than 60 s past; the SAME phase
//                   within 90 s of the stored ends_at only bumps `reports` (first report wins, so clock skew between raiders
//                   cannot move it); the same phase more than 90 s apart is a new run and replaces; a lower phase is ignored.
//   instance_clock  the newest seen_at wins (a newer hourglass or warning line is better information); an older one bumps reports.
// The row is read from the database once per guild per process, before its first merge (a failed read backs off 60 s and
// POST/GET answer from memory; a flush never runs for a guild that was not read).

'use strict';

const ZONES = ['potimeb'];
const EVENTS = ['phase_open', 'instance_clock'];
const FLUSH_MS = 5_000;
const MAX_EVENTS_PER_POST = 20;
const CITE_MAX = 200;
const FUTURE_SLACK_MS = 2 * 60_000;      // seen_at may not be further in the future than this (a reporter's clock skew)
// A phase opens at most 39 s after the speech's first line (223077.lua:79, :1275), so a phase_open further out than this is
// junk, and must not be able to pin the board (Trial of Lashing, 2026-12-18).
const PHASE_OPEN_MAX_LEAD_MS = 2 * 60_000;
const MAX_AGE_MS = 13 * 3_600_000;       // ... nor further in the past than this
const ENDS_BEFORE_SEEN_MS = 60_000;      // ends_at >= seen_at - 1 min
const ENDS_AFTER_SEEN_MS = 13 * 3_600_000;
const STALE_MS = 60_000;                 // a phase whose end is this far past loses to any report
const SAME_RUN_MS = 90_000;              // same phase, ends_at within this: the same report
const RETAIN_MS = 24 * 3_600_000;
const LOAD_RETRY_MS = 60_000;
const MAX_ROWS = 200;                    // memory cap across all guilds

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;
const parseTime = (v) => (typeof v === 'string' && v.length <= 40 && ISO_RE.test(v) ? Date.parse(v) : NaN);

// One incoming event → the checked shape (times as epoch ms), or null (a bad event is dropped, never an error for the batch).
function cleanEvent(e, now) {
  if (!isObj(e)) return null;
  if (!ZONES.includes(e.zone) || !EVENTS.includes(e.event)) return null;
  let phase = null;
  if (e.phase != null) { if (!Number.isInteger(e.phase) || e.phase < 1 || e.phase > 6) return null; phase = e.phase; }
  if (e.event === 'phase_open' && phase == null) return null;
  const seen = parseTime(e.seen_at), ends = parseTime(e.ends_at);
  if (!Number.isFinite(seen) || !Number.isFinite(ends)) return null;
  if (seen > now + FUTURE_SLACK_MS || seen < now - MAX_AGE_MS) return null;
  if (ends < seen - ENDS_BEFORE_SEEN_MS || ends > seen + ENDS_AFTER_SEEN_MS) return null;
  if (e.event === 'phase_open' && ends > seen + PHASE_OPEN_MAX_LEAD_MS) return null;
  let cite = null;
  if (e.cite != null) {
    if (typeof e.cite !== 'string') return null;
    cite = e.cite.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, CITE_MAX) || null;
  }
  return { zone: e.zone, event: e.event, phase, seen_at: seen, ends_at: ends, cite };
}

// { events } or { error }. Bad events are skipped.
function validatePost(body, now = Date.now()) {
  if (!isObj(body)) return { error: 'body must be an object' };
  if (!Array.isArray(body.events)) return { error: 'events must be an array' };
  if (body.events.length > MAX_EVENTS_PER_POST) return { error: 'too many events' };
  const events = [];
  for (const e of body.events) { const c = cleanEvent(e, now); if (c) events.push(c); }
  return { events };
}

// The stored row `cur` (or undefined) with the checked incoming `inc` folded in. Pure. Returns the same object when unchanged.
function mergeEvent(cur, inc, now) {
  const fresh = (reports) => ({ zone: inc.zone, event: inc.event, phase: inc.phase, seen_at: inc.seen_at, ends_at: inc.ends_at, cite: inc.cite, reports, updated_at: now });
  if (!cur) return fresh(1);
  if (inc.event === 'instance_clock') {
    if (inc.seen_at > cur.seen_at) return fresh(cur.reports + 1);
    return { ...cur, reports: cur.reports + 1, updated_at: now };
  }
  const curPhase = cur.phase == null ? 0 : cur.phase;
  if (inc.phase > curPhase) return fresh(1);
  if (cur.ends_at < now - STALE_MS) return fresh(1);
  if (inc.phase === curPhase) {
    if (Math.abs(inc.ends_at - cur.ends_at) <= SAME_RUN_MS) return { ...cur, reports: cur.reports + 1, updated_at: now };
    return fresh(1);
  }
  return cur;   // a lower phase than the one stored, still live: old news
}

const rowToDb = (g, r) => ({ guild_id: g, zone: r.zone, event: r.event, phase: r.phase, seen_at: new Date(r.seen_at).toISOString(),
  ends_at: new Date(r.ends_at).toISOString(), cite: r.cite, reports: r.reports, updated_at: new Date(r.updated_at).toISOString() });
const rowFromDb = (d) => {
  if (!d || !ZONES.includes(d.zone) || !EVENTS.includes(d.event)) return null;
  const seen = Date.parse(d.seen_at), ends = Date.parse(d.ends_at), up = Date.parse(d.updated_at);
  if (!Number.isFinite(seen) || !Number.isFinite(ends)) return null;
  return { zone: d.zone, event: d.event, phase: d.phase ?? null, seen_at: seen, ends_at: ends, cite: d.cite ?? null, reports: d.reports || 1, updated_at: Number.isFinite(up) ? up : seen };
};
const publicRow = (r) => ({ zone: r.zone, event: r.event, phase: r.phase, seen_at: new Date(r.seen_at).toISOString(), ends_at: new Date(r.ends_at).toISOString(), cite: r.cite, reports: r.reports });

function create(deps = {}) {
  const sbOf = () => deps.supabase || require('./supabase');
  // guildId -> { rows: Map('zone|event' -> row), loaded, loading, retryAt, dirty: Set }
  const guilds = new Map();
  const flushMs = deps.flushMs == null ? FLUSH_MS : deps.flushMs;
  const nowFn = () => (deps.now || Date.now)();
  let timer = null;
  let lastLog = 0;
  const logOnce = (msg, now) => { if (now - lastLog > 10 * 60_000) { lastLog = now; console.log(msg); } };
  const keyOf = (r) => r.zone + '|' + r.event;

  const guildOf = (id) => {
    let g = guilds.get(id);
    if (!g) { g = { rows: new Map(), loaded: false, loading: null, retryAt: 0, dirty: new Set() }; guilds.set(id, g); }
    return g;
  };

  async function ensureLoaded(id, g, now) {
    if (g.loaded) return;
    const sb = sbOf();
    if (!sb.isEnabled()) { g.loaded = true; return; }
    if (!g.loading && now < g.retryAt) return;
    if (!g.loading) {
      g.loading = (async () => {
        try {
          const since = encodeURIComponent(new Date(now - RETAIN_MS).toISOString());
          const rows = await sb.select('raid_timed_events', `guild_id=eq.${encodeURIComponent(id)}&ends_at=gte.${since}&select=zone,event,phase,seen_at,ends_at,cite,reports,updated_at&limit=50`, { quiet: true });
          if (!Array.isArray(rows)) { g.retryAt = now + LOAD_RETRY_MS; logOnce('[timed-events] could not read the stored events — serving from memory, trying again in a minute', now); return; }
          for (const d of rows) {
            const s = rowFromDb(d); if (!s) continue;
            const mine = g.rows.get(keyOf(s));
            // memory is newer than anything stored: fold it over the stored row
            g.rows.set(keyOf(s), mine ? mergeEvent(s, mine, mine.updated_at) : s);
          }
          g.loaded = true;
        } catch { g.retryAt = now + LOAD_RETRY_MS; }
      })().finally(() => { g.loading = null; });
    }
    await g.loading;
  }

  function schedule() {
    if (timer) return;
    timer = setTimeout(() => { timer = null; flushAll().catch(() => {}); }, flushMs);
    if (timer.unref) timer.unref();
  }

  async function flushGuild(id, g) {
    if (!g.dirty.size) return false;
    const sb = sbOf();
    if (!sb.isEnabled()) { g.dirty.clear(); return false; }
    await ensureLoaded(id, g, nowFn());
    if (!g.loaded) { schedule(); return false; }   // never write a guild we have not read
    const keys = [...g.dirty]; g.dirty.clear();
    const rows = keys.map(k => g.rows.get(k)).filter(Boolean).map(r => rowToDb(id, r));
    let ok = true;
    try { if (rows.length && !(await sb.upsert('raid_timed_events', rows, 'guild_id,zone,event', { minimal: true, confirm: true, quiet: true }))) ok = false; }
    catch { ok = false; }
    if (!ok) { for (const k of keys) g.dirty.add(k); logOnce('[timed-events] could not save — kept in memory, trying again', nowFn()); schedule(); return false; }
    return true;
  }

  // Folds a validated POST in for one guild. Returns { stored }.
  async function post(guildId, events, now = Date.now()) {
    const g = guildOf(guildId);
    await ensureLoaded(guildId, g, now);
    let stored = 0;
    for (const inc of events) {
      const k = keyOf(inc);
      const cur = g.rows.get(k);
      if (!cur) { let n = 0; for (const x of guilds.values()) n += x.rows.size; if (n >= MAX_ROWS) continue; }
      const next = mergeEvent(cur, inc, now);
      if (next !== cur) { g.rows.set(k, next); g.dirty.add(k); }
      stored++;
    }
    if (g.dirty.size) schedule();
    return { stored };
  }

  // The current rows of one guild, public shape (memory only; post() loads the guild's stored rows before its first merge).
  function snapshot(guildId) {
    const g = guilds.get(guildId);
    return g ? [...g.rows.values()].sort((a, b) => (keyOf(a) < keyOf(b) ? -1 : 1)).map(publicRow) : [];
  }

  // Retention: rows more than 24 h past ends_at leave memory and the table. Called from the midnight chain.
  async function prune(now = Date.now()) {
    for (const g of guilds.values()) for (const [k, r] of g.rows) if (now - r.ends_at > RETAIN_MS) { g.rows.delete(k); g.dirty.delete(k); }
    const sb = sbOf();
    if (!sb.isEnabled()) return false;
    const cutoff = encodeURIComponent(new Date(now - RETAIN_MS).toISOString());
    if (!(await sb.del('raid_timed_events', `ends_at=lt.${cutoff}`, { quiet: true, confirm: true }))) { logOnce('[timed-events] the 24-hour sweep did not go through; it runs again at the next midnight', now); return false; }
    return true;
  }

  async function flushAll() { for (const [id, g] of [...guilds]) { try { await flushGuild(id, g); } catch { /* best effort */ } } }
  function reset() { if (timer) clearTimeout(timer); timer = null; guilds.clear(); }

  return { post, snapshot, prune, flushAll, reset, _guilds: guilds };
}

let _inst = null;
const instance = () => _inst || (_inst = create());
const flushAll = () => (_inst ? _inst.flushAll() : Promise.resolve());
const prune = (now) => instance().prune(now);

module.exports = { create, instance, flushAll, prune, validatePost, mergeEvent, ZONES, EVENTS, MAX_EVENTS_PER_POST, RETAIN_MS };
