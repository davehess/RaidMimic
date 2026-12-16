// test/agent-web-bridge.test.js — the one route a page on our own site may read from the agent's local port.
//
// The guild lead, 2026-12-14 ("C is the differentiator"): a web page shows this PC's live Zeal-fed state by reading the
// agent directly, nothing through our servers. The local port refuses every other website (test/agent-local-guard), so
// the exception must stay narrow: GET/OPTIONS on exactly /api/web-bridge, from an allowed origin, loopback Host, and
// still 403 until the player allows it on the local /bridge page.
//
// Runs the real guard + route source behind a real HTTP server, with the agent's other functions stubbed.
//
// Run: npx vitest run test/agent-web-bridge.test.js

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readSource, sliceBlock, AGENT_INDEX } from './_source-slice.js';

const src = readSource(AGENT_INDEX);
const block = sliceBlock(src, 'const _LOCAL_SECRET =', "  res.end(JSON.stringify({ v: 1, agent: AGENT_VERSION, me }));\n  return true;\n}");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'webbridge-'));
const ME = { ok: true, character: 'Aldenmar', hp: { pct: 88 }, target: { name: 'a councilman', hp_pct: 42 } };

function load() {
  const prelude = 'const { fs, path, __dirname, AGENT_VERSION, _readBody, _serializeMeState } = __deps;\n';
  // eslint-disable-next-line no-new-func
  return new Function('__deps', prelude + block + '\nreturn { _localGuardBlock, _webBridgeRoute, _webBridgeOriginOk };')({
    fs, path, __dirname: tmp, AGENT_VERSION: '9.9.9',
    _readBody: (req) => new Promise((ok) => { let b = ''; req.on('data', c => { b += c; }); req.on('end', () => ok(b)); }),
    _serializeMeState: () => ME,
  });
}

let server, port, m;
beforeAll(async () => {
  m = load();
  server = http.createServer(async (req, res) => {
    if (m._localGuardBlock(req, res)) return;
    if (await m._webBridgeRoute(req, res)) return;
    res.writeHead(404); res.end();
  });
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  port = server.address().port;
});
afterAll(() => { server.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

function call(method, p, headers = {}, body) {
  return new Promise((ok, bad) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: p, headers: { host: `127.0.0.1:${port}`, ...headers } }, (res) => {
      let b = ''; res.on('data', c => { b += c; }); res.on('end', () => ok({ status: res.statusCode, headers: res.headers, body: b }));
    });
    req.on('error', bad);
    if (body) req.write(body);
    req.end();
  });
}
const SITE = 'https://b.wolfpack.quest';

describe('agent web bridge', () => {
  it('a foreign website is refused by the guard, with no CORS header', async () => {
    const r = await call('GET', '/api/web-bridge', { origin: 'https://evil.example' });
    expect(r.status).toBe(403);
    expect(r.body).toBe('{"error":"forbidden"}');
    expect(r.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('our site is let through to the route, which answers not_allowed until the player allows it', async () => {
    const r = await call('GET', '/api/web-bridge', { origin: SITE });
    expect(r.status).toBe(403);
    expect(r.headers['access-control-allow-origin']).toBe(SITE);
    const j = JSON.parse(r.body);
    expect(j.error).toBe('not_allowed');
    expect(j.allow_url).toBe(`http://127.0.0.1:${port}/bridge?site=${encodeURIComponent(SITE)}`);
  });

  // The guild lead, 2026-12-16: /live went to production and raidmimic.com. Each site is its own origin, allowed on its own.
  it('production and raidmimic.com are let through too, each asking for its own Allow', async () => {
    for (const site of ['https://wolfpack.quest', 'https://raidmimic.com', 'https://www.raidmimic.com', 'https://b.raidmimic.com']) {
      const r = await call('GET', '/api/web-bridge', { origin: site });
      expect(r.status, site).toBe(403);
      expect(r.headers['access-control-allow-origin'], site).toBe(site);
      expect(JSON.parse(r.body).allow_url, site).toBe(`http://127.0.0.1:${port}/bridge?site=${encodeURIComponent(site)}`);
    }
    for (const site of ['http://raidmimic.com', 'https://raidmimic.com.evil.example', 'https://x.wolfpack.quest']) {
      expect((await call('GET', '/api/web-bridge', { origin: site })).status, site).toBe(403);
      expect((await call('GET', '/api/web-bridge', { origin: site })).body, site).toBe('{"error":"forbidden"}');
    }
  });

  it('the allow page names the site it was opened for, and only a listed one', async () => {
    const rm = await call('GET', `/bridge?site=${encodeURIComponent('https://raidmimic.com')}`);
    expect(rm.body).toContain('<b>raidmimic.com</b> asks');
    expect(rm.body).toContain('origin:"https://raidmimic.com"');
    const evil = await call('GET', `/bridge?site=${encodeURIComponent('https://evil.example')}`);
    expect(evil.body).not.toContain('evil.example');
    expect(evil.body).toContain(`<b>${new URL(SITE).host}</b> asks`);
  });

  it('our site gets nothing else on the port: other routes, other methods, the allow switch', async () => {
    expect((await call('GET', '/api/me', { origin: SITE })).status).toBe(403);
    expect((await call('GET', '/api/web-bridge/x', { origin: SITE })).status).toBe(403);
    expect((await call('POST', '/api/web-bridge', { origin: SITE })).status).toBe(403);
    const allow = await call('POST', '/api/web-bridge/allow', { origin: SITE, 'content-type': 'application/json' }, JSON.stringify({ origin: SITE, on: true }));
    expect(allow.status).toBe(403);
    expect((await call('GET', '/api/web-bridge', { origin: SITE })).status).toBe(403);
  });

  it('a rebound Host is refused even from our site', async () => {
    const r = await call('GET', '/api/web-bridge', { origin: SITE, host: 'evil.example' });
    expect(r.status).toBe(403);
    expect(r.body).toBe('{"error":"forbidden"}');
  });

  it('the allow page cannot be framed', async () => {
    const r = await call('GET', '/bridge');
    expect(r.status).toBe(200);
    expect(r.headers['x-frame-options']).toBe('DENY');
    expect(r.headers['content-security-policy']).toMatch(/frame-ancestors 'none'/);
  });

  it('the allow switch takes only an allowed origin and a boolean', async () => {
    const local = { origin: `http://127.0.0.1:${port}`, 'content-type': 'application/json' };
    expect((await call('POST', '/api/web-bridge/allow', local, JSON.stringify({ origin: 'https://evil.example', on: true }))).status).toBe(400);
    expect((await call('POST', '/api/web-bridge/allow', local, JSON.stringify({ origin: SITE, on: 'yes' }))).status).toBe(400);
  });

  it('once allowed locally, our site reads the live state, and turning it off stops it', async () => {
    const local = { origin: `http://127.0.0.1:${port}`, 'content-type': 'application/json' };
    const on = await call('POST', '/api/web-bridge/allow', local, JSON.stringify({ origin: SITE, on: true }));
    expect(JSON.parse(on.body)).toEqual({ ok: true, on: true });
    expect(JSON.parse(fs.readFileSync(path.join(tmp, 'logsync.web-bridge.json'), 'utf8')).allowed).toEqual([SITE]);
    const r = await call('GET', '/api/web-bridge?t=1', { origin: SITE });
    expect(r.status).toBe(200);
    expect(r.headers['access-control-allow-origin']).toBe(SITE);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(JSON.parse(r.body)).toEqual({ v: 1, agent: '9.9.9', me: ME });
    const pre = await call('OPTIONS', '/api/web-bridge', { origin: SITE, 'access-control-request-private-network': 'true' });
    expect(pre.status).toBe(204);
    expect(pre.headers['access-control-allow-private-network']).toBe('true');
    await call('POST', '/api/web-bridge/allow', local, JSON.stringify({ origin: SITE, on: false }));
    expect((await call('GET', '/api/web-bridge', { origin: SITE })).status).toBe(403);
  });
});
