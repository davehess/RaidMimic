---
paths:
  - "packages/wolfpack-logsync/**"
  - "index.js"
  - "utils/**"
  - "web/lib/**"
  - "docs/raid-notes/**"
---

# Game mechanics

**Mechanics come from the server's scripts and our database, never from guides.** Timers, windows, adds, emotes and leashes come from
`SecretsOTheP/quests`, cited as `<file>.lua:<lines>` at a pinned commit, and from the `eqemu_*` mirror. A guide is a lead to check; a
claim only a guide makes is marked unverified. PQDI answers only on `www.pqdi.cc`.

**Raid lockouts are ENGAGE locks, not loot locks.** A locked character who engages is teleported out of the zone: no fight, no loot. It
is per character, so usually an alt. The useful question comes before the pull: who in tonight's raid is locked. Never write "loot
lockout" in the UI.

**Harmony is NOT Pacify.** Both are SPA 30, but:
- **Pacify, Lull, Soothe, Calm, Pacification, Harmony of Nature** (target type 5, single): the mob will not attack even if you touch it.
- **Harmony, Wake of Tranquility** (target type 8, area): only shrink the aggro radius, and land on nearby mobs too. The mob still
  aggros up close.
- Never write copy, a trigger or a doc that calls either "safe to pull past". A tracker that follows one mob under-reports an area cast.
- Unresistable does not mean it works. NPC special ability **31 = immune to pacify**, per mob, not per zone: Plane of Sky is flagged
  outdoors, yet nearly all its NPCs carry it. Use `_pacifyImmuneKnown()`; never reason from zone type.
- Too high a level gives `Your target looks unaffected.`; `noteLullUnaffected` drops the timer.
- `Atone` is SPA 30 but instant. It can never carry a timer.
