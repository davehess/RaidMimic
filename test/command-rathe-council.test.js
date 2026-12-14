// test/command-rathe-council.test.js — the Command Center's Rathe Council card (the guild lead, 2026-11-20).
// Runs the agent's real councilNote / councilSlain / councilSweep / councilCard and the overlay's real councilHtml.
// Rules guarded: tracked by spawn id (same names), latest sample wins, unknown HP is "?" never 0, the 420 s window rolls
// from the OLDEST death, a dead id is removed when its countdown ends, critical-low needs the others' median.
// Run: npx vitest run test/command-rathe-council.test.js

import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { readSource, ROOT, sliceBlock, evalBlock, stripJs } from './_source-slice.js';

const agent = readSource(path.join(ROOT, 'packages', 'wolfpack-logsync', 'index.js'));
const lib = evalBlock(
  sliceBlock(agent, 'const COUNCIL_ZONE_ID = 222;', '    low, rows,\n  };\n}\n'),
  ['COUNCIL_RESPAWN_S', 'COUNCIL_LOW_HP', 'COUNCIL_SIZE', '_council', '_isCouncilName', 'councilNote', 'councilSlain', 'councilSweep', 'councilCard', 'gintoSlain', 'COUNCIL_WEAKEN_MS', 'councilReset']);
const { COUNCIL_RESPAWN_S, _isCouncilName, councilNote, councilSlain, councilSweep, councilCard, gintoSlain, COUNCIL_WEAKEN_MS, councilReset } = lib;

const cmd = readSource(path.join(ROOT, 'apps', 'mimic', 'command.html'));
const body = sliceBlock(cmd, '  function councilHtml(c, nowMs){', "    return h + '</div>';\n  }");
// eslint-disable-next-line no-new-func
const render = new Function('secToggle', '_isCollapsed', body + '\nreturn councilHtml;')((k, label, n) => label + '|' + n, () => false);

const T0 = 1_000_000_000_000;
const fresh = () => ({ mobs: new Map(), lastSlainAt: 0 });
const see = (st, id, hp, at, extra = {}) => councilNote(st, { id, hp, at, src: 'ext', ...extra }, at);
// A death: read at 0, then the slain line (a 0 alone is not a death since 2026-12-06).
const die = (st, id, at) => { see(st, id, 0, at); councilSlain(st, at); };

describe('councilNote', () => {
  it('keys by spawn id: same name, separate rows; latest sample wins', () => {
    const st = fresh();
    see(st, 4401, 80, T0); see(st, 4402, 60, T0); see(st, 4401, 55, T0 + 2000); see(st, 4401, 70, T0 + 1000);
    expect(st.mobs.size).toBe(2);
    expect(st.mobs.get(4401).hp).toBe(55);
  });
  it('keeps HP unknown (null, not 0) until a sample carries one', () => {
    const st = fresh();
    see(st, 4401, null, T0);
    expect(councilCard(st, T0).rows[0].hp).toBeNull();
  });
  it('a fresh local sample is not overwritten by the bot aggregate', () => {
    const st = fresh();
    councilNote(st, { id: 4401, hp: 30, at: T0, src: 'local' }, T0);
    councilNote(st, { id: 4401, hp: 90, at: T0 + 3000, src: 'ext' }, T0 + 3000);
    expect(st.mobs.get(4401).hp).toBe(30);
    councilNote(st, { id: 4401, hp: 90, at: T0 + 20000, src: 'ext' }, T0 + 20000);
    expect(st.mobs.get(4401).hp).toBe(90);
  });
  it('root and slow keep the later end', () => {
    const st = fresh();
    see(st, 4401, 50, T0, { root_end: T0 + 40000, slow_end: T0 + 60000 });
    see(st, 4401, 50, T0 + 1000, { root_end: T0 + 30000, slow_end: T0 + 90000 });
    const r = councilCard(st, T0 + 2000).rows[0];
    expect(r.root_end).toBe(T0 + 40000);
    expect(r.slow_end).toBe(T0 + 90000);
  });
  // The guild lead, 2026-12-06, mid-raid, of a councilman held at 7% that the card called dead: "its not". Same-name
  // councilmen let a retarget pin a 0 on the wrong spawn id, so a 0 alone only makes the id the slain line's first suspect.
  it('an HP of 0 alone is not a death; with the slain line it is, and it beats a lower-looking live id', () => {
    const st = fresh();
    see(st, 4401, 7, T0); see(st, 4401, 0, T0 + 1000);
    expect(st.mobs.get(4401).dead_at).toBeNull();
    expect(councilCard(st, T0 + 1000).down).toBe(0);
    const st2 = fresh();
    see(st2, 4401, 3, T0); see(st2, 4402, 12, T0); see(st2, 4402, 0, T0 + 1000);
    councilSlain(st2, T0 + 1500);
    expect(st2.mobs.get(4402).dead_at).toBe(T0 + 1500);   // the 0 reading, not the 3% one
    expect(st2.mobs.get(4401).dead_at).toBeNull();
  });
});

describe('deaths and the rolling window', () => {
  it('a slain line goes to the lowest-HP live id that was low enough; none low enough credits nobody', () => {
    const st = fresh();
    see(st, 4401, 60, T0); see(st, 4402, 12, T0); see(st, 4403, 20, T0);
    expect(councilSlain(st, T0 + 5000)).toBe(true);
    expect(st.mobs.get(4402).dead_at).toBe(T0 + 5000);
    expect(councilSlain(st, T0 + 9000)).toBe(true);   // 4403 at 20 is the next lowest and under the cap
    const st2 = fresh(); see(st2, 4401, 60, T0);
    expect(councilSlain(st2, T0 + 5000)).toBe(false);
  });
  it('the same slain line printed twice within the dedup window counts once', () => {
    const st = fresh();
    see(st, 4401, 5, T0); see(st, 4402, 6, T0);
    councilSlain(st, T0 + 1000);
    expect(councilSlain(st, T0 + 1300)).toBe(false);
    expect([...st.mobs.values()].filter(m => m.dead_at != null).length).toBe(1);
  });
  // The guild lead, 2026-12-06, mid-raid: "these are not dead, they show as dead in command center". The raid holds councilmen
  // low until all twelve can die together, so an id last seen nearly dead and then unseen is NOT a death.
  it('an id last seen nearly dead and then gone is not called dead (the raid holds them low)', () => {
    const st = fresh();
    see(st, 4401, 4, T0);
    councilSweep(st, T0 + 8000);
    councilSweep(st, T0 + 120_000);
    expect(st.mobs.get(4401).dead_at).toBeNull();
    expect(councilCard(st, T0 + 120_000).down).toBe(0);
  });
  it('a "dead" id our own Zeal reads alive again is revived; a lagging raid echo is not enough', () => {
    const st = fresh();
    see(st, 4401, 10, T0); see(st, 4402, 12, T0);
    councilSlain(st, T0 + 1000);                       // credited to 4401, but it was 4402 (or nobody) that died
    expect(st.mobs.get(4401).dead_at).toBe(T0 + 1000);
    councilNote(st, { id: 4401, hp: 9, at: T0 + 1500, src: 'local' }, T0 + 1500);
    expect(st.mobs.get(4401).dead_at).toBe(T0 + 1000); // inside 2 s: could be the death's own last frame
    see(st, 4401, 9, T0 + 10_000);                     // the raid's row inside 15 s: could be a lagging echo of the kill
    expect(st.mobs.get(4401).dead_at).toBe(T0 + 1000);
    councilNote(st, { id: 4401, hp: 9, at: T0 + 4000, src: 'local' }, T0 + 4000);
    expect(st.mobs.get(4401).dead_at).toBeNull();
    expect(st.mobs.get(4401).hp).toBe(9);
    expect(councilCard(st, T0 + 4000).down).toBe(0);
  });
  // The guild lead, 2026-12-06: "STILL SHOWING DEAD ITS NOT" — a held-low councilman (under the 25% kill cap) wrongly
  // credited with a slain line; the raid's rows kept listing it, but an HP cap on revival left it dead.
  it('the raid still listing a held-low "dead" id 15 s later revives it, at any HP', () => {
    const st = fresh();
    see(st, 4401, 6, T0); see(st, 4402, 8, T0);
    councilSlain(st, T0 + 1000);                        // credited to 4401
    see(st, 4401, 6, T0 + 8000);
    expect(st.mobs.get(4401).dead_at).toBe(T0 + 1000);
    see(st, 4401, 6, T0 + 17_000);
    expect(st.mobs.get(4401).dead_at).toBeNull();
    expect(councilCard(st, T0 + 17_000).down).toBe(0);
  });
  it('the raid reading a "dead" id well above the kill cap 15 s later revives it', () => {
    const st = fresh();
    die(st, 4401, T0);                                  // a wrong credit
    see(st, 4401, 60, T0 + 5000);
    expect(st.mobs.get(4401).dead_at).toBe(T0);
    see(st, 4401, 60, T0 + 16_000);
    expect(st.mobs.get(4401).dead_at).toBeNull();
  });
  it('an id gone while healthy is not called dead; it just ages out', () => {
    const st = fresh();
    see(st, 4401, 70, T0);
    councilSweep(st, T0 + 60_000);
    expect(st.mobs.get(4401).dead_at).toBeNull();
    councilSweep(st, T0 + 901_000);   // COUNCIL_KEEP_S is 900 s since 2026-12-06 (zoning, a death and a rez)
    expect(st.mobs.has(4401)).toBe(false);
  });
  it('the window is 420 s from the OLDEST death and a corpse leaves when its time is up', () => {
    const st = fresh();
    die(st, 4401, T0); die(st, 4402, T0 + 100_000); see(st, 4403, 50, T0 + 100_000);
    const c = councilCard(st, T0 + 150_000);
    expect(c.down).toBe(2);
    expect(c.back_at).toBe(T0 + COUNCIL_RESPAWN_S * 1000);
    councilSweep(st, T0 + COUNCIL_RESPAWN_S * 1000 + 1);
    const c2 = councilCard(st, T0 + COUNCIL_RESPAWN_S * 1000 + 1);
    expect(c2.down).toBe(1);
    expect(c2.back_at).toBe(T0 + 100_000 + COUNCIL_RESPAWN_S * 1000);
  });
  it('"only N of 12 seen" shows only while nothing is dead and fewer than 12 are known', () => {
    const st = fresh();
    for (let i = 0; i < 7; i++) see(st, 4400 + i, 100, T0);
    expect(councilCard(st, T0).warn).toBe(7);
    die(st, 4400, T0 + 1000);
    expect(councilCard(st, T0 + 1000).warn).toBeNull();
    const full = fresh();
    for (let i = 0; i < 12; i++) see(full, 4400 + i, 100, T0);
    expect(councilCard(full, T0).warn).toBeNull();
  });
});

describe('critical low', () => {
  const board = (hps) => { const st = fresh(); hps.forEach((h, i) => see(st, 4400 + i, h, T0)); return councilCard(st, T0); };
  it('fires for one at or under 20% while the median of the others is 50%+', () => {
    expect(board([18, 90, 80, 70, 60, 55]).low).toEqual({ id: 4400, hp: 18 });
  });
  it('stays quiet when the others are low too, or when too few others are known', () => {
    expect(board([18, 40, 30, 45, 35, 30]).low).toBeNull();
    expect(board([18, 90, 80]).low).toBeNull();
  });
  it('an unknown HP is neither low nor counted among the others', () => {
    expect(board([null, 90, 80, 70, 60]).low).toBeNull();
  });
});

describe('councilHtml', () => {
  const st = fresh();
  see(st, 4401, 63, T0, { root_end: T0 + 42_000, slow_end: T0 + 70_000 });
  see(st, 4402, null, T0);
  die(st, 4403, T0 + 1000);
  const card = councilCard(st, T0 + 2000);
  const html = render(card, T0 + 2000);
  it('draws a slim row per live id with HP, root and slow, and "?" for an unknown HP', () => {
    expect(html).toContain('#4401');
    expect(html).toContain('63%');
    expect(html).toContain('root 0:40');
    expect(html).toContain('slow 1:08');
    expect(html).toMatch(/#4402[^]*?<span class="cn-hp">\?<\/span>/);
  });
  it('greys the dead one with its respawn countdown and heads the card with the count', () => {
    expect(html).toMatch(/cn-row dead[^]*#4403[^]*back 6:59/);
    expect(html).toContain('1/12 down');
    expect(html).toContain('12th within 6:59');
  });
  it('is byte-identical for the same input and empty for no card', () => {
    expect(render(card, T0 + 2000)).toBe(html);
    expect(render(null, T0)).toBe('');
  });
  it('shows the low alert and the do-not-kill warning', () => {
    const s2 = fresh();
    [18, 90, 80, 70, 60].forEach((h, i) => see(s2, 4400 + i, h, T0));
    const h2 = render(councilCard(s2, T0), T0);
    expect(h2).toContain('#4400 low 18% - hold dps');
    expect(h2).toContain('Do not kill: only 5 of 12 seen');
  });
});

describe('councilName', () => {
  it('matches the in-game and catalog spellings only', () => {
    for (const n of ['A Rathe Councilman', 'a Rathe Councilman', 'A_Rathe_Councilman', '#A_Rathe_Councilman']) expect(_isCouncilName(n)).toBe(true);
    for (const n of ['A Council Protector', 'a Rathe Councilman corpse', '']) expect(_isCouncilName(n)).toBe(false);
  });
});

// The guild lead, 2026-12-06, mid-raid: "THIS SHOULD SHOW MEZABLE OR NOT MEZABLE". Each live row carries the spawn id's ring
// answer (agent _councilWithRing) and the card shows it next to the id.
describe('mezzable or not, per row', () => {
  const T = 1_800_000_000_000;
  const card = { seen: 3, down: 0, back_at: null, warn: 3, low: null, rows: [
    { id: 7001, hp: 100, root_end: null, slow_end: null, ring: { clock: 3, mez: true } },
    { id: 7002, hp: 90, root_end: null, slow_end: null, ring: { clock: 9, mez: false } },
    { id: 7003, hp: 80, root_end: null, slow_end: null },
  ] };
  const html = render(card, T);
  it('a mezzable spawn point reads MEZ OK with its clock, a tanked one NO MEZ, an unknown one "?"', () => {
    // mezok, not ok: `ok` is a pointer class elsewhere in command.html (.hail-chip.ok.undo), which canvas-clicks flags
    expect(html).toMatch(/#7001<\/span><span class="cn-mz mezok">3:00 · MEZ OK<\/span>/);
    expect(html).toMatch(/#7002<\/span><span class="cn-mz mezno">9:00 · NO MEZ<\/span>/);
    expect(html).toMatch(/#7003<\/span><span class="cn-mz mezunk"[^>]*>\?<\/span>/);
  });
  it('the agent attaches the ring to live rows from the snapshot', () => {
    const code = agent.replace(/^\s*\/\/.*$/gm, '');
    expect(code).toMatch(/const card = _councilWithRing\(councilCard\(_council, nowMs\), nowMs, character\);/);
    expect(code).toMatch(/function _councilWithRing\(card, nowMs, character\)[\s\S]*ringInfoFor\(zone, 'a rathe councilman', r\.id, pos, nowMs\)/);
  });
});

describe('the ten-minute mez clock on the card', () => {
  const T = 1_800_000_000_000;
  const row = (left) => ({ seen: 1, down: 0, back_at: null, warn: 1, low: null,
    rows: [{ id: 7101, hp: 100, root_end: null, slow_end: null, ring: { clock: 3, mez: true, wipe_at: T + left } }] });
  it('counts down from the first moment of the mez, red in the last minute', () => {
    expect(render(row(372_000), T)).toMatch(/<span class="cn-t" title="Ten minutes[^"]*">10m 6:12<\/span>/);
    expect(render(row(45_000), T)).toMatch(/<span class="cn-t cn-wipe" title="[^"]*">10m 0:45<\/span>/);
  });
  it('no mez run, no countdown', () => {
    const c = row(0); c.rows[0].ring.wipe_at = null;
    expect(render(c, T)).not.toContain('10m ');
  });
});

// The guild lead, 2026-12-06, mid-raid: "I had target info fail on me and i lost the positions on the mobs from the spawn ids
// and that can't happen". The ring memory is saved to disk and read back at start, same zone, within three hours.
describe('ring memory survives an engine restart', () => {
  const ttlSrc = sliceBlock(agent, 'const RING_STATE_TTL_MS = ', ';');
  const pureSrc = sliceBlock(agent, 'function _ringStateRestorable(raw, nowMs) {', '\n  return { zone: raw.zone, mem, runs, council };\n}');
  const ring = evalBlock('const RING_MEM_MAX = 200;\n' + ttlSrc + '\n' + pureSrc, ['_ringStateRestorable', 'RING_STATE_TTL_MS']);
  const now = 1_800_000_000_000;
  const file = (o) => ({ v: 1, zone: 'poearthb', savedAt: now - 60_000, mem: [[4401, { clock: 3, mez: true }], [4402, { clock: 9, mez: false }]], runs: [[4401, { since: now - 120_000, until: now + 60_000, endedAt: 0 }]], ...o });
  it('a fresh file for the zone comes back whole', () => {
    const r = ring._ringStateRestorable(file({}), now);
    expect(r.zone).toBe('poearthb');
    expect(r.mem).toEqual([[4401, { clock: 3, mez: true }], [4402, { clock: 9, mez: false }]]);
    expect(r.runs[0][0]).toBe(4401);
  });
  it('an old file, a future-dated one, a wrong version or junk rows are not restored', () => {
    expect(ring._ringStateRestorable(file({ savedAt: now - ring.RING_STATE_TTL_MS - 1 }), now)).toBeNull();
    expect(ring._ringStateRestorable(file({ savedAt: now + 3_600_000 }), now)).toBeNull();
    expect(ring._ringStateRestorable(file({ v: 2 }), now)).toBeNull();
    expect(ring._ringStateRestorable(file({ mem: [[0, {}], ['x', null], [4403, { clock: 'a', mez: 'yes' }]] }), now).mem).toEqual([[4403, { clock: null, mez: null }]]);
  });
  it('every change is saved: a home point learned, a mez landed or ended, a new zone', () => {
    const code = agent.replace(/^\s*\/\/.*$/gm, '');
    expect(code).toMatch(/_ringMem\.m\.set\(id, \{ clock: home\.clock, mez: home\.mez \}\);[\s\S]{0,200}_ringSaveSoon\(\);/);
    expect(code).toMatch(/_ringMezRuns\.set\(id, fresh\);[\s\S]{0,200}_ringSaveSoon\(\);/);
    expect(code).toMatch(/run\.endedAt = atMs; _ringSaveSoon\(\);/);
    expect(code).toMatch(/_ringLoadState\(\);\nfunction ringZoneTick/);
  });
});

// The guild lead, 2026-12-06, mid-raid: "RATHE Council section of command center can't lose its targets while we're zoning
// or retargetting after rez".
describe('the council card keeps its councilmen through zoning, death and rez', () => {
  it('a live id stays for 15 minutes unseen (a death, a rez and a rebuff), not 2', () => {
    const s = fresh();
    see(s, 4501, 80, T0);
    councilSweep(s, T0 + 10 * 60_000);
    expect(s.mobs.has(4501)).toBe(true);
    councilSweep(s, T0 + 16 * 60_000);
    expect(s.mobs.has(4501)).toBe(false);
  });
  it('a reset that brings new ids keeps the 12 newest, not 24', () => {
    const s = fresh();
    for (let i = 0; i < 12; i++) see(s, 4600 + i, 100, T0);
    for (let i = 0; i < 12; i++) see(s, 4700 + i, 100, T0 + 60_000);
    councilSweep(s, T0 + 61_000);
    const ids = [...s.mobs.keys()].sort();
    expect(ids.length).toBe(12);
    expect(ids[0]).toBe(4700);
  });
  it('leaving the zone no longer clears the card; the raid keeps feeding it and it says last-known', () => {
    const code = agent.replace(/^\s*\/\/.*$/gm, '');
    expect(code).not.toMatch(/Number\(st\.zone\) !== COUNCIL_ZONE_ID\) \{ if \(_council\.mobs\.size\) _council\.mobs\.clear\(\); return null; \}/);
    expect(code).toMatch(/if \(inZone\) for \(const m of _selfTargets\.values\(\)\)/);
    expect(code).toMatch(/if \(inZone\) councilSweep\(_council, nowMs\);/);
    expect(code).toMatch(/if \(card && !inZone\) card\.away = true;/);
    const away = render({ seen: 1, down: 0, back_at: null, warn: 1, low: null, away: true, rows: [{ id: 1, hp: 50, root_end: null, slow_end: null }] }, T0);
    expect(away).toContain('You are out of the zone: last known');
  });
  it('the rows ride the saved ring state across an engine restart', () => {
    const code = agent.replace(/^\s*\/\/.*$/gm, '');
    expect(code).toMatch(/mem: \[\.\.\._ringMem\.m\], runs: \[\.\.\._ringMezRuns\], council \}/);
    expect(code).toMatch(/const _council = \{ mobs: new Map\(\), lastSlainAt: 0, ginto_at: 0 \};\s*try \{ if \(Array\.isArray\(_ringPendingCouncil\)\)/);
  });
});

// The guild lead, 2026-12-06: "mez timers should be on there, i lost some of these for a time. they should stay up the whole
// time". The raid's per-spawn debuffs (Extended Target rows, the same data that gives "slow 6:16") feed each councilman's
// ten-minute mez clock, so councilmen mezzed by anyone show one and a refresh someone else saw keeps it going.
describe('mez clocks fed from the raid\'s per-spawn debuffs', () => {
  it('a mez on an Extended Target row lands on that spawn id, starting what has already run before the read', () => {
    const code = agent.replace(/^\s*\/\/.*$/gm, '');
    expect(code).toMatch(/if \(_isMezSpell\(d\.name\) && !\(_council\.reset_at && cached\.at < _council\.reset_at\)\) \{[\s\S]{0,400}_durTicksForLevel\(e\.durf, e\.dur, _assumedCasterLevel\(\)\)[\s\S]{0,300}ringMezLand\('a rathe councilman', r\.spawn_id, [^)]*, landed, end\)/);
    expect(code).toMatch(/const landed = tot > 0 \? cached\.at - Math\.max\(0, tot - d\.remaining_secs\) \* 1000 : cached\.at;/);
  });
});

// "dead?" for a death credited by a guess, and the Gintolaken weakening window line.
describe('dead? and the weakening window', () => {
  const guessed = () => { const st = fresh(); see(st, 4401, 8, T0); see(st, 4402, 9, T0); councilSlain(st, T0 + 1000); return st; };
  it('a death credited to the lowest councilman (no 0 reading) is a guess and renders "dead?"', () => {
    const st = guessed();
    const card = councilCard(st, T0 + 2000);
    expect(card.rows.find(r => r.dead_at != null).dead_guess).toBe(true);
    expect(card.down).toBe(1);
    const html = render(card, T0 + 2000);
    expect(html).toContain('dead? ');
    expect(html).toContain('Credited from a slain line to the lowest councilman; not confirmed');
  });
  it('a death credited to a 0-read id stays plain "dead"', () => {
    const st = fresh(); see(st, 4402, 9, T0); die(st, 4401, T0 + 1000);
    const card = councilCard(st, T0 + 2000);
    expect(card.rows.find(r => r.dead_at != null).dead_guess).toBeUndefined();
    const html = render(card, T0 + 2000);
    expect(html).not.toContain('dead?');
    expect(html).toMatch(/<span>dead \d\d:\d\d:\d\d/);
  });
  it('a revived guess loses the mark', () => {
    const st = guessed();
    const id = [...st.mobs.values()].find(m => m.dead_at != null).id;
    councilNote(st, { id, hp: 8, at: T0 + 5000, src: 'local' }, T0 + 5000);
    expect(st.mobs.get(id).dead_guess).toBeUndefined();
  });
  // No kill seen on this PC says nothing: most raiders never see the kill in their own log, and "closed" would be a false
  // claim on their card. A seen kill shows "open until", then "closed since" once the 84 h run out.
  it('the window line: nothing without a seen kill, open for 84 h from it, then closed since', () => {
    const st = fresh(); see(st, 4401, 50, T0);
    expect(councilCard(st, T0).weaken).toBeNull();
    expect(render(councilCard(st, T0), T0)).not.toContain('Weakening');
    gintoSlain(st, T0);
    const card = councilCard(st, T0 + 1000);
    expect(card.weaken.until).toBe(T0 + COUNCIL_WEAKEN_MS);
    expect(COUNCIL_WEAKEN_MS).toBe(302_400_000);
    expect(render(card, T0 + 1000)).toMatch(/Weakening open until (Sun|Mon|Tue|Wed|Thu|Fri|Sat) \d{1,2}:\d\d (AM|PM)/);
    const late = T0 + COUNCIL_WEAKEN_MS + 1;
    expect(render(councilCard(st, late), late)).toMatch(/Weakening closed since (Sun|Mon|Tue|Wed|Thu|Fri|Sat) \d{1,2}:\d\d (AM|PM)/);
  });
  it('the agent records the slain line for the Warlord only', () => {
    const src = sliceBlock(agent, 'const _SLAIN_BY_RX  =', '\n') + sliceBlock(agent, 'const _SLAIN_YOU_RX =', '\n')
      + sliceBlock(agent, 'function _gintoNoteSlainLine(line, nowMs) {', '\n}\n');
    const g = evalBlock('const GINTO_FILE = null; const fs = null; const _council = { ginto_at: 0 };\n'
      + 'function gintoSlain(s, n) { s.ginto_at = n; }\n' + src, ['_gintoNoteSlainLine', '_council']);
    g._gintoNoteSlainLine('[Sun Dec 06 21:10:01 2026] a rathe councilman has been slain by Aldenmar!', T0);
    expect(g._council.ginto_at).toBe(0);
    g._gintoNoteSlainLine('[Sun Dec 06 21:10:01 2026] a Gintolaken guard has been slain by Aldenmar!', T0);
    expect(g._council.ginto_at).toBe(0);
    g._gintoNoteSlainLine('[Sun Dec 06 21:10:01 2026] Warlord Gintolaken has been slain by Aldenmar!', T0);
    expect(g._council.ginto_at).toBe(T0);
    const code = agent.replace(/^\s*\/\/.*$/gm, '');
    expect(code).toMatch(/_councilNoteSlainLine\(line, Date\.now\(\)\); _gintoNoteSlainLine\(line, Date\.now\(\)\)/);
  });
});

// ↺ reset (the guild lead, 2026-12-13, raid night: "we wiped on rathe council but can't reset the HP totals").
describe('councilReset', () => {
  it('forgets every living councilman; readings from before the press never refill the card', () => {
    const st = fresh();
    see(st, 101, 12, T0); see(st, 102, 40, T0); die(st, 103, T0 + 1000);
    expect(councilCard(st, T0 + 2000).down).toBe(1);
    const ids = councilReset(st, T0 + 5000);
    expect(ids.sort()).toEqual([101, 102]);
    expect(councilCard(st, T0 + 5000).rows.map(r => r.id)).toEqual([103]);
    see(st, 101, 12, T0 + 4000);                 // the wiped fight's reading, fed again from a cache
    expect(councilCard(st, T0 + 6000).rows.map(r => r.id)).toEqual([103]);
    see(st, 101, 100, T0 + 7000);                // a new target after the press
    const c = councilCard(st, T0 + 7000);
    expect(c.rows).toEqual([expect.objectContaining({ id: 101, hp: 100 }), expect.objectContaining({ id: 103, dead_at: T0 + 1000 })]);
  });
  // Stoning trial, 2026-12-14: the server keeps a death counting for its 420 s respawn through a wipe (RatheCouncil.lua).
  it('keeps a death still counting, with its "back in" countdown, until its respawn runs out', () => {
    const st = fresh();
    die(st, 103, T0);
    councilReset(st, T0 + 60_000);
    const c = councilCard(st, T0 + 60_000);
    expect(c.down).toBe(1);
    expect(c.back_at).toBe(T0 + COUNCIL_RESPAWN_S * 1000);
    councilSweep(st, T0 + COUNCIL_RESPAWN_S * 1000);
    expect(councilCard(st, T0 + COUNCIL_RESPAWN_S * 1000)).toBe(null);
  });
  // Flame trial, 2026-12-14: one stray click mid-fight cleared the card.
  it('takes two presses: the first arms the button, the second resets', () => {
    expect(render({ down: 0, seen: 1, rows: [{ id: 1, hp: 50 }] }, T0)).toContain('↺ reset');
    const code = stripJs(cmd);
    expect(code).toMatch(/var creset = e\.target && e\.target\.closest \? e\.target\.closest\('\[data-council-reset\]'\) : null;\s*if \(creset\) \{/);
    expect(code).toMatch(/if \(!visArmed\('council-reset', crNow\)\) \{ _visArm = \{ key: 'council-reset', until: crNow \+ VIS_ARM_MS \};[^}]*return; \}\s*_visArm = null;\s*creset\.textContent = 'resetting…';\s*fetch\('http:\/\/127\.0\.0\.1:' \+ PORT \+ '\/api\/council\/reset', \{ method: 'POST'/);
    // An error answer (404 from an agent without the route) shows "↺ failed", not a silent nothing.
    expect(code).toMatch(/\.then\(function\(r\)\{ if \(!r\.ok\) throw new Error\('reset ' \+ r\.status\); tick\(\); \}\)\.catch\(function\(\)\{ creset\.textContent = '↺ failed'; \}\)/);
    // eslint-disable-next-line no-new-func
    const armedRender = new Function('secToggle', '_isCollapsed', 'visArmed', body + '\nreturn councilHtml;')((k, l, n) => l + '|' + n, () => false, () => true);
    expect(armedRender({ down: 0, seen: 1, rows: [{ id: 1, hp: 50 }] }, T0)).toContain('press again to reset');
  });
  it('keeps the Gintolaken weakening time', () => {
    const st = fresh(); gintoSlain(st, T0); see(st, 101, 50, T0);
    councilReset(st, T0 + 1000);
    expect(st.ginto_at).toBe(T0);
  });
  it('the card carries the ↺ button and the agent answers it', () => {
    expect(render({ down: 0, seen: 1, rows: [{ id: 1, hp: 50 }] }, T0)).toContain('data-council-reset');
    const code = agent.replace(/^\s*\/\/.*$/gm, '');
    expect(code).toMatch(/req\.url === '\/api\/council\/reset' && req\.method === 'POST'\) \{\s*const ids = councilReset\(_council, Date\.now\(\)\);\s*for \(const id of ids\) _ringMezRuns\.delete\(id\);\s*_councilSaveSoon\(\);/);
  });
});
