// test/time-trials.test.js — the Plane of Time Phase 1 trial sections of the Command Center (the guild lead, 2026-12-17).
//
// Server scripts: potimeb/encounters/Phase1{Earth,Air,Undead,Water,Fire}.lua and potimeb/223077.lua at SecretsOTheP/quests b4b932f.
// Runs the agent's REAL _trialsNoteLine / _trialsRows / _trialsSnapshot / _trialsReset (sliced from the source) and the overlay's
// REAL trialsHtml. The log lines are the plain death text the live tail sees.
// Run: npx vitest run test/time-trials.test.js

import { describe, it, expect, beforeEach } from 'vitest';
import path from 'node:path';
import { readSource, sliceBlock, AGENT_INDEX, ROOT } from './_source-slice.js';

const agentSrc = readSource(AGENT_INDEX);
const deathBlock = sliceBlock(agentSrc, 'const _DEATH_SLAIN_BY_RX', '  return null;\n}\n');
const mapBlock = sliceBlock(agentSrc, 'function _mapServerXY(loc) {', '\n}\n');
const chatRx = sliceBlock(agentSrc, 'const _ENC_PLAYER_CHAT_RX = ', '\n');
const trialBlock = sliceBlock(agentSrc, 'const TRIALS_ZONE_ID', '// ── end Plane of Time trials');

let zeal, selfT, encState, pipe, reqs, T;
beforeEach(() => {
  zeal = {}; selfT = new Map(); encState = new Map();
  // eslint-disable-next-line no-new-func
  pipe = { at: 0, members: [] };
  reqs = [];
  const fakeRequest = (method, query, body, done, endpoint) => { reqs.push({ method, query, body, endpoint }); };   // never answers
  T = new Function('_zealState', '_selfTargets', '_encState', '_lastRaidPipe', '_ringSyncOn', '_mapSyncRequest', '_isGuestChar',
    deathBlock + '\n' + mapBlock + '\n' + chatRx + '\n' + trialBlock
    + '\nreturn { note: _trialsNoteLine, rows: _trialsRows, snap: _trialsSnapshot, reset: _trialsReset, at: _trialIdAtY, trials: _trials, TRIALS,'
    + ' sync: _trialsSync, shared: _trialsSharedFor, tag: _trialTag, markId: _trialMarkId, HOUR: TRIALS_HOUR_MS, heads: _trialsHeadcount,'
    + ' tick: trialsSyncTick };')(zeal, selfT, encState, pipe, () => true, fakeRequest, () => false);
});

const WHO = 'Aldenmar';
const t0 = Date.UTC(2026, 11, 17, 21, 0, 0);
const line = (text) => `[Thu Dec 17 21:00:00 2026] ${text}`;
const slain = (mob, now = t0) => T.note(line(`${mob} has been slain by Brackwyn!`), WHO, now, true);
const row = (id, now = t0) => { const s = T.snap(WHO, now); return s ? s.rows.find(r => r.id === id) : null; };
// The pipe's x is the server's y, so a server y of 900 (Water) is a pipe x of 900.
const standAt = (serverY) => { zeal[WHO] = { zone: 223, loc: { x: serverY, y: 40, z: 496 } }; };

describe('rooms by server y (223077.lua:69-76)', () => {
  it('maps each band, edges included on the low side, and null outside', () => {
    expect([400, 724, 725, 999, 1000, 1229, 1230, 1499, 1500, 1999].map(T.at))
      .toEqual(['fire', 'fire', 'water', 'water', 'undead', 'undead', 'air', 'air', 'earth', 'earth']);
    expect([399, 2000, NaN, null].map(T.at)).toEqual([null, null, null, null]);
  });
  it('reads your room from the pipe x (the swap), not the pipe y', () => {
    zeal[WHO] = { zone: 223, loc: { x: 1100, y: 500, z: 0 } };   // server y 1100 = Undead; reading pipe y 500 would say Fire
    expect(T.snap(WHO, t0).rows.filter(r => r.here).map(r => r.id)).toEqual(['undead']);
  });
  it('has no room outside the zone, and no card without a zone or trial data', () => {
    zeal[WHO] = { zone: 222, loc: { x: 1100, y: 0, z: 0 } };
    expect(T.snap(WHO, t0)).toBeNull();
  });
});

describe('kill counting (names are unique per trial)', () => {
  it('counts each trial\'s mobs and its boss, shadows included', () => {
    standAt(900);
    slain('a flame mephit'); slain('an inferno mephit'); slain('Kazrok of Fire'); slain('Shadow of Kazrok');
    slain('a deepwater triloun'); slain('Anar of Water');
    slain('an undead guardian'); slain('an undead protector'); slain('Rythor of the Undead');
    slain('An Air Phoenix Noble'); slain('Servitor of Xegony');
    slain('a pile of living rubble'); slain('a rock shaped assassin'); slain('Terlok of Earth');
    expect(['fire', 'water', 'undead', 'air', 'earth'].map(id => row(id).kills)).toEqual([4, 2, 3, 2, 3]);
  });
  it('ignores other mobs, other zones and player chat', () => {
    standAt(900);
    slain('a decaying skeleton');
    T.note(line('a flame mephit has been slain by Brackwyn!'), WHO, t0, false);
    expect(T.snap(WHO, t0).rows.every(r => r.kills === 0)).toBe(true);
  });
  it('counts a death that arrives as "died."', () => {
    standAt(900);
    T.note(line('a flame mephit died.'), WHO, t0, true);
    expect(row('fire').kills).toBe(1);
  });
  it('done only when the zone\'s success line follows a trial\'s last kill, never from a count (Water 7 is a floor)', () => {
    const wall = (now) => T.note(line('Ethereal mists gather at the far wall, causing it fade in and out of focus.'), WHO, now, true);
    standAt(900);
    for (let i = 0; i < 7; i++) slain('a deepwater triloun', t0 + i);
    expect(row('water').done).toBeNull();   // 7/7 with an add still up was the 2026-12-17 attempt-2 bug
    slain('a deepwater triloun', t0 + 100);
    wall(t0 + 1100);
    expect(row('water', t0 + 1200)).toMatchObject({ done: true, kills: 8, need_min: true });
    slain('a flame mephit', t0 + 2000);
    wall(t0 + 2000 + 16000);   // too long after the last kill: not credited to anyone
    expect(row('fire', t0 + 20000).done).toBeNull();
    for (let i = 0; i < 30; i++) slain('a rock shaped assassin', t0 + 30000);
    wall(t0 + 31000);
    expect(row('earth', t0 + 32000).done).toBe(true);
    expect(row('earth', t0 + 32000).need).toBeNull();
  });
  it('the wall message counts trials done, capped at 5, and not a pasted emote', () => {
    standAt(900);
    const wall = 'Ethereal mists gather at the far wall, causing it fade in and out of focus.';
    T.note(line(wall), WHO, t0, true);
    T.note(line(wall), WHO, t0, true);
    T.note(line(`Brackwyn says, '${wall}'`), WHO, t0, true);
    expect(T.snap(WHO, t0).done).toBe(2);
    for (let i = 0; i < 9; i++) T.note(line(wall), WHO, t0, true);
    expect(T.snap(WHO, t0).done).toBe(5);
  });
});

describe('next text follows the script thresholds', () => {
  it('fire wakes at 9, undead waves at 3, 7 and 11, air at noble 4, earth at assassin 6', () => {
    standAt(900);
    expect(row('fire').next).toBe('Kazrok wakes at 9 kills');
    for (let i = 0; i < 9; i++) slain('a flame mephit');
    expect(row('fire').next).toBe('Adds at Kazrok 75, 50 and 25%');
    expect(row('undead').next).toBe('Wave 2 at 3 kills');
    for (let i = 0; i < 3; i++) slain('an undead guardian');
    expect(row('undead').next).toBe('Wave 3 at 7 kills');
    for (let i = 0; i < 4; i++) slain('an undead guardian');
    expect(row('undead').next).toBe('Rythor and protectors open at 11');
    expect(row('air').next).toBe('Neimon spawns at noble 4');
    for (let i = 0; i < 4; i++) slain('An Air Phoenix Noble');
    expect(row('air').next).toBe('Neimon and the servitors are open');
    for (let i = 0; i < 5; i++) slain('a rock shaped assassin');
    expect(row('earth').next).toBe('Terlok wakes at assassin 6 (5/6)');
    slain('a rock shaped assassin');
    expect(row('earth').next).toBe('Terlok is up: kill every spawn');
  });
  it('water has adds at 90 and 45, an enrage at 20 and no third add (Phase1Water.lua:94-107)', () => {
    standAt(900);
    expect(row('water').next).toBe('Adds at Anar 90% and 45%; enrages at 20%');
  });
});

describe('boss health comes from your own target, unknown is null', () => {
  it('null with no target; a number from the matching boss; stale reads drop out', () => {
    standAt(900);
    expect(row('fire').boss).toEqual({ name: 'Kazrok of Fire', hp_pct: null });
    selfT.set(WHO.toLowerCase(), new Map([['n:kazrok of fire', { name: 'Kazrok of Fire', spawn_id: 7, hp_pct: 62.4, seen_at: t0 - 5000 }]]));
    expect(row('fire').boss.hp_pct).toBe(62);
    expect(row('water').boss.hp_pct).toBeNull();
    expect(row('fire', t0 + 120000).boss.hp_pct).toBeNull();
  });
  it('a Shadow boss target counts as the boss, and a null hp stays null (not 0)', () => {
    standAt(900);
    selfT.set(WHO.toLowerCase(), new Map([['n:shadow of anar', { name: 'Shadow of Anar', spawn_id: null, hp_pct: null, seen_at: t0 }]]));
    expect(row('water').boss.hp_pct).toBeNull();
    selfT.set(WHO.toLowerCase(), new Map([['n:shadow of anar', { name: 'Shadow of Anar', spawn_id: null, hp_pct: 0, seen_at: t0 }]]));
    expect(row('water').boss.hp_pct).toBe(0);
  });
});

describe('lifetime, reset', () => {
  it('keeps data for 2 h after leaving the zone, then clears', () => {
    standAt(900); slain('a flame mephit');
    zeal[WHO] = { zone: 202, loc: { x: 0, y: 0, z: 0 } };
    expect(T.snap(WHO, t0 + 3600e3)).not.toBeNull();
    expect(T.snap(WHO, t0 + 3600e3).rows.every(r => !r.here)).toBe(true);
    expect(T.snap(WHO, t0 + 2 * 3600e3 + 1)).toBeNull();
  });
  it('clears when the attempt clock reports over after the last activity, not before it', () => {
    standAt(900); slain('a flame mephit');
    encState.set(WHO.toLowerCase() + '|potimeb', { state: 'over', endedAt: t0 - 1000 });
    expect(row('fire').kills).toBe(1);   // the clock ended before this kill: a new attempt
    encState.set(WHO.toLowerCase() + '|potimeb', { state: 'over', endedAt: t0 + 1000 });
    expect(T.snap(WHO, t0 + 2000).rows.every(r => r.kills === 0)).toBe(true);
  });
  it('reset forgets one trial only; no id forgets all; the wall count stays', () => {
    standAt(900);
    slain('a flame mephit'); slain('a deepwater triloun');
    T.note(line('Ethereal mists gather at the far wall, causing it fade in and out of focus.'), WHO, t0, true);
    T.reset('fire');
    expect(row('fire').kills).toBe(0);
    expect(row('water').kills).toBe(1);
    T.reset(null);
    expect(row('water').kills).toBe(0);
    expect(T.snap(WHO, t0).done).toBe(1);
  });
  it('rows keep a fixed shape and order', () => {
    standAt(900);
    const s = T.snap(WHO, t0);
    expect(s.rows.map(r => r.id)).toEqual(['earth', 'air', 'undead', 'water', 'fire']);
    expect(Object.keys(s.rows[0]).sort()).toEqual(['boss', 'cap', 'done', 'here', 'id', 'kills', 'label', 'mimics', 'need', 'need_min', 'next', 'own_done', 'own_hp', 'players']);
    expect(s.of).toBe(5);
  });
});

// ── the overlay ──────────────────────────────────────────────────────────────────────────────────────────────────
const cmd = readSource(path.join(ROOT, 'apps', 'mimic', 'command.html'));
const uiBlock = sliceBlock(cmd, '  var _expandedSections = {};', "    return h + '</div>';\n  }");
function makeUi(collapsed = {}, expanded = {}, armed = null) {
  // eslint-disable-next-line no-new-func
  return new Function('esc', '_collapsedSections', 'visArmed', 'localStorage', uiBlock + '\nreturn { html: trialsHtml, toggle: _trialToggle, open: _trialOpen, collapsed: _collapsedSections, expanded: _expandedSections };')(
    (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]),
    collapsed, (k) => k === armed, { getItem: (k) => (k === 'wp_cmd_expanded' ? JSON.stringify(expanded) : null), setItem: () => {} });
}
function state(hereId) {
  standAt(hereId === 'fire' ? 500 : 900);
  const s = T.snap(WHO, t0);
  return s;
}
const heads = (html) => [...html.matchAll(/data-trial-toggle="(\w+)"/g)].map(m => m[1]);

describe('trialsHtml', () => {
  it('draws nothing without state', () => {
    const ui = makeUi();
    expect(ui.html(null, t0)).toBe('');
    expect(ui.html({ rows: [] }, t0)).toBe('');
  });
  it('is byte-stable for the same input', () => {
    const ui = makeUi(); const s = state('water');
    expect(ui.html(s, t0)).toBe(ui.html(JSON.parse(JSON.stringify(s)), t0));
  });
  it('puts your room first, then Earth, Air, Undead, Water, Fire; the header says n/5 done', () => {
    const ui = makeUi(); const s = state('water');
    const h = ui.html(s, t0);
    expect(heads(h)).toEqual(['water', 'earth', 'air', 'undead', 'fire']);
    expect(h).toContain('Time trials · 0/5 done');
    expect(heads(ui.html(state('fire'), t0))[0]).toBe('fire');
    standAt(10);   // in the zone, in no room
    expect(heads(ui.html(T.snap(WHO, t0), t0))).toEqual(['earth', 'air', 'undead', 'water', 'fire']);
  });
  it('opens your room and folds the rest; a collapsed here room folds; an expanded other room opens', () => {
    const s = state('water');
    let h = makeUi().html(s, t0);
    expect(h.match(/data-trial-reset=/g).length).toBe(1);
    expect(h).toContain('data-trial-reset="water"');
    expect(h).not.toContain('you are here');   // an open room draws its body, not the folded note
    h = makeUi({ 'trial-water': true }).html(s, t0);
    expect(h).not.toContain('data-trial-reset=');
    expect(h).toContain('· you are here');
    h = makeUi({}, { 'trial-fire': true }).html(s, t0);
    expect(h).toContain('data-trial-reset="fire"');
    expect(h).toContain('data-trial-reset="water"');
  });
  it('a folded row is one line: "no Mimic there yet", or the count once seen', () => {
    standAt(900);
    slain('a flame mephit'); slain('a flame mephit');
    const h = makeUi().html(T.snap(WHO, t0), t0);
    expect(h).toContain('· no Mimic there yet');
    expect(h).toContain('· 2/16');
  });
  it('toggling flips the right store: here uses collapsed, others use expanded', () => {
    const ui = makeUi();
    expect(ui.open('water', true)).toBe(true);
    ui.toggle('water', true);
    expect(ui.collapsed['trial-water']).toBe(true);
    expect(ui.open('water', true)).toBe(false);
    expect(ui.open('fire', false)).toBe(false);
    ui.toggle('fire', false);
    expect(ui.expanded['trial-fire']).toBe(true);
    expect(ui.open('fire', false)).toBe(true);
    ui.toggle('fire', false);
    expect(ui.open('fire', false)).toBe(false);
  });
  it('boss health reads "?" when unknown, the number when known; the reset arms on the first press', () => {
    const s = state('water');
    expect(makeUi().html(s, t0)).toContain('Anar of Water · ?');
    selfT.set(WHO.toLowerCase(), new Map([['n:anar of water', { name: 'Anar of Water', spawn_id: 1, hp_pct: 44, seen_at: t0 }]]));
    expect(makeUi().html(T.snap(WHO, t0), t0)).toContain('Anar of Water · 44%');
    expect(makeUi({}, {}, 'trial-reset-water').html(s, t0)).toContain('press again to reset');
    expect(makeUi().html(s, t0)).toContain('↺ reset');
  });
  it('every clickable carries the hover handshake, and no text is under 11px', () => {
    const h = makeUi({}, { 'trial-fire': true }).html(state('water'), t0);
    for (const m of h.matchAll(/<[^>]*role="button"[^>]*>/g)) expect(m[0]).toContain('data-wp-interact');
    expect(cmd.match(/\.tr-card[^{]*\{[^}]*font-size:(\d+)px/g).every(r => Number(r.match(/(\d+)px/)[1]) >= 11)).toBe(true);
  });
});

describe('shared across the raid (ring-marks zone potimeb)', () => {
  const mk = (idx, who, tag, ago = 0, xy = false) => ({ id: T.markId(idx, who), tag, seen_at: t0 - ago, by: who, ...(xy ? { x: 40, y: 1700 } : {}) });
  it('a mark id carries its trial and stays inside the store\'s int4 range; the tag fits the 32-character cap', () => {
    expect(Math.floor(T.markId(4, 'Brackwyn') / 1e6) - 1).toBe(4);
    expect(T.markId(4, 'Brackwyn')).toBeLessThan(2147483647);
    expect(T.markId(0, 'Brackwyn')).not.toBe(T.markId(0, 'Corvale'));
    const tag = T.tag({ kills: 16, assassins: 12 }, 100, 5, t0);
    expect(tag.length).toBeLessThanOrEqual(32);
    expect(tag).toBe('k16 a12 b100 w5 z' + Math.floor(t0 / 1000).toString(36));
  });
  it('takes the highest count per trial, the newest boss health, the most walls and the earliest arrival; stale reports drop out', () => {
    T.sync.marks = [mk(0, 'Brackwyn', 'k5 a3 b80 z' + Math.floor((t0 - 600000) / 1000), 30000, true),
      mk(0, 'Corvale', 'k7 a4 b64 w2', 1000, true), mk(1, 'Rethlan', 'k2', 11 * 60 * 1000)];
    const s = T.shared(t0);
    expect(s.rows.earth).toMatchObject({ kills: 7, assassins: 4, hp: 64, mimics: 2 });
    expect(s.rows.air).toBeUndefined();   // older than ten minutes
    expect(s.wall).toBe(2);
    expect(s.zoneAt).toBe(Math.floor((t0 - 600000) / 1000) * 1000);
  });
  it('the raid lifts your own count; your own target\'s health wins; another room shows its count, boss and Mimics folded', () => {
    standAt(900);
    slain('a pile of living rubble');
    T.sync.marks = [mk(0, 'Corvale', 'k7 a4 b64', 1000, true)];
    const r = row('earth');
    expect(r).toMatchObject({ kills: 7, mimics: 2 - 1, own_hp: null });
    expect(r.boss.hp_pct).toBe(64);
    expect(r.next).toBe('Terlok wakes at assassin 6 (4/6)');
    const h = makeUi().html(T.snap(WHO, t0), t0);
    expect(h).toContain('· 7 kills · Terlok 64% · 1 Mimic here');
  });
  it('the clock counts the hour from the earliest arrival, restarts for a new attempt, and takes the server deadline when known', () => {
    standAt(900);
    T.snap(WHO, t0 - 60000);   // arrived a minute ago
    const s = T.snap(WHO, t0);
    expect(s.ends_at).toBe(t0 - 60000 + T.HOUR);
    expect(makeUi().html(s, t0)).toContain('≈' + Math.floor((T.HOUR - 60000) / 60000) + ':');
    // past the hour a return to Time B is a new attempt: the hour starts again (attempt 2 showed no timer, 2026-12-17)
    const later = t0 - 60000 + T.HOUR + 1;
    expect(T.snap(WHO, later).ends_at).toBe(later + T.HOUR);
    // the server's own deadline (the thirty-minute warning) beats the estimate
    encState.set(WHO.toLowerCase() + '|potimeb', { state: 'running', deadlineAt: later + 1800000 });
    expect(T.snap(WHO, later + 1000)).toMatchObject({ ends_at: later + 1800000, ends_exact: true });
  });
  // Tribunal Flame, 2026-12-20: a raider who arrived after the hourglass lines saw "≈59 left" on the Phase 3 card.
  it('past Phase 1 with no deadline read yet, the arrival hour is not shown', () => {
    standAt(900);
    T.snap(WHO, t0 - 60000);
    expect(T.snap(WHO, t0).ends_at).toBe(t0 - 60000 + T.HOUR);
    encState.set(WHO.toLowerCase() + '|potimeb', { state: 'running', deadlineAt: null, phase: 3 });
    expect(T.snap(WHO, t0 + 1000).ends_at).toBeNull();
  });
});

describe('players per room (cap 18: 223077.lua:78; the dial refuses a full room: potimea/219053.lua:199)', () => {
  // A raid list member's loc is the PIPE frame: pipe x = server y. Members in another zone carry no loc.
  const member = (name, serverY, serverX = 40) => ({ name, loc_x: serverY, loc_y: serverX, loc_z: 0 });
  it('counts raid members by room from the Zeal raid list, skipping the graveyard, the lobby and other zones', () => {
    pipe.at = t0 - 1000;
    pipe.members = [member('A', 500), member('B', 600), member('C', 1700), member('D', -141, 851), { name: 'E', loc_x: null, loc_y: null },
      member('F', 900, 1200), member('G', 900, -600)];   // F, G: a Water y but outside the controller's x box (-500..1000)
    expect(T.heads(t0)).toEqual({ earth: 1, air: 0, undead: 0, water: 0, fire: 2 });
    pipe.at = t0 - 60000;   // a stale raid list counts nothing
    expect(T.heads(t0)).toBeNull();
  });
  it('in Time B the rows carry this Mimic\'s own count; at the dials (Time A) they carry the raid\'s newest one', () => {
    pipe.at = t0; pipe.members = Array.from({ length: 18 }, (_, i) => member('P' + i, 900));
    standAt(500);
    expect(T.snap(WHO, t0).rows.find(r => r.id === 'water')).toMatchObject({ players: 18, cap: 18 });
    zeal[WHO] = { zone: 219, loc: { x: 0, y: 0, z: 0 } };
    T.sync.marks = [{ id: T.markId(3, 'Corvale'), tag: 'k0 p17', seen_at: t0 - 50000 }, { id: T.markId(3, 'Rethlan'), tag: 'k0 p12', seen_at: t0 - 5000 },
      { id: T.markId(4, 'Corvale'), tag: 'k3 p9', seen_at: t0 - 120000 }];
    const s = T.snap(WHO, t0);
    expect(s.time_a).toBe(true);
    expect(s.rows.find(r => r.id === 'water').players).toBe(12);   // the newest report, not the highest (people leave)
    expect(s.rows.find(r => r.id === 'fire').players).toBeNull();   // older than 90 s: unknown, never 0
  });
  it('the header chip reads n/18, orange two short of full and red when full', () => {
    const base = { done: 0, of: 5, rows: [] };
    const r = (id, players, here = false) => ({ id, label: id, here, kills: 0, need: 9, next: '', boss: { name: 'Boss', hp_pct: null }, done: null, mimics: 0, players, cap: 18 });
    const h = makeUi().html({ ...base, rows: [r('fire', 18, true), r('water', 16), r('air', 3), r('earth', null)] }, t0);
    expect(h).toContain('<span class="tr-cap full"');
    expect(h).toContain('>18/18</span>');
    expect(h).toContain('<span class="tr-cap near"');
    expect(h).toContain('>3/18</span>');
    expect((h.match(/tr-cap/g) || []).length).toBe(3);   // no chip without a count
  });
});

describe('sharing: who sends what', () => {
  it('in Time B with a fresh raid list it pulls, then posts all five rooms with their counts; at the dials (Time A) it only pulls', () => {
    pipe.at = t0; pipe.members = [{ name: 'A', loc_x: 900, loc_y: 40, loc_z: 0 }];
    zeal[WHO] = { zone: 223, loc: { x: 900, y: 40, z: 0 }, updatedAt: t0 };
    T.tick(t0);
    expect(reqs.map(r => r.method)).toEqual(['GET', 'POST']);
    expect(reqs[0].query).toBe('?zone=potimeb');
    const marks = reqs[1].body.marks;
    expect(marks).toHaveLength(5);
    expect(marks.find(m => Math.floor(m.id / 1e6) - 1 === 3).tag).toMatch(/\bp1\b/);   // Water: one player
    slain('a flame mephit');   // a counted kill: without the Time A guard this would be posted from the dials
    reqs.length = 0;
    T.sync.pulledAt = 0; T.sync.postAt = 0; T.sync.flying = false; T.sync.pulling = false;
    zeal[WHO] = { zone: 219, loc: { x: 0, y: 0, z: 0 }, updatedAt: t0 };
    T.tick(t0 + 20000);
    expect(reqs.map(r => r.method)).toEqual(['GET']);
  });
});

describe('shared tags across versions', () => {
  it('reads the raid\'s done flag and the arrival in base 36 (4.1.39) or decimal (4.1.37-38), and ignores an arrival from a past hour', () => {
    const z36 = Math.floor((t0 - 300000) / 1000).toString(36), z10 = String(Math.floor((t0 - 600000) / 1000));
    const old = Math.floor((t0 - T.HOUR - 60000) / 1000).toString(36);
    T.sync.marks = [{ id: T.markId(3, 'Corvale'), tag: 'k8 d z' + z36, seen_at: t0 - 1000 },
      { id: T.markId(4, 'Rethlan'), tag: 'k3 z' + z10, seen_at: t0 - 1000 },
      { id: T.markId(0, 'Brackwyn'), tag: 'k1 z' + old, seen_at: t0 - 1000 }];
    const s = T.shared(t0);
    expect(s.rows.water.done).toBe(true);
    expect(s.rows.fire.done).toBeUndefined();
    expect(s.zoneAt).toBe(Math.floor((t0 - 600000) / 1000) * 1000);   // the earliest of this hour; the past hour's is dropped
    standAt(500);
    expect(row('water')).toMatchObject({ done: true, own_done: false });
    T.sync.marks = [{ id: T.markId(3, 'Corvale'), tag: 'k8 d z' + z36, seen_at: t0 - 1000 }];   // base 36 alone
    expect(T.shared(t0).zoneAt).toBe(Math.floor((t0 - 300000) / 1000) * 1000);
  });
});

describe('Phase 2: three lanes, caps 36 / 18 / 36 (223077.lua:73-78)', () => {
  const member = (name, serverY, serverX = 40) => ({ name, loc_x: serverY, loc_y: serverX, loc_z: 0 });
  const wallLine = (now) => T.note(line('Ethereal mists gather at the far wall, causing it fade in and out of focus.'), WHO, now, true);
  it('after five trials the card is the three lanes, counted from the raid list, with their own caps', () => {
    standAt(1700);
    for (let i = 0; i < 5; i++) wallLine(t0 + i);
    pipe.at = t0; pipe.members = [member('A', 1300), member('B', 1800), member('C', 1100), ...Array.from({ length: 22 }, (_, i) => member('F' + i, 600))];
    const s = T.snap(WHO, t0);
    expect(s.phase).toBe(2);
    expect(s.lanes).toEqual([
      { id: 'earthair', label: 'Earth + Air', cap: 36, here: true, players: 2 },
      { id: 'undead', label: 'Undead', cap: 18, here: false, players: 1 },
      { id: 'waterfire', label: 'Water + Fire', cap: 36, here: false, players: 22 },
    ]);
    const h = makeUi().html(s, t0);
    expect(h).toContain('Phase 2 lanes');
    expect(h).toContain('>22/36</span>');   // the 22 in water + fire is not "full" against 36
    expect(h).not.toContain('tr-cap full');
    expect(h).not.toContain('data-trial-toggle');   // the five rooms are gone
  });
  it('the attempt clock\'s phase wins, and the raid\'s lane counts reach a Mimic at the dials', () => {
    zeal[WHO] = { zone: 219, loc: { x: 0, y: 0, z: 0 } };
    encState.set(WHO.toLowerCase() + '|potimeb', { state: 'running', phase: 2, deadlineAt: null });
    T.sync.marks = [{ id: T.markId(5, 'Corvale'), tag: 'p30', seen_at: t0 - 5000 }, { id: T.markId(7, 'Corvale'), tag: 'p36', seen_at: t0 - 5000 }];
    const s = T.snap(WHO, t0);
    expect(s.lanes.map(l => l.players)).toEqual([30, null, 36]);
    expect(makeUi().html(s, t0)).toContain('tr-cap full');
    encState.set(WHO.toLowerCase() + '|potimeb', { state: 'running', phase: 3, deadlineAt: null });
    expect(makeUi().html(T.snap(WHO, t0), t0)).toContain('⚔ Phase 3 · wave 1/9');   // Phase 3 has its own view since 4.1.43
    encState.set(WHO.toLowerCase() + '|potimeb', { state: 'running', phase: 5, deadlineAt: null });
    expect(makeUi().html(T.snap(WHO, t0), t0)).toContain('Plane of Time · phase 5');
  });
});

describe('Phase 2 posts only the lanes', () => {
  it('three lane marks and no room marks, so the zone stays under the store\'s 200-mark cap', () => {
    const wall = (now) => T.note(line('Ethereal mists gather at the far wall, causing it fade in and out of focus.'), WHO, now, true);
    zeal[WHO] = { zone: 223, loc: { x: 1700, y: 40, z: 0 }, updatedAt: t0 };
    slain('a flame mephit');
    for (let i = 0; i < 5; i++) wall(t0 + i);
    pipe.at = t0; pipe.members = [{ name: 'A', loc_x: 1700, loc_y: 40, loc_z: 0 }];
    T.tick(t0);
    const post = reqs.find(r => r.method === 'POST');
    expect(post.body.marks.map(m => Math.floor(m.id / 1e6) - 1)).toEqual([5, 6, 7]);
    expect(post.body.marks.map(m => m.tag)).toEqual(['p1', 'p0', 'p0']);
  });
});

// 2026-12-17 raid log, replayed (docs/raid-notes 2026-12-17 debrief): six wall lines, five of them attempt 2's. Undead's wall at
// 22:46:30 came 5 s after a Fire kill this client saw, so it ticked Fire at 14/16; Fire's own wall at 22:48:11 then found Fire
// done and ticked nothing. Earth's wall at 22:17:47 had no kill in range, so Earth was never ticked.
describe('a wall line credited to the wrong room is taken back (finding: Earth\'s missing check)', () => {
  const WALL = 'Ethereal mists gather at the far wall, causing it fade in and out of focus.';
  const SPEECH2 = "Solusek Ro says, 'This is absurd, why are we wasting our time and energy on this!?  Direct action is needed, now!'";
  const wall = (now) => T.note(line(WALL), WHO, now, true);
  it('a kill in a ticked room more than 15 s later drops the tick, and the room\'s own wall line ticks it again', () => {
    standAt(600);
    for (let i = 0; i < 14; i++) slain('an inferno mephit', t0 + i * 1000);
    wall(t0 + 18000);                                  // another room's wall, 5 s after the 14th kill
    expect(row('fire', t0 + 18500).done).toBe(true);   // the only candidate: credited, wrongly
    slain('a flame mephit', t0 + 69000);              // 51 s later: Fire was not done
    expect(row('fire', t0 + 69500).done).toBeNull();
    slain('a flame mephit', t0 + 119000);
    wall(t0 + 119000);                                 // Fire's own wall, same second as its 16th kill
    expect(row('fire', t0 + 119500)).toMatchObject({ done: true, kills: 16 });
  });
  it('the clearing kill read just after the wall line does not drop the tick', () => {
    standAt(600);
    slain('an inferno mephit', t0);
    wall(t0 + 1000);
    slain('an inferno mephit', t0 + 3000);   // a second body of the last pull, inside the match window
    expect(row('fire', t0 + 4000).done).toBe(true);
  });
  it('the Phase 2 speech ticks all five trials, rooms nobody saw clear included', () => {
    standAt(600);
    slain('an inferno mephit', t0);
    wall(t0 + 1000);
    T.note(line(SPEECH2), WHO, t0 + 60000, true);
    const s = T.snap(WHO, t0 + 61000);
    expect(s.rows.map(r => r.done)).toEqual([true, true, true, true, true]);
    expect(s.done).toBe(5);
  });
  it('a player pasting the speech into chat ticks nothing', () => {
    standAt(600);
    T.note(line("Brackwyn tells the raid, 'This is absurd, why are we wasting our time and energy on this!?'"), WHO, t0, true);
    const s = T.snap(WHO, t0 + 1000);
    expect(s ? s.rows.filter(r => r.done).length : 0).toBe(0);
  });
});

// 2026-12-17: the card read "5/5 DONE · ≈6:29 LEFT" at 22:48:15 and counted Phase 1's hour down into Phase 2 until the 22:54:36
// warning, though `... You have one additional hour.` had printed at 22:48:53.
describe('Phase 2 leaves the Phase 1 countdown (finding: countdown left running)', () => {
  it('from the speech, the Phase 1 estimate stops; Phase 2 shows that estimate plus one hour until a warning makes it exact', () => {
    standAt(600);
    T.snap(WHO, t0 - 60000);                                   // arrived a minute ago
    const p1End = t0 - 60000 + T.HOUR;
    expect(T.snap(WHO, t0).ends_at).toBe(p1End);
    // the clock started on the speech: Phase 2 pending, no deadline read yet
    encState.set(WHO.toLowerCase() + '|potimeb', { state: 'running', deadlineAt: null, phase: null, pendingPhase: 2 });
    T.note(line("Solusek Ro says, 'This is absurd, why are we wasting our time and energy on this!?  Direct action is needed, now!'"), WHO, t0 + 500, true);
    expect(T.snap(WHO, t0 + 1000)).toMatchObject({ phase: 2, ends_at: p1End + 3600e3, ends_exact: false });
    // the extension line commits Phase 2; still no deadline
    encState.set(WHO.toLowerCase() + '|potimeb', { state: 'running', deadlineAt: null, phase: 2, pendingPhase: null });
    const late = t0 - 60000 + T.HOUR + 1000;                   // the arrival is past its hour now: the kept estimate holds
    expect(T.snap(WHO, late)).toMatchObject({ ends_at: p1End + 3600e3, ends_exact: false });
    // the next hourglass warning is exact
    encState.set(WHO.toLowerCase() + '|potimeb', { state: 'running', deadlineAt: late + 3540e3, phase: 2 });
    expect(T.snap(WHO, late + 1000)).toMatchObject({ ends_at: late + 3540e3, ends_exact: true });
  });
  it('Phase 3 with no deadline read still shows none', () => {
    standAt(600);
    T.snap(WHO, t0 - 60000);
    encState.set(WHO.toLowerCase() + '|potimeb', { state: 'running', deadlineAt: null, phase: null, pendingPhase: 3 });
    expect(T.snap(WHO, t0 + 1000).ends_at).toBeNull();
  });
});
