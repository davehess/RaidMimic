# AI contributor brief — self-contained (for chat AIs that can't browse the repo)

**How to use this file:** paste this ENTIRE file into a fresh Gemini / ChatGPT /
Claude chat, then send the prompt at the bottom (§7). Everything the AI needs is
here — it does **not** need to browse GitHub or read live files. Its job is to
produce **reviewable draft revisions as text**, which you then send to the
project (§5) to be checked against the real code, hardened, tested and merged.

*Snapshot date: 2026-12-11 (Mimic 3.2.4 stable, 3.3.0 on beta · agent 4.1.0 on
main, 4.1.2 on beta · bot 4.1.37 · web 2.2.62 · Bristlebane 1.0.0). The live work
list is `docs/STATUS.md` plus the open items in the guild lead's private decision record;
the member-facing version is wolfpack.quest/roadmap. The guardrails below are
stable.*

> **Wrong file?** If the assistant CAN read the repo and run commands (Claude
> Code, Gemini Spark, an agentic IDE session), use
> **`docs/GEMINI-SPARK-HELPER.md`** instead — it covers boot order, branch
> routing, the verification gate and the test tiers. This file is only for a
> chat with no repo access.

---

## 1. What the project is

Wolf Pack is a guild platform for the EverQuest emulator **Project Quarm**,
now also productizing as **raidmimic.com** for other guilds. Five main
components in one public monorepo (github.com/davehess/raidmimic):

| Component | Path | Language | Branch |
|---|---|---|---|
| **Bot** — Discord bot + HTTP API for the agents | `index.js` (~27k lines), `commands/` (92 slash commands), `utils/` | Node (CommonJS), discord.js v14 | `main` |
| **Web** — wolfpack.quest | `web/` | Next.js 14 (App Router), TypeScript, Tailwind | `main`; previews on `beta` at b.wolfpack.quest |
| **Agent** — log-parsing engine on each raider's PC | `packages/wolfpack-logsync/index.js` (one ~76k-line file, zero npm deps); its local dashboard is authored in `packages/wolfpack-logsync/dashboard.html` | Node (CommonJS) | `beta` |
| **Mimic** — Electron desktop app that bundles the agent + the overlays | `apps/mimic/` (`main.js`, `preload.js`, one `*.html` per overlay or page) | Electron/Node + browser HTML | `beta` (stable releases are cut from `main`) |
| **Bristlebane** — raid-voice bot, its own Discord app | `apps/bristlebane/` (own lockfile + Dockerfile) | Node 22 | `main` (redeployed by hand) |

Smaller pieces also live under `apps/` (a party relay the agent connects to over
a websocket, and a voice-bot variant); leave them alone unless an item names them.

**Data flow (one direction):** EQ log file + Zeal named pipe → **agent** (player's
PC) → **bot** HTTP API (per-install session token, stored hashed) → **Supabase**
(Postgres) → **web** reads Supabase / **bot** posts Discord. The agent never
talks to Supabase or Discord directly; the web never talks to the bot/agent
directly. Zeal is the client add-on that feeds the pipe: 1.4.6+ puts a **spawn
id** on it (same-named mobs can be told apart), 1.4.8 adds target position, 1.5
adds death events, and the guild's own Zeal builds add more (e.g. your own melee
swings with the hand that swung). Raiders run many Zeal versions, so code must
keep working when a newer field is missing.

**Mimic release channels:** stable (whole fleet), beta, an alpha (the 3.0 line),
a Windows 7 build (follows every beta push, runs an older Electron with a small
Node 16 shim, so do not assume new Node APIs in code that build ships) and an
experimental Linux/Steam Deck build. Every Windows build is code-signed.

## 2. The guardrails — hard constraints (this is the review bar)

Any draft that violates these will be rejected. Treat them as non-negotiable.

**Privacy:**
- Officer chat, tells, group, and custom EQ channels are dropped at BYTE LEVEL
  before parsing, on the user's machine — they never leave it. **Never draft a
  feature that uploads, logs, or transmits private-channel content.** That
  includes "capture every chat line for a few seconds" designs: filter to the
  exact lines you need.
- Every log-derived stat has a visibility scope: PRIVATE (owner only), ANON
  (nameless aggregates), or GUILD (named, signed-in members). New stats must
  declare one.
- Honor opt-out flags `exclude_from_stats` / `exclude_inventory`. Be precise
  about what they mean: they stop the character's OWN uploads and hide it on
  /me, the raid review and the quartermaster — they do NOT erase what other
  raiders' agents observe, and those rows still store and display. Never
  write "excluded characters never contribute or display"; it is false.
- **The repository is public.** Never put a member's name or character name in
  code, comments, docs or commit text — attribute by role ("the guild lead",
  "a member", "an officer"). Worked examples use invented names (Aldenmar,
  Brackwyn, Corvale, Nyssara, Rethlan, Zarrin). **Never write down which
  characters belong to which player.** No addresses, hostnames or anything
  describing a member's own machine or network.
- **No other projects or people outside the guild in the repo** — no
  comparisons with another app, no other server, guild or developer named, no
  partnership talk. Plain references to tools we integrate with (Zeal, GINA,
  EQLogParser, OpenDKP, Discord, the hosting services) are fine.

**Security:**
- Supabase Row-Level Security tiers: public `eqemu_*` catalog is anon-readable;
  guild data is authenticated-only; encrypted bid columns are service-role-only.
  The bot uses the service-role key and bypasses RLS. **Never expose the
  service-role key or any secret to the browser, web bundle, or agent
  dashboard.** No secrets hard-coded or committed — everything from env vars.
- New `SECURITY DEFINER` SQL functions must NOT be callable by `anon`.
- Anything a user can type that becomes a regex, a file path or a URL gets a
  guard (length cap, no nested repeats, an allow-list); fail by skipping that one
  thing, never by crashing.

**Correctness:**
- **Game mechanics come from the server's own scripts and database, never from
  guides.** Timers, windows, radii, emote text and NPC facts are read from the
  Quarm quest scripts and the server's tables (spells, NPCs, spawns). A guide is
  a lead to verify; say so when a number in your draft comes only from a guide.
- **Minimal diff** — change only what the item needs; never refactor unrelated
  code. The two monoliths (`index.js`, the agent file) mean "few lines" ≠ "safe";
  reaching into unrelated behavior is the main hazard.
- **Fail open** — on missing/unknown data or a service being down, degrade to
  safe/default behavior; never crash or hide data.
- **Never deduplicate a `per_observer` data stream** (live-state, threat,
  casting, target-casts, encounter) — every observer's view is a distinct fact.
- **Never present a conclusion the data cannot support.** If records stop short
  (a character with no agent, a fight nobody uploaded), say what is not known
  instead of filling the gap.

**Screens people read mid-fight:**
- **UI changes come as options.** A change to how something looks is proposed
  as two genuinely different designs (not one design in two colours), each
  previewed on the beta site or beta Mimic, and the guild lead picks one. Say
  which you would pick and why; never assume yours is the one that ships.
  Obvious fixes (a wrong number, a bug) need no options.
- **Colour means something.** Red = danger/death, green = healthy/ready,
  orange/amber = warning, blue = mana/casting, gold = rolls/XP/partial, purple
  = rare/mez/procs. An overlay is read at a glance over a moving game: density
  beats whitespace, and motion is a cost.
- **Type:** overlays are monospace. The website uses sans text with tabular
  numbers, and every web colour, size and spacing comes from
  `web/app/tokens.css` (no new hex values, nothing under 11 px, grey text at
  WCAG AA contrast).
- **Every Mimic overlay has the same chrome:** ✕ hide (top-right), ✥ move
  (top-left) with a right-click menu, and a hover handshake on every clickable
  control — locked overlays are click-through, so a control without it passes
  the click to EverQuest. Nine overlays also have a **mini mode** (a small
  version drawn when `body.wp-mini` is on: HUD, Tank, Target Info, CH chain,
  Charm, Extended target, Pets, PoP raid, Buff queue); most of the others fold
  to their title row. A change to one with a mini says what it does in mini.
- **Every web page unfurls with its own name.** A new page exports a title and
  a one-sentence description AND gets an entry in `web/lib/pageMeta.ts` (that
  is what Discord's link preview reads). A new page ships live marked [beta].

**Agent dashboard caveat:** the dashboard is authored in
`packages/wolfpack-logsync/dashboard.html` and folded into the agent file by
`npm run sync:dashboard`; `npm run check:dashboard` fails the build on drift.
Draft changes against `dashboard.html`. Sections must stay byte-stable across
polls (volatile numbers live in their own small placeholder), or the page
flickers every two seconds.

**Timing:** raids are Sun/Wed/Thu from 8:30 PM to 11:30 PM Eastern (plans run
to 12:30 AM). Nothing reaches `main` from 7:30 PM to 12:30 AM Eastern on raid
nights; a bot or web draft should not depend on shipping inside that window.

## 3. How things currently work (enough to draft correctly)

- **Parses:** each raider's agent uploads its own view of a fight; the bot merges
  max-damage-per-player into one encounter (`find_or_create_encounter` dedups by
  npc + ±30-min window). The website `/parses/[id]` page renders the merged view.
  Being "at" a fight means being in the raid, not doing damage.
- **Web pages** are React server components reading Supabase via a
  service-role client server-side (`supabaseAdmin()`); pure logic lives in
  `web/lib/*.ts` (importable, unit-tested).
- **Overlays** (Mimic `*.html`) poll the local agent (`/api/state`,
  `/api/tank-state`, `/api/me`, `/api/map-state`, the Command Center feed, …)
  every 1–2 s and render. They're LOCAL — they read the player's own agent, not
  Supabase. Themes (including three colour-blind ones) are one CSS filter over
  every overlay.
- **The HUD** (`apps/mimic/me.html`) is the player's own panel — a ring round
  the screen centre, or a Box — fed by the agent's `/api/me`. The **Command
  Center** (`apps/mimic/command.html`) is the raid-wide card stack (boss
  debuffs, AE rampage range, defensives, spread-out groups). The **Map**
  (`apps/mimic/map.html`) draws the zone, raiders and rings around the target.
- **Triggers/callouts** run in the agent: compiled patterns + Zeal gauge
  conditions → text/timer/TTS. Patterns match the RAW log line, which starts
  with a timestamp. Rehearsal-flagged paths never upload.
- **Officer knobs** live in one guild settings map ("overlay tuning") that the
  agents poll; a new per-guild setting usually belongs there, read fail-open.
- **Supabase is on a paid plan with no request quota.** Writes are cheap;
  reads cost egress and the database only grows, so prefer narrow selects and
  cached reads, and say what a new table keeps and for how long.
- **Tests:** vitest (over a thousand test files). `web/lib/*` and `utils/*` are
  imported directly; logic inside the monoliths is tested by "source-slicing"
  the real function out of the shipped file and running it. Prefer testing
  behaviour over matching source text; a test that matches text must strip
  comments first (a comment can make it pass on its own). New logic needs a
  test, and a new test is checked by breaking the code on purpose and watching
  it fail.
- **Review before shipping:** bigger changes pass independent review trials
  (does it run; raid night; bad input; the record — server scripts and data;
  the player — wording and screenshots; the way back — rollback). Your draft is
  easier to accept when it already answers those.

## 4. Your output format (per item you pick)

For EACH item you draft, produce exactly this, in plain text/markdown — one item
per message, so each fits the 4,000-character feedback box (§5):

1. **Item** — which queue item (name/number).
2. **Understanding** — what the issue/feature actually is, in 2–3 sentences.
3. **How it works today** — the current behavior/code path you're changing
   (state your assumptions explicitly, since you can't see the code).
4. **Proposed change** — the fix, as concretely as you can: which file(s), which
   function(s), pseudocode or actual code blocks. Keep the diff minimal. For a
   UI change, two options (§2).
5. **Guardrail check** — confirm it respects privacy, security, minimal-diff,
   fail-open (§2). Flag anything you're unsure about.
6. **Confidence + why** — high/medium/low and the reason. Call out assumptions a
   reviewer must verify against the real code.
7. **Test idea** — how you'd prove it works, and how you'd break the code to
   prove the test can fail.

## 5. What you CANNOT do (and how a draft gets in)

- You can't run the code, see live data, or open a pull request. Your output is a
  **draft**. The person who asked you sends it in — one item per post at
  **wolfpack.quest/feedback** (signed in; 4,000 characters per post), or in
  **#feedback** on Discord — and a Claude Code session working in the real repo
  verifies your assumptions against the code, hardens it, adds tests, and
  merges it to the right branch (bot/web → `main`, agent/Mimic → `beta`).
- So: **be honest about assumptions**, prefer well-specified items over
  speculative ones, and don't invent file paths/function names you're unsure of —
  describe the change at a level the reviewer can map onto the real code.

## 6. Menu of good async items (snapshot 2026-12-11, Mimic 3.3.0 beta — pick from these or ask for the live list)

These are self-contained and reviewable without officer-only data or a live
raid. The reviewer checks every assumption against the code, so say plainly
what you are assuming.
<!-- menu refreshed 2026-12-11: removed shipped items (countdown mute silences its
     warning; Zeal/UI zip guard; gzip of the three heavy routes) and the moot
     pet Death Touch line; added items from the decision record + STATUS.md -->

**Mimic and agent drafts (destination `beta`):**
- **#210 — A CH heal that was interrupted turns blue again.** In the full CH
  chain overlay, a healer's row goes red for 4 s after an interrupt, then back
  to a blue "casting" bar for the rest of the 10 s cast, as if a heal were
  still coming. The compact version already follows the right rule. Draft:
  once a cast is interrupted, it never counts as casting again (a NEW cast
  afterwards is fine). *(`apps/mimic/chchain.html`, `beta`. Quick.)*
- **#209 — Pet mini: the haste percentage.** The mini Pet overlay shows the
  pet's haste buff by NAME, but the guild voted for its PERCENT. Draft: a
  small name → haste-% table in the page, next to the existing list of pet
  haste buffs; the reviewer pulls the numbers from the spell catalog.
  *(`apps/mimic/pets.html`, `beta`. Quick.)*
- **#209 — Target Info mini: a ROOT timer row.** The mini Target Info shows
  health and a draining SLOW row but no ROOT row. The agent already flags root
  spells on the target for the full card's ROOTED chip. Draft: reuse that flag
  in the mini — a blue ROOT row that drains like SLOW and vanishes when no
  root is up. *(`apps/mimic/mobinfo.html`, maybe a small agent change, `beta`.
  Quick to medium.)*
- **Guard trigger patterns against runaway matching.** A guild or personal
  trigger pattern is compiled with no limit, so a pasted pattern with nested
  repeats can freeze the agent's log reader. Draft a guard: cap the pattern
  length, reject a nested repeat such as `(a+)+` or `(.*)*`, and skip just that
  trigger with a note on the dashboard, never crashing. *(Agent trigger
  compile, `beta`. Medium.)*
- **Warn before levitate or run speed ends.** Zeal reports each buff's
  remaining ticks. The guild wants a callout shortly before Levitate or a
  run-speed buff drops. Draft: the rule (which buffs, how many ticks before
  the end, once per buff) and how the agent reads the tick count; state
  whether you assume the tick count is exposed on every buff. *(Agent,
  `beta`. Medium.)*
- **A refused charm should clear the staged charm.** When a charm fails with
  "Your target is too high of a level for your charm spell.", the engine does
  not read that line. A resist line usually follows, but if none does the
  expected charm stays staged ~12 s and the next pet event could start a
  charm timer that never happened. Draft: clear the staged charm on the
  too-high line itself. *(Agent charm pipeline, `beta`. Quick.)*
- **#144 — Health read from the wrong gauge, at the source.** Mimic works out
  which of Zeal's numbers is the player's own HP, and a weight reading (like
  130/180) can be mistaken for health. Displays ignore any pool under 500;
  the source does not. Draft: a candidate must look like a real HP pool (max
  at least 500, a clear margin between candidates), with a test.
  *(`apps/mimic/main.js` self-HP detection, `beta`. Quick.)*
- **A scale change can shrink the ring HUD to a speck.** The ring HUD window is
  grown to at least 240×240 when it is created, but a live scale change can
  still shrink it to the general overlay floor. Draft: apply the same square
  ring floor in the scale path for the HUD only (the Box style is unaffected),
  with a test. *(`apps/mimic/main.js`, `beta`. Quick.)*
- **The dashboard's raid-window text is wrong.** The agent dashboard says raids
  run "8 pm to midnight". They start at 8:30 PM and end at 11:30 PM Eastern, and
  other guilds use the app too. Draft guild-neutral wording ("your guild's raid
  window") for those strings. *(`packages/wolfpack-logsync/dashboard.html`,
  `beta`. Quick.)*
- **A PoP raid card that disagrees with its quest script.** One Mimic raid card
  gives a 14-minute clock and "ported to PoK" on a fail; the zone's script says
  15 minutes, a 20-minute retry and no port. Draft the corrected card text and
  its checkbox label, and say the reviewer must confirm the numbers against
  the script. *(`apps/mimic/pop-raids.js`, the Coirnav card, `beta`. Quick.)*
- **Say what a pasted parse is.** The DPS meter's copy-to-/rs line should end
  in "| local" (this client's view) or "| merged" (the raid's merged view),
  but only once the bot's chat parser is shown to accept the extra token
  without misreading the line. Draft both halves: the suffix in Mimic and the
  parser check (plus fix if needed) in the bot. *(`apps/mimic/overlay.html`
  on `beta` + bot `utils/parseEqLog.js` on `main`. Medium.)*
- **#211 — More skills on the HUD, one class per draft.** The HUD tracks key
  cooldowns for Monk, Warrior, Paladin and Shadow Knight, and disciplines for
  Rogue, Ranger, Bard and Beastlord. Casters have none. Draft one class you
  play: the skill, how its use shows in the log, and its reuse time on this
  server (the reviewer checks the server source). *(Agent per-class cooldown
  table + the HUD, `beta`. Medium.)*
- **Name the fight after the right boss.** When a boss fight includes many
  adds, the agent names the fight after the most-damaged target, so a god
  fight can be filed under one of its adds. Proposed rule: name it after a
  known named boss that took at least 25% of the fight window's damage. Draft
  the rule and its edge cases (two bosses, a boss that dies early). The guild
  lead has not said go yet, so mark it a proposal. *(Agent fight naming,
  `beta`. Medium.)*
- **Mob tick phases: collect first.** Every NPC ticks on its own 6 s timer from
  its spawn, and idle mobs re-phase together when a zone wakes. The agent
  learns phases from DoT and charm lines, keyed by name, in memory only.
  Draft the collection step only: tag each learned phase with spawn id and
  zone, and record when a zone copy is first seen, so a later change can test
  whether idle mobs share the wake phase. No display change. *(Agent tick
  learner, `beta`. Medium.)*

**Bot drafts (destination `main`; nothing that restarts the bot in a raid window):**
- **Lift the 60-row cap on live damage.** The live-damage route is compressed
  now but still returns only the top 60 players. Draft a higher bound (say 120)
  and a test that the response stays small; state which overlay reads it.
  *(Bot `index.js`, `main`. Quick.)*
- **Delete raw threat data 30 days after the fight's graph is saved.** The
  nightly sweep waits on an archive marker, so raw threat snapshots (the
  largest table) pile up. Picked rule: delete a fight's raw threat rows 30 days
  after its summary graph is stored, archived or not. Draft the sweep in small
  batches with a time limit and the index it needs. *(Bot `index.js` + an index
  migration, `main`. Medium.)*
- **#191 — One archive entry per fight.** The parse archive thread sometimes
  gets near-identical entries seconds apart from different uploaders.
  Collapse them, carefully, because the bot rebuilds its history from that
  thread on restart. *(Bot `index.js`, `main`. Medium.)*
- **Tag guest-raid roster rows.** Guest raids are stored as the guild's own,
  skewing attendance and stats. The pick: tag the rows and keep them out of
  the guild's numbers. Draft the tag and the filter wherever the numbers are
  computed. *(Bot + a migration, `main`. Medium.)*

**Web drafts (destination `main`; a new page ships live marked [beta]):**
- **#199 phase one — richer fight pages.** The fight page has a
  damage-over-time chart; add melee / DoT / spell mix bars and a per-ability
  breakdown per player, from the per-ability rollups the database already
  stores (only for uploads that carry them). *(`web/app/parses/[id]/`,
  `main`. Medium.)*
- **#54 — Named-mob kill counts on /me.** On the member's own page, how many
  of each named mob each of their characters has killed, with a search and a
  timeframe filter. PRIVATE scope; honor the opt-out flags. *(`web/app/me/`
  plus a query or database function, `main`. Medium.)*
- **PoP guide lines that disagree with the scripts.** A check of the Planes of
  Power guide against the quest scripts listed lines still to fix (trial names,
  a symbol window, mini-boss order, kill counts that are not timers, some HP
  figures). Draft a table of current text vs proposed text, one line per row,
  each marked "verify against the script". *(`web/lib/popGuide.ts`,
  `web/lib/popEvents.ts`, `main`. Medium.)*

**Not code — a log line or an observation unblocks these:**
- From the next Emperor pull: did the **tank-buster** countdown fire once or
  twice per cast? Two detection paths exist and must not both speak.
- The exact "thread of time" **slow-mode ON** line from Druzzil, verbatim.
  The agent reads any such line as on/off but the ON text is not pinned.

For any other item, ask the human to paste the relevant entry from
`docs/STATUS.md`, or pick one from wolfpack.quest/roadmap ("What's next").

## 7. The prompt to send (after pasting this file)

> You are drafting revisions for the Wolf Pack Project-Quarm platform described
> above. You cannot browse the repo or run code — work only from this brief.
> Review the guardrails (§2) and the "how things work" notes (§3) as binding.
> Pick up to THREE items from the menu (§6) that you're most confident you can
> draft a real revision for. For each, produce the §4 output format exactly, one
> item per message. Do NOT try to implement or open a PR — produce clean drafts
> a reviewer can verify and harden. Then, in at most three sentences total, tell
> me your overall understanding of what these items share, what your drafts
> change about the present behavior, and why you're confident. Be explicit about
> every assumption a reviewer must check against the real code.
