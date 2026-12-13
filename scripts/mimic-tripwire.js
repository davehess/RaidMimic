#!/usr/bin/env node
// scripts/mimic-tripwire.js - Mimic Tripwire: grade Raid Mimic's per-mob hate model against a test server.
//
//   node scripts/mimic-tripwire.js --eq-dir "<EverQuest folder>" [--port 7790] [--me <character>]
//                                  [--out ./mimic-tripwire-out] [--catalog <spell-catalog.json>]
//                                  [--server-hate <folder tripwire_hate.lua writes to>]
//
// A guild lead runs a private test server with several game clients, each with the Zeal mod (one named pipe per client,
// \\.\pipe\zeal_<pid>), plus a GM client whose `#hatelist` prints the server's own hate list. This tool runs Mimic's OWN
// hate code (the agent, packages/wolfpack-logsync/index.js, required in-process) over ALL the pipes and ALL the client
// logs at once, merged locally in one process, and serves the threat meter (apps/mimic/threatmeter.html) on 127.0.0.1.
// Every few seconds the model's view is appended to a .jsonl file for grading against the server's list.
//
// It is SEPARATE from an installed Mimic and from the guild bot:
//   - no upload of any kind: the agent is never given a bot address or token, and the environment variables that could
//     supply one are removed before it is loaded (see loadAgent);
//   - it reads <eq-dir>/Logs and the Zeal pipes read-only and writes nothing under <eq-dir> or any Mimic folder;
//   - it never starts the agent's own main loop (the agent only does that when run directly).
// The one place the agent still writes by itself is its own folder (HATE_TRUTH_FILE, below); see the report/README note.
//
// Pipe -> agent mirrors apps/mimic/main.js (startZealCapture: onEvent -> _zealAbsorb -> _flushZealStateToAgent ->
// POST /api/zeal-state, and _zealMeleeNote -> _flushZealToAgent -> POST /api/zeal-event {melee}); here the two agent
// handlers are reached in-process (_setZealStateForTest, _pipeMeleeIngest) instead of over HTTP.

'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');

const METER_FILE = path.join(__dirname, '..', 'apps', 'mimic', 'threatmeter.html');
const METER_DIR = path.dirname(METER_FILE);
const CATALOG_URL = 'https://wolfpackparse.up.railway.app/api/public/catalog/spell-catalog';
const USER_AGENT = 'mimic-tripwire';
const CATALOG_CACHE_NAME = 'mimic-tripwire-spell-catalog.json';

const RECENT_LOG_MS = 30 * 60 * 1000;   // a log counts when modified this recently
const RESCAN_MS = 10 * 1000;            // look for new logs this often
const POLL_MS = 200;                    // read new log bytes this often
const ZEAL_FLUSH_MS = 300;              // Mimic's gauge-state flush cadence (_flushZealStateToAgent)
const IDLE_TICK_MS = 1000;              // the live tail's idle ticker (builder.tickIdle)
const IDLE_RETIRE_MS = 120 * 1000;      // Mimic retires a character whose pipe has been silent this long
const GRADE_MS = 3000;
const MAX_READ_BYTES = 8 * 1024 * 1024;
const THREAT_STALE_MS = 120 * 1000;     // the agent's ENCOUNTER_THREAT_STALE_MS

// Environment the agent reads that could aim it at a bot, a token, a relay or an EQ folder of its own. Removed before the
// agent is loaded. (WOLFPACK_BOT_URL and WOLFPACK_AGENT_TOKEN are the two that matter: _getApiBase/_getAgentToken fall
// back to them when no upload options were handed in.)
const SCRUBBED_ENV = [
  'WOLFPACK_BOT_URL', 'WOLFPACK_AGENT_TOKEN', 'WOLFPACK_TOKEN', 'WOLFPACK_PARTY_RELAY_URL', 'WOLFPACK_DIRECTORY_URL',
  'WOLFPACK_WEB_URL', 'WOLFPACK_EQ_DIR', 'WOLFPACK_EQ_DIRS', 'WOLFPACK_CHAT_CACHE_ID', 'WOLFPACK_CHAT_CACHE_KEY',
  'WOLFPACK_LOCAL_SECRET', 'WOLFPACK_CRASH_REPORTS',
];

let _agent = null;
// Loads Mimic's agent in-process. Requiring it starts no watch loop (that is behind `require.main === module`) and
// writes nothing at load; it does arm a few background intervals whose network work is gated on an upload option or a
// bot address, both absent here.
function loadAgent(out) {
  if (_agent) return _agent;
  for (const k of SCRUBBED_ENV) delete process.env[k];
  // The agent's local store and looks files default to a folder next to itself; point them at our own out folder.
  process.env.WP_LOCAL_DIR = path.join(path.resolve(out || '.'), 'agent-local');
  // Turns on the agent's reader for a GM's #hatelist (and the server-side dump): it is off in Mimic and on only here.
  process.env.WOLFPACK_HATE_TRUTH = '1';
  _agent = require('../packages/wolfpack-logsync/index.js');
  return _agent;
}

function pad2(n) { return String(n).padStart(2, '0'); }
function dayOf(ms) { const d = new Date(ms); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }

// Zeal's own helpers, as Mimic's main.js has them (spawn ids: absent or 0 means "no target", never spawn zero).
function pipeSpawnId(v) { return (typeof v === 'number' && Number.isFinite(v) && v > 0) ? Math.trunc(v) : null; }
function pipeParseData(obj) {
  let inner = obj && obj.data;
  if (typeof inner === 'string') { try { inner = JSON.parse(inner); } catch { return null; } }
  return inner;
}

function createSim(opts = {}) {
  const eqDir = opts.eqDir ? path.resolve(opts.eqDir) : null;
  const out = path.resolve(opts.out || path.join('.', 'mimic-tripwire-out'));
  const now = typeof opts.now === 'function' ? opts.now : Date.now;
  const log = typeof opts.log === 'function' ? opts.log : (s) => console.log(s);
  const agent = loadAgent(out);
  const realStartedAt = Date.now();   // file birth times are real wall time, whatever `now` says

  if (Array.isArray(opts.catalogEntries)) agent._setSpellCatalogForTest(opts.catalogEntries);
  const catalogCount = Array.isArray(opts.catalogEntries) ? opts.catalogEntries.length : 0;

  // ── Builders: one EncounterBuilder per character, the object the live tail makes per watched log ───────────────────────
  // onFlush is a no-op: nothing a fight produces is uploaded.
  const builders = new Map();   // lower-case character -> builder
  const seen = [];              // characters in the order first seen (log or pipe)
  function noteSeen(character) {
    if (!seen.some(c => c.toLowerCase() === character.toLowerCase())) seen.push(character);
  }
  function builderFor(character) {
    const k = character.toLowerCase();
    let b = builders.get(k);
    if (!b) {
      b = new agent.EncounterBuilder({ character, onFlush: () => {} });
      builders.set(k, b);
      noteSeen(character);
      try { agent.confirmPlayer(character); } catch { /* best effort */ }
    }
    return b;
  }

  // The per-line path. Mirrors the hate-relevant steps of the live tail's per-line callback in the agent's main()
  // (_threatLine, then the combat keep-filter, parseEvent, builder.add). That callback is a closure inside main() and is
  // not exported; see the report for what it does that this does not.
  function feedLine(character, line) {
    if (!character || typeof line !== 'string' || !line) return;
    const b = builderFor(character);
    try { b._threatLine(line); } catch { /* the live tail swallows these too */ }
    if (!agent.shouldKeep(line)) return;
    const ts = agent.parseEqTimestamp(line);
    const ev = agent.parseEvent(line, ts);
    if (ev) { try { b.add(ev); } catch { /* one bad line never stops the tail */ } }
  }

  // ── Logs ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
  const logs = new Map();   // path -> { path, character, pos, rest: Buffer, lines }
  let logsDirMissingSaid = false;
  function scan() {
    if (!eqDir) return [];
    const dir = path.join(eqDir, 'Logs');
    let names;
    try { names = fs.readdirSync(dir); } catch {
      if (!logsDirMissingSaid) { logsDirMissingSaid = true; log('[tripwire] no Logs folder at ' + dir); }
      return [];
    }
    const added = [];
    for (const name of names) {
      if (!/^eqlog_.+\.txt$/i.test(name)) continue;
      const p = path.join(dir, name);
      if (logs.has(p) || agent.isBackupLogFile(p)) continue;
      const character = agent.characterFromFilename(p);
      if (!character) continue;
      let st;
      try { st = fs.statSync(p); } catch { continue; }
      if (!st.isFile() || now() - st.mtimeMs > RECENT_LOG_MS) continue;
      // From the END: only new lines. A file created after we started has nothing older worth skipping.
      const fresh = st.birthtimeMs > realStartedAt;
      logs.set(p, { path: p, character, pos: fresh ? 0 : st.size, rest: Buffer.alloc(0), lines: 0 });
      builderFor(character);
      added.push(p);
    }
    return added;
  }
  function readLog(l) {
    let st;
    try { st = fs.statSync(l.path); } catch { return; }
    if (st.size < l.pos) { l.pos = 0; l.rest = Buffer.alloc(0); }   // rotated or truncated: start from the new top
    if (st.size <= l.pos) return;
    const len = Math.min(st.size - l.pos, MAX_READ_BYTES);
    const buf = Buffer.alloc(len);
    let got = 0;
    let fd;
    try {
      fd = fs.openSync(l.path, 'r');
      got = fs.readSync(fd, buf, 0, len, l.pos);
    } catch { return; } finally { if (fd !== undefined) { try { fs.closeSync(fd); } catch { /* ignore */ } } }
    l.pos += got;
    const data = Buffer.concat([l.rest, buf.subarray(0, got)]);
    const cut = data.lastIndexOf(0x0a);
    if (cut < 0) { l.rest = data; return; }
    l.rest = data.subarray(cut + 1);
    for (const line of data.subarray(0, cut).toString('utf8').split(/\r?\n/)) {
      if (!line) continue;
      l.lines++;
      feedLine(l.character, line);
    }
  }
  // ── The server's own hate lists (scripts/tripwire/tripwire_hate.lua on the test server) ─────────────────────────────
  // --server-hate is that script's output folder (or one file). Each line is one engaged NPC's list for one second; the
  // agent's _hateTruthFromServer takes it, and the meter shows it as "srv" next to the model. Read from the end, like logs.
  const serverHate = opts.serverHate ? path.resolve(opts.serverHate) : null;
  const sh = { path: null, pos: 0, rest: Buffer.alloc(0), lines: 0, taken: 0, bad: 0, lastAt: 0 };
  function serverHateFile() {
    if (!serverHate) return null;
    let st;
    try { st = fs.statSync(serverHate); } catch { return null; }
    if (st.isFile()) return serverHate;
    return path.join(serverHate, 'tripwire-hate-' + dayOf(now()) + '.jsonl');
  }
  function readServerHate() {
    const p = serverHateFile();
    if (!p) return;
    let st;
    try { st = fs.statSync(p); } catch { return; }
    if (p !== sh.path) {   // first sight, or the day rolled over: a new file starts at its end (a fresh day's file at 0)
      sh.path = p; sh.rest = Buffer.alloc(0);
      sh.pos = (st.birthtimeMs || st.mtimeMs) >= realStartedAt ? 0 : st.size;
    }
    if (st.size < sh.pos) { sh.pos = 0; sh.rest = Buffer.alloc(0); }
    if (st.size <= sh.pos) return;
    const len = Math.min(st.size - sh.pos, MAX_READ_BYTES);
    const buf = Buffer.alloc(len);
    let got = 0, fd;
    try { fd = fs.openSync(p, 'r'); got = fs.readSync(fd, buf, 0, len, sh.pos); }
    catch { return; } finally { if (fd !== undefined) { try { fs.closeSync(fd); } catch { /* ignore */ } } }
    sh.pos += got;
    const data = Buffer.concat([sh.rest, buf.subarray(0, got)]);
    const cut = data.lastIndexOf(0x0a);
    if (cut < 0) { sh.rest = data; return; }
    sh.rest = data.subarray(cut + 1);
    for (const line of data.subarray(0, cut).toString('utf8').split(/\r?\n/)) {
      if (!line) continue;
      sh.lines++;
      let rec;
      try { rec = JSON.parse(line); } catch { sh.bad++; continue; }
      if (agent._hateTruthFromServer(rec)) sh.taken++;
      sh.lastAt = now();
    }
  }
  function pump() {
    for (const l of logs.values()) readLog(l);
    try { readServerHate(); } catch (e) { void e; }
    return Promise.resolve();
  }

  // ── Zeal pipes ───────────────────────────────────────────────────────────────────────────────────────────────────────
  // Mirrors apps/mimic/main.js: _zealLiveByChar (character -> { snapshot, dirty, pid, lastSeen }), _zealAbsorb for the
  // two message types the hate model reads (2 gauge: the target's name; 3 player: zone and ids), _retireZealChar, and
  // _zealMeleeNote for pipe type 11.
  const live = new Map();    // character -> { snapshot, dirty, pid, lastSeen }
  const pipes = new Map();   // pid -> { pid, character, connected, lastAt }
  let lastSpoke = null;      // { character, at }

  function retire(character) {
    if (!live.delete(character)) return;
    agent._setZealStateForTest(character, null);   // the agent's handler for a disconnected character: drop its state
  }
  function absorb(obj, pid) {
    const character = obj && obj.character;
    if (!character || typeof character !== 'string') return;
    let cur = live.get(character);
    if (!cur) { cur = { snapshot: {}, dirty: false }; live.set(character, cur); }
    cur.lastSeen = now();
    if (pid != null && cur.pid !== pid) {
      cur.pid = pid;
      // One client runs one character at a time: another character still pinned to this pid just logged off.
      for (const [name, other] of [...live]) if (name !== character && other.pid === pid) retire(name);
    }
    const s = cur.snapshot;
    const type = obj.type;
    if (type === 2) {   // gauge: HP per-mille, clamped to a percent, as in main.js
      const inner = pipeParseData(obj);
      if (!Array.isArray(inner)) return;
      const pct = (v) => Math.max(0, Math.min(100, Number(v) / 10));
      const self = inner.find(g => g && g.type === 1);
      const tgt = inner.find(g => g && g.type === 6 && g.text);
      const pet = inner.find(g => g && g.type === 16 && g.text);
      if (self) s.self_hp_pct = pct(self.value);
      if (tgt) { s.target_name = tgt.text; s.target_hp_pct = pct(tgt.value); } else { s.target_name = null; s.target_hp_pct = null; }
      if (pet) { s.pet_name = pet.text; s.pet_hp_pct = pct(pet.value); } else { s.pet_name = null; s.pet_hp_pct = null; }
      cur.dirty = true;
    } else if (type === 3) {   // player: a zone change clears the target and the pet
      const inner = pipeParseData(obj);
      if (inner && typeof inner === 'object') {
        if (s.zone !== inner.zone) { s.target_name = null; s.target_hp_pct = null; s.pet_name = null; s.pet_hp_pct = null; }
        s.zone = inner.zone;
        s.autoattack = !!inner.autoattack;
        s.spawn_id = pipeSpawnId(inner.spawn_id);
        s.target_id = pipeSpawnId(inner.target_id);
        s.pet_id = pipeSpawnId(inner.pet_id);
        cur.dirty = true;
      }
    }
  }
  // Pipe type 11: the player's own melee swings. The record shape is main.js's _zealMeleeNote.
  function meleeNote(obj) {
    if (!obj || (obj.type !== 11 && obj.type !== '11') || typeof obj.character !== 'string') return;
    const d = pipeParseData(obj);
    if (!d || typeof d !== 'object') return;
    const s = (v, n) => (typeof v === 'string' ? v.slice(0, n) : undefined);
    const num = (v) => (typeof v === 'number' && isFinite(v) ? v : undefined);
    builderFor(obj.character);   // the agent hands a swing to a live builder of that character
    agent._pipeMeleeIngest([{
      character: obj.character.slice(0, 40), at: now(), t: num(d.t), hand: s(d.hand, 12), result: s(d.result, 16),
      damage: num(d.damage), skill_type: num(d.skill_type), target: s(d.target, 64), target_id: num(d.target_id),
      anim: num(d.anim),
    }]);
  }
  function flushZeal() {
    for (const [character, cur] of live) {
      if (!cur.dirty) continue;
      cur.dirty = false;
      // The agent's /api/zeal-state handler stores { ...state, updatedAt } under the character.
      agent._setZealStateForTest(character, { ...cur.snapshot, updatedAt: now() });
    }
  }
  function onZealEvent(pid, obj) {
    let rec = pipes.get(pid);
    if (!rec) { rec = { pid, character: null, connected: true, lastAt: 0 }; pipes.set(pid, rec); }
    rec.lastAt = now();
    rec.connected = true;
    if (obj && typeof obj.character === 'string' && obj.character) {
      rec.character = obj.character;
      lastSpoke = { character: obj.character, at: rec.lastAt };
      noteSeen(obj.character);
    }
    try { absorb(obj, pid); } catch { /* never break the stream */ }
    try { meleeNote(obj); } catch { /* never break the stream */ }
  }
  function onZealStatus(s) {
    const connected = new Set((s && s.connectedPids) || []);
    for (const rec of pipes.values()) rec.connected = connected.has(rec.pid);
    // Pipe closed -> its character logged off (or the client exited): retire every character pinned to a gone pid.
    for (const [name, cur] of [...live]) if (cur.pid != null && !connected.has(cur.pid)) retire(name);
  }
  function idleSweep() {
    const t = now();
    for (const [name, cur] of [...live]) if (cur.lastSeen && t - cur.lastSeen > IDLE_RETIRE_MS) retire(name);
  }

  // ── Which character the meter follows ────────────────────────────────────────────────────────────────────────────────
  const meOption = opts.me || null;
  function resolveMe(override) {
    if (override) return String(override);
    if (meOption) return meOption;
    if (lastSpoke) return lastSpoke.character;
    return seen.length ? seen[0] : null;
  }
  function currentThreat(me) {
    if (!me) return null;
    const map = agent._statsForTest().currentEncounterThreatByChar || {};
    const t = map[me.toLowerCase()];
    if (!t) return null;
    if (t.flushedAt && now() - t.flushedAt > THREAT_STALE_MS) return null;   // the agent's _freshEncounterThreat
    return t;
  }
  function state(override) {
    const me = resolveMe(override);
    return { character: me, hateView: agent._hateViewLive(me), currentEncounterThreat: currentThreat(me) };
  }
  function status() {
    const t = now();
    return {
      name: 'Mimic Tripwire',
      agent_version: agent.AGENT_VERSION,
      me: resolveMe(null),
      pipes: [...pipes.values()].map(p => ({ pid: p.pid, character: p.character, connected: p.connected,
        seconds_since_last_message: p.lastAt ? Math.round((t - p.lastAt) / 1000) : null })),
      logs: [...logs.values()].map(l => ({ path: l.path, character: l.character, lines_read: l.lines })),
      builders: [...builders.values()].map(b => b.character),
      catalog_count: catalogCount,
      server_hate: serverHate ? { file: sh.path || serverHateFile(), lines_read: sh.lines, taken: sh.taken, bad: sh.bad,
        seconds_since_last_line: sh.lastAt ? Math.round((t - sh.lastAt) / 1000) : null } : null,
      hate_truth_file: agent.HATE_TRUTH_FILE,
      out,
    };
  }

  // ── Grading output ───────────────────────────────────────────────────────────────────────────────────────────────────
  function gradeFile() { return path.join(out, 'mimic-tripwire-view-' + dayOf(now()) + '.jsonl'); }
  function grade() {
    try {
      const me = resolveMe(null);
      const view = agent._hateViewLive(me);
      if (!view || !Array.isArray(view.mobs) || !view.mobs.length) return false;
      fs.mkdirSync(out, { recursive: true });
      fs.appendFileSync(gradeFile(), JSON.stringify({ at: new Date(now()).toISOString(), me, view }) + '\n');
      return true;
    } catch (e) { log('[tripwire] could not write the grading file: ' + e.message); return false; }
  }

  // ── HTTP, 127.0.0.1 only ─────────────────────────────────────────────────────────────────────────────────────────────
  let meterTemplate = null;
  function meterHtml(port) {
    if (meterTemplate === null) meterTemplate = fs.readFileSync(METER_FILE, 'utf8');
    // The page polls http://127.0.0.1:<PORT>/api/state with PORT defaulting to Mimic's agent port; point it here. Every
    // window.mimic use in the page is guarded or in a try, so it runs without Mimic's preload.
    return meterTemplate
      .replace('<title>threat</title>', '<title>Mimic Tripwire</title>')
      .replace('let PORT = 7779;', 'let PORT = ' + Number(port) + ';');
  }
  const server = http.createServer((req, res) => {
    const send = (code, type, body) => { res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' }); res.end(body); };
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, 'text/plain', 'method not allowed');
      const port = req.socket.localPort;
      const host = String(req.headers.host || '');
      if (host !== '127.0.0.1:' + port && host !== 'localhost:' + port) return send(403, 'text/plain', 'forbidden');   // no DNS rebinding
      const u = new URL(req.url, 'http://127.0.0.1');
      if (u.pathname === '/') return send(200, 'text/html; charset=utf-8', meterHtml(port));
      if (u.pathname === '/theme.css') return send(200, 'text/css; charset=utf-8', fs.readFileSync(path.join(METER_DIR, 'theme.css')));
      if (u.pathname === '/api/state') return send(200, 'application/json', JSON.stringify(state(u.searchParams.get('me'))));
      if (u.pathname === '/api/sim') return send(200, 'application/json', JSON.stringify(status()));
      return send(404, 'text/plain', 'not found');
    } catch (e) { return send(500, 'text/plain', 'error: ' + e.message); }
  });
  const ready = new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(opts.port == null ? 7790 : opts.port, '127.0.0.1', () => { server.removeListener('error', reject); resolve(server.address().port); });
  });

  // ── Wiring ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  scan();
  const timers = [
    setInterval(() => { try { scan(); } catch (e) { void e; } }, RESCAN_MS),
    setInterval(() => { try { pump(); } catch (e) { void e; } }, POLL_MS),
    setInterval(() => { try { flushZeal(); } catch (e) { void e; } }, ZEAL_FLUSH_MS),
    setInterval(() => { try { idleSweep(); } catch (e) { void e; } }, 30 * 1000),
    // The live tail's idle ticker: a builder whose fight went quiet flushes it.
    setInterval(() => { for (const b of builders.values()) { try { b.tickIdle(now()); } catch (e) { void e; } } }, IDLE_TICK_MS),
    setInterval(() => { grade(); }, GRADE_MS),
  ];
  for (const t of timers) if (t.unref) t.unref();

  let zealHandle = null;
  const startZealWatch = opts.startZealWatch || require('../apps/mimic/zealPipe.js').startZealWatch;
  try {
    zealHandle = startZealWatch({ onEvent: onZealEvent, onStatus: onZealStatus, log: (s) => log('[zeal] ' + String(s).trim()) });
  } catch (e) { log('[tripwire] could not start the Zeal pipe reader: ' + e.message); }

  let stopped = false;
  function stop() {
    if (stopped) return Promise.resolve();
    stopped = true;
    for (const t of timers) clearInterval(t);
    try { if (zealHandle && zealHandle.stop) zealHandle.stop(); } catch { /* ignore */ }
    try { agent._hateTruthFinish(); } catch { /* ignore */ }
    return new Promise((resolve) => {
      if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
      server.close(() => resolve());
    });
  }

  return { server, ready, feedLine, pump, scan, flushZeal, grade, gradeFile, status, state, stop };
}

// ── Command line ───────────────────────────────────────────────────────────────────────────────────────────────────────
function parseArgs(argv) {
  const a = { port: 7790, out: path.join('.', 'mimic-tripwire-out') };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const v = () => { if (i + 1 >= argv.length) throw new Error(k + ' needs a value'); return argv[++i]; };
    if (k === '--eq-dir') a.eqDir = v();
    else if (k === '--port') a.port = Number(v());
    else if (k === '--me') a.me = v();
    else if (k === '--out') a.out = v();
    else if (k === '--catalog') a.catalog = v();
    else if (k === '--server-hate') a.serverHate = v();
    else if (k === '-h' || k === '--help') a.help = true;
    else throw new Error('unknown argument ' + k);
  }
  return a;
}

function entriesOf(json) { return Array.isArray(json) ? json : (json && Array.isArray(json.entries) ? json.entries : []); }

// --catalog file, else the cached copy in <out>, else one download from the public catalog (no credentials).
async function loadCatalog(args) {
  if (args.catalog) {
    const entries = entriesOf(JSON.parse(fs.readFileSync(args.catalog, 'utf8')));
    return { entries, source: 'file ' + path.resolve(args.catalog) };
  }
  const cache = path.join(path.resolve(args.out), CATALOG_CACHE_NAME);
  if (fs.existsSync(cache)) return { entries: entriesOf(JSON.parse(fs.readFileSync(cache, 'utf8'))), source: 'cached ' + cache };
  const res = await fetch(CATALOG_URL, { headers: { 'User-Agent': USER_AGENT, 'Accept': 'application/json' }, signal: AbortSignal.timeout(60000) });
  if (!res.ok) throw new Error('catalog download answered ' + res.status);
  const text = await res.text();
  const entries = entriesOf(JSON.parse(text));
  fs.mkdirSync(path.dirname(cache), { recursive: true });
  fs.writeFileSync(cache, text);
  return { entries, source: 'downloaded ' + CATALOG_URL + ' (saved to ' + cache + ')' };
}

async function main() {
  let args;
  try { args = parseArgs(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exit(2); }
  if (args.help || !args.eqDir) {
    console.log('usage: node scripts/mimic-tripwire.js --eq-dir "<EverQuest folder>" [--port 7790] [--me <character>] [--out ./mimic-tripwire-out] [--catalog <spell-catalog.json>] [--server-hate <folder>]');
    process.exit(args.help ? 0 : 2);
  }
  if (!Number.isInteger(args.port) || args.port < 0 || args.port > 65535) { console.error('--port must be 0-65535'); process.exit(2); }
  if (process.platform !== 'win32') console.log('[tripwire] not Windows: no Zeal pipes will be found; logs only.');
  let catalog;
  try { catalog = await loadCatalog(args); } catch (e) { console.error('[tripwire] spell catalog: ' + e.message); process.exit(1); }
  const sim = createSim({ eqDir: args.eqDir, port: args.port, me: args.me, out: args.out, catalogEntries: catalog.entries,
    serverHate: args.serverHate });
  let port;
  try { port = await sim.ready; } catch (e) { console.error('[tripwire] could not listen on 127.0.0.1:' + args.port + ': ' + e.message); process.exit(1); }
  const st = sim.status();
  console.log('Mimic Tripwire');
  console.log('  meter:        http://127.0.0.1:' + port + '/   (status: /api/sim)');
  console.log('  spell catalog: ' + st.catalog_count + ' spells, ' + catalog.source);
  console.log('  logs tailed:  ' + (st.logs.length ? '' : 'none yet (rescanning every ' + RESCAN_MS / 1000 + ' s)'));
  for (const l of st.logs) console.log('    ' + l.character + '  ' + l.path);
  console.log('  server hate lists: ' + (st.server_hate ? 'reading ' + st.server_hate.file + ' (tripwire_hate.lua)'
    : 'none (no --server-hate); a GM #hatelist still works'));
  console.log('  GM #hatelist blocks, if any, are written by the agent to: ' + st.hate_truth_file);
  console.log('  grading file: ' + sim.gradeFile());
  console.log('  nothing is uploaded; nothing is written under the EQ folder.   Ctrl+C to stop.');
  let closing = false;
  const bye = () => { if (closing) return; closing = true; sim.stop().then(() => process.exit(0), () => process.exit(0)); };
  process.on('SIGINT', bye);
  process.on('SIGTERM', bye);
}

if (require.main === module) {
  main().catch((e) => { console.error('[tripwire] ' + (e && e.stack || e)); process.exit(1); });
}

module.exports = { createSim, parseArgs, loadCatalog, CATALOG_URL, USER_AGENT };
