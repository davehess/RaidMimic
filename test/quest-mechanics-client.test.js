// Script-only boss mechanics, the client half (agent lookup + Mob Info chips). Split from quest-mechanics.test.js so the
// data half (detector, dataset, catalog route) can run on main, where the agent and overlay change only arrive with the
// next stable Mimic cut. The guild lead, raid night 2026-12-02: "Warlord Gintolaken doesn't show that he has a memory blur".
//
// Run: npx vitest run test/quest-mechanics-client.test.js
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT, sliceBlock, evalBlock, stripJs } from './_source-slice.js';

const require = createRequire(import.meta.url);

describe('agent lookup', () => {
  let agent;
  beforeAll(() => { agent = require('../packages/wolfpack-logsync/index.js'); });
  beforeEach(() => { agent._questScriptedResetForTest(); });
  const load = () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qm-'));
    const f = path.join(tmp, 'q.json');
    const d = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'quest-scripted.json'), 'utf8'));
    fs.writeFileSync(f, JSON.stringify({ entries: d.spawns.slice(0, 1), mechanics: d.mechanics }));
    expect(agent.loadQuestScriptedFromDisk(f)).toBe(true);
    fs.rmSync(tmp, { recursive: true, force: true });
  };
  it('nothing without the dataset', () => { expect(agent.scriptMechanicsFor('Warlord Gintolaken', 222)).toBe(null); });
  it('finds him by name in Plane of Earth B (zone 222), however the log spells it', () => {
    load();
    expect(agent.scriptMechanicsFor('Warlord Gintolaken', 222).map((m) => m.type).sort()).toEqual(['hate_drop', 'hate_wipe', 'reset_heal']);
    expect(agent.scriptMechanicsFor('#Warlord_Gintolaken', 222)).not.toBe(null);
  });
  it('not in another zone, and not for another mob', () => {
    load();
    expect(agent.scriptMechanicsFor('Warlord Gintolaken', 215)).toBe(null);
    expect(agent.scriptMechanicsFor('a decaying skeleton', 222)).toBe(null);
  });
  // Encounter-script rows (poair/encounters/Xegony.lua @ 05a3ec0e): exact npc_id, name may be missing.
  const XEG = { type: 'hate_drop', removes: true, every_s: 15, near: { npc: 'Xegony the Queen of Air', npc_id: 215056, within: 30, pct_to: 1 }, script: 'poair/encounters/Xegony.lua:167' };
  const loadRows = (mechanics) => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qm-'));
    const f = path.join(tmp, 'q.json');
    fs.writeFileSync(f, JSON.stringify({ entries: [], mechanics }));
    expect(agent.loadQuestScriptedFromDisk(f)).toBe(true);
    fs.rmSync(tmp, { recursive: true, force: true });
  };
  it('an npc id match wins, even for a row with no name or another name for the same mob', () => {
    loadRows([{ zone: 'poair', npc_id: 215049, npc_name: null, script: 'poair/encounters/Xegony.lua', mechanics: [XEG] }]);
    expect(agent.scriptMechanicsFor('An Air Phoenix Scout', 215, 215049)).toEqual([XEG]);
    expect(agent.scriptMechanicsFor('An Air Phoenix Scout', null, 215049)).toEqual([XEG]);
    expect(agent.scriptMechanicsFor('An Air Phoenix Scout', 215)).toBe(null);          // no id, no name on the row
    expect(agent.scriptMechanicsFor('An Air Phoenix Scout', 215, 215050)).toBe(null);  // another id
  });
  it('without an id it still falls back to name + zone', () => {
    loadRows([{ zone: 'poair', npc_id: 215053, npc_name: 'Muzlakh the Chosen', script: 'poair/encounters/Xegony.lua', mechanics: [XEG] }]);
    expect(agent.scriptMechanicsFor('Muzlakh the Chosen', 215)).toEqual([XEG]);
    expect(agent.scriptMechanicsFor('Muzlakh the Chosen', 222)).toBe(null);
  });
  it('both Mob Info builders send it', () => {
    const s = stripJs(fs.readFileSync(path.join(ROOT, 'packages', 'wolfpack-logsync', 'index.js'), 'utf8'));
    expect(s).toMatch(/script_mechanics:\s*scriptMechanicsFor\(e\.name, zone, cached && cached\.mob \? cached\.mob\.id : null\)/);
    expect(s).toMatch(/script_mechanics:\s*scriptMechanicsFor\(st\.target_name, myZoneId, cached && cached\.mob \? cached\.mob\.id : null\)/);
  });
});

describe('Mob Info chips', () => {
  const html = fs.readFileSync(path.join(ROOT, 'apps', 'mimic', 'mobinfo.html'), 'utf8');
  const esc = sliceBlock(html, '  function esc(s){', '\n');
  const block = sliceBlock(html, '  function scriptChips(list){', '    return out;\n  }\n');
  const { scriptChips } = evalBlock(esc + block, ['scriptChips']);
  const g = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'quest-scripted.json'), 'utf8')).mechanics.find((r) => r.npc_name === 'Warlord Gintolaken').mechanics;

  it('says each trick in a few plain words', () => {
    const h = scriptChips(g);
    expect(h).toContain(">Drops target's hate to 1% · ~53 s, random<");
    expect(h).toContain('>Wipes hate if pulled below x −137<');
    expect(h).toContain('>Warps home, heals 30% if it loses you · always under 50% HP<');
    expect((h.match(/class="chip warn"/g) || []).length).toBe(3);
  });
  it('an encounter add: removed from hate every ~15 s, set to 1 near Xegony', () => {
    const x = { type: 'hate_drop', removes: true, every_s: 15, near: { npc: 'Xegony the Queen of Air', npc_id: 215056, within: 30, pct_to: 1 }, script: 'poair/encounters/Xegony.lua:167' };
    const h = scriptChips([x]);
    expect(h).toContain(">Drops target's hate · ~15 s, random (off the list; near Xegony: to 1)<");
    expect(h).toContain('poair/encounters/Xegony.lua:167');
    expect(scriptChips([{ type: 'hate_drop', removes: true, every_s: 60, script: 'codecay/x.lua:28' }])).toContain(">Drops target's hate · ~60 s, random<");
    expect(scriptChips([{ type: 'hate_drop', removes: true, script: 'x:1' }])).toBe('');
  });
  it('the tooltip cites the script line', () => {
    expect(scriptChips(g)).toContain('poearthb/#Warlord_Gintolaken.lua:41');
  });
  it('draws nothing for null, junk or an unknown type', () => {
    expect(scriptChips(null)).toBe('');
    expect(scriptChips([null, { type: 'x' }, { type: 'hate_drop', pct: 0, every_s: 5 }])).toBe('');
  });
  it('the Stats tab paints them', () => {
    expect(stripJs(html)).toMatch(/chips \+= scriptChips\(mi\.script_mechanics\);/);
  });
});
