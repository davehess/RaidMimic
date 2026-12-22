# Plane of Time, Phase 3: raid debrief, 2026-12-20

Sunday 2026-12-20, all times ET. **Opened at the Phase 3 checkpoint, cleared all eight waves, reached wave 9 (Avatar of the
Elements and Supernatural Guardian), wiped on a rushed pull, re-set with a clean split, and ran out of clock before the
kill; the zone moved everyone out.** The next Time raid is after New Year, on a fresh cycle.

Each fact is marked with its source: **[lead]** the guild lead's account after the raid; **[cc]** a screenshot of the
Command Center taken during the raid; **[script]** the server's quest scripts, SecretsOTheP/quests at
[`b4b932f`](https://github.com/SecretsOTheP/quests/tree/b4b932f97cc3442739634e205dceadf92262513d/potimeb)
(`potimeb/223077.lua`, `potimeb/encounters/Phase3.lua`, `lua_modules/potime_cycle.lua`). Raiders are named by role only.
**No log has been read for this night yet**: the timings below are the clock's, not the fights'. The log read is requested
(see the end).

## The rules, from the script

- **The checkpoint.** Finishing Phase 2 (Dec 17) saved a Phase 3 checkpoint for the cycle (`223077.lua:946-955`). A visit
  in the same cycle opens straight at Phase 3: `failTime = now + 3601` at the dial, then +1.25 h, so **2 h 15 m** on the
  clock (`:1268-1271`, `:1362-1373`, `GetAdditionalHours`).
- **Through Phase 3 the clock running out ends the attempt** and moves everyone out of the zone; from Phase 4 it only renews
  (`RenewLatePhase`).
- **Waves.** Eight waves of two bosses and eight adds; the next spawns the moment the 10th mob of the current wave dies,
  with no timer (`Phase3.lua:233-240`). All 16 wave bosses stand unattackable along x 1230-1300 from the start and run to
  (1250, 1135) and (1250, 1085) on their wave (`:105-205`). The adds spawn on a 2 x 4 grid 50 apart (`:66-72`).
- **Wave 9** is the Avatar of the Elements (700k HP, slowable, a melee proc of an 1,100 point-blank hit with a snare) and the
  Supernatural Guardian (580k HP, unslowable), at (1563, 1110) and (1492, 1110), 71 apart. Both dead clears the phase
  (`:147-176`, `:236-237`). Their assist range is 100 (server npc data read by a local session, not re-checked here), so
  pulling one brings both.
- **Anti-kite** (`Phase3.lua:260-305`): acts only when more than 4 wave mobs are engaged, the whole wave is engaged and the
  checking mob is at x below 1400 (the doorway into the wave 9 room); it then gives the top hater's hate to every engaged mob
  out of melee and above 95%. Map and pull notes: the Plane of Time plan, Phase 3 card.
- **The cycle** is 6 days 18 hours from the first entry (`potime_cycle.lua:2`). First entry was about 20:40 Thu Dec 17
  (estimated from the first parse; the server prints no start), so **this cycle ends about 14:40 Wed Dec 23**, and the
  checkpoint and the boss lockouts with it.

## What happened

1. **Phase 3 from the checkpoint.** [lead] The 2 h 15 m clock; at 21:51:56 the zone printed "You have one hour left." [cc]
2. **Waves 1 to 8 cleared.** [lead]
3. **Wave 9 pull: wipe.** [lead] A rushed pull. **All the tanks died on the Supernatural Guardian, not the Avatar.**
4. **Re-set: the "dirty clean split" worked.** [lead]
   1. A puller takes aggro on both and runs them around.
   2. A raider who can feign death takes aggro on the one to kill and drags it away to someone with no aggro.
   3. The dragger feigns; that raider picks it up with an aggro spell (a paladin's).
   4. The first puller walks the other back to its spawn, feigns, and it resets.
5. **The clock ran out** before the kill; the zone moved everyone out. [lead] [script: hard fail through Phase 3]

## What the Command Center did

- **The Phase 3 card ran a wave behind.** At 21:52 it read "wave 3/9, 6/10 dead" with the wave 3 pair listed while the
  raid was engaged with Sinrunal Gorgedreal and targeting a Vanquisher of the Faceless, both wave 4. [cc] Four wave 3 deaths
  never reached that Mimic (out of range, no death line). Fixed in agent **4.1.50** (hotfix the same night, beta and main):
  targeting any mob of the current wave confirms the wave (adds by type, the deceiver and dark guardian by level 69 vs 70,
  bosses only once hurt or on their wave's front spot).
- **"The timer showed up but then it didn't stick."** [lead] Each character reads its own log, and the card follows the
  active character; a box that missed the saved-progress line or the last hourly warning had no clock. 4.1.50 borrows the
  newest running clock with a deadline from the PC's other characters.
- **Not confirmed in game:** whether the raid's Mimics took 4.1.50 before the end (an agent update waits while a fight is
  live).
- The clock itself matched the zone: "one hour left" at 21:51:56 showed "59:33 left, ends 10:51". [cc]

## For the next visit (January, a fresh cycle)

- **Phase 1, 2 and 3 in one night**, every boss with loot. Budget from the two nights: about 55 min for Phase 1 (Dec 17,
  second attempt), about 40 min for Phase 2, a little over 2 h for Phase 3: about 4 h against 20:30 to 00:30. The wave 9
  pull has to work first time: plan the dirty clean split with named roles before the night.
- **A failed Phase 1 hour costs the night** (Dec 17's first attempt did).
- Check whether the wave jump and the shared clock held (4.1.50).

## Requested from the local logs

From the V4raidmimic session (brain handoff note, 2026-12-21 entry): the raw-log timestamps for the wave 9 attempts (first
pull, the wipe, the re-set, first pull to clean split, the zone's fail line), and when each wave's last mob died, so the
Phase 3 budget is measured rather than estimated.
