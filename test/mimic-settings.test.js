// Mimic settings sync: GET/PUT /api/agent/settings (utils/mimicSettings.js + the route in index.js).
import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { BOT_INDEX, readSource, stripJs } from './_source-slice.js';

const require = createRequire(import.meta.url);
const ms = require('../utils/mimicSettings.js');

// In-memory stand-in for utils/supabase: only the two calls the module makes.
function fakeSb() {
  const rows = new Map();
  const key = r => [r.guild_id, r.discord_id, r.character_name, r.kind].join('|');
  return {
    rows,
    upsert: async (_t, list) => { for (const r of list) rows.set(key(r), { ...r }); return true; },
    select: async (_t, qs) => {
      const q = Object.fromEntries(new URLSearchParams(qs));
      const names = decodeURIComponent(q.character_name.slice(4, -1)).split(',').map(s => s.replace(/^"|"$/g, ''));
      return [...rows.values()].filter(r =>
        r.guild_id === q.guild_id.slice(3) && r.discord_id === q.discord_id.slice(3) &&
        r.kind === q.kind.slice(3) && names.includes(r.character_name));
    },
  };
}

describe('mimic settings', () => {
  it('route is wired behind requireAgentAuth', () => {
    const src = stripJs(readSource(BOT_INDEX));
    expect(src).toMatch(/\/\^\\\/api\\\/agent\\\/settings\(\\\?\|\$\)\/\.test\(req\.url\)/);
    const fn = src.slice(src.indexOf('async function _handleAgentSettings'));
    expect(fn.slice(0, 400)).toMatch(/mimicLink\.requireAgentAuth\(req, res\)/);
  });

  it('kind is allow-listed', async () => {
    const sb = fakeSb();
    expect(ms.KINDS).toEqual(['map', 'zeal']);
    expect((await ms.putSettings(sb, 'g', 'd1', { kind: 'bogus', data: {} })).status).toBe(400);
    expect((await ms.getSettings(sb, 'g', 'd1', { kind: 'bogus' })).status).toBe(400);
    expect(sb.rows.size).toBe(0);
  });

  it('keys account and character separately, per caller', async () => {
    const sb = fakeSb();
    await ms.putSettings(sb, 'g', 'd1', { kind: 'map', data: { zoom: 1 } });
    await ms.putSettings(sb, 'g', 'd1', { kind: 'map', character: 'Aldenmar', data: { zoom: 2 } });
    await ms.putSettings(sb, 'g', 'd2', { kind: 'map', data: { zoom: 9 } });
    expect(sb.rows.size).toBe(3);
    const a = (await ms.getSettings(sb, 'g', 'd1', { kind: 'map', character: 'Aldenmar' })).body;
    expect(a.account).toEqual({ zoom: 1 });
    expect(a.character).toEqual({ zoom: 2 });
    const b = (await ms.getSettings(sb, 'g', 'd1', { kind: 'map', character: 'Brackwyn' })).body;
    expect(b.account).toEqual({ zoom: 1 });
    expect(b.character).toBeNull();
    const none = (await ms.getSettings(sb, 'g', 'd1', { kind: 'map' })).body;
    expect(none.character).toBeNull();
    expect((await ms.getSettings(sb, 'g', 'd3', { kind: 'map' })).body).toEqual({ account: null, character: null, updated_at: null });
  });

  it('caps the size and rejects non-object data', async () => {
    const sb = fakeSb();
    const big = { blob: 'x'.repeat(ms.MAX_BYTES) };
    expect((await ms.putSettings(sb, 'g', 'd1', { kind: 'map', data: big })).status).toBe(413);
    expect((await ms.putSettings(sb, 'g', 'd1', { kind: 'map', data: [1] })).status).toBe(400);
    expect((await ms.putSettings(sb, 'g', 'd1', { kind: 'map' })).status).toBe(400);
    expect(sb.rows.size).toBe(0);
    expect((await ms.putSettings(sb, 'g', 'd1', { kind: 'map', data: { ok: 1 } })).status).toBe(200);
  });

  it('accepts only EQ-shaped character names (letters, at most 15)', async () => {
    const sb = fakeSb();
    for (const bad of ['Al den', 'Al1', 'x'.repeat(16), '<script>', 'a"b']) {
      expect((await ms.putSettings(sb, 'g', 'd1', { kind: 'map', character: bad, data: { a: 1 } })).status).toBe(400);
      expect((await ms.getSettings(sb, 'g', 'd1', { kind: 'map', character: bad })).status).toBe(400);
    }
    expect(sb.rows.size).toBe(0);
    expect((await ms.putSettings(sb, 'g', 'd1', { kind: 'map', character: 'Aldenmar', data: { a: 1 } })).status).toBe(200);
  });

  it('reports 502 when the database does not answer', async () => {
    const down = { upsert: async () => null, select: async () => null };
    expect((await ms.putSettings(down, 'g', 'd1', { kind: 'map', data: {} })).status).toBe(502);
    expect((await ms.getSettings(down, 'g', 'd1', { kind: 'map' })).status).toBe(502);
  });
});

// Kind 'zeal' (Mimic's Zeal watch list + chosen source) is account-level only.
describe('bot settings kind zeal', () => {
  const sb = () => { const rows = []; return { rows, upsert: async (_t, l) => { rows.push(...l); return true; }, select: async () => rows }; };
  it('is allow-listed and account-level only', async () => {
    expect(ms.KINDS).toContain('zeal');
    const s = sb();
    expect((await ms.putSettings(s, 'g', 'd', { kind: 'zeal', data: { watch: [], source: 'official' } })).status).toBe(200);
    expect(s.rows[0].character_name).toBe('');
    expect((await ms.putSettings(s, 'g', 'd', { kind: 'zeal', character: 'Aldenmar', data: { a: 1 } })).status).toBe(400);
    expect(s.rows).toHaveLength(1);
  });
  it('GET ignores a character for zeal', async () => {
    const seen = [];
    const s = { select: async (_t, qs) => { seen.push(qs); return []; } };
    const r = await ms.getSettings(s, 'g', 'd', { kind: 'zeal', character: 'Aldenmar' });
    expect(r.status).toBe(200);
    expect(decodeURIComponent(seen[0])).not.toMatch(/Aldenmar/);
  });
});
