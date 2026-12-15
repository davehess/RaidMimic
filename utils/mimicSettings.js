// utils/mimicSettings.js — Mimic overlay settings stored per Discord account, with optional per-character overrides.
// Routes: GET/PUT /api/agent/settings (index.js, behind requireAgentAuth). Table: mimic_settings, keyed
// (guild_id, discord_id, character_name, kind); character_name '' is the account level. The caller's discord_id
// is the session's own, never a body field, so a member can only read and write their own rows.
//   GET  ?kind=map&character=<name>  -> 200 { account, character, updated_at }   (null where nothing is stored)
//   PUT  { kind, character?, data }  -> 200 { ok, kind, character, updated_at }
//   400 bad body / kind · 413 over MAX_BYTES · 502 database unavailable
'use strict';

const KINDS = ['map', 'zeal'];
// Kinds that live only at the account level (the Zeal watch list and chosen source follow the person, not a character).
// A PUT naming a character for one is refused rather than silently stored on the account; a GET just ignores it.
const ACCOUNT_ONLY = ['zeal'];
const MAX_BYTES = 32 * 1024;
// EQ character names are letters only, at most 15 — anything else is refused, which also bounds how many
// override rows one account can create with made-up names.
const CHARACTER_RE = /^[A-Za-z]{1,15}$/;

function _clean(character) {
  const c = String(character == null ? '' : character).trim();
  if (!c) return '';
  return CHARACTER_RE.test(c) ? c : null;
}

// Reads one kind for the caller: account row plus the character row when a character is named.
async function getSettings(supabase, guildId, discordId, query) {
  const kind = String(query.kind || '');
  if (!KINDS.includes(kind)) return { status: 400, body: { error: 'unknown kind' } };
  const character = ACCOUNT_ONLY.includes(kind) ? '' : _clean(query.character);
  if (character === null) return { status: 400, body: { error: 'invalid character name' } };
  const names = character ? ['', character] : [''];
  const inList = names.map(n => `"${n.replace(/(["\\])/g, '\\$1')}"`).join(',');
  const rows = await supabase.select('mimic_settings',
    `select=character_name,data,updated_at&guild_id=eq.${encodeURIComponent(guildId)}` +
    `&discord_id=eq.${encodeURIComponent(discordId)}&kind=eq.${encodeURIComponent(kind)}` +
    `&character_name=in.(${encodeURIComponent(inList)})`);
  if (!Array.isArray(rows)) return { status: 502, body: { error: 'database unavailable' } };
  const acct = rows.find(r => r.character_name === '');
  const chr  = character ? rows.find(r => r.character_name === character) : null;
  const stamps = [acct, chr].filter(Boolean).map(r => r.updated_at).sort();
  return { status: 200, body: {
    account: acct ? acct.data : null,
    character: chr ? chr.data : null,
    updated_at: stamps.length ? stamps[stamps.length - 1] : null,
  } };
}

// Writes the account row (character omitted/empty) or one character's override.
async function putSettings(supabase, guildId, discordId, payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return { status: 400, body: { error: 'invalid body' } };
  const kind = String(payload.kind || '');
  if (!KINDS.includes(kind)) return { status: 400, body: { error: 'unknown kind' } };
  const character = _clean(payload.character);
  if (character === null) return { status: 400, body: { error: 'invalid character name' } };
  if (character && ACCOUNT_ONLY.includes(kind)) return { status: 400, body: { error: 'this kind has no per-character level' } };
  const data = payload.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { status: 400, body: { error: 'data must be an object' } };
  if (Buffer.byteLength(JSON.stringify(data), 'utf8') > MAX_BYTES) return { status: 413, body: { error: 'data too large' } };
  const updatedAt = new Date().toISOString();
  const out = await supabase.upsert('mimic_settings', [{
    guild_id: guildId, discord_id: discordId, character_name: character, kind, data, updated_at: updatedAt,
  }], 'guild_id,discord_id,character_name,kind', { minimal: true, confirm: true });
  if (!out) return { status: 502, body: { error: 'database unavailable' } };
  return { status: 200, body: { ok: true, kind, character, updated_at: updatedAt } };
}

module.exports = { KINDS, MAX_BYTES, getSettings, putSettings };
