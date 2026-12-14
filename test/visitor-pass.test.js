// test/visitor-pass.test.js — officer-controlled visitor passes on the bot (DECISIONS §699-§701)
// (the guild lead, 2026-12-13: a Visitor-role member asks for a pass from Mimic; an officer allows or denies it).
//
// The handlers in utils/guestLinks.js run for real behind the real requireAgentAuth, with utils/supabase.js's functions
// swapped on the shared CJS module object (the pattern of test/guest-extend.test.js). Source assertions run on
// comment-stripped text.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRequire } from 'node:module';
import { Readable } from 'node:stream';
import { BOT_INDEX, readSource, stripJs } from './_source-slice.js';
import { guestExpiry } from '../web/lib/guestLink.ts';

const nodeRequire = createRequire(BOT_INDEX);
const supabase = nodeRequire('./utils/supabase');
const mimicLink = nodeRequire('./utils/mimicLink');
const guestLinks = nodeRequire('./utils/guestLinks');
const crypto = nodeRequire('node:crypto');
const freshToken = () => 'wpms_' + crypto.randomBytes(32).toString('hex');

const NOW = Date.UTC(2026, 11, 14, 1, 0, 0);   // 2026-12-14T01:00:00Z = 8 PM Eastern, Sunday raid night
const TONIGHT = '2026-12-14T06:00:00.000Z';    // the next 1 AM Eastern (EST, UTC-5)
const H = 3600_000;
const SID = '7b2f0c1e-0000-4000-8000-0000000000aa';
const VID = '555500001111222233';
const iso = (ms) => new Date(ms).toISOString();

// ── "tonight" is the website's math ──────────────────────────────────────────
describe('tonightExpiry', () => {
  const cases = [
    '2026-10-30T23:30:00Z', '2026-10-31T03:30:00Z', '2026-10-31T04:30:00Z', '2026-10-31T05:00:00Z', '2026-10-31T15:00:00Z',
    '2026-12-10T01:00:00Z', '2026-07-10T01:00:00Z', '2027-03-14T03:00:00Z', '2026-12-14T01:00:00Z',
  ];
  it('gives the next 1 AM Eastern, with the same answers as the web helper on every case guest-link.test.js uses', () => {
    for (const c of cases) expect(guestLinks.tonightExpiry(Date.parse(c)), c).toBe(guestExpiry('tonight', new Date(c)));
  });
  it('spot values: summer 05:00Z, winter 06:00Z, rolls over at exactly 1 AM, and DST change nights are real', () => {
    expect(guestLinks.tonightExpiry(Date.parse('2026-10-30T23:30:00Z'))).toBe('2026-10-31T05:00:00.000Z');
    expect(guestLinks.tonightExpiry(Date.parse('2026-10-31T05:00:00Z'))).toBe('2026-11-01T06:00:00.000Z');
    expect(guestLinks.tonightExpiry(Date.parse('2026-12-10T01:00:00Z'))).toBe('2026-12-10T06:00:00.000Z');
    expect(guestLinks.tonightExpiry(Date.parse('2027-03-14T03:00:00Z'))).toBe('2027-03-14T06:00:00.000Z');
    expect(guestLinks.tonightExpiry(NOW)).toBe(TONIGHT);
  });
});

// ── the per-visitor switch ───────────────────────────────────────────────────
describe('guestRaidViewFor', () => {
  afterEach(() => mimicLink.setGuestRaidView(false));
  it('is the global switch AND the pass not saying no (true | false | null | absent)', () => {
    for (const [sw, rv, want] of [
      [false, true, false], [false, false, false], [false, null, false],
      [true, true, true], [true, false, false], [true, null, true],
    ]) {
      mimicLink.setGuestRaidView(sw);
      expect(mimicLink.guestRaidViewFor({ scope: 'guest', raid_view: rv }), `switch ${sw} raid_view ${rv}`).toBe(want);
    }
    mimicLink.setGuestRaidView(true);
    expect(mimicLink.guestRaidViewFor({ scope: 'guest' })).toBe(true);
    expect(mimicLink.guestRaidViewFor(null)).toBe(false);
    expect(typeof mimicLink.guestRaidViewOn).toBe('function');
  });
});

// ── the handlers ─────────────────────────────────────────────────────────────
const saved = {};
let calls;          // every [kind, table, query/body, ...]
let pass;           // the visitor_passes row the decide read returns (null = none)
let askingRows;     // what the asking read returns
let codeHit;        // what the code stamp returns
let sessionsGone;   // what the deny's session revoke returns
let guestRow;       // the guest mimic_sessions row (revoke + the guest's own auth)
let tuningRow;      // the overlay_tuning row
let storeDown;      // tables whose reads/writes answer null
const tokens = {};

beforeEach(() => {
  for (const k of ['isEnabled', 'select', 'update', 'insert', 'upsert', 'del']) saved[k] = supabase[k];
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  guestLinks._forgetListCache();
  mimicLink.setGuestRaidView(false);
  calls = []; storeDown = new Set();
  tokens.officer = freshToken(); tokens.member = freshToken(); tokens.guest = freshToken();
  pass = { guild_id: supabase.guildId(), discord_id: VID, display_name: 'Rethlan', status: 'asking', raid_view: false, last_user_code: 'ABC234', requested_at: iso(NOW - 5 * 60_000) };
  askingRows = [{ discord_id: VID, display_name: 'Rethlan', requested_at: iso(NOW - 5 * 60_000) }];
  codeHit = [{ user_code: 'ABC234' }];
  sessionsGone = [];
  tuningRow = { tuning: { flag_other: 7, flag_guest_raid_view: 1 } };
  guestRow = {
    id: SID, session_token: tokens.guest, token_hash: null, discord_id: `guest:${SID}`, scope: 'guest', guest_label: 'Rethlan',
    created_at: iso(NOW - H), expires_at: iso(NOW + 4 * H), last_used_at: iso(NOW - 30_000), revoked_at: null,
    linked_by_discord_id: '900', raid_view: true, visitor_discord_id: VID, guild_id: supabase.guildId(),
  };
  supabase.isEnabled = () => true;
  supabase.insert = async (table, body) => { calls.push(['insert', table, body]); return [{}]; };
  supabase.del = async (table, q) => { calls.push(['del', table, q]); return true; };
  supabase.upsert = async (table, rows, onConflict, opts) => {
    calls.push(['upsert', table, rows, onConflict, opts]);
    return storeDown.has('upsert') ? null : true;
  };
  supabase.update = async (table, q, body) => {
    calls.push(['update', table, q, body]);
    if (storeDown.has('update:' + table)) return null;
    if (table === 'mimic_sessions' && /^session_token=|^token_hash=/.test(q)) return [];   // last_used_at bumps
    if (table === 'visitor_passes') return pass ? [pass] : [];
    if (table === 'mimic_link_codes') return codeHit;
    if (table === 'mimic_sessions' && q.includes('visitor_discord_id=')) return sessionsGone;
    if (table === 'mimic_sessions') return [guestRow];
    return [];
  };
  supabase.select = async (table, q) => {
    calls.push(['select', table, q]);
    if (storeDown.has(table)) return null;
    if (table === 'mimic_sessions' && q.startsWith('token_hash=')) return [];
    if (table === 'mimic_sessions' && q.startsWith('session_token=')) {
      const t = decodeURIComponent(q.slice('session_token=eq.'.length).split('&')[0]);
      if (t === tokens.guest) return [{ ...guestRow }];
      return [{ user_id: null, discord_id: t === tokens.officer ? '900' : '901', revoked_at: null, scope: null }];
    }
    if (table === 'wolfpack_members' && q.includes('discord_id=eq.900')) return [{ nickname: 'Officer Olwen', global_name: null, role_names: ['Officer'] }];
    if (table === 'wolfpack_members' && q.includes('discord_id=eq.901')) return [{ nickname: 'Raider Rue', global_name: null, role_names: ['Pack Member'] }];
    if (table === 'wolfpack_members') return [];
    if (table === 'visitor_passes' && q.includes('status=eq.asking')) return askingRows;
    if (table === 'visitor_passes') return pass ? [pass] : [];
    if (table === 'overlay_tuning') return tuningRow ? [tuningRow] : [];
    if (table === 'mimic_sessions' && q.startsWith('id=eq.')) return guestRow ? [guestRow] : [];
    if (table === 'mimic_sessions') return [guestRow];
    return [];
  };
});
afterEach(() => {
  for (const k of Object.keys(saved)) supabase[k] = saved[k];
  mimicLink.setGuestRaidView(false);
  guestLinks.setTuningInvalidator(null);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function request(method, url, token, body, raw) {
  const chunks = raw !== undefined ? [Buffer.from(raw)] : (body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
  const req = Object.assign(Readable.from(chunks), { method, url, headers: { authorization: `Bearer ${token}` }, socket: { remoteAddress: '203.0.113.9' } });
  const res = { status: null, body: null, headersSent: false, writeHead(s) { this.status = s; }, end(b) { this.body = b; } };
  return { req, res };
}
const ROUTES = {
  list:   ['GET',  '/api/agent/guest-links', 'handleList'],
  decide: ['POST', '/api/agent/guest-links/decide', 'handleDecide'],
  revoke: ['POST', '/api/agent/guest-links/revoke', 'handleRevoke'],
  pause:  ['POST', '/api/agent/guest-links/pause', 'handlePause'],
};
async function hit(name, token, body, raw) {
  const [m, u, fn] = ROUTES[name];
  const { req, res } = request(m, u, token, body, raw);
  await guestLinks[fn](req, res);
  return res;
}
const json = (res) => JSON.parse(res.body);
const decide = (body) => hit('decide', tokens.officer, body);
const writes = (table) => calls.filter(c => c[0] === 'update' && c[1] === table && !/^session_token=|^token_hash=/.test(c[2]));
const audits = () => calls.filter(c => c[0] === 'insert' && c[1] === 'audit_log').map(c => c[2][0]);

describe('officer gate', () => {
  it('refuses a member who is not an officer on all four routes, before any visitor data is read or written', async () => {
    const bodies = { list: undefined, decide: { discord_id: VID, decision: 'allow' }, revoke: { id: SID }, pause: { paused: true } };
    for (const name of Object.keys(ROUTES)) {
      const r = await hit(name, tokens.member, bodies[name]);
      expect(r.status, name).toBe(403);
      expect(json(r), name).toEqual({ error: 'officers only' });
    }
    expect(calls.some(c => c[1] === 'visitor_passes' || c[1] === 'overlay_tuning' || c[1] === 'mimic_link_codes' || c[0] === 'upsert')).toBe(false);
    expect(writes('mimic_sessions')).toHaveLength(0);
  });
  it('refuses a guest link itself (the allowlist answers guest_scope first), even with the raid view on', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    mimicLink.setGuestRaidView(true);
    const bodies = { list: undefined, decide: { discord_id: VID, decision: 'allow' }, revoke: { id: SID }, pause: { paused: true } };
    for (const name of Object.keys(ROUTES)) {
      const r = await hit(name, tokens.guest, bodies[name]);
      expect(r.status, name).toBe(403);
      expect(json(r), name).toEqual({ error: 'guest_scope' });
    }
    for (const [m, u] of Object.values(ROUTES)) expect(mimicLink.guestRouteAllowed(m, u, true), u).toBe(false);
  });
  it('a bad token is a 401', async () => {
    expect((await hit('list', 'not-a-token')).status).toBe(401);
  });
});

describe('GET /api/agent/guest-links', () => {
  it('adds asking visitors, the global switch and each guest\'s raid_view / running / visitor id', async () => {
    mimicLink.setGuestRaidView(true);
    const res = await hit('list', tokens.officer);
    expect(res.status).toBe(200);
    const body = json(res);
    expect(body.raid_view_on).toBe(true);
    expect(body.asking).toEqual([{ discord_id: VID, name: 'Rethlan', requested_at: iso(NOW - 5 * 60_000) }]);
    expect(body.guests[0]).toMatchObject({ id: SID, raid_view: true, running: true, visitor_discord_id: VID });
  });
  it('running means used within 120 s, and a revoked guest is never running', async () => {
    guestRow.last_used_at = iso(NOW - 121_000);
    expect(json(await hit('list', tokens.officer)).guests[0].running).toBe(false);
    guestLinks._forgetListCache();
    guestRow.last_used_at = iso(NOW - 119_000);
    expect(json(await hit('list', tokens.officer)).guests[0].running).toBe(true);
    guestLinks._forgetListCache();
    guestRow.revoked_at = iso(NOW - 10_000);
    expect(json(await hit('list', tokens.officer)).guests[0].running).toBe(false);
  });
  it('an officer-pasted code has raid_view null, and the switch off reads false', async () => {
    guestRow.raid_view = null; guestRow.visitor_discord_id = null;
    const body = json(await hit('list', tokens.officer));
    expect(body.guests[0]).toMatchObject({ raid_view: null, visitor_discord_id: null });
    expect(body.raid_view_on).toBe(false);
  });
  it('asks for the last 60 minutes, status asking, newest first, at most 20', async () => {
    await hit('list', tokens.officer);
    const q = decodeURIComponent(calls.find(c => c[0] === 'select' && c[1] === 'visitor_passes')[2]);
    expect(q).toContain('status=eq.asking');
    expect(q).toContain(`requested_at=gte.${iso(NOW - H)}`);
    expect(q).toContain('order=requested_at.desc');
    expect(q).toContain('limit=20');
  });
  it('still answers with the guests (and no asking) when only the pass table cannot be read, and with no guests at all', async () => {
    storeDown.add('visitor_passes');
    const a = json(await hit('list', tokens.officer));
    expect(a.asking).toEqual([]);
    expect(a.guests).toHaveLength(1);
    guestLinks._forgetListCache();
    storeDown.delete('visitor_passes');
    const sel = supabase.select;
    supabase.select = async (table, q) => (table === 'mimic_sessions' && q.startsWith('guild_id=') ? [] : sel(table, q));
    const b = json(await hit('list', tokens.officer));
    expect(b.guests).toEqual([]);
    expect(b.asking).toHaveLength(1);
    expect(b.raid_view_on).toBe(false);
  });
});

describe('POST /api/agent/guest-links/decide', () => {
  it('allow stamps the pending code exactly as the website does and sets the pass for tonight', async () => {
    const res = await decide({ discord_id: VID, decision: 'allow', raid_view: true });
    expect(res.status).toBe(200);
    expect(json(res)).toEqual({ ok: true, status: 'allowed' });

    const [, , pq, pbody] = writes('visitor_passes')[0];
    expect(pq).toContain(`discord_id=eq.${VID}`);
    expect(pbody).toEqual({ status: 'allowed', raid_view: true, decided_at: iso(NOW), decided_by_discord_id: '900', expires_at: TONIGHT });

    const [, , cq, cbody] = writes('mimic_link_codes')[0];
    expect(cq).toBe(`user_code=eq.ABC234&authorized_at=is.null&expires_at=gt.${encodeURIComponent(iso(NOW))}`);
    expect(cbody).toEqual({
      authorized_at: iso(NOW), authorized_user_id: null, authorized_discord_id: null, authorized_via: 'guest',
      authorized_by_discord_id: '900', guest_label: 'Rethlan', guest_expires_at: TONIGHT,
      guest_raid_view: true, visitor_discord_id: VID,
    });
    expect(audits().map(a => a.action)).toEqual(['visitor_allowed']);
    expect(audits()[0]).toMatchObject({ actor_discord_id: '900', actor_name: 'Officer Olwen' });
    expect(audits()[0].payload).toMatchObject({ discord_id: VID, raid_view: true, code_stamped: true, expires_at: TONIGHT });
  });
  it('allow defaults to upload only, and only a real true turns the raid view on', async () => {
    await decide({ discord_id: VID, decision: 'allow' });
    expect(writes('visitor_passes')[0][3].raid_view).toBe(false);
    expect(writes('mimic_link_codes')[0][3].guest_raid_view).toBe(false);
    for (const bad of ['true', 1, null]) {
      const r = await decide({ discord_id: VID, decision: 'allow', raid_view: bad });
      expect(r.status, String(bad)).toBe(400);
    }
  });
  it('allow with an expired or already-used code still sets the pass and stamps nothing', async () => {
    codeHit = [];   // the filtered update matched no row
    const res = await decide({ discord_id: VID, decision: 'allow', raid_view: true });
    expect(res.status).toBe(200);
    expect(writes('visitor_passes')).toHaveLength(1);
    expect(audits()[0].payload.code_stamped).toBe(false);
  });
  it('allow with no code on the pass touches no link code at all', async () => {
    pass.last_user_code = null;
    const res = await decide({ discord_id: VID, decision: 'allow' });
    expect(res.status).toBe(200);
    expect(writes('mimic_link_codes')).toHaveLength(0);
    expect(writes('visitor_passes')).toHaveLength(1);
  });
  it('deny sets the pass, revokes the visitor\'s live guest sessions and drops their cached identity', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    sessionsGone = [{ id: SID, session_token: tokens.guest, token_hash: null }];
    mimicLink._sessionCache.set(tokens.guest, { resolvedAt: Date.now(), value: { discord_id: `guest:${SID}`, scope: 'guest' } });
    const res = await decide({ discord_id: VID, decision: 'deny' });
    expect(res.status).toBe(200);
    expect(json(res)).toEqual({ ok: true, status: 'denied' });
    expect(writes('visitor_passes')[0][3]).toEqual({ status: 'denied', raid_view: false, decided_at: iso(NOW), decided_by_discord_id: '900', expires_at: TONIGHT });
    const [, , sq, sbody] = writes('mimic_sessions').find(c => c[2].includes('visitor_discord_id='));
    expect(sq).toContain('scope=eq.guest');
    expect(sq).toContain(`visitor_discord_id=eq.${VID}`);
    expect(sq).toContain('revoked_at=is.null');
    expect(sbody).toEqual({ revoked_at: iso(NOW) });
    expect(mimicLink._sessionCache.has(tokens.guest)).toBe(false);
    // A pass approved but not yet picked up is spent: only this visitor's guest codes, and no code is stamped.
    const codeWrites = writes('mimic_link_codes');
    expect(codeWrites).toHaveLength(1);
    expect(codeWrites[0][2]).toBe(`visitor_discord_id=eq.${VID}&authorized_via=eq.guest`);
    expect(codeWrites[0][3]).toEqual({ guest_expires_at: iso(NOW) });
    expect(audits().map(a => a.action)).toEqual(['visitor_denied']);
  });
  it('an unknown visitor answers 404 and nothing is written', async () => {
    pass = null;
    const res = await decide({ discord_id: VID, decision: 'allow' });
    expect(res.status).toBe(404);
    expect(writes('visitor_passes')).toHaveLength(0);
    expect(writes('mimic_link_codes')).toHaveLength(0);
    expect(writes('mimic_sessions')).toHaveLength(0);
    expect(calls.some(c => c[0] === 'insert')).toBe(false);
  });
  it('refuses a bad id, decision or body before touching the store', async () => {
    for (const body of [
      { discord_id: 'x', decision: 'allow' }, { discord_id: `${VID}&status=eq.allowed`, decision: 'allow' },
      { discord_id: 123456, decision: 'allow' }, { discord_id: '1234', decision: 'allow' }, { decision: 'allow' },
      { discord_id: VID, decision: 'maybe' }, { discord_id: VID },
    ]) expect((await decide(body)).status, JSON.stringify(body)).toBe(400);
    expect((await hit('decide', tokens.officer, undefined, '{not json')).status).toBe(400);
    expect((await hit('decide', tokens.officer, undefined, '[1,2]')).status).toBe(400);
    expect(calls.some(c => c[1] === 'visitor_passes')).toBe(false);
  });
  it('refuses an oversized body with 413', async () => {
    const r = await hit('decide', tokens.officer, undefined, JSON.stringify({ discord_id: VID, decision: 'allow', pad: 'x'.repeat(5000) }));
    expect(r.status).toBe(413);
    expect(calls.some(c => c[1] === 'visitor_passes')).toBe(false);
  });
  it('is 503 (retry), not a 4xx, when the store is down on the read or the write', async () => {
    storeDown.add('visitor_passes');
    expect((await decide({ discord_id: VID, decision: 'allow' })).status).toBe(503);
    storeDown.delete('visitor_passes');
    storeDown.add('update:visitor_passes');
    expect((await decide({ discord_id: VID, decision: 'deny' })).status).toBe(503);
    expect(writes('mimic_sessions').filter(c => c[2].includes('visitor_discord_id='))).toHaveLength(0);
  });
  it('drops the list cache, so the Command Center sees the decision on its next poll', async () => {
    await hit('list', tokens.officer);
    await decide({ discord_id: VID, decision: 'allow' });
    await hit('list', tokens.officer);
    expect(calls.filter(c => c[0] === 'select' && c[1] === 'visitor_passes' && c[2].includes('status=eq.asking'))).toHaveLength(2);
  });
});

// The officer-channel buttons decide through the same function, with onlyIfAsking (bot 4.1.46; Flame trial 2026-12-13).
describe('decideVisitor, as the buttons call it', () => {
  const officer = { discord_id: '900', display_name: 'Officer Olwen' };
  it('writes only while the pass is still asking, says so when it was already decided, and stamps/audits nothing then', async () => {
    const r = await guestLinks.decideVisitor(officer, VID, true, true, 'discord_button', { onlyIfAsking: true });
    expect(r).toMatchObject({ code: 200, body: { ok: true, status: 'allowed' }, stamped: true });
    expect(writes('visitor_passes')[0][2]).toBe(`guild_id=eq.${supabase.guildId()}&discord_id=eq.${VID}&status=eq.asking`);
    expect(audits()[0].payload).toMatchObject({ via: 'discord_button', raid_view: true });
    // someone decided first: the conditional write matches no row
    calls = [];
    const upd = supabase.update;
    supabase.update = async (table, q, body) => (table === 'visitor_passes' ? (calls.push(['update', table, q, body]), []) : upd(table, q, body));
    pass = { ...pass, status: 'denied' };
    const r2 = await guestLinks.decideVisitor(officer, VID, true, false, 'discord_button', { onlyIfAsking: true });
    expect(r2).toEqual({ code: 409, body: { error: 'already decided', status: 'denied' } });
    expect(writes('mimic_link_codes')).toEqual([]);
    expect(audits()).toEqual([]);
  });
  it('the Command Center route stays unconditional, audited as command_center, with the same answer as before', async () => {
    const res = await decide({ discord_id: VID, decision: 'deny' });
    expect(json(res)).toEqual({ ok: true, status: 'denied' });
    expect(writes('visitor_passes')[0][2]).not.toContain('status=eq.asking');
    expect(audits()[0].payload.via).toBe('command_center');
  });
  it('a deny never sets the raid view, whatever the caller passes', async () => {
    await guestLinks.decideVisitor(officer, VID, false, true, 'discord_button', { onlyIfAsking: true });
    expect(writes('visitor_passes')[0][3]).toMatchObject({ status: 'denied', raid_view: false });
  });
});

describe('POST /api/agent/guest-links/revoke', () => {
  it('sets revoked_at, drops the cached identity and writes guest_link_revoked', async () => {
    mimicLink._sessionCache.set(tokens.guest, { resolvedAt: Date.now(), value: { discord_id: `guest:${SID}`, scope: 'guest' } });
    const res = await hit('revoke', tokens.officer, { id: SID });
    expect(res.status).toBe(200);
    expect(json(res)).toEqual({ ok: true });
    const [, , q, body] = writes('mimic_sessions').find(c => c[2].startsWith('id=eq.'));
    expect(q).toContain('scope=eq.guest');
    expect(q).toContain('revoked_at=is.null');
    expect(body).toEqual({ revoked_at: iso(NOW) });
    expect(mimicLink._sessionCache.has(tokens.guest)).toBe(false);
    expect(audits()[0]).toMatchObject({ action: 'guest_link_revoked', actor_discord_id: '900' });
    expect(audits()[0].payload).toMatchObject({ session_id: SID, guest_label: 'Rethlan' });
  });
  it('an already revoked guest is a quiet ok with no second write or audit row', async () => {
    guestRow.revoked_at = iso(NOW - 1000);
    const res = await hit('revoke', tokens.officer, { id: SID });
    expect(res.status).toBe(200);
    expect(writes('mimic_sessions').filter(c => c[2].startsWith('id=eq.'))).toHaveLength(0);
    expect(audits()).toHaveLength(0);
  });
  it('404 for an id that is not a guest session of this guild, 400 for a bad id, 503 when the store is down', async () => {
    guestRow = null;
    expect((await hit('revoke', tokens.officer, { id: SID })).status).toBe(404);
    expect((await hit('revoke', tokens.officer, { id: 'x' })).status).toBe(400);
    expect((await hit('revoke', tokens.officer, { id: `${SID}&scope=eq.member` })).status).toBe(400);
    expect((await hit('revoke', tokens.officer, undefined, '{nope')).status).toBe(400);
    expect((await hit('revoke', tokens.officer, undefined, 'x'.repeat(5000))).status).toBe(413);
    guestRow = { id: SID, scope: 'guest', revoked_at: null, session_token: 'a' };
    storeDown.add('update:mimic_sessions');
    expect((await hit('revoke', tokens.officer, { id: SID })).status).toBe(503);
  });
});

describe('POST /api/agent/guest-links/pause', () => {
  it('writes flag_guest_raid_view 0 beside the other keys, flips the running process at once and asks for a fresh tuning read', async () => {
    mimicLink.setGuestRaidView(true);
    const invalidate = vi.fn();
    guestLinks.setTuningInvalidator(invalidate);
    const res = await hit('pause', tokens.officer, { paused: true });
    expect(res.status).toBe(200);
    expect(json(res)).toEqual({ ok: true, raid_view_on: false });
    const up = calls.find(c => c[0] === 'upsert');
    expect(up[1]).toBe('overlay_tuning');
    expect(up[2][0]).toMatchObject({ guild_id: supabase.guildId(), tuning: { flag_other: 7, flag_guest_raid_view: 0 } });
    expect(up[3]).toBe('guild_id');
    expect(mimicLink.guestRaidViewOn()).toBe(false);
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(audits()[0]).toMatchObject({ action: 'visitor_raid_view_paused', actor_discord_id: '900' });
  });
  it('resume writes 1, turns the switch back on and audits visitor_raid_view_resumed', async () => {
    tuningRow = { tuning: { flag_guest_raid_view: 0 } };
    const res = await hit('pause', tokens.officer, { paused: false });
    expect(json(res)).toEqual({ ok: true, raid_view_on: true });
    expect(calls.find(c => c[0] === 'upsert')[2][0].tuning.flag_guest_raid_view).toBe(1);
    expect(mimicLink.guestRaidViewOn()).toBe(true);
    expect(audits()[0].action).toBe('visitor_raid_view_resumed');
  });
  it('works when there is no tuning row yet, and never touches the stored object in place', async () => {
    tuningRow = null;
    const res = await hit('pause', tokens.officer, { paused: true });
    expect(res.status).toBe(200);
    expect(calls.find(c => c[0] === 'upsert')[2][0].tuning).toEqual({ flag_guest_raid_view: 0 });
    tuningRow = { tuning: { a: 1, flag_guest_raid_view: 1 } };
    const before = JSON.stringify(tuningRow);
    await hit('pause', tokens.officer, { paused: true });
    expect(JSON.stringify(tuningRow)).toBe(before);
  });
  it('is 503, and leaves the running switch alone, when the store is down on the read or the write', async () => {
    mimicLink.setGuestRaidView(true);
    storeDown.add('overlay_tuning');
    expect((await hit('pause', tokens.officer, { paused: true })).status).toBe(503);
    storeDown.delete('overlay_tuning');
    storeDown.add('upsert');
    expect((await hit('pause', tokens.officer, { paused: true })).status).toBe(503);
    expect(mimicLink.guestRaidViewOn()).toBe(true);
    expect(audits()).toHaveLength(0);
  });
  it('wants a real boolean, and refuses a bad or oversized body', async () => {
    for (const paused of ['true', 1, 0, null, undefined]) expect((await hit('pause', tokens.officer, { paused })).status, String(paused)).toBe(400);
    expect((await hit('pause', tokens.officer, undefined, '{nope')).status).toBe(400);
    expect((await hit('pause', tokens.officer, undefined, 'x'.repeat(5000))).status).toBe(413);
    expect(calls.some(c => c[0] === 'upsert')).toBe(false);
  });
});

// ── the minted session and the guest gate ────────────────────────────────────
describe('minted guest session', () => {
  async function poll(codeRow) {
    const sel = supabase.select;
    supabase.select = async (table, q) => (table === 'mimic_link_codes' ? [codeRow] : sel(table, q));
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ device_code: 'dev-1' }))]), {
      method: 'POST', url: '/api/mimic-link/poll', headers: {}, socket: { remoteAddress: '203.0.113.9' },
    });
    const res = { status: null, body: null, writeHead(s) { this.status = s; }, end(b) { this.body = b; } };
    await mimicLink.handlePoll(req, res);
    return res;
  }
  const code = (extra) => ({
    device_code: 'dev-1', user_code: 'ABC234', expires_at: iso(NOW + H), authorized_at: iso(NOW), authorized_via: 'guest',
    authorized_by_discord_id: '900', guest_label: 'Rethlan', guest_expires_at: TONIGHT, ...extra,
  });
  it('copies guest_raid_view to raid_view and the visitor id onto the session row', async () => {
    const res = await poll(code({ guest_raid_view: true, visitor_discord_id: VID }));
    expect(json(res)).toMatchObject({ status: 'linked', scope: 'guest' });
    const row = calls.find(c => c[0] === 'insert' && c[1] === 'mimic_sessions')[2][0];
    expect(row).toMatchObject({ scope: 'guest', raid_view: true, visitor_discord_id: VID, expires_at: TONIGHT });
    guestLinks._forgetListCache();
    calls.length = 0;
    await poll(code({ guest_raid_view: false, visitor_discord_id: VID }));
    expect(calls.find(c => c[0] === 'insert' && c[1] === 'mimic_sessions')[2][0].raid_view).toBe(false);
  });
  it('an officer-pasted code (no columns) mints raid_view null and no visitor id', async () => {
    await poll(code({}));
    const row = calls.find(c => c[0] === 'insert' && c[1] === 'mimic_sessions')[2][0];
    expect(row.raid_view).toBeNull();
    expect(row.visitor_discord_id).toBeNull();
  });
  it('the guest identity carries raid_view and the visitor id, and the route gate follows guestRaidViewFor', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const call = async (token) => {
      const { req, res } = request('GET', '/api/agent/mob-info', token);
      const identity = await mimicLink.requireAgentAuth(req, res);
      return { identity, res };
    };
    mimicLink.setGuestRaidView(true);
    const t1 = freshToken(); guestRow.session_token = t1;
    const sel = supabase.select;
    supabase.select = async (table, q) => {
      if (table === 'mimic_sessions' && q.startsWith('session_token=')) {
        const t = decodeURIComponent(q.slice('session_token=eq.'.length).split('&')[0]);
        if (t === t1) return [{ ...guestRow }];
      }
      return sel(table, q);
    };
    const yes = await call(t1);
    expect(yes.identity).toMatchObject({ scope: 'guest', raid_view: true, visitor_discord_id: VID });
    expect(yes.res.status).toBeNull();
    guestRow.raid_view = false;
    const t2 = freshToken();
    const sel2 = supabase.select;
    supabase.select = async (table, q) => (table === 'mimic_sessions' && q.includes(t2) ? [{ ...guestRow }] : sel2(table, q));
    const no = await call(t2);
    expect(no.identity).toBeNull();
    expect(no.res.status).toBe(403);
    guestRow.raid_view = null;
    const t3 = freshToken();
    const sel3 = supabase.select;
    supabase.select = async (table, q) => (table === 'mimic_sessions' && q.includes(t3) ? [{ ...guestRow }] : sel3(table, q));
    expect((await call(t3)).identity).toMatchObject({ raid_view: null });   // null follows the switch (on here)
  });
});

describe('wiring', () => {
  const idx = stripJs(readSource(BOT_INDEX));
  const mod = stripJs(readSource(BOT_INDEX.replace('index.js', 'utils/guestLinks.js')));
  it('index.js dispatches the three POST routes to the handlers, and the poll uses the per-visitor helper', () => {
    expect(idx).toContain("[['decide', 'handleDecide'], ['revoke', 'handleRevoke'], ['pause', 'handlePause']]");
    expect(idx).toContain("req.method === 'POST' && req.url === `/api/agent/guest-links/${route}`");
    expect(idx).toMatch(/guestLinks'\)\.setTuningInvalidator\(\(\) => \{ _overlayTuningCache\.at = 0; \}\)/);
    expect(idx).toContain('mimicLink.guestRaidViewFor(identity)');
    expect(idx).not.toContain('mimicLink.guestRaidViewOn()');
  });
  it('every visitor handler goes through the officer gate and never warns', () => {
    for (const fn of ['handleDecide', 'handleRevoke', 'handlePause']) {
      const body = mod.slice(mod.indexOf(`async function ${fn}(`));
      expect(body.slice(0, 200), fn).toContain('await _officer(req, res)');
    }
    expect(mod).not.toMatch(/console\.(warn|error)/);
  });
});
