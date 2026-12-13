# Runbook: Mimic Tripwire — grade the threat meter against the test server's own hate lists

**For the local session on the test PC.** The guild lead asked for this to run before Sunday's 8:30 PM ET raid. A Mimic
3.3.0 stable release at about noon ET depends on its grade (DECISIONS §698), so the summary is needed by **mid-morning
Sunday**. You run it; the guild lead and the cloud session read the summary it prints.

## What this is

Raid Mimic's threat meter now keeps one hate list per mob, built from the server's rules. **Mimic Tripwire** checks it
against the real server, with no human in the loop.

- **The test server writes the truth.** A small Lua script, `tripwire_hate.lua`, writes the server's own hate list for
  every engaged NPC once a second, including the melee-range bonus the server adds when it picks whom to hit.
- **Tripwire runs Mimic's own code, separately.** It is the same agent and Zeal pipe reader as Mimic, run as its own
  Node program, `scripts/mimic-tripwire.js`.
  - It reads every client's Zeal pipe and every client's log on this PC, and merges the hate lists in one process.
  - It reads the server's file and shows both side by side in a browser page.
  - Every 3 seconds it writes the comparison to a grading file.
- **It touches nothing else.** There is no installed Mimic involved, no Wolf Pack bot, no sign-in and no upload. It
  writes nothing into the EverQuest folder.
  - A GM `#hatelist` still works as a cross-check, but it is no longer needed.

## Facts about this PC (from your earlier report)

- **Test clients:** `A:\EQ-local`. Its `Logs` folder holds the `eqlog_*.txt` files.
- **Node:** 24 is installed. Tripwire needs Node 20 or later and no `npm install`: it has zero dependencies.
- **Repo:** there is no RaidMimic checkout or Mimic install on this PC. Step 1 makes a fresh checkout in a new folder.
- **Server:** the EQMacEmu test server. You know where it runs and where its folder is. Below, `<server>` is the folder
  that holds `quests\` and `lua_modules\` next to the zone program.

## Rules that hold throughout

- The live Quarm client never points at the local server.
- The GM login stays on the test box. It goes into no file, log, command line or chat.
- The installed Mimic is not involved: the "Mimic closed while EQ-local clients run" rule is untouched.
- Leave the shoot clients and the camera accounts alone unless the guild lead says otherwise.
- Every file this run writes names the test characters. They stay on this PC and never go into a repo. Only the
  graded summary goes back, and it shows players as P1, P2...
- `tripwire_hate.lua` only reads hate lists and appends one file. It changes nothing in the game. Remove it at the end
  (step 7).

## 1. Get the code (a new folder, read-only download)

```
git clone --branch beta --single-branch https://github.com/davehess/RaidMimic.git A:\RaidMimic-tripwire
```

If git is missing, download the `beta` branch zip from GitHub and unpack it to `A:\RaidMimic-tripwire`.

Check that the clone holds these three files:
- `scripts\mimic-tripwire.js`
- `scripts\tripwire\tripwire_hate.lua`
- `scripts\tripwire\grade.js`

## 2. Install the server-side script

1. Make the folder the server writes into. If the server runs on this PC:
   ```
   mkdir A:\mimic-tripwire\server-hate
   ```
   If the server runs on another machine or VM, use a folder on that machine that this PC can read (a share). Or copy
   the file over before grading. Tripwire only needs to read it.
2. Copy `A:\RaidMimic-tripwire\scripts\tripwire\tripwire_hate.lua` into `<server>\lua_modules\`.
3. Edit that copy's `M.OUT_DIR` line to the folder from item 1, with forward slashes:
   `M.OUT_DIR = "A:/mimic-tripwire/server-hate"`.
4. Hook it into `<server>\quests\global\global_player.lua`.
   - **If the file does not exist,** create it with exactly:
     ```lua
     local tripwire = require("tripwire_hate")
     function event_enter_zone(e) tripwire.start(e) end
     function event_timer(e) if tripwire.timer(e) then return end end
     ```
   - **If it exists,** keep everything in it:
     - add the `require` line at the top;
     - call `tripwire.start(e)` first thing in its `event_enter_zone`;
     - put `if tripwire.timer(e) then return end` first in its `event_timer`;
     - add either function if it is missing.
   - **If there is a `global_player.pl` (Perl) instead,** stop and tell the guild lead which file exists. Do not guess
     how the two interact.
5. Reload the scripts: the GM types `#reloadquest`, or restart the zone processes. The timer starts when a character
   enters a zone, so zone each test client once after the reload.
6. **Check it works:** pull one mob with one client. Within 2 seconds,
   `A:\mimic-tripwire\server-hate\tripwire-hate-<YYYY-MM-DD>.jsonl` gets a line naming the mob and that client, with
   `hate`, `damage` and `bonus`. If nothing appears, look in the zone log for a Lua error that names `tripwire_hate`,
   and send that error back.

## 3. Start Tripwire

Run this from `A:\RaidMimic-tripwire`, with the same elevation as the EverQuest clients. A Zeal pipe refuses a reader
with a different elevation.

```
node scripts\mimic-tripwire.js --eq-dir "A:\EQ-local" --server-hate "A:\mimic-tripwire\server-hate" --out "A:\mimic-tripwire"
```

- **First start:** it downloads the spell list once from the public catalog (game data only, no sign-in) and caches it
  in `A:\mimic-tripwire`.
- **Banner:** check that it shows the meter address, the spell count (about 3,900), the logs it found and the
  server-hate file.
- **Meter:** open `http://127.0.0.1:7790/` in a browser and pick **Target**.
- **Status:** open `http://127.0.0.1:7790/api/sim`. Before the first pull it should show:
  - one `pipes` row per running client, connected and with a recent message;
  - one `logs` row per client;
  - `server_hate.lines_read` rising while a mob is engaged.
- **To see another character's view,** add `?me=<character>` to `/api/state`.

Clients need logging on (`/log on`, or `Log=TRUE` in `eqclient.ini`) and Zeal running.

## 4. The pulls

Do one pull per item and note the time of each. While a pull runs, the meter shows the model's number, and next to it
`srv N` (the server's), `+N` (the server's melee-range bonus) and `FD` (feigned on the server).

1. Tank melee only, about 30 seconds.
2. Same, then the tank taunts once.
3. A caster nukes: one normal nuke, one that lands partly resisted, one fully resisted, then one cast that fizzles or is
   interrupted.
4. The "standard hate" spells, one each: a slow, a snare, a mez and a Tash.
5. A DoT left running for at least five ticks.
6. Heals on the tank: a small heal and a Complete Heal, with the tank at level 51 or higher.
7. A bard song on the mob.
8. A pet tanking: the pet holds aggro while its owner stays idle.
9. Feign Death mid-fight, then stand up. Then a rogue Evade.
10. Two adds at once, each tanked by a different character. Each mob must keep its own list.
11. One client zones out mid-fight, then comes back.
12. **Optional:** a Shadow Knight Harm Touch.

If something on the meter looks wrong, note the pull number and what you saw. The grading file has the numbers.

## 5. Grade

```
node scripts\tripwire\grade.js A:\mimic-tripwire\mimic-tripwire-view-<YYYY-MM-DD>.jsonl
```

It prints:
- one line saying how many player-on-mob numbers fell within 5% (or 10 hate) of the server, and how many the model
  missed entirely;
- a table of every mob, player (as P1, P2...), model number, server number, bonus and difference, worst first.

**Send back:** that printed summary, the list of pulls with their times, and anything that looked wrong. The raw files
stay on this PC.

## 6. What the numbers mean (known gaps, expected)

- **The melee-range bonus is not in the model.** The model ranks raw hate. The `+N` column is the bonus, so a meleer
  can hold a mob against a caster with up to about 2,250 more raw hate.
- **Other players' weapon swings are estimates.** Their weapon damage is not in any log. The character Tripwire watches
  counts its own swings exactly when Zeal sends melee records (`PipeMelee=TRUE`).
- **Heals are an expected value.** Each mob notices a heal half the time on the server, so the model adds half.
- **Not modelled yet:**
  - AA and item hate modifiers;
  - a spell's own hate override (Tash and Terror lines);
  - Feign Death's effect on the list;
  - another character zoning.
- **Same-name mobs** share one list on the meter. The server file keeps them apart by `npc_id`.

## 7. Finish and clean up

1. Ctrl+C in Tripwire's window.
2. Remove the hooks from `global_player.lua`. If you created it, delete it. If it already existed, take back out only
   the three things you added.
3. Delete `<server>\lua_modules\tripwire_hate.lua`.
4. Run `#reloadquest`.
5. Keep `A:\mimic-tripwire` until the guild lead says the grade is done. It names test characters, so it never goes
   into a repo.

## If something goes wrong

| Symptom | Likely cause |
|---|---|
| `/api/sim` lists no pipes | Zeal is not running, or Tripwire runs with a different elevation from the clients |
| `logs` is empty | logging is off in the clients, or `--eq-dir` is not the clients' folder |
| `server_hate.lines_read` stays 0 | the hooks did not load (check the zone log), no client zoned after the reload, or `M.OUT_DIR` and `--server-hate` differ |
| A mob shows no `srv` numbers | its server name differs from the log's name; send the mob's name from the server file |
| Every spell shows the same 1200 | expected for crowd control on a big mob: the standard hate is capped at 1200 |
