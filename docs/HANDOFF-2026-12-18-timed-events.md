# Handoff — timed raid events, 2026-12-18 (DECISIONS §734)

The guild lead: *"yes the countdown should be on, and it should go on the boards as well. /live is going to need this data
and should be fed from the bot and these timed events should have their own spots on the database along with spawn timers."*

## Where it stands

| Piece | Branch | Commit | State |
|---|---|---|---|
| Agent 4.1.42: Command Center countdown to the next Plane of Time phase; posts `phase_open` / `instance_clock` | `claude/timed-events-agent` (off `beta`) | `bc75b577` | Tests green (time-phase-countdown, encounter-clocks, time-trials, agent-notes, dashboard-embed). **Not on beta yet.** |
| Bot 4.1.59: `POST /api/agent/timed-events`, `utils/raidTimedEvents.js`, table `raid_timed_events` | `claude/timed-events-bot` (off `main`) | `ce43fb32` | Full suite was green before the trial fixes; `test/raid-timed-events.test.js` 18/18 after. **Migration `20261218200000` not applied; not on main.** |
| Boards and https://wolfpack.quest/live readers | — | — | Not started. Beta first (both pages exist). |

## Facts (server script, `SecretsOTheP/quests` @ b4b932f, `potimeb/223077.lua`)
- The gods speak one line every 3 s (`:1275`); the phase starts on the speech's last line (`DIALOG_START_STOPS` `:79`).
  Seconds from the first line to the phase opening: phase 2 = 39, 3 = 30, 4 = 12, 5 = 18, 6 = 15.
- The saved-progress checkpoint path has no speech (opens at once).
- The fail timer (`failTime`) closes the instance through Phase 3; from Phase 4 it **renews** the phase
  (`RenewLatePhase` `:760-783`, `:1127-1130`). So the event is `instance_clock`, and readers label it by phase.

## Tribunal on the bot + migration (all six owed: database change)
- Execution, Flame, Hanging: not guilty.
- Lashing: guilty (a `phase_open` 12 h out could pin the board) → answered: `phase_open` more than 2 min out is dropped;
  `seen_at` future slack 2 min. Test pins it; mutation checked.
- Stoning: guilty (Phase 4+ "close" is a renewal) → answered: renamed `instance_clock`, labelled by phase.
- Torture: nothing to judge on the bot (no visible surface).
- **Still owed:** a re-check of Lashing and Stoning against `ce43fb32`.

## Next steps, in order
1. Re-run the Lashing and Stoning trials on `ce43fb32`.
2. Apply the migration (additive only: create table / indexes / RLS / comment). Warn the guild lead first and request a push
   notification (CLAUDE.md, Migrations).
3. Merge `claude/timed-events-bot` to `main` outside the raid freeze (Sun/Wed/Thu 19:30–00:30 ET); check `/health` shows 4.1.59.
4. Push `claude/timed-events-agent` to `beta` (rebase on `origin/beta` first).
5. Build the readers: a bot GET (or a web read of `raid_timed_events`) for https://b.wolfpack.quest/boards and
   https://b.wolfpack.quest/live; `snapshot()` reads memory only, so add a `load(guildId)` for a reader after a restart.
6. Execution trial notes to pick up: no test covers a failed guild load followed by a flush, and none covers `MAX_ROWS`.
