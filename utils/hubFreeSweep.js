// utils/hubFreeSweep.js — the free-guild retention sweep (the guild lead, 2026-12-18, DECISIONS §733).
//
// A guild started on raidmimic.com gets the whole product; what costs storage on the free (`commons`) plan is kept
// HUB_FREE_KEEP_DAYS (default 9, so the raid the week before is still there while it is reviewed) and then deleted.
// ONLY guilds whose hub_guilds.plan is 'commons' are ever touched: never 'managed', 'self_hosted', Wolf Pack's own tag
// or a player with no guild. The SQL cascades do the rest: deleting an `encounters` row removes its contributions,
// encounter_players, encounter_combat_rollup, combat_events, loot_drops, encounter_events and threat graph
// (every one is `references encounters(id) on delete cascade`). The two tables that carry their own guild_id and may
// hold rows with no encounter (threat snapshots, events) are swept directly as well.
//
// Armed by tuning `flag_hub_free_sweep=1`. Off, it only counts what it WOULD delete and logs that once per run.
// Never throws; deletes by id in small batches so one call stays inside the client's 10 s abort.

const DEFAULT_KEEP_DAYS = 9;
const NEVER_GUILDS = Object.freeze(['wolfpack', '~player']);
const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,22}[a-z0-9]$/;   // the registry's slug shape (utils/mimicLink.js HUB_SLUG_RE)

// Directly swept tables, children after parents' own guild-scoped rows; `encounters` last (it cascades).
const TABLES = Object.freeze([
  { table: 'encounter_threat_snapshots', column: 'snapshot_at', batch: 500 },
  { table: 'encounter_events',           column: 'at',          batch: 500 },
  { table: 'encounters',                 column: 'started_at',  batch: 25 },   // each row cascades into several tables
]);

function keepDays(tune) {
  const n = Number(tune && tune.hub_free_keep_days);
  return Number.isFinite(n) && n >= 1 ? n : DEFAULT_KEEP_DAYS;
}
function armed(tune) { return String(tune && tune.flag_hub_free_sweep) === '1'; }

// Pure. `guilds` are hub_guilds rows ({ guild_id, plan }); `processGuildId` is this bot's own guild.
// Returns [{ guild_id, cutoff, tables: [{ table, column, batch }] }], commons guilds only.
function buildPlan({ guilds, now = Date.now(), keepDays: days = DEFAULT_KEEP_DAYS, processGuildId = 'wolfpack' }) {
  const cutoff = new Date(now - days * 86400000).toISOString();
  const seen = new Set();
  const out = [];
  for (const g of Array.isArray(guilds) ? guilds : []) {
    const id = g && g.guild_id;
    if (!g || g.plan !== 'commons') continue;
    if (typeof id !== 'string' || !SLUG_RE.test(id)) continue;
    if (NEVER_GUILDS.includes(id) || id === processGuildId || seen.has(id)) continue;
    seen.add(id);
    out.push({ guild_id: id, cutoff, tables: TABLES.map(t => ({ ...t })) });
  }
  return out;
}

async function _deleteBatches(supabase, guildId, t, cutoff, budgetMs, now) {
  const startedAt = now();
  let deleted = 0;
  while (now() - startedAt < budgetMs) {
    const rows = await supabase.select(t.table,
      `guild_id=eq.${encodeURIComponent(guildId)}&${t.column}=lt.${encodeURIComponent(cutoff)}&select=id&order=${t.column}.asc&limit=${t.batch}`);
    if (!Array.isArray(rows)) return { deleted, stop: 'error' };
    const ids = rows.map(r => r && r.id).filter(Boolean);
    if (!ids.length) return { deleted, stop: 'done' };
    // The guild filter rides along on the delete itself: an id list alone must never be able to reach another guild.
    const ok = await supabase.del(t.table,
      `guild_id=eq.${encodeURIComponent(guildId)}&id=in.(${ids.map(encodeURIComponent).join(',')})`, { confirm: true });
    if (!ok) return { deleted, stop: 'error' };
    deleted += ids.length;
    if (ids.length < t.batch) return { deleted, stop: 'done' };
  }
  return { deleted, stop: 'budget' };
}

// Runs the sweep. Returns { armed, guilds: [{ guild_id, tables: { <table>: n } }] } (n = deleted, or would-delete when off).
async function run(supabase, tune, { now = Date.now, budgetMs = 120000, processGuildId = 'wolfpack' } = {}) {
  const result = { armed: armed(tune), guilds: [] };
  try {
    const guilds = await supabase.select('hub_guilds', 'plan=eq.commons&select=guild_id,plan&limit=1000');
    if (!Array.isArray(guilds)) return result;
    const plan = buildPlan({ guilds, now: now(), keepDays: keepDays(tune), processGuildId });
    const perGuildBudget = Math.max(5000, Math.floor(budgetMs / Math.max(1, plan.length)));
    // One deadline for the whole run, dry runs included, so the rest of the midnight chain never waits on many guilds;
    // and the run stops at the first failed request, so a slow database does not feed the shared breaker (Flame, 2026-12-18).
    const deadline = now() + budgetMs;
    let stopped = null;
    for (const g of plan) {
      if (stopped || now() >= deadline) { stopped = stopped || 'budget'; break; }
      const entry = { guild_id: g.guild_id, tables: {} };
      for (const t of g.tables) {
        if (now() >= deadline) { stopped = 'budget'; break; }
        if (result.armed) {
          const r = await _deleteBatches(supabase, g.guild_id, t, g.cutoff, Math.min(perGuildBudget / g.tables.length, deadline - now()), now);
          entry.tables[t.table] = r.deleted;
          if (r.stop === 'error') { stopped = 'error'; break; }
        } else {
          const n = await supabase.count(t.table,
            `guild_id=eq.${encodeURIComponent(g.guild_id)}&${t.column}=lt.${encodeURIComponent(g.cutoff)}`);
          if (typeof n !== 'number') { stopped = 'error'; break; }
          entry.tables[t.table] = n;
        }
      }
      result.guilds.push(entry);
    }
    if (stopped) { result.stopped = stopped; console.log(`[hub-sweep] stopped early (${stopped}); the rest waits for the next night`); }
    const verb = result.armed ? 'deleted' : 'WOULD delete (flag_hub_free_sweep is off)';
    for (const g of result.guilds) {
      const parts = Object.entries(g.tables).map(([k, v]) => `${k} ${v}`).join(', ');
      console.log(`[hub-sweep] ${g.guild_id}: ${verb} ${parts} older than ${keepDays(tune)}d`);
    }
  } catch (err) {
    console.log('[hub-sweep] stopped:', err && err.message);
  }
  return result;
}

module.exports = { DEFAULT_KEEP_DAYS, NEVER_GUILDS, TABLES, keepDays, armed, buildPlan, run };
