---
paths:
  - "packages/wolfpack-logsync/**"
  - "test/*trigger*"
  - "web/app/admin/triggers/**"
  - "web/lib/triggerPattern.ts"
---

# Agent and trigger rules

One Node file, zero npm dependencies. Tails `eqlog_*_pq.proj.txt` and filters at byte level **before** parsing: officer chat, tells,
group and custom channels never leave the machine (`docs/PRIVACY.md`). Modes: `--watch`, `--since <ISO>`, `--once`, `--dry-run`.
Dashboard on `localhost:7777`.

**Every version bump adds an `AGENT_NOTES` entry** between the `AGENT_NOTES BEGIN` / `END` markers in `index.js`: strict JSON,
version → 1 to 4 plain bullets of at most 200 characters, written for a raider. `test/agent-notes.test.js` enforces it.

## Subsystems
- **Upload queue:** every POST persists to `logsync.queue.json`; 15 s drain, backoff to 10 min, 4xx dropped as permanent. Updates are
  refused while the queue is pending, a backfill runs or a fight is live (`Shift+U` / `?force=1` overrides).
- **Charm:** `_charmTickTracker` follows Zeal gauge slot 16 (1.5 s debounce on land, 10 s grace on re-charm). `CHARM_SPELLS` keeps
  both possessive spellings (logs use a backtick). `_pendingCharmSpell` is staged from BOTH the `parseEvent` cast path and
  `noteSelfCast`. The article filter `/^an?\s+/i` on slot 16 is what tells a charm pet from a summoned one. Use the Charm diagnostic
  card (Triggers tab) before debugging by hand.
- **Buff landings:** `_buffLandingsByTarget` feeds Mob Info, `_petBuffLandings` feeds the Charm and Pet trackers. Both MUST use
  `_assumedCasterLevel()` when the level is unknown, or level-formula spells last 0 ticks. `_captureTargetBuffsOnCharm` moves
  target-keyed debuffs to the owner when charm lands. HoTs and anything under 60 s linger one tick; the rest get the 5 min "fell off"
  cue. Charm spells print no landing line, so `_recordCharmSpellOnTarget` synthesizes one (`is_charm_spell`).
  `resolveSelfCastLanding` matches with `body.endsWith(expected)`; never split on the first space, because NPC names have several.
- **Pets on the meter:** the anti-NPC filters are bypassed only for names proven to be ours (`petLeaders`, `_activeCharms`,
  `_charmTickTracker`). Those rows carry `pet_owner`.
- **Same-name mobs:** Zeal 1.4.6+ sends a spawn id; it is stored as `buff_casts.target_id`. **`0` means no target.** Older clients
  send names only, so key by id when there is one and fall back to name. `/tag` channel messages also carry an id, but a person has to
  tag each mob. Released Zeal does not send pet position; use `pet_loc` when a build does. Background: `docs/zeal-tag-spawn-id-collision.md`.

## Triggers
- Guild set polled from the bot, plus local `personal_triggers.json`. `{s}` compiles to a named capture group.
  `_captureMatchesCharmPet` suppresses fires caused by your own charm pet. Zeal gauge conditions fire without a log line.
- **Patterns match the RAW line**, `[Sun Aug 02 21:10:01 2026] <message>`, with flag `i` and no `m`. Never start one with a bare `^`;
  write it unanchored or anchor as `^\[.+?\]\s+`. Agents 3.5.46+ rewrite a bare `^` (`_rewriteAnchorsForRawLine`); older ones never
  fire. **Do not fix one by deleting the `^`**: `{s}` matches spaces, so the capture gains a leading space and breaks every name
  lookup.
- Take the text from `eqemu_spells.cast_on_you`, `cast_on_other` or `spell_fades`, never from memory. An enabled trigger with an
  invented or wrong pattern looks like coverage.
- `docs/RUNBOOK-dead-triggers.md` predates the anchor rewrite. Re-measure before acting; turning many callouts on at once is a
  raid-noise decision for the guild lead.
- Default to the portable shape: `text_overlay` + `tts`, `timer_duration_sec`, `warning_seconds`, `warning_text`. Use the `voice` action
  with `marks` only for multi-callout sequences. Curse counters live in the bot's `_CURSE_COUNTERS`.

## Dashboard
- **Edit `dashboard.html`, never the `WEB_HTML` literal.** `npm run sync:dashboard` folds it into `index.js`;
  `npm run check:dashboard` fails on drift. `{{WP:expr}}` becomes agent code; `${}` is page content. `command.html` has its own
  stricter scheme (`sync-command-embed.js`) that bans the special characters. Do not merge the two.
- **A section's HTML must be byte-identical between polls when nothing changed**, or it rewrites every 2 s and loses scroll and form
  state. Timestamps, counters and gauges go in their own `wp*` placeholder card with its own render function.
- Every `<details>` is built as `'<details ' + wpKeep('stable|unique|key') + ' …>'`. The dashboard check enforces it.
- Never put `class="name"` on a cell that is not a character name: the click handler opens `/character/<first word>`.
