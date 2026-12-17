# Rathe Council + Avatar of Earth — raid video review, 2026-12-16

Source: one raider's screen recording, 20:57:17 to 22:09:33 ET (72 min, 2558x1440). It was read as one frame
every 5 s (869 frames), with 1-per-second clips and full-resolution panel crops wherever something happened.
In-game chat stamps (ET) are used for exact times; frame-derived times are ±3 s. "(?)" marks a reading
that could not be confirmed from the frames. Raiders are named by role only. No screenshots are committed.

A second, independent pass added three sources the frames do not have:
- **The recording player's EverQuest log** (the monk), 20:00–22:09: pulls before the recording, exact slain, mez and
  root lines.
- **The Mimic agent log on the same PC** (Mimic 3.3.2-beta.8, agent 4.1.30): Zeal death events by **spawn id**
  (`[timers] A Rathe Councilman #110 died (zeal)`), which say which councilman died when.
- **Voice comms** on the recording's audio track, transcribed with Whisper large-v3 (speech in 3,586 s of 4,336 s) and
  offset to ET. The transcript stays on the recording PC; it is not in this repo. See [Voice](#voice).

The recording player switched characters twice (a monk for most of the night, a cleric alt from about
21:58, back to the monk at 22:03), so what the overlays knew changed with each login.

## Result

- **Council: win.** The first councilman (#113, per Zeal) died at **21:47:33** and the twelfth at **21:53:56**:
  6 min 23 s from first to last, **38 s** inside the seven-minute window (21:47:34 + 7:00 = 21:54:34). The server text at 21:53:56 ("The Rathe speak through the
  towering Avatar of Earth ... We shall tolerate thirty-five minutes of hesitation") marks the Avatar.
- **Avatar of Earth: killed** about **22:06:30** (engaged 22:03:47). Essence of Earth hailed from 22:06:35.
- **No raid wipe.** About 8 to 10 individual raider deaths over the night (listed below), plus the
  recording player's alt, which died to two trash mobs on zone-in at 22:00:07.
- The night's biggest overlay problem: **the council card's death count trailed the game by minutes and
  never reached 12/12**. It read 6/12 at the moment the Avatar spawned, then "respawned" six councilmen on
  its own timers (6/12 → 0/12, 21:57:59–22:00:56) while they were in fact dead. It read "0/12 down" through
  the whole Avatar kill. See [Bug 1](#1-council-death-count-lags-the-game-and-never-reaches-1212).

## Timeline (ET)

### Before the recording (log only)

An earlier attempt wiped (back in zone 20:12:32, corpse summons 20:13–20:47; raid chat at 20:37: "after two failed
attempts"). Mez assignments were posted 20:27 and again 20:40. The plan in raid chat: an enchanter team mezzes and
`/tag`s the mezzable six (eight-digit tags, "11111111" and so on); tanks pull one councilman at a time, bring it to
single digits, root and slow it and park it; when all twelve are low, kill them all inside the seven minutes.
Melee on councilmen from the recording player's log: 20:47:08–20:47:16 (the pull; the CH chain starts 20:47:01),
20:51:33–20:52:28 and 20:54:27–20:55:48. That is how #106, #108 and #110 were already at 2% when the recording starts.

### Holding phase: pull, burn to ~5%, hold (20:57 – 21:47)

The recording started mid-fight. #106 (5 o'clock), #108 (3) and #110 (1) were already held at 2%, the
card read 0/12 down, and #112 (11 o'clock) was engaged at 100%.

| Time | Pull / event | How it ended |
|---|---|---|
| 20:57:17 | Start. #106, #108, #110 held at 2%; #112 engaged at 100% with the first main tank. #114 (9 o'clock) shows "?" (never targeted). | — |
| 20:58:22–20:59:42 | The CH chain panel showed "OVERLAY BLIND – log stopped 47-50 s ago. GO MANUAL." The chain was shouted verbally. | Panel recovered at 20:59:42 when a second tank took main tank. |
| 21:00:28 | #106's 10-minute mez clock reached 0:00 (hate wipe due). No wipe message seen; the row stayed at "10m 0:00". | Re-slowed; stayed held. |
| ~21:02:55 | **Pull: #112 (11 o'clock).** 95% at 21:03:02 → 53% at 21:03:57 → 7% at 21:04:55 → 3% at 21:05:07. | Held at 3%. The second tank died during the pull (between ~21:04:08 and 21:04:27); a third tank took over; a warrior was saved by Divine Intervention at 21:04:55. Corpse dragged and rezzed after. |
| 21:04:37 | First "[A Rathe Councilman]: You will not evade me, <raider>!" shout. Raid chat at 21:05:02: "it randomly teleports someone". | — |
| 21:07:52 | **Pull: #115 (8 o'clock).** Mezzed at 21:08:12 (the card showed the mez clock 5 s before Target Info did). 100% → 2% between 21:09:27 and 21:11:57. | Held at 2%. Main tank fell 93% → 28% at 21:11:10–25 when it woke; four mezzes landed at 21:11:25; DI saved the main tank at 21:11:26. |
| 21:09:02, 21:11:14 | Earthen Vengeance waves; Remove Greater Curse calls through 21:12:19. | — |
| ~21:13:24 | **Pull: #105 (6 o'clock).** Engaged at 100%; Earthen Vengeance at 21:14:36 (about 15 raiders slowed, 1000 damage). 97% at 21:14:52 → 3% at 21:16:37. Main tank low point 32% at 21:15:47. | Held at 5–7%. "stupid teleport" in raid chat at 21:16:11. A cleric died and was corpse-summoned (~21:16:30–21:18:52). |
| 21:16:43–21:22:36 | CH chain stood down; raid idles. Mez team re-malo'd all mezzed councilmen (21:17:34). #115's mez clock hit 0:00 at 21:18:12; re-mezzed ~21:20:27. | — |
| 21:22:22 | #114 targeted for the first time; its row changes from "?" to 100%. | — |
| 21:22:36 | **Pull: #107 (4 o'clock), no-mez.** DI called on the pull tank. 94% at 21:23:07 → 8% at 21:24:32. Earthen Vengeance at 21:23:38. | Held at 2–4%; its root ran out at 21:27:12 and it stood loose at 3% with no alert. |
| 21:26:27 | #106 re-mezzed (its clock had sat at "10m 0:00" since 21:00:28). | — |
| 21:27:20 | **Pull: #109 (2 o'clock), no-mez.** 98% at 21:28:25 → 35% at 21:29:32 → 3% at 21:30:17. "A Rathe Councilman at 12% enrage soon" / "ENRAGE" banners at 21:29:57–21:30:02. | Held at 3%. The pull-1 tank was saved by DI at 21:28:31. |
| 21:30:25–21:33:15 | Quiet hold, no CH calls. Re-malo round at 21:32:15. | — |
| 21:33:00 | **Pull: #111 (12 o'clock), no-mez.** Tank swap at 21:33:17. Raid lead at 21:34:11: "I say we double it". Root broke at 21:34:30. 94% → 2% between 21:34:35 and 21:36:20. | Held at 3%. A caster died at 21:34:33 and a necromancer at 21:35:45. |
| 21:33:52 | #115's mez clock hit 0:00 again; re-mezzed ~21:35:05. #106's clock hit 0:00 at 21:36:26. | — |
| 21:37:42 | **Pull: #116 (7 o'clock), no-mez.** It broke root and came in loose at 21:37:26. 99% → 3% by 21:40:52. Main tank low point 35% at 21:38:41. | Held at 2–4%. A raider died at 21:39:12. AE at 21:40:33 (1000 damage, about 8 raiders slowed). |
| 21:42:36 | A wizard in raid chat: "soon as first one dies we're going to nuke rooted mobs". | — |
| 21:43:45 | Main tank swap to a second warrior ("need DI"). | — |
| 21:44:17 | #115 re-mezzed (the card's clock vanished at 21:44:06 with 0:55 left and came back 14 s late). | — |
| 21:45:2x | **Pull: #113 (10 o'clock), no-mez.** 99% → 7% by 21:47:09. | Became the first kill (see below). |

By 21:47 eleven councilmen were held at 0–8% and #114 (9 o'clock) was untouched at 100%.

### Kill phase (21:47 – 21:54)

| Time | Event | Evidence |
|---|---|---|
| 21:47:09–21:47:33 | The recording client froze for ~24 s (chat silent, then a burst stamped 21:47:33). | Chat stamps. |
| **21:47:33** | **First councilman dies: #113** (Zeal: `#113 died` at 21:47:34). "One of the Rathe Council crumbles into lifeless stone... We shall rise again." The card still read 0/12 with 12 rows, and kept #113 as a live row at 1% to the end. | Main chat; Zeal; council card. |
| 21:47:41–21:48:03 | Five more "You gained raid experience" lines; #107, #109 and others drop to 0% on the card with no dead mark. | Main chat; card. |
| 21:47:54 | Raid chat: "can we reslow the rooted ones". | Raid chat. |
| 21:48:07 | Target Info shows a red "WIPED?" chip on #106 (mezzed 21:50+); the card row still shows "10m 0:00". | Target Info. |
| 21:48:52 | Main tank swap; CH chain restarted at 21:48:54. | CC, CH chain. |
| 21:49:13 | **Pull: #114 (9 o'clock), the last untouched one.** Rooted 21:49:32; DPS from 21:49:55: 98% → 47% (21:50:27) → 5% (21:50:52). | Card, Target Info. |
| 21:50:44 | "You will not evade me, <raider>!" and that raider dies (corpse hailed 21:50:58). Same at 21:51:36 / 21:51:47. | Main chat, Say. |
| **21:50:59** | #114 dies. Game: "**Half of the Rathe Council lies broken upon the earth.**" Card: "1/12 down – 12th within 7:00". | Main chat (verified at full resolution); card. |
| 21:51:42–57 | #105 engaged; main tank 49% → 19% → 54%. | CC. |
| 21:51:43 / 21:52:33 | Card marks #107 and #110 "dead?". | Card. |
| 21:52:03 | "A Rathe Councilman looks pale" + raid XP. Card marks #105 dead, then un-marks it 15–20 s later (it is alive at 6%). | Main chat; card. |
| 21:52:50 | "if you have been holding a harm touch this is the time". DPS goes into the remaining held councilmen. | Raid chat. |
| 21:53:02 | #106 dies (card 4/12). | Card. |
| 21:53:29 | #115 dies with its mez clock at ~0:35 (no hate wipe). Card 5/12. | Card. |
| 21:53:50–54 | #112 (11 o'clock) 10% → 1%; root breaks; main tank 80% → 31%; DI saves the main tank at ~21:53:55. | Target Info, CC. |
| **21:53:56** | **Twelfth councilman dies.** "The Rathe speak through the towering Avatar of Earth: We remain as one while battle is joined. We shall tolerate thirty-five minutes of hesitation." Card: "**6/12 down – 12th within 4:01**", with #105, #109, #111, #112, #113, #116 still listed as alive at 0–6%, and the newest death credited to #108 ("dead?") although Target Info had #112 at 1%. | Main chat and card, verified at full resolution. |

### Kill phase by spawn id (Zeal)

Zeal saw 8 councilman deaths by spawn id. The other four were the parked, rooted councilmen, killed by ranged DPS
between 21:47:17 and 21:48:16 on the raid lead's call (voice: "I just started the timer. Go kill the rooted ones,
range" … "all the others are dead"), out of this client's range; they are the "You gained raid experience" lines at
21:47:41–21:48:03 above.

| Time (ET) | Zeal spawn id | Log "slain" | Card |
|---|---|---|---|
| 21:47:34 | #113 | — (out of range) | **missed**: row stays "1%", still listed at 21:54 |
| 21:50:57 | #114 | 21:50:59 | ✓ "#114 dead 21:50:59" |
| 21:51:42 | #110 | 21:51:42 | ✗ "#107 dead? 21:51:43" (#110 shown alive at 0%) |
| 21:52:00 | #105 | 21:52:03 | ✗ marked, then un-marked; shown alive at 6% to the end |
| 21:52:32 | #108 | 21:52:33 | ✗ "#110 dead? 21:52:33" |
| 21:53:02 | #106 | 21:53:02 | ✓ |
| 21:53:29 | #115 | 21:53:29 | ✓ |
| 21:53:56 | #112 | 21:53:56 | ✗ "#108 dead? 21:53:56" |

Every "dead?" guess named the wrong councilman, while Zeal had the right id within 2 s each time. Because #113 was
never counted, the card anchored its window on #114: at 21:51:42 it said **"12th within 6:16" when the truth was
2:52**, and at 21:53:59 "within 4:00" when the truth was 0:35. The raid lead ran the clock by voice instead, and that
clock was right (see [Voice](#voice)).

Kill-phase CC from the log: mez breaks as mezzed councilmen were burned (21:51:36 a wizard nuke, 21:51:50 melee,
21:52:28 a druid nuke, 21:52:55 a knight's spell, 21:53:23 and 21:53:51 melee); roots at 21:51:49, 21:51:55, 21:52:53,
21:53:17 and 21:53:53; an enrage on nearly every low councilman as it was engaged.

### Between council and Avatar (21:54 – 22:03)

| Time | Event |
|---|---|
| 21:54:00–15 | Rez requests; clerics hail two raider corpses (raiders who died during the burn). |
| 21:54:30–44 | Raid chat: "Do we have a timer on big guy too?", "plenty of time to spare". Loot linked. |
| 21:57:59 – 22:00:56 | The card's "back" timers ran out one by one, and the card treated six councilmen as respawned: 6/12 → 5 → 4 → 3 → 2 → 0/12. Nothing respawned in the game (the Avatar was up). |
| 21:58:16 | Raid lead: "great job on council everyone! lets finish this ... off". 21:59:27: "set a few ramp tanks". |
| ~21:58:42 | The recording player logs the monk out and brings in a cleric alt. 22:00:07: the alt is killed on zone-in by a Moss Warlord and a Vekerchiki Soldier, binds, and is rezzed at the camp at 22:01:53. |
| 22:02:12 – 22:03:05 | The recording player swaps back to the monk and rejoins. Fresh card: "0/12 down – Do not kill: only 4 of 12 seen". |

### Avatar of Earth (22:03 – 22:07)

| Time | Event |
|---|---|
| 22:03:43 | Avatar roleplay text; the CH chain goes live on the main tank. |
| 22:03:47 | **Avatar engaged** at 100% (500,000 HP per Target Info). The log's "Your advance ends here" is 22:03:41, 9:45 after spawning, well inside the 35-minute budget. |
| 22:04:44 | Slow lands (Target Info "SHM SLOW 75%"). Marl curse on the recording player. |
| 22:05:06 | DI rescue in chat; CH panel shows "D.I. DOWN on <main tank>" at the same second (correct). |
| 22:05:07 | First Rampage ("Rampage on <healer>" banner), Avatar 97%. "NEW RAMPAGE" at 22:05:35 (76%). Raid chat: "could fill ramp with pets". |
| 22:06:02 | Avatar 45%. |
| 22:06:22 | Avatar ~5%, "ENRAGE – Avatar of Earth" banner; raid chat "LB inc". |
| **22:06:29** | **Avatar dies** (log: "Avatar of Earth has been slain" 22:06:29; "Hail, Avatar of Earth's corpse" 22:06:46). Fight: 2:48. |
| 22:06:47 | Command Center: "HAIL – Essence of Earth (33) leaves in 19:36". NEEDS REZ 15. |
| 22:07 – 22:09:33 | Loot (Ring of Flowing Stones, Earthen Bile, Essence of Earth), thanks, camp-out. The recording ends in Mimic Settings after a Zeal test-build update. |

### Raider deaths seen

~21:04:15 (a tank, during the #112 pull), ~21:16:30 (a cleric), 21:34:33 (a caster), 21:35:45 (a necromancer),
21:39:12 (a raider), 21:50:44 and 21:51:36 (raiders named in "You will not evade me" shouts), two more
corpses hailed at 21:54:07–15, and the recording player's alt at 22:00:07 (trash on zone-in). Every death
was rezzed or dragged; none caused a wipe.

### Mez clocks and hate wipes

The 10-minute mez clock reached 0:00 on #106 at 21:00:28 and 21:36:26, and on #115 at 21:18:12 and 21:33:52.
Each time the councilman stayed in place and was re-mezzed (#106 at ~21:26:27; #115 at ~21:20:27, ~21:35:05
and ~21:44:17). No mez break ended in a loose councilman hitting the raid, except #115 at 21:11:10–25, which
nearly killed the main tank. #115 died at 21:53:29 with ~0:35 left on its clock.

### Summons were the plan

The log has "You will not evade me" (a councilman summoning) **about 300 times**, almost all on four raiders, at 10–21
a minute from 21:25 to 21:47, including between pulls. Voice says this was deliberate: from 21:15 the raid lead set up
**summon tanking**. Each parked councilman, rooted and slowed, was held by its own tank-and-healer group (groups 3, 9,
10 and 11); the tank backed away and took the summons, and a knight took over from the warrior once the mob was low.
Those four raiders were the summon tanks. The two deaths after a shout (21:50:44, 21:51:36) came in the kill phase,
when those councilmen were being burned. "I'll teach you to interfere with me" (a target switch onto a tank) appears 32
times, 23 of them onto the late-pull main tank. The log has no hate-wipe line at all: the mez clocks are the only view
of the 10-minute wipe.

## Voice

What the voice comms add that the log and frames do not have:

- **The plan, step by step.** Hold each councilman at 2–3% ("three percent stop, two percent stop", 21:16:21; "no big
  dots, no big nukes"); root first, then slow, then let the tank engage ("Don't tank it right away, let them root and
  debuff", 21:26:33); park it parallel to the water so a broken root never puts it where nobody can cast on it
  (21:17:28); pull each new one counter-clockwise from the last (21:18:56); no group close enough to take two AEs
  (21:18:42); one tank-and-healer group per parked councilman (21:24:17, 21:30:20, 21:38:37).
- **Why a councilman woke at 21:03:37.** "The first one's ten-minute timer expired" (21:03:56), four seconds after
  "one of them is awake" (21:03:41). The log shows only "no longer mezzed (… melee)". The card's clock for #106 had
  read "10m 0:00" since 21:00:28 with no label (bug 5).
- **Blind sends a councilman home.** "They go back to spawn when they get blinded, so don't do that" (21:02:24); the
  21:33 pull waited for a blind to wear off. Nothing in Mimic shows a blinded councilman.
- **The port.** "Someone reported five percent … he's not dead, he's ported" (21:35:55). The log has no line for a
  port.
- **The kill order and the clock.** First kill on purpose ("this one we are not stopping on, we are killing",
  21:46:01). The raid lead then called the seven minutes by hand: "six minutes, still good" (21:48:20), "five and a
  half" (21:48:56), "plenty time, four minutes" (21:50:19), "two minutes" (21:51:58), "a minute left" (21:53:00), "48
  seconds" (21:53:33), and afterwards "we had about 30–45 seconds left" (21:54:24). The true margin was 38 s. **The
  voice clock was right; the card's was not.**
- **The raid's names for the mezzed councilmen** are the mez lead's tag numbers: "Number 1 is at 5%" (21:51:17), "six
  is next" (21:51:42), "three next" (21:52:10), "two is next" (21:52:40), "spam taunt on five" (21:53:08). "Somebody
  broke it, six" (21:51:35) is the 21:51:36 mez break in the log. The card does not show tags (bug 9).
- **"Wait for the call to break them."** "If we break them too fast, they'll blow us up" (21:50:01): the
  enchanter-held ones died one at a time on a countdown, with the wizards nuking on "3, 2, 1, boom".
- **A Mimic complaint, live.** A CH-chain healer, about 21:00:45: Mimic is "not giving me my two go"; another healer:
  "mine is waking me up every time … sometimes it switches out for one or two fights, then re-engages". The "your
  turn" prompt is not reliable from pull to pull. These frames are from one PC and cannot show the healer's screen.
- **Chain slot confusion out loud.** "Skip two, skip two" (21:46:19), "two's back in" (21:46:26); "five needs to
  update, there's two" (21:57:53). The overlay showed two slot-002 healers at 20:57:25 and 21:47:32 (bug 8).
- **Avatar prep** (21:54–22:03): the raid read the Avatar's abilities aloud (ashen form every 60 s, a big AE curse
  that doubles mana cost, slow mitigation 70, 500,000 HP, a 35-minute idle budget) and set the order: one tank pulls
  and tags, shamans and an enchanter debuff it out of the cave, then it comes to the main tank with the chain on that tank
  and off-healers on the second tank. During the fight: the rampage tank called dead (22:05:01), "who's on rampage"
  (22:05:23), "new rampage" (22:06:23); the Command Center's rampage line matched that last call.

## Overlay moments that changed what the raid did, or were wrong or late

**Changed what the raid did, or matched it:**
- The CH chain's "OVERLAY BLIND – GO MANUAL" (20:58:22–20:59:42) came when the log was stale. The chain was
  shouted verbally until it recovered.
- The "D.I. DOWN on <main tank>" banners (21:28:27, 21:46:04, 21:53:02, 21:53:57, 22:05:06) each matched a
  real DI rescue in chat within a second. At 21:53:57 it offered "no clear pick" between two clerics.
- The council card's health bars tracked each pull closely and matched raid-chat health calls (#107, #109,
  #114, #116).
- "Do not kill: only N of 12 seen" prompted the recording player to target the missing councilmen (21:22:22
  for #114, 21:30:23 for #116/#111, 21:37:47 for #113/#114), which cleared the line.
- Target Info's "WIPED?" chip on #106 (21:48:07) was the only hate-wipe cue anywhere; the card had none.
- The "12th within m:ss" countdown was on screen through the whole 21:54–21:58 lull. Because the count was
  wrong, it showed a deadline for councilmen that were already dead.

**Wrong, stale or late:** see the bug list. The ones that mattered most on the night:
- 21:50:59: the game said half the council was dead; the card said 1/12.
- 21:53:56: the Avatar spawned; the card said 6/12 and still showed "Do not kill"-style progress.
- 21:57:59–22:00:56: the card "respawned" six dead councilmen.
- 22:03:47–22:06:47: "0/12 down" and "Do not kill: only N of 12 seen" on screen during the Avatar kill.

## Overlay bugs and missing information

### 1. Council death count lags the game and never reaches 12/12
- The card only counts a death when someone has the councilman targeted or a "has been slain" line can be
  pinned to one id. Rows at 0% (#107, #109, #113, #116, #108) stayed "alive" for minutes after the game's
  own death lines.
- It ignores the server's council lines, which give the count outright: "One of the Rathe Council crumbles
  into lifeless stone" (first death, 21:47:33), "Half of the Rathe Council lies broken upon the earth"
  (sixth, 21:50:59), and "The Rathe speak through the towering Avatar of Earth" (twelfth, 21:53:56).
- Because the count started from the card's first death (21:50:59), "12th within 7:00" ran 3.5 min late;
  the real deadline from the first death was ~21:54:33.
- After the twelfth death the card's "back m:ss" timers expired and it treated six dead councilmen as
  respawned (21:57:59–22:00:56). The 7-minute respawn does not apply once all 12 are dead.
- Respawned rows disappear from the card instead of coming back as alive at 100% (#114, #107 never
  returned; #106 and #110 came back at their pre-death 0%).
- "N/12 down" disagreed with the dead rows (2/12 with one dead row, 22:00:29–56).

### 2. Wrong councilman credited with a death
- All three "dead?" guesses named the wrong id (see [Kill phase by spawn id](#kill-phase-by-spawn-id-zeal)): the card
  credits a slain line to the row its HP model thinks is lowest, and by the kill phase every row was held at 0–2%, so
  "lowest" is a coin flip. The agent already had the right id from Zeal within 2 s each time.
- 21:53:56: #108 marked "dead?" while Target Info showed #112 falling to 1% and going blank. #112 stayed
  "alive at 0%" through 22:01:52.
- 21:52:03: #105 marked dead, then un-marked 15–20 s later.
- "dead?" was never confirmed for #107, #108 or #110.

### 3. No Avatar or post-council state
- The card read "0/12 down" and "Do not kill: only 10 / 9 / 4 of 12 seen" through the Avatar fight
  (22:03:47–22:06:47). The Avatar's 35-minute "hesitation" limit (21:53:56) was not shown or timed.

### 4. Council knowledge lost on character change
- After the recording player logged a different character, the card started from scratch ("only 4 of 12
  seen", 22:03:27). "Last known, kept fresh by the raid" showed while out of zone (21:59), so some sharing
  works, but not after a relog.

### 5. Mez clock problems
- "10m 0:00" stays on the row for minutes with no "hate wiped" label (#106 21:00:28–21:26:15; #115
  21:18:12–21:20:09 and 21:33:52–21:34:33; #106 21:36:26 to its death). The row still says MEZ OK.
- The clock keeps counting on a councilman that is engaged, being hit, and hitting the tank (#112
  21:03:57–21:05:17; #105 21:14:47–21:17:07; #115 through the 21:11 wake-up).
- Clocks vanish and come back late with no event shown (#105 21:14:22; #115 21:23:32–57 and
  21:44:06–31).
- Only #106 and #115 (sometimes #105) ever carried a clock. #108, #110 and #112 were MEZ OK and held all
  night with no clock, so the card could not say whether they were mezzed.
- Target Info's "MEZ 1:02" chip is the 10-minute hate-wipe remainder, not the mez spell timer; the label
  does not say so.

### 6. Root and slow timers
- The card keeps counting a root down after Target Info says "moving, root has broken" (#113 21:45:57;
  #114 21:49:42; #107 21:23:07 on; #109 21:28:25 on).
- A root timer counted up 1:17 → 1:19 (#107, 21:25:47–57).
- Slow and root expiry on held councilmen are not flagged: #107 stood loose at 3% with no root, slow or
  mez from 21:27:12; #108 and #110 lost slows at 21:24:30–47 and #110 again at 21:43:45.
- Card and Target Info slow timers disagree by up to 4 min (21:15:32–21:17:07), and row slow timers lag
  re-slows by 10–15 s.

### 7. Command Center ENGAGED / TARGET / MAIN TANK bars
- **"CH - Target" made a main tank named "Target".** At 21:04:00 the first main tank died and a healer called
  `002 - CH - Target - Mana: 92%`. For about 6 s the header read "MT Target", the main-tank bar "HP not visible" and
  the chain "CH → Target". The word "Target" should never be taken as a name.
- ENGAGED still named the dead first main tank 7 s after the death (21:04:07), while MAIN TANK had already moved to the
  new tank (within about 6 s, which was right).
- ENGAGED HP lags TARGET HP by 3–6 points on the same falling mob (21:03:35: 75% vs 69%; 21:16:27: 15% vs 9%; Avatar
  22:06:24: 14% vs 8%). When both are the same spawn, show the fresher reading.
- The ENGAGED "Tank" named a player the agent itself had marked "not a raid member" (22:06:24, Avatar fight).
- ENGAGED health is read from the wrong councilman: 2% while the engaged #112 was 100% (20:57:17,
  21:00:22–30). Three readings of one mob at one moment (21:53:52): ENGAGED 10%, TARGET and card 4%,
  Target Info 1%. ENGAGED lingered at 5% → 3% for ~15 s after the kill.
- ENGAGED stayed on #111 at 3% with an old tank while #116 was the live, loose mob (21:37:00–21:37:42).
- The ENGAGED "Tank" label often names whoever the mob is hitting (a CH cleric, a shaman, a druid) rather
  than the tank, and lags main-tank swaps by ~10 s.
- The ENGAGED slow chip follows the recording player's target or another row, not the engaged mob
  (21:12:12, from 21:20:22).
- MAIN TANK read "2184 / 9198 – 100%" with a full bar at 21:34:55 (about 24%). It flickered to 0% for one
  sample at 21:05:01.
- The ENGAGED block and tank bars show with nothing engaged (21:21:27), and the Command Center layout jumps
  ~60 px when ENGAGED appears or disappears.

### 8. CH chain
- "<healer> missed slot N. Pivot → <healer>" and "No chain calls heard for N" stay up for minutes whenever the
  chain is stood down: 20:57–21:05, 21:16:47–21:22:36 (count reached 4m44), 21:24:51–21:27:28,
  21:30:27–21:33:15, 21:53:47–22:03:27 (3m34). The banner did not clear even after the named healer's
  next call (21:11:32/42, 21:44:26/40).
- ORDER CONFLICT stays up after the conflict ends (20:57–20:59). A druid's CH call was parsed as a chain call
  and took over the header (21:46:47). The first call of one chain named the mob as the target ("CH → A",
  21:22:38).
- The CH header showed the previous main tank for ~2 min after a swap (20:57–20:59:42).
- Timer format: "7m60" instead of 8m00 (21:58:50).
- "Missed slot" was **right** twice: at 21:51:00 (the slot-5 healer never cast; the chain stalled 85 s) and at
  21:03:42 (slot 2 six seconds late after taking a 1,000-point hit). It needs to tell "a healer missed" from "the tank
  is not being hit".
- ORDER CONFLICT with two slot 002s (20:57:25, 21:47:32): a druid calling "002 - Druid CH" was slotted beside the
  regular slot 2, and the overlay did not say whom to follow.
- "D.I. DOWN: no clear pick" (21:53:57) between two clerics with DI ready. A tie rule (chain order, then mana) should
  pick one.
- No idle state when the player is at character select (21:58:44–56): the panels kept ticking.

### 9. Council card missing information
- No marker for the "You will not evade me, <raider>!" shout. It repeated about every 6 s in some stretches
  (21:24:56 on, 21:29:36 on) and twice was followed by the named raider's death (21:50:44, 21:51:36). Raid chat
  called it a teleport (21:05:02, 21:16:11). No overlay surfaced it, and the Map did not mark it.
- No marker for "The ground shudders beneath your feet as flecks of dirt and stone fall away from one of the
  Rathe" (21:23:50, 21:35:48, 21:39:14, 21:40:28, 21:47:00, 21:50:10), which came about 10 s before curse
  activity each time.
- No Earthen Vengeance indicator on the card. The CURSE / CURE and NEEDS REZ counts were in collapsed
  sections all night (curse count swung 3 → 40).
- The red "#id low N% – hold dps" line named only #110 (start) and #115, never the others held at 2–3%.
- Rows vanish and reappear with nothing dead (#116 21:06:37; #114/#116 21:08:42; #109 21:09:07; #113 21:11:37;
  #111/#116 21:28:25; #113/#114 21:37:15). "Only N of 12 seen" swings 8–11, so a missing row looks like a dead
  one.
- Clock/mez labels changed on moving councilmen: #111 "12:00 NO MEZ" → "11:00 MEZ OK" (21:12:50) and #107
  "4:00 NO MEZ" → "1:00 MEZ OK" (21:13:01) on both the card and Target Info; at 21:37:28 Target Info said
  #116 was "6 o'clock MEZ OK" while the card said "7:00 NO MEZ".
- Nothing marks which councilman is currently engaged, or who tanks each held one. The raid parked councilmen on
  summon tanks for twenty minutes; the card does not show whom each is summoning or whether that raider is being healed.
  A raider at 21:42:52: "why is this summoning [a healer]? It should be rooted and only summoning the closest person".
- **No tag numbers.** The raid called targets by the mez lead's tags ("can someone remalo 555555", "#6", "spam taunt on
  five"); the card speaks spawn id and clock position only. The pairing is already in raid chat: the mez lead's
  `ZEALTAG` lines pair each tag with a spawn id from 20:46 (11111111 → #110, 33333333 → #108, 555555555 → #115). Show
  the tag beside the row.
- No blinded state, although blind sends a councilman back to its spawn (voice, 21:02:24).
- "Weakening open until Thu 9:25 AM" never changed all night, and it was **right**: the recording player's logs saw
  Warlord Gintolaken die Sun 2026-12-13 21:25:35, and 84 h from that is Thu 2026-12-17 09:25:35.

### 10. Target Info
- "Unmezzable" and "Immune Pacify" chips next to a "MEZ OK" chip on mezzable councilmen (#112 20:57, #105,
  #115).
- "Reaches you in ~N s" on a mezzed, standing councilman and on corpses (#114, #116); on the Avatar while it
  stood in place (22:03:47).
- The corpse at 21:53:58 was labelled "#116" while the card listed #116 alive.
- Debuffs from self-cast spells listed as cast on the target ("Death Peace", "Cannibalize IV") (?).
- On a character with logging off, Target Info showed "Your EQ log is quiet... Type /log on" and no debuffs
  (22:00:07).
- Rampage on a pet showed "HP not visible" (22:06:02).

### 11. Map and other
- Councilmen are anonymous on the Map: identical grey markers under overlapping red rings, with no spawn id, clock
  position, HP or mez state, and with "Labels: all" the raid's labels pile into an unreadable knot. The card and the
  Map do not share a key.
- Every overlay was freed ("showX is off") at 20:56:07, between pulls, and again at 22:06:52 after the Avatar died;
  frames show them back by 20:57:25. It did not cost anything, but a mid-encounter hide-all needs a reason.
- The Mimic installer updated (beta.7 → beta.8, restart at 20:05:26) while the bot's raid hold was on. The raid hold
  stops agent updates but not the installer's restart dialog.
- Command Center lower sections overlap the group windows (21:13–21:21).
- A defensive timer kept ticking for a tank who was a corpse, and the Defensives row showed a tank who was
  not the current tank (21:21:27–21:25:15).
- DI cooldown owner flipped between two clerics within 14 s (21:44:00 vs 21:44:14).
- Five "You gained raid experience" lines at 21:41:27–21:42:05 while nothing on the card died (cause unknown (?)).

## Suggested fixes, in priority order

1. Read the server's council lines ("crumbles into lifeless stone", "Half of the Rathe Council", "speak through
   the towering Avatar of Earth") as authoritative counts. On the Avatar line, mark all 12 dead, stop every
   respawn timer, and switch the card to an Avatar view with the 35-minute limit.
2. Take the dead councilman's id from the Zeal death event when there is one, and guess by HP only without it. Count
   a councilman dead from a 0% reading plus a matching raid-XP or slain line, instead of waiting for someone to target
   it; start "12th within" from the first real death.
3. Show "hate wiped – re-mez" when a mez clock hits 0:00, stop the clock when the councilman takes or deals
   melee, and show mez state on every MEZ OK row.
4. Clear a root timer on "root has broken", and flag held councilmen whose slow or root has run out.
5. Let the CH chain go idle (no "missed slot" or "no calls" alarms) when the main tank is healthy and no mob is
   engaged.
6. Add a marker for the "You will not evade me" shout (which raider, which councilman), on the card and the Map, and
   a summon-tank line per parked councilman.
7. Show the mez lead's tag number beside each row, from the `ZEALTAG` lines, and carry the card's number and colour onto
   the Map's council markers.
8. Never take "Target" in a CH call as a main-tank name.
