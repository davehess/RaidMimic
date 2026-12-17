// Script-only boss mechanics (the guild lead, raid night 2026-12-02: "Warlord Gintolaken doesn't show that he has a
// memory blur, but he did it multiple times"): the detector on the real script, the shipped dataset and the bot's catalog
// route. The agent lookup and Mob Info chips are in quest-mechanics-client.test.js (they ship with Mimic). The fixture is
// the server's own script text (SecretsOTheP/quests @ 05a3ec0e, poearthb/#Warlord_Gintolaken.lua).
//
// Run: npx vitest run test/quest-mechanics.test.js
import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './_source-slice.js';

const require = createRequire(import.meta.url);
const { detectMechanics } = require('../scripts/quest-mechanics');
const GINTO = fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'quest-scripts', 'poearthb_Warlord_Gintolaken.lua'), 'utf8');
const REL = 'poearthb/#Warlord_Gintolaken.lua';

describe('detectMechanics on the real Gintolaken script', () => {
  const found = detectMechanics(GINTO, REL);
  const of = (t) => found.filter((m) => m.type === t);

  it('finds the hate drop: 1% of the target\'s hate, 1/45 a second on a 1 s timer = every ~45 s', () => {
    expect(of('hate_drop')).toEqual([{ type: 'hate_drop', pct: 1, every_s: 45, script: REL + ':41' }]);
  });
  it('finds the leash: hate wiped past x -137', () => {
    expect(of('hate_wipe')).toEqual([{ type: 'hate_wipe', axis: 'x', op: '<', value: -137, script: REL + ':30' }]);
  });
  it('finds the reset: warps home and heals 30% (always under 50% HP)', () => {
    expect(of('reset_heal')).toEqual([{ type: 'reset_heal', pct: 30, below_hp_pct: 50, script: REL + ':20' }]);
  });
  it('the cited lines are the calls themselves', () => {
    const lines = GINTO.split('\n');
    expect(lines[40]).toMatch(/SetHate\(/);
    expect(lines[29]).toMatch(/WipeHateList\(/);
    expect(lines[19]).toMatch(/SetHP\(/);
  });
  it('a comment cannot satisfy it', () => {
    const commented = GINTO.split('\n').map((l) => (/SetHate\(|WipeHateList\(|SetHP\(/.test(l) ? '-- ' + l : l)).join('\n');
    expect(detectMechanics(commented, REL)).toEqual([]);
  });
});

// An encounter script hands one handler to a LIST of npcs (poair/encounters/Xegony.lua @ 05a3ec0e): the six waves'
// named + unnamed types (a table loop over t[1]/t[2]), plus direct constants. Ids are exact; names come from the
// constant's trailing comment.
describe('detectEncounterMechanics on the real Xegony encounter script', () => {
  const { detectEncounterMechanics } = require('../scripts/quest-mechanics');
  const XEG = fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'quest-scripts', 'poair_encounters_Xegony.lua'), 'utf8');
  const EREL = 'poair/encounters/Xegony.lua';
  const { rows, skipped } = detectEncounterMechanics(XEG, EREL);
  const byId = Object.fromEntries(rows.map((r) => [r.npc_id, r]));
  const NEAR = { npc: 'Xegony the Queen of Air', npc_id: 215056, within: 30, pct_to: 1 };

  it('lists all 15 adds: six named + six unnamed wave types, Prismatic, High Councilman, Muzlakh', () => {
    expect(rows.map((r) => r.npc_id).sort()).toEqual([
      215004, 215005, 215047, 215048, 215049, 215050, 215051, 215052, 215053,
      215403, 215404, 215405, 215406, 215407, 215408,
    ]);
    expect(rows.length).toBe(15);   // 6 named + 6 unnamed (table loop) + 3 direct constants
    expect(skipped).toEqual([]);
  });
  it('names them from the constants\' comments (# and underscores stripped)', () => {
    expect(byId[215053].npc_name).toBe('Muzlakh the Chosen');
    expect(byId[215005].npc_name).toBe('High Councilman of the Queen');
    expect(byId[215004].npc_name).toBe('A Prismatic Guardian of Xegony');
    expect(byId[215404].npc_name).toBe('Nuquernal Belegrodian');   // wave named, via t[1]
    expect(byId[215047].npc_name).toBe('A Djinni Air Defender');    // wave unnamed, via t[2]
  });
  it('every one: random drop every ~15 s that removes from hate, but only sets it to 1 within 30 of Xegony', () => {
    for (const r of rows) {
      expect(r.mechanics).toEqual([{ type: 'hate_drop', removes: true, every_s: 15, near: NEAR, script: EREL + ':167' }]);
    }
  });
  it('the cited line is the RemoveFromHateList call, and Xegony herself gets nothing', () => {
    expect(XEG.split('\n')[166]).toMatch(/RemoveFromHateList\(/);
    expect(byId[215056]).toBeUndefined();
  });
  it('a comment cannot satisfy it', () => {
    const commented = XEG.split('\n').map((l) => (/RemoveFromHateList\(/.test(l) ? '-- ' + l : l)).join('\n');
    expect(detectEncounterMechanics(commented, EREL).rows).toEqual([]);
  });
  it('without the near-Xegony branch the same drop is listed with no `near`', () => {
    const plain = XEG.split('\n').map((l) => (/CalculateDistance\(/.test(l) ? l.replace(/ and xegony:CalculateDistance.*\) < 30/, '') : l)).join('\n');
    const r = detectEncounterMechanics(plain, EREL).rows;
    expect(r.length).toBe(15);
    expect(r[0].mechanics[0].near).toBeUndefined();
  });
  it('an id it cannot resolve is skipped and reported, not guessed', () => {
    const lua = 'function AddTimer(e)\n\tif e.timer == "drophate" then\n\t\tif math.random() < 0.0666 then\n\t\t\te.self:RemoveFromHateList(t);\n\t\tend\n\tend\nend\n'
      + 'eq.set_timer("drophate", 1000)\nfunction event_encounter_load(e)\n\teq.register_npc_event("X", Event.timer, SOME_FN(), AddTimer);\nend\n';
    const out = detectEncounterMechanics(lua, 'z/encounters/x.lua');
    expect(out.rows).toEqual([]);
    expect(out.skipped.length).toBe(1);
  });
});

describe('detectMechanics skips what it cannot read', () => {
  it('a wipe under two tests is not a single leash line', () => {
    const lua = 'function event_timer(e)\n\tif ( e.self:GetX() > -260 and e.self:GetZ() < 0 ) then\n\t\te.self:WipeHateList();\n\tend\nend';
    expect(detectMechanics(lua, 'z/x.lua')).toEqual([]);
  });
  it('a hate drop whose chance is not a literal is skipped', () => {
    const lua = 'eq.set_timer("drophate", 1000)\nfunction event_timer(e)\n\tif e.timer == "drophate" then\n\t\tif math.random() < CHANCE then\n\t\t\te.self:SetHate(t, math.max(1, math.floor(hate * 0.01)));\n\t\tend\n\tend\nend';
    expect(detectMechanics(lua, 'z/x.lua')).toEqual([]);
  });
  it('reads the timer period: 0.05 on a 1 s timer is every 20 s, 0.01666 is every 60 s', () => {
    const mk = (p) => 'eq.set_timer("drophate", 1000)\nfunction event_timer(e)\n\tif e.timer == "drophate" then\n\t\tif math.random() < ' + p + ' then\n\t\t\te.self:SetHate(t, math.max(1, math.floor(hate * 0.05)));\n\t\tend\n\tend\nend';
    expect(detectMechanics(mk('0.05'), 'z/x.lua')[0]).toMatchObject({ pct: 5, every_s: 20 });
    expect(detectMechanics(mk('0.01666'), 'z/x.lua')[0]).toMatchObject({ pct: 5, every_s: 60 });
  });
  it('a timer re-armed at math.random(45000, 60000) with no chance test is a hate drop every ~53 s (2026-12-15 shape)', () => {
    const lua = 'function event_timer(e)\n\tif ( e.timer == "drophate") then\n\t\teq.set_timer("drophate", math.random(45000, 60000));\n\t\tlocal hate = 5\n\t\te.self:SetHate(t, math.max(1, math.floor(hate * 0.01)));\n\tend\nend';
    expect(detectMechanics(lua, 'z/x.lua')).toEqual([{ type: 'hate_drop', pct: 1, every_s: 53, script: 'z/x.lua:5' }]);
  });
});

describe('shipped dataset', () => {
  const d = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'quest-scripted.json'), 'utf8'));
  it('carries Gintolaken, and every entry has a cite', () => {
    const g = d.mechanics.find((r) => r.zone === 'poearthb' && r.npc_name === 'Warlord Gintolaken');
    expect(g.mechanics.map((m) => m.type).sort()).toEqual(['hate_drop', 'hate_wipe', 'reset_heal']);
    for (const r of d.mechanics) for (const m of r.mechanics) expect(m.script).toMatch(/^[a-z0-9_]+\/.+\.lua:\d+$/);
  });
  it('carries the Xegony add list by npc id, each with a cite into the encounter script', () => {
    const x = d.mechanics.filter((r) => r.script === 'poair/encounters/Xegony.lua');
    expect(x.length).toBe(15);
    expect(x.find((r) => r.npc_id === 215053).npc_name).toBe('Muzlakh the Chosen');
    for (const r of x) expect(r.mechanics[0]).toMatchObject({ type: 'hate_drop', removes: true, every_s: 53, near: { npc_id: 215056, within: 30, pct_to: 1 }, script: 'poair/encounters/Xegony.lua:166' });
  });
  it('the public catalog route serves it', () => {
    const { load } = require('../utils/questScriptedCatalog');
    expect(JSON.parse(load().body).mechanics.length).toBe(d.mechanics.length);
  });
});
