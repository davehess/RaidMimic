// test/potime-cc-engaged-wall.test.js — two Command Center bugs from the 2026-12-17 Plane of Time raid.
// Bug 6: the Engaged card showed fights in other rooms, and its health lagged the player's own target.
// Bug 4 (the risk left after 4.1.39): the trial wall line prints zone-wide, so two rooms clearing inside 15 s credited the
// room of whichever kill came last.
// Runs the agent's REAL code, sliced from the source. Names are invented. Log stamps are built from the time passed in.
// Run: npx vitest run test/potime-cc-engaged-wall.test.js

import { describe, it, expect, beforeEach } from 'vitest';
import { readSource, sliceBlock, AGENT_INDEX } from './_source-slice.js';

const src = readSource(AGENT_INDEX);
const engagedBlock = sliceBlock(src, 'const ENGAGED_LOST_S = 150;', '// ── end engaged boss');
const deathBlock = sliceBlock(src, 'const _DEATH_SLAIN_BY_RX', '  return null;\n}\n');
const mapBlock = sliceBlock(src, 'function _mapServerXY(loc) {', '\n}\n');
const chatRx = sliceBlock(src, 'const _ENC_PLAYER_CHAT_RX = ', '\n');
const trialBlock = sliceBlock(src, 'const TRIALS_ZONE_ID', '// ── end Plane of Time trials');

const T0 = Date.UTC(2026, 11, 21, 1, 0, 0);
const stamp = (ms) => {
  const d = new Date(ms), D = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const p = (n) => String(n).padStart(2, '0');
  return `[${D[d.getDay()]} ${M[d.getMonth()]} ${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())} ${d.getFullYear()}]`;
};

// ── Bug 6: the Engaged card ──────────────────────────────────────────────────────────────────────────────────────────
const E = new Function('_isGuestChar', engagedBlock + '\nreturn { engagedUpdate, _engagedFresh };')(() => false);
const npc = (name, over = {}) => ({ name, kind: 'npc', raider_count: 8, hp_pct: 90, is_named: true, ambiguous: false, debuffs: [], raiders: [], ...over });
const isBoss = (n) => /^(Terlok of Earth|Neimon of Air|Anar of Water)$/.test(n);

describe('bug 6: the Engaged card follows your own boss target', () => {
  it('your boss target beats the raid pick, with your own health', () => {
    const st = E._engagedFresh();
    const rows = [npc('Neimon of Air', { raider_count: 12, hp_pct: 40 }), npc('Terlok of Earth', { raider_count: 6, hp_pct: 80 })];
    const card = E.engagedUpdate(st, { rows, at: T0, isBoss, own: { name: 'Terlok of Earth', hp_pct: 63 } }, T0);
    expect(card.name).toBe('Terlok of Earth');
    expect(card.hp).toBe(63);
    expect(card.hp_age_s).toBeNull();
  });
  it('the raid pick never swaps out the boss you are targeting, and its debuffs survive the polls', () => {
    const st = E._engagedFresh();
    const debuff = [{ name: 'Tashanian', remaining_secs: 100 }];
    const rows = [npc('Neimon of Air', { raider_count: 12 })];
    E.engagedUpdate(st, { rows, at: T0, isBoss, own: { name: 'Anar of Water', hp_pct: 70 },
      debuffsFor: () => [{ name: 'Tashanian', kind: null, end_ms: T0 + 100_000 }] }, T0);
    const card = E.engagedUpdate(st, { rows, at: T0, isBoss, own: { name: 'Anar of Water', hp_pct: 68 } }, T0 + 5000);
    expect(card.name).toBe('Anar of Water');
    expect(card.hp).toBe(68);
    expect(card.debuffs.map(d => d.name)).toEqual(['Tashanian']);
    void debuff;
  });
  it('an add you tab to moves nothing', () => {
    const st = E._engagedFresh();
    const rows = [npc('Neimon of Air', { hp_pct: 40 })];
    const card = E.engagedUpdate(st, { rows, at: T0, isBoss, own: { name: 'an air phoenix noble', hp_pct: 10 } }, T0);
    expect(card.name).toBe('Neimon of Air');
    expect(card.hp).toBe(40);
  });
  // Tribunal Flame, 2026-12-20: one click on an off-tanked boss held the card there for the rest of the fight.
  it('a boss you clicked once is let go 10 s after you leave it, back to the raid\'s boss; a short tab away keeps it', () => {
    const st = E._engagedFresh();
    const rows = [npc('Neimon of Air', { raider_count: 40, hp_pct: 55 }), npc('Terlok of Earth', { raider_count: 1, hp_pct: 100 })];
    expect(E.engagedUpdate(st, { rows, at: T0, isBoss, own: { name: 'Terlok of Earth', hp_pct: 100 } }, T0).name).toBe('Terlok of Earth');
    expect(E.engagedUpdate(st, { rows, at: T0, isBoss, own: { name: 'an air phoenix noble', hp_pct: 30 } }, T0 + 4000).name).toBe('Terlok of Earth');
    expect(E.engagedUpdate(st, { rows, at: T0, isBoss, own: { name: 'Terlok of Earth', hp_pct: 99 } }, T0 + 8000).name).toBe('Terlok of Earth');
    expect(E.engagedUpdate(st, { rows, at: T0, isBoss }, T0 + 17_000).name).toBe('Terlok of Earth');   // 9 s off it
    const card = E.engagedUpdate(st, { rows, at: T0, isBoss }, T0 + 19_000);                            // 11 s off it
    expect(card.name).toBe('Neimon of Air');
    expect(card.hp).toBe(55);
  });
  it('a plain named target never takes over from a catalog boss', () => {
    const st = E._engagedFresh();
    E.engagedUpdate(st, { rows: [npc('Neimon of Air')], at: T0, isBoss }, T0);
    const card = E.engagedUpdate(st, { rows: [npc('Neimon of Air'), npc('Brackwyn the Old', { raider_count: 5 })], at: T0, isBoss,
      own: { name: 'Brackwyn the Old', hp_pct: 50 } }, T0 + 1000);
    expect(card.name).toBe('Neimon of Air');
  });
  it('a fight the room filter calls elsewhere is never the pick', () => {
    const st = E._engagedFresh();
    const rows = [npc('Neimon of Air', { raider_count: 12, raiders: ['Corvale'] }), npc('Terlok of Earth', { raider_count: 4, raiders: ['Rethlan'] })];
    const card = E.engagedUpdate(st, { rows, at: T0, isBoss, elsewhere: (r) => r.raiders.includes('Corvale') }, T0);
    expect(card.name).toBe('Terlok of Earth');
  });
});

describe('bug 6: _engagedOwnTarget reads your own target from Zeal', () => {
  const own = new Function(sliceBlock(src, 'const ENGAGED_OWN_FRESH_MS', '  return { name, hp_pct: Number.isFinite(hp) ? hp : null };\n}\n')
    + '\nreturn _engagedOwnTarget;')();
  const zs = (over) => ({ target_name: 'Terlok_of_Earth00', target_type: 1, target_hp_pct: 63, updatedAt: T0, ...over });
  it('cleans the Zeal name and keeps the health', () => {
    expect(own(zs(), T0 + 1000)).toEqual({ name: 'Terlok of Earth', hp_pct: 63 });
    expect(own(zs({ target_name: '#Terlok_of_Earth', target_hp_pct: null }), T0)).toEqual({ name: 'Terlok of Earth', hp_pct: null });
  });
  it('a player or pet target is not yours to pin; an unknown type (older Zeal) is', () => {
    expect(own(zs({ target_type: 0 }), T0)).toBeNull();
    expect(own(zs({ target_type: undefined }), T0)).not.toBeNull();
  });
  it('a dropped pipe (no update for 15 s) gives nothing, so a frozen health never reads as live', () => {
    expect(own(zs(), T0 + 16_000)).toBeNull();
    expect(own(zs({ updatedAt: undefined }), T0)).toBeNull();
  });
});

describe('bug 6: _engagedElsewhere places raiders by trial room', () => {
  const sliceEls = sliceBlock(src, 'function _engagedElsewhere(', '  } catch { return null; }\n}\n');
  // Server y = the pipe's x (the FRAMES note above _mapServerXY): Earth 1500-2000, Air 1230-1500.
  const make = (members, clock) => new Function('_lastRaidPipe', '_encState', mapBlock + '\n' + trialBlock + '\n' + sliceEls + '\nreturn _engagedElsewhere;')(
    { at: T0, members }, new Map(clock ? [['aldenmar|potimeb', clock]] : []));
  const me = { zone: 223, loc: { x: 1700, y: 100, z: 0 } };   // Earth
  const members = [{ name: 'Corvale', loc_x: 1300, loc_y: 100, loc_z: 0 }, { name: 'Rethlan', loc_x: 1800, loc_y: 100, loc_z: 0 }];
  it('a fight with raiders only in another room is elsewhere; one with a raider in yours is not', () => {
    const f = make(members)(me, 223, 'Aldenmar');
    expect(f({ raiders: ['Corvale'] })).toBe(true);
    expect(f({ raiders: ['Corvale', 'Rethlan'] })).toBe(false);
    expect(f({ raiders: ['Nyssara'] })).toBe(false);   // nobody placed: kept
  });
  it('no filter outside zone 223 or from Phase 2 on', () => {
    expect(make(members)(me, 222, 'Aldenmar')).toBeNull();
    expect(make(members, { state: 'running', phase: 2 })(me, 223, 'Aldenmar')).toBeNull();
  });
});

// ── Bug 4: the wall line ─────────────────────────────────────────────────────────────────────────────────────────────
const WHO = 'Aldenmar';
let T, zs;
beforeEach(() => {
  zs = { [WHO]: { zone: 223, loc: { x: 1700, y: 100, z: 0 } } };   // standing in Earth
  T = new Function('_zealState', '_selfTargets', '_encState', '_lastRaidPipe', '_ringSyncOn', '_mapSyncRequest', '_isGuestChar',
    deathBlock + '\n' + mapBlock + '\n' + chatRx + '\n' + trialBlock + '\nreturn { note: _trialsNoteLine, trials: _trials };')(
    zs, new Map(), new Map(), { at: 0, members: [] }, () => false, () => {}, () => false);
});
const slain = (mob, now) => T.note(`${stamp(now)} ${mob} has been slain by Brackwyn!`, WHO, now, true);
const wall = (now) => T.note(`${stamp(now)} Ethereal mists gather at the far wall, causing it fade in and out of focus.`, WHO, now, true);
const doneOf = (id) => { const r = T.trials.get(WHO.toLowerCase()); return !!(r && r.t[id] && r.t[id].done_at); };

describe('bug 4: the wall line credits the right trial', () => {
  it('one trial with a kill in the window is credited', () => {
    slain('a rock shaped assassin', T0);
    wall(T0 + 2000);
    expect(doneOf('earth')).toBe(true);
  });
  it('two rooms inside the window: your own room is credited, not the last kill', () => {
    slain('a rock shaped assassin', T0);
    slain('an air phoenix noble', T0 + 1000);   // last kill, in another room
    wall(T0 + 2000);
    expect(doneOf('earth')).toBe(true);
    expect(doneOf('air')).toBe(false);
  });
  it('two rooms inside the window and you stand in neither: nothing is credited', () => {
    zs[WHO].loc = { x: 800, y: 100, z: 0 };   // Water
    slain('a rock shaped assassin', T0);
    slain('an air phoenix noble', T0 + 1000);
    wall(T0 + 2000);
    expect(doneOf('earth')).toBe(false);
    expect(doneOf('air')).toBe(false);
  });
  it('a kill older than the window is not credited', () => {
    slain('a rock shaped assassin', T0);
    wall(T0 + 20_000);
    expect(doneOf('earth')).toBe(false);
  });
  // Tribunal Flame, 2026-12-20: Zeal reports the kill on time, the slow log reads the wall line 20 s late.
  it('a wall line read late still credits the kill it followed, by the line\'s own stamp', () => {
    slain('a rock shaped assassin', T0);
    T.note(`${stamp(T0 + 1000)} Ethereal mists gather at the far wall, causing it fade in and out of focus.`, WHO, T0 + 20_000, true);
    expect(doneOf('earth')).toBe(true);
  });
  // Flame round two: the wall prints in the same second as the death, and the log stamp has no milliseconds.
  it('a wall line stamped in the same second as a kill timed to the millisecond is still credited when read late', () => {
    for (const ms of [50, 400, 700, 999]) {
      T.trials.clear();
      slain('a rock shaped assassin', T0 + ms);
      T.note(`${stamp(T0)} Ethereal mists gather at the far wall, causing it fade in and out of focus.`, WHO, T0 + 20_000, true);
      expect(doneOf('earth'), `${ms} ms`).toBe(true);
    }
  });
  it('a wall line stamped more than a second before the kill is not that kill\'s', () => {
    slain('a rock shaped assassin', T0 + 3000);
    T.note(`${stamp(T0)} Ethereal mists gather at the far wall, causing it fade in and out of focus.`, WHO, T0 + 23_000, true);
    expect(doneOf('earth')).toBe(false);
  });
});
