#!/usr/bin/env node
'use strict';
// Bench rig, step 4: delete everything the rig made for guild `rig-test`. Dry run unless --yes.
//
//   node scripts/bench/cleanup.js [--guild rig-test] [--yes]
//
// Refuses any guild other than rig-test. Order: encounters (children cascade: contributions, encounter_players, events,
// rollups, threat), the rig's sessions, gate log, activity, memberships, the rigtest:* players, the guild. A real person
// added with --owner-discord-id only loses their membership; their hub_players row is never deleted.

const { RIG_GUILD, RIG_DISCORD_PREFIX, parseArgs, assertRigGuild, rest, enc } = require('./lib');

// [table, filter] deleted in order. Pure, so the guard and the list are testable.
function cleanupSteps(guildId) {
  assertRigGuild(guildId);
  const g = enc(guildId);
  return [
    ['encounters', `guild_id=eq.${g}`],
    ['mimic_sessions', `guild_id=eq.${g}`],
    ['mimic_link_codes', `hub=eq.${g}`],
    ['hub_gate_events', `guild_id=eq.${g}`],
    ['hub_player_activity', `guild_id=eq.${g}`],
    ['hub_invites', `guild_id=eq.${g}`],
    ['hub_memberships', `guild_id=eq.${g}`],
    ['hub_players', `discord_id=like.${enc(RIG_DISCORD_PREFIX + '*')}`],
    ['hub_guilds', `guild_id=eq.${g}`],
  ];
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const guild = String(args.guild || RIG_GUILD);
  const steps = cleanupSteps(guild);   // throws for any other guild, before any request
  const yes = args.yes === true;
  console.log(yes ? `DELETING guild ${guild} and its rows` : `dry run for guild ${guild} (add --yes to delete)`);
  for (const [t, f] of steps) {
    try {
      const n = await rest('GET', t, `${f}&select=*&limit=1000`);
      if (!yes) { console.log(`  ${t.padEnd(20)} ${n.length}${n.length === 1000 ? '+' : ''} row(s)`); continue; }
      await rest('DELETE', t, f, undefined, { minimal: true });
      console.log(`  ${t.padEnd(20)} deleted ${n.length}${n.length === 1000 ? '+' : ''}`);
    } catch (e) {
      if (e.status === 404 || /does not exist|PGRST205/.test(e.message)) { console.log(`  ${t.padEnd(20)} (no such table, skipped)`); continue; }
      throw e;
    }
  }
}

if (require.main === module) main().catch(e => { console.error('cleanup failed:', e.message); process.exit(1); });
module.exports = { cleanupSteps };
