# Runbook: Mimic Tripwire — grade the per-mob threat meter on the local test server

**Mimic Tripwire** (`scripts/mimic-tripwire.js`, on the `beta` branch) runs Mimic's own code — the agent and Mimic's Zeal
pipe reader — as a separate program. It reads every client's Zeal pipe and every client's log on the PC, merges the
per-mob hate lists itself, and shows the threat meter in its own browser page. It never touches the installed Mimic,
its folders or its agent, and it uploads nothing: there is no bot address and no sign-in. The answer key is the
server's own list, which a GM prints with `#hatelist`.

## What runs where

| Piece | Job |
|---|---|
| **Test server** (EQMacEmu, local) | the fights; a GM character runs `#hatelist` for the answer key |
| **Game clients**, each with Zeal | the raid: tanks, healers, casters, a pet class |
| **Mimic Tripwire** | reads all the Zeal pipes and logs read-only, keeps one hate list per mob for every character, and serves the meter at `http://127.0.0.1:7790/` |

The installed Mimic can stay closed. If it does run, the two do not share anything: the pipes and logs are read by
both, and nothing is written into the EverQuest folder or Mimic's folders.

## Steps

1. **Get the code:** a checkout of the repo's `beta` branch (`git pull` on `beta`), with Node 20.
2. **Start Tripwire**, pointing it at the EverQuest folder the test clients run from:
   ```
   node scripts/mimic-tripwire.js --eq-dir "C:\EQ-test" --out C:\mimic-tripwire
   ```
   The first start downloads the spell list once from the public catalog address (game data only, no sign-in) and caches
   it in the `--out` folder. The start-up lines list the logs it found and where the grading files go.
3. **Log in the clients** on the test server, then the GM. Open `http://127.0.0.1:7790/` in a browser and pick
   **Target**. `http://127.0.0.1:7790/api/sim` shows each pipe (character, connected, seconds since the last message)
   and each log it is reading. Every client should be listed before the first pull.
4. **Fight.** After each step, have the GM target the mob and run `#hatelist`. Steps worth one pull each:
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
5. **Grade.** Send back both files:
   - `logsync.hate-truth.jsonl`: each `#hatelist` block next to the model's view of the same mob. Its path is printed at
     start-up.
   - `C:\mimic-tripwire\mimic-tripwire-view-<date>.jsonl`: the merged view every 3 seconds.
6. **Finish:** Ctrl+C in Tripwire's window.

## Reading the meter

- **First number:** the model's hate.
- **`srv N`:** the server's hate.
- **`+N`:** the server's melee-range bonus. The model does not add it yet, so a meleer beats a caster with up to about
  2,250 less raw hate.
- **`FD`:** feigned on the server.
- A row with a `srv` number and a model hate of 0 is someone the model missed.

## Rules that still hold

- The live Quarm client never points at the local server.
- The GM login stays on the test box and goes into no file, log or chat.
- Nothing from a test fight goes to the guild's bot: Tripwire has no bot address and listens on `127.0.0.1` only.
- The grading files name the test characters, so they never go into the public repo.

## Also available

- **The raid-wide path:** `scripts/hate-sim-bot.js` is a local stand-in for the guild's bot. It checks the raid-wide
  path between PCs: a beta Mimic started with `MIMIC_BOT_URL=http://127.0.0.1:8787/api/agent/encounter` talks to it
  instead of the guild.
- Tripwire does not need it: it merges everything in its own process.
