// test/hub-proof.test.js — claim proof for a raidmimic.com player's characters (DECISIONS §721), the server half.
//
// A player says a short code once in chat; another Mimic user whose own character is strongly owned sees the line and
// vouches to the bot, which marks the claimant's hub_characters row 'proven'. Pinned here:
//   a. the migration (supabase/migrations/20261216120000_claim_proof.sql): shape, RLS, grants, no removal statements, and
//      no function named relay_claim_character; relay_owns_character is left alone.
//   b. utils/hubProof.js handleStart / handleVouch over an in-memory store: every refusal and the happy path.
//   c. the route wiring: both routes behind requireAgentAuth, in FREE_ROUTES, answered by hubProof.
//   d. the web half (web/lib/hubProofCode.ts, requestProofCode): same rules, same alphabet as the relay.
// Characters named here (Aldenmar, Brackwyn, Corvale, Nyssara, Rethlan, Zarrin) are invented.
import { describe, it, expect, beforeEach } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { BOT_INDEX, ROOT, readSource, sliceBlock, stripJs, stripSql } from './_source-slice.js';
import { issueProofCode, makeProofCode, proofSentence, PROOF_ALPHABET, PROOF_TTL_MS } from '../web/lib/hubProofCode.ts';

const nodeRequire = createRequire(BOT_INDEX);
const hubProof = nodeRequire('./utils/hubProof');
const mimicLink = nodeRequire('./utils/mimicLink');
const relay = nodeRequire('./apps/raidmimic-relay/lib');

const NOW = Date.parse('2026-12-16T20:00:00Z');
const iso = (ms) => new Date(ms).toISOString();
const VNOW = NOW + 120_000;   // a vouch arrives two minutes after the code was asked for

// ── a. the migration ────────────────────────────────────────────────────────────────────────────────────────────
describe('the claim-proof migration', () => {
  const FILE = path.join(ROOT, 'supabase', 'migrations', '20261216120000_claim_proof.sql');
  const raw = fs.readFileSync(FILE, 'utf8');
  const sql = stripSql(raw);

  it('has no removal statement anywhere, comments included, so it can go through the non-destructive apply path', () => {
    expect(raw).not.toMatch(/\b(delete|drop|truncate)\b/i);
  });
  it('creates the two tables with the shape the handlers write', () => {
    expect(sql).toMatch(/create table if not exists public\.hub_proof_codes/);
    expect(sql).toMatch(/create table if not exists public\.hub_character_vouches/);
    const codes = sliceBlock(sql, 'create table if not exists public.hub_proof_codes', ');');
    for (const col of ['code', 'player_id', 'name_lc', 'issued_at', 'expires_at', 'used_at']) expect(codes).toMatch(new RegExp(`\\b${col}\\b`));
    expect(codes).toMatch(/references public\.hub_players \(player_id\)/);
    expect(codes).toContain('RM-[2-9A-HJKMNP-Z]{4}');
    const vouches = sliceBlock(sql, 'create table if not exists public.hub_character_vouches', ');');
    for (const col of ['claimant_player_id', 'name_lc', 'code', 'voucher_discord_id', 'voucher_player_id', 'voucher_character', 'channel', 'said_at', 'received_at', 'revoked_at']) {
      expect(vouches).toMatch(new RegExp(`\\b${col}\\b`));
    }
    expect(vouches).toMatch(/channel in \('raid', 'group', 'say'\)/);
  });
  it('allows one active code per player and name, and one unused code per code and name', () => {
    expect(sql).toMatch(/unique index if not exists hub_proof_codes_one_active\s+on public\.hub_proof_codes \(player_id, name_lc\) where used_at is null/);
    expect(sql).toMatch(/unique index if not exists hub_proof_codes_code_active\s+on public\.hub_proof_codes \(code, name_lc\) where used_at is null/);
    expect(sql).toMatch(/interval '1 hour'/);   // the expiry ceiling
  });
  it('turns RLS on with no policies and no grants to anon or authenticated', () => {
    for (const t of ['hub_proof_codes', 'hub_character_vouches']) {
      expect(sql).toMatch(new RegExp(`alter table public\\.${t}\\s+enable row level security`));
      expect(sql).toMatch(new RegExp(`revoke all on public\\.${t}\\s+from anon, authenticated`));
    }
    expect(sql).not.toMatch(/create policy/i);
    expect(sql.slice(0, sql.indexOf('create or replace function'))).not.toMatch(/guild_id/);   // person tables
  });
  it('relay_character_proof: definer, pinned search_path, anon + service_role only, four answers', () => {
    const fn = sliceBlock(sql, 'create or replace function public.relay_character_proof', '$$;');
    expect(fn).toMatch(/returns text/);
    expect(fn).toMatch(/security definer/);
    expect(fn).toMatch(/set search_path = public, pg_temp/);
    expect(fn).toMatch(/p_token !~ '\^wpms_\[0-9a-f\]\{64\}\$'/);
    for (const word of ['guild', 'proven', 'claimed', 'none']) expect(fn).toContain(`'${word}'`);
    expect(fn).not.toContain("'contested'");   // a contested row answers none
    expect(sql).toMatch(/revoke all on function public\.relay_character_proof\(text, text\) from public, anon, authenticated/);
    expect(sql).toMatch(/grant execute on function public\.relay_character_proof\(text, text\) to anon, service_role/);
  });
  it('is additive: relay_owns_character is not redefined, and nothing is named relay_claim_character', () => {
    expect(sql).not.toMatch(/function public\.relay_owns_character/);
    for (const f of fs.readdirSync(path.join(ROOT, 'supabase', 'migrations'))) {
      expect(stripSql(fs.readFileSync(path.join(ROOT, 'supabase', 'migrations', f), 'utf8')), f).not.toMatch(/relay_claim_character/);
    }
  });
});

// ── an in-memory store that answers the handlers' PostgREST-style calls ────────────────────────────────────────
function fakeStore() {
  const t = { hub_players: [], hub_characters: [], characters: [], hub_proof_codes: [], hub_character_vouches: [] };
  const fail = new Set();   // 'table:op' → answer null (a store failure)
  let nextId = 1;
  const parse = (qs) => {
    const filters = []; let limit = Infinity; let order = null;
    for (const part of String(qs || '').split('&').filter(Boolean)) {
      const i = part.indexOf('=');
      const k = part.slice(0, i); const v = decodeURIComponent(part.slice(i + 1));
      if (k === 'select') continue;
      if (k === 'limit') { limit = Number(v); continue; }
      if (k === 'order') { order = v; continue; }
      const j = v.indexOf('.');
      filters.push([k, v.slice(0, j), v.slice(j + 1)]);
    }
    return { filters, limit, order };
  };
  const num = (x) => (typeof x === 'string' && !isNaN(Date.parse(x)) ? Date.parse(x) : x);
  const match = (row, [k, op, v]) => {
    const x = row[k];
    if (op === 'eq') return String(x) === v;
    if (op === 'neq') return String(x) !== v;
    if (op === 'ilike') return String(x).toLowerCase() === v.toLowerCase();
    if (op === 'gte') return num(x) >= num(v);
    if (op === 'is') return v === 'null' ? (x === null || x === undefined) : false;
    throw new Error('fake store: unsupported filter ' + op);
  };
  const rowsOf = (table, qs) => {
    const { filters, limit, order } = parse(qs);
    let rows = t[table].filter(r => filters.every(f => match(r, f)));
    if (order) { const [col, dir] = order.split('.'); rows = rows.slice().sort((a, b) => (num(a[col]) < num(b[col]) ? -1 : 1) * (dir === 'desc' ? -1 : 1)); }
    return rows.slice(0, limit);
  };
  const activeClash = (table, row) => table === 'hub_proof_codes' && !row.used_at && t.hub_proof_codes.some(r => !r.used_at &&
    ((r.player_id === row.player_id && r.name_lc === row.name_lc) || (r.code === row.code && r.name_lc === row.name_lc)));
  const store = {
    t, fail, calls: [],
    guildId: () => 'wolfpack',
    async select(table, qs) { store.calls.push(['select', table, qs]); if (fail.has(`${table}:select`)) return null; return rowsOf(table, qs).map(r => ({ ...r })); },
    async insert(table, rows) {
      store.calls.push(['insert', table, rows]); if (fail.has(`${table}:insert`)) return null;
      const out = [];
      for (const r of rows) {
        if (activeClash(table, r)) return null;
        const row = { id: nextId++, used_at: null, revoked_at: null, ...r };
        t[table].push(row); out.push({ ...row });
      }
      return out;
    },
    async update(table, qs, body) {
      store.calls.push(['update', table, qs, body]); if (fail.has(`${table}:update`)) return null;
      const rows = rowsOf(table, qs); for (const r of rows) Object.assign(r, body);
      return rows.map(r => ({ ...r }));
    },
  };
  return store;
}

const ID = { discord_id: 'D1', player_id: 'P1' };            // the claimant's session
const VOUCHER = { discord_id: 'D2' };                         // a Wolf Pack member: no hub account
let store;
const deps = (extra = {}) => ({ supabase: store, now: () => NOW, ...extra });
const start = (identity = ID, body = { character: 'Aldenmar' }, extra) => hubProof.handleStart(identity, body, deps(extra));
const vouch = (over = {}, identity = VOUCHER) => {
  const code = store.t.hub_proof_codes[0]?.code || 'RM-2345';
  return hubProof.handleVouch(identity, { speaker: 'Aldenmar', code, channel: 'raid', said_at: iso(VNOW - 60_000), voucher_character: 'Brackwyn', ...over }, deps({ now: () => VNOW }));
};
const holder = (pid, name, proof) => store.t.hub_characters.find(h => h.player_id === pid && h.name_lc === name.toLowerCase());
const proofOf = (pid, name) => holder(pid, name)?.proof;

beforeEach(() => {
  store = fakeStore();
  store.t.hub_players.push({ player_id: 'P1', discord_id: 'D1', deleted_at: null }, { player_id: 'P3', discord_id: 'D3', deleted_at: null });
  store.t.hub_characters.push(
    { player_id: 'P1', name: 'Aldenmar', name_lc: 'aldenmar', proof: 'claimed' },
    { player_id: 'P3', name: 'Zarrin', name_lc: 'zarrin', proof: 'claimed' },
  );
  // Wolf Pack: D2 owns Brackwyn; Corvale is Brackwyn's alt; Nyssara belongs to somebody else.
  store.t.characters.push(
    { guild_id: 'wolfpack', name: 'Brackwyn', discord_id: 'D2', main_name: null },
    { guild_id: 'wolfpack', name: 'Corvale', discord_id: null, main_name: 'Brackwyn' },
    { guild_id: 'wolfpack', name: 'Nyssara', discord_id: 'D9', main_name: null },
  );
});

// ── b1. start ───────────────────────────────────────────────────────────────────────────────────────────────────
describe('POST /api/agent/char-proof/start', () => {
  it('mints RM-XXXX from the relay alphabet for a name the player holds, good for 15 minutes', async () => {
    const r = await start();
    expect(r.status).toBe(200);
    expect(r.body.code).toMatch(hubProof.CODE_RX);
    expect([...r.body.code.slice(3)].every(c => relay.CODE_ALPHABET.includes(c))).toBe(true);
    expect(r.body.expires_at).toBe(iso(NOW + 15 * 60_000));
    expect(store.t.hub_proof_codes).toHaveLength(1);
    expect(store.t.hub_proof_codes[0]).toMatchObject({ player_id: 'P1', name_lc: 'aldenmar', code: r.body.code, used_at: null });
  });
  it('finds the player from the Discord id when the session carries none', async () => {
    expect((await start({ discord_id: 'D1' })).status).toBe(200);
  });
  it('refuses a bad name, no account, a name the player does not hold, and a proven name', async () => {
    expect(await start(ID, { character: 'Al' })).toMatchObject({ status: 400, body: { error: 'bad_character' } });
    expect(await start(ID, { character: 'Ald3nmar' })).toMatchObject({ status: 400 });
    expect(await start({ discord_id: 'D2' })).toMatchObject({ status: 403, body: { error: 'no_player' } });
    expect(await start(ID, { character: 'Zarrin' })).toMatchObject({ status: 403, body: { error: 'not_your_character' } });
    store.t.hub_characters[0].proof = 'proven';
    expect(await start()).toMatchObject({ status: 409, body: { error: 'already_proven' } });
    expect(store.t.hub_proof_codes).toHaveLength(0);
  });
  it('allows 5 codes an hour per player, then 429', async () => {
    for (let i = 0; i < 5; i++) expect((await start()).status).toBe(200);
    expect(await start()).toMatchObject({ status: 429, body: { error: 'rate_limited' } });
    // an hour later the window has moved on
    expect((await hubProof.handleStart(ID, { character: 'Aldenmar' }, deps({ now: () => NOW + 61 * 60_000 }))).status).toBe(200);
  });
  it('keeps one active code per name: a new code retires the old one', async () => {
    const a = await start(); const b = await start();
    expect(a.body.code).not.toBe(undefined);
    const active = store.t.hub_proof_codes.filter(r => !r.used_at);
    expect(active).toHaveLength(1);
    expect(active[0].code).toBe(b.body.code);
  });
  it('answers 503 (retry) when the store fails, never a 4xx the queue would drop', async () => {
    store.fail.add('hub_characters:select');
    expect((await start()).status).toBe(503);
    store.fail.clear(); store.fail.add('hub_proof_codes:insert');
    const r = await start();
    expect(r.status).toBe(503); expect(r.body.retry).toBe(true);
  });
});

// ── b2. vouch ───────────────────────────────────────────────────────────────────────────────────────────────────
describe('POST /api/agent/char-vouch', () => {
  beforeEach(async () => { await start(); });

  it('happy path: marks the claimant proven, uses the code, writes the ledger', async () => {
    const r = await vouch();
    expect(r).toMatchObject({ status: 200, body: { ok: true, status: 'proven' } });
    expect(proofOf('P1', 'Aldenmar')).toBe('proven');
    expect(store.t.hub_proof_codes[0].used_at).not.toBeNull();
    expect(store.t.hub_character_vouches).toHaveLength(1);
    expect(store.t.hub_character_vouches[0]).toMatchObject({
      claimant_player_id: 'P1', name_lc: 'aldenmar', voucher_discord_id: 'D2', voucher_player_id: null,
      voucher_character: 'Brackwyn', channel: 'raid', said_at: iso(VNOW - 60_000), received_at: iso(VNOW),
    });
    expect(proofOf('P3', 'Zarrin')).toBe('claimed');   // nobody else is touched
  });
  it('accepts a lowercase code and an alt of the voucher\'s main', async () => {
    const code = store.t.hub_proof_codes[0].code.toLowerCase();
    expect((await vouch({ code, voucher_character: 'Corvale' })).status).toBe(200);
  });
  it('accepts a voucher whose hub character is proven, and refuses one that is only claimed', async () => {
    store.t.hub_players.push({ player_id: 'P5', discord_id: 'D5', deleted_at: null });
    store.t.hub_characters.push({ player_id: 'P5', name: 'Rethlan', name_lc: 'rethlan', proof: 'claimed' });
    const v = { discord_id: 'D5', player_id: 'P5' };
    expect(await vouch({ voucher_character: 'Rethlan' }, v)).toMatchObject({ status: 403, body: { error: 'voucher_not_strong' } });
    expect(proofOf('P1', 'Aldenmar')).toBe('claimed');
    store.t.hub_characters.find(h => h.name_lc === 'rethlan').proof = 'proven';
    expect(await vouch({ voucher_character: 'Rethlan' }, v)).toMatchObject({ status: 200 });
    expect(store.t.hub_character_vouches[0].voucher_player_id).toBe('P5');
  });
  it('a contested hub row never vouches either', async () => {
    store.t.hub_players.push({ player_id: 'P5', discord_id: 'D5', deleted_at: null });
    store.t.hub_characters.push({ player_id: 'P5', name: 'Rethlan', name_lc: 'rethlan', proof: 'contested' });
    expect((await vouch({ voucher_character: 'Rethlan' }, { discord_id: 'D5', player_id: 'P5' })).status).toBe(403);
  });

  it('refuses bad shapes with a 400 and touches nothing', async () => {
    const bad = [
      [{ speaker: 'Al' }, 'bad_speaker'], [{ speaker: 'Ald3nmar' }, 'bad_speaker'], [{ voucher_character: 'B' }, 'bad_voucher_character'],
      [{ code: 'RM-0OIL' }, 'bad_code'], [{ code: 'XX-2345' }, 'bad_code'], [{ code: 'RM-23456' }, 'bad_code'],
      [{ channel: 'guild' }, 'bad_channel'], [{ channel: undefined }, 'bad_channel'], [{ said_at: 'soon' }, 'bad_said_at'],
    ];
    const before = store.calls.length;
    for (const [over, error] of bad) expect(await vouch(over), JSON.stringify(over)).toMatchObject({ status: 400, body: { error } });
    expect(store.calls.length).toBe(before);   // not one read or write
    expect(store.t.hub_character_vouches).toHaveLength(0);
    expect(proofOf('P1', 'Aldenmar')).toBe('claimed');
  });
  it('refuses a line older than 5 minutes on arrival or from the future', async () => {
    expect(await vouch({ said_at: iso(VNOW - 5 * 60_000 - 1000) })).toMatchObject({ status: 400, body: { error: 'stale' } });
    expect(await vouch({ said_at: iso(VNOW + 5 * 60_000) })).toMatchObject({ status: 400, body: { error: 'stale' } });
    expect((await vouch({ said_at: iso(VNOW - 100_000) })).status).toBe(200);
  });
  it('refuses a said_at before the code existed', async () => {
    store.t.hub_proof_codes[0].issued_at = iso(VNOW - 30_000);
    expect(await vouch({ said_at: iso(VNOW - 60_000) })).toMatchObject({ status: 400, body: { error: 'said_outside_window' } });
  });
  it('refuses an unknown code, the wrong speaker, and a code that is not for this name', async () => {
    expect(await vouch({ code: 'RM-ZZZZ' })).toMatchObject({ status: 404, body: { error: 'no_such_code' } });
    expect(await vouch({ speaker: 'Zarrin' })).toMatchObject({ status: 404, body: { error: 'no_such_code' } });
    expect(proofOf('P1', 'Aldenmar')).toBe('claimed');
  });
  it('refuses an expired code', async () => {
    const r = await hubProof.handleVouch(VOUCHER, { speaker: 'Aldenmar', code: store.t.hub_proof_codes[0].code, channel: 'raid', said_at: iso(NOW + 16 * 60_000 - 60_000), voucher_character: 'Brackwyn' },
      deps({ now: () => NOW + 16 * 60_000 }));
    expect(r).toMatchObject({ status: 410, body: { error: 'expired' } });
    expect(proofOf('P1', 'Aldenmar')).toBe('claimed');
  });
  it('refuses a code already used, so a second vouch finds nothing', async () => {
    expect((await vouch()).status).toBe(200);
    expect(await vouch()).toMatchObject({ status: 409, body: { error: 'code_used' } });
    expect(store.t.hub_character_vouches).toHaveLength(1);
  });
  it('a second vouch racing the first loses the conditional update, and writes nothing', async () => {
    const real = store.select;
    store.select = async (table, qs) => (table === 'hub_proof_codes' ? real(table, qs).then(rows => rows.map(r => ({ ...r, used_at: null }))) : real(table, qs));
    expect((await vouch()).status).toBe(200);
    expect(await vouch()).toMatchObject({ status: 409, body: { error: 'code_used' } });   // the stale read still shows it unused
    expect(store.t.hub_character_vouches).toHaveLength(1);
  });
  it('refuses a code that was retired by a newer one', async () => {
    const old = store.t.hub_proof_codes[0].code;
    await start();
    expect(await vouch({ code: old })).toMatchObject({ status: 409, body: { error: 'code_used' } });
  });
  it('refuses the speaker vouching as themself: same character, same Discord account, same player', async () => {
    expect(await vouch({ voucher_character: 'Aldenmar' })).toMatchObject({ status: 403, body: { error: 'self_vouch' } });
    expect(await vouch({}, { discord_id: 'D1' })).toMatchObject({ status: 403, body: { error: 'self_vouch' } });
    expect(await vouch({}, { discord_id: 'D4', player_id: 'P1' })).toMatchObject({ status: 403, body: { error: 'self_vouch' } });
    expect(await vouch({}, { discord_id: 'D1', player_id: 'PX' })).toMatchObject({ status: 403, body: { error: 'self_vouch' } });   // same Discord account, whatever player the session names
    expect(proofOf('P1', 'Aldenmar')).toBe('claimed');
  });
  it('refuses a voucher who does not own the character they vouch as', async () => {
    expect(await vouch({ voucher_character: 'Nyssara' })).toMatchObject({ status: 403, body: { error: 'voucher_not_strong' } });   // someone else\'s
    expect(await vouch({ voucher_character: 'Zarrin' })).toMatchObject({ status: 403, body: { error: 'voucher_not_strong' } });     // a name nobody Wolf Pack links
    expect(await vouch({ voucher_character: 'Qwertyuiop' })).toMatchObject({ status: 403, body: { error: 'voucher_not_strong' } });
    expect(store.t.hub_character_vouches).toHaveLength(0);
    expect(store.t.hub_proof_codes[0].used_at).toBeNull();   // a refused vouch does not spend the code
  });
  it('caps a voucher at 3 an hour and 10 a day', async () => {
    const ledger = (n, agoMs) => { for (let i = 0; i < n; i++) store.t.hub_character_vouches.push({ id: 900 + i, voucher_discord_id: 'D2', received_at: iso(NOW - agoMs) }); };
    ledger(3, 10 * 60_000);
    expect(await vouch()).toMatchObject({ status: 429, body: { error: 'voucher_hourly_cap' } });
    store.t.hub_character_vouches.length = 0;
    ledger(2, 10 * 60_000); expect((await vouch()).status).toBe(200);          // the third in the hour is allowed
    store.t.hub_character_vouches.length = 0; store.t.hub_proof_codes[0].used_at = null; store.t.hub_characters[0].proof = 'claimed';
    ledger(10, 2 * 3600_000);
    expect(await vouch()).toMatchObject({ status: 429, body: { error: 'voucher_daily_cap' } });
    store.t.hub_character_vouches.length = 0; ledger(9, 2 * 3600_000);
    expect((await vouch()).status).toBe(200);
  });
  it('contest rule: another proven holder of the name means both rows end up contested, never two proven', async () => {
    store.t.hub_characters.push({ player_id: 'P3', name: 'Aldenmar', name_lc: 'aldenmar', proof: 'proven' });
    const r = await vouch();
    expect(r).toMatchObject({ status: 200, body: { ok: true, status: 'contested' } });
    expect(proofOf('P1', 'Aldenmar')).toBe('contested');
    expect(proofOf('P3', 'Aldenmar')).toBe('contested');
    expect(store.t.hub_characters.filter(h => h.name_lc === 'aldenmar' && h.proof === 'proven')).toHaveLength(0);
    expect(store.t.hub_character_vouches).toHaveLength(1);   // recorded
  });
  it('other players\' claimed rows for the name stay as they are', async () => {
    store.t.hub_characters.push({ player_id: 'P3', name: 'Aldenmar', name_lc: 'aldenmar', proof: 'claimed' });
    expect((await vouch()).body.status).toBe('proven');
    expect(proofOf('P1', 'Aldenmar')).toBe('proven');
    expect(proofOf('P3', 'Aldenmar')).toBe('claimed');
  });
  it('refuses when the claimant has dropped the character since asking', async () => {
    store.t.hub_characters.shift();
    expect(await vouch()).toMatchObject({ status: 409, body: { error: 'character_gone' } });
    expect(store.t.hub_proof_codes[0].used_at).toBeNull();
  });
  it('refuses when the claimant account is gone', async () => {
    store.t.hub_players[0].deleted_at = iso(NOW);
    expect(await vouch()).toMatchObject({ status: 404 });
  });
  it('answers 503 and gives the code back when the ledger or the proof cannot be written', async () => {
    store.fail.add('hub_character_vouches:insert');
    const a = await vouch();
    expect(a.status).toBe(503);
    expect(store.t.hub_proof_codes[0].used_at).toBeNull();
    store.fail.clear();
    // a failed proof write undoes the ledger row and the code
    const real = store.update;
    store.update = async (table, qs, body) => (table === 'hub_characters' ? null : real(table, qs, body));
    const b = await vouch();
    expect(b.status).toBe(503);
    expect(store.t.hub_proof_codes[0].used_at).toBeNull();
    expect(store.t.hub_character_vouches[0].revoked_at).not.toBeNull();
    expect(proofOf('P1', 'Aldenmar')).toBe('claimed');
    store.update = real;
    expect((await vouch()).status).toBe(200);
  });
  it('answers 503 on a failed read, never a permanent 4xx', async () => {
    for (const k of ['hub_proof_codes:select', 'hub_players:select', 'characters:select', 'hub_character_vouches:select', 'hub_characters:select']) {
      store.fail.clear(); store.fail.add(k);
      const r = await vouch();
      expect(r.status, k).toBe(503);
    }
  });
});

// ── c. wiring ───────────────────────────────────────────────────────────────────────────────────────────────────
describe('the routes', () => {
  const bot = stripJs(readSource(BOT_INDEX));
  it('both are free routes, so a player-scope or hub session may call them, and a guest may not', () => {
    for (const p of ['/api/agent/char-proof/start', '/api/agent/char-vouch']) {
      expect(mimicLink.hubFreeRouteAllowed('POST', p)).toBe(true);
      expect(mimicLink.guestRouteAllowed('POST', p)).toBe(false);
      expect(mimicLink.hubFreeRouteAllowed('GET', p)).toBe(false);
    }
  });
  it('index.js authenticates first and hands the request to utils/hubProof', () => {
    const h = sliceBlock(bot, 'async function _handleAgentCharProof(req, res, which) {', '\n}\n');
    expect(h.indexOf('requireAgentAuth')).toBeGreaterThan(-1);
    expect(h.indexOf('requireAgentAuth')).toBeLessThan(h.indexOf("require('./utils/hubProof').handleRequest("));
    expect(bot).toMatch(/req\.method === 'POST' && \(req\.url === '\/api\/agent\/char-proof\/start' \|\| req\.url === '\/api\/agent\/char-vouch'\)/);
  });
  it('hubProof never warns on an expected refusal and touches only the proof tables, the hub tables and one Wolf Pack read', () => {
    const src = stripJs(readSource(path.join(ROOT, 'utils', 'hubProof.js')));
    expect(src).not.toMatch(/console\.warn/);
    const tables = new Set([...src.matchAll(/supabase\.(?:select|insert|update)\('([a-z_]+)'/g)].map(m => m[1]));
    expect([...tables].sort()).toEqual(['characters', 'hub_character_vouches', 'hub_characters', 'hub_players', 'hub_proof_codes']);
    expect(src).not.toMatch(/supabase\.(?:insert|update|upsert)\('characters'/);
  });
  it('decideClaim already keeps a proven row and refuses a rival upload, so it is unchanged and the pair still agrees', () => {
    const bot2 = nodeRequire('./utils/hubSync').decideClaim;
    const holders = [{ player_id: 'P1', proof: 'proven' }, { player_id: 'P3', proof: 'claimed' }];
    expect(bot2({ playerId: 'P1', discordId: 'D1', holders })).toEqual({ verdict: 'claimed', proof: 'proven' });
    expect(bot2({ playerId: 'P3', discordId: 'D3', holders })).toEqual({ verdict: 'refused', reason: 'held_by_other' });
  });
});

// ── d. the web half ─────────────────────────────────────────────────────────────────────────────────────────────
describe('the web half', () => {
  const mk = (over = {}) => {
    const log = { retired: [], inserted: [] };
    return {
      log,
      deps: {
        now: () => NOW, rand: () => 0,
        heldProof: async () => 'claimed', recentCount: async () => 0,
        retire: async (lc, at) => { log.retired.push([lc, at]); return null; },
        insert: async (row) => { log.inserted.push(row); return null; },
        ...over,
      },
    };
  };
  it('uses the relay\'s alphabet and the same code shape as the bot', () => {
    expect(PROOF_ALPHABET).toBe(relay.CODE_ALPHABET);
    for (let i = 0; i < 50; i++) expect(makeProofCode()).toMatch(hubProof.CODE_RX);
    expect(PROOF_TTL_MS).toBe(hubProof.CODE_TTL_MS);
  });
  it('says the exact sentence', () => {
    expect(proofSentence('RM-AB23', 'Aldenmar')).toBe('Say RM-AB23 in raid chat on Aldenmar. Only say a code you made yourself.');
  });
  it('issues a code for a held name, retiring the old one first', async () => {
    const { deps: d, log } = mk();
    const r = await issueProofCode('Aldenmar', d);
    expect(r).toEqual({ ok: true, code: 'RM-2222', expiresAt: iso(NOW + 15 * 60_000) });
    expect(log.retired).toEqual([['aldenmar', iso(NOW)]]);
    expect(log.inserted[0]).toMatchObject({ code: 'RM-2222', name_lc: 'aldenmar', expires_at: iso(NOW + 15 * 60_000) });
  });
  it('refuses a bad name, a name not held, a proven one, and a sixth code in the hour', async () => {
    expect((await issueProofCode('Al', mk().deps)).ok).toBe(false);
    expect(await issueProofCode('Aldenmar', mk({ heldProof: async () => null }).deps)).toEqual({ ok: false, error: 'You do not hold that character.' });
    expect(await issueProofCode('Aldenmar', mk({ heldProof: async () => 'proven' }).deps)).toEqual({ ok: false, error: 'This character is already proven.' });
    const m = mk({ recentCount: async () => 5 });
    expect((await issueProofCode('Aldenmar', m.deps)).ok).toBe(false);
    expect(m.log.inserted).toHaveLength(0);
    expect((await issueProofCode('Aldenmar', mk({ recentCount: async () => 4 }).deps)).ok).toBe(true);
  });
  it('fails closed when a read or a write fails', async () => {
    expect((await issueProofCode('Aldenmar', mk({ heldProof: async () => undefined }).deps)).ok).toBe(false);
    expect((await issueProofCode('Aldenmar', mk({ recentCount: async () => null }).deps)).ok).toBe(false);
    const m = mk({ insert: async () => 'duplicate' });
    expect((await issueProofCode('Aldenmar', m.deps)).ok).toBe(false);
    expect(m.log.retired).toHaveLength(3);   // three fresh tries, then gives up
  });
  it('the server action goes through openPlayer (both limiter layers), the player from the session, and hubProofCode', () => {
    const actions = stripJs(readSource(path.join(ROOT, 'web', 'app', 'characters', 'actions.ts')));
    const body = sliceBlock(actions, 'export async function requestProofCode(', '\n}\n');
    expect(body.indexOf('await openPlayer()')).toBeGreaterThan(-1);
    expect(body.indexOf('await openPlayer()')).toBeLessThan(body.indexOf('issueProofCode('));
    expect(body).toMatch(/NAME_RX\.test\(clean\)/);
    expect(body).toContain("if ('error' in s) return { ok: false, error: s.error };");
    expect(body).toMatch(/\.eq\('player_id', playerId\)/);
    expect(body).not.toMatch(/formData|discord_id/);   // the player is never an argument
    expect(body).toMatch(/from\('hub_proof_codes'\)/);
  });
  it('both pages show the control and the proven badge, and keep their metadata', () => {
    for (const f of [['web', 'app', 'characters', 'page.tsx'], ['web', 'app', 'characters', '[name]', 'page.tsx']]) {
      const page = stripJs(readSource(path.join(ROOT, ...f)));
      expect(page, f.join('/')).toMatch(/<VerifyControl name=\{(c|view)\.name\} \/>/);
      expect(page).toMatch(/proof === 'proven' && <ProvenBadge \/>/);
      expect(page).toMatch(/export function generateMetadata/);
    }
    const ctl = stripJs(readSource(path.join(ROOT, 'web', 'app', 'characters', 'VerifyControl.tsx')));
    expect(ctl).toContain('proofSentence(got.code, name)');
    expect(ctl).not.toMatch(/#[0-9a-fA-F]{3,8}\b|text-\[\d+px\]/);   // tokens only: no hex, no pixel text
  });
});
