// test/ginto-kill-route.test.js — GET /api/agent/ginto-kill, the guild's own Warlord Gintolaken kill time.
//
// The server's script opens an 84 h window for the Rathe Council when he dies (#Warlord_Gintolaken.lua:61-67), and most
// raiders' logs never print the kill, so Mimic asks the bot. Runs the REAL handler (sliced from index.js) against a small
// PostgREST stand-in that APPLIES the query's filters (guild, npc, confirmed, not a wipe, newest first, limit), so a filter
// dropped from the query fails here instead of passing on a stub that ignores it.
//
// Run: npx vitest run test/ginto-kill-route.test.js

import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { readSource, sliceBlock, stripJs, BOT_INDEX } from './_source-slice.js';

const req = createRequire(BOT_INDEX);
const src = readSource(BOT_INDEX);
const block = sliceBlock(src, 'const GINTO_NPC_ID = 222038;', '\n}\n');

const GINTO = 222038;
const row = (over = {}) => ({ guild_id: 'wolfpack', npc_id: GINTO, ended_at: '2026-12-10T03:00:00Z', is_wipe: false, ...over });

// Applies the filters the handler's query string names, like PostgREST would.
function fakeSelect(rows, queries) {
  return async (table, q) => {
    queries.push({ table, q });
    const p = new URLSearchParams(q);
    let out = rows.slice();
    const eq = (k) => (p.get(k) || '').startsWith('eq.') ? p.get(k).slice(3) : null;
    if (eq('guild_id') != null) out = out.filter(r => r.guild_id === eq('guild_id'));
    if (eq('npc_id') != null) out = out.filter(r => String(r.npc_id) === eq('npc_id'));
    if (p.get('ended_at') === 'not.is.null') out = out.filter(r => r.ended_at != null);
    if (eq('is_wipe') != null) out = out.filter(r => String(r.is_wipe) === eq('is_wipe'));
    if (p.get('order') === 'ended_at.desc') out.sort((a, b) => Date.parse(b.ended_at) - Date.parse(a.ended_at));
    if (p.get('limit')) out = out.slice(0, Number(p.get('limit')));
    const cols = (p.get('select') || '').split(',');
    return out.map(r => Object.fromEntries(cols.map(c => [c, r[c]])));
  };
}

function build({ rows = [], authed = true, fail = false } = {}) {
  const queries = [];
  const supabase = { select: fail ? async () => { throw new Error('down'); } : fakeSelect(rows, queries) };
  const mimicLink = {
    requireAgentAuth: async (_rq, rs) => {
      if (authed) return { discord_id: '1' };
      rs.writeHead(401, {}); rs.end('{}'); return null;
    },
  };
  const fn = new Function('mimicLink', 'require', 'process',
    block + '\nreturn _handleAgentGintoKill;')(
    mimicLink,
    (p) => (String(p).endsWith('supabase') ? supabase : req(p)),
    { env: { SUPABASE_GUILD_ID: 'wolfpack' } });
  const call = async () => {
    const res = { status: null, writeHead(s) { this.status = s; }, end(b) { this.body = b; } };
    await fn({ url: '/api/agent/ginto-kill' }, res);
    return res;
  };
  return { call, queries };
}

describe('/api/agent/ginto-kill', () => {
  it('returns the newest confirmed kill as ms with source raid', async () => {
    const { call } = build({ rows: [
      row({ ended_at: '2026-12-03T03:00:00Z' }),
      row({ ended_at: '2026-12-10T03:00:00Z' }),
    ] });
    const r = await call();
    expect(r.status).toBe(200);
    expect(JSON.parse(r.body)).toEqual({ at: Date.parse('2026-12-10T03:00:00Z'), source: 'raid' });
  });

  it('ignores an unconfirmed engagement (ended_at null)', async () => {
    const { call } = build({ rows: [row({ ended_at: null }), row({ ended_at: '2026-12-03T03:00:00Z' })] });
    expect(JSON.parse((await call()).body).at).toBe(Date.parse('2026-12-03T03:00:00Z'));
  });

  it('ignores a wipe', async () => {
    const { call } = build({ rows: [row({ is_wipe: true, ended_at: '2026-12-12T03:00:00Z' }), row({ ended_at: '2026-12-03T03:00:00Z' })] });
    expect(JSON.parse((await call()).body).at).toBe(Date.parse('2026-12-03T03:00:00Z'));
  });

  it('ignores another guild and another mob', async () => {
    const { call } = build({ rows: [row({ guild_id: 'other', ended_at: '2026-12-12T03:00:00Z' }), row({ npc_id: 222039, ended_at: '2026-12-13T03:00:00Z' })] });
    expect(JSON.parse((await call()).body)).toEqual({ at: null, source: 'raid' });
  });

  it('reads one column, one row', async () => {
    const { call, queries } = build({ rows: [row()] });
    await call();
    const p = new URLSearchParams(queries[0].q);
    expect(p.get('select')).toBe('ended_at');
    expect(p.get('limit')).toBe('1');
  });

  it('answers 502 and does not cache a failed read', async () => {
    const { call } = build({ fail: true });
    expect((await call()).status).toBe(502);
  });

  it('keeps the answer for a minute (second call reads nothing)', async () => {
    const { call, queries } = build({ rows: [row()] });
    await call(); await call();
    expect(queries).toHaveLength(1);
  });

  it('is refused without the agent token', async () => {
    const { call, queries } = build({ rows: [row()], authed: false });
    const r = await call();
    expect(r.status).toBe(401);
    expect(queries).toHaveLength(0);
  });

  it('is routed, and listed in no guest or hub allowlist', () => {
    expect(stripJs(src)).toMatch(/req\.url\.split\('\?'\)\[0\] === '\/api\/agent\/ginto-kill'/);
    const ml = req('./utils/mimicLink');
    expect(ml.guestRouteAllowed('GET', '/api/agent/ginto-kill')).toBe(false);
    expect(ml.hubRouteAllowed('GET', '/api/agent/ginto-kill')).toBe(false);
  });
});
