// test/hate-model.test.js — the agent's per-mob hate model (slice 1, docs/DESIGN-hate-model.md).
// One hate list per mob, built from the server's rules, next to the old threat meter (which these tests do not touch).
// Two tiers, both against the real agent:
//   · the log tier boots a real EncounterBuilder and feeds log lines through _threatLine + parseEvent + add, the way
//     the live tail does, then reads builder.hate.snapshot();
//   · the model tier drives HateModel directly (with injected spell / HP / level lookups) where a rule needs a number
//     the log cannot give (a mob's max HP, a catalog hate value, a timestamp ten minutes on).
// Names are invented. Swing hate is k x the mean of a player's recent normal hits; these tests pin k = 0.5 (the default is
// 0.63), and every new entry starts at the server's 20 baseline (BASE).
//
// Run: npx vitest run test/hate-model.test.js

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';

let agent;
beforeAll(() => { agent = createRequire(import.meta.url)('../packages/wolfpack-logsync/index.js'); });

const line = (sec, text) => `[Wed Sep 30 22:${String(Math.floor(sec / 60) + 8).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')} 2026] ${text}`;
let lastMs = 0;   // the log time of the last fed line: the model is read "now" as far as the log is concerned
function feed(b, sec, text) {
  const l = line(sec, text);
  lastMs = agent.parseEqTimestamp(l).getTime();
  b._threatLine(l);
  const ev = agent.parseEvent(l, agent.parseEqTimestamp(l));
  if (ev) b.add(ev);
}
const BASE = 20;
const mk = () => { const b = new agent.EncounterBuilder({ character: 'Aldenmar' }); b.hate.swingK = () => 0.5; return b; };
const MOB = 'a Shissar acolyte';
const MOB2 = 'a Shissar warder';
const snap = (b) => b.hate.snapshot(lastMs);
const listOf = (b, mob = MOB) => snap(b).find(l => l.mob.toLowerCase() === mob.toLowerCase());
const entry = (b, name, mob = MOB) => (listOf(b, mob) || { entries: [] }).entries.find(e => e.name === name);
const model = (o) => new agent.HateModel(Object.assign({ spellHate: () => null, mobMaxHp: () => null, mobLevel: () => null, swingK: () => 0.5 }, o));
const T0 = Date.parse('2026-09-30T22:00:00Z');

describe('baseline swings', () => {
  it('a hit adds half the largest observed hit, and says it is an estimate', () => {
    const b = mk();
    feed(b, 0, `You slash ${MOB} for 100 points of damage.`);
    expect(entry(b, 'Aldenmar').hate).toBe(BASE + 50);
    expect(entry(b, 'Aldenmar').est).toContain('swing');
    expect(entry(b, 'Aldenmar').damage).toBe(100);
  });
  it('a miss is still a swing and adds the same per-swing hate', () => {
    const b = mk();
    feed(b, 0, `You slash ${MOB} for 100 points of damage.`);
    feed(b, 1, `You try to slash ${MOB}, but miss!`);
    expect(entry(b, 'Aldenmar').hate).toBe(BASE + 100);
    expect(entry(b, 'Aldenmar').damage).toBe(100);
    feed(b, 2, `Brackwyn tries to slash ${MOB}, but ${MOB} dodges!`);
    expect(entry(b, 'Brackwyn').hate).toBe(BASE);   // no observed hit from Brackwyn yet: the miss counts as 0
    expect(entry(b, 'Brackwyn').est).toContain('swing');
    feed(b, 3, `Brackwyn hits ${MOB} for 300 points of damage.`);
    feed(b, 4, `Brackwyn tries to hit ${MOB}, but misses!`);
    expect(entry(b, 'Brackwyn').hate).toBe(BASE + 300);
  });
  it('the first hit stands in until three are seen, then the mean of the recent hits sets the estimate; k comes from the injected tuning', () => {
    const m = model({ swingK: () => 1 });
    m.onSwing('Corvale', MOB, { hit: true, amount: 80 }, T0);
    m.onSwing('Corvale', MOB, { hit: true, amount: 200 }, T0 + 1000);
    m.onSwing('Corvale', MOB, { hit: true, amount: 120 }, T0 + 2000);
    expect(m.snapshot(T0 + 3000)[0].entries[0].hate).toBe(BASE + 80 + 80 + 133);
  });
});

describe('bash and kick', () => {
  it('add the skill damage, not the swing estimate', () => {
    const b = mk();
    feed(b, 0, `You slash ${MOB} for 400 points of damage.`);
    feed(b, 1, `You bash ${MOB} for 80 points of damage.`);
    feed(b, 2, `Brackwyn kicks ${MOB} for 60 points of damage.`);
    expect(entry(b, 'Aldenmar').hate).toBe(BASE + 200 + 80);
    expect(entry(b, 'Brackwyn').hate).toBe(BASE + 60);
    expect(entry(b, 'Brackwyn').est).toContain('special');
  });
});

describe('spell damage', () => {
  it('your own spell and another player\'s add the damage dealt', () => {
    const b = mk();
    feed(b, 0, `${MOB} has taken 300 points of damage from your Ancient: Scourge of Nife.`);
    feed(b, 1, `Brackwyn's Fireball hits ${MOB} for 500 points of non-melee damage.`);
    expect(entry(b, 'Aldenmar').hate).toBe(BASE + 300);
    expect(entry(b, 'Brackwyn').hate).toBe(BASE + 500);
    expect(entry(b, 'Brackwyn').est).not.toContain('swing');
  });
  it('an unsourced "was hit by non-melee" is nobody\'s hate', () => {
    const b = mk();
    feed(b, 0, `You slash ${MOB} for 100 points of damage.`);
    feed(b, 1, `${MOB} was hit by non-melee for 250 points of damage.`);
    expect(listOf(b).entries.map(e => e.name)).toEqual(['Aldenmar']);
    expect(entry(b, 'Aldenmar').hate).toBe(BASE + 50);
  });
});

describe('non-damage detrimental spells', () => {
  it('without a mob HP it is the flat 120 and says so', () => {
    const b = mk();
    feed(b, 0, `${MOB} resisted your Slow spell.`);
    expect(entry(b, 'Aldenmar').hate).toBe(BASE + 120);
    expect(entry(b, 'Aldenmar').est).toContain('detrimental');
  });
  it('with a mob HP it is max HP / 15, floor 25, cap 1200', () => {
    const hp = { 'a mid': 9000, 'a tiny': 150, 'a huge': 600000 };
    const m = model({ mobMaxHp: (mob) => hp[mob.toLowerCase()] });
    m.onDetrimental('Aldenmar', 'a mid', 'Slow', T0);
    m.onDetrimental('Aldenmar', 'a tiny', 'Slow', T0);
    m.onDetrimental('Aldenmar', 'a huge', 'Slow', T0);
    const by = Object.fromEntries(m.snapshot(T0).map(l => [l.mob, l.entries[0]]));
    expect(by['a mid'].hate).toBe(BASE + 600);
    expect(by['a tiny'].hate).toBe(BASE + 25);
    expect(by['a huge'].hate).toBe(BASE + 1200);
    expect(by['a mid'].est).not.toContain('detrimental');
  });
  it('the spell\'s own hate wins over the formula', () => {
    const m = model({ spellHate: (n) => (n === 'Terror of Thule' ? 2500 : null), mobMaxHp: () => 9000 });
    m.onDetrimental('Aldenmar', MOB, 'Terror of Thule', T0);
    expect(m.snapshot(T0)[0].entries[0].hate).toBe(BASE + 2500);
  });
  it('a fizzle hands the cast back (down to the floor of 1)', () => {
    const m = model({ mobMaxHp: () => 9000 });
    m.onSwing('Aldenmar', MOB, { hit: true, amount: 100 }, T0);
    const amt = m.onDetrimental('Aldenmar', MOB, 'Slow', T0 + 1000);
    expect(m.snapshot(T0 + 1000)[0].entries[0].hate).toBe(BASE + 50 + amt);
    m.retract('Aldenmar', MOB, amt, T0 + 2000);
    expect(m.snapshot(T0 + 2000)[0].entries[0].hate).toBe(BASE + 50);
  });
});

describe('heal witness', () => {
  function tankAndHealer(m) {
    m.onSwing('Brackwyn', MOB, { hit: true, amount: 1000 }, T0);   // the tank is on the list
    m.onSwing('Brackwyn', MOB2, { hit: true, amount: 1000 }, T0);  // and on a second mob's
  }
  it('adds the expected value (half of 1 + 2/3 of the heal) on every list holding the healed player', () => {
    const b = mk();
    feed(b, 0, `Brackwyn hits ${MOB} for 1000 points of damage.`);
    feed(b, 1, `Brackwyn hits ${MOB2} for 1000 points of damage.`);
    feed(b, 2, `Brackwyn has been healed by Corvale for 900 points.`);
    expect(entry(b, 'Corvale').hate).toBe(BASE + 300.5);
    expect(entry(b, 'Corvale', MOB2).hate).toBe(BASE + 300.5);
    expect(entry(b, 'Corvale').est).toContain('heal');
  });
  it('is capped at 1500 per notice, 800 when the HEALED player is level 50 or under (the mob\'s level does not matter)', () => {
    const m = model({ playerLevel: () => 60 });
    tankAndHealer(m);
    m.onHeal('Corvale', 'Brackwyn', 6000, T0 + 1000);               // 1 + 4000 -> cap 1500 -> half
    const first = m.snapshot(T0 + 1000)[0].entries.find(e => e.name === 'Corvale').hate;
    expect(first).toBe(BASE + 750);
    const lowMob = model({ playerLevel: () => 60, mobLevel: () => 45 });   // a level 60 tank on a level 45 mob: still 1500
    tankAndHealer(lowMob);
    lowMob.onHeal('Corvale', 'Brackwyn', 6000, T0 + 1000);
    expect(lowMob.snapshot(T0 + 1000)[0].entries.find(e => e.name === 'Corvale').hate).toBe(BASE + 750);
    const lowTank = model({ playerLevel: () => 45 });
    tankAndHealer(lowTank);
    lowTank.onHeal('Corvale', 'Brackwyn', 6000, T0 + 1000);
    expect(lowTank.snapshot(T0 + 1000)[0].entries.find(e => e.name === 'Corvale').hate).toBe(BASE + 400);
  });
  it('a heal on someone who is on no list adds nothing', () => {
    const m = model();
    m.onSwing('Brackwyn', MOB, { hit: true, amount: 1000 }, T0);
    expect(m.onHeal('Corvale', 'Nyssara', 900, T0 + 1000)).toBe(0);
    expect(m.snapshot(T0 + 1000)[0].entries.map(e => e.name)).toEqual(['Brackwyn']);
  });
});

describe('taunt', () => {
  it('an attempt adds the taunter at 20 when absent, and only then', () => {
    const b = mk();
    feed(b, 0, `Brackwyn hits ${MOB} for 1000 points of damage.`);
    feed(b, 1, `You attempt to taunt ${MOB}.`);
    expect(entry(b, 'Aldenmar').hate).toBe(20);
    feed(b, 2, `You slash ${MOB} for 100 points of damage.`);
    feed(b, 3, `You attempt to taunt ${MOB}.`);
    expect(entry(b, 'Aldenmar').hate).toBe(20 + 50);
  });
  it('a success (the mob\'s say line, seen by everyone) sets top raw + 10', () => {
    const b = mk();
    feed(b, 0, `Brackwyn hits ${MOB} for 1000 points of damage.`);   // 500
    feed(b, 1, `Corvale hits ${MOB} for 200 points of damage.`);     // 100
    feed(b, 2, `${MOB} says, 'I'll teach you to interfere with me Corvale.'`);
    expect(entry(b, 'Corvale').hate).toBe(BASE + 510);
    expect(listOf(b).top).toBe('Corvale');
  });
  it('already on top it is +10 on top of your own, and the taunter\'s own line for the same taunt counts once', () => {
    const b = mk();
    feed(b, 0, `Brackwyn hits ${MOB} for 1000 points of damage.`);   // 500
    feed(b, 3, `${MOB} says, 'I'll teach you to interfere with me Brackwyn.'`);
    expect(entry(b, 'Brackwyn').hate).toBe(BASE + 510);
    feed(b, 20, `You attempt to taunt ${MOB}.`);                       // Aldenmar absent -> 20
    feed(b, 21, `${MOB} says, 'I'll teach you to interfere with me Aldenmar.'`);
    expect(entry(b, 'Aldenmar').hate).toBe(BASE + 520);                  // 510 + 10
    feed(b, 21, `You have taunted ${MOB}.`);                          // the same taunt, same second
    expect(entry(b, 'Aldenmar').hate).toBe(BASE + 520);
  });
  it('the new lines parse and survive the keep filter, and a player\'s own say does not', () => {
    const say = (who) => `[Wed Sep 30 22:08:03 2026] ${who} says, 'I'll teach you to interfere with me Aldenmar.'`;
    expect(agent.shouldKeep(say(MOB))).toBe(true);
    expect(agent.shouldKeep(say('Brackwyn'))).toBe(false);
    const blur = '[Wed Sep 30 22:08:03 2026] Your mind fogs. Who are my friends? Who are my enemies?... it was all so clear a moment ago...';
    expect(agent.shouldKeep(blur)).toBe(true);
    const ev = agent.parseEvent(say(MOB), agent.parseEqTimestamp(say(MOB)));
    expect(ev).toMatchObject({ type: 'taunt_hit', mob: MOB, target: 'Aldenmar' });
    expect(agent.parseEvent(blur, agent.parseEqTimestamp(blur)).type).toBe('memory_blur');
  });
  // Tribunal 2026-12-13 (Lashing): the three inputs below either threw or wiped a list.
  it('a taunt success on a mob with no list yet does not throw: the taunter lands at 20 + 10', () => {
    const m = model();
    expect(() => m.onTauntSuccess('Aldenmar', MOB, T0)).not.toThrow();
    expect(m.snapshot(T0)[0].entries.find(e => e.name === 'Aldenmar').hate).toBe(BASE + 10);
    expect(m.lists.size).toBe(1);
  });
  it('the mob\'s taunt line counts for a mob this fight has a list for, and an emote shaped like it makes no list', () => {
    const b = mk();
    feed(b, 0, `Brackwyn hits ${MOB} for 400 points of damage.`);           // 20 + 200
    feed(b, 1, `${MOB} says, 'I'll teach you to interfere with me Corvale.'`);
    expect(entry(b, 'Corvale').hate).toBe(BASE + 200 + 10);                  // top raw + 10
    expect(() => feed(b, 2, 'Rethlan x says, \'I\'ll teach you to interfere with me Nyssara.\'')).not.toThrow();
    expect(snap(b).map(l => l.mob)).toEqual([MOB]);                          // no list named after the emote
    expect(entry(b, 'Nyssara')).toBeUndefined();
  });
  it('"Your mind fogs" inside an emote or a chat line is not a Memory Blur and wipes nothing', () => {
    const b = mk();
    feed(b, 0, `You slash ${MOB} for 100 points of damage.`);
    for (const forged of ['Rethlan ] Your mind fogs. Who are my friends?',
      'Rethlan tells the raid,  \'] Your mind fogs. Who are my friends?\'',
      'Rethlan tells the guild, \'] Your mind fogs. Who are my friends?\'']) {
      const l = line(1, forged);
      const ev = agent.parseEvent(l, agent.parseEqTimestamp(l));
      expect(ev && ev.type).not.toBe('memory_blur');
      feed(b, 1, forged);
    }
    expect(entry(b, 'Aldenmar').hate).toBe(BASE + 50);
    expect(b.hate.notes.some(n => n.kind === 'memory_blur')).toBe(false);
  });
});

describe('evade', () => {
  it('subtracts min(level x 10, 500)', () => {
    const m = model();
    m.onSwing('Aldenmar', MOB, { hit: true, amount: 2000 }, T0);   // 1000
    m.onSwing('Brackwyn', MOB, { hit: true, amount: 100 }, T0);    // 50
    m.onEvade('Aldenmar', MOB, 20, T0 + 1000);                     // -200, two haters: no midpoint rule
    expect(m.snapshot(T0 + 1000)[0].entries.find(e => e.name === 'Aldenmar').hate).toBe(BASE + 800);
    m.onEvade('Aldenmar', MOB, 60, T0 + 2000);                     // -500 (capped)
    expect(m.snapshot(T0 + 2000)[0].entries.find(e => e.name === 'Aldenmar').hate).toBe(BASE + 300);
  });
  it('the top hater with more than 2 haters drops to the midpoint of #2 and #3 when that is lower', () => {
    const b = mk();
    feed(b, 0, `You slash ${MOB} for 2000 points of damage.`);       // 1000
    feed(b, 1, `Brackwyn hits ${MOB} for 100 points of damage.`);    // 50
    feed(b, 2, `Corvale hits ${MOB} for 60 points of damage.`);      // 30
    feed(b, 3, 'You have momentarily ducked away from the main combat.');
    expect(entry(b, 'Aldenmar').hate).toBe(BASE + 40);
    expect(listOf(b).top).toBe('Brackwyn');
  });
  it('a rogue who was not on top only loses the subtraction', () => {
    const m = model();
    m.onSwing('Brackwyn', MOB, { hit: true, amount: 4000 }, T0);   // 2000
    m.onSwing('Aldenmar', MOB, { hit: true, amount: 1000 }, T0);   // 500
    m.onSwing('Corvale', MOB, { hit: true, amount: 100 }, T0);     // 50
    m.onEvade('Aldenmar', null, 30, T0 + 1000);                    // -300 on every list that holds them
    expect(m.snapshot(T0 + 1000)[0].entries.find(e => e.name === 'Aldenmar').hate).toBe(BASE + 200);
  });
});

describe('memory blur', () => {
  it('wipes the list of the mob most recently damaged, and marks the guess', () => {
    const b = mk();
    feed(b, 0, `You slash ${MOB} for 100 points of damage.`);
    feed(b, 1, `Brackwyn hits ${MOB2} for 100 points of damage.`);
    feed(b, 2, 'Your mind fogs. Who are my friends? Who are my enemies?... it was all so clear a moment ago...');
    expect(listOf(b, MOB2)).toBeUndefined();
    expect(listOf(b, MOB)).toBeDefined();
    expect(b.hate.notes.find(n => n.kind === 'memory_blur')).toMatchObject({ est: true });
    expect(b.events.some(e => e.type === 'memory_blur')).toBe(false);   // never uploaded
  });
  it('names the mob when the model is told', () => {
    const m = model();
    m.onSwing('Aldenmar', MOB, { hit: true, amount: 100 }, T0);
    m.onSwing('Aldenmar', MOB2, { hit: true, amount: 100 }, T0);
    m.onMemoryBlur(MOB, T0 + 1000);
    expect(m.snapshot(T0 + 1000).map(l => l.mob)).toEqual([MOB2]);
  });
});

describe('player death', () => {
  it('removes the player from every list', () => {
    const b = mk();
    feed(b, 0, `Brackwyn hits ${MOB} for 100 points of damage.`);
    feed(b, 1, `Brackwyn hits ${MOB2} for 100 points of damage.`);
    feed(b, 2, `Corvale hits ${MOB} for 100 points of damage.`);
    feed(b, 3, `Brackwyn has been slain by ${MOB}!`);
    expect(entry(b, 'Brackwyn')).toBeUndefined();
    expect(entry(b, 'Brackwyn', MOB2)).toBeUndefined();
    expect(entry(b, 'Corvale').hate).toBe(BASE + 50);
  });
});

describe('mob death', () => {
  it('deletes that mob\'s list and leaves the others', () => {
    const b = mk();
    feed(b, 0, `You slash ${MOB} for 100 points of damage.`);
    feed(b, 1, `You slash ${MOB2} for 100 points of damage.`);
    feed(b, 2, `You have slain ${MOB}!`);
    expect(listOf(b, MOB)).toBeUndefined();
    expect(listOf(b, MOB2)).toBeDefined();
  });
});

describe('own zoning', () => {
  it('clears every list the observer could see', () => {
    const b = mk();
    feed(b, 0, `You slash ${MOB} for 100 points of damage.`);
    feed(b, 1, `Brackwyn hits ${MOB2} for 100 points of damage.`);
    expect(snap(b).length).toBe(2);
    feed(b, 5, 'LOADING, PLEASE WAIT...');
    expect(snap(b)).toEqual([]);
  });
  it('does not touch the old threat meter\'s damage numbers', () => {
    const b = mk();
    feed(b, 0, `You slash ${MOB} for 100 points of damage.`);
    const dmg = b.threatBy.get('Aldenmar').dmg;
    feed(b, 5, 'LOADING, PLEASE WAIT...');
    expect(b.threatBy.get('Aldenmar').dmg).toBe(dmg);
  });
});

describe('damage shields', () => {
  it('add nothing', () => {
    const b = mk();
    feed(b, 0, `You slash ${MOB} for 100 points of damage.`);
    feed(b, 1, `${MOB} is pierced by Brackwyn's thorns for 14 points of non-melee damage.`);
    expect(listOf(b).entries.map(e => e.name)).toEqual(['Aldenmar']);
  });
});

describe('timeout', () => {
  it('drops an entry that has added no hate for 10 minutes, lazily, and keeps the others', () => {
    const m = model();
    m.onSwing('Aldenmar', MOB, { hit: true, amount: 100 }, T0);
    m.onSwing('Brackwyn', MOB, { hit: true, amount: 100 }, T0 + 9 * 60 * 1000);
    expect(m.snapshot(T0 + 9.5 * 60 * 1000)[0].entries.map(e => e.name).sort()).toEqual(['Aldenmar', 'Brackwyn']);
    expect(m.snapshot(T0 + 11 * 60 * 1000)[0].entries.map(e => e.name)).toEqual(['Brackwyn']);
    expect(m.snapshot(T0 + 20 * 60 * 1000)).toEqual([]);
  });
  it('a negative add does not refresh the clock', () => {
    const m = model();
    m.onSwing('Aldenmar', MOB, { hit: true, amount: 100 }, T0);
    m.onSwing('Brackwyn', MOB, { hit: true, amount: 100 }, T0);
    m.onEvade('Aldenmar', MOB, 5, T0 + 9 * 60 * 1000);
    expect(m.snapshot(T0 + 11 * 60 * 1000)).toEqual([]);
  });
});

describe('pets', () => {
  it('a pet has its own entry, and adding it adds its owner at 0', () => {
    const b = mk();
    b.petLeaders.kebantik = '__SELF__';
    feed(b, 0, `Kebantik hits ${MOB} for 40 points of damage.`);
    expect(entry(b, 'Kebantik').hate).toBe(BASE + 20);
    expect(entry(b, 'Kebantik').pet_owner).toBe('Aldenmar');
    expect(entry(b, 'Aldenmar').hate).toBe(BASE);
    expect(entry(b, 'Aldenmar').est).toContain('baseline');
  });
});

describe('floor and ranking', () => {
  it('every add floors an entry at 1', () => {
    const m = model();
    m.onSwing('Aldenmar', MOB, { hit: true, amount: 20 }, T0);   // 10
    m.onEvade('Aldenmar', MOB, 50, T0 + 1000);                   // -500
    expect(m.snapshot(T0 + 1000)[0].entries[0].hate).toBe(1);
  });
  it('entries sort by hate, and the rampage order is the order they were first added', () => {
    const b = mk();
    feed(b, 0, `Corvale hits ${MOB} for 100 points of damage.`);
    feed(b, 1, `You slash ${MOB} for 600 points of damage.`);
    feed(b, 2, `Brackwyn hits ${MOB} for 300 points of damage.`);
    const l = listOf(b);
    expect(l.entries.map(e => e.name)).toEqual(['Aldenmar', 'Brackwyn', 'Corvale']);
    expect(l.top).toBe('Aldenmar');
    expect(l.rampage).toEqual(['Corvale', 'Aldenmar', 'Brackwyn']);
  });
});

describe('/api/state and /api/hate', () => {
  it('GET /api/hate serves the raw lists; /api/state does not carry them (about 77 KB a poll for nothing)', async () => {
    const { readSource, stripJs, AGENT_INDEX } = await import('./_source-slice.js');
    const src = stripJs(readSource(AGENT_INDEX));
    expect(src).not.toMatch(/\bhate: _hateSnapshotLive\(\),/);
    expect(src).toMatch(/hateView: _hateViewLive\(/);
    expect(src).toMatch(/req\.url\.split\('\?'\)\[0\] === '\/api\/hate'/);
  });
  it('_hateSnapshotLive returns an array', () => {
    expect(Array.isArray(agent._hateSnapshotLive())).toBe(true);
  });
});

describe('swing estimate: the mean of recent normal hits', () => {
  const hateAfter = (m, p = 'Aldenmar') => m.snapshot(T0 + 60000)[0].entries.find(e => e.name === p).hate;
  it('uses the first hit until three are seen, then the mean of the window', () => {
    const m = model({ swingK: () => 1 });
    [100, 120, 100, 120].forEach((h, i) => m.onSwing('Aldenmar', MOB, { hit: true, amount: h }, T0 + i * 1000));
    expect(hateAfter(m)).toBe(BASE + 100 + 100 + 107 + 110);
  });
  it('a hit far above the recent mean (a crit, a double hit) is not priced into later swings', () => {
    const m = model({ swingK: () => 1 });
    for (let i = 0; i < 5; i++) m.onSwing('Aldenmar', MOB, { hit: true, amount: 100 }, T0 + i * 1000);
    m.onSwing('Aldenmar', MOB, { hit: true, amount: 1000 }, T0 + 5000);   // priced at the mean (100), not at 1000
    m.onSwing('Aldenmar', MOB, { hit: false, amount: 0 }, T0 + 6000);     // a miss: still 100
    expect(hateAfter(m)).toBe(BASE + 700);
  });
  it('a flagged critical hit, before or after its damage line, stays out of the window', () => {
    const m = model({ swingK: () => 1 });
    for (let i = 0; i < 4; i++) m.onSwing('Aldenmar', MOB, { hit: true, amount: 100 }, T0 + i * 3000);
    m.noteCrit('Aldenmar', T0 + 13000);                                    // the crit line comes first
    m.onSwing('Aldenmar', MOB, { hit: true, amount: 190 }, T0 + 13500);    // its damage line: not a typical hit
    m.onSwing('Aldenmar', MOB, { hit: true, amount: 190 }, T0 + 20000);    // a later 190 is not a crit and joins
    m.noteCrit('Aldenmar', T0 + 20500);                                    // ... unless the crit line follows it
    expect(m._typicalHit('Aldenmar')).toBe(100);
  });
  it('a step up in real damage is adopted after 3 in a row; a lone spike among normal hits is still excluded', () => {
    const m = model({ swingK: () => 1 });
    for (let i = 0; i < 5; i++) m.onSwing('Aldenmar', MOB, { hit: true, amount: 100 }, T0 + i * 1000);
    m.onSwing('Aldenmar', MOB, { hit: true, amount: 400 }, T0 + 5000);
    expect(m._typicalHit('Aldenmar')).toBe(100);                           // one 400 among 100s: excluded
    m.onSwing('Aldenmar', MOB, { hit: true, amount: 100 }, T0 + 6000);     // a normal hit resets the run
    for (let i = 0; i < 6; i++) m.onSwing('Aldenmar', MOB, { hit: true, amount: 400 }, T0 + 7000 + i * 1000);
    expect(m._typicalHit('Aldenmar')).toBe(400);                           // 400s became the new normal
  });
  it('a first line that is a crit still seeds the estimate from the next normal hit', () => {
    const m = model({ swingK: () => 1 });
    m.noteCrit('Aldenmar', T0);
    m.onSwing('Aldenmar', MOB, { hit: true, amount: 300 }, T0 + 100);      // the crit's damage line: skipped
    expect(m._typicalHit('Aldenmar')).toBe(0);
    m.onSwing('Aldenmar', MOB, { hit: true, amount: 120 }, T0 + 20000);
    expect(m._typicalHit('Aldenmar')).toBe(120);
  });
  it('the hit-window map stays bounded when crit lines name many attackers', () => {
    const m = model({ swingK: () => 1 });
    for (let i = 0; i < 1000; i++) m.noteCrit('an npc ' + i, T0 + i);
    expect(m.recentHits.size).toBeLessThanOrEqual(300);
  });
  it('the window resets when a mob dies, when the observer zones, and when the player dies', () => {
    for (const reset of [(m) => m.onMobDeath(MOB), (m) => m.onSelfZone('Aldenmar', []), (m) => m.onPlayerDeath('Aldenmar', T0 + 5000)]) {
      const m = model({ swingK: () => 1 });
      for (let i = 0; i < 4; i++) m.onSwing('Aldenmar', MOB, { hit: true, amount: 400 }, T0 + i * 1000);
      reset(m);
      m.onSwing('Aldenmar', MOB2, { hit: true, amount: 50 }, T0 + 10000);
      expect(m._typicalHit('Aldenmar')).toBe(50);
    }
  });
  it('keeps at most 20 hits and is not moved by an old big one', () => {
    const m = model({ swingK: () => 1 });
    m.onSwing('Aldenmar', MOB, { hit: true, amount: 100 }, T0);
    for (let i = 1; i <= 20; i++) m.onSwing('Aldenmar', MOB, { hit: true, amount: 100 + (i % 2) * 20 }, T0 + i * 1000);
    expect(m.recentHits.get('Aldenmar').hits.length).toBe(20);
  });
  it('the default k is 0.63 and hate_swing_k changes it at runtime', () => {
    const m = new agent.HateModel({ spellHate: () => null, mobMaxHp: () => null, mobLevel: () => null });
    m.onSwing('Aldenmar', MOB, { hit: true, amount: 100 }, T0);
    expect(m.snapshot(T0)[0].entries[0].hate).toBe(BASE + 63);
    agent._applyTuningResponse({ tuning: { hate_swing_k: 1 } });
    try {
      m.onSwing('Aldenmar', MOB, { hit: true, amount: 100 }, T0 + 1000);
      expect(m.snapshot(T0 + 1000)[0].entries[0].hate).toBe(BASE + 63 + 100);
    } finally { agent._applyTuningResponse({ tuning: {} }); }
  });
  it('a worked example: 20 hits of 100-140 and one 300 crit, priced per swing at k 0.63', () => {
    const m = new agent.HateModel({ spellHate: () => null, mobMaxHp: () => null, mobLevel: () => null });
    const hits = Array.from({ length: 21 }, (_, i) => (i === 10 ? 300 : 100 + (i % 3) * 20));
    hits.forEach((h, i) => m.onSwing('Aldenmar', MOB, { hit: true, amount: h }, T0 + i * 1000));
    const hate = m.snapshot(T0 + 30000)[0].entries[0].hate;
    const old = hits.reduce((a, _, i) => a + Math.round(Math.max(...hits.slice(0, i + 1)) * 0.5), 0);
    expect(old).toBeGreaterThan(hate * 1.4);      // the old max x 0.5 priced every later swing at the crit
    expect(hate).toBeLessThan(21 * 140 * 0.63 + BASE + 40);
  });
});

describe('the 20 baseline', () => {
  it('a new entry starts at 20, marked baseline until real hate lands; the mark then goes', () => {
    const m = model();
    m.onSwing('Aldenmar', MOB, { hit: false, amount: 0 }, T0);   // a miss before any hit adds nothing
    let e = m.snapshot(T0)[0].entries[0];
    expect(e.hate).toBe(20);
    expect(e.est).toContain('baseline');
    m.onSwing('Aldenmar', MOB, { hit: true, amount: 100 }, T0 + 1000);
    e = m.snapshot(T0 + 1000)[0].entries[0];
    expect(e.hate).toBe(20 + 50);
    expect(e.est).not.toContain('baseline');
  });
  it('a taunt attempt on an absent taunter lands on 20 once, not 40', () => {
    const m = model();
    m.onTauntAttempt('Aldenmar', MOB, T0);
    m.onTauntAttempt('Aldenmar', MOB, T0 + 1000);
    expect(m.snapshot(T0 + 1000)[0].entries[0].hate).toBe(20);
  });
  it('the snapshot keeps its shape', () => {
    const m = model();
    m.onSwing('Aldenmar', MOB, { hit: true, amount: 100 }, T0);
    const s = m.snapshot(T0)[0];
    expect(Object.keys(s).sort()).toEqual(['entries', 'last_ms', 'mob', 'own_melee_source', 'rampage', 'top']);
    expect(Object.keys(s.entries[0]).sort()).toEqual(['damage', 'est', 'hate', 'name', 'pet_owner']);
  });
});

describe('healer hate', () => {
  it('a healer with no entry on a mob the healed tank is on gets one above the baseline', () => {
    const m = model({ playerLevel: () => 65 });
    m.onSwing('Brackwyn', MOB, { hit: true, amount: 1000 }, T0);   // the tank is on the list; the cleric is not
    expect(m.snapshot(T0)[0].entries.find(e => e.name === 'Corvale')).toBeUndefined();
    expect(m.onHeal('Corvale', 'Brackwyn', 900, T0 + 1000)).toBe(1);
    const c = m.snapshot(T0 + 1000)[0].entries.find(e => e.name === 'Corvale');
    expect(c.hate).toBeGreaterThan(20);
    expect(c.est).toContain('heal');
  });
});
