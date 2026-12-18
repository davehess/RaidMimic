#!/usr/bin/env node
'use strict';
// Bench rig, step 1: make the sealed test guild `rig-test` and its simulated players (idempotent).
//
//   SUPABASE_URL=https://<project>.supabase.co SUPABASE_SERVICE_ROLE_KEY=... \
//   node scripts/bench/seed.js --tokens-out ~/rig-tokens.json [--count 6] [--plan commons] \
//        [--owner-discord-id <id>] [--dry-run]
//
// Writes to PRODUCTION when pointed at it: hub_guilds, hub_players, hub_memberships, mimic_sessions, all under guild
// `rig-test` (test players' discord ids are `rigtest:<name>`, which no real snowflake can equal).
//
// How a token passes requireAgentAuth (utils/mimicLink.js): the bearer must match /^wpms_[0-9a-f]{64}$/; the bot looks the
// row up by token_hash = sha256(token); a row whose guild_id is not the bot's own guild is a hub session, resolved through
// hub_guilds (not suspended) + hub_players (not deleted) + hub_memberships (left_at null) by the row's discord_id.
// No scope column is set: null scope reads as 'member'.
//
// --plan: since bot 4.1.55 (DECISIONS §733) a guild on the free 'commons' plan uploads parses like 'managed', so the
// default is 'commons', which is exactly what an outside guild started on raidmimic.com gets.

const fs = require('fs');
const path = require('path');
const {
  RIG_GUILD, RIG_GUILD_NAME, RIG_DISCORD_PREFIX, RIG_MACHINE_PREFIX, RIG_CHARACTERS,
  parseArgs, assertRigGuild, assertOutsideRepo, newSessionToken, hashToken, rest, enc, table,
} = require('./lib');

function planRig(args) {
  const count = Number(args.count || 6);
  if (!Number.isInteger(count) || count < 1 || count > RIG_CHARACTERS.length) {
    throw new Error(`--count must be 1..${RIG_CHARACTERS.length}`);
  }
  const plan = String(args.plan || 'commons');
  if (!['commons', 'managed'].includes(plan)) throw new Error('--plan must be commons or managed');
  const owner = args['owner-discord-id'] ? String(args['owner-discord-id']).trim() : null;
  if (owner && !/^\d{5,25}$/.test(owner)) throw new Error('--owner-discord-id must be the numeric Discord id');
  const players = RIG_CHARACTERS.slice(0, count).map(name => ({
    name, discord_id: RIG_DISCORD_PREFIX + name.toLowerCase(),
  }));
  return { count, plan, owner, players };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  assertRigGuild(RIG_GUILD);
  const rig = planRig(args);
  const dry = !!args['dry-run'];
  const tokensOut = args['tokens-out'] ? assertOutsideRepo(String(args['tokens-out'])) : null;
  if (!dry && !tokensOut) throw new Error('--tokens-out <file outside the repo> is required (the tokens are shown nowhere else)');

  const tokens = Object.fromEntries(rig.players.map(p => [p.name, newSessionToken()]));
  console.log(`guild      ${RIG_GUILD} ("${RIG_GUILD_NAME}") plan=${rig.plan}`);
  console.log(`owner      ${rig.owner ? `Discord id ${rig.owner} (added as owner)` : `${rig.players[0].name} (test player)`}`);
  console.log(table(rig.players.map(p => ({ name: p.name, discord_id: p.discord_id, role: 'member', session: RIG_MACHINE_PREFIX + p.name })), ['name', 'discord_id', 'role', 'session']));
  if (dry) { console.log('\n--dry-run: nothing written, no tokens minted to disk.'); return; }

  // Tokens first, to a 0600 file: a failure after this leaves tokens with no row, which is harmless.
  fs.mkdirSync(path.dirname(tokensOut), { recursive: true });
  fs.writeFileSync(tokensOut, JSON.stringify({
    guild: RIG_GUILD, created_at: new Date().toISOString(),
    players: rig.players.map(p => ({ name: p.name, discord_id: p.discord_id, token: tokens[p.name] })),
  }, null, 2), { mode: 0o600 });

  // 1. players. Test players are upserted; the owner is insert-ignore so a real person's display name is never touched.
  await rest('POST', 'hub_players', 'on_conflict=discord_id',
    rig.players.map(p => ({ discord_id: p.discord_id, display_name: p.name })),
    { prefer: 'resolution=merge-duplicates', minimal: true });
  if (rig.owner) {
    await rest('POST', 'hub_players', 'on_conflict=discord_id',
      [{ discord_id: rig.owner, display_name: 'Rig owner' }],
      { prefer: 'resolution=ignore-duplicates', minimal: true });
  }
  const ids = [...rig.players.map(p => p.discord_id), ...(rig.owner ? [rig.owner] : [])];
  const rows = await rest('GET', 'hub_players', `discord_id=in.(${ids.map(enc).join(',')})&select=player_id,discord_id`);
  const idOf = Object.fromEntries(rows.map(r => [r.discord_id, r.player_id]));
  for (const id of ids) if (!idOf[id]) throw new Error(`player ${id} not found after upsert`);
  const ownerId = rig.owner || rig.players[0].discord_id;

  // 2. guild
  await rest('POST', 'hub_guilds', 'on_conflict=guild_id', [{
    guild_id: RIG_GUILD, display_name: RIG_GUILD_NAME, plan: rig.plan, open_join: false, created_by: idOf[ownerId],
  }], { prefer: 'resolution=merge-duplicates', minimal: true });

  // 3. memberships: one owner at a time (unique index), so demote a different current owner first.
  await rest('PATCH', 'hub_memberships', `guild_id=eq.${enc(RIG_GUILD)}&role=eq.owner&player_id=neq.${enc(idOf[ownerId])}`, { role: 'member' }, { minimal: true });
  const members = [
    ...rig.players.filter(p => p.discord_id !== ownerId).map(p => ({ guild_id: RIG_GUILD, player_id: idOf[p.discord_id], role: 'member', left_at: null })),
    { guild_id: RIG_GUILD, player_id: idOf[ownerId], role: 'owner', left_at: null },
  ];
  await rest('POST', 'hub_memberships', 'on_conflict=guild_id,player_id', members, { prefer: 'resolution=merge-duplicates', minimal: true });

  // 4. sessions: replace the rig's own earlier ones, then mint one per test player (token + sha256 hash, as mimicLink does).
  await rest('DELETE', 'mimic_sessions', `guild_id=eq.${enc(RIG_GUILD)}&machine_label=like.${enc(RIG_MACHINE_PREFIX + '*')}`, undefined, { minimal: true });
  await rest('POST', 'mimic_sessions', '', rig.players.map(p => ({
    session_token: tokens[p.name], token_hash: hashToken(tokens[p.name]),
    discord_id: p.discord_id, guild_id: RIG_GUILD, machine_label: RIG_MACHINE_PREFIX + p.name,
  })), { minimal: true });

  console.log(`\nSeeded ${rig.players.length} players. Tokens written to ${tokensOut} (mode 600). Next: scripts/bench/run.js`);
}

if (require.main === module) main().catch(e => { console.error('seed failed:', e.message); process.exit(1); });
module.exports = { planRig };
