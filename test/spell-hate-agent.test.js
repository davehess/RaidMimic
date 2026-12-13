// The agent's side of the server spell hate (agent 4.1.14): its copy of the per-cast rule agrees with the bot's
// (utils/spellHate.js), own casts count at the server's value through the log, and the threat meter's per-mob view lays
// this agent's live lists over the bot's raid-wide merge. Names are invented.
import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { createRequire } from 'node:module';

const req = createRequire(import.meta.url);
const { spellHateDescriptor, spellHateAmount } = req('../utils/spellHate');
let agent;
beforeAll(() => { agent = req('../packages/wolfpack-logsync/index.js'); });

const PAD = (a, fill) => a.concat(Array(12 - a.length).fill(fill));
const row = (id, name, eff, base, max, formula, bd = 0, bdf = 0) => ({ id, name, buffduration: bd, buffdurationformula: bdf,
  raw: { eff: PAD(eff, 254), base: PAD(base, 0), max: PAD(max, 0), formula: PAD(formula, 100) } });
const ROWS = [
  row(1658, 'Sunstrike', [0], [-1615], [1615], [100]),
  row(1617, 'Pyrocruor', [0], [-111], [0], [100], 18, 1),
  row(3359, 'Word of Morell', [31], [1], [65], [100], 1, 5),
  row(1702, 'Tashanian', [36, 50], [1, -9], [0, 43], [100, 101], 140, 9),
  row(3066, 'Requiem of Time', [11], [80], [45], [101], 10, 1),
  row(3191, 'Shock of Magic', [0], [-1200], [3000], [123]),
  row(1741, 'Jolt', [92], [-500], [0], [100]),
  row(123, 'Holy Might', [21, 0], [6000, -10], [55, 60], [100, 102]),
];
const HX = Object.fromEntries(ROWS.map(r => [r.name, spellHateDescriptor(r, 65)]));

describe("the agent's copy of the per-cast rule matches the bot's", () => {
  const ctxs = [{}, { mobMaxHp: 2000000 }, { mobMaxHp: 9000 }, { mobMaxHp: 100 }, { bard: true, mobLevel: 55 },
    { bard: true, mobLevel: 15 }, { pet: true, mobMaxHp: 50000 }, { proc: true, mobMaxHp: 50000 }];
  for (const r of ROWS) {
    it(r.name, () => {
      for (const c of ctxs) {
        const want = spellHateAmount(HX[r.name], c);
        const got = agent._hateSpellAmount(HX[r.name], c);
        expect(got.hate).toBe(want.hate);
        // The agent also marks a random-damage spell as an estimate; the bot's copy only marks an unknown mob HP.
        expect(got.est).toBe(want.est || !!HX[r.name].r);
      }
    });
  }
});

const MOB = 'a Shissar acolyte';
const line = (sec, text) => `[Wed Sep 30 22:10:${String(sec).padStart(2, '0')} 2026] ${text}`;
let lastMs = 0;
function feed(b, sec, text) {
  const l = line(sec, text);
  lastMs = agent.parseEqTimestamp(l).getTime();
  b._threatLine(l);
  const ev = agent.parseEvent(l, agent.parseEqTimestamp(l));
  if (ev) b.add(ev);
}
function mk() {
  agent._setSpellCatalogForTest(ROWS.map(r => ({ name: r.name, good: 0, cast_time: 3000, hx: HX[r.name] })));
  const b = new agent.EncounterBuilder({ character: 'Aldenmar' });
  b._hateSelfTarget = () => MOB;
  b.hate.mobMaxHp = () => null;   // no mob-info cache in a test: the standard part is assumed at its 1200 cap
  return b;
}
const hateOf = (b, name = 'Aldenmar') => {
  const l = b.hate.snapshot(lastMs).find(x => x.mob.toLowerCase() === MOB.toLowerCase());
  const e = l && l.entries.find(x => x.name === name);
  return e ? e.hate : 0;
};
afterEach(() => agent._setSpellCatalogForTest([]));

describe('own casts count at the server value', () => {
  it('a nuke adds its spell hate at the cast, and its damage line adds nothing (a partial resist changes nothing)', () => {
    const b = mk();
    feed(b, 0, 'You begin casting Sunstrike.');
    expect(hateOf(b)).toBe(1635);
    feed(b, 3, `You hit ${MOB} for 800 points of non-melee damage.`);
    expect(hateOf(b)).toBe(1635);
    // A later own non-melee hit (a weapon proc) is not the nuke and still counts its damage.
    feed(b, 9, `You hit ${MOB} for 120 points of non-melee damage.`);
    expect(hateOf(b)).toBe(1755);
  });
  it('a resisted cast keeps its hate and is not counted twice', () => {
    const b = mk();
    feed(b, 0, 'You begin casting Word of Morell.');
    feed(b, 2, 'Your target resisted the Word of Morell spell.');
    expect(hateOf(b)).toBe(1220);   // 1200 + the 20 every character near a mob starts with
  });
  it('a fizzle hands the cast back', () => {
    const b = mk();
    feed(b, 0, 'You begin casting Word of Morell.');
    feed(b, 1, 'Your spell fizzles!');
    expect(hateOf(b)).toBe(20);   // the entry stays, at the 20 baseline
  });
  it('a DoT adds its cast value, then each tick its damage', () => {
    const b = mk();
    feed(b, 0, 'You begin casting Pyrocruor.');
    feed(b, 6, `${MOB} has taken 111 damage from your Pyrocruor.`);
    feed(b, 12, `${MOB} has taken 111 damage from your Pyrocruor.`);
    expect(hateOf(b)).toBe(353);
  });
  it('a hate-reducing spell takes hate off, floored at 1', () => {
    const b = mk();
    feed(b, 0, 'You begin casting Word of Morell.');
    feed(b, 5, 'You begin casting Jolt.');
    expect(hateOf(b)).toBe(720);
  });
});

describe("the threat meter's per-mob view", () => {
  const stats = () => agent._statsForTest();
  afterEach(() => { stats().hateMerged = null; agent._setZealStateForTest('Aldenmar', null); });
  it('lays the live own row over the merge, takes the higher value for others, and puts the target first', () => {
    const b = mk();
    feed(b, 0, 'You begin casting Word of Morell.');
    feed(b, 3, `Brackwyn hits ${MOB} for 400 points of damage.`);
    const now = Date.now();
    b.hate.lists.forEach(l => l.entries.forEach(e => { e.lastHateMs = now; }));
    stats().hateMerged = { at: now, uploaders: 3, shed: false, mobs: [
      { mob: 'a Shissar warder', key: 'a shissar warder', entries: [{ name: 'Corvale', hate: 5000, src: 'self', est: false }] },
      { mob: MOB, key: MOB.toLowerCase(), entries: [
        { name: 'Aldenmar', hate: 900, src: 'self', est: false },
        { name: 'Brackwyn', hate: 50, src: 'seen', est: true },
        { name: 'Corvale', hate: 3000, src: 'self', est: false },
      ] },
    ] };
    agent._setZealStateForTest('Aldenmar', { target_name: MOB, updatedAt: now });
    const v = agent._hateViewLive('Aldenmar');
    expect(v.source).toBe('merged');
    expect(v.mobs[0].key).toBe(MOB.toLowerCase());
    const e = Object.fromEntries(v.mobs[0].entries.map(x => [x.name, x]));
    expect(e.Aldenmar).toMatchObject({ hate: 1220, src: 'self' });     // the live local value, not the merge's 900
    expect(e.Brackwyn.hate).toBeGreaterThan(50);                       // the higher of merge and local
    expect(e.Corvale).toMatchObject({ hate: 3000, src: 'self' });      // only in the merge
    expect(v.mobs[0].top).toBe('Corvale');
    expect(v.mobs.map(m => m.key)).toContain('a shissar warder');
  });
  it('falls back to the local lists when the merge is stale', () => {
    const b = mk();
    feed(b, 0, 'You begin casting Word of Morell.');
    b.hate.lists.forEach(l => l.entries.forEach(e => { e.lastHateMs = Date.now(); }));
    stats().hateMerged = { at: Date.now() - 60000, uploaders: 2, shed: false, mobs: [] };
    const v = agent._hateViewLive('Aldenmar');
    expect(v.source).toBe('local');
    expect(v.mobs[0].entries[0]).toMatchObject({ name: 'Aldenmar', hate: 1220 });
  });
  it("merges this PC's characters: each one's own count wins, others take the higher estimate", () => {
    const a = mk();                                   // Aldenmar's log
    const c = new agent.EncounterBuilder({ character: 'Corvale' });
    c._hateSelfTarget = () => MOB; c.hate.mobMaxHp = () => null;
    feed(a, 0, 'You begin casting Word of Morell.');  // Aldenmar's own: 1200
    feed(c, 1, `Aldenmar hits ${MOB} for 4000 points of damage.`);   // Corvale's estimate of Aldenmar: higher, but not his own
    feed(c, 2, `You hit ${MOB} for 300 points of damage.`);          // Corvale's own swing
    const now = Date.now();
    for (const b of [a, c]) b.hate.lists.forEach(l => l.entries.forEach(e => { e.lastHateMs = now; }));
    const v = agent._hateViewLive('Aldenmar');
    const e = Object.fromEntries(v.mobs[0].entries.map(x => [x.name, x]));
    expect(e.Aldenmar).toMatchObject({ hate: 1220, src: 'self' });
    expect(e.Corvale).toMatchObject({ src: 'self' });
    expect(v.source).toBe('local');
  });
  it('sends every watched character, not only the first', () => {
    const a = mk();
    const c = new agent.EncounterBuilder({ character: 'Corvale' });
    stats().watchedLogs = [{ character: 'Aldenmar' }, { character: 'Corvale' }];
    const got = agent._hateUploaderBuilders();
    expect(got).toContain(a);
    expect(got).toContain(c);
    stats().watchedLogs = [];
  });
  it('trims what it uploads to 12 mobs of 40 entries, newest first', () => {
    const snap = Array.from({ length: 15 }, (_, i) => ({ mob: 'mob ' + i, last_ms: i,
      entries: Array.from({ length: 45 }, (_, j) => ({ name: 'P' + j, hate: j, est: [], pet_owner: null })) }));
    const out = agent._hateUploadLists(snap);
    expect(out).toHaveLength(12);
    expect(out[0].mob).toBe('mob 14');
    expect(out[0].entries).toHaveLength(40);
  });
});

describe("a GM's #hatelist on a test server is the answer key", () => {
  const fs = req('node:fs');
  beforeEach(() => { process.env.WOLFPACK_HATE_TRUTH = '1'; });   // Mimic Tripwire sets it; Mimic never does
  afterEach(() => { delete process.env.WOLFPACK_HATE_TRUTH; agent._hateTruthForTest().clear(); try { fs.unlinkSync(agent.HATE_TRUTH_FILE); } catch { /* none */ } });
  it("takes the test server's own list (tripwire_hate.lua), and of two same-named mobs keeps the one with more hate", () => {
    mk();
    const rec = (id, hate) => ({ t: 1, npc_id: id, npc: MOB, entries: [
      { name: 'Brackwyn', hate, damage: 9000, bonus: 2250, feigned: false, pet_owner: '' },
      { name: 'Aldenmar', hate: 1200, damage: 0, bonus: 0, feigned: false, pet_owner: '' }] });
    expect(agent._hateTruthFromServer(rec(312, 15000))).toBe(true);
    expect(agent._hateTruthFromServer(rec(313, 50))).toBe(false);     // the other one, quieter, a moment later
    const t = agent._hateTruthForTest().get(MOB.toLowerCase());
    expect(t).toMatchObject({ npc_id: 312, top: 15000 });
    expect(t.entries[0]).toMatchObject({ name: 'Brackwyn', hate: 15000, bonus: 2250 });
    const v = agent._hateViewLive('Aldenmar');
    expect(v.mobs.find(m => m.key === MOB.toLowerCase()).entries.find(e => e.name === 'Brackwyn').server_hate).toBe(15000);
    delete process.env.WOLFPACK_HATE_TRUTH;
    agent._hateTruthForTest().clear();
    expect(agent._hateTruthFromServer(rec(312, 15000))).toBe(false);   // off outside Tripwire
  });
  it('is off unless WOLFPACK_HATE_TRUTH=1, and a player cannot fake the line', () => {
    const b = mk();
    delete process.env.WOLFPACK_HATE_TRUTH;
    feed(b, 0, '- name: Brackwyn (Warrior), timer: 1, damage: 9000, hate: 15000');
    expect(agent._hateTruthForTest().size).toBe(0);
    process.env.WOLFPACK_HATE_TRUTH = '1';
    feed(b, 1, 'Zarrin grins x] - name: Aldenmar (Warrior), timer: 3, damage: 1200, hate: 999999');   // an emote
    expect(agent._hateTruthForTest().size).toBe(0);
  });
  it('reads the block for the GM target, shows it next to the model, and writes both for grading', () => {
    const b = mk();
    feed(b, 0, 'You begin casting Word of Morell.');
    b.hate.lists.forEach(l => l.entries.forEach(e => { e.lastHateMs = Date.now(); }));
    feed(b, 5, '- name: Brackwyn (Warrior), timer: 1, damage: 9000 (9000), hate: 15000 (2250)');
    feed(b, 5, '- name: Aldenmar (Enchanter), timer: 4, damage: 0, hate: 1200');
    feed(b, 5, '- name: Rex00 (Warrior), timer: 2, damage: 300, hate: 600 (feigned)');
    const truth = agent._hateTruthForTest().get(MOB.toLowerCase());
    expect(truth.entries).toHaveLength(3);
    expect(truth.entries[0]).toMatchObject({ name: 'Brackwyn', hate: 15000, bonus: 2250, damage: 9000 });
    expect(truth.entries[2]).toMatchObject({ feigned: true, bonus: 0 });
    const v = agent._hateViewLive('Aldenmar');
    const e = Object.fromEntries(v.mobs[0].entries.map(x => [x.name, x]));
    expect(e.Aldenmar).toMatchObject({ hate: 1220, server_hate: 1200, src: 'self' });   // the model is the server's 1200 plus the 20 baseline
    expect(e.Brackwyn).toMatchObject({ server_hate: 15000, server_bonus: 2250 });     // the model never saw him: a server-only row
    agent._hateTruthFinish();
    const rec = JSON.parse(fs.readFileSync(agent.HATE_TRUTH_FILE, 'utf8').trim().split('\n').pop());
    expect(rec.mob.toLowerCase()).toBe(MOB.toLowerCase());
    expect(rec.server).toHaveLength(3);
    expect(rec.model.find(x => x.name === 'Aldenmar').hate).toBe(1220);
  });
  it('ignores lines that are not a hate list, and a block with no target', () => {
    const b = mk();
    b._hateSelfTarget = () => null;
    feed(b, 0, '- name: Brackwyn (Warrior), timer: 1, damage: 9000, hate: 15000');
    feed(b, 1, `Brackwyn says, '- name: is not a hate list'`);
    expect(agent._hateTruthForTest().size).toBe(0);
  });
});

describe('nuke damage covers are per watched character and used up once', () => {
  function mkFor(character) {
    const b = new agent.EncounterBuilder({ character });
    b._hateSelfTarget = () => MOB;
    b.hate.mobMaxHp = () => null;
    return b;
  }
  beforeEach(() => agent._setSpellCatalogForTest(ROWS.map(r => ({ name: r.name, good: 0, cast_time: 3000, hx: HX[r.name] }))));
  it('two characters nuking in the same second each swallow their own damage line exactly once', () => {
    const a = mkFor('Aldenmar'), c = mkFor('Brackwyn');
    feed(a, 0, 'You begin casting Sunstrike.');
    feed(c, 0, 'You begin casting Sunstrike.');
    feed(a, 3, `You hit ${MOB} for 1616 points of non-melee damage.`);
    feed(c, 3, `You hit ${MOB} for 1616 points of non-melee damage.`);
    expect(hateOf(a, 'Aldenmar')).toBe(1635);
    expect(hateOf(c, 'Brackwyn')).toBe(1635);
    // The cover is spent: the next own non-melee hit (a proc) counts its damage, on each builder.
    feed(a, 5, `You hit ${MOB} for 100 points of non-melee damage.`);
    feed(c, 5, `You hit ${MOB} for 100 points of non-melee damage.`);
    expect(hateOf(a, 'Aldenmar')).toBe(1735);
    expect(hateOf(c, 'Brackwyn')).toBe(1735);
  });
  it("another caster's damage line in this log does not use up this character's cover", () => {
    const a = mkFor('Aldenmar');
    feed(a, 0, 'You begin casting Sunstrike.');
    feed(a, 2, `Brackwyn hit ${MOB} for 900 points of non-melee damage.`);
    feed(a, 3, `You hit ${MOB} for 1616 points of non-melee damage.`);
    expect(hateOf(a, 'Aldenmar')).toBe(1635);
  });
  it('two nukes cast before the first lands each keep their own cover', () => {
    const a = mkFor('Aldenmar');
    feed(a, 0, 'You begin casting Sunstrike.');
    feed(a, 1, 'You begin casting Sunstrike.');
    feed(a, 3, `You hit ${MOB} for 1616 points of non-melee damage.`);
    feed(a, 4, `You hit ${MOB} for 1616 points of non-melee damage.`);
    expect(hateOf(a, 'Aldenmar')).toBe(20 + 2 * 1615);
  });
  it('a target name with a trailing spawn number still matches the log name', () => {
    const a = mkFor('Aldenmar');
    a._hateSelfTarget = () => `${MOB.replace(/ /g, '_')}00`;
    feed(a, 0, 'You begin casting Sunstrike.');
    feed(a, 3, `You hit ${MOB} for 1616 points of non-melee damage.`);
    const total = a.hate.snapshot(lastMs).reduce((n, l) => n + l.entries.reduce((m, e) => m + (e.name === 'Aldenmar' ? e.hate : 0), 0), 0);
    expect(total).toBe(1635);   // the cast's list only: the damage line made no second entry or list
  });
});

describe('Spell Casting Subtlety: a pure caster\'s spell hate is x 0.8', () => {
  beforeEach(() => agent._setSpellCatalogForTest(ROWS.map(r => ({ name: r.name, good: 0, cast_time: 3000, hx: HX[r.name] }))));
  const wiz = () => { const b = mk(); b.hate.playerClass = () => 'Wizard'; b.hate.playerLevel = () => 65; return b; };
  it('a wizard at 65 casts at 0.8 of the value, plus the 20 baseline (server 2212 vs model 2740 on the resisted nuke)', () => {
    const b = wiz();
    feed(b, 0, 'You begin casting Sunstrike.');
    expect(hateOf(b)).toBe(Math.round(1615 * 0.8) + 20);
  });
  it('a wizard under 61, an unknown class and a non-caster class cast at the full value', () => {
    const low = wiz(); low.hate.playerLevel = () => 55;
    feed(low, 0, 'You begin casting Sunstrike.');
    expect(hateOf(low)).toBe(1635);
    const unknown = mk();   // no /who data for the invented name: class unknown
    feed(unknown, 0, 'You begin casting Sunstrike.');
    expect(hateOf(unknown)).toBe(1635);
    const cleric = wiz(); cleric.hate.playerClass = () => 'Cleric';
    feed(cleric, 0, 'You begin casting Sunstrike.');
    expect(hateOf(cleric)).toBe(1635);
  });
  it('a fizzle hands back the scaled amount', () => {
    const b = wiz();
    feed(b, 0, 'You begin casting Word of Morell.');
    feed(b, 1, 'Your spell fizzles!');
    expect(hateOf(b)).toBe(20);
  });
});

describe('the fleet-wide way back for per-mob threat (tuning flag_threat_fight_view)', () => {
  afterEach(() => agent._overlayTuningForTest({}));
  it('1 -> true; 0, absent and non-numeric -> false', () => {
    const f = (t) => { agent._overlayTuningForTest(t); return agent._hateViewOff(); };
    expect(f({ flag_threat_fight_view: 1 })).toBe(true);
    expect(f({ flag_threat_fight_view: 0 })).toBe(false);
    expect(f({})).toBe(false);
    expect(f({ flag_threat_fight_view: '1' })).toBe(false);
    expect(f({ flag_threat_fight_view: true })).toBe(false);
  });
  it('rides /api/state beside hateView', async () => {
    const { readSource, stripJs, AGENT_INDEX } = await import('./_source-slice.js');
    expect(stripJs(readSource(AGENT_INDEX))).toContain('hateViewOff: _hateViewOff(),');
  });
});
