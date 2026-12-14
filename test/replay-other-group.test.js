// test/replay-other-group.test.js — another group's raids on the spectator replay (DECISIONS §692; the guild lead,
// 2026-12-14: a cross-guild raid a member was in "isn't showing up in the list"). The recorder already kept it in
// raid_track_minutes_other; the replay now lists it as an "Another group" session and reads its frames from that table.
// Run: npx vitest run test/replay-other-group.test.js

import { describe, it, expect } from 'vitest';
import path from 'node:path';
import {
  MINUTE_MS, summarizeNights, mergeOtherNights, defaultSessionIndex, sessionLabel, newestSession,
} from '../web/lib/raidReplay.ts';
import { readSource, stripJs, ROOT } from './_source-slice.js';

// Minutes from an ET wall clock on the night of 2026-12-13 (UTC = ET + 5 h).
const at = (h, m) => new Date(Date.UTC(2026, 11, 14, h + 5 - 24, m)).toISOString();
const run = (fromH, fromM, n, raiders) => Array.from({ length: n }, (_, i) => {
  const t = Date.parse(at(fromH, fromM)) + i * MINUTE_MS;
  return { night_key: '12/13/2026', minute_at: new Date(t).toISOString(), zones: ['poearthb'], raiders };
});

describe('mergeOtherNights', () => {
  const ours = summarizeNights(run(19, 43, 60, 58));
  // Longer than ours and inside the raid window too, so only the "never by default" rule keeps it from winning.
  const other = summarizeNights(run(23, 41, 150, 59).map(r => ({ ...r, zones: ['potimeb'] })));
  const [n] = mergeOtherNights(ours, other);
  it('puts another group\'s raid on the same night, marked, in time order', () => {
    expect(n.sessions.map(s => !!s.other)).toEqual([false, true]);
    expect(n.zones).toEqual(['poearthb', 'potimeb']);
    expect(n.minutes).toBe(210);
    expect(Date.parse(n.last)).toBe(Date.parse(at(23, 41)) + 149 * MINUTE_MS);
  });
  it('never opens it by default: the night keeps our raid, the newest-session pick skips it', () => {
    expect(n.sessions[defaultSessionIndex(n.sessions)].other).toBeFalsy();
    expect(newestSession([n]).other).toBeFalsy();
    // a night only another group recorded still opens (it is all there is)
    const [alone] = mergeOtherNights([], other);
    expect(alone.sessions[defaultSessionIndex(alone.sessions)].other).toBe(true);
    expect(newestSession([alone]).other).toBe(true);
  });
  it('labels it "Another group"', () => {
    expect(sessionLabel(n.sessions[1])).toMatch(/^Another group · /);
    expect(sessionLabel(n.sessions[0])).toMatch(/^Raid · /);
  });
  it('leaves our nights alone when there is nothing else', () => {
    expect(mergeOtherNights(ours, [])).toEqual(ours);
  });
});

describe('the route and the board read the right table', () => {
  const route = stripJs(readSource(path.join(ROOT, 'web', 'app', 'api', 'spectator', 'replay', 'route.ts')));
  const board = stripJs(readSource(path.join(ROOT, 'web', 'app', 'spectator', 'replay', 'ReplayBoard.tsx')));
  it('the night list reads both tables and merges them', () => {
    expect(route).toMatch(/admin\.from\('raid_track_minutes_other'\)/);
    expect(route).toMatch(/mergeOtherNights\(summarizeNights\(rows, cuts\), summarizeNights\(otherRows\)\)/);
  });
  it('a window reads the other table only on &src=other', () => {
    expect(route).toMatch(/const table = q\.get\('src'\) === 'other' \? 'raid_track_minutes_other' : 'raid_track_minutes';\s*const \{ data, error \} = await admin\.from\(table\)/);
  });
  it('the board sends &src=other for that session on both window fetches, and offers no review link for it', () => {
    expect(board).toMatch(/src: picked\.other \? 'other' : undefined/);
    expect(board).toMatch(/\(src === 'other' \? '&src=other' : ''\)/);
    expect(board.match(/windowUrl\(urlsRef\.current, n\.night_key, [^;]*n\.src\)/g)).toHaveLength(2);
    expect(board).toMatch(/chosen\?\.session && !chosen\.session\.other && \(/);
  });
});
