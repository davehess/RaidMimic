// utils/ringMarks.js — the raid's shared record of ring attributions (POST/GET /api/agent/ring-marks).
//
// The guild lead, 2026-12-06, mid-raid on the Rathe Council: "I had target info fail on me and i lost the positions on the mobs
// from the spawn ids and that can't happen" / "we can't lose the attributions of the position, mez or no mez, tags, etc with
// spawn ids". Each agent kept its own memory of which spawn id stands on which clock position, and one agent's restart (or a
// raider who never saw the mob at home) lost it. Now every agent posts what it learns and reads what the raid knows.
//
// A MARK is one spawn id in one zone: { id, clock, mez, tag, x, y, seen_at, mez_since, mez_until, by }.
//   clock/mez  the home attribution (which of the ring's twelve points it spawned on, and whether that type can be mezzed)
//   tag        the Zeal /tag text on that id, when one is known
//   x/y        where it was last seen, server frame, at seen_at
//   mez_since/mez_until  the newest mez run on it (mez_until <= now means over)
// Merge rules (mergeMark), the point of the file:
//   1. A mark seen at a home point (clock set) keeps it. A later mark with no clock never blanks it; a different clock for
//      the same id does not replace it either (the first home reading stands, spawn ids are stable within a zone run).
//   2. A newer seen_at updates the position (and only a mark that carries x/y can).
//   3. The mez fields follow the newest landing: a later mez_since wins; the same mez_since is the same run, and the report
//      with the later seen_at wins (that is how a run's end, mez_until pulled back to the break, reaches everyone).
//   4. The tag follows the newest report that carries one.
// Kept per guild + zone for TTL_MS (3 h) after the mark's last report: spawn ids are good for one zone run.
//
// Where it lives: bot memory (ONE bot replica, CLAUDE.md; utils/liveMemory.js is the same pattern) and, written through,
// bot_kv key `ring_marks:<zone>` (no migration), so a restart keeps it. The write is batched (FLUSH_MS), never one per POST:
// Supabase bills reads and logs requests, and every agent in the zone posts. A zone is read from bot_kv once per process,
// before the first merge, and a failed read is retried (a flush never overwrites a row it has not read).
// The website reads the same bot_kv row with the service key (web/lib/ringMarks.ts), members only.

'use strict';

const { ZONE_RE } = require('./mapSync');

// Zones with a ring encounter (the agent's RING_ENCOUNTERS). Anything else is refused, so an agent cannot make the bot write a
// bot_kv row for an arbitrary zone. A new ring encounter adds its zone here and in the agent.
// potimeb (the guild lead, 2026-12-17): the Plane of Time trials share each room's progress the same way, one mark per raider
// per trial (id = trial * 1,000,000 + a hash of the reporter; tag = "k<kills> b<boss %>"; no clock), so split groups see every
// room. The merge rules hold unchanged: with no clock, only position, tag and seen_at move.
const RING_ZONES = new Set(['poearthb', 'potimeb']);
const isRingZone = (z) => typeof z === 'string' && ZONE_RE.test(z) && RING_ZONES.has(z);

const TTL_MS = 3 * 60 * 60 * 1000;
const REUSE_GAP_MS = 5 * 60 * 1000;   // under the councilmen's 7-minute respawn: a dead one's id cannot come back sooner
const FLUSH_MS = 5_000;
const MAX_MARKS_PER_POST = 64;
const MAX_MARKS_PER_ZONE = 200;
const MAX_ZONES = 24;
const TAG_MAX = 32;
const FUTURE_SLACK_MS = 60_000;
const INT4_MAX = 2147483647;
const COORD_MAX = 100_000;

const keyFor = (zone) => 'ring_marks:' + zone;
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const cleanTag = (v) => {
  if (typeof v !== 'string') return null;
  const t = v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, TAG_MAX);
  return t || null;
};
const cleanBy = (v) => (typeof v === 'string' && /^[A-Za-z]{2,30}$/.test(v.trim()) ? v.trim().toLowerCase() : null);

// One incoming mark → the checked shape, or null (a bad mark is dropped, never an error for the batch).
function cleanMark(m, now) {
  if (!isObj(m)) return null;
  if (!Number.isInteger(m.id) || m.id < 1 || m.id > INT4_MAX) return null;
  if (!isNum(m.seen_at) || m.seen_at < now - TTL_MS) return null;
  const seen = Math.min(m.seen_at, now + FUTURE_SLACK_MS);
  const out = { id: m.id, clock: null, mez: null, tag: cleanTag(m.tag), x: null, y: null, seen_at: Math.round(seen),
    mez_since: null, mez_until: null, by: cleanBy(m.by) };
  if (Number.isInteger(m.clock) && m.clock >= 1 && m.clock <= 12) {
    out.clock = m.clock;
    out.mez = m.mez === true ? true : m.mez === false ? false : null;
  } else if (m.mez === true || m.mez === false) {
    out.mez = m.mez;   // a type read without a point (rare): kept, but it is not a home attribution
  }
  if (isNum(m.x) && isNum(m.y) && Math.abs(m.x) <= COORD_MAX && Math.abs(m.y) <= COORD_MAX) { out.x = Math.round(m.x * 10) / 10; out.y = Math.round(m.y * 10) / 10; }
  if (isNum(m.mez_since) && isNum(m.mez_until) && m.mez_since > now - TTL_MS && m.mez_since <= now + FUTURE_SLACK_MS
      && m.mez_until >= m.mez_since && m.mez_until - m.mez_since <= TTL_MS) {
    out.mez_since = Math.round(m.mez_since); out.mez_until = Math.round(m.mez_until);
  }
  return out;
}

// { zone, marks } or { error }. A bad mark is skipped; a body with no usable mark is 200 with nothing stored.
function validatePost(body, now = Date.now()) {
  if (!isObj(body)) return { error: 'body must be an object' };
  if (!isRingZone(body.zone)) return { error: 'invalid zone' };
  if (!Array.isArray(body.marks)) return { error: 'marks must be an array' };
  if (body.marks.length > MAX_MARKS_PER_POST) return { error: 'too many marks' };
  const marks = [];
  for (const m of body.marks) { const c = cleanMark(m, now); if (c) marks.push(c); }
  return { zone: body.zone, marks };
}

// The stored mark `cur` (or undefined) with the incoming, checked mark `inc` folded in. Pure; never edits its inputs.
function mergeMark(cur, inc, now) {
  // A reused spawn id is a new mob: silent longer than REUSE_GAP_MS and now reported at a DIFFERENT home point, it starts
  // fresh instead of keeping the dead one's clock (a councilman respawns 7 minutes after it dies, and the server can hand
  // the new one an id that was freed earlier). A short gap with a different clock is a misreading, and the first stands.
  if (cur && inc.clock != null && cur.clock != null && inc.clock !== cur.clock && inc.seen_at - (cur.seen_at || 0) > REUSE_GAP_MS) cur = undefined;
  const out = cur ? { ...cur } : { id: inc.id, clock: null, mez: null, tag: null, x: null, y: null, seen_at: 0,
    mez_since: null, mez_until: null, by: null, pos_at: 0, tag_at: 0, mez_at: 0 };
  // 1. home attribution: the first one stands
  if (out.clock == null && inc.clock != null) { out.clock = inc.clock; out.mez = inc.mez; }
  else if (out.clock != null && inc.clock === out.clock && out.mez == null && inc.mez != null) out.mez = inc.mez;
  else if (out.clock == null && out.mez == null && inc.mez != null) out.mez = inc.mez;
  // 2. position
  if (inc.x != null && inc.y != null && inc.seen_at >= (out.pos_at || 0)) { out.x = inc.x; out.y = inc.y; out.pos_at = inc.seen_at; }
  // 4. tag
  if (inc.tag && inc.seen_at >= (out.tag_at || 0)) { out.tag = inc.tag; out.tag_at = inc.seen_at; }
  // 3. mez landing
  if (inc.mez_since != null) {
    const newer = out.mez_since == null || inc.mez_since > out.mez_since
      || (inc.mez_since === out.mez_since && inc.seen_at >= (out.mez_at || 0));
    if (newer) { out.mez_since = inc.mez_since; out.mez_until = inc.mez_until; out.mez_at = inc.seen_at; }
  }
  if (inc.seen_at >= (out.seen_at || 0)) { out.seen_at = inc.seen_at; if (inc.by) out.by = inc.by; }
  out.updated_at = now;
  return out;
}

// Marks reported within TTL_MS, oldest id first. Tolerates a missing or garbled stored list.
function liveMarks(list, now = Date.now()) {
  if (!Array.isArray(list)) return [];
  return list.filter(m => isObj(m) && Number.isInteger(m.id) && isNum(m.updated_at) && now - m.updated_at <= TTL_MS)
    .sort((a, b) => a.id - b.id);
}

// What a reader gets: the stored mark without its merge bookkeeping.
function publicMark(m) {
  return { id: m.id, clock: m.clock ?? null, mez: m.mez ?? null, tag: m.tag ?? null, x: m.x ?? null, y: m.y ?? null,
    seen_at: m.seen_at, mez_since: m.mez_since ?? null, mez_until: m.mez_until ?? null, by: m.by ?? null, updated_at: m.updated_at };
}

function create(deps = {}) {
  const sbOf = () => deps.supabase || require('./supabase');
  const zones = new Map();   // zone -> { marks: Map(id -> stored mark), loaded, loading, dirty, timer, touched }
  const flushMs = deps.flushMs == null ? FLUSH_MS : deps.flushMs;
  let lastFailLog = 0;
  const logOnce = (msg, now) => { if (now - lastFailLog > 10 * 60 * 1000) { lastFailLog = now; console.log(msg); } };   // stdout: an expected outage is not an error line

  function zoneOf(zone, now) {
    let z = zones.get(zone);
    if (!z) {
      if (zones.size >= MAX_ZONES) {
        for (const [k, v] of zones) if (!v.dirty && now - v.touched > TTL_MS) zones.delete(k);
        if (zones.size >= MAX_ZONES) return null;
      }
      z = { marks: new Map(), loaded: false, loading: null, dirty: false, timer: null, touched: now };
      zones.set(zone, z);
    }
    z.touched = now;
    return z;
  }

  // Reads the stored zone once and folds it under what memory already holds (same rules, stored marks as the older report).
  async function ensureLoaded(zone, z, now) {
    if (z.loaded) return;
    const sb = sbOf();
    if (!sb.isEnabled()) { z.loaded = true; return; }
    if (!z.loading) {
      z.loading = (async () => {
        try {
          const rows = await sb.select('bot_kv',
            `guild_id=eq.${encodeURIComponent(sb.guildId())}&key=eq.${encodeURIComponent(keyFor(zone))}&select=value&limit=1`);
          if (!Array.isArray(rows)) return;   // a failed read: not loaded, tried again on the next request
          const stored = rows[0] && rows[0].value && Array.isArray(rows[0].value.marks) ? rows[0].value.marks : [];
          const live = liveMarks(stored, now);
          for (const s of live) {
            const mine = z.marks.get(s.id);
            // memory is newer than anything stored; the stored mark fills what memory lacks, so merge memory OVER it
            z.marks.set(s.id, mine ? mergeStoredUnder(s, mine) : s);
          }
          z.loaded = true;
          if (stored.length > live.length) schedule(zone, z);   // expired marks in the stored row: rewrite it with the live ones only
        } catch { /* a failed read: not loaded, tried again */ }
      })().finally(() => { z.loading = null; });
    }
    await z.loading;
  }
  // memory (`mine`) over the stored mark (`s`): each rule applied with the stored fields as the earlier report.
  function mergeStoredUnder(s, mine) {
    const asInc = { id: mine.id, clock: mine.clock, mez: mine.mez, tag: mine.tag, x: mine.x, y: mine.y, seen_at: mine.seen_at,
      mez_since: mine.mez_since, mez_until: mine.mez_until, by: mine.by };
    const merged = mergeMark(s, asInc, mine.updated_at || s.updated_at);
    return merged;
  }

  function schedule(zone, z) {
    z.dirty = true;
    if (z.timer) return;
    z.timer = setTimeout(() => { z.timer = null; flushZone(zone).catch(() => {}); }, flushMs);
    if (z.timer.unref) z.timer.unref();
  }

  async function flushZone(zone) {
    const z = zones.get(zone);
    if (!z || !z.dirty) return false;
    const sb = sbOf();
    if (!sb.isEnabled()) { z.dirty = false; return false; }
    const now = (deps.now || Date.now)();   // a test hands in its own clock
    await ensureLoaded(zone, z, now);
    if (!z.loaded) { schedule(zone, z); return false; }   // never overwrite a row we have not read
    z.dirty = false;
    const marks = liveMarks([...z.marks.values()], now).slice(-MAX_MARKS_PER_ZONE);
    for (const k of [...z.marks.keys()]) if (!marks.some(m => m.id === k)) z.marks.delete(k);
    let ok = null;
    try {
      ok = await sb.upsert('bot_kv', [{ guild_id: sb.guildId(), key: keyFor(zone), value: { v: 1, marks }, updated_at: new Date(now).toISOString() }],
        'guild_id,key', { minimal: true, confirm: true });
    } catch { ok = null; }
    if (!ok) { logOnce(`[ring-marks] ${zone}: could not save to bot_kv — kept in memory, trying again`, now); schedule(zone, z); return false; }
    return true;
  }

  // Expired marks leave memory on every read and write, and their removal is written back, so neither memory nor the stored
  // row keeps a mark past TTL_MS after its last report (the guild lead, 2026-12-07: "we need to remove those stale records").
  function prune(zone, z, now) {
    let gone = 0;
    for (const [k, m] of z.marks) if (!(isNum(m.updated_at) && now - m.updated_at <= TTL_MS)) { z.marks.delete(k); gone++; }
    if (gone && z.loaded) schedule(zone, z);
  }

  // Folds a validated POST in. Returns { stored, live } or null when the zone table is full.
  async function post(zone, marks, now = Date.now()) {
    const z = zoneOf(zone, now);
    if (!z) return null;
    await ensureLoaded(zone, z, now);
    prune(zone, z, now);
    for (const m of marks) {
      const next = mergeMark(z.marks.get(m.id), m, now);
      z.marks.delete(m.id);
      z.marks.set(m.id, next);
    }
    while (z.marks.size > MAX_MARKS_PER_ZONE) z.marks.delete(z.marks.keys().next().value);
    if (marks.length) schedule(zone, z);
    return { stored: marks.length, live: liveMarks([...z.marks.values()], now).length };
  }

  // The zone's live marks for a reader, public shape. The first read of a zone in this process loads its bot_kv row.
  async function get(zone, now = Date.now()) {
    let z = zones.get(zone);
    if (!z) { z = zoneOf(zone, now); if (!z) return []; }
    z.touched = now;
    await ensureLoaded(zone, z, now);
    prune(zone, z, now);
    return liveMarks([...z.marks.values()], now).map(publicMark);
  }

  async function flushAll() { for (const zone of [...zones.keys()]) { try { await flushZone(zone); } catch { /* best effort */ } } }
  function reset() { for (const z of zones.values()) if (z.timer) clearTimeout(z.timer); zones.clear(); }

  return { post, get, flushZone, flushAll, reset, _zones: zones };
}

let _inst = null;
const instance = () => _inst || (_inst = create());
const flushAll = () => (_inst ? _inst.flushAll() : Promise.resolve());

module.exports = { create, instance, flushAll, validatePost, mergeMark, liveMarks, publicMark, keyFor, isRingZone, RING_ZONES,
  TTL_MS, FLUSH_MS, MAX_MARKS_PER_POST, MAX_MARKS_PER_ZONE };
