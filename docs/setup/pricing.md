# Free and self-hosting

Back to the [front page](../../README.md). The same on the site: [raidmimic.com/#pricing](https://raidmimic.com/#pricing).

Nothing is sold.

## Two things

| | What it is | Who runs it |
|---|---|---|
| **Raid Mimic** | The Mimic app, plus live group and raid sharing between people running Mimic, on any guild. Free. | The app runs on your PC. We run the sharing for the server. |
| **Your own guild site** | Your guild's website, Discord bot and history. Open source (AGPL-3.0-or-later), free. | You. |

### Raid Mimic

- The Mimic desktop app: overlays, triggers, and your own parses on your PC. No account needed for the overlays.
- Live group and raid sharing: damage, healing, damage taken, threat, target, group health, and the buff, debuff and charm timers each member cast. It is a free service we run, for now.
- Your PoP flags and boss kills, synced.

### Your own guild site

- The code is in this repository, under AGPL-3.0-or-later.
- A guild may run its own bot, site and database for free. Your hosting provider bills you.
- Setting it up is not turnkey yet. See [Self-hosting](../SELFHOSTING.md), [Discord bot setup](discord-bot.md) and the [License](../../README.md#license).

Guilds already started on raidmimic.com keep working, with fights kept there about 9 days.

---

## For guilds

- **Tell us about your guild:** [raidmimic.com/register](https://raidmimic.com/register)
- **Terms:** [raidmimic.com/terms](https://raidmimic.com/terms)
- **Privacy:** [raidmimic.com/privacy](https://raidmimic.com/privacy)
- **Security:** [raidmimic.com/security](https://raidmimic.com/security)

---

## Privacy

- All filtering is local. It happens on the player's PC before anything is uploaded.
- Officer chat, tells, group chat, and custom channels never leave your machine.
- Guild chat (`/gu`) and raid chat (`/rs`) are forwarded to read-only Discord channels (`#in-game-guild-chat`, `#in-game-raid-chat`).
- Only combat events from detected boss encounters are uploaded to the parse endpoint.
- Bank and coin are stripped from gear exports on your machine and never uploaded.

Details: [raidmimic.com/privacy](https://raidmimic.com/privacy) and `docs/PRIVACY.md`.

---
