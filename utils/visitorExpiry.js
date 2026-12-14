// utils/visitorExpiry.js — a line in the officer channel when visitor and guest passes are about to end, with buttons
// that extend one guest, or everyone, to an hour from now (the guild lead, 2026-12-13: "when timers are running low we
// should have an extend pop up that extends this person OR extends all"; "in discord it should say extend to 1hr from
// now and list all of the visitors/guests"; "I would also like to see how many times they've been guests").
//
// Every minute: read the live guest sessions (mimic_sessions, scope guest, not revoked, not expired). When the soonest
// one ends within NOTICE_MS, post ONE line listing every live guest (name, minutes left, how many times allowed in) with
// an "Extend +1h" button per guest (up to MAX_BUTTONS) and "Extend everyone +1h". The soonest expiry already noticed is
// kept in bot_kv, so a redeploy cannot post the same notice twice, and an extend (which moves the soonest expiry) lets
// the next notice come when that new time runs low.
//
// An extend sets the guest's session, and the visitor pass behind it, to one hour from now, and never shortens a later
// expiry. Officers only, checked before anything is written. Pure of Discord and of the store: deps are passed in.
'use strict';

const KV_KEY = 'visitor_expiry_notice';
const NOTICE_MS = 15 * 60_000;
const EXTEND_MS = 60 * 60_000;
const REVIVE_MS = 2 * 60 * 60_000;   // a guest whose pass ran out up to two hours ago can still be extended back in
const MAX_BUTTONS = 19;          // 4 rows of 5 hold 19 guests plus "everyone"; Discord allows 5 rows of 5
const MAX_LISTED = 25;
const BUTTON_PREFIX = 'visitor_extend:';
const SESSION_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const enc = encodeURIComponent;

function cleanName(raw) {
  const s = String(raw == null ? '' : raw).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/[`*_~|<>@#:/\\[\]()]/g, '')
    .replace(/\s+/g, ' ').trim().slice(0, 40).trim();
  return s || 'Guest';
}
const minsLeft = (iso, nowMs) => Math.max(0, Math.round((Date.parse(iso) - nowMs) / 60_000));

// How many times each visitor has been let in, from the audit rows every Allow writes (decideVisitor, the website).
function visitCounts(auditRows) {
  const out = new Map();
  for (const r of Array.isArray(auditRows) ? auditRows : []) {
    const p = r && r.payload;
    const id = p && (p.discord_id || p.visitor_discord_id);
    if (typeof id === 'string' && id) out.set(id, (out.get(id) || 0) + 1);
  }
  return out;
}

// The line: every live guest, soonest first.
function noticeLine(guests, counts, nowMs) {
  const rows = guests.slice(0, MAX_LISTED).map((g) => {
    const n = g.visitor_discord_id ? (counts.get(g.visitor_discord_id) || 0) : 0;
    const visits = g.visitor_discord_id ? ` · visit ${Math.max(1, n)}` : ' · guest link';
    return `• **${cleanName(g.guest_label)}**: ${minsLeft(g.expires_at, nowMs)} min left${visits}`;
  });
  const more = guests.length > MAX_LISTED ? `\n…and ${guests.length - MAX_LISTED} more on the Visitors card` : '';
  return `⏳ Visitor passes are running low. Extend to 1 hour from now:\n${rows.join('\n')}${more}`;
}

function buttonSpecs(guests) {
  const specs = guests.slice(0, MAX_BUTTONS).map(g => ({ id: `${BUTTON_PREFIX}${g.id}`, label: `+1h ${cleanName(g.guest_label)}`.slice(0, 80) }));
  specs.push({ id: `${BUTTON_PREFIX}all`, label: 'Extend everyone +1h' });
  return specs;
}

function parseButtonId(customId) {
  const m = /^visitor_extend:(all|[0-9a-f-]{36})$/.exec(String(customId || ''));
  if (!m) return null;
  if (m[1] !== 'all' && !SESSION_ID_RE.test(m[1])) return null;
  return { all: m[1] === 'all', sessionId: m[1] === 'all' ? null : m[1] };
}

// The live guest sessions of this guild, soonest first, or null when the store did not answer.
async function liveGuests(select, guildId, nowMs) {
  const rows = await select('mimic_sessions',
    `guild_id=eq.${enc(guildId)}&scope=eq.guest&revoked_at=is.null&expires_at=gt.${enc(new Date(nowMs).toISOString())}`
    + '&select=id,guest_label,expires_at,visitor_discord_id&order=expires_at.asc&limit=50');
  return Array.isArray(rows) ? rows : null;
}

// One pass of the notice. deps: { guildId, select, upsert, send(text, specs), log?, now? }. Never throws.
// What has been warned about is a set of "<session id>@<expires_at>" keys, so a visitor allowed after a line went out,
// or a guest whose extended time runs low again, gets a line of their own (Flame trial, 2026-12-13: keying on the
// soonest time alone hid a late visitor ending at the same 1 AM). The line is posted FIRST and only a post that
// landed is recorded, so a Discord failure is retried next minute instead of losing the only warning. The keys are
// kept in memory too, so a store that cannot save does not make the line repeat every minute.
function createNotifier(deps) {
  let busy = false;
  const noticed = new Set();
  return async function tick() {
    if (busy) return 0;
    busy = true;
    try {
      const nowMs = deps.now ? deps.now() : Date.now();
      const guests = await liveGuests(deps.select, deps.guildId, nowMs);
      if (!guests || !guests.length) return 0;
      const due = guests.filter(g => Date.parse(g.expires_at) - nowMs <= NOTICE_MS).map(g => `${g.id}@${g.expires_at}`);
      if (!due.length) return 0;
      const kv = await deps.select('bot_kv', `guild_id=eq.${enc(deps.guildId)}&key=eq.${KV_KEY}&select=value&limit=1`);
      if (!Array.isArray(kv)) return 0;
      const saved = new Set(Array.isArray(kv[0] && kv[0].value && kv[0].value.keys) ? kv[0].value.keys : []);
      if (due.every(k => saved.has(k) || noticed.has(k))) return 0;
      const ids = [...new Set(guests.map(g => g.visitor_discord_id).filter(Boolean))];
      const audit = ids.length ? await deps.select('audit_log',
        `guild_id=eq.${enc(deps.guildId)}&action=eq.visitor_allowed&select=payload&limit=1000`) : [];
      await deps.send(noticeLine(guests, visitCounts(audit), nowMs), buttonSpecs(guests));
      for (const k of due) noticed.add(k);
      if (noticed.size > 500) noticed.clear();
      const keys = [...new Set([...saved, ...due])].slice(-200);
      await Promise.resolve(deps.upsert('bot_kv',
        [{ guild_id: deps.guildId, key: KV_KEY, value: { keys }, updated_at: new Date(nowMs).toISOString() }], 'guild_id,key')).catch(() => null);
      return 1;
    } catch (e) {
      try { if (deps.log) deps.log(`[visitor-expiry] notice not posted (${e && e.message ? e.message : 'error'}); trying again next minute`); } catch { /* never */ }
      return 0;
    } finally { busy = false; }
  };
}

// Extend one guest session (or every live one) to an hour from now; the visitor pass behind it follows.
// deps: { guildId, select, update, insert, forget(id, token, hash), now? }. Returns { code, extended: [labels] }.
async function extend(deps, identity, target) {
  const nowMs = deps.now ? deps.now() : Date.now();
  const untilIso = new Date(nowMs + EXTEND_MS).toISOString();
  const base = `guild_id=eq.${enc(deps.guildId)}&scope=eq.guest&revoked_at=is.null`;
  // Both buttons reach a guest whose time ran out in the last REVIVE_MS (a raid running past 1 AM), and nobody older:
  // "everyone" used to skip a guest who lapsed a minute ago while saying it extended everyone (Flame trial, 2026-12-13).
  // "Everyone" reaches only guests whose time ran out in the last 15 minutes: a visitor who left at 12:30 and lapsed at 1
  // is not quietly let back in by a group press at 1:20 (Flame re-check). Naming one guest reaches back two hours.
  const back = target.all ? NOTICE_MS : REVIVE_MS;
  const revive = `&expires_at=gt.${enc(new Date(nowMs - back).toISOString())}`;
  const which = target.all ? revive : `&id=eq.${enc(target.sessionId)}${revive}`;
  // lt.untilIso: an expiry already later than an hour from now is never shortened.
  const updated = await deps.update('mimic_sessions', `${base}${which}&expires_at=lt.${enc(untilIso)}`, { expires_at: untilIso });
  if (!Array.isArray(updated)) return { code: 503, extended: [] };
  for (const s of updated) { try { deps.forget(s.id, s.session_token, s.token_hash); } catch { /* the cache drops itself in time */ } }
  const visitors = [...new Set(updated.map(s => s.visitor_discord_id).filter(Boolean))];
  if (visitors.length) {
    await deps.update('visitor_passes',
      `guild_id=eq.${enc(deps.guildId)}&status=eq.allowed&discord_id=in.(${visitors.map(enc).join(',')})&expires_at=lt.${enc(untilIso)}`,
      { expires_at: untilIso });
  }
  if (updated.length) {
    await Promise.resolve(deps.insert('audit_log', updated.map(s => ({
      guild_id: deps.guildId, action: 'guest_link_extended', actor_discord_id: identity.discord_id,
      actor_name: identity.display_name || null,
      payload: { session_id: s.id, guest_label: s.guest_label || null, to: untilIso, via: 'discord_button', all: !!target.all },
    })))).catch(() => null);
  }
  return { code: 200, extended: updated.map(s => cleanName(s.guest_label)), until: untilIso };
}

// A press. deps: { isOfficer(member), rolesText(), extend(identity, target) -> { code, extended, until } }.
async function handleButton(interaction, deps) {
  const ephemeral = (content) => ({ flags: 64, content });
  const t = parseButtonId(interaction && interaction.customId);
  if (!t) return interaction.reply(ephemeral('❌ That button is not one this bot made.')).catch(() => {});
  if (!interaction.member || !deps.isOfficer(interaction.member))
    return interaction.reply(ephemeral(`❌ Only officers can extend a visitor. Roles required: ${deps.rolesText()}`)).catch(() => {});
  try { await interaction.deferUpdate(); } catch { return; }
  const name = cleanName((interaction.member && interaction.member.displayName) || (interaction.user && interaction.user.username) || 'an officer');
  let r;
  try { r = await deps.extend({ discord_id: interaction.user.id, display_name: name }, t); } catch { r = { code: 503 }; }
  if (!r || r.code !== 200) return interaction.followUp(ephemeral('❌ Not done: the store did not answer; try again in a moment.')).catch(() => {});
  const original = String((interaction.message && interaction.message.content) || '');
  // The line names exactly who was extended, for "everyone" too, so nobody reads "everyone" over a guest it missed.
  const what = r.extended.length
    ? `✅ ${name} extended ${r.extended.join(', ')} to an hour from now`
    : `ℹ️ ${name} pressed extend; nothing needed it (already past an hour, revoked, or ended over two hours ago)`;
  const edit = { content: `${original}\n${what}`.slice(0, 1900), allowedMentions: { parse: [] } };
  if (t.all) edit.components = [];
  return interaction.editReply(edit).catch(() => {});
}

module.exports = { createNotifier, extend, handleButton, parseButtonId, buttonSpecs, noticeLine, visitCounts, liveGuests,
  KV_KEY, NOTICE_MS, EXTEND_MS, REVIVE_MS, MAX_BUTTONS, BUTTON_PREFIX };
