# Modernization sweep — 2026-12-11

The guild lead, 2026-12-11: *"do a full sweep and find where other spots of modernization can live"*. "Modernization" here
means the four patterns adopted the same day (DECISIONS §693, §694; agent 4.1.9 and 4.1.10):

1. **One local canonical source** — each kind of live data kept once on the player's PC and shared by every overlay.
2. **Fresh, change-driven data** — send on change with a throttle, not on coarse buckets or long heartbeats.
3. **Local first, raid fills in** — the player's own Zeal data leads; the bot's raid data fills gaps, same zone only.
4. **One copy of each rule** — no duplicated logic that can drift.

Four read-only sweeps (Mimic overlays, agent, bot, web), then spot checks by the session (marked ✔). Line numbers are
origin/beta for the agent and Mimic, origin/main for the bot, as of 2026-12-11.

## Urgent, outside the batches

- **✔ The threat-snapshot sweep is stuck at a hand-set watermark.** `bot_kv archive_watermark_threat_snapshots` was written
  by hand on 2026-10-31 with `through: 2026-10-24` and has not moved since. The sweep runs nightly
  (`threat_sweep_status` "done", 2026-12-11) but can only delete up to that date, so `encounter_threat_snapshots` holds
  48 days (oldest 2026-10-24) under a 30-day policy: **1,192 MB of a 3,986 MB database**. Fix: the Tower archive merge
  writes the watermark itself after each verified merge (or a session re-verifies and advances it by hand). Needs the
  archive box, so a local session or the guild lead. `index.js` ~3433-3525.

## Batch 1 — fresh data (small, raid-night accuracy) — recommended first

| Item | Where | Change |
|---|---|---|
| ✔ Own HP uploaded in 5-point steps | agent `selfHpBucket` ~65697 | same due rule as target HP (4.1.9): ≥2 points, ≥2 s apart, any change under 20%, quick flush |
| ✔ Own mana in 10-point steps | agent `selfManaBucket` ~65689 | same rule |
| Pet HP on the 45 s heartbeat only | agent ~65676 | due rule, ≥5 points / ≥3 s while a pet exists (charm-break risk) |
| Extended Target takes a median of mixed-age reports | bot `clusterByHp` ~16018-16028 (+3 copies) | carry each report's age; newest wins, drop reports >~5 s old when a fresher one exists; behind a tuning flag; one shared `median()` |
| Online window doubles as the HP window | bot `EXT_ONLINE_MS` 60 s ~14970 | 60 s for presence only; ~10 s for HP/target voting |

## Batch 2 — one copy of each rule (small)

- **✔ Health colours disagree**: >50/>25 (`me.html:464`, `charm.html:559`), >50/>20 (`charm.html:837`, `mobinfo`, `pets`),
  ≥60/≥30 (`extarget.html:372`, `parts.js`); web >50/>25. One `hpTier()` shared by the overlays and web, with a drift test
  like the class-colour one.
- `esc()` copied 14 times in Mimic, some not escaping `'` (check each attribute use; fix those first).
- `smoothAnchor` ×3 (extarget, triggers, zealhealth); `itemPaste`/`itemPqdi` ×2 (chat, mobinfo); age/duration formatters
  ×8; Eastern-time formatters ~12 in web plus ~8 in the agent (`web/lib/timezone.ts` exists; use it).
- Five mob-name normalisers in the agent (`_normMobName`, `_normMobNameAgent`, `_mapNormName`, `_enrageMobKey`,
  `_mobNorm`) that disagree on articles, `#`/`_` and corpse suffixes: one `mobNormKey()`, migrated store by store.
- Raid window defined in `web/lib/guildSettings.ts`, `utils/raidNight.js`, `utils/timezone.js`, and a deploy-freeze
  variant in `web/lib/consoleHealth.ts`; Mimic `main.js` ~7882 repeats the PoP lock date.
- Mesh packing kept "in step" by hand between `web/lib/zoneMesh.ts` and the agent: add a byte-parity test.

## Batch 3 — one feed for the overlays (medium)

- About 14 overlays each poll the agent's full `/api/state` on their own timer (melody 150 ms; charm, pets, mobinfo, who
  500 ms; …). One push (IPC/SSE from main.js) or slim per-overlay endpoints with a version check, as the Map already does.
- Several overlays rewrite whole HTML each poll without a byte-stable guard (mobinfo, tank, charm, who, overlay, melody);
  100 ms loops (me, tank, zealhealth, chchain) should be `requestAnimationFrame` and pause when hidden.

## Batch 4 — one mob record (large, incremental)

- The agent keeps ~15 per-mob maps (mob ticks ×2, buff landings, pet buff landings, slows ×2, hit types, NPC mana, con,
  enrage, tracks, target moves, target buffs/casts, and the new `_mobMems`). Grow §694's list into the one record, id-keyed
  stores first; one death/zone eviction instead of the hand fan-out.
- Move the Map onto `/api/mobs` (its remembered-mobs copy stays until then; a test keeps the constants equal).
- Local first: `target-casts`, `target-buffs`, `character-live-state` (when the tank is a local character) answered from
  the agent, bot only for other raiders' data. One `_botGetCached(path, ttl)` helper for the 7 hand-rolled proxies.

## Batch 5 — bot and web hygiene (small each)

- Bot: `raid_roster` reads memory-first (`_fetchFreshRosterRows` ~14397, ~9756, ~22445) via `liveMemory.rosterRowsSince`;
  swap `delete require.cache` for `readJsonFresh` on repeating paths first (`index.js` ~602, ~703; `commands/timers.js`,
  `board.js`, `kill.js`, `parse.js`, `raidnight.js`).
- Web: one `React.cache` session-user helper (188 `getUser()` calls); start `raid/page.tsx`'s second spell lookup early;
  a 2-5 s cache header on `/api/spectator/positions`.
- Larger, already planned: the Discord-as-truth estate (roster, hate, parses thread) per
  `docs/ARCHITECT-REBUILD-2026-08-16.md` Part II.

## Design debt (long tail)

1,224 `text-[Npx]` and 1,288 raw hex values in web (155 files with a hex); worst live pages: `raid/RaidView.tsx`
(66 / 18), `buffs/BuffGroups.tsx`, `pop/page.tsx`, `pop/guide/GuideRoute.tsx`. Mocks and demo files are excluded by rule.

## Checked and fine

three.js is lazy-loaded (replay and route planner only); no `select=*` on hot bot paths; the agent has no
`require.cache` reloads; threat-snapshot and target-position upload cadences are deliberate.
