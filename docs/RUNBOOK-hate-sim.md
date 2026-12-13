# Runbook: grade the per-mob threat meter on the local test server

The threat meter keeps one hate list per mob (`docs/DESIGN-hate-model.md`). This runbook grades it against the server's
own lists on a private EQMacEmu test server, using real Mimic and real clients, with nothing reaching the guild's bot.

## What runs where

| Piece | Job |
|---|---|
| **Test server** (EQMacEmu, local) | the fights; a GM character runs `#hatelist` for the answer key |
| **Game clients**, each with Zeal | the raid: tanks, healers, casters, a pet class |
| **`scripts/hate-sim-bot.js`** | stands in for the guild's bot on `127.0.0.1:8787`: serves the spell list with its hate values, merges the hate lists, and throws away every other upload |
| **One beta Mimic** (3.3.0-beta.20+, agent 4.1.15+), started with `MIMIC_BOT_URL` | reads every client's Zeal pipe and log, keeps the lists, shows the meter; the tray tooltip says **TEST BOT (local)** |

Mimic only accepts a `MIMIC_BOT_URL` on `127.0.0.1` or `localhost`, ending in `/api/agent/encounter`. The setting is read
when Mimic starts and is never saved, so the next normal start is back on the guild's bot. One Mimic watches every
client's log, and each character counts its own hate itself. The `#hatelist` lines land in the GM's own log, which Mimic
already reads: the meter then shows the server's number (`srv`, gold) next to the model's.

## Steps

1. **Quit Mimic** (tray → Quit). It is one instance: a second launch would only bring the first one forward, with no override.
2. **Start the stand-in bot** from a checkout of the repo:
   ```
   node scripts/hate-sim-bot.js --out C:\hate-sim
   ```
   Its first start downloads the spell list once from the public catalog address (game data only, no sign-in) and
   caches it. Every minute it prints a one-line count of the uploads it threw away.
3. **Start Mimic against it**, from a command prompt:
   ```
   set MIMIC_BOT_URL=http://127.0.0.1:8787/api/agent/encounter
   "%LOCALAPPDATA%\Programs\raid-mimic\Raid Mimic.exe"
   ```
   Hover the tray icon and check that it reads **TEST BOT (local)** before any client logs in.
4. **Log in the clients** on the test server, then the GM. Turn on the threat meter overlay and pick **Target**.
5. **Fight.** After each step, have the GM target the mob and run `#hatelist`. Steps worth one pull each:
   - tank melee only, then a taunt;
   - a nuke, a partly resisted nuke and a fully resisted nuke, plus a fizzle;
   - a slow, a snare, a mez and a Tash: the 1200-hate "standard" spells;
   - a DoT running for several ticks;
   - heals on the tank (half of the heal hate, on average, reaches each mob);
   - a bard song (capped at 40);
   - a pet tanking;
   - Feign Death and Evade;
   - two adds at once, to check that each keeps its own list;
   - one client zoning out mid-fight.
6. **Grade.** Each `#hatelist` block is written, with the model's view of the same mob, to
   `logsync.hate-truth.jsonl` next to the agent (the Mimic install's agent folder). The stand-in bot writes the merged
   lists to `C:\hate-sim\hate-sim-merged-<date>.jsonl`. Send both back for scoring.
7. **Finish:** quit Mimic and start it the normal way, then hover the tray icon and check that it no longer says TEST BOT.

## Reading the meter during the test

- **First number:** the model's hate.
- **`srv N`:** the server's hate.
- **`+N`:** the server's melee-range bonus. The model does not add it yet, so a meleer beats a caster with up to about
  2,250 less raw hate.
- **`FD`:** that character is feigned on the server.
- A row with a `srv` number and a model hate of 0 is someone the model missed.

## Rules that still hold

- The live Quarm client never points at the local server.
- The GM login stays on the test box and goes into no file, log or chat.
- Nothing from a test fight goes to the guild's bot. The stand-in bot listens on `127.0.0.1` only, unless it is started
  with `--host`.
