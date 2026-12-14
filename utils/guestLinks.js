// utils/guestLinks.js — the officer's view of guest Mimic links, and the +1h / +3h extend button
// (the guild lead, 2026-10-30: "add guests to the command center for officers/admins with an extend button for +1/+3").
//
// Two OFFICER-ONLY routes, both behind requireAgentAuth (a guest identity is already refused by its allowlist) and
// then identity.is_officer, the same gate the DKP tick and the loot post use:
//
//   GET  /api/agent/guest-links          guests approved in the last 24 h or still running, with fight counts.
//   POST /api/agent/guest-links/extend   { id, hours: 1 | 3 } -> the new expiry.
//
// The Command Center in Mimic calls them through the local agent. The website's /admin/links does the same extend as a
// server action (web/lib/guestLink.ts extendedGuestExpiry keeps the same math); both write an audit_log row.

const supabase = require('./supabase');
const mimicLink = require('./mimicLink');

const EXTEND_HOURS = [1, 3];
const HOUR_MS = 3600 * 1000;
// A list shows a guest for a day after the key lapses, so an officer who sees "expired 5m ago" can still act on it.
const LIST_WINDOW_MS = 24 * HOUR_MS;
// A key that lapses mid-raid can be brought back: an extend on a session that expired within the last 12 hours counts
// from NOW, not from the old expiry. Older than that, the officer approves a fresh code instead (a stale key is more
// likely a forgotten one than a raid that ran long). A REVOKED session is never revived.
const REVIVE_WINDOW_MS = 12 * HOUR_MS;
const LIST_CACHE_MS = 15 * 1000;
const FIGHT_ROWS_MAX = 1000;   // PostgREST's own row cap; a guest past it reads as "1000+" only in the sense of a floor
const SESSION_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// max(now, current expiry) + hours. null for an hours value outside {1, 3}: the buttons are the only callers.
function extendedExpiry(currentIso, hours, nowMs = Date.now()) {
  if (!EXTEND_HOURS.includes(hours)) return null;
  const cur = Date.parse(currentIso);
  const base = Number.isFinite(cur) && cur > nowMs ? cur : nowMs;
  return new Date(base + hours * HOUR_MS).toISOString();
}

// Whether a (non-revoked) session's expiry is recent enough to be brought back.
function canRevive(expiresIso, nowMs = Date.now()) {
  const exp = Date.parse(expiresIso);
  return Number.isFinite(exp) && exp > nowMs - REVIVE_WINDOW_MS;
}

// ── Visitor passes (the guild lead, 2026-12-13; DECISIONS §699-§701) ─────────────────────────────────────────────
// A Discord member holding the Visitor role asks for a pass by signing in from Mimic (the website writes the
// `visitor_passes` row); an officer allows or denies it here, from the Command Center, with the same effects the
// website's server action has. Deciding, revoking and pausing are all POSTs behind the same officer gate as extend.
const GUILD_TZ = 'America/New_York';
const TONIGHT_HOUR_ET = 1;
const ASKING_WINDOW_MS = 60 * 60 * 1000;
const ASKING_MAX = 20;
const RUNNING_MS = 120 * 1000;
const DISCORD_ID_RE = /^\d{5,25}$/;
const VISITOR_LABEL_MAX = 64;

// The offset ("-04:00") New York has at 1 AM on that calendar date, probed at 06:00Z (see web/lib/guestLink.ts).
function _offsetOn(date) {
  const part = new Intl.DateTimeFormat('en-US', { timeZone: GUILD_TZ, timeZoneName: 'longOffset' })
    .formatToParts(new Date(`${date}T06:00:00Z`)).find(p => p.type === 'timeZoneName');
  const m = part && part.value.match(/GMT([+-]\d{2}:\d{2})/);
  return m ? m[1] : '-05:00';
}
function _easternDate(at) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: GUILD_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
}
// The next 1 AM America/New_York strictly after nowMs, as an ISO string (the same math as web guestExpiry('tonight')).
function tonightExpiry(nowMs = Date.now()) {
  const today = _easternDate(new Date(nowMs));
  const at = (d) => new Date(`${d}T0${TONIGHT_HOUR_ET}:00:00${_offsetOn(d)}`);
  const first = at(today);
  if (first.getTime() > nowMs) return first.toISOString();
  const [y, m, d] = today.split('-').map(Number);
  return at(new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10)).toISOString();
}

// The visitor's name as the pass carries it: control characters out, whitespace collapsed, at most 64 characters.
function _visitorLabel(raw) {
  const s = String(raw == null ? '' : raw).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, VISITOR_LABEL_MAX).trim();
  return s || 'Visitor';
}

// Called once from index.js: drops its 60 s tuning cache so a pause is read back at once.
let _invalidateTuning = () => {};
function setTuningInvalidator(fn) { _invalidateTuning = typeof fn === 'function' ? fn : () => {}; }

function _json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  return res.end(JSON.stringify(body));
}

// The shared officer gate. Returns the identity, or null after answering.
async function _officer(req, res) {
  const identity = await mimicLink.requireAgentAuth(req, res);
  if (!identity) return null;
  if (!identity.is_officer) { _json(res, 403, { error: 'officers only' }); return null; }
  return identity;
}

let _listCache = null;   // { at, body } — the same answer for every officer
function _forgetListCache() { _listCache = null; }

async function _buildList(nowMs) {
  const rows = await supabase.select(
    'mimic_sessions',
    `guild_id=eq.${encodeURIComponent(supabase.guildId())}&scope=eq.guest`
    + `&expires_at=gte.${encodeURIComponent(new Date(nowMs - LIST_WINDOW_MS).toISOString())}`
    + '&select=id,guest_label,created_at,expires_at,last_used_at,revoked_at,linked_by_discord_id,raid_view,visitor_discord_id'
    + '&order=created_at.desc&limit=50',
  ).catch(() => null);
  if (!Array.isArray(rows)) return null;   // the store is down, or the guest columns are not migrated yet
  // Visitors asking right now. A failed read is an empty list here, not a failed answer: the guests above still matter.
  const askingRows = await supabase.select(
    'visitor_passes',
    `guild_id=eq.${encodeURIComponent(supabase.guildId())}&status=eq.asking`
    + `&requested_at=gte.${encodeURIComponent(new Date(nowMs - ASKING_WINDOW_MS).toISOString())}`
    + `&select=discord_id,display_name,requested_at&order=requested_at.desc&limit=${ASKING_MAX}`,
  ).catch(() => null);
  const asking = (Array.isArray(askingRows) ? askingRows : []).slice(0, ASKING_MAX).map(a => ({
    discord_id: String(a.discord_id), name: a.display_name || 'Visitor', requested_at: a.requested_at,
  }));
  const raidViewOn = mimicLink.guestRaidViewOn();
  if (rows.length === 0) return { ok: true, guests: [], asking, raid_view_on: raidViewOn, server_now: nowMs };

  const guestIds = rows.map(r => `guest:${r.id}`);
  const approvers = [...new Set(rows.map(r => r.linked_by_discord_id).filter(Boolean))];
  const [members, fights] = await Promise.all([
    approvers.length
      ? supabase.select('wolfpack_members', `discord_id=in.(${approvers.map(encodeURIComponent).join(',')})&select=discord_id,nickname,global_name`).catch(() => null)
      : Promise.resolve([]),
    supabase.select(
      'contributions',
      `uploaded_by_discord_id=in.(${guestIds.map(encodeURIComponent).join(',')})&select=uploaded_by_discord_id,created_at`
      + `&order=created_at.desc&limit=${FIGHT_ROWS_MAX}`,
    ).catch(() => null),
  ]);
  const nameOf = new Map((Array.isArray(members) ? members : []).map(m => [m.discord_id, m.nickname || m.global_name || null]));
  const count = new Map(); const lastAt = new Map();
  for (const f of (Array.isArray(fights) ? fights : [])) {
    const k = f.uploaded_by_discord_id;
    count.set(k, (count.get(k) || 0) + 1);
    if (!lastAt.has(k)) lastAt.set(k, f.created_at);   // newest first
  }
  return {
    ok: true,
    server_now: nowMs,
    asking,
    raid_view_on: raidViewOn,
    guests: rows.map(r => ({
      id: r.id,
      label: r.guest_label || 'Guest',
      approved_by: nameOf.get(r.linked_by_discord_id) || null,
      created_at: r.created_at,
      expires_at: r.expires_at,
      last_used_at: r.last_used_at || null,
      revoked: !!r.revoked_at,
      fights: count.get(`guest:${r.id}`) || 0,
      last_fight_at: lastAt.get(`guest:${r.id}`) || null,
      raid_view: typeof r.raid_view === 'boolean' ? r.raid_view : null,
      running: !r.revoked_at && !!r.last_used_at && nowMs - Date.parse(r.last_used_at) <= RUNNING_MS,
      visitor_discord_id: r.visitor_discord_id || null,
    })),
  };
}

// GET /api/agent/guest-links
async function handleList(req, res) {
  const identity = await _officer(req, res);
  if (!identity) return;
  const now = Date.now();
  if (!_listCache || now - _listCache.at >= LIST_CACHE_MS) {
    const body = await _buildList(now);
    if (!body) return _json(res, 503, { error: 'guest list unavailable' });
    _listCache = { at: now, body };
  }
  return _json(res, 200, _listCache.body);
}

async function _readBody(req, maxBytes = 4096) {
  let total = 0; const chunks = [];
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) return undefined;
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return null; }
}

// POST /api/agent/guest-links/extend  { id, hours }
async function handleExtend(req, res) {
  const identity = await _officer(req, res);
  if (!identity) return;
  const payload = await _readBody(req);
  if (payload === undefined) return _json(res, 413, { error: 'body too large' });
  if (!payload || typeof payload !== 'object') return _json(res, 400, { error: 'invalid JSON' });
  const id = String(payload.id || '');
  if (!SESSION_ID_RE.test(id)) return _json(res, 400, { error: 'id must be a guest session id' });
  if (!EXTEND_HOURS.includes(payload.hours)) return _json(res, 400, { error: 'hours must be 1 or 3' });

  const rows = await supabase.select(
    'mimic_sessions',
    `id=eq.${encodeURIComponent(id)}&guild_id=eq.${encodeURIComponent(supabase.guildId())}&scope=eq.guest&select=*&limit=1`,
  ).catch(() => null);
  if (!Array.isArray(rows)) return _json(res, 503, { error: 'store unavailable, retry' });
  const row = rows[0];
  if (!row) return _json(res, 404, { error: 'no such guest link' });
  if (row.revoked_at) return _json(res, 409, { error: 'revoked' });
  const now = Date.now();
  if (!canRevive(row.expires_at, now)) return _json(res, 409, { error: 'expired too long ago, approve a new code' });

  const expiresAt = extendedExpiry(row.expires_at, payload.hours, now);
  // revoked_at IS NULL in the filter: an officer's Revoke landing between the read and this write wins.
  const updated = await supabase.update(
    'mimic_sessions',
    `id=eq.${encodeURIComponent(id)}&scope=eq.guest&revoked_at=is.null`,
    { expires_at: expiresAt },
  ).catch(() => null);
  if (!Array.isArray(updated)) return _json(res, 503, { error: 'store unavailable, retry' });
  if (updated.length === 0) return _json(res, 409, { error: 'revoked' });

  mimicLink.forgetGuestSession(id, row.session_token, row.token_hash);   // the new expiry applies on the guest's very next request
  _forgetListCache();
  await supabase.insert('audit_log', [{
    guild_id: supabase.guildId(),
    action: 'guest_link_extended',
    actor_discord_id: identity.discord_id,
    actor_name: identity.display_name || null,
    payload: {
      session_id: id, guest_label: row.guest_label || null, hours: payload.hours,
      from: row.expires_at, to: expiresAt, revived: Date.parse(row.expires_at) <= now, via: 'command_center',
    },
  }]).catch(() => null);

  return _json(res, 200, {
    ok: true,
    guest: {
      id, label: row.guest_label || 'Guest', created_at: row.created_at, expires_at: expiresAt,
      last_used_at: row.last_used_at || null, revoked: false,
    },
  });
}

// Reads and checks a POST body for the visitor routes. Returns the object, or null after answering.
async function _postBody(req, res) {
  const payload = await _readBody(req);
  if (payload === undefined) { _json(res, 413, { error: 'body too large' }); return null; }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) { _json(res, 400, { error: 'invalid JSON' }); return null; }
  return payload;
}

function _audit(identity, action, payload, via) {
  return supabase.insert('audit_log', [{
    guild_id: supabase.guildId(),
    action,
    actor_discord_id: identity.discord_id,
    actor_name: identity.display_name || null,
    payload: { ...payload, via: via || 'command_center' },
  }]).catch(() => null);
}

// POST /api/agent/guest-links/decide  { discord_id, decision: 'allow' | 'deny', raid_view? }
// The same effects as the website's server action: the pass row, then (allow) the pending Mimic code is stamped as a
// guest pass, or (deny) the visitor's live guest sessions are revoked. Only a pass that exists can be decided.
async function handleDecide(req, res) {
  const identity = await _officer(req, res);
  if (!identity) return;
  const payload = await _postBody(req, res);
  if (!payload) return;
  const discordId = typeof payload.discord_id === 'string' ? payload.discord_id : '';
  if (!DISCORD_ID_RE.test(discordId)) return _json(res, 400, { error: 'discord_id must be a Discord id' });
  if (payload.decision !== 'allow' && payload.decision !== 'deny') return _json(res, 400, { error: 'decision must be allow or deny' });
  if (payload.raid_view !== undefined && typeof payload.raid_view !== 'boolean') return _json(res, 400, { error: 'raid_view must be true or false' });
  const allow = payload.decision === 'allow';
  const r = await decideVisitor(identity, discordId, allow, allow && payload.raid_view === true, 'command_center');
  return _json(res, r.code, r.body);
}

// The one place a visitor's pass is decided: the Command Center's route above and the officer-channel buttons
// (index.js handleVisitorButton) both call it, so an Allow does the same thing wherever it is pressed.
// identity: { discord_id, display_name } of the officer (the caller has already checked they are one).
// Returns { code, body, stamped? }: 200 { ok, status } (+ stamped: a waiting Mimic sign-in was let in) · 404 no such
// visitor · 409 already decided (opts.onlyIfAsking only) · 503 the store did not answer.
async function decideVisitor(identity, discordId, allow, raidView, via, opts) {
  raidView = !!(allow && raidView);
  const guildId = supabase.guildId();
  const passQuery = `guild_id=eq.${encodeURIComponent(guildId)}&discord_id=eq.${encodeURIComponent(discordId)}`;
  const found = await supabase.select('visitor_passes', `${passQuery}&select=*&limit=1`).catch(() => null);
  if (!Array.isArray(found)) return { code: 503, body: { error: 'store unavailable, retry' } };
  const pass = found[0];
  if (!pass) return { code: 404, body: { error: 'no such visitor' } };

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const expiresAt = tonightExpiry(nowMs);
  const status = allow ? 'allowed' : 'denied';
  // onlyIfAsking (the officer-channel buttons): the write lands only while the pass is still asking, so a second press,
  // or a press on an old line after someone else decided, changes nothing and says so (Flame trial, 2026-12-13).
  const onlyIfAsking = !!(opts && opts.onlyIfAsking);
  const decided = await supabase.update('visitor_passes', onlyIfAsking ? `${passQuery}&status=eq.asking` : passQuery, {
    status, raid_view: raidView, decided_at: nowIso, decided_by_discord_id: identity.discord_id, expires_at: expiresAt,
  }).catch(() => null);
  if (!Array.isArray(decided)) return { code: 503, body: { error: 'store unavailable, retry' } };
  if (onlyIfAsking && decided.length === 0) return { code: 409, body: { error: 'already decided', status: pass.status || null } };

  let stamped = false;
  let revoked = 0;
  if (allow) {
    // The code the visitor asked with, if it is still unexpired and not yet authorized: stamp it as a guest pass.
    const code = typeof pass.last_user_code === 'string' ? pass.last_user_code : '';
    if (code) {
      const hit = await supabase.update(
        'mimic_link_codes',
        `user_code=eq.${encodeURIComponent(code)}&authorized_at=is.null&expires_at=gt.${encodeURIComponent(nowIso)}`,
        {
          authorized_at: nowIso, authorized_user_id: null, authorized_discord_id: null, authorized_via: 'guest',
          authorized_by_discord_id: identity.discord_id, guest_label: _visitorLabel(pass.display_name),
          guest_expires_at: expiresAt, guest_raid_view: raidView, visitor_discord_id: discordId,
        },
      ).catch(() => null);
      stamped = Array.isArray(hit) && hit.length > 0;
    }
  } else {
    const gone = await supabase.update(
      'mimic_sessions',
      `guild_id=eq.${encodeURIComponent(guildId)}&scope=eq.guest&visitor_discord_id=eq.${encodeURIComponent(discordId)}&revoked_at=is.null`,
      { revoked_at: nowIso },
    ).catch(() => null);
    for (const s of (Array.isArray(gone) ? gone : [])) { mimicLink.forgetGuestSession(s.id, s.session_token, s.token_hash); revoked++; }
    // A pass that was approved but not yet picked up by the visitor's Mimic is spent too: handlePoll refuses a guest
    // code whose guest_expires_at has passed (Lashing trial, 2026-12-13).
    await supabase.update(
      'mimic_link_codes',
      `visitor_discord_id=eq.${encodeURIComponent(discordId)}&authorized_via=eq.guest`,
      { guest_expires_at: nowIso },
    ).catch(() => null);
  }
  _forgetListCache();
  console.log(`[visitor] ${status}${allow ? (stamped ? ' (code stamped)' : ' (no live code)') : ` (${revoked} session(s) revoked)`}`);
  await _audit(identity, allow ? 'visitor_allowed' : 'visitor_denied', {
    discord_id: discordId, display_name: pass.display_name || null, raid_view: raidView, expires_at: expiresAt,
    ...(allow ? { code_stamped: stamped } : { sessions_revoked: revoked }),
  }, via);
  return { code: 200, body: { ok: true, status }, stamped };
}

// POST /api/agent/guest-links/revoke  { id }   a guest mimic_sessions id; dead at once, never revived by an extend.
async function handleRevoke(req, res) {
  const identity = await _officer(req, res);
  if (!identity) return;
  const payload = await _postBody(req, res);
  if (!payload) return;
  const id = String(payload.id || '');
  if (!SESSION_ID_RE.test(id)) return _json(res, 400, { error: 'id must be a guest session id' });

  const rows = await supabase.select(
    'mimic_sessions',
    `id=eq.${encodeURIComponent(id)}&guild_id=eq.${encodeURIComponent(supabase.guildId())}&scope=eq.guest&select=*&limit=1`,
  ).catch(() => null);
  if (!Array.isArray(rows)) return _json(res, 503, { error: 'store unavailable, retry' });
  const row = rows[0];
  if (!row) return _json(res, 404, { error: 'no such guest link' });
  if (!row.revoked_at) {
    const updated = await supabase.update(
      'mimic_sessions',
      `id=eq.${encodeURIComponent(id)}&scope=eq.guest&revoked_at=is.null`,
      { revoked_at: new Date().toISOString() },
    ).catch(() => null);
    if (!Array.isArray(updated)) return _json(res, 503, { error: 'store unavailable, retry' });
    await _audit(identity, 'guest_link_revoked', { session_id: id, guest_label: row.guest_label || null, visitor_discord_id: row.visitor_discord_id || null });
  }
  mimicLink.forgetGuestSession(id, row.session_token, row.token_hash);
  _forgetListCache();
  return _json(res, 200, { ok: true });
}

// POST /api/agent/guest-links/pause  { paused }   "Pause all visitors": flag_guest_raid_view 0 (paused) or 1 (not).
async function handlePause(req, res) {
  const identity = await _officer(req, res);
  if (!identity) return;
  const payload = await _postBody(req, res);
  if (!payload) return;
  if (typeof payload.paused !== 'boolean') return _json(res, 400, { error: 'paused must be true or false' });
  const paused = payload.paused;

  const guildId = supabase.guildId();
  // Read the CURRENT tuning fresh (not the 60 s cache) so a concurrent edit on /admin/overlays is not clobbered.
  const cur = await supabase.select('overlay_tuning', `guild_id=eq.${encodeURIComponent(guildId)}&select=tuning&limit=1`).catch(() => null);
  if (!Array.isArray(cur)) return _json(res, 503, { error: 'store unavailable, retry' });
  const tuning = (cur[0] && cur[0].tuning && typeof cur[0].tuning === 'object' && !Array.isArray(cur[0].tuning)) ? { ...cur[0].tuning } : {};
  tuning.flag_guest_raid_view = paused ? 0 : 1;
  const wrote = await supabase.upsert('overlay_tuning', [{
    guild_id: guildId, tuning,
    updated_by_name: identity.display_name || identity.discord_id || 'Mimic officer',
    updated_at: new Date().toISOString(),
  }], 'guild_id', { minimal: true, confirm: true }).catch(() => null);
  if (!wrote) return _json(res, 503, { error: 'store unavailable, retry' });

  // This process honours it at once; the tuning refresh keeps it so from here on.
  mimicLink.setGuestRaidView(!paused);
  try { _invalidateTuning(); } catch { /* the 60 s cache catches up */ }
  _forgetListCache();
  console.log(`[visitor] raid view ${paused ? 'paused' : 'resumed'}`);
  await _audit(identity, paused ? 'visitor_raid_view_paused' : 'visitor_raid_view_resumed', { paused });
  return _json(res, 200, { ok: true, raid_view_on: !paused });
}

module.exports = {
  handleList, handleExtend, handleDecide, handleRevoke, handlePause, decideVisitor,
  tonightExpiry, setTuningInvalidator,
  extendedExpiry, canRevive, EXTEND_HOURS, REVIVE_WINDOW_MS, LIST_WINDOW_MS,
  _forgetListCache,
};
