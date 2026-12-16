// utils/hubProof.js — claim proof for a raidmimic.com player's characters (DECISIONS §721). The player says a short code
// once in chat; another Mimic user whose OWN character is strongly owned sees the server-stamped log line, and their agent
// vouches here. A vouch marks the claimant's hub_characters row proof = 'proven'. This file is the server half: the agent
// detector, the relay and the overlay are later work.
//
// Two handlers, both behind requireAgentAuth and listed in FREE_ROUTES (utils/mimicLink.js):
//   POST /api/agent/char-proof/start  {character}   → {ok, code, expires_at}
//   POST /api/agent/char-vouch        {speaker, code, channel, said_at, voucher_character} → {ok, status}
// Tables: supabase/migrations/20261216120000_claim_proof.sql. Every refusal is a plain 4xx JSON code, which the agent's
// durable queue drops as permanent; a failed read or write is a 503 it retries. Refusals are expected conditions and are
// never warned (an error line is a bug); only an unexpected exception is logged loud.
//
// What counts as a STRONG owner for a voucher: the session's own Wolf Pack `characters` row (or an alt whose main is the
// session's), or a hub_characters row of the voucher's player with proof 'proven'. A 'claimed' row never counts: a voucher
// has to be somebody who could not have simply typed a name.
'use strict';

const crypto = require('node:crypto');
const { NAME_RX } = require('./hubSync');

// The relay's alphabet (apps/raidmimic-relay/lib.js CODE_ALPHABET): 31 characters, no 0 O 1 I L.
const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const CODE_RX = /^RM-[2-9A-HJKMNP-Z]{4}$/;
const CHANNELS = new Set(['raid', 'group', 'say']);

const CODE_TTL_MS = 15 * 60_000;
const SAID_MAX_AGE_MS = 5 * 60_000;      // a line older than this on arrival is not a live proof
const SAID_FUTURE_SLACK_MS = 60_000;     // a small clock skew; more is a bad clock
const HOUR_MS = 3600_000;
const DAY_MS = 24 * HOUR_MS;
const START_PER_HOUR = 5;                // codes a player may ask for
const VOUCH_PER_HOUR = 3;                // accepted vouches per voucher
const VOUCH_PER_DAY = 10;
const MAX_BODY_BYTES = 8 * 1024;

const _q = (s) => encodeURIComponent(String(s));
const out = (status, body) => ({ status, body });
const refuse = (status, error) => out(status, { error });
const retry = (error) => out(503, { error, retry: true });

function makeCode(randomInt = crypto.randomInt) {
  let s = 'RM-';
  for (let i = 0; i < 4; i++) s += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return s;
}

// The identity's hub player id, from the session when it carries one, else from the Discord id. null = none (a Wolf Pack
// member with no hub account); undefined = the read failed.
async function playerIdOf(identity, supabase) {
  if (identity && identity.player_id) return identity.player_id;
  const p = await supabase.select('hub_players', `discord_id=eq.${_q(identity && identity.discord_id)}&select=player_id,deleted_at&limit=1`).catch(() => null);
  if (!Array.isArray(p)) return undefined;
  return p[0] && !p[0].deleted_at ? p[0].player_id : null;
}

// ── POST /api/agent/char-proof/start ─────────────────────────────────────────────────────────────────────────────
async function handleStart(identity, body, deps) {
  const { supabase } = deps;
  const now = (deps.now || Date.now)();
  const name = String(body && body.character || '').trim();
  if (!NAME_RX.test(name)) return refuse(400, 'bad_character');
  const lc = name.toLowerCase();

  const playerId = await playerIdOf(identity, supabase);
  if (playerId === undefined) return retry('store_unavailable');
  if (!playerId) return refuse(403, 'no_player');

  const held = await supabase.select('hub_characters', `player_id=eq.${_q(playerId)}&name_lc=eq.${_q(lc)}&select=proof&limit=1`).catch(() => null);
  if (!Array.isArray(held)) return retry('store_unavailable');
  if (!held[0]) return refuse(403, 'not_your_character');
  if (held[0].proof === 'proven') return refuse(409, 'already_proven');

  const since = new Date(now - HOUR_MS).toISOString();
  const recent = await supabase.select('hub_proof_codes', `player_id=eq.${_q(playerId)}&issued_at=gte.${_q(since)}&select=id&limit=${START_PER_HOUR + 1}`).catch(() => null);
  if (!Array.isArray(recent)) return retry('store_unavailable');
  if (recent.length >= START_PER_HOUR) return refuse(429, 'rate_limited');

  // A new code retires this player's older unused one for the name (the unique index allows one active code), then the
  // insert may still lose a race or a code collision: try a few fresh codes.
  const expires = new Date(now + CODE_TTL_MS).toISOString();
  for (let attempt = 0; attempt < 3; attempt++) {
    const retired = await supabase.update('hub_proof_codes', `player_id=eq.${_q(playerId)}&name_lc=eq.${_q(lc)}&used_at=is.null`, { used_at: new Date(now).toISOString() });
    if (retired === null) return retry('store_unavailable');
    const code = makeCode(deps.randomInt);
    const ins = await supabase.insert('hub_proof_codes', [{ code, player_id: playerId, name_lc: lc, issued_at: new Date(now).toISOString(), expires_at: expires }]);
    if (Array.isArray(ins) && ins.length) return out(200, { ok: true, code, expires_at: expires });
  }
  return retry('busy');
}

// ── is this voucher_character strongly owned by the voucher? ─────────────────────────────────────────────────────
// true / false, or null when a read failed.
async function strongOwner(identity, character, voucherPlayerId, supabase) {
  const lc = character.toLowerCase();
  // Wolf Pack's table, the join relay_owns_character uses: the row's own discord_id, or an alt whose main is the session's.
  const row = await supabase.select('characters', `guild_id=eq.${encodeURIComponent(supabase.guildId())}&name=ilike.${_q(lc)}&select=name,discord_id,main_name&limit=1`).catch(() => null);
  if (!Array.isArray(row)) return null;
  const c = row[0];
  if (c) {
    if (c.discord_id && String(c.discord_id) === String(identity.discord_id)) return true;
    if (c.main_name) {
      const main = await supabase.select('characters', `guild_id=eq.${encodeURIComponent(supabase.guildId())}&name=ilike.${_q(String(c.main_name).toLowerCase())}&select=discord_id&limit=1`).catch(() => null);
      if (!Array.isArray(main)) return null;
      if (main[0] && main[0].discord_id && String(main[0].discord_id) === String(identity.discord_id)) return true;
    }
  }
  if (voucherPlayerId) {
    const hub = await supabase.select('hub_characters', `player_id=eq.${_q(voucherPlayerId)}&name_lc=eq.${_q(lc)}&proof=eq.proven&select=proof&limit=1`).catch(() => null);
    if (!Array.isArray(hub)) return null;
    if (hub[0]) return true;
  }
  return false;
}

// ── POST /api/agent/char-vouch ───────────────────────────────────────────────────────────────────────────────────
async function handleVouch(identity, body, deps) {
  const { supabase } = deps;
  const now = (deps.now || Date.now)();
  const b = body && typeof body === 'object' ? body : {};
  const speaker = String(b.speaker || '').trim();
  const voucherChar = String(b.voucher_character || '').trim();
  const code = String(b.code || '').trim().toUpperCase();
  if (!NAME_RX.test(speaker)) return refuse(400, 'bad_speaker');
  if (!NAME_RX.test(voucherChar)) return refuse(400, 'bad_voucher_character');
  if (!CODE_RX.test(code)) return refuse(400, 'bad_code');
  if (!CHANNELS.has(b.channel)) return refuse(400, 'bad_channel');
  const saidMs = typeof b.said_at === 'number' ? b.said_at : Date.parse(String(b.said_at || ''));
  if (!Number.isFinite(saidMs)) return refuse(400, 'bad_said_at');
  if (saidMs < now - SAID_MAX_AGE_MS || saidMs > now + SAID_FUTURE_SLACK_MS) return refuse(400, 'stale');
  const lc = speaker.toLowerCase();
  if (voucherChar.toLowerCase() === lc) return refuse(403, 'self_vouch');

  // The code: newest unused one for this speaker's name, unexpired, said inside its window.
  const rows = await supabase.select('hub_proof_codes', `code=eq.${_q(code)}&name_lc=eq.${_q(lc)}&select=id,player_id,issued_at,expires_at,used_at&order=issued_at.desc&limit=5`).catch(() => null);
  if (!Array.isArray(rows)) return retry('store_unavailable');
  const live = rows.find(r => !r.used_at);
  if (!live) return refuse(rows.length ? 409 : 404, rows.length ? 'code_used' : 'no_such_code');
  if (Date.parse(live.expires_at) <= now) return refuse(410, 'expired');
  if (saidMs < Date.parse(live.issued_at) || saidMs > Date.parse(live.expires_at)) return refuse(400, 'said_outside_window');

  // The claimant must be a live account, and a different person from the voucher.
  const claimant = await supabase.select('hub_players', `player_id=eq.${_q(live.player_id)}&select=player_id,discord_id,deleted_at&limit=1`).catch(() => null);
  if (!Array.isArray(claimant)) return retry('store_unavailable');
  if (!claimant[0] || claimant[0].deleted_at) return refuse(404, 'no_such_code');
  const voucherDiscord = String(identity && identity.discord_id || '');
  const voucherPlayerId = await playerIdOf(identity, supabase);
  if (voucherPlayerId === undefined) return retry('store_unavailable');
  if (String(claimant[0].discord_id) === voucherDiscord || (voucherPlayerId && voucherPlayerId === live.player_id)) return refuse(403, 'self_vouch');

  // The voucher must strongly own the character they vouch as.
  const strong = await strongOwner(identity, voucherChar, voucherPlayerId, supabase);
  if (strong === null) return retry('store_unavailable');
  if (!strong) return refuse(403, 'voucher_not_strong');

  // Per-voucher caps, counted on the ledger.
  const day = await supabase.select('hub_character_vouches', `voucher_discord_id=eq.${_q(voucherDiscord)}&received_at=gte.${_q(new Date(now - DAY_MS).toISOString())}&select=received_at&limit=${VOUCH_PER_DAY + 1}`).catch(() => null);
  if (!Array.isArray(day)) return retry('store_unavailable');
  if (day.length >= VOUCH_PER_DAY) return refuse(429, 'voucher_daily_cap');
  if (day.filter(r => Date.parse(r.received_at) >= now - HOUR_MS).length >= VOUCH_PER_HOUR) return refuse(429, 'voucher_hourly_cap');

  // The claimant's row and every other holder of the name.
  const holders = await supabase.select('hub_characters', `name_lc=eq.${_q(lc)}&select=player_id,proof&limit=100`).catch(() => null);
  if (!Array.isArray(holders)) return retry('store_unavailable');
  const mine = holders.find(h => h.player_id === live.player_id);
  if (!mine) return refuse(409, 'character_gone');
  const clash = holders.some(h => h.player_id !== live.player_id && h.proof === 'proven');

  // Use the code (the conditional update is the lock: a second vouch for it finds nothing to claim), then the ledger, then the proof.
  const nowIso = new Date(now).toISOString();
  const claimed = await supabase.update('hub_proof_codes', `id=eq.${_q(live.id)}&used_at=is.null`, { used_at: nowIso });
  if (!Array.isArray(claimed)) return retry('store_unavailable');
  if (!claimed.length) return refuse(409, 'code_used');
  const release = () => supabase.update('hub_proof_codes', `id=eq.${_q(live.id)}`, { used_at: null }).catch(() => null);

  const ledger = await supabase.insert('hub_character_vouches', [{
    claimant_player_id: live.player_id, name_lc: lc, code,
    voucher_discord_id: voucherDiscord, voucher_player_id: voucherPlayerId || null, voucher_character: voucherChar,
    channel: b.channel, said_at: new Date(saidMs).toISOString(), received_at: nowIso,
  }]);
  if (!Array.isArray(ledger) || !ledger.length) { await release(); return retry('store_unavailable'); }

  // Contest rule: another player already proven for this name means neither is, never two proven rows.
  const proof = clash ? 'contested' : 'proven';
  const set = await supabase.update('hub_characters', `player_id=eq.${_q(live.player_id)}&name_lc=eq.${_q(lc)}`, { proof });
  let flipped = Array.isArray(set);
  if (flipped && clash) {
    const other = await supabase.update('hub_characters', `name_lc=eq.${_q(lc)}&player_id=neq.${_q(live.player_id)}&proof=eq.proven`, { proof: 'contested' });
    flipped = Array.isArray(other);
  }
  if (!flipped) {
    await supabase.update('hub_character_vouches', `id=eq.${_q(ledger[0].id)}`, { revoked_at: nowIso }).catch(() => null);
    await release();
    return retry('store_unavailable');
  }
  return out(200, { ok: true, status: proof });
}

// The route's wrapper: read a small body, run the handler, answer.
async function handleRequest(which, req, res, identity, deps) {
  const json = { 'Content-Type': 'application/json' };
  const chunks = []; let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_BODY_BYTES) { res.writeHead(413); return res.end(); }
    chunks.push(chunk);
  }
  let payload;
  try { payload = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { res.writeHead(400, json); return res.end(JSON.stringify({ error: 'invalid JSON' })); }
  let result;
  try { result = await (which === 'start' ? handleStart : handleVouch)(identity, payload, deps); }
  catch (err) {
    console.error('[hub-proof] handler failed:', err && err.message);
    result = retry('store_unavailable');
  }
  res.writeHead(result.status, json);
  return res.end(JSON.stringify(result.body));
}

module.exports = { handleStart, handleVouch, handleRequest, makeCode, CODE_RX, CODE_ALPHABET, CODE_TTL_MS };
