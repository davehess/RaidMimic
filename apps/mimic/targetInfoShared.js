// targetInfoShared.js — the pieces of Target Info that the overlay (mobinfo.html) and the Timers canvas
// (parts.js) must draw the SAME way, so there is one copy of each.
//
// The guild lead, 2026-11-06: "there isn't parity with the kill log on the target info and canvas mode".
// The kill log is Target Info's target history (the agent's last 50 targets: killed or left alive, when,
// where). The overlay drew it in its ⟲ Recent tab; the canvas had no piece for it at all. Both now build
// their rows from killLogRows() below, so a change to a field or a wording lands on both.
//
// Also here, for the same reason: the PQDI spell link ("make it so spell names are a link to the PQDI entry
// for them") and the run-speed / ROOTED line, whose decision is the agent's (classifyMovement) and whose
// wording is this file's.
//
// No DOM, no colours: callers map a row's `tone` to their own palette (theme slots), which keeps this file
// free of raw hex. Loaded by mobinfo.html and canvas.html as a plain script, and require()d by the tests.
(function (root) {
  'use strict';

  // ── PQDI ────────────────────────────────────────────────────────────────────
  // pqdi.cc answers only on www. (bare pqdi.cc resets). A link needs a real id; without one, no link.
  function pqdiSpellUrl(id) {
    var n = Number(id);
    return (isFinite(n) && n > 0 && Math.floor(n) === n) ? 'https://www.pqdi.cc/spell/' + n : '';
  }
  // The spell's name as a link to PQDI, or as plain escaped text when the id is not known. `esc` is the page's
  // own escaper. Opened through the page's data-pqdi click handler (window.mimic.openExternal), never by
  // navigating the overlay window.
  function spellLinkHtml(name, id, esc) {
    var label = esc(name == null ? '' : name);
    var url = pqdiSpellUrl(id);
    if (!url) return label;
    return '<a class="splink" data-pqdi="' + esc(url) + '" title="Open this spell on PQDI.cc (opens your browser)">' + label + '</a>';
  }

  // ── Target history: the kill log ────────────────────────────────────────────
  var PG_LABEL = { all: 'All', killed: 'Killed', alive: 'Left alive' };
  var PG_NEXT_FILTER = { all: 'killed', killed: 'alive', alive: 'all' };
  var PG_HOW = { 'corpse-id': 'its corpse took its place in your target window', 'corpse-name': 'a corpse of its name took its place in your target window',
                 hp0: 'its health bar reached 0', slain: 'a "slain" message named it' };
  // "killed 4m ago" · "last seen 1h 5m ago" · "killed just now".
  function pgWhen(verb, ms) {
    var m = Math.floor(Math.max(0, ms) / 60000);
    if (m < 1) return verb + ' just now';
    return verb + ' ' + (m < 60 ? m + 'm' : Math.floor(m / 60) + 'h' + (m % 60 ? ' ' + (m % 60) + 'm' : '')) + ' ago';
  }
  function pgMatches(e, filter) {
    return filter === 'killed' ? !!e.killedMs : (filter === 'alive' ? !e.killedMs : true);
  }
  // One row per target that passes the filter, newest first: { key, name, line2, killed, live, tone }.
  // line2 is "<zone> · killed 4m ago" / "<zone> · left alive, seen 12m ago · lowest HP 54%" / "… · now".
  function killLogRows(list, filter, liveKey, now) {
    var rows = [];
    for (var i = 0; i < (list || []).length; i++) {
      var e = list[i];
      if (!e || !e.key || !pgMatches(e, filter)) continue;
      var live = e.key === liveKey;
      var st = live ? 'now' : (e.killedMs ? pgWhen('killed', now - e.killedMs) + (e.killer ? ' by ' + e.killer : '') : pgWhen('left alive, seen', now - e.lastMs));
      var zone = e.zoneName || (e.zone != null ? 'zone ' + e.zone : '');
      var line2 = (zone ? zone + ' · ' : '') + st + (e.minHp != null && !e.killedMs ? ' · lowest HP ' + e.minHp + '%' : '');
      rows.push({ key: e.key, name: e.name, line2: line2, killed: !!e.killedMs, live: live, tone: e.killedMs ? 'gold' : 'blue' });
    }
    return rows;
  }
  function killLogEmpty(list, filter) {
    return (list && list.length) ? 'nothing matches ' + (PG_LABEL[filter] || 'that') : 'no targets yet — target a mob and it lands here';
  }

  // ── Run speed and ROOTED ────────────────────────────────────────────────────
  // mi = the agent's mobInfo (target_move: classifyMovement's answer), mob = the catalog row. Returns null with
  // nothing to say; else { run, label, tone, rooted }:
  //   run    "Run speed: 1.25" whenever the catalog knows it
  //   label  "ROOTED" (red) · "does not move" · "moving" · "standing still" · "moving, root has broken" · ''
  // Only the agent's decision sets ROOTED, and a catalog runspeed of 0 is "does not move", never ROOTED.
  function moveView(mi, mob) {
    var mv = mi && mi.target_move;
    var rs = mob && mob.runspeed != null && isFinite(Number(mob.runspeed)) ? Number(mob.runspeed)
           : (mv && mv.runspeed != null ? Number(mv.runspeed) : null);
    var label = mv && mv.label ? mv.label : '';
    if (rs == null && !label) return null;
    var rooted = !!(mv && mv.rooted && mv.state === 'rooted');
    var tone = rooted ? 'red' : (mv && mv.state === 'root-broken') ? 'orange' : 'dim';
    return { run: rs == null ? '' : 'Run speed: ' + rs, label: label, tone: tone, rooted: rooted,
             tip: mv && mv.basis ? mv.basis : (mv && mv.observed != null ? 'Seen moving at about ' + mv.observed + ' units/s' : '') };
  }

  // ── "Reaches you in ~Ns" ────────────────────────────────────────────────────
  // Straight-line seconds for a mob to cover the distance to you, from its run speed. Source: Quarm's server
  // (SecretsOTheP/EQMacEmu, master as read 2026-12-11, not pinned; lines as of that day):
  //   zone/mob.cpp:162      int_runspeed = (int)(runspeed * 40) + 2          (npc_types.runspeed, a float, e.g. 1.25 -> 52)
  //   zone/mob.cpp:182      int_runspeed = (int_runspeed >> 2) << 2           (steps of 4)
  //   zone/mob.cpp:176      int_walkspeed = int_runspeed * 100 / 265          (before the step rounding, line 184)
  //   zone/mob.cpp:168-171  runspeed exactly 0.7 is the player value: int_runspeed 28, int_walkspeed 12
  //   zone/mob.cpp:158      runspeed < 0 or > 20 becomes 1.25
  //   zone/mob_movement_manager.cpp:439 (and :256)  distance_moved = frame_time * int_speed * 0.4f * 1.45f
  //     frame_time is seconds (zone/main.cpp:450), so units a second = int_speed * 0.58. A 1.25 mob: 52 * 0.58 = 30.2,
  //     next to the 30.3 a player's 100% measured at (DECISIONS §260/§422).
  // A snared NPC (zone/mob.cpp:681-703, _GetRunSpeed): movemod = the spell bonus, floored at -85; for an NPC
  //   speed_mod += 50 * movemod / 100 (integer division, so a -50 snare takes 25 off a run speed of 52 -> 27, then the
  //   step rounding -> 24); never below int_walkspeed (:692, :705, :721).
  // Chasing uses RunTo (zone/mob_ai.cpp:1100, :1816), so the run speed is the one that applies to a mob coming at you.
  // The agent measures the target's real speed too (observedSpeed, 3.5 s window); when it reads moving that wins,
  // because a catalog number cannot know about a snare, a haste item or a mob that walks.
  var UNITS_PER_INT_SPEED = 0.4 * 1.45;   // mob_movement_manager.cpp:439
  var CAMP_SECS = 30;                     // "It will take you about 30 seconds to prepare your camp"
  var MOVING_UPS = 1.5;                   // the agent's TGT_MOVING_UPS: below it the target is standing still
  function npcRunInt(runspeed) {
    var rs = Number(runspeed);
    if (!isFinite(rs) || rs < 0 || rs > 20) rs = 1.25;
    var run = Math.floor(rs * 40) + 2, walk;
    if (rs === 0.7) { run = 28; walk = 12; } else { walk = Math.trunc(run * 100 / 265); }
    return { run: (run >> 2) << 2, walk: (walk >> 2) << 2 };
  }
  // snarePct: the snare's size as a positive percent (50 for -50%), or null/0 for none.
  function npcUnitsPerSec(runspeed, snarePct) {
    var s = npcRunInt(runspeed);
    if (!(Number(runspeed) > 0)) return 0;
    var speed = s.run, mod = Math.min(Math.max(Number(snarePct) || 0, 0), 85);
    if (mod > 0) {
      speed += Math.trunc(50 * -mod / 100);
      if (speed < s.walk) return s.walk * UNITS_PER_INT_SPEED;
      speed = (speed >> 2) << 2;
      if (speed < s.walk) speed = s.walk;
    }
    return speed * UNITS_PER_INT_SPEED;
  }
  // in: { dist, runspeed, observed, snarePct, still } -> null (say nothing) or { secs, ups, source, camp, text, tip }.
  // still: the agent says it cannot move (rooted, or a catalog speed of 0): nothing to time.
  function etaView(inp) {
    var d = inp && inp.dist != null ? Number(inp.dist) : NaN;
    if (!isFinite(d) || d < 0 || (inp && inp.still)) return null;
    var obs = inp.observed != null && isFinite(Number(inp.observed)) ? Number(inp.observed) : null;
    var ups, source;
    if (obs != null && obs >= MOVING_UPS) { ups = obs; source = 'measured'; }
    else {
      var rs = inp.runspeed != null && isFinite(Number(inp.runspeed)) ? Number(inp.runspeed) : null;
      if (rs == null || rs <= 0) return null;
      ups = npcUnitsPerSec(rs, inp.snarePct); source = 'catalog';
    }
    if (!(ups > 0)) return null;
    var secs = Math.round(d / ups);
    var camp = secs < CAMP_SECS;
    var speedNote = source === 'measured' ? 'speed measured on the target (' + (Math.round(ups * 10) / 10) + ' units/s)'
                  : 'speed from its catalog run speed (' + (Math.round(ups * 10) / 10) + ' units/s)' + (inp.snarePct ? ', snare counted' : '; a snare on it is not counted');
    return { secs: secs, ups: ups, source: source, camp: camp, text: 'reaches you in ~' + secs + 's',
             tip: 'Straight line; walls make it longer. ' + speedNote + '.' + (camp ? ' Camp takes ~' + CAMP_SECS + ' s.' : '') };
  }

  var api = { npcRunInt: npcRunInt, npcUnitsPerSec: npcUnitsPerSec, etaView: etaView, CAMP_SECS: CAMP_SECS, pqdiSpellUrl: pqdiSpellUrl, spellLinkHtml: spellLinkHtml, PG_LABEL: PG_LABEL, PG_NEXT_FILTER: PG_NEXT_FILTER,
              PG_HOW: PG_HOW, pgWhen: pgWhen, pgMatches: pgMatches, killLogRows: killLogRows, killLogEmpty: killLogEmpty, moveView: moveView };
  root.WpTargetInfo = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
