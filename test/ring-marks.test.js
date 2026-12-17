// test/ring-marks.test.js — POST/GET /api/agent/ring-marks (the raid's shared spawn-id attributions; the guild lead,
// 2026-12-06, the Rathe Council: "we can't lose the attributions of the position, mez or no mez, tags, etc with spawn ids").
//
// utils/ringMarks.js runs for real against an in-memory stand-in for the supabase client (bot_kv), and the two route handlers
// are sliced out of the real index.js and run. Spawn ids are small, like Zeal's; names are invented.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRequire } from 'node:module';
import { readSource, sliceBlock, stripJs, BOT_INDEX } from './_source-slice.js';

const require_ = createRequire(import.meta.url);
const rm = require_('../utils/ringMarks.js');

const T0 = Date.parse('2026-12-06T01:30:00Z');
const MIN = 60 * 1000, HOUR = 60 * MIN;
const ZONE = 'poearthb';

// A bot_kv with the guild scoping the real client has; `fail` makes the next calls fail the way a dead database does.
function fakeSupabase(kv = {}) {
  const log = { selects: [], upserts: [] };
  const sb = {
    log, kv, fail: { select: false, upsert: false }, enabled: true,
    isEnabled: () => sb.enabled,
    guildId: () => 'wolfpack',
    async select(table, qs) {
      log.selects.push({ table, qs });
      if (sb.fail.select) return null;
      const p = new URLSearchParams(qs);
      const key = p.get('key').replace(/^eq\./, '');
      const guild = p.get('guild_id').replace(/^eq\./, '');
      if (guild !== 'wolfpack' || !(key in kv)) return [];
      return [{ value: JSON.parse(JSON.stringify(kv[key])) }];
    },
    async upsert(table, rows, onConflict, opts) {
      log.upserts.push({ table, rows, onConflict, opts });
      if (sb.fail.upsert) return null;
      for (const r of rows) kv[r.key] = JSON.parse(JSON.stringify(r.value));
      return true;
    },
  };
  return sb;
}

const mark = (over = {}) => ({ id: 37, clock: 6, mez: true, seen_at: T0, ...over });
const post = (store, marks, now = T0) => store.post(ZONE, rm.validatePost({ zone: ZONE, marks }, now).marks, now);

let store, sb;
beforeEach(() => { sb = fakeSupabase(); store = rm.create({ supabase: sb, flushMs: 5, now: () => T0 }); });
afterEach(() => { store.reset(); vi.useRealTimers(); });

describe('validatePost', () => {
  it('keeps a home mark and its optional fields in their checked shape', () => {
    const v = rm.validatePost({ zone: ZONE, marks: [mark({ tag: '  ^G^ Aldenmar-Tank  ', x: 2051.04, y: 340.06, by: 'Brackwyn', mez_since: T0 - 60000, mez_until: T0 + 90000 })] }, T0);
    expect(v.error).toBeUndefined();
    expect(v.marks).toEqual([{ id: 37, clock: 6, mez: true, tag: '^G^ Aldenmar-Tank', x: 2051, y: 340.1, seen_at: T0,
      mez_since: T0 - 60000, mez_until: T0 + 90000, by: 'brackwyn' }]);
  });

  it('a bad body, zone or marks list is an error; a bad mark is only skipped', () => {
    expect(rm.validatePost(null, T0).error).toBeTruthy();
    expect(rm.validatePost({ zone: 'No Way!', marks: [] }, T0).error).toBe('invalid zone');
    // a well-formed zone with no ring encounter is refused too: no bot_kv row for an arbitrary zone
    expect(rm.validatePost({ zone: 'poknowledge', marks: [] }, T0).error).toBe('invalid zone');
    expect(rm.isRingZone('poknowledge')).toBe(false);
    expect(rm.isRingZone(ZONE)).toBe(true);
    expect(rm.isRingZone('potimeb')).toBe(true);   // the Plane of Time trials share each room's progress (2026-12-17)
    expect(rm.validatePost({ zone: 'potimeb', marks: [{ id: 3000123, tag: 'k7 b64', seen_at: T0 }] }, T0).marks).toHaveLength(1);
    expect(rm.validatePost({ zone: ZONE, marks: 'x' }, T0).error).toBeTruthy();
    expect(rm.validatePost({ zone: ZONE, marks: new Array(65).fill(mark()) }, T0).error).toBe('too many marks');
    const v = rm.validatePost({ zone: ZONE, marks: [mark({ id: 0 }), mark({ id: 'x' }), mark({ seen_at: 'now' }), mark({ id: 41 })] }, T0);
    expect(v.marks.map(m => m.id)).toEqual([41]);
  });

  it('refuses a clock outside 1..12, coordinates out of range, and a mez window that runs backwards', () => {
    const v = rm.validatePost({ zone: ZONE, marks: [mark({ clock: 13, mez: false, x: 1e9, y: 5, mez_since: T0, mez_until: T0 - 1 })] }, T0);
    expect(v.marks[0]).toMatchObject({ clock: null, mez: false, x: null, y: null, mez_since: null, mez_until: null });
  });

  it('clamps a seen_at from the future and drops one older than the keep time', () => {
    const v = rm.validatePost({ zone: ZONE, marks: [mark({ seen_at: T0 + HOUR }), mark({ id: 41, seen_at: T0 - 4 * HOUR })] }, T0);
    expect(v.marks).toHaveLength(1);
    expect(v.marks[0].seen_at).toBe(T0 + 60000);
  });
});

describe('merge rules', () => {
  const m = (over) => rm.validatePost({ zone: ZONE, marks: [mark(over)] }, T0 + 10 * MIN).marks[0];

  it('a mark seen at a home point keeps its clock and mez: a later mark without one never blanks it', () => {
    const a = rm.mergeMark(undefined, m({}), T0);
    const b = rm.mergeMark(a, m({ clock: null, mez: null, seen_at: T0 + MIN, x: 2000, y: 400 }), T0 + MIN);
    expect(b).toMatchObject({ clock: 6, mez: true });
    expect(b).toMatchObject({ x: 2000, y: 400 });
  });

  it('a different clock for the same id does not replace the first home reading', () => {
    const a = rm.mergeMark(undefined, m({}), T0);
    const b = rm.mergeMark(a, m({ clock: 3, mez: false, seen_at: T0 + 5 * MIN }), T0 + 5 * MIN);
    expect(b).toMatchObject({ clock: 6, mez: true });
  });

  it('a mark with no home yet takes one when it arrives', () => {
    const a = rm.mergeMark(undefined, m({ clock: null, mez: null, x: 2000, y: 400 }), T0);
    expect(a.clock).toBeNull();
    const b = rm.mergeMark(a, m({ clock: 9, mez: false, seen_at: T0 + MIN }), T0 + MIN);
    expect(b).toMatchObject({ clock: 9, mez: false });
  });

  it('a newer seen_at moves the position; an older one does not', () => {
    const a = rm.mergeMark(undefined, m({ x: 100, y: 200, seen_at: T0 + 2 * MIN }), T0);
    const older = rm.mergeMark(a, m({ x: 1, y: 2, seen_at: T0 + MIN }), T0);
    expect([older.x, older.y, older.seen_at]).toEqual([100, 200, T0 + 2 * MIN]);
    const newer = rm.mergeMark(a, m({ x: 7, y: 8, seen_at: T0 + 3 * MIN }), T0);
    expect([newer.x, newer.y, newer.seen_at]).toEqual([7, 8, T0 + 3 * MIN]);
  });

  it('the mez fields follow the newest landing; a refresh of the same run extends it', () => {
    const a = rm.mergeMark(undefined, m({ mez_since: T0, mez_until: T0 + 90000, seen_at: T0 }), T0);
    const refreshed = rm.mergeMark(a, m({ mez_since: T0, mez_until: T0 + 180000, seen_at: T0 + 60000 }), T0 + 60000);
    expect(refreshed).toMatchObject({ mez_since: T0, mez_until: T0 + 180000 });
    const second = rm.mergeMark(refreshed, m({ mez_since: T0 + 5 * MIN, mez_until: T0 + 6 * MIN, seen_at: T0 + 5 * MIN }), T0 + 5 * MIN);
    expect(second).toMatchObject({ mez_since: T0 + 5 * MIN, mez_until: T0 + 6 * MIN });
    const stale = rm.mergeMark(second, m({ mez_since: T0, mez_until: T0 + 700000, seen_at: T0 + 6 * MIN }), T0 + 6 * MIN);
    expect(stale.mez_since).toBe(T0 + 5 * MIN);   // an older run never replaces a newer one, however late it arrives
  });

  it('the end of a run (mez_until pulled back, later seen_at) reaches everyone; a delayed copy of the old report does not undo it', () => {
    const a = rm.mergeMark(undefined, m({ mez_since: T0, mez_until: T0 + 600000, seen_at: T0 }), T0);
    const ended = rm.mergeMark(a, m({ mez_since: T0, mez_until: T0 + 120000, seen_at: T0 + 120000 }), T0 + 120000);
    expect(ended.mez_until).toBe(T0 + 120000);
    const late = rm.mergeMark(ended, m({ mez_since: T0, mez_until: T0 + 600000, seen_at: T0 + 30000 }), T0 + 130000);
    expect(late.mez_until).toBe(T0 + 120000);
  });

  it('the tag follows the newest report that carries one; a report without one keeps it', () => {
    const a = rm.mergeMark(undefined, m({ tag: 'Aldenmar-Tank', seen_at: T0 }), T0);
    const b = rm.mergeMark(a, m({ seen_at: T0 + MIN }), T0 + MIN);
    expect(b.tag).toBe('Aldenmar-Tank');
    const c = rm.mergeMark(b, m({ tag: 'Corvale-Off', seen_at: T0 + 2 * MIN }), T0 + 2 * MIN);
    expect(c.tag).toBe('Corvale-Off');
  });

  it('does not edit what it was given', () => {
    const a = rm.mergeMark(undefined, m({ tag: 'x' }), T0);
    const frozen = JSON.stringify(a);
    rm.mergeMark(a, m({ clock: null, x: 5, y: 5, seen_at: T0 + MIN }), T0 + MIN);
    expect(JSON.stringify(a)).toBe(frozen);
  });
});

describe('the keep time (3 hours after a mark\'s last report)', () => {
  it('a mark reported within 3 h is live; past it, it is gone', async () => {
    await post(store, [mark()]);
    expect((await store.get(ZONE, T0 + 3 * HOUR - 1000)).map(x => x.id)).toEqual([37]);
    expect(await store.get(ZONE, T0 + 3 * HOUR + 1000)).toEqual([]);
  });

  it('a fresh report keeps an old mark alive', async () => {
    await post(store, [mark()]);
    await post(store, [mark({ seen_at: T0 + 2 * HOUR })], T0 + 2 * HOUR);
    expect((await store.get(ZONE, T0 + 4 * HOUR)).map(x => x.id)).toEqual([37]);
  });

  it('liveMarks drops stale and garbled entries and sorts by id', () => {
    const list = [{ id: 41, updated_at: T0 }, { id: 5, updated_at: T0 }, { id: 9, updated_at: T0 - 4 * HOUR }, null, { id: 'x' }];
    expect(rm.liveMarks(list, T0 + HOUR).map(x => x.id)).toEqual([5, 41]);
    expect(rm.liveMarks('nope', T0)).toEqual([]);
  });

  it('a zone is a separate table: one zone\'s ids never read as another\'s', async () => {
    await post(store, [mark()]);
    expect(await store.get('poairb', T0)).toEqual([]);
  });
});

describe('the store: memory, then bot_kv', () => {
  it('serves what was posted, without the merge bookkeeping or an agent\'s uncleaned fields', async () => {
    await post(store, [mark({ tag: 'Aldenmar-Tank', x: 2051, y: 340, by: 'Brackwyn' })]);
    const got = await store.get(ZONE, T0 + 1000);
    expect(got).toHaveLength(1);
    expect(Object.keys(got[0]).sort()).toEqual(['by', 'clock', 'id', 'mez', 'mez_since', 'mez_until', 'seen_at', 'tag', 'updated_at', 'x', 'y']);
    expect(got[0]).toMatchObject({ id: 37, clock: 6, mez: true, tag: 'Aldenmar-Tank', by: 'brackwyn' });
  });

  it('writes through to bot_kv key ring_marks:<zone>, batched: five posts are one write', async () => {
    vi.useFakeTimers({ now: T0 });
    for (let i = 0; i < 5; i++) await post(store, [mark({ id: 30 + i, clock: i + 1, mez: i % 2 === 0 })]);
    expect(sb.log.upserts).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(50);
    expect(sb.log.upserts).toHaveLength(1);
    const w = sb.log.upserts[0];
    expect(w.table).toBe('bot_kv');
    expect(w.onConflict).toBe('guild_id,key');
    expect(w.rows[0]).toMatchObject({ guild_id: 'wolfpack', key: 'ring_marks:poearthb' });
    expect(w.rows[0].value.marks.map(x => x.id)).toEqual([30, 31, 32, 33, 34]);
  });

  it('a restart keeps it: a new store reads the row back once, and a restarted agent gets everything in one GET', async () => {
    await post(store, [mark({ id: 37 }), mark({ id: 41, clock: 3, mez: true, tag: 'Corvale-Off' })]);
    await store.flushAll();
    store.reset();
    const fresh = rm.create({ supabase: sb, flushMs: 5, now: () => T0 + MIN });
    const got = await fresh.get(ZONE, T0 + MIN);
    expect(got.map(x => [x.id, x.clock, x.mez])).toEqual([[37, 6, true], [41, 3, true]]);
    expect(got[1].tag).toBe('Corvale-Off');
    await fresh.get(ZONE, T0 + 2 * MIN);
    expect(sb.log.selects).toHaveLength(2);   // one read per store (the first store's, then the fresh one's), not one per GET
    fresh.reset();
  });

  it('a post after a restart merges onto what was stored (the stored home point survives a mark without one)', async () => {
    await post(store, [mark()]);
    await store.flushAll();
    store.reset();
    const fresh = rm.create({ supabase: sb, flushMs: 5, now: () => T0 + MIN });
    await fresh.post(ZONE, rm.validatePost({ zone: ZONE, marks: [mark({ clock: null, mez: null, seen_at: T0 + MIN, x: 5, y: 6 })] }, T0 + MIN).marks, T0 + MIN);
    const got = await fresh.get(ZONE, T0 + MIN);
    expect(got[0]).toMatchObject({ clock: 6, mez: true, x: 5, y: 6 });
    fresh.reset();
  });

  it('a stored row past the keep time is not revived', async () => {
    await post(store, [mark()]);
    await store.flushAll();
    store.reset();
    const fresh = rm.create({ supabase: sb, flushMs: 5, now: () => T0 + MIN });
    expect(await fresh.get(ZONE, T0 + 4 * HOUR)).toEqual([]);
    fresh.reset();
  });

  it('a failed read keeps serving from memory and never overwrites the stored row it did not read', async () => {
    sb.kv['ring_marks:poearthb'] = { v: 1, marks: [{ id: 99, clock: 1, mez: false, seen_at: T0, updated_at: T0 }] };
    sb.fail.select = true;
    const r = await post(store, [mark()]);
    expect(r.stored).toBe(1);
    expect((await store.get(ZONE, T0)).map(x => x.id)).toEqual([37]);
    expect(await store.flushZone(ZONE)).toBe(false);
    expect(sb.log.upserts).toHaveLength(0);
    sb.fail.select = false;
    expect(await store.flushZone(ZONE)).toBe(true);
    expect(sb.kv['ring_marks:poearthb'].marks.map(x => x.id)).toEqual([37, 99]);   // the stored mark came back under memory's
  });

  it('a failed write is retried and logs on stdout, never as an error line', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await post(store, [mark()]);
    sb.fail.upsert = true;
    expect(await store.flushZone(ZONE)).toBe(false);
    expect(await store.flushZone(ZONE)).toBe(false);
    expect(log).toHaveBeenCalledTimes(1);   // once, rate-limited
    expect(warn).not.toHaveBeenCalled();
    expect(err).not.toHaveBeenCalled();
    sb.fail.upsert = false;
    expect(await store.flushZone(ZONE)).toBe(true);
    log.mockRestore(); warn.mockRestore(); err.mockRestore();
  });

  it('with the database off, memory still serves the raid and nothing is written', async () => {
    sb.enabled = false;
    await post(store, [mark()]);
    expect((await store.get(ZONE, T0)).map(x => x.id)).toEqual([37]);
    expect(await store.flushZone(ZONE)).toBe(false);
    expect(sb.log.upserts).toHaveLength(0);
  });

  it('holds at most 200 marks a zone, the newest', async () => {
    const marks = [];
    for (let i = 1; i <= 220; i++) marks.push(mark({ id: i }));
    for (let i = 0; i < 220; i += 50) await post(store, marks.slice(i, i + 50));
    const got = await store.get(ZONE, T0);
    expect(got).toHaveLength(200);
    expect(got[0].id).toBe(21);
  });
});

describe('the HTTP handlers in index.js', () => {
  const src = readSource(BOT_INDEX);
  const block = sliceBlock(src, 'async function _handleAgentRingMarksPost(', '// GET /api/agent/replay-window');
  function build(identity = { discord_id: 'x' }, body = null) {
    const mimicLink = { requireAgentAuth: async () => identity };
    const _ptsJson = (res, code, obj) => { res.code = code; res.json = obj; };
    const _ptsReadBody = async () => (body === 'tooBig' ? { tooBig: true } : { text: typeof body === 'string' ? body : JSON.stringify(body) });
    const req_ = (p) => (p === './utils/ringMarks' ? { ...rm, instance: () => store } : p === './utils/mapSync' ? require_('../utils/mapSync.js') : null);
    return new Function('mimicLink', '_ptsJson', '_ptsReadBody', 'require', 'URL', block + '\nreturn { post: _handleAgentRingMarksPost, get: _handleAgentRingMarksGet };')(mimicLink, _ptsJson, _ptsReadBody, req_, URL);
  }

  it('POST 200 { ok, stored, live } then GET returns the marks for that zone', async () => {
    const h = build(undefined, { zone: ZONE, marks: [mark({ seen_at: Date.now() })] });
    const a = {}; await h.post({ url: '/api/agent/ring-marks' }, a);
    expect(a.code).toBe(200);
    expect(a.json).toEqual({ ok: true, stored: 1, live: 1 });
    const b = {}; await h.get({ url: '/api/agent/ring-marks?zone=poearthb' }, b);
    expect(b.code).toBe(200);
    expect(b.json).toMatchObject({ ok: true, zone: ZONE });
    expect(b.json.marks.map(x => x.id)).toEqual([37]);
    const c = {}; await h.get({ url: '/api/agent/ring-marks?zone=poairb' }, c);
    expect(c.code).toBe(400);   // a zone with no ring encounter is refused, not answered empty
    expect(c.json.error).toBe('invalid zone');
  });

  it('400 for bad json, a bad zone on either verb, or a bad body; 413 for a body too big', async () => {
    const bad = {}; await build(undefined, '{nope').post({ url: '/x' }, bad); expect(bad.code).toBe(400);
    const noZone = {}; await build(undefined, { marks: [] }).post({ url: '/x' }, noZone); expect(noZone.code).toBe(400);
    const getBad = {}; await build().get({ url: '/api/agent/ring-marks?zone=NO!' }, getBad); expect(getBad.code).toBe(400);
    const getNone = {}; await build().get({ url: '/api/agent/ring-marks' }, getNone); expect(getNone.code).toBe(400);
    const big = {}; await build(undefined, 'tooBig').post({ url: '/x' }, big); expect(big.code).toBe(413);
  });

  it('an unauthenticated caller gets nothing and nothing is stored or read', async () => {
    const h = build(null, { zone: ZONE, marks: [mark({ seen_at: Date.now() })] });
    const a = {}; await h.post({ url: '/x' }, a);
    const b = {}; await h.get({ url: '/api/agent/ring-marks?zone=poearthb' }, b);
    expect(a.code).toBeUndefined();
    expect(b.code).toBeUndefined();
    expect(store._zones.size).toBe(0);
    expect(sb.log.selects).toHaveLength(0);
  });
});

describe('shed + budget registration (real index.js)', () => {
  const src = readSource(BOT_INDEX);
  const gate = sliceBlock(src, 'const _SHED_KINDS = new Set([', '// ── Per-uploader admission-control budgets');
  const budgets = sliceBlock(src, 'const _BUDGET_DEFAULTS = {', '\n};');
  const { _isShedded, _SHED_KINDS, _SHED_NEVER, setTune } = new Function(`
    let __t = {};
    function setTune(t) { __t = t; }
    async function _overlayTuningMap() { return __t; }
    ${gate}
    return { _isShedded, _SHED_KINDS, _SHED_NEVER, setTune };`)();
  const BUDGETS = new Function(budgets + '\nreturn _BUDGET_DEFAULTS;')();

  it('ring_marks is sheddable, never durable, and its flag acks an empty answer', async () => {
    expect(_SHED_KINDS.has('ring_marks')).toBe(true);
    expect(_SHED_NEVER.has('ring_marks')).toBe(false);
    setTune({ flag_shed_ring_marks: 1 });
    const res = { writeHead(c) { this.code = c; }, end(b) { this.body = b; } };
    expect(await _isShedded('ring_marks', res, { ok: true, shed: true, marks: [] })).toBe(true);
    expect(res.code).toBe(200);
    expect(JSON.parse(res.body).marks).toEqual([]);
    setTune({});
    expect(await _isShedded('ring_marks', { writeHead() {}, end() {} })).toBe(false);
  });

  it('is budgeted as an ephemeral shared GET/POST bucket (over budget is a 429 the agent backs off on)', () => {
    expect(BUDGETS.ring_marks).toEqual({ perMin: 60, durable: false, get: true });
  });

  it('the route is wired for both verbs: shed, then budget, then the handler; and the shutdown drain flushes it', () => {
    const code = stripJs(src);
    expect(code).toMatch(/req\.method === 'GET' \|\| req\.method === 'POST'\) && req\.url\.split\('\?'\)\[0\] === '\/api\/agent\/ring-marks'\) \{\n\s+if \(await _isShedded\('ring_marks', res, [^\n]*\) return;\n\s+if \(await _overBudget\('ring_marks', req, res\)\) return;\n\s+try \{ return await \(req\.method === 'POST' \? _handleAgentRingMarksPost : _handleAgentRingMarksGet\)\(req, res\); \}/);
    expect(code).toMatch(/require\('\.\/utils\/ringMarks'\)\.flushAll\(\)/);
  });

  it('the bot never keeps ring marks in state.json (per-anything-dynamic state goes in bot_kv)', () => {
    const util = stripJs(readSource(require_.resolve('../utils/ringMarks.js')));
    expect(util).not.toMatch(/state\.json|require\('\.\/state'\)|\.\.\/data\//);
    expect(util).toMatch(/'bot_kv'/);
  });
});

// The guild lead, 2026-12-07: "the shared spawn id recording is something that could grow ... we need to remove those stale
// records". Expired marks leave memory AND the stored row; a reused spawn id starts fresh instead of keeping a dead one's clock.
describe('stale records are removed', () => {
  it('a stored row holding expired marks is rewritten with only the live ones when the zone is next read', async () => {
    const old = { id: 37, clock: 6, mez: true, seen_at: T0 - 4 * HOUR, updated_at: T0 - 4 * HOUR };
    const fresh = { id: 41, clock: 3, mez: true, seen_at: T0 - MIN, updated_at: T0 - MIN };
    const sb2 = fakeSupabase({ 'ring_marks:poearthb': { v: 1, marks: [old, fresh] } });
    const s2 = rm.create({ supabase: sb2, flushMs: 5, now: () => T0 });
    expect((await s2.get(ZONE, T0)).map(m => m.id)).toEqual([41]);
    await s2.flushAll();
    expect(sb2.kv['ring_marks:poearthb'].marks.map(m => m.id)).toEqual([41]);
    s2.reset();
  });
  it('a mark that expires in memory leaves memory and the stored row on the next read, even with no new posts', async () => {
    await post(store, [mark({ id: 37 })]);
    await store.flushAll();
    expect(sb.kv['ring_marks:poearthb'].marks).toHaveLength(1);
    const later = T0 + 3 * HOUR + MIN;
    expect(await store.get(ZONE, later)).toEqual([]);
    expect(store._zones.get(ZONE).marks.size).toBe(0);
    await store.flushAll();
    expect(sb.kv['ring_marks:poearthb'].marks).toEqual([]);
  });
  it('a reused spawn id seen at a different home point after a respawn-length silence starts fresh', async () => {
    await post(store, [mark({ id: 37, clock: 6, mez: true, tag: 'Old', seen_at: T0 })]);
    await post(store, [mark({ id: 37, clock: 7, mez: false, seen_at: T0 + 8 * MIN })], T0 + 8 * MIN);
    const got = (await store.get(ZONE, T0 + 8 * MIN))[0];
    expect(got).toMatchObject({ id: 37, clock: 7, mez: false, tag: null });
  });
  it('a different clock after a short gap is still a misreading, and the first home reading stands', async () => {
    await post(store, [mark({ id: 37, clock: 6, seen_at: T0 })]);
    await post(store, [mark({ id: 37, clock: 7, seen_at: T0 + 2 * MIN })], T0 + 2 * MIN);
    expect((await store.get(ZONE, T0 + 2 * MIN))[0].clock).toBe(6);
  });
});
