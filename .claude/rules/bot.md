---
paths:
  - "index.js"
  - "commands/**"
  - "utils/**"
  - "data/bosses.json"
---

# Bot rules

Discord bot plus an HTTP API (`WOLFPACK_AGENT_TOKEN` bearer) on `PORT`. Raid timers and boards, parse aggregation, the
`/api/agent/*` surface, DKP / loot / wishlists (`utils/opendkp.js`, `utils/bidCrypto.js`), roster, onboarding, audit trail,
member sync. Commands: README. Environment variables: `.env.example`.

## Process and state
- **ONE bot replica, always.** `utils/liveMemory.js` answers live reads (raid roster, live state) from process memory, which is
  complete only if one process receives every upload. Supabase is the record; rows are written in 2 s batches.
- **The Discord login is leased** (`utils/botLease.js`, table `bot_lease`). A deploy's new process stands by (`/health` says
  `role: standby`, agent POSTs get 503) until the old one releases. No answer from the lease store for 45 s means log in anyway.
  `BOT_LEASE=off` disables it. A warm standby that takes uploads must first retire the memory rule above.
- **`data/state.json` does not survive a deploy**; there is no volume. Treat it as a cache. Anything keyed per night, per fight or
  otherwise dynamic goes in `bot_kv`. Anchor IDs resolve `process.env.<KEY>` → `state.channelSlots` → `null`.
- **Discord is a projection.** Parses (`PARSES_LOG_THREAD_ID`), hate state and roster still load from Discord messages, but no new
  durable state goes there or into `state.json`: Postgres is the home, Discord renders it. Migration order for the rest: state.json
  keys, roster, hate, parses thread. Recovery: `/restore <message links>`, `/recoverkills`.
- **Never hot-reload JSON with `delete require.cache[…]; require(…)`**: every call leaks a parsed copy. Use
  `utils/readJsonFresh.js`. `commands/` still has cold copies; convert any that moves onto a repeating path. Watch `[mem]` in the
  log and `mem` on `/health`.
- `#raid-mobs` messages and expansion threads are edited in place, never re-posted.
- **Every error line is a bug.** Railway shows all stderr (`console.error` and `console.warn`) as errors. Fix the cause, or log an
  expected condition once on stdout, rate-limited. A real failure stays loud. Known signatures: `docs/ERROR-LEDGER.md`. A daily
  "Bot error watch" task drafts fixes on `claude/error-watch-<date>`.
- `test/commands-load.test.js` builds every slash command (Discord rejects a description over 100 characters).

## `/api/agent/*`
- **Ingest:** `encounter`, `chat`, `historical_chat`, `pvp`, `pvp_assists`, `bosskill`, `lockout`, `live-state`, `raid-roster`,
  `buff_casts`, `casting`, `tells`, `trigger`, `trigger-relay`, `fun_event`, `quake`, `ui_layout`, `place-bid`.
- **Query:** `latest-version`, `mob-info` (6 h cache), `who-lookup`, `spell-catalog`, `item-clickies`, `target-casts`,
  `target-buffs`, `raid-buff-queue`, `guild-triggers`, `backfill-requests`, `character-prefs`, `recent-fires`, `threat-snapshot`,
  `incomplete-encounters`, `server-panel`, and `poll`, which bundles several streams in one GET with a cursor each (agents fall back
  to the single routes on a 404).
- Limits: chat 256 KB, encounter 10 MB. 503 when the token is unset. `encounter`, `chat` and `trigger` post to Discord after the
  ack, so an agent never waits on Discord.
- A trigger edit reaches raiders in about 3 min (2 min poll; `_guildTriggersFor` caches the table 60 s).

**Raid-night controls**, set in the tuning editor at https://wolfpack.quest/admin/overlays, live within 60 s, no deploy:
- `flag_shed_<kind>=1` acks and drops a stream. Sheddable: `live_state`, `raid_roster`, `casting`, `threat_snapshot`, `buff_casts`,
  `pvp`, `pvp_assists`, `fun_event`, `trigger_relay`, `ui_layout`, `tells`.
  **Never sheddable** (`_SHED_NEVER`): `encounter`, `chat`, `bosskill`, `lockout`, `historical_chat`.
- `flag_agent_kill=1` stands the whole fleet down (queue kept, overlays keep working locally). `min_agent_ver_num=<major*10000 +
  minor*100 + patch>` stands down older agents. Agents fail open: a missing or bad value has no effect.
- `budget_<kind>_per_min` (`0` = unlimited), `budget_enforce_<kind>=1` (real 429s on a durable kind; default is log only),
  `flag_disable_budgets=1`.
- Beta agents hot-swap from `latest-version?channel=beta` (`AGENT_RELEASE_REF_BETA` or tuning `agent_release_ref_beta`).
- Supabase calls time out at about 10 s and sit behind a circuit breaker (`SUPABASE_REQUEST_TIMEOUT_MS`, `SUPABASE_BREAKER_*`).

## Data policies
- **Historical chat: collect, never display.** Old `/gu` and `/rs` go into `chat_messages` and are never replayed into Discord.
- **Who is a member:** Discord role `Pack Member`+ (through `characters.discord_id`) OR OpenDKP rank `Raid Pack`+. Roster is broader;
  `who_observations` is broadest and only `/whois` uses it. Gap checks start from membership, never from every roster name.
- **Data floor:** `character_data_floor.member_since`, across a character's main and alts. PvP is exempt. Consumers honour both
  `characters.exclude_from_stats` and `exclude_inventory`.
- **Visibility:** every log-derived stat declares `PRIVATE` (owner's `/me`), `ANON` or `GUILD`. `exclude_from_stats` stops the
  character's own agent uploading and hides it on `/me`, the raid review and the quartermaster. It does NOT stop other raiders'
  agents observing it, so never write that excluded characters never contribute or display.
- **Rollups:** per-verb totals exist only where `contributions.has_ability_detail` is set. Re-running the agent over old logs adds
  them; dedup attaches the re-submission.
- **Parse sources:** keep `contributions.raw_parse->source` distinct (`eqlogparser_send_to_eq`, `local_agent_v1`,
  `chat_extracted`). Chat-extracted parses under-count DoTs and credit damage shields to the tank; agent data wins.
- **Lockout and boss-kill relays skip bosses whose expansion is locked.** PvP-event names can match Plane of Tactics bosses.
