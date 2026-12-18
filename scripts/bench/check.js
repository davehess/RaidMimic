#!/usr/bin/env node
'use strict';
// Bench rig, step 3: read back what the bot stored for guild `rig-test`.
//
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/bench/check.js [--last 5]
//
// Per encounter: who uploaded (contributions), the merged per-player rows (encounter_players), the top damage. Flags any
// player whose merged damage is not the MAX over the contributors' own numbers (the merge rule, merge_encounter_players:
// max per name over contributions.raw_parse->players, the fought mob's own name excluded).

const { RIG_GUILD, parseArgs, assertRigGuild, rest, enc, table } = require('./lib');

// Pure: the merged value each player should have, from contributors' raw_parse players arrays.
function expectedMerge(contribs, bossName) {
  const boss = String(bossName || '').toLowerCase().replace(/_/g, ' ');
  const out = new Map();
  for (const c of contribs) {
    for (const p of Array.isArray(c.players) ? c.players : []) {
      if (!p || !p.name) continue;
      if (boss && String(p.name).toLowerCase() === boss) continue;
      const d = Number(p.damage) || 0;
      if (!out.has(p.name) || d > out.get(p.name)) out.set(p.name, d);
    }
  }
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  assertRigGuild(RIG_GUILD);
  const last = Math.max(1, Math.min(50, Number(args.last || 5)));
  const encs = await rest('GET', 'encounters', `guild_id=eq.${enc(RIG_GUILD)}&order=started_at.desc&limit=${last}&select=id,npc_id,started_at,total_damage`);
  if (!encs.length) { console.log(`no encounters for guild ${RIG_GUILD} yet`); return; }
  const rows = []; let flagged = 0;
  for (const e of encs) {
    const [contribs, players, npc] = await Promise.all([
      rest('GET', 'contributions', `encounter_id=eq.${e.id}&select=contributor_character,contributor_discord_id,source,players:raw_parse->players`),
      rest('GET', 'encounter_players', `encounter_id=eq.${e.id}&order=total_damage.desc&select=character_name,total_damage`),
      rest('GET', 'eqemu_npc_types', `id=eq.${e.npc_id}&select=name`),
    ]);
    const boss = (npc[0] && npc[0].name) || `npc ${e.npc_id}`;
    const want = expectedMerge(contribs, boss);
    const bad = players.filter(p => want.has(p.character_name) && Number(p.total_damage) !== want.get(p.character_name))
      .map(p => `${p.character_name}: merged ${p.total_damage} vs max ${want.get(p.character_name)}`);
    const missing = [...want.keys()].filter(n => !players.some(p => p.character_name === n));
    flagged += bad.length + missing.length;
    const top = players[0];
    rows.push({
      fight: boss.replace(/_/g, ' '), start: e.started_at.slice(0, 19).replace('T', ' '),
      uploaders: `${contribs.length}: ${contribs.map(c => c.contributor_character || '?').join(',')}`,
      players: players.length, top: top ? `${top.character_name} ${top.total_damage}` : '-',
      flags: bad.length + missing.length ? 'CHECK' : 'ok',
    });
    for (const b of bad) console.log(`  FLAG ${boss}: ${b}`);
    for (const m of missing) console.log(`  FLAG ${boss}: ${m} is in a contribution but missing from the merge`);
  }
  console.log(table(rows, ['fight', 'start', 'uploaders', 'players', 'top', 'flags']));
  if (flagged) process.exitCode = 2;
}

if (require.main === module) main().catch(e => { console.error('check failed:', e.message); process.exit(1); });
module.exports = { expectedMerge };
