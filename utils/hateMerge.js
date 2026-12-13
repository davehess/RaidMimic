// utils/hateMerge.js — merge every raider's per-mob hate lists into one raid-wide list per mob.
//
// Each agent keeps its own hate model (one list per mob, entries per player) and sends it with its
// threat snapshot. Pure and in-memory: no I/O, no clock of its own (callers pass nowMs).
//
// Merge rule per mob and player:
//   · a player's OWN upload (fresh, and listing itself on that mob) is the best view of that player: src 'self'.
//     The same holds for a pet whose pet_owner is the uploader.
//   · otherwise the MAX hate any fresh uploader lists for that player: src 'seen'. Max, never sum:
//     observers overlap, so a sum double-counts.
'use strict';

const MAX_MOBS = 12;
const MAX_ENTRIES = 40;
const MAX_NAME = 64;
const MAX_UPLOADERS = 80;
const STORE_TTL_MS = 2 * 60 * 1000;
const DEFAULT_FRESH_MS = 30 * 1000;

function createStore() { return {}; }

function mobKey(s) {
  return String(s == null ? '' : s).trim().toLowerCase().replace(/^#+/, '').replace(/_/g, ' ').trim();
}

function cleanName(s) {
  if (typeof s !== 'string') return null;
  const n = s.trim();
  return n && n.length <= MAX_NAME ? n : null;
}

function cleanLists(lists) {
  const out = [];
  if (!Array.isArray(lists)) return out;
  for (const l of lists) {
    if (out.length >= MAX_MOBS) break;
    if (!l || typeof l !== 'object' || typeof l.mob !== 'string' || l.mob.length > MAX_NAME) continue;
    const key = mobKey(l.mob);
    if (!key || !Array.isArray(l.entries)) continue;
    const entries = [];
    for (const e of l.entries) {
      if (entries.length >= MAX_ENTRIES) break;
      if (!e || typeof e !== 'object') continue;
      const name = cleanName(e.name);
      if (!name || typeof e.hate !== 'number' || !Number.isFinite(e.hate)) continue;
      const est = Array.isArray(e.est) ? e.est.filter(x => typeof x === 'string').slice(0, 8) : [];
      entries.push({ name, hate: e.hate, est, pet_owner: cleanName(e.pet_owner) });
    }
    out.push({ mob: l.mob.trim(), key, entries });
  }
  return out;
}

function noteHateUpload(store, guildId, uploader, lists, nowMs) {
  const up = cleanName(uploader);
  if (!store || !up || !Array.isArray(lists)) return false;
  const g = store[guildId] || (store[guildId] = {});
  for (const k of Object.keys(g)) if (nowMs - g[k].at > STORE_TTL_MS) delete g[k];
  const uk = up.toLowerCase();
  g[uk] = { at: nowMs, uploader: up, lists: cleanLists(lists) };
  const keys = Object.keys(g);
  if (keys.length > MAX_UPLOADERS) {
    keys.sort((a, b) => g[a].at - g[b].at);
    for (const k of keys.slice(0, keys.length - MAX_UPLOADERS)) delete g[k];
  }
  return true;
}

function round1(n) { return Math.round(n * 10) / 10; }

function mergeHateLists(store, guildId, nowMs, opts) {
  const { freshMs = DEFAULT_FRESH_MS, mobs = null } = opts || {};
  const g = (store && store[guildId]) || {};
  const fresh = Object.values(g).filter(u => nowMs - u.at <= freshMs);
  const want = Array.isArray(mobs) ? new Set(mobs.map(mobKey)) : null;

  // mob key -> { mob, newest, observers: [{ up, lower, entries }] }
  const byMob = new Map();
  for (const u of fresh) {
    const upLower = u.uploader.toLowerCase();
    for (const l of u.lists) {
      if (want && !want.has(l.key)) continue;
      let m = byMob.get(l.key);
      if (!m) { m = { mob: l.mob, key: l.key, newest: 0, observers: [] }; byMob.set(l.key, m); }
      if (u.at > m.newest) m.newest = u.at;
      m.observers.push({ lower: upLower, entries: l.entries });
    }
  }

  const outMobs = [];
  for (const m of byMob.values()) {
    const players = new Map();   // lower name -> { name, self, seen, count }
    for (const o of m.observers) {
      const counted = new Set();
      for (const e of o.entries) {
        const pk = e.name.toLowerCase();
        let p = players.get(pk);
        if (!p) { p = { name: e.name, self: null, seen: null, count: 0 }; players.set(pk, p); }
        if (!counted.has(pk)) { p.count++; counted.add(pk); }
        const isSelf = pk === o.lower || (e.pet_owner && e.pet_owner.toLowerCase() === o.lower);
        if (isSelf) {
          if (!p.self || e.hate > p.self.hate) p.self = e;
        }
        if (!p.seen || e.hate > p.seen.hate) p.seen = e;
        if (e.pet_owner && !p.pet_owner) p.pet_owner = e.pet_owner;
      }
    }
    const entries = [];
    for (const p of players.values()) {
      const pick = p.self || p.seen;
      entries.push({
        name: p.name,
        hate: round1(pick.hate),
        src: p.self ? 'self' : 'seen',
        est: p.self ? false : pick.est.length > 0,
        pet_owner: pick.pet_owner || p.pet_owner || null,
        seen_by: p.count,
      });
    }
    entries.sort((a, b) => (b.hate - a.hate) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    outMobs.push({ mob: m.mob, key: m.key, top: entries.length ? entries[0].name : null, entries, _newest: m.newest });
  }
  outMobs.sort((a, b) => (b._newest - a._newest) || (a.key < b.key ? -1 : 1));
  for (const m of outMobs) delete m._newest;
  return { at: nowMs, uploaders: fresh.length, mobs: outMobs };
}

module.exports = { createStore, noteHateUpload, mergeHateLists, mobKey };
