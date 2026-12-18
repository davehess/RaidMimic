# Bench rig

Fills a sealed test guild, `rig-test` ("Rig Test"), with uploads from simulated players, so you can sign in on
raidmimic.com and see what an outside guild gets. Plain Node 20, no dependencies.

**The test rows live in production** under guild `rig-test`. Test players have discord ids like `rigtest:aldenmar` (no real
Discord id can equal one). Nothing here touches another guild; cleanup refuses any other id.

## Steps

```
export SUPABASE_URL=https://<project>.supabase.co
export SUPABASE_SERVICE_ROLE_KEY=...        # service role, from your shell only

# 1. guild + players + one Mimic session token each. Tokens go ONLY to the file you name (must be outside the repo).
node scripts/bench/seed.js --tokens-out ~/rig-tokens.json --owner-discord-id <your Discord id>
#    --dry-run to preview, --count 6, --plan commons|managed

# 2. replay logs as those players (--bot-url is required; nothing defaults to production)
node scripts/bench/run.js --bot-url https://<bot-host> --tokens ~/rig-tokens.json --clients 4 --skew-sec 20
#    --logs <dir>: one real log per character (file name gives the character, must match a seeded name)

# 3. read it back
node scripts/bench/check.js --last 5

# 4. remove it all (dry run first, then --yes)
node scripts/bench/cleanup.js
node scripts/bench/cleanup.js --yes
```

## Notes

- `--plan commons` is the default: since bot 4.1.55 a free guild uploads parses (DECISIONS §733), so the rig sees what
  an outside guild sees. Other streams (triggers, chat history, buff landings, the spell catalog) are still refused to
  any hub guild (`403 hub_scope`); the run prints those lines.
- Each client is a copy of the real agent in its own temp dir, run as a `--since` replay with `TZ=UTC`. Log timestamps are
  shifted so the fight ended `--ago-sec` (180) ago, plus a per-client skew within `--skew-sec`, so the bot merges
  disagreeing clocks. Agent logs are left in each client's temp dir (printed at the end).
- The "real PC" part is separate: run EverQuest with Mimic signed in as a test player (put one token into Mimic, or
  link it from the guild's page) and fight something. That exercises the live path the replay does not.
- Never commit the tokens file. Revoke by running cleanup.
