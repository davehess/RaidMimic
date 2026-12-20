#!/usr/bin/env node
'use strict';
// Bench rig, step 2: replay logs through real agent copies, one per simulated player.
//
//   node scripts/bench/run.js --bot-url https://<bot-host> --tokens ~/rig-tokens.json \
//        [--clients 4] [--logs <dir>] [--skew-sec 20] [--ago-sec 180] [--seed 1] [--keep]
//
// --bot-url is REQUIRED and has no default, so nothing fires at production unless you type the address.
// Either the bot's base URL or its full .../api/agent/encounter URL is accepted.
//
// Each client gets its own temp dir holding a copy of the agent (index.js + package.json): the agent keeps its queue,
// session and stats files beside itself, and os.tmpdir() holds its one-uploader-per-PC lock, so TMPDIR/HOME are pointed
// into the client's dir too (otherwise only one client would upload). The agent runs with TZ=UTC and the log's stamps
// are shifted to match, so there is no time-zone ambiguity.
//
// Mode: `--since/--until` (the backfill replay). `--once` is NOT used: it tails from the END of the file and reads
// nothing from a finished log (tailFile starts at the file size).

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const {
  REPO_ROOT, parseArgs, logFileName, characterFromLogName, shiftLog, logSpan, skewFor, deltaFor, formatStamp, table,
} = require('./lib');

const AGENT_DIR = path.join(REPO_ROOT, 'packages', 'wolfpack-logsync');
const DEFAULT_LOG = path.join(REPO_ROOT, 'test', 'fixtures', 'golden', 'raid-pull.log');

// Accept the base URL or the full encounter URL; the agent wants the latter.
function encounterUrl(botUrl) {
  const u = String(botUrl || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\/[^\s/]+/i.test(u)) throw new Error('--bot-url must be an http(s) address');
  return /\/api\/agent\/encounter$/.test(u) ? u : u + '/api/agent/encounter';
}

// The agent's argv for one client (pure; tested).
function agentArgv({ logPath, sinceIso, untilIso, botUrl, token, webPort }) {
  return ['index.js', '--since', sinceIso, '--until', untilIso, '--log', logPath, '--bot-url', botUrl, '--token', token,
    '--no-service-check', '--web-port', String(webPort), '--no-auto-open'];
}

function loadClients(args) {
  const tokensFile = args.tokens && String(args.tokens);
  if (!tokensFile) throw new Error('--tokens <file written by seed.js> is required');
  const t = JSON.parse(fs.readFileSync(tokensFile, 'utf8'));
  const byName = new Map(t.players.map(p => [p.name.toLowerCase(), p]));
  if (args.logs) {
    const dir = String(args.logs);
    const files = fs.readdirSync(dir).filter(f => fs.statSync(path.join(dir, f)).isFile());
    return files.map(f => {
      const ch = characterFromLogName(f);
      const p = ch && byName.get(ch.toLowerCase());
      if (!p) throw new Error(`log "${f}" names ${ch || 'no character'}, which has no token in ${tokensFile} (seeded: ${[...byName.values()].map(x => x.name).join(', ')})`);
      return { name: p.name, token: p.token, source: path.join(dir, f) };
    });
  }
  const n = Number(args.clients || 4);
  if (!Number.isInteger(n) || n < 1 || n > t.players.length) throw new Error(`--clients must be 1..${t.players.length}`);
  return t.players.slice(0, n).map(p => ({ name: p.name, token: p.token, source: DEFAULT_LOG }));
}

function runClient(c, i, opts) {
  return new Promise(async resolve => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), `rig-${c.name.toLowerCase()}-`));
    const res = { name: c.name, dir, exit: null, backfill: false, drained: false, problems: [], note: '' };
    try {
      fs.mkdirSync(path.join(dir, 'tmp')); fs.mkdirSync(path.join(dir, 'home'));
      for (const f of ['index.js', 'package.json']) fs.copyFileSync(path.join(AGENT_DIR, f), path.join(dir, f));
      const text = fs.readFileSync(c.source, 'utf8');
      const skew = skewFor(c.name, opts.skewSec, opts.seed);
      const delta = deltaFor(text, { nowMs: Date.now(), agoSec: opts.agoSec, skewSec: skew });
      if (delta === null) throw new Error(`${c.source} has no timestamped lines`);
      const shifted = shiftLog(text, delta);
      const span = logSpan(shifted);
      const logPath = path.join(dir, logFileName(c.name));
      fs.writeFileSync(logPath, shifted);
      res.note = `skew ${skew >= 0 ? '+' : ''}${skew}s, ends ${formatStamp(span.last)}`;

      const argv = agentArgv({
        logPath, botUrl: opts.botUrl, token: c.token, webPort: opts.basePort + i,
        sinceIso: new Date(span.first - 1000).toISOString(), untilIso: new Date(span.last + 60000).toISOString(),
      });
      const env = {
        ...process.env, TZ: 'UTC', TMPDIR: path.join(dir, 'tmp'), TEMP: path.join(dir, 'tmp'), TMP: path.join(dir, 'tmp'),
        HOME: path.join(dir, 'home'), USERPROFILE: path.join(dir, 'home'),
      };
      delete env.WOLFPACK_BOT_URL; delete env.WOLFPACK_TOKEN; delete env.WOLFPACK_AGENT_TOKEN;
      const out = fs.createWriteStream(path.join(dir, 'agent.log'));
      const child = spawn(process.execPath, argv, { cwd: dir, env });
      let buf = '';
      const onData = d => { out.write(d); buf += d; if (buf.length > 2e5) buf = buf.slice(-1e5); };
      child.stdout.on('data', onData); child.stderr.on('data', onData);
      let exited = false;
      child.on('exit', code => { exited = true; res.exit = code; });

      // The backfill never exits by itself (timers keep the process alive). Wait for "Backfill complete.", then for
      // the upload jitter (up to 15 s) and the queue to empty, then stop it.
      const t0 = Date.now();
      while (!exited && Date.now() - t0 < opts.timeoutSec * 1000) {
        await new Promise(r => setTimeout(r, 1000));
        if (!res.backfill && /Backfill complete\./.test(buf)) { res.backfill = true; res.doneAt = Date.now(); }
        if (res.backfill && Date.now() - res.doneAt > opts.lingerSec * 1000 && queueEncounters(dir) === 0) { res.drained = true; break; }
      }
      if (!exited) { child.kill('SIGTERM'); await new Promise(r => setTimeout(r, 1500)); if (!exited) child.kill('SIGKILL'); }
      out.end();
      const all = fs.readFileSync(path.join(dir, 'agent.log'), 'utf8');
      res.problems = [...new Set(all.split('\n').filter(l => /permanent failure|plan_required|hub_scope|unauthorized|session token invalid|FATAL|PARKING/i.test(l)).map(l => l.trim().slice(0, 160)))].slice(0, 4);
      res.left = queueEncounters(dir);
    } catch (e) { res.problems.push(e.message); }
    resolve(res);
  });
}

// Encounter entries still waiting in the agent's durable queue (NDJSON or a JSON array; missing file = 0).
function queueEncounters(dir) {
  let t;
  try { t = fs.readFileSync(path.join(dir, 'logsync.queue.json'), 'utf8'); } catch { return 0; }
  return (t.match(/"kind"\s*:\s*"encounter"/g) || []).length;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args['bot-url'] || args['bot-url'] === true) throw new Error('--bot-url is required (no default: this uploads to whatever you name)');
  const opts = {
    botUrl: encounterUrl(args['bot-url']), skewSec: Number(args['skew-sec'] ?? 20), agoSec: Number(args['ago-sec'] ?? 180),
    seed: args.seed ?? 1, basePort: Number(args['base-port'] || 17800), lingerSec: Number(args['linger-sec'] || 20),
    timeoutSec: Number(args['timeout-sec'] || 180),
  };
  const clients = loadClients(args);
  console.log(`replaying ${clients.length} client(s) to ${opts.botUrl}`);
  const results = [];
  await Promise.all(clients.map(async (c, i) => { await new Promise(r => setTimeout(r, i * 1500)); results.push(await runClient(c, i, opts)); }));
  results.sort((a, b) => a.name.localeCompare(b.name));
  console.log('\n' + table(results.map(r => ({
    client: r.name, exit: r.exit, backfill: r.backfill ? 'done' : 'NO', queue_left: r.left ?? '?',
    result: r.problems.length ? 'PROBLEM' : (r.drained ? 'sent' : 'unconfirmed'), note: r.note,
  })), ['client', 'exit', 'backfill', 'queue_left', 'result', 'note']));
  for (const r of results) for (const p of r.problems) console.log(`  ${r.name}: ${p}`);
  console.log(`\nagent logs: ${results.map(r => path.join(r.dir, 'agent.log')).join('\n            ')}`);
  if (!args.keep) { /* dirs are kept: they hold agent.log; delete them yourself when done */ }
  process.exit(results.some(r => r.problems.length) ? 2 : 0);
}

if (require.main === module) main().catch(e => { console.error('run failed:', e.message); process.exit(1); });
module.exports = { encounterUrl, agentArgv };
