---
paths:
  - "apps/mimic/**"
---

# Mimic rules

Electron shell that bundles the agent and its own Node. `main.js` owns the tray, the agent process and one frameless, transparent,
always-on-top window per overlay. `preload.js` exposes `window.mimic`. `zealPipe.js` feeds Zeal's named pipe to the agent. Overlay
list: `_overlayEntries()`. Release channels: `.claude/rules/releases.md`.

## Every overlay has all of these
1. ✕ hide button, top right, with a branch in the `hide-overlay` IPC handler that flips its `cfg.show*` flag.
2. ✥ move button, top left, using manual-drag IPC (never CSS app-region, which is buggy on transparent windows), and a right-click menu
   with resize presets and Setup THIS / ALL.
3. **The hover handshake on every clickable control.** Locked overlays are click-through, so without it clicks fall into EQ. The
   preload arms `button, a, input, select, textarea, [role=button]`; a clickable `<div>` or `<span>` needs `data-wp-interact`.
4. A row in the dashboard's `WP_OVERLAY_ROWS`, its key in `wpRefreshOverlayToggles`, a case in the `toggle-overlay` IPC.
5. Visibility through its `apply*Visibility()` function (unlocked override, quiet mode, `_eqGateOk`).
6. Its flag in `_HIDEALL_FLAGS` and an entry in `_overlayEntries()`.

Overlays stay monospace until a sans one has been tested in a raid.
Keep about 30 px free at the title bar's right edge; anything there sits under the ✕.

**RULE — tray ↔ dashboard parity.** Anything in the tray menu is also on the dashboard (Overlays tab or Settings), in the same change,
driving the same internals.

## Where overlays sit
- **A screen change never moves an overlay without a yes.** Positions are kept per screen setup (`cfg.overlayLayoutBySig`).
  `_onDisplaysChanged` asks; never wire a display event straight to a mover.
- **An overlay keeps its side:** on EverQuest's screen or on another one, whichever it was on. This holds for auto-arrange, the screen
  question and Rescue.
- **Rescue brings back only lost overlays** (middle on no screen, or under half visible), each to its own spot, and asks before touching
  another screen. An overlay you can see whose ✥ is cut off is nudged just far enough to grab it.
- EQ's position comes from `_eqWindowGeometry()`, on demand and cached. Never poll it.
- Overlays do not need a windowed EQ. Only EQ's own screen under exclusive fullscreen is a problem.

## The Timers canvas breaks the window rules on purpose
It is screen-sized, so it is always click-through (unlocked too), never force-shown by setup or unlock (every timer would show twice),
and skipped by Rescue and auto-arrange. Its panels are `triggers.html?part=…` frames that never speak: the hidden trigger window stays
the one voice. Every panel keeps an always-on ✥, the only part of a locked panel on the hover handshake. A new panel type keeps all of
this true.

## Zeal not connecting: read the error code first
| Log | Cause | Fix |
|---|---|---|
| `EPERM` every poll | Windows refuses the pipe. Seen with **compatibility mode** on `eqgame.exe`, which a popular crash checklist recommends | Untick "Run this program in compatibility mode". Then check "Run as administrator" separately |
| `ENOENT`, no pipe at all | Seen once with Mimic installed inside the EQ folder | Reinstall Mimic outside it |
| Connects, then closes at once, no code | A third, separate case | Read `zealPipe.js` before guessing |

Why compatibility mode does this is not known. Do not invent a reason.
