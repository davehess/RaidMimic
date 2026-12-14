// test/raid-track-other.test.js — another group's raid is recorded apart from ours (DECISIONS §692).
// Behaviour runs the real utils/raidTrack.js against an in-memory Supabase; wiring is text with comments stripped.
// Run: npx vitest run test/raid-track-other.test.js

import { describe, it, expect, beforeEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { readSource, ROOT, BOT_INDEX, sliceBlock, stripJs, stripSql } from './_source-slice.js';

const require = createRequire(import.meta.url);
const rt = require('../utils/raidTrack.js');

const T0 = Date.UTC(2026, 11, 11, 1, 0, 0);
const MIN = 60_000;
const row = (name, x, y) => ({ name, class: 'Warrior', group_num: 1, level: 60, hp_pct: null, loc_x: x, loc_y: y, loc_z: 5, heading: null });
const OURS = ['Aldenmar', 'Brackwyn', 'Corvale', 'Rethlan', 'Nyssara', 'Zarrin'];
const OTHER = ['Dunmar', 'Eswyn', 'Gavrel', 'Halvik', 'Ilsane', 'Jorreth'];

function fakeSb() {
  const upserts = [];
  return {
    upserts,
    isEnabled: () => true,
    selectAllPaged: async () => [],
    select: async () => [],
    upsert: async (table, rows, onConflict) => { upserts.push({ table, rows, onConflict }); return rows.map(r => ({ guild_id: r.guild_id, minute_at: r.minute_at })); },
  };
}
const names = (r) => JSON.parse(r.data).who.map(w => w[0]).sort();

async function runMinute(noteFn) {
  const sb = fakeSb();
  rt._setDeps({ supabase: sb });
  noteFn();
  rt.takeFrame(T0 + 2000);
  rt.noteRows(OURS.map((n, i) => row(n, i, i)), 'u1', T0 + MIN + 1000);   // first frame of the next minute closes this one
  rt.takeFrame(T0 + MIN + 2000);
  await rt.flush();
  return sb;
}

beforeEach(() => { rt._reset(); vi.spyOn(console, 'warn').mockImplementation(() => {}); });

describe('a minute with both raids', () => {
  const both = () => {
    rt.noteRows(OURS.map((n, i) => row(n, 10 + i, 20 + i)), 'u1', T0 + 1000, 'ours');
    rt.noteRows(OTHER.map((n, i) => row(n, 300 + i, 400 + i)), 'u2', T0 + 1000, 'other');
  };

  it('writes one row to each table with only its own raiders', async () => {
    const sb = await runMinute(both);
    const ours = sb.upserts.filter(u => u.table === 'raid_track_minutes');
    const other = sb.upserts.filter(u => u.table === 'raid_track_minutes_other');
    expect(ours).toHaveLength(1);
    expect(other).toHaveLength(1);
    expect(names(ours[0].rows[0])).toEqual([...OURS].sort());
    expect(names(other[0].rows[0])).toEqual([...OTHER].sort());
    expect(other[0].onConflict.startsWith('guild_id,minute_at')).toBe(true);
    expect(other[0].rows[0].minute_at).toBe(new Date(T0).toISOString());
  });

  it('a raider reported by both goes by the first uploader (sticky) and appears in one table only', async () => {
    const sb = await runMinute(() => {
      rt.noteRows(OURS.map((n, i) => row(n, i, i)), 'u1', T0 + 1000, 'ours');
      rt.noteRows([row('Aldenmar', 99, 99), ...OTHER.slice(0, 5).map((n, i) => row(n, 300 + i, 400))], 'u2', T0 + 1500, 'other');
    });
    const inOther = sb.upserts.filter(u => u.table === 'raid_track_minutes_other').flatMap(u => u.rows.flatMap(names));
    expect(inOther).not.toContain('Aldenmar');
  });

  it('a minute with no other raid writes nothing to the other table (and the default kind is ours)', async () => {
    const sb = await runMinute(() => rt.noteRows(OURS.map((n, i) => row(n, i, i)), 'u1', T0 + 1000));
    expect(sb.upserts.filter(u => u.table === 'raid_track_minutes_other')).toHaveLength(0);
    expect(sb.upserts.filter(u => u.table === 'raid_track_minutes')).toHaveLength(1);
  });

  it('a pair of stragglers from the other raid is not written as a raid', async () => {
    const sb = await runMinute(() => {
      rt.noteRows(OURS.map((n, i) => row(n, i, i)), 'u1', T0 + 1000, 'ours');
      rt.noteRows(OTHER.slice(0, 2).map((n, i) => row(n, 300 + i, 400)), 'u2', T0 + 1000, 'other');
    });
    expect(sb.upserts.filter(u => u.table === 'raid_track_minutes_other')).toHaveLength(0);
  });

  it('a minute with only the other raid goes to the other table and not to ours', async () => {
    const sb = fakeSb();
    rt._setDeps({ supabase: sb });
    rt.noteRows(OTHER.map((n, i) => row(n, 300 + i, 400 + i)), 'u2', T0 + 1000, 'other');
    rt.takeFrame(T0 + 2000);
    rt.noteRows(OTHER.map((n, i) => row(n, 300 + i, 400 + i)), 'u2', T0 + MIN + 1000, 'other');
    rt.takeFrame(T0 + MIN + 2000);
    await rt.flush();
    const other = sb.upserts.filter(u => u.table === 'raid_track_minutes_other');
    expect(other).toHaveLength(1);
    expect(names(other[0].rows[0])).toEqual([...OTHER].sort());
    expect(sb.upserts.filter(u => u.table === 'raid_track_minutes')).toHaveLength(0);
  });

  it('targets are kept for our raid and never written into the other raid', async () => {
    const sb = fakeSb();
    rt._setDeps({ supabase: sb });
    rt.setTargetSource(() => [{ name: 'a mob', id: 7, x: 1, y: 2, z: 3, n: 2 }]);
    both();
    rt.takeFrame(T0 + 2000);
    rt.noteRows(OURS.map((n, i) => row(n, i, i)), 'u1', T0 + MIN + 1000);
    rt.takeFrame(T0 + MIN + 2000);
    await rt.flush();
    const ours = JSON.parse(sb.upserts.find(u => u.table === 'raid_track_minutes').rows[0].data);
    const other = JSON.parse(sb.upserts.find(u => u.table === 'raid_track_minutes_other').rows[0].data);
    expect(ours.mobs).toBeDefined();
    expect(other.mobs).toBeUndefined();
    expect(other.mf).toBeUndefined();
  });

  it('a failing other-table write never holds, retries or drops our minutes, and stays off stderr', async () => {
    const sb = fakeSb();
    const realUpsert = sb.upsert;
    sb.upsert = async (table, rows, oc) => (table === 'raid_track_minutes_other' ? null : realUpsert(table, rows, oc));
    rt._setDeps({ supabase: sb });
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    for (let k = 0; k < 4; k++) {
      rt.noteRows(OURS.map((n, i) => row(n, i, i)), 'u1', T0 + k * MIN + 1000, 'ours');
      rt.noteRows(OTHER.map((n, i) => row(n, 300 + i, 400 + i)), 'u2', T0 + k * MIN + 1000, 'other');
      rt.takeFrame(T0 + k * MIN + 2000);
    }
    await rt.flush();
    const ours = sb.upserts.filter(u => u.table === 'raid_track_minutes').map(u => u.rows[0].minute_at);
    expect(ours).toEqual([0, 1, 2].map(k => new Date(T0 + k * MIN).toISOString()));
    expect(rt._state().pending).toBe(0);
    expect(console.warn.mock.calls.filter(c => /\[raid-track\]/.test(String(c[0])))).toHaveLength(0);
    expect(log.mock.calls.filter(c => /other group's raid minute not stored/.test(c[0]))).toHaveLength(1);
  });

  it('the live views never show the other raid', () => {
    rt.noteRows(OTHER.map((n, i) => row(n, 300 + i, 400)), 'u2', T0, 'other');
    expect(rt.liveRows(T0 + 1000)).toHaveLength(0);
    expect(rt.liveSnapshot(T0 + 1000).placed).toBe(0);
    rt.noteRows(OURS.map((n, i) => row(n, i, i)), 'u1', T0, 'ours');
    expect(rt.liveRows(T0 + 1000)).toHaveLength(OURS.length);
  });
});

describe('wiring (comments stripped)', () => {
  const bot = readSource(BOT_INDEX);

  it('the midnight chain sweeps only the other table, 7 days by default, outside the Tower gate', () => {
    const sweep = stripJs(sliceBlock(bot, "Retention sweep: other groups' raids", "raid_track_minutes_other retention skipped:', err?.message);"));
    expect(sweep).toMatch(/RAID_TRACK_OTHER_RETENTION_DAYS/);
    expect(sweep).toMatch(/: 7;/);
    expect(sweep).toMatch(/keepOther > 0/);
    expect(sweep).toMatch(/supabase\.del\('raid_track_minutes_other', `minute_at=lt\.\$\{encodeURIComponent\(cutoff\)\}`\)/);
    expect(sweep).not.toMatch(/archive_watermark/);
    expect(sweep).not.toMatch(/del\('raid_track_minutes'/);
  });

  it('the ingest decides the kind without waiting on the database and passes it on', () => {
    const handler = stripJs(sliceBlock(bot, 'async function _handleAgentRaidRoster(req, res) {', '\n}\n'));
    expect(handler).toMatch(/raidKind = _raidRosterKind\(rows, _rosterNameSetNow\(\)\)/);
    expect(handler).not.toMatch(/await _rosterNameSet\(\)/);
    expect(handler).toMatch(/noteRows\(rows, identity\.discord_id, undefined, raidKind\)/);
  });
});

describe('whose raid it is, and the roster read (real functions from index.js)', () => {
  const bot = readSource(BOT_INDEX);
  const load = (rosterRows) => {
    const calls = { n: 0 };
    const src = sliceBlock(bot, '// Roster cache (lowercased WP character names), refreshed lazily.', '// Raid chat is OUR raid');
    const ours = sliceBlock(bot, 'function _raidRosterIsOurs(rows, rosterSet) {', '\n}\n');
    const fn = new Function('require', 'process', 'RAID_CHAT_OURS_MIN_SHARE', `${src}\n${ours}\nreturn { _rosterNameSetNow, _raidRosterKind, _raidRosterIsOurs };`);
    const fakeRequire = () => ({ select: async () => { calls.n++; if (rosterRows instanceof Error) throw rosterRows; return rosterRows; } });
    return { ...fn(fakeRequire, { env: {} }, 0.5), calls };
  };
  const now = new Date().toISOString();
  const r = (name, rank) => ({ name, rank, captured_at: now });

  it('returns at once, refreshes once for many concurrent uploads, then serves the set', async () => {
    const m = load([{ name: 'Aldenmar' }, { name: 'Brackwyn' }]);
    const first = m._rosterNameSetNow();
    expect(first.size).toBe(0);
    for (let i = 0; i < 20; i++) m._rosterNameSetNow();
    await new Promise(res => setTimeout(res, 0));
    expect(m.calls.n).toBe(1);
    expect([...m._rosterNameSetNow()].sort()).toEqual(['aldenmar', 'brackwyn']);
    expect(m.calls.n).toBe(1);
  });

  it('after a failed refresh it waits before asking again', async () => {
    const m = load(new Error('timeout'));
    m._rosterNameSetNow();
    await new Promise(res => setTimeout(res, 0));
    for (let i = 0; i < 10; i++) m._rosterNameSetNow();
    await new Promise(res => setTimeout(res, 0));
    expect(m.calls.n).toBe(1);
  });

  it('a raid led by a guild character is ours even when most of it is guests', () => {
    const m = load([]);
    const set = new Set(['aldenmar', 'brackwyn']);
    const rows = [r('Aldenmar', 'Raid Leader'), r('Brackwyn', null), r('Dunmar', null), r('Eswyn', null), r('Gavrel', null)];
    expect(m._raidRosterKind(rows, set)).toBe('ours');
    expect(m._raidRosterKind(rows.map(x => ({ ...x, rank: x.rank ? '2' : null })), set)).toBe('ours');
    expect(m._raidRosterKind(rows.map(x => ({ ...x, rank: null })), set)).toBe('other');
    expect(m._raidRosterKind([r('Dunmar', 'Raid Leader'), r('Aldenmar', null), r('Eswyn', null), r('Gavrel', null)], set)).toBe('other');
  });

  it('an unknown roster counts as ours (nothing is swept on a guess)', () => {
    const m = load([]);
    expect(m._raidRosterKind([r('Dunmar', null), r('Eswyn', null)], new Set())).toBe('ours');
  });

  // §692 planned readers that show ours by default; the spectator replay became the first one (the guild lead,
  // 2026-12-14: a cross-guild raid "isn't showing up in the list"). Any other reader still fails here.
  it('only the recorder, the sweep and the spectator replay route touch the other table', () => {
    const walk = (dir, out = []) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (e.name === 'node_modules' || e.name === '.next' || e.name === '.git') continue;
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p, out); else if (/\.(js|ts|tsx)$/.test(e.name)) out.push(p);
      }
      return out;
    };
    const hits = [...walk(path.join(ROOT, 'web')), ...walk(path.join(ROOT, 'utils')), ...walk(path.join(ROOT, 'commands'))]
      .filter(f => /raid_track_minutes_other/.test(fs.readFileSync(f, 'utf8')))
      .map(f => path.relative(ROOT, f));
    expect(hits.sort()).toEqual(['utils/raidTrack.js', 'web/app/api/spectator/replay/route.ts']);
  });

  it('the migration only creates, indexes minute_at first and keeps the table private', () => {
    const sql = stripSql(fs.readFileSync(path.join(ROOT, 'supabase/migrations/20261211020000_raid_track_minutes_other.sql'), 'utf8'));
    expect(sql).toMatch(/create table if not exists public\.raid_track_minutes_other/i);
    expect(sql).toMatch(/primary key \(guild_id, minute_at\)/i);
    expect(sql).toMatch(/create index if not exists raid_track_minutes_other_minute_at_idx on public\.raid_track_minutes_other \(minute_at\)/i);
    expect(sql).toMatch(/alter table public\.raid_track_minutes_other enable row level security/i);
    expect(sql).not.toMatch(/\bdrop\b|\bdelete\b|\btruncate\b|create policy|grant /i);
  });
});
