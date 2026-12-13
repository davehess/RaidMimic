// test/dressed-figures.test.js — My replay's figures wear their real armour dye (slice 1).
//
// The Zeal fork sends `appearance` on raid (type 5) and group (type 6) entries for a raider running /pipeverbose. The agent
// keeps it with the looks it already holds for the local replay (<local>/looks.json) and serves it on
// GET /api/local/track/looks; Figures3D multiplies each dyed slot's materials by its tint. Local only: nothing is uploaded,
// and the website still draws spheres (DECISIONS §220).
//
// Run: npx vitest run test/dressed-figures.test.js

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { stripJs, ROOT } from './_source-slice.js';
import { slotOfName, tintRgb, tintsForNames, SLOT_PARTS } from '../web/app/spectator/replay/figureTint.ts';

const require = createRequire(import.meta.url);
const agent = require('../packages/wolfpack-logsync/index.js');

let dir;
let savedDir;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wp-dress-'));
  savedDir = process.env.WP_LOCAL_DIR;
  process.env.WP_LOCAL_DIR = path.join(dir, 'local');
  agent._looksResetForTest();
});
afterEach(() => {
  agent._looksResetForTest();
  if (savedDir === undefined) delete process.env.WP_LOCAL_DIR; else process.env.WP_LOCAL_DIR = savedDir;
  fs.rmSync(dir, { recursive: true, force: true });
});

const entry = (name, over = {}) => ({
  name, class: 'Cleric', group: '1', level: '60', spawn_id: 321, zone_id: 202, loc: { x: 1, y: 2, z: 3 },
  appearance: {
    race: 6, gender: 1, texture: 0, size: 5.5, face: 2, hair_style: 3, hair_color: 4, beard_style: 0, beard_color: 0,
    equipment: [11, 22, 33, 44, 55, 66, 77, 1001, 1002],
    equipment_colors: [0xff0000, 0x00ff00, 0, 0x123456, 0xff0000ff & 0xffffff, 0, 0x7f7f7f],
    ...over,
  },
});
const sample = (...members) => ({ data: JSON.stringify(members) });
const looks = () => agent._localTrackLooks().body.looks;

describe('agent: appearance from Zeal type 5 / 6 entries', () => {
  it('keeps race, gender, armour material and tint, and serves them with the looks', () => {
    expect(agent._looksNoteZealSample(sample(entry('Aldenmar')))).toBe(true);
    const [race, gender, ap] = looks().aldenmar;
    expect([race, gender]).toEqual([6, 1]);
    expect(ap.mat).toEqual([11, 22, 33, 44, 55, 66, 77]);
    expect(ap.tint).toEqual([0xff0000, 0x00ff00, 0, 0x123456, 0x0000ff, 0, 0x7f7f7f]);
    expect([ap.prim_it, ap.sec_it]).toEqual([1001, 1002]);
    expect([ap.face, ap.hair_style, ap.hair_color, ap.size, ap.spawn_id, ap.zone_id]).toEqual([2, 3, 4, 5.5, 321, 202]);
  });

  it('reads group entries the same way, and ignores raiders with no appearance', () => {
    const plain = { name: 'Brackwyn', class: 'Warrior', loc: { x: 0, y: 0, z: 0 } };
    agent._looksNoteZealSample(sample(plain, entry('Corvale', { race: 1, gender: 0 })));
    expect(looks().brackwyn).toBeUndefined();
    expect(looks().corvale[0]).toBe(1);
    expect(looks().corvale[2].mat).toHaveLength(7);
  });

  it('masks a tint to 24 bits and drops junk instead of throwing', () => {
    agent._looksNoteZealSample(sample(entry('Rethlan', { equipment_colors: [0xffff0000, 'x', null, -1, 1.5, undefined, 0] , equipment: [1, 2] })));
    const ap = looks().rethlan[2];
    expect(ap.tint[0]).toBe(0xff0000);          // the 0xAA byte above the colour is dropped
    expect(ap.tint[3]).toBe(0xffffff);          // -1 & 0xffffff
    expect(ap.tint[1]).toBe(0);
    expect(ap.mat.slice(0, 2)).toEqual([1, 2]);
    expect(agent._looksNoteZealSample({ data: '{not json' })).toBe(false);
    expect(agent._looksNoteZealSample({ data: '[{"name":"Nyssara","appearance":5}]' })).toBe(false);
  });

  it('an unchanged look writes nothing; a changed dye does', () => {
    const file = path.join(process.env.WP_LOCAL_DIR, 'looks.json');
    expect(agent._looksNoteZealSample(sample(entry('Zarrin')))).toBe(true);
    agent._looksFlush();
    expect(fs.existsSync(file)).toBe(true);
    fs.rmSync(file);
    // the same look again, seen elsewhere: not a change, so nothing to rewrite
    const moved = entry('Zarrin'); moved.spawn_id = 999; moved.zone_id = 5; moved.loc.x = 500;
    expect(agent._looksNoteZealSample(sample(moved))).toBe(false);
    agent._looksFlush();
    expect(fs.existsSync(file), 'unchanged look must not rewrite looks.json').toBe(false);
    // a re-dyed chest is a change
    const dyed = entry('Zarrin', { equipment_colors: [0xff0000, 0x0000ff, 0, 0x123456, 0x0000ff, 0, 0x7f7f7f] });
    expect(agent._looksNoteZealSample(sample(dyed))).toBe(true);
    agent._looksFlush();
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).looks.zarrin[3].tint[1]).toBe(0x0000ff);
  });

  it('survives a restart through looks.json, and a later race/gender note keeps the dye', () => {
    agent._looksNoteZealSample(sample(entry('Aldenmar')));
    agent._looksFlush();
    agent._looksResetForTest();
    expect(looks().aldenmar[2].tint[0]).toBe(0xff0000);
    agent._looksNote('Aldenmar', null, 0);      // a Quarmy gender arriving later must not drop the armour
    expect(looks().aldenmar[1]).toBe(0);
    expect(looks().aldenmar[2].tint[0]).toBe(0xff0000);
  });

  it('is wired to the pipe handler for types 5 and 6 and uploads nothing', () => {
    const src = stripJs(fs.readFileSync(path.join(ROOT, 'packages/wolfpack-logsync/index.js'), 'utf8'));
    // Read at most every 2 s per type: Zeal sends the raid list about ten times a second.
    expect(src).toMatch(/\(type === '5' \|\| type === '6'\) && Date\.now\(\) - \(_zeal\.looksAt\[type\] \|\| 0\) >= 2000\) \{\s*_zeal\.looksAt\[type\] = Date\.now\(\);\s*_looksNoteZealSample\(e\.sample\);/);
    const body = src.slice(src.indexOf('function _looksNoteAppearance'), src.indexOf('function _looksNoteFrame'));
    expect(body).not.toMatch(/enqueueUpload|fetch\(|httpRequest/);
  });
});

describe('figures: which material is which slot, and what gets dyed', () => {
  it('maps a part code to its slot in Zeal order', () => {
    expect(SLOT_PARTS).toEqual(['he', 'ch', 'ua', 'fa', 'hn', 'lg', 'ft']);
    expect(['humhe0001', 'humch0001', 'humua0001', 'humfa0001', 'humhn0001', 'humlg0001', 'humft0001'].map(slotOfName))
      .toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(slotOfName('ERUCH0102')).toBe(1);
    expect(slotOfName('ikslg0203.png')).toBe(5);
    expect(slotOfName('humch1')).toBeNull();
    expect(slotOfName('humsk0001')).toBeNull();     // skin, not armour
    expect(slotOfName('')).toBeNull();
    expect(slotOfName(undefined)).toBeNull();
  });

  it('dyes only the slots with a tint, and nothing without look data', () => {
    const names = ['humhe0001', 'humch0001', 'humlg0001', 'humsk0001'];
    expect(tintsForNames(names, [0, 0xff0000, 0, 0, 0, 0, 0])).toEqual([null, 0xff0000, null, null]);
    expect(tintsForNames(names, [0x112233, 0x445566, 0x778899, 0, 0, 0xabcdef, 0])).toEqual([0x112233, 0x445566, 0xabcdef, null]);
    expect(tintsForNames(names, undefined)).toEqual([null, null, null, null]);
    expect(tintsForNames(names, null)).toEqual([null, null, null, null]);
  });

  it('reads a tint as the low 24 bits; 0 and junk mean undyed', () => {
    expect(tintRgb(0xff123456)).toBe(0x123456);
    expect(tintRgb(0)).toBeNull();
    expect(tintRgb(0xff000000)).toBeNull();
    expect(tintRgb(NaN)).toBeNull();
    expect(tintRgb(undefined)).toBeNull();
  });

  it('Figures3D multiplies the clone\'s colour by the tint and the local replay passes the fields through', () => {
    const fig = stripJs(fs.readFileSync(path.join(ROOT, 'web/app/spectator/replay/Figures3D.ts'), 'utf8'));
    expect(fig).toMatch(/c\.multiply\(new Color\(rgb\)\)/);
    expect(fig).toMatch(/this\.dye\(f, look\.tint\)/);
    const local = stripJs(fs.readFileSync(path.join(ROOT, 'web/local/app/replay/LocalReplay.tsx'), 'utf8'));
    expect(local).toMatch(/tint: ap\.tint/);
    // the website's replay never hands the board a figure source
    expect(fs.readFileSync(path.join(ROOT, 'web/app/spectator/replay/ReplayBoard.tsx'), 'utf8')).not.toMatch(/figureSource|tint:/);
  });
});
