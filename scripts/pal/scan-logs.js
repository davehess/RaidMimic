#!/usr/bin/env node
// scripts/pal/scan-logs.js — prototype "Parsed and Looted" counter: reads EverQuest log files and prints per-character
// year totals as JSON. Local only; it reads, never writes or uploads. First draft of the agent's year scanner (the guild
// lead, 2026-12-20: class stats such as Complete Heal casts, epic rez clicks; the same algorithm in Mimic for old logs).
//
// Usage: node scripts/pal/scan-logs.js [--year 2026] <log file or folder> [...]
//   A folder is searched (not recursively) for eqlog_<Name>_pq.proj*.txt.
//
// Privacy: private lines (tells, group, guild, raid, officer, custom channels, shouts, auctions, OOC) are dropped before any
// pattern runs, so no count can come from them. Output is counts and spell/item names only; other players' names are never
// kept (PvP and kills are counted, not named).
//
// Line shapes come from the agent's existing matchers (packages/wolfpack-logsync/index.js: _CAST_BEGIN_RX, _CAST_FAIL_RX,
// _ME_ABILITY_RX, _LOOTED_RX, _XP_LINE_RX, CHAT_SKILLUP_RX, the death and rez lines). Level-up and AA lines are from the
// server's string table and are UNVERIFIED against a Quarm log; their counts are reported so a real run can confirm them.

'use strict';
const fs = require('fs');
const path = require('path');
const readline = require('readline');

const args = process.argv.slice(2);
let year = new Date().getFullYear();
const inputs = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--year') year = Number(args[++i]);
  else inputs.push(args[i]);
}
if (!inputs.length) { console.error('usage: scan-logs.js [--year YYYY] <file|folder> ...'); process.exit(2); }

// Backups in Logs are rotated as eqlog_<Name>_pq.proj.txt2, .txt3, ... so a digit suffix is allowed.
const LOG_RX = /^eqlog_([A-Za-z]+)_pq\.proj.*\.txt\d*$/i;
const files = [];
const addDir = (d) => { for (const f of fs.readdirSync(d)) { if (LOG_RX.test(f)) files.push(path.join(d, f)); } };
for (const p of inputs) {
  const st = fs.statSync(p);
  if (!st.isDirectory()) { files.push(p); continue; }
  addDir(p);
  // Backups: a Logs folder inside the given folder holds older rotated logs (the guild lead, 2026-12-20).
  for (const sub of ['Logs', 'logs']) { const d = path.join(p, sub); if (fs.existsSync(d) && fs.statSync(d).isDirectory()) addDir(d); }
}
// On Windows (and macOS) Logs and logs are the same folder: keep one copy of each path, compared case-insensitively.
{ const seen = new Map(files.map(f => [path.resolve(f).toLowerCase(), f])); files.length = 0; files.push(...seen.values()); }
// A .zip of an old log is not read (no unzip in a zero-dependency script); report how many were skipped.
const zipsSkipped = inputs.filter(p => fs.statSync(p).isDirectory()).flatMap(p => fs.readdirSync(p).filter(f => /^eqlog_.+\.zip$/i.test(f)));

// Private lines: never counted.
const PRIVATE_RX = /( tells you, | told you, |^You told |^You tell | tells the group, | tells the guild, | tells the raid, | says out of character, | shouts, | auctions, |^You say to your guild|^You tell your (party|raid)| tells [A-Za-z]+:\d+, |^You say out of character|^You shout|^You auction)/;

const R = {
  cast: /^You begin (casting|singing) (.+?)\.\s*$/,
  fail: /^(Your spell fizzles!|Your .+ spell fizzles\.|Your spell is interrupted\.|You miss the gem\.)$/,
  resisted: /^(Your target resisted the .+ spell\.|.+ resisted your .+ spell!?)$/,
  slainBy: /^You have been slain by (.+)!$/,
  died: /^You died\.$/,
  rezzed: /^You regain some experience from resurrection\.$/,
  killed: /^You have slain (.+)!$/,
  looted: /^--You have looted (.+?)\.--$/,
  // Quarm: "You gain (party) experience (with a bonus)!!", "You gained raid experience (with a bonus)!!", "You gained raid experience!"
  xp: /^You gain(ed)? (party |raid )?experience.*!$/,
  epicGlow: /^Your (.+) begins to glow\.$/,           // an item click, e.g. the cleric epic (Water Sprinkler of Nem Ankh)
  level: /^You have gained a level! Welcome to level (\d+)!$/,
  aa: /^You have gained an ability point!/,
  skillup: /^You have become better at (.+)! \((\d+)\)$/,
  ability: /^You (backstab|kick|bash|flying kick|round kick|dragon punch|eagle strike|tiger claw|slam|strike|frenzy on|harm touch) .+? for (\d+) points? of damage\.$/,
  taunt: /^(You taunt .+ to ignore others and attack you!|You have taunted .+\.)$/,
  fdFail: /^You have fallen to the ground\.$/,
  evadeOk: /^You have momentarily ducked away from the main combat\.$/,
  evadeFail: /^Your attempts at ducking clear of combat fail\.$/,
  mendOk: /^You (magically )?mend your wounds/,
  diFired: /^.+ has been rescued by divine intervention!$/,
  healed: /^You have healed .+ for (\d+) points?/,
};
const FAIL_PAIR_MS = 12000;   // a fizzle/interrupt within this of a begin cancels that begin (longest common cast 10-12 s)
const IDLE_CAP_MS = 30 * 60 * 1000;   // a gap longer than this between lines is not counted as play time

const MONTHS = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
function ts(line) {
  // [Sun Aug 02 21:10:01 2026]
  if (line.charCodeAt(0) !== 91 || line.charCodeAt(25) !== 93) return null;
  const mo = MONTHS[line.slice(5, 8)];
  if (mo == null) return null;
  return { y: Number(line.slice(21, 25)), t: Date.UTC(Number(line.slice(21, 25)), mo, Number(line.slice(9, 11)), Number(line.slice(12, 14)), Number(line.slice(15, 17)), Number(line.slice(18, 20))) };
}
const bump = (m, k, n = 1) => m.set(k, (m.get(k) || 0) + n);
const top = (m, n) => Object.fromEntries([...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n));

// Reagents used per completed cast, from the Quarm server's own spells table (spells_new components, read by a local
// session 2026-12-20): Peridot (item 10028) and Emerald (10029). NPC-only spells left out.
const REAGENTS = {
  Peridot: { 'Diamondskin': 1, 'Crystallize Mana': 1, 'Rune IV': 1, 'Rune Shield': 2, 'Aegolism': 1, 'Manaskin': 1, 'Rune V': 1,
    'Imbue Peridot': 1, 'Ancient: Gift of Aegolism': 2, 'Blessing of Aegolism': 4, 'Spellshield': 1, 'Soul Tap': 1, 'Savagery': 1,
    'Rune of Zebuxoruk': 1, 'Virtue': 1, 'Hand of Virtue': 2, 'Temperance': 1, 'Mass Crystallize Mana': 5 },
  Emerald: { 'Clarify Mana': 1, 'Divine Intervention': 2, 'Avatar': 1, 'Sacrifice': 1, 'Imbue Emerald': 1, 'Mass Clarify Mana': 5,
    'Mass Imbue Emerald': 5 },
};
// The game writes "a A Lucid Shard" when an item name already starts with an article; drop the extra one.
const itemName = (s) => s.replace(/^(?:an?|some) (?=[A-Z])/, '');
// Lines older than this per character were already counted from another file (a backup overlapping the live log).
const seenUntil = new Map();
const firstTs = (file) => {
  const fd = fs.openSync(file, 'r'); const buf = Buffer.alloc(4096); const n = fs.readSync(fd, buf, 0, 4096, 0); fs.closeSync(fd);
  const line = buf.toString('latin1', 0, n).split(/\r?\n/).find(l => ts(l));
  return line ? ts(line).t : Infinity;
};

async function scanFile(file) {
  const name = LOG_RX.exec(path.basename(file))[1];
  const c = {
    character: name[0].toUpperCase() + name.slice(1).toLowerCase(), lines: 0, private_skipped: 0,
    first: null, last: null, days: new Set(), play_ms: 0,
    casts: new Map(), cast_attempts: 0, cast_fails: 0, resisted: 0, songs: new Map(),
    deaths: 0, rezzed: 0, kills: 0, looted: 0, loot_items: new Map(), xp_lines: 0, levels: [], aa_points: 0,
    skillups: 0, abilities: new Map(), ability_damage: 0, taunts: 0, fd_failed: 0, evade_ok: 0, evade_fail: 0,
    mends: 0, di_saves_seen: 0, heals_on_others: 0, heal_amount: 0, item_clicks: new Map(), overlap_skipped: 0,
  };
  const key = c.character.toLowerCase();
  const before = seenUntil.get(key) ?? -Infinity;
  let lastT = null, lastCast = null, lastDeathT = -1e15;
  const rl = readline.createInterface({ input: fs.createReadStream(file, { encoding: 'latin1', highWaterMark: 256 * 1024 }), crlfDelay: Infinity });
  for await (const line of rl) {
    const t = ts(line);
    if (!t || t.y !== year) continue;
    if (t.t <= before) { c.overlap_skipped++; continue; }   // the boundary second is skipped rather than counted twice
    if (t.t > (seenUntil.get(key) ?? -Infinity)) seenUntil.set(key, t.t);
    const msg = line.slice(27);
    c.lines++;
    if (PRIVATE_RX.test(msg)) { c.private_skipped++; continue; }
    if (lastT != null && t.t - lastT > 0 && t.t - lastT <= IDLE_CAP_MS) c.play_ms += t.t - lastT;
    lastT = t.t;
    if (c.first == null) c.first = t.t;
    c.last = t.t;
    c.days.add(line.slice(5, 11) + line.slice(21, 25));
    let m;
    if ((m = R.cast.exec(msg))) {
      c.cast_attempts++;
      const spell = m[2];
      if (m[1] === 'singing') bump(c.songs, spell); else bump(c.casts, spell);
      lastCast = { spell, t: t.t, singing: m[1] === 'singing' };
    } else if (R.fail.test(msg)) {
      c.cast_fails++;
      if (lastCast && t.t - lastCast.t <= FAIL_PAIR_MS) { bump(lastCast.singing ? c.songs : c.casts, lastCast.spell, -1); lastCast = null; }
    } else if (R.resisted.test(msg)) c.resisted++;
    else if (R.slainBy.test(msg) || R.died.test(msg)) { if (t.t - lastDeathT > 3000) c.deaths++; lastDeathT = t.t; }
    else if (R.rezzed.test(msg)) c.rezzed++;
    else if ((m = R.killed.exec(msg))) c.kills++;
    else if ((m = R.looted.exec(msg))) { c.looted++; bump(c.loot_items, itemName(m[1])); }
    else if (R.xp.test(msg)) c.xp_lines++;
    else if ((m = R.epicGlow.exec(msg))) bump(c.item_clicks, m[1]);
    else if ((m = R.level.exec(msg))) c.levels.push(Number(m[1]));
    else if (R.aa.test(msg)) c.aa_points++;
    else if (R.skillup.test(msg)) c.skillups++;
    else if ((m = R.ability.exec(msg))) { bump(c.abilities, m[1]); c.ability_damage += Number(m[2]); }
    else if (R.taunt.test(msg)) c.taunts++;
    else if (R.fdFail.test(msg)) c.fd_failed++;
    else if (R.evadeOk.test(msg)) c.evade_ok++;
    else if (R.evadeFail.test(msg)) c.evade_fail++;
    else if (R.mendOk.test(msg)) c.mends++;
    else if (R.diFired.test(msg)) c.di_saves_seen++;
    else if ((m = R.healed.exec(msg))) { c.heals_on_others++; c.heal_amount += Number(m[1]); }
  }
  return c;
}

(async () => {
  const byChar = new Map();
  files.sort((a, b) => firstTs(a) - firstTs(b));   // oldest first, so the overlap guard keeps the earliest copy of each line
  for (const f of files) {
    const c = await scanFile(f);
    const prev = byChar.get(c.character);
    if (!prev) { byChar.set(c.character, c); continue; }
    // Several files for one character (rotated logs): add the counters.
    for (const k of Object.keys(c)) {
      if (typeof c[k] === 'number' && k !== 'first' && k !== 'last') prev[k] += c[k];
      else if (c[k] instanceof Map) for (const [kk, v] of c[k]) bump(prev[k], kk, v);
      else if (c[k] instanceof Set) for (const v of c[k]) prev[k].add(v);
      else if (Array.isArray(c[k])) prev[k].push(...c[k]);
    }
    if (c.first != null && (prev.first == null || c.first < prev.first)) prev.first = c.first;
    if (c.last != null && (prev.last == null || c.last > prev.last)) prev.last = c.last;
  }
  const out = [...byChar.values()].filter(c => c.lines > 0).map(c => ({
    character: c.character, lines: c.lines, private_lines_skipped: c.private_skipped,
    first: c.first && new Date(c.first).toISOString().slice(0, 10), last: c.last && new Date(c.last).toISOString().slice(0, 10),
    days_played: c.days.size, hours_played: Math.round(c.play_ms / 36e5),
    casts_completed: [...c.casts.values()].reduce((a, b) => a + Math.max(0, b), 0), cast_attempts: c.cast_attempts, cast_fails: c.cast_fails,
    resisted: c.resisted, top_casts: top(c.casts, 15), top_songs: top(c.songs, 8),
    deaths: c.deaths, times_rezzed: c.rezzed, kills: c.kills, items_looted: c.looted, top_loot: top(c.loot_items, 5),
    xp_lines: c.xp_lines, levels_gained: c.levels.length, max_level: c.levels.length ? Math.max(...c.levels) : null, aa_points: c.aa_points,
    skillups: c.skillups, abilities: top(c.abilities, 10), ability_damage: c.ability_damage, taunts: c.taunts, fd_failed: c.fd_failed,
    evade_ok: c.evade_ok, evade_fail: c.evade_fail, mends: c.mends, di_saves_seen: c.di_saves_seen,
    heals_on_others: c.heals_on_others, heal_amount: c.heal_amount, item_clicks: top(c.item_clicks, 10), overlap_lines_skipped: c.overlap_skipped,
    reagents_used: Object.fromEntries(Object.entries(REAGENTS).map(([gem, per]) => [gem, Object.entries(per).reduce((s, [sp, n]) => s + Math.max(0, c.casts.get(sp) || 0) * n, 0)])),
    all_casts: Object.fromEntries([...c.casts.entries()].filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1])),
  }));
  process.stdout.write(JSON.stringify({ year, scanner: 'pal-proto-2', files: files.length, zips_not_read: zipsSkipped, characters: out }, null, 2) + '\n');
})().catch(e => { console.error(e && e.stack || e); process.exit(1); });
