#!/usr/bin/env node
// Threat ground-truth capture (DECISIONS §696): records the raw Zeal pipe of every EverQuest client started from ONE
// client folder, plus those clients' logs, to a capture folder. Windows only. No network: it never talks to the
// guild site, the bot or any server, so a local test fight can never reach production. Run it with Mimic CLOSED,
// because Mimic reads the same pipes and uploads.
//
//   node scripts/threat-capture.js --client A:\EQ-local --out D:\captures\2026-12-12
//   (Ctrl+C to stop: the logs are copied then)
//
// Why it is built this way: Zeal writes each pipe message asynchronously and frees the message text as soon as the
// write is queued, which is only safe while the reader keeps the 32 KB pipe buffer drained (named_pipe.cpp, fork
// wolfpack-beta). So the read path here does nothing but append bytes: no JSON parsing, no per-message work, one
// connection per client, and an index line (byte offset, receive time) per chunk so the replay can rebuild timing.
// Only clients whose eqgame.exe lives under --client are touched, so the live game is never read.
'use strict';
const fs = require('fs');
const net = require('net');
const path = require('path');
const { execFileSync } = require('child_process');

function arg(name, dflt) {
  const i = process.argv.indexOf('--' + name);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : dflt;
}
const CLIENT = arg('client', '');
const OUT = arg('out', '');
const SCAN_MS = Number(arg('scan-ms', '3000')) || 3000;
if (process.platform !== 'win32') { console.error('Windows only (Zeal pipes).'); process.exit(2); }
if (!CLIENT || !OUT) { console.error('usage: node scripts/threat-capture.js --client <EQ-local folder> --out <capture folder>'); process.exit(2); }
const clientDir = path.resolve(CLIENT).toLowerCase() + path.sep;
fs.mkdirSync(OUT, { recursive: true });
const startedAt = Date.now();

// eqgame.exe processes started from the test client folder only.
function testClientPids() {
  let out = '';
  try {
    out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      "Get-CimInstance Win32_Process -Filter \"Name='eqgame.exe'\" | ForEach-Object { \"$($_.ProcessId)`t$($_.ExecutablePath)\" }"],
    { encoding: 'utf8', windowsHide: true, timeout: 10000 });
  } catch { return []; }
  return out.split(/\r?\n/).map(l => l.split('\t')).filter(p => p.length === 2 && p[1])
    .filter(p => path.resolve(p[1]).toLowerCase().startsWith(clientDir)).map(p => Number(p[0])).filter(Boolean);
}

const open = new Map();   // pid -> { sock, raw, idx, bytes }
function connect(pid) {
  if (open.has(pid)) return;
  const raw = fs.createWriteStream(path.join(OUT, `zeal-${pid}.raw`), { flags: 'a', highWaterMark: 1 << 20 });
  const idx = fs.createWriteStream(path.join(OUT, `zeal-${pid}.idx`), { flags: 'a', highWaterMark: 1 << 16 });
  const st = { sock: null, raw, idx, bytes: 0 };
  open.set(pid, st);
  const sock = net.connect(`\\\\.\\pipe\\zeal_${pid}`);
  st.sock = sock;
  sock.on('connect', () => console.log(`[capture] reading zeal_${pid}`));
  sock.on('data', (buf) => {   // the hot path: append, note offset and time, nothing else
    idx.write(`${st.bytes}\t${Date.now()}\n`);
    raw.write(buf);
    st.bytes += buf.length;
  });
  const done = (why) => {
    if (open.get(pid) !== st) return;
    open.delete(pid);
    raw.end(); idx.end();
    console.log(`[capture] zeal_${pid} closed (${why}), ${st.bytes} bytes`);
  };
  sock.on('error', (e) => done(e.code || 'error'));
  sock.on('close', () => done('closed'));
}

function scan() { for (const pid of testClientPids()) connect(pid); }
scan();
const timer = setInterval(scan, SCAN_MS);

// On stop: copy each test-client log written during the capture. Logs are files, so this never touches a pipe.
function copyLogs() {
  const logDir = path.join(CLIENT, 'Logs');
  let n = 0;
  try {
    for (const f of fs.readdirSync(logDir)) {
      if (!/^eqlog_.*\.txt$/i.test(f)) continue;
      const src = path.join(logDir, f);
      if (fs.statSync(src).mtimeMs < startedAt) continue;
      fs.copyFileSync(src, path.join(OUT, f));
      n++;
    }
  } catch (e) { console.error(`[capture] could not read ${logDir}: ${e.message}`); }
  fs.writeFileSync(path.join(OUT, 'capture.json'), JSON.stringify({
    client: CLIENT, started: new Date(startedAt).toISOString(), stopped: new Date().toISOString(),
    format: 'zeal-<pid>.raw is the pipe byte stream as received; zeal-<pid>.idx is "<byte offset>\\t<receive ms>" per chunk',
  }, null, 2));
  console.log(`[capture] copied ${n} log file(s) to ${OUT}`);
}
process.on('SIGINT', () => {
  clearInterval(timer);
  for (const st of open.values()) { try { st.sock.destroy(); } catch { /* closing anyway */ } }
  setTimeout(() => { copyLogs(); process.exit(0); }, 500);
});
console.log(`[capture] watching eqgame.exe under ${clientDir} every ${SCAN_MS} ms; Ctrl+C to stop`);
