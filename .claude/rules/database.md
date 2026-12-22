---
paths:
  - "supabase/**"
  - "scripts/*sync*"
  - "utils/supabase.js"
  - "utils/liveMemory.js"
---

# Database rules

Read this before querying or changing Supabase, including through the MCP tools (which do not trigger this file).

## Migrations
- File: `supabase/migrations/YYYYMMDDHHMMSS_description.sql`, idempotent (`IF NOT EXISTS`).
- **Nothing applies them automatically.** Apply through the Supabase MCP `apply_migration` AND commit the identical file. The
  recorded version is the apply time, not the file name.
- **Warn before any approval prompt.** In the same turn: a chat line saying what is about to ask and what it changes, then a
  `PushNotification` ("Supabase approval coming in 1 min: <migration>"), then the call. "Mobile push requested" is not
  "delivered": say it was requested.
- Split the migration: create / alter / comment / grant go through `apply_migration`. Anything with `DELETE`, `DROP` or
  `TRUNCATE`, or a function containing them, goes to the guild lead as a SQL Editor paste (link the committed file), unless they
  are known to be at the desktop app. Supabase's own confirmation box for those does not show on mobile or in a cloud session.
- All six Tribunal trials sit on a database change.

## Cost
Supabase is **Pro**, Railway is paid. No plan has a per-request quota, so never design around a call budget. Metered: database size
(8 GB included, then $0.125/GB/mo), egress (250 GB/mo, then $0.09/GB), storage (100 GB), compute.
- **Writes are nearly free; reads cost egress.** Tighten poll cadence, wide `select`s and un-cached refreshes first.
- **Database size only grows.** That is why `buff_casts` keeps 7 days and `encounter_threat_snapshots` 30. The threat table is the
  largest. Measure size live, never quote it from a doc; the trend goes in `docs/COSTS.md` §3a.
- Spend Cap and actual egress are visible only in the dashboard. Do not quote an egress number. With the cap on, going over means
  restrictions, not charges.
- Retention is a hosting-bill choice and ours is a paid default: say which numbers are ours. Free-vs-paid split:
  `docs/DESIGN-selfhost-wizard.md` §2a.

## Tables
- **Tier 1, `eqemu_*` mirrors:** game catalog, weekly via `sync-quarm.yml`. Read `docs/eqemu-catalog-cheatsheet.md` before querying
  them or touching gear, spells or inventory pages. `eqemu_npc_types.zone_short` is always NULL: get a mob's zone from
  `spawnentry → spawn2`. The weekly sync does not overwrite the item columns the dump omits (haste, regen, mana regen, damage
  shield, attack), which were backfilled from the local server.
- **Tier 2, guild data we write:** `characters`, `bosses_local`, `raid_nights`, `encounters`, `encounter_players`, `contributions`,
  `encounter_combat_rollup`, `loot_drops`, `wishlists` (encrypted), `chat_messages`, `who_observations`, `character_live_state`,
  `buff_casts`, `raid_roster`, `guild_triggers`, `fun_events`, `wolfpack_members`, `wolfpack_roles`, `audit_log`, tells, PvP.
- **Views:** `eqemu_npc_drops`, `item_with_proc`, `character_data_floor`, `character_rollup_coverage`, `who_directory`.

## Behaviour to know
- PostgREST `resolution=ignore-duplicates` without `on_conflict` covers the PRIMARY KEY only. Use `insertIgnoreDuplicates` (the
  `insert_ignore_duplicates` RPC).
- `find_or_create_encounter(p_guild_id, p_npc_id, p_started_at, p_duration, p_window_min)` dedups, then splits sequential kills
  (damage ≥ 0.9 × catalog HP and a start past the matched fight's window), but only when the matched encounter is a confirmed kill
  (`ended_at` set): a reset that heals the mob stays one fight. It does not set `encounters.zone_short` on insert.
  `merge_encounter_players(p_encounter_id)` keeps the max damage per player across submitters.
- RLS: Tier 1 readable by `anon` and `authenticated`; guild tables `authenticated` only; encrypted bid columns service role only.
  The bot uses `service_role` and bypasses RLS.
