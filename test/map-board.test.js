// test/map-board.test.js — the spawn board (utils/mapBoard.js, DECISIONS §718): pushes are held in memory per zone, a
// reader gets only what is newer than its id cursor, and who sees what follows the instance-copy rule.
import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { MapBoard, isInstanceCopy, acceptsPost, postGuildId, isMember } = require('../utils/mapBoard');

const HOME = 'home-guild';
const T0 = 1_800_000_000_000;
const COPY = 'pq.example.com:10123';       // a raid instance
const OTHER_COPY = 'pq.example.com:10777';
const OPEN = 'pq.example.com:7312';        // the open world
let nextId = 1;
const row = (over = {}) => ({ id: nextId++, guild_id: HOME, point_id: 17, kind: 'died', spawn_id: 4321, npc_name: 'a gnoll pup',
  at: new Date(T0 - 60000).toISOString(), by_character: 'Aldenmar', inst: COPY, ...over });
const board = (now = T0) => new MapBoard({ now: () => now });
const member = { scope: 'member', discord_id: '1' };
const player = { scope: 'player', guild_id: '~player', discord_id: '2' };

describe('the instance-copy rule', () => {
  it('a port of 10000 or more is an instance copy; the open world and a missing copy are not', () => {
    expect(isInstanceCopy(COPY)).toBe(true);
    expect(isInstanceCopy(OPEN)).toBe(false);
    expect(isInstanceCopy(null)).toBe(false);
    expect(isInstanceCopy('nonsense')).toBe(false);
  });
  it('a member posts as the home guild anywhere; anyone else only from an instance copy, under their own key', () => {
    expect(isMember(member)).toBe(true);
    expect(isMember(player)).toBe(false);
    expect(isMember({ scope: 'member', hub_guild: 'Other' })).toBe(false);
    expect(isMember({ scope: 'guest' })).toBe(false);
    expect(acceptsPost(member, OPEN)).toBe(true);
    expect(acceptsPost(player, OPEN)).toBe(false);
    expect(acceptsPost(player, null)).toBe(false);
    expect(acceptsPost(player, COPY)).toBe(true);
    expect(postGuildId(member, HOME)).toBe(HOME);
    expect(postGuildId(player, HOME)).toBe('~player');
  });
});

describe('who sees what', () => {
  it('a member sees the guild rows anywhere and a stranger\'s rows only from the copy the member is in', () => {
    const b = board();
    b.add('poearthb', [row({ inst: OPEN }), row({ guild_id: '~player', inst: COPY }), row({ guild_id: '~player', inst: OTHER_COPY })]);
    const inCopy = b.read('poearthb', { member: true, inst: COPY }, HOME);
    expect(inCopy.events.map(e => e.inst)).toEqual([OPEN, COPY]);
    const elsewhere = b.read('poearthb', { member: true, inst: OTHER_COPY }, HOME);
    expect(elsewhere.events.map(e => e.inst)).toEqual([OPEN, OTHER_COPY]);
  });
  it('a player sees only rows from the instance copy they are in, the guild\'s included, and nothing in the open world', () => {
    const b = board();
    b.add('poearthb', [row({ inst: COPY }), row({ inst: OPEN }), row({ guild_id: '~player', inst: OTHER_COPY })]);
    expect(b.read('poearthb', { member: false, inst: COPY }, HOME).events.map(e => e.inst)).toEqual([COPY]);
    expect(b.read('poearthb', { member: false, inst: OPEN }, HOME).unchanged).toBe(true);
    expect(b.read('poearthb', { member: false, inst: null }, HOME).unchanged).toBe(true);
  });
  it('what a reader receives has the GET\'s shape and never the guild key', () => {
    const b = board();
    b.add('poearthb', [row()]);
    const [e] = b.read('poearthb', { member: true, inst: COPY }, HOME).events;
    expect(Object.keys(e).sort()).toEqual(['at', 'by', 'id', 'inst', 'kind', 'name', 'point_id', 'spawn_id']);
    expect(e.at).toBe(T0 - 60000);
  });
});

describe('the cursor', () => {
  const clock = () => { const c = { now: T0 }; c.board = new MapBoard({ now: () => c.now }); return c; };
  it('a reader gets only rows newer than its cursor, then "unchanged" until the next push', () => {
    const c = clock(), b = c.board;
    b.add('potactics', [row(), row()]);
    c.now += 3000;   // past the settle window
    const first = b.read('potactics', { member: true, inst: COPY }, HOME);
    expect(first.events).toHaveLength(2);
    const again = b.read('potactics', { sinceId: first.since_id, member: true, inst: COPY }, HOME);
    expect(again).toEqual({ zone: 'potactics', since_id: first.since_id, unchanged: true });
    b.add('potactics', [row({ point_id: 99 })]);
    const next = b.read('potactics', { sinceId: first.since_id, member: true, inst: COPY }, HOME);
    expect(next.events.map(e => e.point_id)).toEqual([99]);
  });
  it('two pushes that finish out of id order: the lower id still reaches a reader who already saw the higher one', () => {
    const c = clock(), b = c.board;
    const ten = row(), eleven = row();
    b.add('potactics', [eleven]);                                  // id 11 lands first
    const r1 = b.read('potactics', { member: true, inst: COPY }, HOME);
    expect(r1.events.map(e => e.id)).toEqual([eleven.id]);
    expect(r1.since_id).toBe(0);                                   // not settled: the cursor does not pass it yet
    b.add('potactics', [ten]);                                     // id 10 lands a moment later
    const r2 = b.read('potactics', { sinceId: r1.since_id, member: true, inst: COPY }, HOME);
    expect(r2.events.map(e => e.id)).toEqual([ten.id, eleven.id]);
    c.now += 3000;
    const r3 = b.read('potactics', { sinceId: r2.since_id, member: true, inst: COPY }, HOME);
    expect(r3.events.map(e => e.id)).toEqual([ten.id, eleven.id]);
    expect(r3.since_id).toBe(eleven.id);
    expect(b.read('potactics', { sinceId: r3.since_id, member: true, inst: COPY }, HOME).unchanged).toBe(true);
  });
  it('the cursor moves past rows the reader may not see, so they are never scanned again', () => {
    const c = clock(), b = c.board;
    b.add('potactics', [row({ guild_id: '~player', inst: OTHER_COPY })]);
    c.now += 3000;
    const r = b.read('potactics', { member: false, inst: COPY }, HOME);
    expect(r.unchanged).toBe(true);
    expect(r.since_id).toBeGreaterThan(0);
  });
  it('a row pushed twice (the same id) is held once', () => {
    const b = board();
    const r = row();
    b.add('potactics', [r]); b.add('potactics', [{ ...r }]);
    expect(b.read('potactics', { member: true }, HOME).events).toHaveLength(1);
  });
  it('a first look is capped at the newest 500, like the GET; a cursor read is not', () => {
    const b = board();
    b.add('hohonora', Array.from({ length: 620 }, (_, i) => row({ point_id: i })));
    const first = b.read('hohonora', { member: true }, HOME);
    expect(first.events).toHaveLength(500);
    expect(first.events[0].point_id).toBe(120);
    expect(b.read('hohonora', { sinceId: 1, member: true }, HOME).events.length).toBeGreaterThan(500);
  });
});

describe('the window and the cold read', () => {
  it('rows older than 8 h fall off the board, a late re-send with an old time included', () => {
    let now = T0;
    const b = new MapBoard({ now: () => now });
    b.add('poair', [row({ at: new Date(T0 - 60000).toISOString() })]);
    b.add('poair', [row({ at: new Date(T0 - 9 * 60 * 60 * 1000).toISOString() })]);   // re-sent late: new id, old time
    expect(b.read('poair', { member: true }, HOME).events).toHaveLength(1);
    now = T0 + 9 * 60 * 60 * 1000;
    expect(b.read('poair', { member: true }, HOME).unchanged).toBe(true);
  });
  it('a cold zone answers "not ready" at once, starts ONE read, and is ready when it lands; a failed read is tried again', async () => {
    const b = board();
    let calls = 0;
    expect(b.ensure('poair', async () => { calls++; return null; })).toBe(false);
    await new Promise(r => setTimeout(r, 0));
    let resolve;
    const slow = () => { calls++; return new Promise(r => { resolve = r; }); };
    expect(b.ensure('poair', slow)).toBe(false);
    expect(b.ensure('poair', slow)).toBe(false);                   // still loading: no second read
    await new Promise(r => setTimeout(r, 0));
    resolve([row({ point_id: 5 })]);
    await new Promise(r => setTimeout(r, 0));
    expect(b.ensure('poair', slow)).toBe(true);
    expect(calls).toBe(2);
    expect(b.read('poair', { member: true }, HOME).events.map(e => e.point_id)).toEqual([5]);
    expect(b.snapshot()).toMatchObject({ zones: 1, held: 1, db_loads: 1 });
  });
  it('made-up zone names cannot grow the board or flood the database: zones are capped, cold reads are capped per minute', () => {
    let now = T0;
    const b = new MapBoard({ now: () => now, maxZones: 5, coldPerMin: 3 });
    let calls = 0;
    const loader = async () => { calls++; return []; };
    for (let i = 0; i < 50; i++) b.ensure('fake' + i, loader);
    expect(b.zones.size).toBe(5);
    expect(calls).toBeLessThanOrEqual(3);
    expect(b.snapshot().cold_deferred).toBeGreaterThan(0);
    now += 61_000;
    b.ensure('another', loader);
    expect(calls).toBeLessThanOrEqual(4);
  });
});

describe('strangers cannot crowd out the guild (Flame, 2026-12-15)', () => {
  it('a stranger\'s read of a zone the board does not hold makes no entry and starts no read', () => {
    const b = board();
    const r = b.read('fake1', { member: false, inst: COPY }, HOME);
    expect(r).toEqual({ zone: 'fake1', since_id: 0, unchanged: true });
    expect(b.has('fake1')).toBe(false);
  });
  it('zones made by strangers\' pushes are capped, the oldest of them going first', () => {
    let now = T0;
    const b = new MapBoard({ now: () => now, maxOtherZones: 3 });
    for (let i = 0; i < 6; i++) { now += 1000; b.add('fake' + i, [row({ guild_id: '~player' })], false); }
    expect([...b.zones.keys()]).toEqual(['fake3', 'fake4', 'fake5']);
  });
  it('a full board never evicts a zone a member used in the last 10 minutes; strangers\' zones go first, then idle ones', () => {
    let now = T0;
    const b = new MapBoard({ now: () => now, maxZones: 3, maxOtherZones: 3 });
    b.add('potactics', [row()], true);
    b.add('poearthb', [row()], true);
    now += 1000;
    b.add('fake0', [row({ guild_id: '~player' })], false);
    now += 1000;
    b.add('fake1', [row({ guild_id: '~player' })], false);   // full: the stranger zone fake0 goes, not the members'
    expect([...b.zones.keys()].sort()).toEqual(['fake1', 'poearthb', 'potactics']);
    b.add('fake2', [row({ guild_id: '~player' })], false);   // fake1 goes
    expect(b.has('potactics') && b.has('poearthb')).toBe(true);
    now += 11 * 60 * 1000;
    b.read('poearthb', { member: true }, HOME);              // poearthb in use; potactics idle 11 min
    b.add('hohonora', [row()], true);                         // the stranger zone goes first
    b.add('poair', [row()], true);                            // then the idle member zone
    expect(b.has('potactics')).toBe(false);
    expect(b.has('poearthb')).toBe(true);
  });
  it('with only busy member zones there is no room: a new zone is refused, nothing in use is dropped', () => {
    let now = T0;
    const b = new MapBoard({ now: () => now, maxZones: 2 });
    b.add('potactics', [row()], true); b.add('poearthb', [row()], true);
    b.add('hohonora', [row()], true);
    expect([...b.zones.keys()]).toEqual(['potactics', 'poearthb']);
    expect(b.snapshot().no_room).toBe(1);
  });
});

describe('eviction order', () => {
  it('a stranger\'s zone goes before an idle member zone, even a newer one', () => {
    let now = T0;
    const b = new MapBoard({ now: () => now, maxZones: 2, maxOtherZones: 5 });
    b.add('potactics', [row()], true);
    now += 11 * 60 * 1000;                                     // potactics now idle
    b.add('fake0', [row({ guild_id: '~player' })], false);    // newer than potactics
    b.add('poearthb', [row()], true);                          // needs room
    expect([...b.zones.keys()].sort()).toEqual(['poearthb', 'potactics']);
  });
});
