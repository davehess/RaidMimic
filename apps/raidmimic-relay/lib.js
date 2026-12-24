'use strict';
// apps/raidmimic-relay/lib.js — the pure parts of the Raid Mimic party relay: validation, the tier rule, the
// per-player merge, parties and their history ring, the session resolver and its cache. Built-ins only (no `ws`),
// so test/raidmimic-relay.test.js imports it without this folder's node_modules. index.js is the socket glue.
//
// Nothing here touches a clock, a socket or the network unless it is handed one: every function takes `now` (epoch
// ms) and the resolver takes a fetch, so the tests drive time and the RPC by hand.

const crypto = require('node:crypto');

// ── Constants ─────────────────────────────────────────────────────────────────────────────────────────────────
const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';        // 31 characters, no 0 O 1 I L (the Mimic link code's)
const CODE_RE = /^[2-9A-HJKMNP-Z]{6}$/;
const TOKEN_RE = /^wpms_[0-9a-f]{64}$/;                            // utils/mimicLink.js SESSION_TOKEN_RE
const NAME_RE = /^[A-Za-z']{1,24}$/;
const VERSION_RE = /^[0-9A-Za-z.+-]{1,24}$/;

const MAX_FRAME_BYTES = 32 * 1024;
const MAX_ROWS = 80;
const MAX_FIRES_PER_FRAME = 20;
const MAX_TEXT = 120;
const MAX_NUMBER = 1e12;

// Shared timers (relay 1.1.0). A frame carries the timers its sender cast itself: a snapshot of what is active.
const TIMER_KINDS = ['buff', 'debuff', 'charm'];
const MAX_TIMERS_PER_FRAME = 100;
const MAX_TIMERS_IN_VIEW = 200;
const MAX_SPELL = 60;
const TIMER_MAX_MS = { buff: 20 * 60 * 1000, debuff: 20 * 60 * 1000, charm: 3 * 60 * 60 * 1000 };   // charms run to their own end (Tunare's Request: 3 h)
const MAX_SPAWN_ID = 65535;
const TARGET_RE = /^[A-Za-z0-9 '`-]{1,64}$/;                       // a mob name, so digits and spaces are allowed

// Live merging is free for everyone and funded by donations (the guild lead, 2026-11-15, DECISIONS §588: "same day
// overlay data merging is done on the new bot, donation based up front. the hosted replays are the main point to
// charge for"). So a free party gets every stream and the full size. Set LIVE_MERGE_FREE to false to bring back the
// first draft's limits (6 members, roster and trigger fires only) without touching the rest.
const LIVE_MERGE_FREE = true;
const limited = (tier) => tier === 'free' && !LIVE_MERGE_FREE;
const PAID_MEMBER_CAP = 72;
const FREE_MEMBER_CAP = LIVE_MERGE_FREE ? PAID_MEMBER_CAP : 6;
const MAX_CLIENTS = 2000;
// Viewers (1.3.0): browsers that only watch. They never count toward a party's size or keep it alive.
const MAX_VIEWERS_PER_PARTY = Number(process.env.RELAY_MAX_VIEWERS_PER_PARTY) || 20;
const MAX_VIEWERS = Number(process.env.RELAY_MAX_VIEWERS) || 500;
const MAX_AUTO_NAMES = 72;                // a raid is at most 72: the size of one member's group + raid list, and of one auto view

const PARTY_GRACE_MS = 15 * 60 * 1000;      // a party dies this long after its last member leaves
const SAMPLE_TTL_MS = 30 * 1000;            // a member's frame stops counting toward the merge after this
const STALE_MS = 10 * 1000;                 // the view is flagged stale when the freshest sample is older than this
const HISTORY_STEP_MS = 10 * 1000;
// 20 minutes (the guild lead, 2026-11-15: "10 minutes is too short for charmers … 20 minutes is enough time for most
// stuff to wear off").
const HISTORY_SPAN_MS = 20 * 60 * 1000;
const FIRES_IN_VIEW = 20;
const FIRES_KEPT = 60;
const MIN_PUB_GAP_MS = 500;                 // a client publishes about every 2 s; faster than this is dropped

const RESOLVE_HIT_MS = 5 * 60 * 1000;
const RESOLVE_MISS_MS = 60 * 1000;
const RESOLVE_CACHE_MAX = 5000;
const FAILED_HELLOS_PER_MIN = 10;

const STATS = ['dmg', 'heal', 'took', 'threat'];

// ── Codes ─────────────────────────────────────────────────────────────────────────────────────────────────────
// randomInt is uniform (no modulo bias, which a 31-letter alphabet over a byte would have).
function makeCode(randomInt = crypto.randomInt) {
  let out = '';
  for (let i = 0; i < 6; i++) out += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return out;
}
function normalizeCode(c) {
  const s = String(c == null ? '' : c).trim().toUpperCase();
  return CODE_RE.test(s) ? s : null;
}

// ── Validation ────────────────────────────────────────────────────────────────────────────────────────────────
const isPlainObject = (o) => o !== null && typeof o === 'object' && !Array.isArray(o);
const validName = (n) => typeof n === 'string' && NAME_RE.test(n);
const validNumber = (n) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= MAX_NUMBER;
const validTime = (n) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1e14;   // epoch ms is ~1.8e12, over MAX_NUMBER
const validTarget = (t) => typeof t === 'string' && TARGET_RE.test(t);
const validText =(t) => typeof t === 'string' && t.length >= 1 && t.length <= MAX_TEXT && !/[\u0000-\u001f\u007f]/.test(t);

// `targetId` (1.5.0, optional): the mob's Zeal spawn id, so one spell on two mobs with the same name is two timers. Absent when the
// sender could not prove which one it hit; 0 is Zeal's "no target" and is treated as absent.
const validSpawnId = (n) => Number.isInteger(n) && n > 0 && n <= MAX_SPAWN_ID;
const timerKey = (t) => `${t.kind}|${t.spell}|${t.target}|${t.caster}|${t.targetId || ''}`;
const timerOut = (t) => ({ kind: t.kind, spell: t.spell, target: t.target, ...(t.targetId ? { targetId: t.targetId } : {}), caster: t.caster, endsAt: t.endsAt, may_break: t.may_break });

// Raw socket data → a parsed object, or null (too big, not JSON, not an object). Never throws, never echoes input.
function parseFrame(raw) {
  const len = typeof raw === 'string' ? Buffer.byteLength(raw) : raw && raw.length;
  if (!len || len > MAX_FRAME_BYTES) return null;
  try {
    const o = JSON.parse(typeof raw === 'string' ? raw : raw.toString('utf8'));
    return isPlainObject(o) ? o : null;
  } catch { return null; }
}

// The hello. { ok:true, hello:{token, party, create, character, agentVersion} } or { ok:false, code }.
// Exactly one of `party` and `create:true`.
function validateHello(o) {
  if (!isPlainObject(o) || o.type !== 'hello') return { ok: false, code: 'bad_hello' };
  // Viewer mode (1.3.0): a browser with no account watches a code party. Only `party` is allowed with it.
  if (o.viewer === true) {
    if (o.token != null || o.character != null || o.create != null || o.auto != null) return { ok: false, code: 'bad_hello' };
    const code = o.party == null ? null : normalizeCode(o.party);
    if (!code) return { ok: false, code: 'bad_party' };
    return { ok: true, hello: { viewer: true, party: code } };
  }
  if (typeof o.token !== 'string' || !TOKEN_RE.test(o.token)) return { ok: false, code: 'bad_token' };
  if (!validName(o.character)) return { ok: false, code: 'bad_character' };
  const create = o.create === true;
  const auto = o.auto === true;
  const agentVersion = typeof o.agent_version === 'string' && VERSION_RE.test(o.agent_version) ? o.agent_version : '';
  if (auto) {
    // Auto mode (1.2.0): no code at all. The game's own group/raid lists decide who is shared with.
    if (create || o.party != null) return { ok: false, code: 'bad_party' };
    return { ok: true, hello: { token: o.token, party: null, create: false, auto: true, character: o.character, agentVersion } };
  }
  const party = o.party == null ? null : normalizeCode(o.party);
  if (create === (o.party != null)) return { ok: false, code: 'bad_party' };
  if (!create && !party) return { ok: false, code: 'bad_party' };
  return { ok: true, hello: { token: o.token, party, create, auto: false, character: o.character, agentVersion } };
}

// ── The Command Center summary `cc` (relay 1.4.0) ─────────────────────────────────────────────────────────────
// Validated apart from the rest of the frame: a bad `cc` yields null and costs the frame ONLY its `cc`. Rebuilt field
// by field; any key outside the contract (so any position, distance or range) makes the whole `cc` invalid.
const CC_FRESH_MS = 15 * 1000;            // older than this the view carries `stale: true`
const CC_KEEP_MS = 2 * 60 * 1000;         // a cc older than this is dropped, even if its sender left
const CC_FUTURE_MS = 5 * 1000;
const CC_RANGE_MS = 7 * 24 * 3600 * 1000;
const CC_MAX_COUNCIL = 12;
const CC_MAX_LIST = 20;
const ccText = (t, max) => typeof t === 'string' && t.length >= 1 && t.length <= max && t === t.trim() && !/[\u0000-\u001f\u007f]/.test(t);
const ccKeys = (o, allowed) => Object.keys(o).every((k) => allowed.includes(k));
const ccPct = (n) => (n == null ? null : (typeof n === 'number' && Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : undefined));
// ms inside now ± 7 days, else null; a non-number (not null) is a violation (undefined).
const ccMs = (n, now) => (n == null ? null : (typeof n === 'number' && Number.isFinite(n) ? (Math.abs(n - now) <= CC_RANGE_MS ? Math.round(n) : null) : undefined));

function validateCc(c, now) {
  const BAD = null;
  if (!isPlainObject(c) || !ccKeys(c, ['at', 'engaged', 'mt', 'council', 'defensives', 'healers', 'rez'])) return BAD;
  if (typeof c.at !== 'number' || !Number.isFinite(c.at) || Math.abs(c.at - now) > CC_RANGE_MS || c.at > now + CC_FUTURE_MS) return BAD;
  const out = { at: Math.round(c.at), engaged: null, mt: null, council: null, defensives: [], healers: [], rez: [] };
  if (c.engaged != null) {
    const e = c.engaged;
    if (!isPlainObject(e) || !ccKeys(e, ['name', 'hp', 'enrage', 'dt_at']) || !ccText(e.name, 64) || /[^A-Za-z0-9 '`-]/.test(e.name)) return BAD;
    const hp = ccPct(e.hp), dt = ccMs(e.dt_at, now);
    if (hp === undefined || dt === undefined || typeof e.enrage !== 'boolean') return BAD;
    out.engaged = { name: e.name, hp, enrage: e.enrage, dt_at: dt };
  }
  if (c.mt != null) {
    const m = c.mt;
    if (!isPlainObject(m) || !ccKeys(m, ['name', 'hp']) || !validName(m.name)) return BAD;
    const hp = ccPct(m.hp);
    if (hp === undefined) return BAD;
    out.mt = { name: m.name, hp };
  }
  if (c.council != null) {
    const k = c.council;
    if (!isPlainObject(k) || !ccKeys(k, ['seen', 'down', 'weaken_until', 'warn', 'rows'])) return BAD;
    const cnt = (n) => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= CC_MAX_COUNCIL;
    if (!cnt(k.seen) || !cnt(k.down)) return BAD;
    const weaken = ccMs(k.weaken_until, now);
    if (weaken === undefined || (k.warn != null && !ccText(k.warn, 120)) || !Array.isArray(k.rows) || k.rows.length > CC_MAX_COUNCIL) return BAD;
    const rows = [];
    for (const r of k.rows) {
      if (!isPlainObject(r) || !ccKeys(r, ['id', 'hp', 'root_end', 'slow_end', 'mez', 'mez_end', 'wipe_at', 'dead_at', 'back_at'])) return BAD;
      if (typeof r.id !== 'number' || !Number.isInteger(r.id) || r.id < 1 || r.id > 65535) return BAD;
      if (r.mez != null && r.mez !== 'ok' && r.mez !== 'no') return BAD;
      const hp = ccPct(r.hp), root = ccMs(r.root_end, now), slow = ccMs(r.slow_end, now), mezEnd = ccMs(r.mez_end, now), wipe = ccMs(r.wipe_at, now), dead = ccMs(r.dead_at, now), back = ccMs(r.back_at, now);
      if ([hp, root, slow, mezEnd, wipe, dead, back].includes(undefined)) return BAD;
      rows.push({ id: r.id, hp, root_end: root, slow_end: slow, mez: r.mez ?? null, mez_end: mezEnd, wipe_at: wipe, dead_at: dead, back_at: back });
    }
    out.council = { seen: k.seen, down: k.down, weaken_until: weaken, warn: k.warn ?? null, rows };
  }
  const list = (v, keys, build) => {
    if (v == null) return [];
    if (!Array.isArray(v) || v.length > CC_MAX_LIST) return null;
    const res = [];
    for (const x of v) {
      if (!isPlainObject(x) || !ccKeys(x, keys) || !validName(x.name)) return null;
      const b = build(x);
      if (!b) return null;
      res.push(b);
    }
    return res;
  };
  const defensives = list(c.defensives, ['name', 'what', 'until'], (x) => {
    const until = ccMs(x.until, now);
    return ccText(x.what, 60) && until !== undefined ? { name: x.name, what: x.what, until } : null;
  });
  const healers = list(c.healers, ['name', 'mana'], (x) => {
    const mana = ccPct(x.mana);
    return x.mana != null && mana !== undefined ? { name: x.name, mana } : null;
  });
  const rez = list(c.rez, ['name', 'at'], (x) => {
    const at = ccMs(x.at, now);
    return x.at != null && at != null ? { name: x.name, at } : null;
  });
  if (!defensives || !healers || !rez) return BAD;
  out.defensives = defensives; out.healers = healers; out.rez = rez;
  return out;
}

// A sender's cc as kept: `at` is the RELAY's receive time, never the sender's own (a sender stamping its cc in the
// future once kept it "freshest" and locked every other sender out; Lashing trial, 2026-12-16).
const ccRecord = (key, trusted, cc, now) => ({ key, trusted: !!trusted, cc: { ...cc, at: now } });
const CC_MAX_RECORDS = PAID_MEMBER_CAP + 24;   // a full party, plus room for members who just left (Flame trial note)

// Whose cc a view shows, from records { key, trusted, cc }. Records past CC_KEEP_MS are ignored. A guild member's cc
// outranks a guest's or a raidmimic.com player's; within that, a fresh one (CC_FRESH_MS) beats a stale one, then one with
// the fight in it beats one without; then the newest. The sender the view showed last (`prevKey`) keeps the slot while its cc is fresh and nobody outranks it, so
// two raiders' agents do not take turns. Returns { key, cc }: cc carries `stale: true` once older than CC_FRESH_MS.
function ccPick(records, now, prevKey = null) {
  const live = [];
  for (const r of records) if (r && r.cc && now - r.cc.at <= CC_KEEP_MS) live.push(r);
  if (!live.length) return { key: null, cc: null };
  const fresh = (r) => now - r.cc.at <= CC_FRESH_MS;
  // A cc with the fight in it (an engaged mob or the council card) outranks one with only lists, at the same trust and freshness.
  const rank = (r) => (r.trusted ? 4 : 0) + (fresh(r) ? 2 : 0) + (r.cc.engaged || r.cc.council ? 1 : 0);
  let best = null;
  for (const r of live) if (!best || rank(r) > rank(best) || (rank(r) === rank(best) && r.cc.at > best.cc.at)) best = r;
  const prev = prevKey == null ? null : live.find((r) => r.key === prevKey);
  if (prev && fresh(prev) && rank(prev) >= rank(best)) best = prev;
  return { key: best.key, cc: fresh(best) ? best.cc : { ...best.cc, stale: true } };
}

// A `pub` frame. Strict: ANY violation drops the whole frame ({ok:false, reason}); the reason is a fixed word, never
// the offending input. The result is a fresh object built field by field, so nothing a client sent rides along.
// `character` is the publishing member's own character (from the hello): the only caster a timer may name.
function validatePub(o, now = Date.now(), character = null) {
  if (!isPlainObject(o) || o.type !== 'pub') return { ok: false, reason: 'shape' };
  const out = { perPlayer: new Map(), target: null, casting: null, roster: null, members: null, fires: [], timers: null, cc: null };

  if (o.perPlayer != null) {
    if (!isPlainObject(o.perPlayer)) return { ok: false, reason: 'perPlayer' };
    const names = Object.keys(o.perPlayer);
    if (names.length > MAX_ROWS) return { ok: false, reason: 'rows' };
    for (const name of names) {
      const row = o.perPlayer[name];
      if (!validName(name) || !isPlainObject(row)) return { ok: false, reason: 'perPlayer' };
      const clean = {};
      for (const k of STATS) {
        if (row[k] == null) { clean[k] = 0; continue; }
        if (!validNumber(row[k])) return { ok: false, reason: 'number' };
        clean[k] = row[k];
      }
      out.perPlayer.set(name, clean);
    }
  }
  for (const k of ['target', 'casting']) {
    if (o[k] == null) continue;
    if (!validText(o[k])) return { ok: false, reason: k };
    out[k] = o[k];
  }
  if (o.roster != null) {
    if (!Array.isArray(o.roster) || o.roster.length > MAX_ROWS) return { ok: false, reason: 'roster' };
    out.roster = [];
    for (const r of o.roster) {
      if (!isPlainObject(r) || !validName(r.name) || !validNumber(r.hp) || r.hp > 100) return { ok: false, reason: 'roster' };
      out.roster.push({ name: r.name, hp: r.hp });
    }
  }
  // `members` (1.2.0): the full group + raid name list from the Zeal pipe, the set auto mode matches on. Strict like the
  // roster: one bad name drops the whole frame, so a half-read list can never silently shrink or widen a match.
  if (o.members != null) {
    if (!Array.isArray(o.members) || o.members.length > MAX_AUTO_NAMES) return { ok: false, reason: 'members' };
    for (const n of o.members) if (!validName(n)) return { ok: false, reason: 'members' };
    out.members = [...new Set(o.members)];
  }
  if (o.fires != null) {
    if (!Array.isArray(o.fires) || o.fires.length > MAX_FIRES_PER_FRAME) return { ok: false, reason: 'fires' };
    for (const f of o.fires) {
      if (!isPlainObject(f) || !validText(f.text) || !validTime(f.at)) return { ok: false, reason: 'fires' };
      // An agent's clock may be off; a fire is never older than the history window or from the future.
      out.fires.push({ text: f.text, at: Math.min(now, Math.max(now - HISTORY_SPAN_MS, Math.round(f.at))) });
    }
  }
  // Timers are the one stream that drops PER ITEM, not per frame: a snapshot of up to 100 timers is worth keeping when one
  // entry is malformed (or an observed timer of someone else, which is not accepted), and a bad timer must not blank the
  // frame's numbers. `timers` absent → out.timers stays null (keep the member's previous set); present, even [] → a snapshot.
  if (o.timers != null) {
    if (!Array.isArray(o.timers)) return { ok: false, reason: 'timers' };
    const seen = new Map();
    for (const t of o.timers.slice(0, MAX_TIMERS_PER_FRAME)) {
      if (!isPlainObject(t) || !TIMER_KINDS.includes(t.kind)) continue;
      if (typeof t.spell !== 'string' || t.spell.length > MAX_SPELL || !validText(t.spell)) continue;
      if (!validTarget(t.target) || !validName(t.caster) || t.caster !== character) continue;
      if (!validTime(t.endsAt) || t.endsAt <= now) continue;
      const endsAt = Math.round(Math.min(t.endsAt, now + TIMER_MAX_MS[t.kind]));
      const row = timerOut({ ...t, targetId: validSpawnId(t.targetId) ? t.targetId : 0, endsAt, may_break: t.may_break === true });
      seen.set(timerKey(row), row);
    }
    out.timers = [...seen.values()];
  }
  // `cc` last, and never fatal: a bad one leaves out.cc null and the frame's numbers intact.
  if (o.cc != null) out.cc = validateCc(o.cc, now);
  return { ok: true, pub: out };
}

// ── The tier rule ─────────────────────────────────────────────────────────────────────────────────────────────
// The SQL (relay_resolve_session) decides a PLAYER's tier from the database; this is the same rule in JS so the
// tests pin it, and so the relay can re-check a trial that ends while the socket is open.
//   pro   — a member of a guild on plan 'managed', or a player with plan 'pro', or a Wolf Pack member session
//   trial — now < trial_ends_at
//   free  — everything else
function playerTier({ wolfpackMember = false, guildPlans = [], plan = 'free', trialEndsAt = null }, now) {
  if (wolfpackMember || plan === 'pro' || guildPlans.includes('managed')) return 'pro';
  if (trialEndsAt && now < Date.parse(trialEndsAt)) return 'trial';
  return 'free';
}
// A member's tier right now: a trial that has run out while connected counts as free.
function memberTier(m, now) {
  if (m.tier === 'pro') return 'pro';
  if (m.tier === 'trial' && m.trialEndsAt && now < Date.parse(m.trialEndsAt)) return 'trial';
  return 'free';
}
// A party is as good as its best member: one Pro member lifts the whole party.
function partyTier(tiers) {
  if (tiers.includes('pro')) return 'pro';
  if (tiers.includes('trial')) return 'trial';
  return 'free';
}
const capForTier = (tier) => (tier === 'free' ? FREE_MEMBER_CAP : PAID_MEMBER_CAP);

// ── A party ───────────────────────────────────────────────────────────────────────────────────────────────────
// The merge over any set of members: a code party's members, or one auto member's mutual set. Per player, per stat the
// MAX (see Party.merged); frames older than SAMPLE_TTL_MS are ignored.
function mergeMembers(members, now) {
  const players = new Map();
  const roster = new Map();
  let freshest = 0, target = null, casting = null, targetAt = 0, castingAt = 0;
  for (const m of members) {
    if (!m.pub || now - m.pubAt > SAMPLE_TTL_MS) continue;
    freshest = Math.max(freshest, m.pubAt);
    for (const [name, row] of m.pub.perPlayer) {
      let p = players.get(name);
      if (!p) { p = { name, dmg: 0, heal: 0, took: 0, threat: 0, age: {} }; players.set(name, p); }
      for (const k of STATS) {
        const age = now - m.pubAt;
        if (p.age[k] === undefined || row[k] > p[k]) { p[k] = row[k]; p.age[k] = age; }
        else if (row[k] === p[k]) p.age[k] = Math.min(p.age[k], age);   // the same value seen fresher
      }
    }
    if (m.pub.roster) {
      for (const r of m.pub.roster) {
        const prev = roster.get(r.name);
        if (!prev || m.pubAt > prev.at) roster.set(r.name, { name: r.name, hp: r.hp, at: m.pubAt });
      }
    }
    if (m.pub.target && m.pubAt >= targetAt) { target = m.pub.target; targetAt = m.pubAt; }
    if (m.pub.casting && m.pubAt >= castingAt) { casting = m.pub.casting; castingAt = m.pubAt; }
  }
  const list = [...players.values()].sort((a, b) => b.dmg - a.dmg || a.name.localeCompare(b.name));
  return {
    players: list.slice(0, MAX_ROWS * 2),
    roster: [...roster.values()].sort((a, b) => a.name.localeCompare(b.name)).slice(0, MAX_ROWS).map((r) => ({ name: r.name, hp: r.hp })),
    target, casting,
    stale: !freshest || now - freshest > STALE_MS,
  };
}

class Party {
  constructor(code, now) {
    this.code = code;
    this.createdAt = now;
    this.viewers = new Set();     // read-only sockets (viewer mode); never counted in `members`, never keep the party alive
    this.members = new Map();     // memberKey → { key, character, tier, trialEndsAt, pub, pubAt, lastPubAt }
    this.emptySince = now;        // a new party is "empty" until its creator joins, so an abandoned code still dies
    this.fires = [];              // newest last, deduped, capped
    this.history = [];            // [{ t, players }] at most HISTORY_SPAN_MS / HISTORY_STEP_MS entries
    this.lastHistoryAt = 0;
    this.timers = new Map();      // timerKey → { kind, spell, target, caster, endsAt, may_break, at }; outlives its caster until endsAt
    this.ccRecords = new Map();   // memberKey → { key, trusted, cc }: each sender's last Command Center summary; outlives its sender until CC_KEEP_MS
    this.ccKey = null;            // whose summary the view showed last (ccPick keeps it while fresh)
  }

  tier(now) { return partyTier([...this.members.values()].map((m) => memberTier(m, now))); }

  // What the party's tier would be with `joiner` added: a Pro joiner lifts a full free party above its cap.
  canJoin(joiner, now) {
    const tiers = [...this.members.values()].map((m) => memberTier(m, now));
    tiers.push(memberTier(joiner, now));
    return this.members.size < capForTier(partyTier(tiers));
  }

  add(member) { this.members.set(member.key, { ...member, pub: null, pubAt: 0, lastPubAt: 0 }); this.emptySince = null; }
  remove(key, now) { this.members.delete(key); if (!this.members.size) this.emptySince = now; }
  expired(now) { return !this.members.size && this.emptySince != null && now - this.emptySince >= PARTY_GRACE_MS; }

  // Latest-wins per submitter: a new frame replaces the member's last one wholesale. Streams a party's tier does
  // not include are not kept at all. Returns false when the frame was dropped for arriving too fast.
  ingest(key, pub, now) {
    const m = this.members.get(key);
    if (!m) return false;
    if (m.lastPubAt && now - m.lastPubAt < MIN_PUB_GAP_MS) return false;
    m.lastPubAt = now;
    const full = !limited(this.tier(now));
    m.pub = full ? pub : { perPlayer: new Map(), target: null, casting: null, roster: pub.roster, fires: pub.fires };
    m.pubAt = now;
    if (pub.cc) {
      this.ccRecords.delete(key);   // re-inserted last, so the Map stays oldest-first for the cap below
      this.ccRecords.set(key, ccRecord(key, m.trusted, pub.cc, now));
      // Over the cap, the oldest UNTRUSTED record goes first: a guest who joins and leaves under new names cannot push a
      // guild member's cc out (Lashing trial, 2026-12-17).
      while (this.ccRecords.size > CC_MAX_RECORDS) {
        let drop = null;
        for (const [k, r] of this.ccRecords) if (!r.trusted) { drop = k; break; }
        this.ccRecords.delete(drop != null ? drop : this.ccRecords.keys().next().value);
      }
    }
    if (pub.timers) {
      // The frame is a snapshot of the caster's active timers: whatever it no longer lists is gone.
      const keys = new Set();
      for (const t of pub.timers) { const k = timerKey(t); keys.add(k); this.timers.set(k, { ...t, at: now }); }
      for (const k of m.timerKeys || []) if (!keys.has(k)) this.timers.delete(k);
      m.timerKeys = keys;
    }
    for (const f of pub.fires) {
      if (!this.fires.some((g) => g.at === f.at && g.text === f.text)) this.fires.push(f);
    }
    if (this.fires.length > 1) this.fires.sort((a, b) => a.at - b.at);
    if (this.fires.length > FIRES_KEPT) this.fires.splice(0, this.fires.length - FIRES_KEPT);
    return true;
  }

  // The merge. Per player, per stat: the MAX across submitters, never the sum (every raider's agent sees the same
  // fight, so adding them would multiply the damage by the number of agents; docs/DESIGN-live-guild-dps.md).
  // Each stat carries the age of the frame that held the winning value. Frames older than SAMPLE_TTL_MS are ignored.
  merged(now) { return mergeMembers(this.members.values(), now); }

  // Live timers, soonest first. Pruning happens here so a view never carries a finished timer.
  liveTimers(now) {
    for (const [k, t] of this.timers) if (t.endsAt <= now) this.timers.delete(k);
    return [...this.timers.values()].sort((a, b) => a.endsAt - b.endsAt || (a.spell < b.spell ? -1 : 1))
      .slice(0, MAX_TIMERS_IN_VIEW).map(timerOut);
  }

  // The same view goes to every member of the party, so the caller stringifies it once. A viewer's copy
  // (`forViewer`) is identical except trial_ends_at is null: that date is a member's account detail.
  view(now, forViewer = false) {
    const tier = this.tier(now);
    const m = this.merged(now);
    let trialEndsAt = null;
    if (tier === 'trial' && !forViewer) {
      for (const x of this.members.values()) if (memberTier(x, now) === 'trial' && (!trialEndsAt || x.trialEndsAt > trialEndsAt)) trialEndsAt = x.trialEndsAt;
    }
    for (const [k, r] of this.ccRecords) if (now - r.cc.at > CC_KEEP_MS) this.ccRecords.delete(k);
    const pick = ccPick(this.ccRecords.values(), now, this.ccKey);
    this.ccKey = pick.key;
    const cc = pick.cc;
    return {
      ...(cc ? { cc } : {}),
      type: 'view', party: this.code, tier, trial_ends_at: trialEndsAt, members: this.members.size, viewers: this.viewers.size,
      players: limited(tier) ? [] : m.players.map((p) => ({ name: p.name, dmg: p.dmg, heal: p.heal, took: p.took, threat: p.threat, age_ms: p.age })),
      roster: m.roster,
      fires: this.fires.slice(-FIRES_IN_VIEW),
      ...(limited(tier) ? {} : { target: m.target, casting: m.casting }),
      timers: this.liveTimers(now),                  // every tier, free included (DECISIONS §588)
      stale: m.stale,
    };
  }

  // Once per HISTORY_STEP_MS, keep the merged players (paid parties only: free has no per-player numbers).
  sampleHistory(now) {
    if (now - this.lastHistoryAt < HISTORY_STEP_MS || limited(this.tier(now))) return false;
    const m = this.merged(now);
    if (m.stale || !m.players.length) return false;
    this.lastHistoryAt = now;
    this.history.push({ t: now, players: m.players.map((p) => ({ name: p.name, dmg: p.dmg, heal: p.heal, took: p.took, threat: p.threat })) });
    const cutoff = now - HISTORY_SPAN_MS;
    while (this.history.length && this.history[0].t < cutoff) this.history.shift();
    return true;
  }
}

// ── Auto mode: the game decides who shares with whom (relay 1.2.0) ─────────────────────────────────────────────
// No code. Every auto member is in ONE index by character (lowercase). Each pub carries the member's own Zeal pipe lists:
// `members` (the full group + raid names), else the `roster` names. A member M's view merges frames ONLY from
//     S(M) = {M} ∪ { N connected in auto mode : N.character ∈ M.names  AND  M.character ∈ N.names }
// MUTUAL: both pipes must list each other. One side listing the other is not enough, so nobody can pull a stranger's
// numbers by writing that stranger's name into their own list (the other half is read from the OTHER player's own game).
// Combined with the hello's ownership check (relay_owns_character) a name cannot be claimed either. Views are therefore
// per member. S(M) costs one lookup per name in M's list (at most 72), so a tick is O(members × 72) lookups + the merge.
// Timers and fires follow the same set; they live on the entry that sent them and vanish with it (no party outlives them).
class AutoIndex {
  constructor() { this.byName = new Map(); }     // lowercase character → entry
  get size() { return this.byName.size; }
  get(character) { return this.byName.get(String(character).toLowerCase()); }

  // member: {key, character, tier, trialEndsAt, ...}. The caller has already removed any entry it replaces.
  add(member) {
    const entry = { ...member, lower: member.character.toLowerCase(), pub: null, pubAt: 0, lastPubAt: 0, names: new Set(), timers: new Map(), fires: [] };
    this.byName.set(entry.lower, entry);
    return entry;
  }
  remove(entry) { if (this.byName.get(entry.lower) === entry) this.byName.delete(entry.lower); }

  // Latest wins per member. Returns false when dropped for arriving too fast, like Party.ingest.
  ingest(entry, pub, now) {
    if (entry.lastPubAt && now - entry.lastPubAt < MIN_PUB_GAP_MS) return false;
    entry.lastPubAt = now;
    entry.pub = pub; entry.pubAt = now;
    if (pub.cc) entry.ccRecord = ccRecord(entry.key, entry.trusted, pub.cc, now);
    // The list is `members`, else the roster's names. A frame carrying neither keeps the last known list.
    const list = pub.members || (pub.roster && pub.roster.map((r) => r.name));
    if (list) entry.names = new Set(list.slice(0, MAX_AUTO_NAMES).map((n) => n.toLowerCase()));
    if (pub.timers) {
      entry.timers = new Map();
      for (const t of pub.timers) entry.timers.set(timerKey(t), t);
    }
    for (const f of pub.fires) {
      if (!entry.fires.some((g) => g.at === f.at && g.text === f.text)) entry.fires.push(f);
    }
    if (entry.fires.length > FIRES_KEPT) { entry.fires.sort((a, b) => a.at - b.at); entry.fires.splice(0, entry.fires.length - FIRES_KEPT); }
    return true;
  }

  // S(M): M first, then every mutual match, capped at MAX_AUTO_NAMES.
  mutualSet(entry) {
    const set = [entry];
    for (const name of entry.names) {
      if (set.length >= MAX_AUTO_NAMES) break;
      if (name === entry.lower) continue;
      const other = this.byName.get(name);
      if (other && other !== entry && other.names.has(entry.lower)) set.push(other);
    }
    return set;
  }

  view(entry, now) {
    const set = this.mutualSet(entry);
    const tier = partyTier(set.map((m) => memberTier(m, now)));
    const m = mergeMembers(set, now);
    let trialEndsAt = null;
    if (tier === 'trial') {
      for (const x of set) if (memberTier(x, now) === 'trial' && (!trialEndsAt || x.trialEndsAt > trialEndsAt)) trialEndsAt = x.trialEndsAt;
    }
    const timers = [];
    for (const x of set) {
      for (const [k, t] of x.timers) { if (t.endsAt <= now) x.timers.delete(k); else timers.push(t); }
    }
    timers.sort((a, b) => a.endsAt - b.endsAt || (a.spell < b.spell ? -1 : 1));
    const pick = ccPick(set.map((x) => x.ccRecord), now, entry.ccKey);
    entry.ccKey = pick.key;   // per member: each auto member has its own view
    const cc = pick.cc;
    const seen = new Set(), fires = [];
    for (const x of set) for (const f of x.fires) { const k = `${f.at}|${f.text}`; if (!seen.has(k)) { seen.add(k); fires.push(f); } }
    fires.sort((a, b) => a.at - b.at || (a.text < b.text ? -1 : a.text > b.text ? 1 : 0));   // a tie on time is ordered by text so every member's view agrees
    return {
      ...(cc ? { cc } : {}),
      type: 'view', auto: true, party: null, tier, trial_ends_at: trialEndsAt, members: set.length, viewers: 0,
      players: limited(tier) ? [] : m.players.map((p) => ({ name: p.name, dmg: p.dmg, heal: p.heal, took: p.took, threat: p.threat, age_ms: p.age })),
      roster: m.roster,
      fires: fires.slice(-FIRES_IN_VIEW),
      ...(limited(tier) ? {} : { target: m.target, casting: m.casting }),
      timers: timers.slice(0, MAX_TIMERS_IN_VIEW).map(timerOut),
      stale: m.stale,
    };
  }
}

// ── Failed-hello rate limit (per IP)──────────────────────────────────────────────────────────────────────────
class FailLimiter {
  constructor(perMin = FAILED_HELLOS_PER_MIN, max = 5000) { this.perMin = perMin; this.max = max; this.hits = new Map(); }
  blocked(ip, now) { return this._recent(ip, now).length >= this.perMin; }
  fail(ip, now) {
    const list = this._recent(ip, now);
    list.push(now);
    this.hits.set(ip, list);
    if (this.hits.size > this.max) this.hits.delete(this.hits.keys().next().value);
  }
  _recent(ip, now) { const list = (this.hits.get(ip) || []).filter((t) => now - t < 60000); if (!list.length) this.hits.delete(ip); return list; }
}

// ── The session resolver ──────────────────────────────────────────────────────────────────────────────────────
class ResolveError extends Error {}

// The RPC client. It holds the ANON key only; the RPCs are SECURITY DEFINER and return nothing but the identity.
// null means "no such session"; a thrown ResolveError means "could not ask" (never cached, never counted against the IP).
function supabaseRpc({ url, anonKey, fetchImpl = fetch, timeoutMs = 5000 }) {
  const base = String(url || '').replace(/\/+$/, '');
  async function call(fn, token, extra = {}) {
    let res;
    try {
      res = await fetchImpl(`${base}/rest/v1/rpc/${fn}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', apikey: anonKey, authorization: `Bearer ${anonKey}` },
        body: JSON.stringify({ p_token: token, ...extra }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch { throw new ResolveError('unreachable'); }
    if (!res.ok) throw new ResolveError(`status ${res.status}`);
    try { return await res.json(); } catch { throw new ResolveError('unreadable'); }
  }
  return {
    resolve: (token) => call('relay_resolve_session', token),
    startTrial: (token) => call('relay_start_trial', token),
    owns: (token, character) => call('relay_owns_character', token, { p_character: character }),
  };
}

// Caches the RPC: a hit 5 min, a miss 60 s, in-flight lookups for one token share one call, bounded map.
function cachedResolver(rpc, { now = Date.now, hitMs = RESOLVE_HIT_MS, missMs = RESOLVE_MISS_MS, max = RESOLVE_CACHE_MAX } = {}) {
  const cache = new Map();    // token → { at, ttl, value }
  const inflight = new Map();
  const ownCache = new Map();    // `token|character` → { at, ttl, value }
  const ownInflight = new Map();
  const put = (token, value) => {
    cache.delete(token);
    cache.set(token, { at: now(), ttl: value ? hitMs : missMs, value });
    if (cache.size > max) cache.delete(cache.keys().next().value);
  };
  return {
    async resolve(token) {
      const c = cache.get(token);
      if (c && now() - c.at < c.ttl) return c.value;
      if (inflight.has(token)) return inflight.get(token);
      const p = Promise.resolve(rpc.resolve(token)).then((v) => {
        const value = isPlainObject(v) ? v : null;
        put(token, value);
        return value;
      }).finally(() => inflight.delete(token));
      inflight.set(token, p);
      return p;
    },
    // Starts the player's trial, then forgets the cached identity so the next resolve sees it.
    async startTrial(token) {
      const ends = await rpc.startTrial(token);
      cache.delete(token);
      return typeof ends === 'string' ? ends : null;
    },
    // Does this session's account own this character? true/false, cached like resolve (a yes 5 min, a no 60 s, so a
    // character claimed a moment ago is picked up on the next try). A failed ask throws and is never cached; the caller
    // decides what that means (index.js: closed for auto mode, open for code mode).
    async owns(token, character) {
      const k = `${token}|${String(character).toLowerCase()}`;
      const c = ownCache.get(k);
      if (c && now() - c.at < c.ttl) return c.value;
      if (ownInflight.has(k)) return ownInflight.get(k);
      const p = Promise.resolve(rpc.owns(token, character)).then((v) => {
        const value = v === true;       // anything but a literal true is a no
        ownCache.delete(k);
        ownCache.set(k, { at: now(), ttl: value ? hitMs : missMs, value });
        if (ownCache.size > max) ownCache.delete(ownCache.keys().next().value);
        return value;
      }).finally(() => ownInflight.delete(k));
      ownInflight.set(k, p);
      return p;
    },
    size: () => cache.size,
  };
}

// An identity key for a socket: the player when the session has one, else a hash of the token (a guest has no player).
function identityKey(identity, token) {
  if (identity && identity.player_id) return `p:${identity.player_id}`;
  return `g:${crypto.createHash('sha256').update(String(token)).digest('hex').slice(0, 16)}`;
}

// The identity the RPC returned, as the member record a party stores. Only the tier, display name and trial end stay.
function memberFrom(identity, token, character, now) {
  return {
    key: `${identityKey(identity, token)}:${character.toLowerCase()}`,
    character,
    tier: ['pro', 'trial'].includes(identity.tier) ? identity.tier : 'free',   // decided by the RPC (see playerTier)
    trialEndsAt: identity.trial_ends_at || null,
    // A guild session. Guests and raidmimic.com players are not: their Command Center summary (cc) never outranks
    // a guild member's (Lashing trial, 2026-12-16).
    trusted: identity.scope !== 'guest' && identity.scope !== 'player',
  };
}

module.exports = {
  CODE_ALPHABET, CODE_RE, TOKEN_RE, NAME_RE,
  MAX_FRAME_BYTES, MAX_ROWS, MAX_TEXT, MAX_TIMERS_PER_FRAME, MAX_TIMERS_IN_VIEW, TIMER_MAX_MS, FREE_MEMBER_CAP, PAID_MEMBER_CAP, MAX_CLIENTS,
  PARTY_GRACE_MS, SAMPLE_TTL_MS, STALE_MS, HISTORY_STEP_MS, HISTORY_SPAN_MS, MIN_PUB_GAP_MS,
  RESOLVE_HIT_MS, RESOLVE_MISS_MS, FAILED_HELLOS_PER_MIN,
  makeCode, normalizeCode, parseFrame, validateHello, validatePub, validateCc, ccPick, CC_FRESH_MS, CC_KEEP_MS,
  MAX_VIEWERS_PER_PARTY, MAX_VIEWERS, MAX_AUTO_NAMES, mergeMembers, playerTier, memberTier, partyTier, capForTier, Party, AutoIndex, FailLimiter,
  ResolveError, supabaseRpc, cachedResolver, identityKey, memberFrom,
};
