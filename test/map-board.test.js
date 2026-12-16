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
  it('a reader gets only rows newer than its cursor, then "unchanged" until the next push', () => {
    const b = board();
    b.add('potactics', [row(), row()]);
    const first = b.read('potactics', { member: true, inst: COPY }, HOME);
    expect(first.events).toHaveLength(2);
    const again = b.read('potactics', { sinceId: first.since_id, member: true, inst: COPY }, HOME);
    expect(again).toEqual({ zone: 'potactics', since_id: first.since_id, unchanged: true });
    b.add('potactics', [row({ point_id: 99 })]);
    const next = b.read('potactics', { sinceId: first.since_id, member: true, inst: COPY }, HOME);
    expect(next.events.map(e => e.point_id)).toEqual([99]);
  });
  it('the cursor moves past rows the reader may not see, so they are never scanned again', () => {
    const b = board();
    b.add('potactics', [row({ guild_id: '~player', inst: OTHER_COPY })]);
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
  it('rows older than 8 h fall off the board', () => {
    let now = T0;
    const b = new MapBoard({ now: () => now });
    b.add('poair', [row({ at: new Date(T0 - 60000).toISOString() })]);
    now = T0 + 9 * 60 * 60 * 1000;
    expect(b.read('poair', { member: true }, HOME).unchanged).toBe(true);
  });
  it('a zone is read from the database once, concurrent readers share that read, and a failed read is tried again', async () => {
    const b = board();
    let calls = 0;
    const failing = async () => { calls++; return null; };
    expect(await b.load('poair', failing)).toBe(false);
    let resolve;
    const slow = () => { calls++; return new Promise(r => { resolve = r; }); };
    const p1 = b.load('poair', slow), p2 = b.load('poair', slow);
    resolve([row({ point_id: 5 })]);
    expect(await p1).toBe(true); expect(await p2).toBe(true);
    expect(await b.load('poair', slow)).toBe(true);
    expect(calls).toBe(2);
    expect(b.read('poair', { member: true }, HOME).events.map(e => e.point_id)).toEqual([5]);
    expect(b.snapshot()).toMatchObject({ zones: 1, held: 1, db_loads: 1 });
  });
});
