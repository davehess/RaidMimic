# Session handoff — 2026-12-17 → 2026-12-18 (cloud session)

For the next session: how the guild lead works, what shipped, what is open and where each open thread lives. Read
`CLAUDE.md` first (it wins); then this; then `docs/HANDOFF-2026-12-18-timed-events.md` for the one feature in flight.
Private material (the bench's session tokens, anything naming a member) is NOT here; see "Private" at the end.

## 1. Interaction style (what the guild lead expects, learned the hard way)
- **Reply shape:** TLDR (1-2 lines), Details (short bullets), numbered To-do with who does each step. Always a recommendation.
- **No glazing, stress-test first.** Lead with what is wrong or missing; agree only with a reason. Direct and short.
- **Every page mentioned carries its full link** (`https://wolfpack.quest/...`, `https://b.wolfpack.quest/...`,
  `https://raidmimic.com/...`), never a bare path.
- **A pick is never a bare "A or B?"**: each option gets a one-line difference, a picture, a tag, and a card on the Decision
  Desk with a `when`. Picks are read back from the Desk's database when the guild lead says "updated".
- **Before any approval prompt** (a Supabase migration, a trust card): say in chat what is coming and request a push
  notification first. Never say a notification was "sent"; say "requested".
- **Workflow tool (multi-agent) only on the guild lead's explicit ask.** This session broke that twice (once used it for the
  Tribunal trials unasked). Use plain Agent calls (Sonnet) for research and first drafts instead.
- **Do not narrate guesses as findings.** When something cannot be checked (no credentials, no render), say so plainly.
- The guild lead is often away; work continues while background agents run, and every finished stretch ends with the
  reply shape above.

## 2. What shipped this session
- **raidmimic.com for outside guilds (DECISIONS §733):** bot 4.1.55 (free `commons` plan uploads parses, 9-day sweep in
  dry-run), 4.1.56 (a hub upload no longer touches the shared charm-pet map), 4.1.57 (spell catalog open to every hub
  session), 4.1.58 (buff landings for hub guilds, sealed per guild; Flame found and the session fixed a cache-eviction and
  two uncapped-memo paths). Web 2.2.90 (guild fights pages), 2.2.91 (fixed main's red read-ratchet test from 2.2.90).
- **Test bench:** `scripts/bench/` (seed, run, check, cleanup); a sealed test guild `rig-test` on production with 6 test
  players; first replay merged one Lord of Ire fight from 6 clients. https://raidmimic.com/guilds/rig-test/fights
- **Beta:** Tribunal art (stairs, judges, imp, monk outfits, all 13 races in full sets, arch turned to its wall, release tags
  readable) at https://b.wolfpack.quest/tribunal; PoP loot tables per event with an Upgrade column and wishlist buttons at
  https://b.wolfpack.quest/pop/events?zone=potimeb&v=b (behind sign-in; never rendered signed in by a session).
- **Decisions recorded:** §733 (outside guilds get the whole product; free window 9 days), §734 (timed events).

## 3. Open threads and where they live

| Thread | State | Where | Next |
|---|---|---|---|
| **Timed raid events** (§734) | Bot + agent drafted, tried, two guilty findings fixed; nothing shipped | branches `claude/timed-events-bot` `ce43fb32`, `claude/timed-events-agent` `bc75b577`; `docs/HANDOFF-2026-12-18-timed-events.md` | Re-check Lashing + Stoning; apply migration (warn first); ship; build the boards and /live readers on beta |
| **Free-guild sweep** | Dry-run since bot 4.1.55 (logs `[hub-sweep] … WOULD delete`) | `utils/hubFreeSweep.js`, tuning `flag_hub_free_sweep` | Read one night's log line, then ask the guild lead to arm it |
| **Hub routes still closed** | triggers, trigger relay, chat history, target-casts, live state, raid roster | `utils/mimicLink.js` FREE_ROUTES / PAID_HUB_ROUTES | Triggers next (scoped per guild), then chat history |
| **Bench** | Works; uses one shared charm-pet name across clients | `scripts/bench/run.js` | Give each client its own pet name; re-run with buffs |
| **PoP loot tables `?v=b`** | On beta, unrendered | `web/app/pop/events/LootVariant.tsx`, `web/lib/popLoot.ts` | Guild lead looks signed in; then a Desk card vs the current page, then graduate |
| **Tribunal art** | On beta only | `web/app/tribunal/*`, `web/public/tribunal/`, `scripts/tribunal/`, `docs/tribunal-art/` | Prompt 18 (race attack frames, human druid + magician) in Gemini; graduation to main only on the guild lead's say |
| **Decision Desk** | Card `raidmimic-test-bench` answered (B, 9 days, route A); follow-ups `rig-leader-info`, `rig-server-key`, `rig-first-logs`, `rig-release-gate` open | the Desk artifact (find "Decision Desk" in the artifact list; read it with Artifact read; it is at the 512-file limit, so embed images as base64) | Ask the open follow-ups again when the bench work resumes |
| **Zeal PRs** | 6 ready to post to upstream (the guild lead posts); drop the CHANGELOG hunks first; post the pipe PRs one at a time | fork `davehess/Zeal`, branches `ci/pr-*`; queue notes in brain (`areas/zeal/`) | Guild lead: post. `/pipefile` diagram (hard disk is the headline; never mention distance) in `docs/zeal-assets/pipefile-diagram.{svg,png,html}`; offered for the PR body, unanswered |
| **`/pipefile` measurement** | Owed by the guild lead: a Resource Monitor reading (PF3) | — | Guild lead |
| **V4raidmimic (local session)** | Opened RaidMimic PR #138 (Plane of Time phase 1-2 debrief); asked whether to rewrite commit `3783ad58` on `claude/raid-video-2026-12-16` to drop AI attribution lines (recommended yes); has six Command Center bugs from the raid that this cloud session never saw | https://github.com/davehess/RaidMimic/pull/138 | Get the six bugs into brain or a session; decide who fixes them |
| **Map fix** (older) | adds stay until death; aggro radius | — | Not started |
| **Private briefing + branch inventory** | NOT updated this stretch | claude.ai doc "Wolf Pack — private briefing" | Rewrite Read-aloud, Waiting-on-you, Branch inventory |

## 4. Not committed anywhere but this container
- Session tokens for the bench's 6 test players (`rig-tokens.json`, scratchpad, private). A new session does not need them:
  `scripts/bench/seed.js` mints fresh ones, `scripts/bench/cleanup.js` removes the guild.
- Worktree `wt-bench-web` holds an early copy of the guild fights pages: superseded by main `93063ed3`, discard.
- Worktree `wt-patch` (`claude/office-live`) holds staged changes from the office → Tribunal move: superseded on main and
  beta, discard.
- Everything else from the session is on `main`, `beta` or the two pushed `claude/timed-events-*` branches.
- **Scratchpad backup:** the guild lead's Google Drive, file "RaidMimic cloud session scratchpad (lean) 2026-12-18.tgz"
  (1.5 MB, 603 files: notes, diffs, scripts, prompts, SQL, quest-script copies, commit messages). Left out on purpose: the
  two files holding the test guild's session tokens, images and screenshots, full copies of `index.js`, `node_modules`, and
  public clones (the quests repo, the server source, a repo checkout) that can be fetched again.

## 5. Capability checks for the new session (run these first)
This session lost three abilities partway through. Check them before planning work that needs them:
1. **Your PC:** `list_computer_folders`. Today every folder on Hesstastic-v4 showed "not available" to cloud sessions, so the
   session could not reach the guild lead's PC or Chrome. If a folder shows under `folders`, `request_computer_folder` attaches
   it. If not: update the Claude app on that PC and allow cloud sessions in Settings → Claude Code → Remote Control.
2. **Claude in Chrome:** ToolSearch `select:mcp__claude-in-chrome__tabs_context_mcp`. Absent here all session.
3. **Brain:** ToolSearch `select:mcp__brain__read_file,mcp__brain__write_file`. Failed with 502 here all day.
4. **Messaging the guild lead's local sessions** (`send_message` to V4raidmimic): refused here; the trust card was approved
   but not counted because this session's request log was full. A new session can ask once (the call itself is the
   question; it limits the session to trusted devices for good).
5. **Supabase** (`execute_sql` read-only works; `apply_migration` needs the warning first), **Railway** (`/health` at
   https://wolfpackparse.up.railway.app/health), **GitHub** (`gh api` REST only; no `gh pr`), **Vercel** status via
   `api.github.com/repos/davehess/RaidMimic/commits/<sha>/status`.
6. **Tests:** worktrees need `node_modules`; symlink one that exists (`ln -s <wt>/node_modules node_modules`, and
   `web/node_modules` for web tests).

## Private (not in this repo)
The bench's tokens, the guild lead's own ids, the PC's details and anything naming a member stay out of the repo
(CLAUDE.md). The private briefing is where they go.
