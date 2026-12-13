// test/hate-sim-bot.test.js — the local stand-in bot for hate-merge testing (scripts/hate-sim-bot.js).
// No network: the catalog comes from a fixture file.
//
// Run: npx vitest run test/hate-sim-bot.test.js

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { createServer, loadCatalog } = require('../scripts/hate-sim-bot.js');

const AUTH = { Authorization: 'Bearer anything' };
let dir, server, base, out;

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hate-sim-'));
  out = path.join(dir, 'out');
  const file = path.join(dir, 'catalog.json');
  fs.writeFileSync(file, JSON.stringify({ version: 10, fetched_at: '2026-01-01T00:00:00.000Z', count: 1,
    entries: [{ id: 3, name: 'Test Spell', dur: 0 }] }));
  const catalog = await loadCatalog({ catalog: file, out });
  server = createServer({ catalog, out, mergeTickMs: 50, quiet: true });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + server.address().port;
});
afterAll(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });

const post = (p, body) => fetch(base + p, { method: 'POST', headers: { ...AUTH, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const e = (name, hate) => ({ name, hate, est: [], pet_owner: null });

describe('hate sim bot', () => {
  it('rejects /api/agent/* with no Authorization header', async () => {
    expect((await fetch(base + '/api/agent/hate-merged')).status).toBe(401);
    expect((await fetch(base + '/api/agent/encounter', { method: 'POST', body: '{}' })).status).toBe(401);
  });

  it('merges hate lists from two uploaders; a self view beats a seen one', async () => {
    expect((await post('/api/agent/hate-lists', { uploader: 'Aldenmar', hate: [{ mob: 'a gnoll', entries: [e('Aldenmar', 500), e('Brackwyn', 900)] }] })).status).toBe(200);
    expect((await post('/api/agent/hate-lists', { uploader: 'Brackwyn', hate: [{ mob: 'a gnoll', entries: [e('Brackwyn', 700)] }] })).status).toBe(200);
    const m = await (await fetch(base + '/api/agent/hate-merged?mobs=a%20gnoll', { headers: AUTH })).json();
    expect(m.uploaders).toBe(2);
    const row = m.mobs[0].entries.find(x => x.name === 'Brackwyn');
    expect(row).toMatchObject({ hate: 700, src: 'self' });   // not the 900 Aldenmar saw
    expect(m.mobs[0].top).toBe('Brackwyn');
  });

  it('serves the catalog with an ETag and answers 304 on a match', async () => {
    const r = await fetch(base + '/api/agent/spell-catalog?x=1', { headers: AUTH });
    expect(r.status).toBe(200);
    const etag = r.headers.get('etag');
    expect(etag).toMatch(/^"[0-9a-f]{40}"$/);
    expect((await r.json()).entries[0].name).toBe('Test Spell');
    const r2 = await fetch(base + '/api/agent/spell-catalog', { headers: { ...AUTH, 'If-None-Match': etag } });
    expect(r2.status).toBe(304);
  });

  it('acknowledges and discards other agent POSTs', async () => {
    const r = await post('/api/agent/encounter', { big: 'x'.repeat(1000) });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, sim: true });
  });

  it('404s an unknown GET and 405s other methods', async () => {
    const r = await fetch(base + '/api/agent/latest-version', { headers: AUTH });
    expect(r.status).toBe(404);
    expect((await r.json()).error).toBe('not in hate sim');
    expect((await fetch(base + '/api/agent/hate-merged', { method: 'DELETE', headers: AUTH })).status).toBe(405);
  });

  it('writes a merged JSONL line on the tick', async () => {
    // The 50 ms tick can write a line between the two uploads above (it did on a slow CI runner, 2026-12-13: the FIRST
    // line read "uploaders 1"). So wait for the newest line to carry both, and assert on that one.
    const deadline = Date.now() + 3000;
    let files = [], line = null;
    while (Date.now() < deadline) {
      files = fs.existsSync(out) ? fs.readdirSync(out).filter(f => /^hate-sim-merged-\d{4}-\d\d-\d\d\.jsonl$/.test(f)) : [];
      if (files.length) {
        const rows = fs.readFileSync(path.join(out, files[0]), 'utf8').trim().split('\n').filter(Boolean);
        try { line = JSON.parse(rows[rows.length - 1]); } catch { line = null; }   // a line caught mid-write
        if (line && line.uploaders === 2) break;
      }
      await new Promise(r => setTimeout(r, 50));
    }
    expect(files.length).toBe(1);
    expect(line.uploaders).toBe(2);
    expect(line.mobs[0].key).toBe('a gnoll');
  });
});
