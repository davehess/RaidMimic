// utils/visitorPing.js — one line in the officer channel when a visitor asks for a pass (DECISIONS §699, the guild
// lead's Desk pick 2026-12-13: "Yes, one line in the officer channel with an Allow link").
//
// A visitor asks on the website (web/lib/visitorPass.ts writes a `visitor_passes` row with status `asking`); the
// officers allow or deny in the Command Center's Visitors card or on /admin/links. Until this, nothing told them
// somebody was waiting. This module is the reader: every tick it looks for asking rows newer than a watermark and
// posts one line each.
//
// Rules it keeps:
//   - the watermark (the newest requested_at already announced) lives in bot_kv, not in memory, so a redeploy cannot
//     announce the same request twice. If the watermark cannot be read, nothing is posted that tick;
//   - the first run ever starts the watermark at "now": requests from before the feature are not announced;
//   - a request older than MAX_AGE_MS is never announced (the bot was down; the visitor has moved on);
//   - at most MAX_PER_TICK lines a tick, and one line per visitor per REPEAT_MS, so re-asking cannot flood the channel;
//   - the name is a stranger's Discord name: markdown and mentions are stripped, and the caller sends with no
//     allowed mentions.
// Pure of Discord and of the store: `select`, `upsert` and `send` are passed in.
'use strict';

const KV_KEY = 'visitor_ask_ping';
const MAX_AGE_MS = 30 * 60 * 1000;
const MAX_PER_TICK = 5;
const REPEAT_MS = 10 * 60 * 1000;
const MAX_PER_HOUR = 30;
const LOG_EVERY_MS = 10 * 60 * 1000;
const NAME_MAX = 40;
const ALLOW_URL = 'https://wolfpack.quest/admin/links';

// A stranger's display name, made safe to show in a channel: no control characters, no markdown or mention marks.
function cleanName(raw) {
  const s = String(raw == null ? '' : raw)
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/[`*_~|<>@#:/\\[\]()]/g, '')
    .replace(/\s+/g, ' ').trim().slice(0, NAME_MAX).trim();
  return s || 'A visitor';
}

function pingLine(name) {
  return `🎟 **${cleanName(name)}** is asking to raid with us tonight as a visitor. Allow or deny: Mimic's Command Center → Visitors, or ${ALLOW_URL}`;
}

// Where a line is posted, in order of trying. A channel named on purpose (explicit) is used as it is. The fallback is
// the audit-trail THREAD, which officers do not watch: then the line goes to the channel that thread sits in, and to
// the thread itself only if the channel refuses it. fetchById(id) resolves a channel or null.
async function postTargets(ch, explicit, fetchById) {
  if (!ch) return [];
  if (explicit) return [ch];
  let isThread = false;
  try { isThread = typeof ch.isThread === 'function' && ch.isThread(); } catch { isThread = false; }
  if (!isThread || !ch.parentId) return [ch];
  let parent = null;
  try { parent = ch.parent || (fetchById ? await fetchById(ch.parentId) : null); } catch { parent = null; }
  return parent && typeof parent.send === 'function' ? [parent, ch] : [ch];
}

// The rows to announce now, oldest first, and the watermark to save after them.
// rows: [{ discord_id, display_name, requested_at }]; mark: ISO string (the newest requested_at already announced).
function pickNew(rows, mark, nowMs, lastById) {
  const markMs = Date.parse(mark || '');
  const out = [];
  if (!Number.isFinite(markMs)) return { send: out, mark: mark || null };
  const fresh = (Array.isArray(rows) ? rows : [])
    .map(r => ({ id: String(r && r.discord_id || ''), name: r && r.display_name, at: Date.parse(r && r.requested_at || '') }))
    .filter(r => /^\d{15,22}$/.test(r.id) && Number.isFinite(r.at) && r.at > markMs && r.at <= nowMs + 60_000)
    .sort((a, b) => a.at - b.at);
  let newest = markMs;
  for (const r of fresh) {
    if (out.length >= MAX_PER_TICK) break;
    newest = Math.max(newest, r.at);   // seen: never looked at again, announced or not
    if (nowMs - r.at > MAX_AGE_MS) continue;
    const last = lastById && lastById.get(r.id);
    if (last != null && nowMs - last < REPEAT_MS) continue;
    out.push(r);
  }
  return { send: out, mark: new Date(newest).toISOString() };
}

// One pass. deps: { guildId, select(table, query), upsert(table, rows, onConflict), send(text), now() }.
// Returns the number of lines posted. Never throws.
function createPinger(deps) {
  const lastById = new Map();
  const enc = encodeURIComponent;
  let busy = false;   // a slow store can take longer than the 30 s between ticks: never two passes at once
  let hourStart = 0, hourCount = 0, lastLogAt = -Infinity;
  // One stdout line at most every ten minutes when a pass could not do its job (an expected condition, never stderr).
  const say = (nowMs, why) => {
    if (!deps.log || nowMs - lastLogAt < LOG_EVERY_MS) return;
    lastLogAt = nowMs;
    try { deps.log(`[visitor-ping] ${why}`); } catch { /* logging never breaks a pass */ }
  };
  return async function tick() {
    if (busy) return 0;
    busy = true;
    let nowMs = Date.now();
    try {
      nowMs = deps.now ? deps.now() : Date.now();
      const kv = await deps.select('bot_kv', `guild_id=eq.${enc(deps.guildId)}&key=eq.${KV_KEY}&select=value&limit=1`);
      if (!Array.isArray(kv)) { say(nowMs, 'the store did not answer; nothing announced this pass'); return 0; }
      const saveMark = (iso) => deps.upsert('bot_kv',
        [{ guild_id: deps.guildId, key: KV_KEY, value: { mark: iso }, updated_at: new Date(nowMs).toISOString() }], 'guild_id,key');
      const mark = kv[0] && kv[0].value && kv[0].value.mark;
      if (!Number.isFinite(Date.parse(mark || ''))) { await saveMark(new Date(nowMs).toISOString()); return 0; }   // first run
      const rows = await deps.select('visitor_passes',
        `guild_id=eq.${enc(deps.guildId)}&status=eq.asking&requested_at=gt.${enc(mark)}`
        + '&select=discord_id,display_name,requested_at&order=requested_at.asc&limit=20');
      if (!Array.isArray(rows) || !rows.length) return 0;
      const picked = pickNew(rows, mark, nowMs, lastById);
      if (picked.mark === mark) return 0;
      // Saved BEFORE posting, and only a save that landed lets the post happen (the bot's upsert answers null when it
      // fails, it does not throw): a failed post is lost, never repeated, and a failed save posts nothing.
      if ((await saveMark(picked.mark)) == null) { say(nowMs, 'could not save the watermark; nothing announced this pass'); return 0; }
      if (nowMs - hourStart >= 3600_000) { hourStart = nowMs; hourCount = 0; }
      let n = 0;
      for (const r of picked.send) {
        // A ceiling for the whole channel: many throwaway accounts cannot post more than this in an hour.
        if (hourCount >= MAX_PER_HOUR) { say(nowMs, `over ${MAX_PER_HOUR} lines this hour; the rest are on the Visitors card only`); break; }
        try { await deps.send(pingLine(r.name)); lastById.set(r.id, nowMs); n++; hourCount++; }
        catch (e) { say(nowMs, `a line could not be posted (${e && e.message ? e.message : 'send failed'}); that request shows on the Visitors card only`); }
      }
      if (lastById.size > 200) lastById.clear();
      return n;
    } catch { return 0; }
    finally { busy = false; }
  };
}

module.exports = { createPinger, pickNew, pingLine, cleanName, postTargets, KV_KEY, MAX_AGE_MS, MAX_PER_TICK, MAX_PER_HOUR, REPEAT_MS, ALLOW_URL };
