# Hate and threat on Project Quarm: what we know, and what we do not

2026-12-15. The single place for what the platform knows about hate and threat. Update the GAPS table when a bench test
closes a row.

**Citations.** `srv:` is EQMacEmu `main` (`zone/…`) fetched 2026-12-15. The session could not read its commit SHA; the repo's docs pin `44afcbf` and `9e215290`, so lines may sit a few off those. `main:` is RaidMimic `origin/main` (d3c9754a); `beta:` is `origin/beta` (2843655a, agent 4.1.26). Rule defaults come from `srv:common/ruletypes.h`. **The live server's `rule_values` are not public, so a default is not a live fact.**

## TLDR

- The per-mob model on `beta` matches the server for non-damage spell hate (16 of 16 measured), the 10-minute timeout, zoning, death and Evade.
- The biggest unknowns are **rule values** the server reads from its database. Heal hate has a rule switch our docs never mention.
- Melee hate is a **fit** (one 30 s sample), and the meter ranks by raw hate, not by who the mob attacks.
- Not modelled at all: Feign Death, Divine Aura, AE taunt, proc non-damage hate, Tunnel Vision.
- All ground truth is one local server, not live.

## 1. How the server picks a target

| Rule | Cite |
|---|---|
| Entries `{hate, damage, last_hate}`; no hate added for 10 min drops the entry; new proximity-aggro entry starts at 20; first hate on an animal is 1 | srv:hate_list.cpp:1360, 993; aggro.cpp:634 |
| Skipped as targets: feigned (unless mob is Feign Death Immune), Divine Aura, mezzed, feared-no-flee. Returned at hate 0 only if nobody else qualifies | srv:hate_list.cpp:1403, 1424 |
| Past the ignore distance (default 200) skipped; past 600 units hate reads 0 | srv:hate_list.cpp:1448-1466 |
| Rank = hate + bonus. Melee-range bonus: 100 to 4,000 max HP, `(HP-4000)/75+100` to 60k, then `250+HP/100` capped 2250. +35 to the first in range; sitting bonus; entry under 20% HP gets up to 10,000 | srv:hate_list.cpp:159-166, 1262-1310 |
| If any client is in melee range, the mob attacks the top client, else the top **client in melee range** (a mob with Allowed To Tank may take a higher non-client) | srv:hate_list.cpp:1508-1518 |
| Tunnel Vision mob: hate from anyone but its target is x0.75 | srv:attack.cpp:2883-2892; ruletypes.h:517 |

## 2. Sources of hate

| Source | Rule | Cite |
|---|---|---|
| Melee swing | `baseDamage + damageBonus`, **per swing, hit or miss**; damage dealt adds 0. Off-hand `baseDamage/2` | srv:attack.cpp:980, 1041, 2024 |
| Bash, kick, backstab | the skill's base | srv:special_attacks.cpp:34-91 |
| Spell damage | sum of damage effects, added at cast; resisted casts add the same | srv:aggro.cpp:1530; spells.cpp:5315 |
| Non-damage spell | "standard" `min(maxHP/15, 1200)`, floor 25, for stun, blind, mez, charm, fear, snare, slow, AC debuff, silence and others. Fixed: root +10, each stat or resist debuff +10, all-resist +50, all-stats +70, mana drain +10, dispel +1. A spell's `HateAdded` replaces it | srv:aggro.cpp:1508-1697 |
| Instant hate (SPA 92) | added after the caps, so never capped | srv:aggro.cpp:1681, 1725 |
| Caps | pet caster 100; proc or click 400 (non-damage part); bard damage song damage only, other songs 40 vs level 20+ | srv:aggro.cpp:1700-1723 |
| Multiplier | spell and heal hate x `(100 + AA + buff + item)`, SPA 114; **not melee** | srv:aggro.cpp:1740, 1853; spdat.h:302 |
| Heals and every beneficial spell | each NPC with the **target** on its list (not pets, not feared, target not feigned): 50% to notice, within `min(ignoreDist, 500)`; mezzed or stunned NPC adds 1/4 | srv:entity.cpp:3345-3391 |
| Heal amount | on amount actually healed. **If `Quarm:VeliousEraAggroCaps`**: `1+2/3 x amount`, cap 800 (target level 50 or lower) or 1500. **Otherwise the full amount, uncapped.** Rule default **false** | srv:aggro.cpp:1765-1785; ruletypes.h:248 |
| Other beneficial | regen 1, HoT 10, slot-1 rune 2 x value, buffs under 10 become 9 (bard 2, clicky 1) | srv:aggro.cpp:1788-1842 |
| Taunt | combat range; adds the taunter at 20 if absent; success sets hate to top raw + 10 (+10 if top raw only). Taunt-immune mobs fail; a DA'd caster returns early | srv:special_attacks.cpp:1616-1712 |
| Area Taunt AA | always succeeds within 25 units and 25 z, no line of sight; hate at least top + 100 | srv:effects.cpp:968-995; aa.cpp:303 |
| Harm Touch | damage plus 20 per level over 40, max 400 | main:utils/spellHate.js:113 |
| Evade | minus `min(level x 10, 500)`; if top with over 2 haters, midpoint of #2 and #3 when lower | srv:aggro.cpp:1866 |
| Pets | own entry; adding a pet adds its owner at 0 | srv:attack.cpp:2972-2993 |

## 3. Ways to lose hate

| Way | Rule | Cite |
|---|---|---|
| Concussion, Jolt | negative instant hate (-400, -600, -500 per the catalog); floors at 1; not scaled | srv:aggro.cpp:1681; main:decisions §117 |
| Feign Death | silent success; skipped while feigned; on standing: mob under level 35 drops you, else 35% drop, else hate 64; immune mobs ignore it | srv:entity.cpp:3235-3290 |
| Divine Aura | sets invulnerable. **Halves your hate on every NPC only if `AlKabor:InvulnHateReduction`** (default false). Otherwise you keep the entry but are skipped as a target | srv:spell_effects.cpp:1220-1237; entity.cpp:3197; ruletypes.h:201 |
| Memory Blur | wipes the list; **an NPC with an engage notice cannot be wiped** | srv:spell_effects.cpp:1381-1446 |
| Zoning, death, mob death, leash | removed from every list; leash wipes and heals the mob | main:DESIGN-hate-model.md (zoning.cpp:539; attack.cpp:1707; mob_ai.cpp:1431) |

## 4. What the platform computes

| Layer | Where | Status |
|---|---|---|
| Spell hate per catalog row (`hx`) | main:utils/spellHate.js; test/spell-hate.test.js | **Measured**: 42 casts, 17 spells, local server 2026-12-11; level-65 caster |
| Raid merge | main:index.js:9062-9125 (`hate-lists`, `hate-merged`); utils/hateMerge.js | max across observers, never a sum; memory only |
| Per-mob `HateModel` | beta:packages/wolfpack-logsync/index.js:11498-11890 | below |
| Meter overlay | beta:apps/mimic/threatmeter.html | Target, All, Fight views; top row is top **raw** hate |
| Old fight-wide meter | beta:index.js:277-326 (`PROC_HATE`, `CAST_HATE`) | **Assumed**: community flat values (Provocation 1000, Bellow 2000, procs 200-700) |

`HateModel`:
- **Measured:** spells, DoT, slow, snare.
- **Fitted:** melee `K` = 0.63 from one warrior sample (`hate_swing_k`); caster x0.8 for four classes from two characters (`hate_caster_mult`).
- **From code only:** taunt, Evade, timeout, zoning, death, the 20 baseline.
- **Inferred:** scripted hate drops, from who the boss swings at.
- **Heals:** the spell's full amount at 2/3 with caps.
- **Not modelled:** Feign Death, DA, AE taunt, `HateAdded`, SPA 114 outside four classes, melee-range bonus, same-name mobs (held, §702), other raiders' zoning.
- The Tripwire run found melee and nukes about 2x high and no healer or pet rows. Fixes landed (`K`, `hx`, heal casts in 4.1.20); no re-run.

PvP "hate" boards (`commands/hateboard.js`) are a different feature.

## 5. GAPS

Confidence is in the **code path**; none is a live measurement. Bench tools: `#hatelist` (hate and bonus per entry, srv:hate_list.cpp:1718), `#logs set gmsay 3 2` (every add, §696), a 2M-HP rooted test mob with `special_abilities` set per test.

| # | Gap | Why it matters | What the code suggests | Conf. | Bench test |
|---|---|---|---|---|---|
| 1 | **Heal hate formula** | Healer rows could be off by a third; a cleric passing the tank is the "stop" call | Our 2/3 and caps hold only if `VeliousEraAggroCaps` is true (default false: full, uncapped). Also range 500, mezzed or stunned mob adds 1/4 | Med | Tank at 50%, one heal of known size; `#hatelist` the healer. Flip the rule, `#reloadrules`, repeat; 20 casts each for the 50% roll; add a mezzed mob |
| 2 | **Stun hate on a stun-immune mob** | A stun on an Unstunnable boss may or may not draw hate | Stun immunity is checked after the hate block (spell_effects.cpp:576, 1460; spells.cpp:3265). Mez, slow, fear and charm immunity go through `ResistSpell`, which also adds hate | High | Mob with ability 15, cast Stun, read the list (+1200 or +0). Repeat with ability 13 and mez |
| 3 | **Divine Aura rule on live** | Decides who the mob turns to when DA drops | Default halves nothing; entry kept, skipped as a target. `GetMostHate` ignores DA, so a taunt lands +10 over a DA'd top | Rule: low; path: high | Build hate, DA, read list and target; flip `InvulnHateReduction`. Live needs an observable (who the mob hits when DA drops) |
| 4 | **AA, item and buff hate modifiers** | A multiplier skews spell and heal hate for whole classes | SPA 114 sums AA, buff and item values; spell and heal only. Our 0.8 is a fit, not data | High path | Query `eqemu_spells` and AA rows for effect 114 (class, percent); bench with and without the AA |
| 5 | **Belly caster immunity** | Ranged casters on such bosses add 0; the meter shows them climbing | 0 hate outside combat range (aggro.cpp:1746); a resisted cast still sets 1. The ability's id was not located | High path | Mob with the ability; cast at 100 units, then in range |
| 6 | **Proc hate** | Enraging Blow and stun procs | Non-damage part capped 400, damage and instant on top. The agent never passes `proc` (beta:index.js:14208) | Med | Known proc weapon, 20 swings, compare with swings x base |
| 7 | **Melee hate vs model** | Every row | Server: `baseDamage + damageBonus` per swing, unseen in logs. `K x mean hit` is a proxy; first run 2x high | High (error) | Fixed-weapon warrior, 200 swings, three weapons; hate per swing against weapon damage; then monk, rogue |
| 8 | **Taunt chance** | A failed taunt is silent | `TauntOverLevel` default true, so "needs level over mob" is not the default. Chance: mob above a 60+ taunter `60 + 10 x diff`; else `60 x skill/(5 x mobLvl + 5) + 5 x diff`, max 60. The brief's ~60% is the cap. Model adds +10 when already top; server adds 0 | Med | 100 taunts at known skill vs levels 60, 65, 70; also while feigned, and with a DA'd top |
| 9 | **Who the mob attacks** | Meter says top raw; the mob picks a melee client first | Bonus to 2250, +35, sitting, low-HP, 600-unit zero | High | Caster with higher hate at 0, 30, 100, 700 units; read bonus |
| 10 | **Memory Blur on engage-notice bosses** | Model wipes any list | spell_effects.cpp:1389 refuses | High | Cast it on such a mob |
| 11 | **Feign Death** | Absent from the model | Silent success; stand roll 35% / hate 64; Immune Feign Death mobs ignore | High path | Tripwire's FD pull was inconclusive. FD 10 s, poll the feigned flag, 20 stands on a level 60 mob |
| 12 | **Tunnel Vision** (special 29, hidden in `mobSpecials.js`) | Off-target hate x0.75 | attack.cpp:2883 | High | Two attackers on a mob with it |
| 13 | **AE taunt, flat AA values** | We say Bellow 2000; the server sets top + 100 | effects.cpp:968 | Med | Use the AA near two mobs |
| 14 | **`HateAdded` override** (Tash, Terror) | Mez plus Tash read 24% high | aggro.cpp:1696; not in our catalog | Med | Check the column; cast Tash |
| 15 | **Small items**: buff hate (9 each, 50% notice), bard songs (2), runes, same-name mobs, non-Mimic raiders, leash resets | Add up in a long fight | aggro.cpp:1788-1842; §702 | Med | Group buff mid-pull; four same-named mobs |

## Order

1. #1 and #7 touch every fight.
2. #3, #9 and #11 decide what the mob does next.
3. #2, #4, #5, #6, #10 and #12 are single reads needing no live data.

*Not found:* `test/fixtures/threat-groundtruth/` (the design doc says "coming"; absent from `main`).
