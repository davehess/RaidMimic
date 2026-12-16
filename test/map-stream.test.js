// The Map's guild events ride the multiplexed poll (`map` stream) instead of their own GET /api/agent/map-sync every 10 s.
// Behaviour, not text: the stream block and the _mapLocalEvent / _mapNoteDeath died-post line are sliced out of the shipped
// agent and run over stand-ins for the map internals.
import { describe, it, expect } from 'vitest';
import { readSource, sliceBlock, AGENT_INDEX } from './_source-slice.js';

const SRC = readSource(AGENT_INDEX);
const STREAM = sliceBlock(SRC, 'const MAP_STREAM_GAP_MS', '\n// ── Saved raid route');

function build(over = {}) {
  const calls = { pull: [], remote: [], watch: [], corpse: [], shared: [] };
  const S = { pollSupported: true, allowed: true, copy: null, tsince: 0, ...over };
  const stubs = `
    let _pollSupported = S.pollSupported;
    const _mapFetchAllowed = () => S.allowed;
    const _mapCurrentCopy = () => S.copy;
    const _mapActiveCharacter = () => 'Aldenmar';
    const _mapTsince = () => S.tsince || 0;
    const _mapSyncPull = (z) => { C.pull.push(z); return true; };
    const _mapApplyRemote = (z, ev) => { C.remote.push([z, ev]); return ev.length; };
    const _mapWatchApplyBot = (z, j) => { C.watch.push([z, j]); };
    const _mapCorpseApplyBot = (z, j) => { C.corpse.push([z, j]); };
    const _mapApplyShared = (z, j) => { C.shared.push([z, j]); };
  `;
  const fn = new Function('S', 'C', stubs + STREAM + '\nreturn { _mapStream, _mapStreamActive, _mapPullOrStream, _mapStreamAsk, _mapStreamApply };');
  return { api: fn(S, calls), calls, S };
}

const T = 1_000_000;

describe('the map stream is asked for only while a consumer is live', () => {
  it('no consumer: nothing is asked', () => {
    const { api } = build();
    expect(api._mapStreamAsk(T)).toBeNull();
  });
  it('a consumer wants a zone: asked for 5 s, then not', () => {
    const { api } = build();
    api._mapPullOrStream('lavastorm', T);
    expect(api._mapStreamAsk(T + 4000)).toMatchObject({ zone: 'lavastorm', inst: '', since: 0 });
    expect(api._mapStreamAsk(T + 5000)).toBeNull();
  });
  it('not asked when the agent may not talk to the bot', () => {
    const { api } = build({ allowed: false });
    api._mapPullOrStream('lavastorm', T);
    expect(api._mapStreamAsk(T + 1)).toBeNull();
  });
  it('before the stream carries the raid targets the old GET still runs; once it does, it stops', () => {
    const { api, calls } = build();
    api._mapPullOrStream('lavastorm', T);
    expect(calls.pull).toEqual(['lavastorm']);
    api._mapStreamAsk(T);
    api._mapStreamApply({ zone: 'lavastorm', since_id: 3, events: [], targets: [] }, T);
    api._mapPullOrStream('lavastorm', T + 1000);
    expect(calls.pull).toEqual(['lavastorm']);
  });
  it('until the stream has carried raid targets, the old GET keeps doing the work (a bot or poll that never answers)', () => {
    const { api, calls } = build({ pollSupported: false });
    api._mapPullOrStream('lavastorm', T);
    api._mapPullOrStream('lavastorm', T + 10001);
    expect(calls.pull).toEqual(['lavastorm', 'lavastorm']);
  });
});

describe('the cursor', () => {
  it('is stored from the answer and sent back, with the extras version', () => {
    const { api } = build();
    api._mapPullOrStream('lavastorm', T);
    api._mapStreamAsk(T);
    api._mapStreamApply({ zone: 'lavastorm', since_id: 41, events: [], extras_ver: 'e7' }, T);
    expect(api._mapStreamAsk(T + 100)).toMatchObject({ since: 41 });
    expect(api._mapStream.extras).toBe('e7');
  });
  it('resets to 0 on a zone change and on a copy change', () => {
    const { api, S } = build();
    api._mapPullOrStream('lavastorm', T);
    api._mapStreamAsk(T);
    api._mapStreamApply({ zone: 'lavastorm', since_id: 41, events: [], extras_ver: 'e7' }, T);
    api._mapPullOrStream('nro', T + 10);
    expect(api._mapStreamAsk(T + 20)).toMatchObject({ zone: 'nro', since: 0 });
    expect(api._mapStream.extras).toBe('');
    api._mapStreamApply({ zone: 'nro', since_id: 9, events: [] }, T + 30);
    S.copy = { token: 'host:7312' };
    api._mapPullOrStream('nro', T + 40);
    expect(api._mapStreamAsk(T + 50)).toMatchObject({ inst: 'host:7312', since: 0 });
  });
  it('an answer for a zone we have left is not applied', () => {
    const { api, calls } = build();
    api._mapPullOrStream('lavastorm', T);
    api._mapStreamAsk(T);
    api._mapPullOrStream('nro', T + 5);
    api._mapStreamAsk(T + 6);
    api._mapStreamApply({ zone: 'lavastorm', since_id: 5, events: [{ id: 1 }] }, T + 7);
    expect(calls.remote).toEqual([]);
  });
});

describe('events go through _mapApplyRemote', () => {
  it('applies events, watches and corpses; an unchanged answer applies no events', () => {
    const { api, calls } = build();
    api._mapPullOrStream('lavastorm', T);
    api._mapStreamAsk(T);
    const ev = [{ id: 5, point_id: 2, kind: 'died', spawn_id: 7, name: 'a gnoll', at: T, by: 'x', inst: null }];
    api._mapStreamApply({ zone: 'lavastorm', since_id: 5, events: ev, watches: [], corpses: [] }, T);
    expect(calls.remote).toEqual([['lavastorm', ev]]);
    expect(calls.watch).toHaveLength(1);
    expect(calls.corpse).toHaveLength(1);
    api._mapStreamAsk(T + 3000);
    api._mapStreamApply({ zone: 'lavastorm', since_id: 5, unchanged: true }, T + 3000);
    expect(calls.remote).toHaveLength(1);
  });
});

describe('the fallback', () => {
  it('two answers in a row without streams.map: unsupported for 10 minutes, the old GET works alone', () => {
    const { api, calls } = build();
    api._mapPullOrStream('lavastorm', T);
    api._mapStreamAsk(T); api._mapStreamApply(undefined, T);
    expect(api._mapStreamActive(T + 1)).toBe(true);   // one miss is not enough
    api._mapStreamAsk(T + 3000); api._mapStreamApply(undefined, T + 3000);
    api._mapPullOrStream('lavastorm', T + 3100);
    expect(api._mapStreamAsk(T + 3100)).toBeNull();
    expect(calls.pull.length).toBeGreaterThan(0);
    const later = T + 3000 + 10 * 60 * 1000;
    api._mapPullOrStream('lavastorm', later - 1);
    expect(api._mapStreamAsk(later - 1)).toBeNull();
    api._mapPullOrStream('lavastorm', later + 1);
    expect(api._mapStreamAsk(later + 1)).not.toBeNull();
  });
  it('an answer in between resets the count', () => {
    const { api } = build();
    api._mapPullOrStream('lavastorm', T);
    api._mapStreamAsk(T); api._mapStreamApply(undefined, T);
    api._mapStreamAsk(T + 3000); api._mapStreamApply({ zone: 'lavastorm', since_id: 1, events: [] }, T + 3000);
    api._mapStreamAsk(T + 6000); api._mapStreamApply(undefined, T + 6000);
    api._mapPullOrStream('lavastorm', T + 6100);
    expect(api._mapStreamAsk(T + 6100)).not.toBeNull();
  });
});

describe('a death is posted to the guild only when pinned', () => {
  // The real _mapLocalEvent runs over a stand-in outbox; the real _mapNoteDeath call line is checked as comment-free text
  // (its own dependencies are too wide to run), and the pinned fields it reads are run through _mapLocalEvent's noPost.
  const LOCAL = sliceBlock(SRC, 'function _mapLocalEvent(zone, zd, character, ev, now, noPost) {', '\n}\n');
  function run(noPost) {
    const q = [];
    const fn = new Function('q', `
      const _mapCurrentCopy = () => null; const _mapSyncRemember = () => {}; const _mapSyncKey = () => 'k';
      const _mapFetchAllowed = () => true; const _mapActiveCharacter = () => 'Aldenmar'; const _isGuestChar = () => false;
      const MAP_SYNC_QUEUE_MAX = 500; const _mapSync = { q };
      const _mapOutboxSaveSoon = () => {}; const _mapSyncSchedule = () => {};
      ${LOCAL}
      return _mapLocalEvent;`);
    const zd = { last: {} };
    fn(q)('lavastorm', zd, 'Aldenmar', { point_id: 3, kind: 'died', spawn_id: 9, name: 'a gnoll', at: 5 }, 10, noPost);
    return { q, zd };
  }
  it('noPost keeps the local stamp but queues nothing; the default posts', () => {
    const a = run(true), b = run(false);
    expect(a.q).toHaveLength(0);
    expect(a.zd.last['3']).toBe(5);
    expect(b.q).toHaveLength(1);
  });
  it('_mapNoteDeath passes noPost = !att.pinned for the died event', () => {
    const body = sliceBlock(SRC, 'function _mapNoteDeath(', '\n}\n').split('\n').filter(l => !/^\s*\/\//.test(l)).join('\n');
    expect(body).toMatch(/kind: 'died'[^\n]*now, !att\.pinned\)/);
    expect(body).toMatch(/kind: 'assigned', point_id: forced\.id, dist: null, pinned: true/);
    expect(body).toMatch(/kind: 'assigned', point_id: pin\.point_id, dist: null, pinned: true/);
  });
});

describe('raid targets on the stream, and the 403 backoff', () => {
  it('map_targets is asked at most every 10 s, with the character and tsince', () => {
    const { api } = build({ tsince: 777 });
    api._mapPullOrStream('lavastorm', T);
    expect(api._mapStreamAsk(T)).toMatchObject({ targets: true, character: 'Aldenmar', tsince: 777 });
    expect(api._mapStreamAsk(T + 3000)).toMatchObject({ targets: false, character: null, tsince: 0 });
    api._mapPullOrStream('lavastorm', T + 9000);
    expect(api._mapStreamAsk(T + 9500)).toMatchObject({ targets: false });
    api._mapPullOrStream('lavastorm', T + 10000);
    expect(api._mapStreamAsk(T + 10000)).toMatchObject({ targets: true });
  });
  it('an answer with targets goes to _mapApplyShared and stops the old GET', () => {
    const { api, calls } = build();
    api._mapPullOrStream('lavastorm', T);
    api._mapStreamAsk(T);
    api._mapStreamApply({ zone: 'lavastorm', since_id: 2, events: [], targets: [], trails: {} }, T);
    expect(calls.shared).toHaveLength(1);
    api._mapPullOrStream('lavastorm', T + 1000);
    expect(calls.pull).toEqual(['lavastorm']);   // only the first call, before targets arrived
  });
  it('after a 403 the old GET stops, targets are not asked for, and it resumes after 10 min', () => {
    const { api, calls } = build();
    api._mapStream.noTargetsUntil = T + 600000;
    api._mapPullOrStream('lavastorm', T);
    expect(calls.pull).toEqual([]);
    expect(api._mapStreamAsk(T)).toMatchObject({ targets: false });
    api._mapPullOrStream('lavastorm', T + 600001);
    expect(calls.pull).toEqual(['lavastorm']);
  });
  it('_mapSyncPull backs its own GET off 10 min on 403 and blocks targets, leaving the POSTs alone', () => {
    const SYNC = sliceBlock(SRC, 'const _mapTsince = ', '\n}\n');
    const fn = new Function(`
      const MAP_SYNC_PULL_MS = 10000, MAP_SYNC_BACKOFF_MS = 600000, MAP_STREAM_OFF_MS = 600000;
      const _mapStream = { noTargetsUntil: 0 };
      const _mapSync = { backoffUntil: 0, pulling: false, pullAt: 0, pullZone: null, since: {}, trails: {} };
      const _mapFetchAllowed = () => true; const _mapZones = new Map([['z', { body: {} }]]);
      const _mapSyncRequest = (m, q, b, cb) => cb(null, 403, Buffer.from(''));
      const _mapWatchApplyBot = () => {}, _mapApplyRemote = () => {}, _mapApplyShared = () => {}, _mapCorpseApplyBot = () => {};
      ${SYNC}
      _mapSyncPull('z', 5000);
      return { _mapSync, _mapStream };`);
    const r = fn();
    expect(r._mapSync.pullOffUntil).toBe(605000);
    expect(r._mapStream.noTargetsUntil).toBe(605000);
    // the POST back-off is untouched: a raidmimic.com player may still post from an instance copy
    expect(r._mapSync.backoffUntil).toBe(0);
  });
});
