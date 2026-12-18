# Plane of Time, Phases 1 and 2: raid debrief, 2026-12-17

Thursday 2026-12-17, all times ET. **Phase 1 cleared on the second attempt (22:48:11, 6 min 25 s before the hour ran out);
Phase 2 cleared about 23:44 with about ten minutes to spare** (voice; this client was out of the instance by then, see
[Phase 2](#phase-2-three-lanes-2248-2344)). This is the plan-from document for Phase 3.

Each fact is marked with its source: **[log]** the recording player's EverQuest log; **[zeal]** Zeal death events by spawn
id in the Mimic agent log on the same PC (agent 4.1.38); **[video]** the screen recording; **[voice]** the recording's
audio, transcribed with Whisper; **[script]** the server's quest scripts, SecretsOTheP/quests at `b4b932f`
(`potimeb/223077.lua`, `potimeb/encounters/Phase1*.lua`, `Phase2.lua`). A video or voice reading is a lead; the script is
the truth. Raiders are named by role only. No frames, audio or transcript are in this repo.

## Sources and their limits

- **Log**: 21:09:05 (login) to 23:54 (camp). It prints only what happens near the recording player, a monk who fought
  Water, Air and Fire in Phase 1 and the bottom and top lanes in Phase 2. **Earth, Undead and the middle lane were out of
  range: zero death lines.**
- **Zeal**: the agent logs a death by spawn id only for a mob that carried one of our debuff timers, so it is a partial
  list, but it is the only source for some kills (below).
- **Video**: one file, 22:09:32 to 23:48:14 (98.7 min, 1440p). It starts **after** the Water trial of attempt 2; it
  does not cover attempt 1. Read as one frame every 10 s with a contact sheet per minute, plus full-resolution crops of the
  Command Center at 30 moments.
- **Voice**: the audio track carries the recording player's side of voice comms (22 min of speech in 99). It is not the
  whole raid's channel.

## The rules, from the script

- **Phase 1 = five trial rooms, one hour.** The hour starts 45 s after the instance opens (`223077.lua` `phase1` timer,
  `SetupPhaseOne`: `failTime = now + 3601`). A trial starts 44 s after the first raider stands in its room
  (`TryStartTrials`). Each success prints the wall line `Ethereal mists gather at the far wall, causing it fade in and out
  of focus.` (`SetTrialCompleted`). All five → the gods' dialogue (`EMOTE_STRINGS` 5–18, ending `With a sudden jolt the wall
  comes into crystal clear focus.`) → Phase 2 with **one additional hour** added to what is left.
- **Success counts** (kills, `DeathComplete` in each script): Fire **16**, Undead **14**, Air **9**, Water **at least 7 with
  nothing left alive**, Earth **every spawn** (3 rubble, 2–4 assassins per rubble, then the boss after the 6th assassin).
- **A boss already killed this cycle spawns as `Shadow of <name>`** (`SHADOW_NAME`, no loot). Tonight that applied to Earth
  (Shadow of Terlok) and, in attempt 2, Water (Shadow of Anar), because both bosses died in attempt 1.
- **Phase 2 = three lanes** (`Phase2.lua`): top (Earth/Air side, 20 mobs incl. Earthen Overseer and Windshapen Warlord of
  Air), middle (undead waves then Ralthos Enrok and his summoned guardians, 14), bottom (Water/Fire side, 20 incl. War
  Shapen Emissary and Gutripping War Beast). Each lane prints the same wall line when its last mob dies (`CheckEmote`).
  The phase completes at **54 kills with no lane boss alive** (`kills >= 54`); 54 is exactly the spawn count, so every mob
  must die. Room caps are 36 / 18 / 36 (`REGION_MAX`).
- **Warnings**: `In the distance, an hourglass appears ... You have <one hour / thirty minutes> left.` at each hour mark and
  at 30 min; a fail prints `An hourglass appears in the distance, the few remaining sands trickling down. ...` and kicks the
  raid 2.5 s later (`EndAttempt`).
- **Phase 2 completion saves a checkpoint** (`phase3_checkpoint`) at once: the next visit this cycle opens at Phase 3 with a
  fresh hour plus Phase 3's 1 h 15 min.

## Timeline (ET)

### Attempt 1 (before 21:09 – about 21:45), log only

| Time | Event | Source |
|---|---|---|
| before 21:09 | Attempt 1 under way; **Earth cleared** before the recording player logged in (raid chat at 21:10 about the Earth team winning). Terlok died here, hence `Shadow of Terlok` later. | log (chat) |
| 21:11:11 | The recording player zones into Time and joins the Water room. | log |
| 21:21:08–21:21:25 | **Water group wipes**: three raiders slain by `Anar of Water`, two by `a deepwater triloun`; the recording player dies to Anar at 21:21:26. "its 10% Rez up and FIGHT FOR UR LIFE!" | log |
| 21:21–21:33 | Corpse runs, rezzes in the room, the trilouns finished. Anar died in this window (attempt 2 got his shadow). | log |
| 21:33:24 | Last `a deepwater triloun` slain and the wall line in the same second: **Water cleared**. | log |
| 21:34–21:55 | Group teleported out ("tp inc"). Raid chat 21:43:37: "did we run out of time". **No fail emote is in this log** (the recording player was out of the instance), so how attempt 1 ended is not confirmed. | log |

### Attempt 2, Phase 1 (21:54 – 22:48)

The hour started about **21:54:35** (derived: the 22:54:36 "one hour left" warning sits exactly one hour after the
Phase 1 deadline, since the phase change adds one hour; `PhaseDialog`). Raid split: one group ran Water → Air → Fire (the
recording player's), others ran Earth and Undead.

| Trial | Start (first activity) | Cleared (wall line) | Length | Kills seen | Script | Source |
|---|---|---|---|---|---|---|
| Water | 21:55 | **22:03:41** | ~9 min | **7**: 2 `a triloun gatherer`, `Shadow of Anar`, 4 `a deepwater triloun` | ≥ 7, none left | log, zeal |
| Earth | ~21:56 (assassin slowed 21:56:42) | **22:17:47** | ~22 min | out of range; card (raid-shared): 15 kills | every spawn (15 = 3 rubble + 11 assassins + the shadow, inside the script's 10–16 range) | log (chat), video |
| Air | ~22:09 (in progress at video start) | **22:21:59** | ~13 min | **9**: 4 `An Air Phoenix Noble`, `Neimon of Air`, 4 `Servitor of Xegony` | 9 | log, zeal, video |
| Undead | before 22:35 | **22:46:30** | — | out of range; card (raid-shared): 14/14 | 14 | log (summons), video |
| Fire | 22:28 (first kill 22:31:48) | **22:48:11** | ~20 min | **16**: 3 `a flame mephit` + 6 `an inferno mephit`, `Kazrok of Fire`, then 6 boss adds (3 + 3) | 16 | log, zeal |

Which wall line belongs to which trial: 22:17:47 has no nearby kill in this log, and `Shadow of Terlok` was being fought at
22:10:31, so it is Earth; 22:46:30 follows the undead protector's summons (22:43:32–22:45:06), so it is Undead. The other
three follow this client's own last kill in the same second.

**Every in-range Phase 1 kill count matched the script exactly.**

Trial notes:

- **Water (attempt 2)**: both gatherers first (21:57:08, 21:58:01), Anar's shadow at 22:02:04 with its 90% and 45% adds
  killed around it, last add 22:03:41. No raid deaths in range. The shadow rampaged 17 times in 7 min. [log]
- **Air**: the four nobles one at a time (22:11:13–22:14:38) rooted and slowed ("Root net", "slow landed"), each death
  raising a servitor that stays passive until the fourth noble [script]. Neimon spawned at noble 4 and died **before** the
  servitors (22:17:25), killing one raider on the way (22:17:22). Servitors then one a minute (22:18:38–22:21:59). [log,
  voice]
- **Fire**: the three flame mephits each raise two inferno mephits [script]; nine kills by 22:39:27 woke Kazrok, who died
  in 2:24 (22:41:51). His 75 / 50 / 25% adds (2 each) were then killed one a minute, **22:42:59 to 22:48:11: the adds, not
  the boss, were the last six minutes of Phase 1.** A raider died to an inferno mephit at 22:41:25; voice called three more
  deaths at 22:40:48 and a rampage on a caster at 22:41:31. Voice at 22:30:14: the right-hand flame mephit was "unmezzable,
  but rootable". [log, voice]
- **Critical path**: one group ran Water → Air → Fire back to back (21:55 → 22:48:11, 53 min of the 60). The other two
  rooms were done 22:17:47 and 22:46:30.

### Phase 1 → Phase 2 (22:48)

22:48:11 Fire's wall line → 22:48:14–22:48:50 the gods' dialogue (Solusek Ro, Rallos Zek, Fennin Ro, Xegony, Rathe) →
22:48:53 `With a sudden jolt the wall comes into crystal clear focus.` and `As the path before you opens up in a swirl of
mystical energy, the faded image of an hourglass appears. You have one additional hour.` [log; matches `EMOTE_STRINGS`
5–18 and 4 exactly]

### Phase 2: three lanes (22:48 – ~23:44)

| Lane | Fought | Cleared | Kills seen | Script | Source |
|---|---|---|---|---|---|
| Bottom (Water/Fire side) | 22:55:34 – 23:14:52 | **23:14:52** (wall line) | **20**: 2 `A Ferocious Warboar`, 3 `A Smoldering Elemental`, 4 `A Fire Etched Doombringer`, `Gutripping War Beast` (23:04:36), 2 `A Deepwater Assassin`, 3 `A Watercrafted Hunter`, 4 `A Crustacean Champion`, `War Shapen Emissary` (last) | 20 | log, zeal |
| Top (Earth/Air side) | 23:21:48 – 23:38:35 | **23:38:35** (wall line) | **20**: 6 `An Elemental Stonefist`, 6 `An Unholy Rock Fiend`, 6 `Champion of Korascian`, `Earthen Overseer` (23:33:51), `Windshapen Warlord of Air` (23:35:32) | 20 | log, zeal |
| Middle (undead) | from ~22:55 | **~23:44** | out of range | 14 (9 `an undead guardian`, Ralthos, 4 `a summoned guardian`) | voice, video |

- **Bottom**: pulled one or two at a time with root and slow ("these guys are rootable too", "if we can keep it rooted,
  keep it rooted"); the bosses walk a path and wake their lane's trash as they reach each waypoint [script
  `BossWaypointArrive`]. Four raid deaths in range (23:02:19, 23:02:55, 23:06:13, 23:08:19), two to the assassins.
  [log, voice]
- **Middle**: raid chat 22:59:02 "undead is wiped". Ralthos was up and summoning raiders 23:19–23:20; the card showed him
  at 44% at 23:20:00 and back at **100% at 23:39:00** (voice 23:19:10 "does it reset, or is it…", 23:21:37 "does it
  regenerate"), so the first try on him failed and he healed to full. Killed in the final push: 17% at 23:41:30, enraged
  23:41:42 (relayed). [log, video, voice]
- **Top**: a bad pull at 23:22 brought extra Champions of Korascian and cost four raiders in 41 s (23:22:34–23:23:15). The
  rest went to feign-death splits ("dirty clean": snap one, bring it back, flop) and roots. Earthen Overseer and the
  Windshapen Warlord were tagged separately after the raid backed up to the Air clock (23:33). [log, voice]
- **End**: the top lane's group was teleported out at 23:40:01 and came back through the dials. From then on the recording
  player stood in the Time A lobby (frame at 23:44:20), so **the middle lane's wall line and the phase-complete dialogue
  are not in this log**. Voice at 23:44:13 "they have to talk first" (the dialogue) and 23:44:23 "with nine minutes to spare
  on this too"; raid chat 23:43:16 "Anything else to kill?". The deadline was 23:54:36, so ~23:44–23:45 fits.
- **Warnings seen**: 22:54:36 `... You have one hour left.`, 23:24:35 `... You have thirty minutes left.` [log]

### Raid deaths

Phase 1 attempt 2, in range: 2 (Air 22:17:22, Fire 22:41:25), plus three called on voice at 22:40:48. Phase 2, in range:
8 (bottom 4, top 4). Earth, Undead and the middle lane: not seen. **No raid wipe in attempt 2.** Attempt 1: a Water group
wipe at 21:21.

## Verified mob names (exact strings)

Quoted as the game printed them. "Death line" means `X has been slain by Y!` or `You have slain X!`; where the night gave
none, another game-printed line is quoted. Matching in the agent is case-insensitive, but note the capital `A`/`An` on the
Phase 2 names mid-line.

| Trial / lane | Name | Example line | Status |
|---|---|---|---|
| Earth | `a pile of living rubble` | `a pile of living rubble says,'You will not evade me, <raider>!'` (22:09:27) | ✓ |
| Earth | `a rock shaped assassin` | `<raider> hit a rock shaped assassin for <n> points of non-melee damage.` | ✓ **no hyphen** |
| Earth | `Terlok of Earth` | not printed tonight; the boss was `Shadow of Terlok` (`<raider> hit Shadow of Terlok for 1100 points of non-melee damage.`, 22:10:31) | shadow ✓, base name unconfirmed |
| Air | `An Air Phoenix Noble` | `An Air Phoenix Noble has been slain by <raider>!` (22:11:13) | ✓ |
| Air | `Servitor of Xegony` | `You have slain Servitor of Xegony!` (22:19:48) | ✓ |
| Air | `Neimon of Air` | `Neimon of Air has been slain by <raider>!` (22:17:25) | ✓ |
| Undead | `an undead guardian` | `an undead guardian says,'You will not evade me, <raider>!'` (22:35:38) | ✓ (no death line in range) |
| Undead | `an undead protector` | `an undead protector says,'You will not evade me, <raider>!'` (22:43:32) | ✓ (no death line in range) |
| Undead | `Rythor of the Undead` | not in the log; Zeal's name on the Command Center ENGAGED row read "RYTHOR OF THE UNDEAD" (22:41:55) | Zeal only |
| Water | `a deepwater triloun` | `You have slain a deepwater triloun!` (22:03:41) | ✓ |
| Water | `a triloun gatherer` | `You have slain a triloun gatherer!` (21:57:08) | ✓ |
| Water | `Anar of Water` | `<raider> has been slain by Anar of Water!` (21:21:08, attempt 1) | ✓ |
| Water | `Shadow of Anar` | `Shadow of Anar has been slain by <raider>!` (22:02:04, attempt 2) | ✓ |
| Fire | `a flame mephit` | `You have slain a flame mephit!` (22:48:11) | ✓ |
| Fire | `an inferno mephit` | `You have slain an inferno mephit!` (22:32:49) | ✓ |
| Fire | `Kazrok of Fire` | `Kazrok of Fire has been slain by <raider>!` (22:41:51) | ✓ |
| P2 bottom | `Gutripping War Beast` | `Gutripping War Beast has been slain by <raider>!` (23:04:36) | ✓ |
| P2 bottom | `War Shapen Emissary` | `War Shapen Emissary has been slain by <raider>!` (23:14:52) | ✓ |
| P2 bottom | `A Ferocious Warboar` | `A Ferocious Warboar has been slain by <raider>!` (22:55:34) | ✓ |
| P2 bottom | `A Smoldering Elemental` | `A Smoldering Elemental has been slain by <raider>!` (23:01:54) | ✓ |
| P2 bottom | `A Fire Etched Doombringer` | `You have slain A Fire Etched Doombringer!` (23:05:09) | ✓ **no hyphen** |
| P2 bottom | `A Deepwater Assassin` | `A Deepwater Assassin has been slain by <raider>!` (23:03:21) | ✓ |
| P2 bottom | `A Watercrafted Hunter` | `A Watercrafted Hunter has been slain by <raider>!` (23:06:12) | ✓ |
| P2 bottom | `A Crustacean Champion` | `A Crustacean Champion has been slain by <raider>!` (23:10:59) | ✓ |
| P2 top | `An Elemental Stonefist` | `You have slain An Elemental Stonefist!` (23:37:07) | ✓ |
| P2 top | `An Unholy Rock Fiend` | `You have slain An Unholy Rock Fiend!` (23:24:23) | ✓ |
| P2 top | `Champion of Korascian` | `Champion of Korascian has been slain by <raider>!` (23:23:49) | ✓ |
| P2 top | `Earthen Overseer` | **no death line**: `<raider> hit Earthen Overseer for 1178 points of non-melee damage.` then only raid XP (23:33:51) | ✓ name; death unprinted |
| P2 top | `Windshapen Warlord of Air` | **no death line**: Zeal `#2624 died` 23:35:32, raid XP the same second | ✓ name; death unprinted |
| P2 middle | `Ralthos Enrok` | `Ralthos Enrok says,'You will not evade me, <raider>!'` (23:19:29) | ✓ (death out of range) |
| P2 middle | `a summoned guardian` | `a summoned guardian says,'You will not evade me, <raider>!'` (23:19:18) | ✓ (death out of range) |

**Names that differ from the list we had:** none of the spellings; `a rock shaped assassin` is unhyphenated (the
route-planner curation text writes "Rock-Shaped"). Two bosses printed as their shadows tonight (`Shadow of Terlok`,
`Shadow of Anar`), which the agent already maps. `Terlok of Earth` and `Rythor of the Undead` were not printed in this log.

**Death lines are not reliable for kill counting.** Of 40 Phase 2 kills this client recorded, 11 appear only as a Zeal
death with no death line in the log, including both top-lane bosses. At 23:33:51 the Earthen Overseer's killing blow was a
nuke the log did print, and no `has been slain` line followed. Some of the 11 may have been just out of message range;
the Overseer was not. In Phase 1 every in-range kill did print a death line.

## What the Command Center showed (agent 4.1.38)

Read at full resolution at 30 moments between 22:09:40 and 23:41:30.

**Right**
- Kill counts for the trials this client fought, every time checked: Air 2/9 (22:12:30), 5/9 (22:17:50), 7/9 (22:20:00),
  9/9 ✓ (22:22:05); Fire 0/16 (22:31:00), 4/16 (22:35:00), 9/16 (22:39:55), 10/16 (22:41:55), 11/16 (22:44:00), 14/16
  (22:46:34), 16/16 ✓ (22:48:15).
- The "next" hints matched the script: "Neimon spawns at noble 4", "Kazrok wakes at 9 kills", "Adds at Kazrok 75, 50 and
  25%", "Terlok is up: kill every spawn".
- "n/5 DONE" followed the wall lines (1/5 at 22:09:40 = Water, 2/5 at 22:17:50, 3/5 at 22:22:05, 4/5 at 22:46:34, 5/5 at
  22:48:15).
- The Phase 1 estimate "≈ mm:ss LEFT" ran 7–8 s long all phase (≈36:53 at 22:17:50 against 36:46 true). After the
  22:54:36 warning, "Plane of Time · closes in 0:59:55" was exact to the second and stayed right through 23:41.
- Raid-shared rows filled the rooms this client could not see: Undead 3/14 (22:31) → 11/14 with "Rythor 60%" (22:41:55)
  → 14/14 ✓; Earth 15 kills.

**Wrong, stale or missing**
1. **Earth never got its ✓.** The card counted it in "2/5 DONE" from 22:17:50 but the Earth row stayed "15 kills · Terlok is
   up" all night. A wall line is credited only to the trial whose kill this Mimic saw in the 15 s before it; nobody's Mimic
   saw Earth's last kill. Undead got its ✓ from the raid share 1–2 min late (13/14 at 22:46:40, ✓ by 22:48:15).
2. **The Phase 1 countdown kept running after Phase 1 ended.** 22:48:15 "5/5 DONE · ≈6:29 LEFT", 22:49:00 "≈5:44 LEFT"
   while the server had already added the hour (66 min left). It fixed itself only at the next hourglass line (22:54:36).
   The phase-change line `... You have one additional hour.` at 22:48:53 already says it.
3. **Phase 2 kills inflated the Phase 1 rows.** Phase 2 reuses `an undead guardian`, so the Undead row climbed to 15, 18,
   19 and **23/14** (14 + the middle lane's 9 guardians). Water read 8/7 from 22:09 on (7 true; cause not found).
4. **No Phase 2 view.** The card kept showing the five Phase 1 rooms through Phase 2, with room chips such as "Fire 27/18"
   and "Air 26/18" against lanes that hold 36. The lane view (caps 36 / 18 / 36) shipped after the raid in agent 4.1.41;
   it has not been checked against this footage.
5. **Room chips above the cap in Phase 1**: Fire 20/18 (22:44:00–22:48:30), Undead 21/18 (22:41:55–22:46:40). The server
   assigns at most 18 per trial at the dials (`REGION_MAX`, `IsValidCharID`), so the chip counts more than the room's
   valid players (bodies near the line, or the hallway). Two rooms both read 18/18 at 22:09:40.
6. **Boss name and health from the share over your own target.** 22:09:40: TARGET "Shadow of Terlok 36%" while the Earth
   row said "Terlok of Earth · 47%". The row should show the shadow's name and your own reading.
7. **ENGAGED showed a fight from another room.** 22:41:55: ENGAGED "Rythor of the Undead 54%" (and an AE rampage line for
   him) on a client standing in the Fire room. 23:39:00: ENGAGED Ralthos (middle lane) on a client in the top lane; 23:41:30:
   the same while this client was outside Time B.
8. **ENGAGED lags TARGET** on a falling boss: Kazrok 85% vs 79% (22:39:55).
9. **Mez data on the Fire mephits.** Voice 22:37:40: Mimic "does not get these right, it just says unmezzable"; at 22:30:14
   the raid found the right-hand flame mephit unmezzable but rootable. The scripts carry no mez flags (they live in the NPC
   data), so this is unverified either way.

## Script vs what we saw: disagreements

1. **Phase 2 completion is not in this log.** The script prints the gods' dialogue (`EMOTE_STRINGS` 19–29) and an
   additional 1 h 15 min when the 54th kill lands. This client was in Time A by then; the evidence for the clear is voice
   and raid chat only.
2. **Attempt 1's end is not in this log**: no fail emote, no kick. Chat suggests the hour ran out.
3. **Death lines**: the script counts every death (`death_complete`), but the log printed none for at least the Earthen
   Overseer's nuke kill, and 11 of 40 Phase 2 kills overall. Anything that counts kills from death lines alone will come
   up short on a nuke-heavy lane.
4. **Room chips over 18** in Phase 1 (above) against the server's 18 per trial.
5. **The middle lane's Ralthos healed to full** after the first try (card 44% → 100%). The script has no reset for Phase 2
   mobs (Phase 1 trials have `TargetChange` resets; `Phase2.lua` has none), so this is ordinary regeneration off-combat,
   not a scripted reset. Lead only: the card's 44% and 100% are raid-shared readings.
6. Everything else checked matched: trial success counts, the Air servitor/boss order, Kazrok waking at 9 kills, Fire's
   boss adds, the Phase 1 hour, the phase-change dialogue and lines, the 30-minute warning, Phase 2's lane totals of 20 and
   20.

## Lessons for Phase 3 planning

1. **The long pole is one group doing three trials in a row.** Water → Air → Fire took 53 of 60 minutes; Earth and Undead
   finished with 37 and 8 minutes in hand. Give Fire its own group from the start, or put the strongest kill group on
   Fire second rather than third.
2. **Fire's boss adds are the slow part**: Kazrok dies fast, then six adds take six minutes. Have the add killers ready
   before Kazrok reaches 75%.
3. **Kill Shadow bosses early when they are cheap**: both shadows died without trouble; plan around which bosses will be
   shadows next time (killed this cycle = shadow, no loot).
4. **Middle lane needs more than one try's worth of time**: it wiped once (22:59) and lost Ralthos once (~23:20); it
   finished last. Staff it heavier or send the bottom lane's group straight to it after 23:15.
5. **Top lane: pull small.** The 23:22 pull cost four raiders in 41 s; the feign-death splits after it worked.
6. **Phase 2 checkpoint**: the next visit this cycle opens at Phase 3 with a fresh hour plus 1 h 15 min [script]. Phase 3
   is `potimeb/encounters/Phase3.lua` at the same commit; not read for this note.
7. For Mimic: count kills from Zeal deaths, not death lines; credit the wall line by room, not by the last kill seen; switch
   the card to the lanes and the server's clock the moment `... You have one additional hour.` prints.
