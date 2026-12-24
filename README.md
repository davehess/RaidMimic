<p align="center">
  <img src="apps/mimic/assets/icon-256.png" alt="Raid Mimic" width="120">
</p>

# Raid Mimic

**Damage, boss debuffs and timers, on your screen while you raid.**
Free overlays built from the log your game already writes, for EverQuest on Project Quarm.

[![release](https://img.shields.io/github/v/release/davehess/raidmimic?label=release)](https://github.com/davehess/raidmimic/releases/latest)
[![tests](https://img.shields.io/github/actions/workflow/status/davehess/raidmimic/test.yml?branch=main&label=tests)](https://github.com/davehess/raidmimic/actions/workflows/test.yml)
[![license](https://img.shields.io/github/license/davehess/raidmimic)](https://github.com/davehess/raidmimic/blob/main/LICENSE)
[![site](https://img.shields.io/badge/site-raidmimic.com-8A2BE2)](https://raidmimic.com)

**[Download Mimic for Windows](https://github.com/davehess/raidmimic/releases/latest)** · [raidmimic.com](https://raidmimic.com) · [Set it up](https://raidmimic.com/setup) · [Try the guild demo](https://raidmimic.com/demo/raid)

No guild, account or password needed to start. Windows is the supported target; Linux and Steam Deck is experimental.

---

## On your own PC

Everything here runs from your own machine and your own EQ log. No server, no sign-in.

<p align="center">
  <img src="web/public/raidmimic/shots/canvas-overlays.webp" alt="The Mimic canvas: the standard overlays (damage, target debuffs, timers) laid out on one screen over the game." width="760">
</p>

### Map

Spawn points with their respawn timers, the aggro ring of each mob, the path a pulled mob has walked, you and your raid as dots. A blind view puts a radar beside the map or over it.

<img src="web/public/raidmimic/shots/map.webp" alt="The Map overlay in Plane of Nightmares: spawn points with red aggro circles, a pulled mob whose circle has followed it away from its spawn point, the player arrow and raiders as dots, and a timers list." width="760">

*Wall lines: EQEmu maps (GPLv2+, © EQEmulator.NET, AX-Classic and ProjectEQ).*

### Target Info

Stats, loot and spells for what you have targeted. Every debuff on the mob with a draining bar and the time left, whether it is slowed, its resists and how it hits. For a quest NPC: what to say, what to hand in, who is next.

<img src="web/public/raidmimic/shots/target-stats.webp" alt="The Target Info overlay on a nightstalker: a slow timer, observed debuffs with a draining bar each, armour class and resists, and chips for its special abilities." width="520">

### Damage meters and threat

The fight as bars or as a table, pets counted under their owner, your own row always on screen. DPS and Tank tabs, plus a threat meter.

<img src="web/public/raidmimic/shots/dps.webp" alt="Two damage overlays side by side: ranked bars split into swings, procs and spells, and a table of damage, share and damage per second, with pets folded into their owners." width="760">

### Triggers and timers

Log-line triggers that speak, flash and start a countdown you can see over the game. Zone and boss timers, and a boss timeline for linked pairs. The Timers canvas lays your trigger visuals out on one screen-sized overlay.

<img src="web/public/raidmimic/shots/timeline.webp" alt="The trigger overlay: three countdown timers and a timeline strip of recent boss deaths with the gap between them and a countdown to the next boss in the pair." width="620">

### Charm, pets, melody and the rest

- **Charm tracker and pet tracker**: counts the break, shows the pet's buffs, with the pet on the damage meter.
- **Buff queue**: who needs what, by your class. Cures show the counter type.
- **CH chain**: the Complete Heal rotation on the tank, with a gap warning the moment a heal is late.
- **HUD**: your own health, mana, endurance, experience per hour, song, target and group in one panel, or as a ring.
- **Chat, /who, melody and rolls** windows.
- **UI Studio**: back up your EQ window layout, hotkeys, chat tabs and `eqclient.ini`.
- **Zeal and UI pack updater** in Settings.

<img src="web/public/raidmimic/shots/ch-chain.webp" alt="The CH Chain overlay for a tank: a gap warning banner, four numbered cleric slots each with mana and a cast bar, and a countdown to the next slot." width="300"> <img src="web/public/raidmimic/shots/hud-box.webp" alt="The Box view of the HUD for a bard: health, mana and endurance bars, experience per hour, the song being sung, the target and group." width="300">

### Yours alone

- **Local-only mode**: the overlays work with no account.
- **Private by construction**: officer chat, tells, group chat and custom channels are filtered on your PC and never leave it. Bank and coin are stripped from gear exports on your machine. Details: [`docs/PRIVACY.md`](docs/PRIVACY.md) and [raidmimic.com/privacy](https://raidmimic.com/privacy).
- **Updates itself.** Mimic bundles its own Node runtime, so there is nothing else to install.

*The captures above are the real overlays, drawn on made-up data: every raider name is invented.*

---

## With a guild server

Sign in to a guild running the bot and website and more switches on. Everyone's Mimic feeds it and reads from it.

| You get | What it does |
|---|---|
| **Merged parses and raid review** | Every raider's parse of the same fight merged into one, with a raid night review, replay and spectator. |
| **Guild triggers** | Officers publish a trigger once; every raider has it within minutes. |
| **Shared Target Info** | See who has cast what on the mob, from the whole raid, not just you. |
| **Raid-wide queues** | Buff, debuff and cure queues built from every raider's state, with the raid roster and buffs on one board. |
| **Command Center** | Healer mana, who needs a cure, who still has to hail for the flag. |
| **Raid timers and boards in Discord** | Kill cards, respawn timers and spawn alerts, edited in place. |
| **DKP and loot** | Sealed bids from the dashboard, loot announcements, OpenDKP sync. |
| **Settings that follow you** | Your Map settings on every PC, with a separate set per character if you want one. |
| **Roster and attendance** | Raid ticks and who was there, from the same raid. |
| **Your pages** | `/me` for your characters, tells, buffs and stats; character, boss and leaderboard pages. |

<p align="center">
  <img src="web/public/raidmimic/shots/cc.webp" alt="The Command Center overlay: the target's health, a hail board, healer mana bars and cure requests." width="260">
  <img src="web/public/raidmimic/shots/replay.webp" alt="The replay board: a raid night as a timeline of fights, with the raiders moving on the map." width="480">
</p>

See the site without signing in:

- [wolfpack.quest/about](https://wolfpack.quest/about): how a timer bot grew into a raid platform.
- [wolfpack.quest/mimic](https://wolfpack.quest/mimic): the Mimic page on a live guild site.
- [wolfpack.quest/roadmap](https://wolfpack.quest/roadmap): what shipped and what is next.
- [wolfpack.quest/pop/events](https://wolfpack.quest/pop/events): Planes of Power event pages.
- [raidmimic.com/demo/raid](https://raidmimic.com/demo/raid): a click-through of an invented guild.

Wolf Pack was the first guild to run the server side. You can run your own for free: [free and self-hosting](docs/setup/pricing.md), [what it costs to run](https://raidmimic.com/costs).

---

## Get started

1. **Download** the installer from the [latest release](https://github.com/davehess/raidmimic/releases/latest) ([betas](https://github.com/davehess/raidmimic/releases)). Setup help: [raidmimic.com/setup](https://raidmimic.com/setup).
2. **Run it.** Pick your EQ folder and launch. The dashboard's Setup Checklist tells you if anything needs attention.
3. **Join a guild** (optional): sign in with Discord.

Running a guild?

- [Discord bot setup](docs/setup/discord-bot.md): install, channel layout, deployment, permissions.
- [Parser setup](docs/setup/parser.md): stream a log without Mimic.
- [Bot commands](docs/setup/commands.md)
- [Free and self-hosting](docs/setup/pricing.md) and [`docs/SELFHOSTING.md`](docs/SELFHOSTING.md)
- Contributors: [`CLAUDE.md`](CLAUDE.md) is the architecture map and release playbook.

Timer data from [PQDI.cc](https://www.pqdi.cc/instances). If this saves your raid some grief, you can [buy the maintainer a coffee](https://ko-fi.com/davehess).

---

## License

**Free and open source under the GNU Affero General Public License v3 or later
(AGPL-3.0-or-later).** Run it for your guild for free, no time limit. The
software is not for sale.

If you modify it and let other people use your version **over a network**, you
must offer them your source (AGPL **§13**). Hosting a modified version
commercially without publishing your changes needs a separate commercial
license: open an issue titled "Commercial license".

Binding text: [`LICENSE`](LICENSE). Plain-language version: [`docs/LICENSING.md`](docs/LICENSING.md).

*EverQuest is a registered trademark of Daybreak Game Company LLC. This is an unofficial, non-commercial fan-made companion for Project Quarm, and is neither affiliated with nor endorsed by Daybreak Game Company LLC.*
