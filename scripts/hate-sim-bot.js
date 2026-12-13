#!/usr/bin/env node
// scripts/hate-sim-bot.js — a LOCAL stand-in for the guild bot, for testing the raid-wide hate merge
// against a private test server with several game clients, each running Raid Mimic.
//
// Start Mimic with  MIMIC_BOT_URL=http://127.0.0.1:8787/api/agent/encounter  so its agent talks here and
// nothing from the test fights reaches production.
//
//   node scripts/hate-sim-bot.js [--port 8787] [--host 127.0.0.1] [--catalog <file>] [--out <dir>]
//
// Real: POST /api/agent/hate-lists and GET /api/agent/hate-merged (utils/hateMerge.js, as the bot does),
// GET /api/agent/spell-catalog (same shape as the bot: { version, fetched_at, count, entries }, ETag, 304).
// Everything else under /api/agent/ is acknowledged and discarded. Zero dependencies.
'use strict';

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { createStore, noteHateUpload, mergeHateLists } = require('../utils/hateMerge');

const GUILD = 'sim';
const HATE_BODY_CAP = 128 * 1024;
const OTHER_BODY_CAP = 10 * 1024 * 1024;
const CATALOG_URL = 'https://wolfpackparse.up.railway.app/api/public/catalog/spell-catalog';
const CATALOG_CACHE_NAME = 'hate-sim-spell-catalog.json';

function parseArgs(argv) {
  const o = { port: 8787, host: '127.0.0.1', catalog: null, out: './hate-sim-out' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const v = () => argv[++i];
    if (a === '--port') o.port = Number(v());
    else if (a === '--host') o.host = v();
    else if (a === '--catalog') o.catalog = v();
    else if (a === '--out') o.out = v();
    else throw new Error('unknown argument: ' + a);
  }
  return o;
}

// Same tag the real bot computes: sha1 of the body without its fetched_at, quoted.
function catalogEtag(body) {
  return '"' + crypto.createHash('sha1').update(body.replace(/"fetched_at":"[^"]*",/, '')).digest('hex') + '"';
}

function downloadCatalog(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'hate-sim-bot' } }, res => {
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('catalog download HTTP ' + res.statusCode)); }
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    });
    req.on('error', reject);
    req.setTimeout(60000, () => req.destroy(new Error('catalog download timed out')));
  });
}

// Resolve the catalog: --catalog file, else cache file beside the out dir, else download once and cache.
async function loadCatalog(opts) {
  const cacheFile = path.join(path.dirname(path.resolve(opts.out)), CATALOG_CACHE_NAME);
  let source, body;
  if (opts.catalog) { body = fs.readFileSync(opts.catalog, 'utf8'); source = 'file ' + opts.catalog; }
  else if (fs.existsSync(cacheFile)) { body = fs.readFileSync(cacheFile, 'utf8'); source = 'cache ' + cacheFile; }
  else {
    body = await (opts.download || downloadCatalog)(CATALOG_URL);
    fs.writeFileSync(cacheFile, body);
    source = 'downloaded ' + CATALOG_URL + ' (saved ' + cacheFile + ')';
  }
  const data = JSON.parse(body);
  if (!data || !Array.isArray(data.entries)) throw new Error('catalog has no entries array');
  return { body, etag: catalogEtag(body), count: data.entries.length, source };
}

function readBody(req, cap) {
  return new Promise(resolve => {
    const chunks = []; let total = 0; let over = false;
    req.on('data', c => { total += c.length; if (total > cap) over = true; else chunks.push(c); });
    req.on('end', () => resolve({ over, body: Buffer.concat(chunks) }));
    req.on('error', () => resolve({ over: false, body: Buffer.alloc(0) }));
  });
}

function sendJson(res, code, obj, headers) {
  res.writeHead(code, Object.assign({ 'Content-Type': 'application/json' }, headers));
  res.end(JSON.stringify(obj));
}

// opts: { catalog: {body, etag, count}, out, mergeTickMs (default 3000), summaryMs (default 60000), quiet, now }
function createServer(opts) {
  const o = opts || {};
  const out = path.resolve(o.out || './hate-sim-out');
  const now = o.now || Date.now;
  const store = createStore();
  const counts = Object.create(null);
  const catalog = o.catalog || null;

  function tick() {
    const m = mergeHateLists(store, GUILD, now(), {});
    if (!m.mobs.length) return;
    fs.mkdirSync(out, { recursive: true });
    const day = new Date(now()).toISOString().slice(0, 10);
    const line = JSON.stringify({ at: new Date(m.at).toISOString(), uploaders: m.uploaders, mobs: m.mobs });
    fs.appendFileSync(path.join(out, 'hate-sim-merged-' + day + '.jsonl'), line + '\n');
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x');
      const p = url.pathname;
      const isAgent = p.startsWith('/api/agent/');
      if (isAgent && !req.headers.authorization) return sendJson(res, 401, { error: 'no Authorization header' });

      if (req.method === 'GET') {
        if (p === '/api/agent/hate-merged') {
          const raw = url.searchParams.get('mobs') || '';
          const mobs = raw ? raw.split(',').map(s => s.trim()).filter(Boolean).slice(0, 12) : null;
          return sendJson(res, 200, mergeHateLists(store, GUILD, now(), { mobs }));
        }
        if (p === '/api/agent/spell-catalog' && catalog) {
          const inm = req.headers['if-none-match'];
          const h = { ETag: catalog.etag, 'Cache-Control': 'max-age=3600' };
          if (inm && inm === catalog.etag) { res.writeHead(304, h); return res.end(); }
          res.writeHead(200, Object.assign({ 'Content-Type': 'application/json' }, h));
          return res.end(catalog.body);
        }
        return sendJson(res, 404, { error: 'not in hate sim' });
      }

      if (req.method === 'POST' && isAgent) {
        counts[p] = (counts[p] || 0) + 1;
        if (p === '/api/agent/hate-lists') {
          const { over, body } = await readBody(req, HATE_BODY_CAP);
          if (over) { res.writeHead(413); return res.end(); }
          let payload;
          try { payload = JSON.parse(body.toString('utf8')); }
          catch { return sendJson(res, 400, { error: 'invalid JSON' }); }
          const ok = noteHateUpload(store, GUILD, payload && (payload.uploader || payload.character),
            payload && payload.hate, now());
          return sendJson(res, ok ? 200 : 400, { ok: !!ok });
        }
        const { over } = await readBody(req, OTHER_BODY_CAP);
        if (over) { res.writeHead(413); return res.end(); }
        return sendJson(res, 200, { ok: true, sim: true });
      }

      if (req.method === 'POST') return sendJson(res, 404, { error: 'not in hate sim' });
      res.writeHead(405, { Allow: 'GET, POST' });
      return res.end();
    } catch (err) {
      try { sendJson(res, 500, { error: String(err && err.message || err) }); } catch { /* socket gone */ }
    }
  });

  // Timers start with the server and stop with it, so a test that closes the server leaves nothing running.
  let tickTimer = null, sumTimer = null;
  server.on('listening', () => {
    tickTimer = setInterval(() => { try { tick(); } catch (e) { console.log('[hate-sim] tick failed: ' + e.message); } },
      o.mergeTickMs || 3000);
    sumTimer = setInterval(() => {
      const keys = Object.keys(counts);
      if (!keys.length || o.quiet) return;
      console.log('[hate-sim] posts/60s: ' + keys.map(k => k.replace('/api/agent/', '') + '=' + counts[k]).join(' '));
      for (const k of keys) counts[k] = 0;
    }, o.summaryMs || 60000);
  });
  server.on('close', () => { clearInterval(tickTimer); clearInterval(sumTimer); });
  server.simTick = tick;   // flush hook for shutdown and tests
  return server;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const catalog = await loadCatalog(opts);
  const server = createServer({ catalog, out: opts.out });
  server.listen(opts.port, opts.host, () => {
    const a = server.address();
    console.log('[hate-sim] listening on http://' + a.address + ':' + a.port);
    console.log('[hate-sim] spell catalog: ' + catalog.count + ' spells from ' + catalog.source);
    console.log('[hate-sim] merged lists -> ' + path.resolve(opts.out));
    console.log('[hate-sim] only localhost is bound unless --host is given. Mimic: MIMIC_BOT_URL=http://' +
      (a.address === '0.0.0.0' ? '127.0.0.1' : a.address) + ':' + a.port + '/api/agent/encounter');
  });
  process.on('SIGINT', () => {
    try { server.simTick(); } catch { /* nothing to flush */ }
    server.close();
    process.exit(0);
  });
}

module.exports = { createServer, loadCatalog, parseArgs, catalogEtag };

if (require.main === module) main().catch(e => { console.error('[hate-sim] ' + e.message); process.exit(1); });
