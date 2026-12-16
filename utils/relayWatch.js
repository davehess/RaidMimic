// utils/relayWatch.js — alert when the Raid Mimic party relay nears its connection cap (the guild lead, 2026-12-15:
// "have an alert if we approach that"). Every 5 min the bot reads the relay's GET /health ({ autos, auto_cap, ... }); at
// >= 80% of the cap it DMs the site owner(s) once, at >= 100% once more, and each level re-arms only after autos falls
// below 70%. Owner ids come from SITE_OWNER_DISCORD_IDS (same path as utils/platformStalls.js). State is kept in memory and
// in bot_kv so a redeploy does not re-alert. Fail-open: a fetch or DM failure never throws; an unreachable relay is an
// expected condition and is logged at most once an hour on stdout.

const KV_KEY = 'relay_watch_state';
const WARN_AT = 0.8;
const FULL_AT = 1.0;
const REARM_BELOW = 0.7;
const LOG_EVERY_MS = 60 * 60_000;
// The relay's public Railway address, as the agent already dials it (packages/wolfpack-logsync/index.js PARTY_RELAY_URL).
const DEFAULT_HEALTH_URL = 'https://raidmimic-relay-production.up.railway.app/health';

function healthUrl(env = process.env) {
  const v = String(env.RELAY_HEALTH_URL || '').trim();
  return v || DEFAULT_HEALTH_URL;
}

// Pure. state = { warn, full } (levels already alerted). Returns { alert: null|'warn'|'full', state }.
// Missing or non-numeric fields mean "no data": no alert, state untouched.
function decide(health, state) {
  const prev = { warn: !!(state && state.warn), full: !!(state && state.full) };
  const autos = Number(health && health.autos);
  const cap = Number(health && health.auto_cap);
  if (!health || health.autos == null || health.auto_cap == null || !Number.isFinite(autos) || !Number.isFinite(cap) || cap <= 0) {
    return { alert: null, state: prev };
  }
  const ratio = autos / cap;
  if (ratio < REARM_BELOW) return { alert: null, state: { warn: false, full: false } };
  if (ratio >= FULL_AT && !prev.full) return { alert: 'full', state: { warn: true, full: true } };
  if (ratio >= WARN_AT && !prev.warn) return { alert: 'warn', state: { warn: true, full: prev.full } };
  return { alert: null, state: prev };
}

function dmText(level, health) {
  const autos = Number(health.autos), cap = Number(health.auto_cap);
  return level === 'full'
    ? `Raid Mimic relay is AT its cap: ${autos} of ${cap} auto-mode raiders connected. New raiders may be turned away.`
    : `Raid Mimic relay is approaching its cap: ${autos} of ${cap} auto-mode raiders connected (${Math.round(autos / cap * 100)}%).`;
}

function ownerIds(env = process.env) {
  return String(env.SITE_OWNER_DISCORD_IDS || '').split(',').map(s => s.trim()).filter(s => /^\d{5,25}$/.test(s));
}

async function fetchHealth(url, fetchFn = globalThis.fetch) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await fetchFn(url, { signal: ctl.signal, headers: { 'User-Agent': 'wolfpack-bot' } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } finally { clearTimeout(t); }
}

function createRelayWatch({ client, supabase, env = process.env, fetchFn = globalThis.fetch, now = () => Date.now(), log = console.log } = {}) {
  let state = null;          // null until loaded from bot_kv
  let lastLogAt = -Infinity;
  const kvGuild = env.SUPABASE_GUILD_ID || 'wolfpack';
  const quietLog = (msg) => { if (now() - lastLogAt >= LOG_EVERY_MS) { lastLogAt = now(); try { log(msg); } catch { /* */ } } };

  async function loadState() {
    state = { warn: false, full: false };
    try {
      if (supabase && supabase.isEnabled && supabase.isEnabled()) {
        const rows = await supabase.select('bot_kv', `guild_id=eq.${encodeURIComponent(kvGuild)}&key=eq.${KV_KEY}&select=value&limit=1`);
        const v = Array.isArray(rows) && rows[0] && rows[0].value;
        if (v && typeof v === 'object') state = { warn: !!v.warn, full: !!v.full };
      }
    } catch { /* memory only */ }
  }
  async function saveState() {
    try {
      if (supabase && supabase.isEnabled && supabase.isEnabled()) {
        const at = new Date(now()).toISOString();
        await supabase.upsert('bot_kv', [{ guild_id: kvGuild, key: KV_KEY, value: state, updated_at: at }], 'guild_id,key');
      }
    } catch { /* memory only */ }
  }

  // One pass. Never throws.
  async function check() {
    try {
      if (state === null) await loadState();
      let health;
      try { health = await fetchHealth(healthUrl(env), fetchFn); }
      catch (e) { quietLog(`[relay-watch] relay health unreachable: ${e && e.message}`); return { skipped: true }; }
      const d = decide(health, state);
      const changed = d.state.warn !== state.warn || d.state.full !== state.full;
      if (d.alert) {
        let ok = false;
        for (const id of ownerIds(env)) {
          const user = client ? await client.users.fetch(id).catch(() => null) : null;
          if (user && await user.send({ content: dmText(d.alert, health) }).then(() => true).catch(() => false)) ok = true;
        }
        if (!ok) return { alert: d.alert, sent: false };   // nobody reachable: stay armed, try next pass
        log(`[relay-watch] ${d.alert} alert sent (${Number(health.autos)}/${Number(health.auto_cap)})`);
      }
      if (changed) { state = d.state; await saveState(); }
      return { alert: d.alert, sent: !!d.alert };
    } catch (e) {
      quietLog(`[relay-watch] pass failed: ${e && e.message}`);
      return { skipped: true };
    }
  }

  return { check, getState: () => state };
}

// Starts the 5-minute loop. Call only from the Discord lease holder (ClientReady runs only there). No-op without owner ids.
function startRelayWatch({ client, supabase, env = process.env } = {}) {
  if (!ownerIds(env).length) return null;
  const w = createRelayWatch({ client, supabase, env });
  setTimeout(() => w.check(), 3 * 60_000).unref?.();
  setInterval(() => w.check(), 5 * 60_000).unref?.();
  return w;
}

module.exports = { decide, dmText, ownerIds, healthUrl, fetchHealth, createRelayWatch, startRelayWatch, KV_KEY, DEFAULT_HEALTH_URL };
