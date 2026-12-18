# Gemini prompts 16 and 17: the other races, each in a class it can actually play

Attach one of the existing character sheets (the human warrior/cleric row) to every prompt for style and scale.
Every pairing below is a legal race/class combination on the server (classic through Planes of Power).

| # | Race | Class | Why this one |
|---|---|---|---|
| 1 | Barbarian | Shaman | the classic barbarian caster |
| 2 | Erudite | Enchanter | robed scholar, the Erudite look |
| 3 | Wood elf | Ranger | bow, leathers |
| 4 | High elf | Cleric | white and gold plate, mace |
| 5 | Dark elf | Necromancer | the iconic dark elf |
| 6 | Half elf | Bard | lute, a mixed look between human and elf |
| 7 | Dwarf | Paladin | short, broad, hammer and shield |
| 8 | Troll | Shadow knight | huge, dark plate, two-handed blade |
| 9 | Ogre | Warrior | biggest body, crude plate, club |
| 10 | Halfling | Druid | tiny, barefoot, scimitar and leaves |
| 11 | Gnome | Magician | tiny, goggles, a small earth pet stone in hand |
| 12 | Iksar | Monk | lizard-folk, wraps, no weapon |
| 13 | Vah Shir | Warrior | cat-folk, hide armour, axe |

## Prompt 16 (races 1 to 7)

> Isometric game sprite sheet, 2:1 dimetric projection, transparent background, no text, no ground shadows except a soft
> grey oval under the feet, same painted style, line weight and lighting as the attached sheet. Seven ORIGINAL fantasy
> adventurers, one per column, each standing at full height, drawn to the scale of the attached figures (a human is the
> reference height): (1) a tall, broad northern barbarian shaman in furs with a bone-and-feather totem staff, braided hair;
> (2) a tall, blue-skinned scholarly erudite enchanter, bald and high-browed, in flowing violet robes with a glowing focus
> crystal; (3) a slim wood elf ranger in green and brown leathers with a longbow and quiver; (4) a tall, fair high elf cleric
> in white and gold plate with a holy mace and a sun symbol; (5) a slender dark elf necromancer, grey-blue skin and white
> hair, in black and purple robes holding a skull-topped staff; (6) a half elf bard in a bright travelling doublet with a
> lute on a strap; (7) a short, very broad dwarf paladin in silver plate with a warhammer and round shield, big braided
> beard. Top row: each facing down-left. Bottom row: the same seven seen from behind, facing up-right. Keep each figure
> separate with clear space around it. Output 2048 x 1024 px.

## Prompt 17 (races 8 to 13)

> Isometric game sprite sheet, 2:1 dimetric projection, transparent background, no text, no ground shadows except a soft
> grey oval under the feet, same painted style, line weight and lighting as the attached sheet. Six ORIGINAL fantasy
> adventurers, one per column, each standing at full height, drawn to the scale of the attached figures (a human is the
> reference height): (1) a huge green-skinned troll shadow knight, a head taller than a human, long arms, in spiked black
> plate with a two-handed sword; (2) a massive ogre warrior, the biggest of all, in crude riveted plate with a spiked club;
> (3) a small halfling druid, waist-high to a human, barefoot, in a leaf-green tunic with a curved scimitar and a sprig of
> oak; (4) a tiny gnome magician, waist-high to a human, with goggles on its forehead, patched robes and a floating small
> rock elemental at its shoulder; (5) a lean lizard-folk monk with scaled green skin, a short tail and simple cloth wraps,
> fists raised, no weapon; (6) a tall cat-folk warrior with striped fur, a feline face and tail, in hide and bronze armour
> holding a broad axe. Top row: each facing down-left. Bottom row: the same six seen from behind, facing up-right. Keep each
> figure separate with clear space around it. Output 2048 x 1024 px.

## Prompt 18 (next, not yet run, 2026-12-18): attack frames and the two missing humans

> Same style and layout as the previous race sheets: transparent background, two rows (male top, female bottom), no ground
> shadow, figures not touching. (1) An attack sheet for each race set (barbarian, erudite, wood elf, high elf, dark elf, half
> elf, dwarf, troll, ogre, halfling, gnome, iksar, vah shir): 3 frames swinging toward the viewer (down-left), then 3 swinging
> away (up-right), same outfit and weapon as its standing sheet. (2) A human druid and a human magician, full set: front,
> back, side profile facing left, walking away.

What the full race sets (received 2026-12-18) became: `web/public/tribunal/<race>{,R,S,B,F,FR,FS,FB}.webp`, cut with
`scripts/tribunal/slice_cols.py` (transparent sheets; `slice_race.py` with `NOSHADOW=1` where props touch, e.g. the
barbarian's staffs). Never run the grey-oval cleanup on a transparent sheet: it erased the dark elf's white hair.

What I'll do with them: the hall's workers and the parties draw a race as well as a class, picked so every pair is one the
server allows (a halfling is never a necromancer), and the big races are drawn bigger. Side views and attack frames for
the new races can follow once these read right.
