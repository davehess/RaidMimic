'use strict';
// Shared parts of the bench rig (scripts/bench/*). Plain Node 20, zero dependencies.
// The pure helpers (shiftLog, logFileName, assertRigGuild, assertOutsideRepo, ...) are unit-tested in
// test/bench-scripts.test.js; the Supabase helper talks REST with the service role and is not.
//
// Every test row this rig makes carries guild_id 'rig-test' (a hub guild). Nothing here may touch another guild.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const RIG_GUILD = 'rig-test';
const RIG_GUILD_NAME = 'Rig Test';
// Test players' discord ids: a snowflake is all digits, so a "rigtest:" prefix cannot collide with a real one.
const RIG_DISCORD_PREFIX = 'rigtest:';
const RIG_MACHINE_PREFIX = 'rig-bench:';
const REPO_ROOT = path.resolve(__dirname, '..', '..');

// Invented names (CLAUDE.md attribution rule): none of them is anybody. No digits: the agent reads a trailing
// number on a log's character name as a backup-copy suffix.
const RIG_CHARACTERS = [
  'Aldenmar', 'Brackwyn', 'Corvale', 'Rethlan', 'Nyssara', 'Zarrin',
  'Kelvorin', 'Dessilar', 'Mirovan', 'Tavrenn',
];

// ── args ────────────────────────────────────────────────────────────────────────────────────────────────────
// --flag value | --flag=value | --flag (true). Positionals are ignored.
function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const eq = a.indexOf('=');
    if (eq > 0) { out[a.slice(2, eq)] = a.slice(eq + 1); continue; }
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) { out[key] = next; i++; } else out[key] = true;
  }
  return out;
}

// ── guards ──────────────────────────────────────────────────────────────────────────────────────────────────
// Only the rig's own guild may be written or deleted. Cleanup and seed both call this before any request.
function assertRigGuild(guildId) {
  if (guildId !== RIG_GUILD) throw new Error(`refusing: the bench only touches guild "${RIG_GUILD}", not "${guildId}"`);
  return guildId;
}

// Resolve through symlinks as far as the path exists, so a link out of (or into) the repo cannot hide it.
function _realish(p) {
  let cur = path.resolve(p);
  const tail = [];
  for (;;) {
    try { return path.join(fs.realpathSync(cur), ...tail.reverse()); }
    catch {
      const parent = path.dirname(cur);
      if (parent === cur) return path.resolve(p);
      tail.push(path.basename(cur));
      cur = parent;
    }
  }
}
// The tokens file holds live bearer tokens, and this repo is public: refuse any path inside the repo tree.
function assertOutsideRepo(p, repoRoot = REPO_ROOT) {
  if (!p || typeof p !== 'string') throw new Error('a path is required');
  const target = _realish(p);
  const root = _realish(repoRoot);
  const rel = path.relative(root, target);
  if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) {
    throw new Error(`refusing: ${p} is inside the repository (${root}); write tokens somewhere outside it`);
  }
  return target;
}

// ── log naming + timestamps ─────────────────────────────────────────────────────────────────────────────────
// The agent only uploads Quarm-named logs: eqlog_<Name>_pq.proj.txt (packages/wolfpack-logsync/index.js
// eqServerForLog / characterFromFilename). The name holds no underscore and no trailing digit.
function logFileName(character) {
  const c = String(character || '');
  if (!/^[A-Za-z]+$/.test(c)) throw new Error(`character "${c}" must be letters only (no digits, spaces or underscores)`);
  return `eqlog_${c}_pq.proj.txt`;
}
// "eqlog_Aldenmar_pq.proj.txt" -> "Aldenmar"; "Aldenmar.txt" or "Aldenmar" -> "Aldenmar"; else null.
function characterFromLogName(file) {
  const base = path.basename(String(file || ''));
  const m = base.match(/^eqlog_([^_]+)_/i);
  const raw = m ? m[1] : base.replace(/\.[A-Za-z0-9]+$/, '');
  return /^[A-Za-z]+$/.test(raw) ? raw : null;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const STAMP_RX = /^\[(?:Sun|Mon|Tue|Wed|Thu|Fri|Sat) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{2}) (\d{2}):(\d{2}):(\d{2}) (\d{4})\]/;
const p2 = n => String(n).padStart(2, '0');

// The line's stamp read as a UTC wall clock (the agent runs with TZ=UTC under the rig), ms; null if it has none.
function stampMs(line) {
  const m = STAMP_RX.exec(line);
  if (!m) return null;
  return Date.UTC(+m[6], MONTHS.indexOf(m[1]), +m[2], +m[3], +m[4], +m[5]);
}
function formatStamp(ms) {
  const d = new Date(ms);
  return `[${DAYS[d.getUTCDay()]} ${MONTHS[d.getUTCMonth()]} ${p2(d.getUTCDate())} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}:${p2(d.getUTCSeconds())} ${d.getUTCFullYear()}]`;
}
// First and last stamp in a log, ms (null, null when it has none).
function logSpan(text) {
  let first = null, last = null;
  for (const line of String(text).split('\n')) {
    const t = stampMs(line);
    if (t === null) continue;
    if (first === null) first = t;
    last = t;
  }
  return { first, last };
}
// Move every stamped line by deltaMs. A constant shift keeps the order, the spacing and the format; lines with no
// stamp (continuations) are left alone; line endings are preserved.
function shiftLog(text, deltaMs) {
  const d = Math.round(Number(deltaMs) || 0);
  return String(text).split('\n').map(line => {
    const t = stampMs(line);
    if (t === null) return line;
    return formatStamp(t + d) + line.slice(line.indexOf(']') + 1);
  }).join('\n');
}
// Deterministic PRNG (mulberry32) so a re-run with the same --seed skews the same way.
function rng(seed) {
  let a = (Number(seed) || 1) >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function seedFromString(s) {
  let h = 5381;
  for (const ch of String(s)) h = (((h << 5) + h) ^ ch.charCodeAt(0)) >>> 0;
  return h || 1;
}
// A clock offset in whole seconds, uniform in [-maxSec, +maxSec], fixed per (seed, character).
function skewFor(character, maxSec, seed) {
  const m = Math.abs(Number(maxSec) || 0);
  if (!m) return 0;
  const r = rng(seedFromString(`${seed}:${character}`))();
  return Math.round((r * 2 - 1) * m);
}
// How far to move a log so its last stamped line lands `agoSec` before `nowMs`, plus this client's skew.
// The result is the delta in ms, or null when the log has no stamps.
function deltaFor(text, { nowMs, agoSec = 180, skewSec = 0 }) {
  const { last } = logSpan(text);
  if (last === null) return null;
  return (nowMs - agoSec * 1000 + skewSec * 1000) - last;
}

// ── tokens ──────────────────────────────────────────────────────────────────────────────────────────────────
// utils/mimicLink.js _generateSessionToken / hashToken: 'wpms_' + 32 random bytes hex; sha256 hex at rest.
function newSessionToken() { return 'wpms_' + crypto.randomBytes(32).toString('hex'); }
function hashToken(token) { return crypto.createHash('sha256').update(String(token)).digest('hex'); }
const SESSION_TOKEN_RX = /^wpms_[0-9a-f]{64}$/;

// ── Supabase REST (service role) ────────────────────────────────────────────────────────────────────────────
function envOrDie() {
  const url = String(process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!/^https:\/\/[a-z0-9.-]+$/i.test(url) || !key) {
    throw new Error('set SUPABASE_URL (https://<project>.supabase.co) and SUPABASE_SERVICE_ROLE_KEY in the environment');
  }
  return { url, key };
}
// rest(method, table, query, body, {prefer}) -> parsed JSON (or null). Throws on a non-2xx with the body's first 300 chars.
async function rest(method, table, query, body, opts = {}) {
  const { url, key } = envOrDie();
  const headers = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
  const prefer = [];
  if (method !== 'GET' && method !== 'HEAD') prefer.push(opts.minimal ? 'return=minimal' : 'return=representation');
  if (opts.prefer) prefer.push(opts.prefer);
  if (prefer.length) headers.Prefer = prefer.join(',');
  const res = await fetch(`${url}/rest/v1/${table}${query ? '?' + query : ''}`, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) {
    const err = new Error(`${method} ${table} -> ${res.status}: ${text.slice(0, 300)}`);
    err.status = res.status;
    throw err;
  }
  return text ? JSON.parse(text) : null;
}
const enc = encodeURIComponent;

function table(rows, cols) {
  const widths = cols.map(c => Math.max(c.length, ...rows.map(r => String(r[c] ?? '').length)));
  const line = r => cols.map((c, i) => String(r[c] ?? '').padEnd(widths[i])).join('  ');
  return [line(Object.fromEntries(cols.map(c => [c, c]))), widths.map(w => '-'.repeat(w)).join('  '), ...rows.map(line)].join('\n');
}

module.exports = {
  RIG_GUILD, RIG_GUILD_NAME, RIG_DISCORD_PREFIX, RIG_MACHINE_PREFIX, RIG_CHARACTERS, REPO_ROOT,
  parseArgs, assertRigGuild, assertOutsideRepo, logFileName, characterFromLogName,
  stampMs, formatStamp, logSpan, shiftLog, rng, skewFor, deltaFor,
  newSessionToken, hashToken, SESSION_TOKEN_RX, rest, enc, table, envOrDie,
};
