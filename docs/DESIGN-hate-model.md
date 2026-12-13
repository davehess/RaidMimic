# Per-mob hate model (agent) — design

Status: slice 1 on `beta` as agent 4.1.12 (2026-12-11, DECISIONS §696). Spell hate scored against ground truth and slices 3
and 4 (raid-wide merge, per-mob threat meter) on `beta` as agent 4.1.14 with bot 4.1.40 (2026-12-13, DECISIONS §697). Owner surface: the agent
(`packages/wolfpack-logsync/index.js`). Ground truth: a local EQMacEmu server's `#hatelist` and Aggro log
(fixtures under `test/fixtures/threat-groundtruth/`, coming).

## Why

The agent's threat meter (`EncounterBuilder.threatBy`) is one running total per player per fight: damage at 1:1,
flat values for some casts and procs, heals at 2/3. It has no list per mob, so a taunt on one add, a mob resetting,
a death, another raider zoning or a Feign Death cannot be expressed, and several of its rules are not the server's.
This model keeps one hate list per mob, built from the server's own rules, next to the old meter. The old meter and
every overlay stay as they are until the model has been scored against ground truth.

## Server rules (EQMacEmu `9e215290`, all paths under `zone/`)

| Event | Server rule | Source |
|---|---|---|
| List shape | per NPC: entries `{hate, damage, last_hate}`; hate floored at 1 after every add | hate_list.cpp:949, 1115 |
| Melee swing | `baseDamage + damageBonus` of the weapon per swing, **hit or miss**; damage dealt adds 0 hate | attack.cpp:980, 1041, 3428 |
| Off-hand | half of the above | attack.cpp:2024 |
| Bash, kick | the skill's base damage | special_attacks.cpp:40-47, 91 |
| Spell damage | sum of the spell's damage effect base values | aggro.cpp:1530-1543 |
| DoT tick | damage per tick | spell_effects.cpp:2979 |
| Non-damage detrimental (stun, mez, slow, snare, root, fear, blind, charm, AC debuff…) | `min(mobMaxHP / 15, 1200)`, floor 25, unless the spell's `HateAdded` overrides it; a resisted spell still adds hate | aggro.cpp:1513-1597, 1693; spells.cpp:5315 |
| Damage shield | no hate | attack.cpp:3419-3424 |
| Heal | `1 + 2*healed/3`, cap 800 (target level ≤ 50) or 1500; each NPC with the healed player on its list has a 50% chance to notice, and then adds the full amount | aggro.cpp:1749-1884; entity.cpp:3344-3390 |
| Taunt | needs taunter level > mob level; any attempt adds the taunter at 20 if absent; success sets hate to top raw + 10 (or +10 if already top raw); success shows only as the mob saying `I'll teach you to interfere with me <name>.` | special_attacks.cpp:1616-1722 |
| Rogue Evade | success (`You have momentarily ducked away from the main combat.`) subtracts `min(level*10, 500)`; if the rogue is the mob's target and it has more than 2 haters, hate becomes the midpoint of #2 and #3 when that is lower | aggro.cpp:1866; client_packet.cpp:6340 |
| Feign Death | success is silent and the entry is skipped while feigned; on standing, a mob under level 35 drops the player, otherwise 35% drop, else hate = 64; failure prints `<name> has fallen to the ground.` | client_packet.cpp:4690-4731; entity.cpp:3238-3277 |
| Memory Blur | wipes the mob's whole list on success | spell_effects.cpp:1381-1446 |
| Harmony, Lull, Pacify | no hate change | spells.cpp:3253 |
| Zoning (incl. evac, succor) | removed from every list in the zone | zoning.cpp:539, 608; entity.cpp:2786 |
| Player death | removed from every list; a rez clears aggro | attack.cpp:1706; client_packet.cpp:7981 |
| Mob death | list wiped | attack.cpp:2437 |
| Leash | list wiped, mob healed and sent home | mob_ai.cpp:1431-1442 |
| Timeout | entry with no hate for 10 minutes dropped | hate_list.cpp:1346 |
| Pets | pet has its own entry; adding a pet adds its owner at 0 | attack.cpp:2972-2993 |
| Rampage order | the order players were first added to the list, not hate order | mob_ai.cpp:2816, 2875 |
| Who the mob attacks | top of `hate + bonus`; a melee-range bonus (100 to ~2250 by mob HP), +35 for the first in range, and a client in melee range beats a higher-hate one out of range | hate_list.cpp:159-166, 1262-1514 |

## What a log cannot see, and what the model does instead

| Gap | Slice 1 |
|---|---|
| Weapon base damage of other players | estimate per player from their largest observed melee hit (`max hit × k`, `k` tunable, default 0.5); marked `est` |
| Off-hand swings | the observer's own: from Zeal's optional melee pipe message (type 11, `PipeMelee`), which tags each swing's hand, so an off-hand swing counts half; everyone else's, and the observer's when the message is absent, are not told apart and count as main hand (agent 4.1.13) |
| Mob max HP | the agent's mob-info cache when it has the mob, else the old flat 120; marked `est` |
| Which mob noticed a heal | expected value: half the heal hate on every list holding the healed player |
| Feign Death success and standing up | not visible in general; entries stay as they are (marked TODO until fixtures show what the client logs) |
| Other raiders zoning | not visible from one log; only the uploader's own zoning |
| Melee range, positions | not used; the model ranks by raw hate |
| Same-name mobs | one list per name until the spawn id rides with the event |

## Slice 1 scope

- A `HateModel` in the agent, fed from the same events as the old meter, with no upload, overlay or meter change.
- `GET /api/state` gains `hate` (per mob: entries sorted by hate, `top`, rampage order); a dev route `GET /api/hate` serves the same.
- Tests per category with synthetic log lines now; scored against `#hatelist` fixtures when they land.

## Later slices

2. Calibrate against the fixtures. **Spell hate done (2026-12-13):** the bot computes each detrimental spell's server hate
   from its catalog effects (`utils/spellHate.js`, a port of `CheckAggroAmount` and `CalcSpellEffectValue_formula` at
   EQMacEmu `44afcbf`; served as `hx`), and all 16 spells measured on the local server match (`test/spell-hate.test.js`).
   The agent counts an own cast at that value when it starts (a resisted cast is not counted again, a fizzle is handed
   back, and the nuke's own damage line adds nothing). Still to calibrate: the swing estimate, heal noticing, Feign Death,
   Memory Blur, the spell `HateAdded` override (not in our catalog), and AA/item hate modifiers.
3. **Done (2026-12-13):** each agent POSTs its own lists every 3 s during a fight (`/api/agent/hate-lists`, memory only);
   `GET /api/agent/hate-merged` merges per mob (`utils/hateMerge.js`: a player's own upload wins, else the highest
   observer's). Still to do: the mob's actual melee target, and a per-fight record.
4. **Done for the threat meter (2026-12-13):** `threatmeter.html` Target / All / Fight views from `/api/state.hateView`
   (`_hateViewLive`: the merge with this agent's live lists laid over it, your target first). Mob Info is still to do.
   The top row is top *raw* hate: the melee-range bonus the server adds when choosing whom to attack is not modelled.
