# Report: Mimic Tripwire threat-meter test, 2026-12-13

First graded run of the per-mob threat model (`docs/DESIGN-hate-model.md`) against the server's own hate lists, using
Mimic Tripwire (`scripts/mimic-tripwire.js`, runbook `docs/RUNBOOK-mimic-tripwire.md`) on a private EQMacEmu test
server. Players were level-65 test characters (one per class below), all invulnerable except the tank during the heal
pull. Nothing was uploaded anywhere.

## TLDR

- The harness works end to end: the server writes truth once a second, Tripwire merges every client's view, the grader
  scores it. The numbers below are real, but this was one run of 11 pulls.
- **Melee hate is about 2x too high in the model** on every melee class tried (WAR, MNK, ROG): ratios 1.9 to 3.2.
- **Spell hate is mostly right**: slow, snare and DoT match the server within 2%; a mez+Tash pair is 24% high; two
  normal nukes are 2x high; a fully resisted nuke is 24% high.
- **Two things the model does not do at all**: healer hate (server 987, model 0) and pet hate (server 566, model 0 for the
  pet's entry).
- Feign Death, evade and the bard song are **inconclusive**: the run did not exercise them cleanly (details below).
- The grader headline (4 of 148 rows within tolerance, 128 "missed entirely") is dominated by one server behavior, not
  by model failures: see "The 20-hate baseline".

## Setup that mattered (so the next run starts clean)

1. **One mob name per pull.** The model keeps one list per mob *name*. Reusing a name across pulls (even for a freshly
   spawned mob) carries the old list over and corrupts the comparison. This run used 16 cloned test mobs with unique
   names (2,000,000 HP, rooted, aggro radius 0, one with 1000 magic resist for the resisted-nuke pull). A heal re-run
   that reused a name had a contaminated model number for the tank; the healer's server number is unaffected.
2. **Server-side script.** `scripts/tripwire/tripwire_hate.lua` is hooked from `global_player.lua`
   (`event_enter_zone` starts a 1 s timer; `event_timer` calls the module). The timer only starts when a character
   enters a zone, so each client must zone once after quests are reloaded. Moving a character into the *same* zone does
   not fire the event.
3. **Containerized servers.** If the zone process runs in a container, `M.OUT_DIR` must be a path the container can
   write that is also visible to the machine running Tripwire (a mounted quests folder worked). A host drive path does
   not exist inside the container, and the module's `pcall` swallows the error silently.
4. **Logs folder.** Tripwire reads `<eq-dir>/Logs/eqlog_*.txt`. Clients that write their logs directly into the client
   folder need a separate directory containing a `Logs` link to it, passed as `--eq-dir`. Tripwire stays read-only.
5. **Pipes.** The pipe-reading side found all 11 clients; a hub that lists clients needs a restart to see one that
   logged in later.
6. **Heal pull needs a hurt tank.** A heal on a full-health target produced no hate. Damage the tank first.
7. **Pets.** A GM-made pet (`#makepet <pet type>`) works as a pet-tank test and attaches to the owner.

## Method

Each pull used a fresh unique-named mob and one or more actors, with times written to a local pull log. After each
pull the mob was removed. Server truth is `tripwire-hate-<date>.jsonl` (one line per engaged NPC per second, with hate,
damage and the melee-range `bonus` per entry). Model values come from the 3-second merged view file. The table below
compares each actor's **peak** model value with its **peak** server value on that mob.

| Pull | Actor(s) | What happened | Model | Server | Model / server |
|---|---|---|---|---|---|
| P1 | WAR | melee only, 30 s | 3930 | 1919 | 2.05 |
| P2 | WAR | melee 15 s, one taunt, melee 15 s | 4958 | 2448 | 2.03 |
| P3 | WIZ | two normal nukes | 8712 | 4404 | 1.98 |
| P3b | WIZ | one nuke on a 1000-MR mob (full resist) | 2740 | 2212 | 1.24 |
| P4 | SHM | slow | 1200 | 1220 | 0.98 |
| P4 | RNG | snare | 1200 | 1220 | 0.98 |
| P4 | ENC | mez then Tash | 2410 | 1948 | 1.24 |
| P5 | DRU | DoT, 6 ticks | 1920 | 1940 | 0.99 |
| P6 | CLR | two heals on a hurt tank | 0 | 987 | 0 |
| P8 | WIZ pet | pet attacks, owner idle | 0 | 566 | 0 |
| P9 | MNK | melee, Feign Death, stand | 2087 | 949 | 2.20 |
| P9 | ROG | melee, hide | 4600 | 2002 | 2.30 |
| P10 | WAR | two adds, tank on one, rogue on the other | 9363 | 2973 | 3.15 |
| P11 | MNK | melee, zone out 20 s, back, melee | 2967 | 1259 | 2.36 |
| P11 | WAR | same fight, stayed in zone | 16490 | 5462 | 3.02 |

Not run or not usable: bard song (P7, the bard client was offline for the first pass; the re-run recorded no hate at all
on the server, so it tells us nothing), Shadow Knight harm touch (optional, skipped).

## Findings

### 1. Melee is about double (high confidence for direction, moderate for the exact factor)
Same ratio across three classes and several pulls: 2.0 to 2.4 for single-target fights. The two multi-mob and zoning
pulls drift higher (3.0 to 3.2) as the fight gets longer. Server melee hate on a 30 s tank fight was 1919 with
`damage` 2647, so the server is not close to 1:1 damage either way. Candidate causes to check first:
- the model counts each swing as damage plus a flat per-hit hate, where the server adds only one of them;
- double counting when Zeal melee records and the log both report the same hit (the runbook notes the watched
  character's own swings are exact only when melee records are on);
- off-hand and kick/bash-type hits counted at a higher weight than the server uses.

A fixed per-class scale would hide the problem; the ratio changing with fight length (3.0 to 3.2 on the longest pulls)
suggests an accumulating over-count, not a constant factor.

### 2. Spell hate: standard-hate spells and DoT are right; nukes are not
- Slow and snare: model 1200, server 1220 (the server adds a small per-cast amount on top of the 1200 standard value).
- DoT: model 1920, server 1940, so tick handling is correct.
- Two nukes: model 8712 against server 4404. Each cast adds the spell's hate value on the server, but not twice what the
  model adds. Check whether the model is adding both the spell's own hate and a damage-based amount.
- Full resist on a 1000-MR mob: server 2212, model 2740. On this server a resisted nuke still gave hate (the earlier
  Sunstrike measurement agrees: hate is the spell's fixed value, not the damage dealt), so the model's resist handling
  is not the main error here, the base value is.
- Mez then Tash from one caster: 2410 against 1948. One of the two spells is over-counted by roughly 460.

### 3. Missing entirely: healer hate and pet hate
- Healer: the cleric got 987 on the mob from two heals; the model had no entry for the cleric on that mob (model 0).
  The runbook says half of heal hate reaches each mob on average; here the model produced nothing, so either heals are
  not attributed to mobs that are not on the healer's own list, or the model needs the healed target's hate list.
- Pet: the pet's own entry (server 566) was not on the model's list. Owner attribution for pet hate is not modelled.

### 4. The 20-hate baseline (explains most of the grader's "missed entirely")
On this server, when a mob is spawned and engaged, **every client within range gets a hate entry of 20**, including
characters that never attacked or cast. Their entries sit at 20 for the whole fight (plus the usual `bonus` field for
those in melee range). The model has nothing for them, so the grader reports 118 to 128 rows as "model 0, server 20".
This is a server rule, not a model failure, but it matters in two ways:
- the grader should treat server hate <= 20 with no actions as a baseline, not a miss, or the headline number is
  meaningless;
- if the model is meant to predict who a mob turns to when the top target dies, those 20s are real list members.

### 5. Feign Death, evade, bard: not concluded
- FD: the monk's hate stopped rising after the FD/stand sequence (949 flat), so something took it out of the fight, but
  the server file never showed `feigned: true`. Either the doability slot used did not fire FD or the stand came too
  fast. Needs a dedicated pull with a longer FD and a poll of the server's feigned flag.
- Evade: the rogue's hate kept rising after the hide ability was sent, so evade probably did not trigger (a hide slot
  number was assumed from a playbook). Needs a confirmed in-game message before judging the model.
- Bard song: no hate recorded on the server for the song pull (the song may not have landed). Needs a pull where the
  song is confirmed running in the client log.
- Taunt: the pull included a taunt, but the model/server ratio did not change across it (2.0 before and after), so the
  taunt's own hate is too small to read in a 30 s melee fight. A taunt pull needs the tank to start at low hate.

## What to do with this

1. Find the melee over-count (finding 1) first: it affects every fight and the ratio grows with time.
2. Fix nuke hate (finding 2), then re-run P3.
3. Add healer and pet attribution (finding 3), or document that they are not modelled yet.
4. Teach the grader the 20-hate baseline (finding 4) so its headline number means something.
5. Re-run P6 (heals) with a unique mob name, and P7/P9 with each action confirmed from the client log before the pull
   is judged.

## Artifacts (not in this repo)

The raw files name the test characters and stay with the person who ran the test: the grader output, the merged view
(3 s), the server truth file, the pull log with times. The numbers above are all derived from those files.
