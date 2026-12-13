// Mimic Tripwire's grader (scripts/tripwire/grade.js) and the server-side dump script's shape. Invented names.
import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './_source-slice.js';

const req = createRequire(import.meta.url);
const { grade } = req('../scripts/tripwire/grade.js');
const view = (at, mobs) => JSON.stringify({ at, me: 'Aldenmar', view: { mobs } });

describe('Mimic Tripwire grader', () => {
  it('scores the last sample per player per mob against the server, worst first', () => {
    const lines = [
      view(1, [{ mob: 'a frenzied shik`nar', entries: [{ name: 'Brackwyn', hate: 100, server_hate: 900 }] }]),
      view(2, [{ mob: 'a frenzied shik`nar', entries: [
        { name: 'Brackwyn', hate: 14000, server_hate: 15000, server_bonus: 2250 },
        { name: 'Aldenmar', hate: 1200, server_hate: 1200 },
        { name: 'Corvale', hate: 0, src: 'server', server_hate: 600 },
        { name: 'Nyssara', hate: 500 },                                   // no server number: not graded
      ] }]),
      'not json',
    ];
    const { rows, summary } = grade(lines, 0.05);
    expect(summary).toEqual({ compared: 3, within: 1, missed: 1, tolerance: 0.05 });
    expect(rows[0]).toMatchObject({ name: 'Corvale', ok: false, rel: 1 });
    expect(rows.find(r => r.name === 'Brackwyn')).toMatchObject({ model: 14000, server: 15000, bonus: 2250, ok: false });
    expect(rows.find(r => r.name === 'Aldenmar')).toMatchObject({ ok: true, diff: 0 });
  });
  it('a 10-hate difference always passes, whatever the ratio', () => {
    const { rows } = grade([view(1, [{ mob: 'a rat', entries: [{ name: 'Zarrin', hate: 31, server_hate: 40 }] }])]);
    expect(rows[0].ok).toBe(true);
  });
});

describe('tripwire_hate.lua (server side)', () => {
  const lua = fs.readFileSync(path.join(ROOT, 'scripts/tripwire/tripwire_hate.lua'), 'utf8');
  it('only reads hate lists and appends one file: no game-changing calls', () => {
    const code = lua.split('\n').filter(l => !/^\s*--/.test(l)).join('\n');
    expect(code).toMatch(/GetHateList\(\)\.entries/);
    expect(code).toMatch(/GetHateAmount\(ent, true\)/);
    expect(code).toMatch(/io\.open\(out_path\(\), "a"\)/);
    expect(code).not.toMatch(/SetHate|AddToHateList|WipeHateList|SetEntHate|Damage\(|Kill\(|Depop|Signal|os\.execute|io\.popen/);
  });
  it('one client per zone writes, and a failed dump cannot break player scripts', () => {
    expect(lua).toMatch(/c:GetID\(\) < mine/);
    expect(lua).toMatch(/pcall\(M\.dump\)/);
  });
});
