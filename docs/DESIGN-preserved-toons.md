# Preserved toons: seeing and visiting characters without the game client

Status: **proposal, nothing built** (2026-12-17). Options are on the Decision Desk, card `preserved-toons` (when: month).
Decision log: §728 (the proposal and the Desk answer), §727 (the day's Desk picks).

The guild lead, 2026-12-17: *"a visualization on raidmimic in general that lets people preserve their toons and interact
without being in the game"*. It grew out of a life-sim prototype of the build pipeline and the work on raid replay,
invite passes and alliance planning (§721).

## 1. What a toon is made of today

Measured against the live database on 2026-12-17 (285 active characters).

| Part | Where | Source and freshness | Coverage | Gate |
|---|---|---|---|---|
| Name, race, class, rank | `characters` | roster sync | all 285 | `exclude_from_stats`, `hidden_from_lists` |
| Level, guild | `who_observations` (newest) | agent /who | seen characters; anonymous ones carry neither | signed-in |
| Deity, AAs | `characters.deity_id`, `character_aas` | Quarmy export, snapshot | 124 exports, 114 with AAs | `exclude_inventory` |
| Worn gear + bags | `character_gear` (~44 rows a character) | Quarmy export, re-read on change | 295 names | owner, officer, or `show_inventory_publicly` (**4 of 285 have it on**) |
| Bank | `character_inventory` | `/output inventory`, snapshot | 180 | same |
| Spellbook | `character_spellbook` | spellbook file | 123 | same |
| Worn-set history | `character_worn_sets` | derived per upload | | `exclude_inventory` |
| Look | `raid_night_appearance` (one row per raider per night per look) | gear models + tints, /who race | 61 nights since 2026-10-06; armour material for 1,545 of 4,619 rows | service role only |
| PoP flags | `pop_flags` | log lines, Zeal flag file | agent users | per character |
| Keys, lockouts | `character_keys`, `character_lockouts` | `/keys`, `/sll` | owners who ran them | `show_quests_publicly` |
| Attendance, DKP, loot | `raid_attendance_ticks`, OpenDKP mirror | Zeal roster, OpenDKP | guild members | opted-out shown as class + number |
| Fights | `encounter_players`, `contributions.raw_parse` (deaths, ability detail) | agent uploads | per fight | GUILD scope (`combatAccess`) |
| Live state, last position | `character_live_state` (zone, buffs, loc) | Zeal pipe, live | Mimic users | |
| Movement | `raid_track_minutes` (one row per minute, 3 s frames: x, y, z, heading, HP) | raid roster, kept forever, archived on Tower | 61 nights, ~264 minutes and ~4.7 MB a night | service role; opted-out never written |

**Does not exist:** gender, face, hair and beard (the columns exist; 0 of 4,619 rows are filled, no writer); skills, base
stats, real faction values, bind point; one "current look" row per character; any avatar or sprite; any signed-out
character page; which server a character is on.

## 2. What the data says before any option

- **Gear inspection collides with today's default.** Worn gear is shown only to the owner, an officer, or when the owner
  turned `show_inventory_publicly` on, and 4 of 285 have. A card that shows worn gear to every member changes a privacy
  default. That is the guild lead's call (a follow-up on the card), not something a design slips in.
- **The figure can only be built from race and gear.** No face, hair or gender is captured, so a sprite is a build (by
  race size), armour colours (from worn-gear tints) and a held item (by class). Because the colours come from gear, a
  character whose gear is hidden gets plain colours.
- **Preserved means "last known".** Gear and spellbook tables hold the newest snapshot; history survives only in
  `character_worn_sets` and the per-night looks. Movement is the one record kept whole.
- **A hangout competes with Discord**, which is already where the guild talks. Presence has no plumbing on the site (no
  Supabase Realtime; one relay WebSocket for raid watching), and site chat would be a new kind of member-written text to
  moderate and to cover in `/privacy`.
- **raidmimic.com cannot read Wolf Pack's tables** (§358, §460): the commons is a separate project that is not built. A
  community version can only show a card the owner publishes from their own PC.

## 3. Shared by every option

- **Art: original sprites only.** One generated pixel figure per character: three builds (small, medium, large, picked by
  race), armour colours from the worn items' tint values, one held item by class. Nothing traced from or modelled on the
  game's art, no race-specific model shapes. Drawn once per look (`lookHash`) and cached as a small image. The Mimic
  replay's figures built on the player's own PC from their own game files (§663) are a separate, local-only feature and
  are not used here.
  ⚠ **This replaces §347 for these surfaces, if picked.** §347 (2026-10-15) chose figures stylized from screenshots of
  each raider's own character, kept members-only because they are derived from the client's art. The 2026-12-17 brief
  says original sprites only; the card asks which rule holds.
- **Privacy, enforced at read time**, because other raiders' agents still store opted-out characters by name:
  `exclude_from_stats` → no card, absent from any room, "Class N" in a replay; `exclude_inventory` → no gear, plain
  colours, and "Class N" in a replay as today (§356); `hidden_from_lists` → no listing, no room; `show_inventory_publicly` keeps governing bags, bank and
  spellbook. Alt families are never shown or linked. `combatAccess` (GUILD) gates fight numbers.
- **Where:** wolfpack.quest, members only. raidmimic.com later, own card only.

## 4. Options

Costs: build (time to get right) · maintenance (how much it breaks) · runtime (reads, mobile weight) · change (how painful
to revise).

### A — Toon card: a page per character you visit, inspect and leave a /cheer on
`/character/<name>` gains a figure on a plinth, worn gear (gated as in §2), PoP flags, raid nights, last zone, a
"watch me in a raid" link and a guestbook of emotes. No live service.
- Build: ~4–6 days (sprite generator, card, guestbook table, gates). Maintenance: low, it reads existing tables.
- Runtime: ~30 KB a visit (gear ~44 rows, flags, counts) plus a ~2 KB cached image; cached 10 minutes.
- Change: low; each section stands alone.

### B — Pack hall: a room where members' toons stand, walk, emote and chat
A top-down room; online members walk and emote with speech bubbles, offline toons rest faded where they left off; click
anyone to inspect (A's card as a popover).
- Build: ~12–18 days (room, movement, presence on the relay, emote and chat rules, phone layout).
- Maintenance: high (presence service uptime, moderation, abuse, sync bugs).
- Runtime: ~60 KB on entry (25 toon summaries) plus one relay socket per visitor; presence costs no Supabase egress if it
  stays on the relay; polling instead would be the expensive path.
- Change: high; the room's state protocol is hard to revise once people use it.

### C — Raid reel: the existing replay, starring your toon
The raid session replay draws figures instead of dots, follows you, and jumps to your moments (engage, your death, the
kill) from the fight records.
- Build: ~5–8 days (replay, map and share swap already exist).
- Maintenance: medium; it rides the replay format.
- Runtime: ~18 KB a minute of replay: ~270 KB per 15-minute window (the replay's window), ~4.7 MB for a whole night.
- Change: medium.

## 5. Recommendation

**A first, then C, both on the same sprite; B only if A shows people visit.** A is where "preserve" lives and costs
almost nothing to run; C is the most striking piece but needs A's sprite anyway, so the order costs nothing. B is the
riskiest: it duplicates Discord's job, needs presence and moderation, and an empty room is worse than none. Gate it on a
number, for example members visiting cards weekly over a month.

## 6. Open follow-ups (on the Desk card)

1. Worn gear on the card: owner opts in, asked once on `/me` (recommended), or all members by default with a hide switch.
2. Guestbook: emotes only (recommended), emotes plus short text, or none.
3. raidmimic.com: later, own card only from your PC (recommended), or not at all.
4. After A: C (recommended) or B.
5. Figures: original generated sprites everywhere on the site, replacing §347's stylized screenshots (recommended), or
   keep §347 for the members-only replay and use original sprites only on cards.
