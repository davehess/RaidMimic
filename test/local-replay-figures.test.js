// test/local-replay-figures.test.js — My replay draws raiders as their race and gender (agent 4.0.119).
//
// The guild lead, 2026-11-27: "see about including it in raid-replays instead of dots", then "go, option A" (a raider
// whose gender is unknown is drawn male and flagged, not kept a dot). Mimic's local replay only: the models are built
// on the player's PC from their own EQ folder, and the website never gets a figure source (DECISIONS §220).
//
// Covered here: the agent's looks (what it learns, keeps and serves), the model route, the archive rule shared with
// apps/mimic/modelLibrary.js, the Models window's replay pick, and that only the local site hands the board figures.
//
// Run: npx vitest run test/local-replay-figures.test.js

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { createRequire } from 'node:module';
import { stripJs, ROOT } from './_source-slice.js';

const require = createRequire(import.meta.url);
const agent = require('../packages/wolfpack-logsync/index.js');
const lib = require('../apps/mimic/modelLibrary.js');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

let dir;
const saved = {};
const ENV = ['WP_LOCAL_DIR', 'WOLFPACK_MODELS_DIR', 'WOLFPACK_MODELS_PREFS'];
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wp-figures-'));
  for (const k of ENV) saved[k] = process.env[k];
  process.env.WP_LOCAL_DIR = path.join(dir, 'local');
  process.env.WOLFPACK_MODELS_DIR = path.join(dir, 'Exports');
  process.env.WOLFPACK_MODELS_PREFS = path.join(dir, 'prefs.json');
  agent._looksResetForTest();
});
afterEach(() => {
  agent._looksResetForTest();
  for (const k of ENV) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
  fs.rmSync(dir, { recursive: true, force: true });
});

function buildModel(set, race, female, bytes = 'glTF-bytes') {
  const f = agent._looksModelFile(set, race, female);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, bytes);
  return f;
}

describe('looks: what this PC learns about a raider', () => {
  it('keeps a race and a gender, merging what arrives separately', () => {
    expect(agent._looksNote('Aldenmar', 6, null)).toBe(true);
    expect(agent._looksNote('aldenmar', null, 1)).toBe(true);
    expect(agent._localTrackLooks().body.looks).toEqual({ aldenmar: [6, 1] });
    expect(agent._looksNote('Aldenmar', 6, 1), 'nothing new: no change').toBe(false);
  });

  it('takes only the playable races and 0/1 genders, and only name-shaped names', () => {
    expect(agent._looksNote('Wolfy', 42, null), 'wolf form is not a body we have').toBe(false);
    expect(agent._looksNote('Brin', null, 2), 'neuter is not a model').toBe(false);
    expect(agent._looksNote('a rat', 1, 0)).toBe(false);
    expect(agent._looksNote('', 1, 0)).toBe(false);
    expect(agent._looksNote('Kasha', 130, 1)).toBe(true);
    expect(agent._localTrackLooks().body.looks).toEqual({ kasha: [130, 1] });
  });

  it('a gender with no race is kept but not served until a race arrives (no body to draw yet)', () => {
    agent._looksNote('Tovin', null, 0);
    expect(agent._localTrackLooks().body.looks).toEqual({});
    agent._looksNote('Tovin', 8, null);
    expect(agent._localTrackLooks().body.looks).toEqual({ tovin: [8, 0] });
  });

  it('survives a restart: written to <local>/looks.json and read back', () => {
    agent._looksNote('Aldenmar', 6, 1);
    agent._looksFlush();
    const onDisk = JSON.parse(fs.readFileSync(path.join(dir, 'local', 'looks.json'), 'utf8'));
    expect(onDisk.looks.aldenmar.slice(0, 2)).toEqual([6, 1]);
    agent._looksResetForTest();
    expect(agent._localTrackLooks().body.looks).toEqual({ aldenmar: [6, 1] });
  });

  it("Zeal's target look gives a gender, for a raider in the frame only (never a mob)", () => {
    const frame = { rows: [{ name: 'Aldenmar' }] };
    agent._looksNote('Aldenmar', 6, null);
    agent._looksNoteFrame(frame, { target_name: 'Aldenmar', target_gender: 1 });
    agent._looksNoteFrame(frame, { target_name: 'Lord Brackwyn', target_gender: 0 });
    agent._looksNoteFrame(frame, { target_name: 'Ogrimm', target_gender: 0 });   // not in the raid, never /who'd
    agent._looksNote('Ogrimm', 10, null);
    expect(agent._localTrackLooks().body.looks).toEqual({ aldenmar: [6, 1], ogrimm: [10, null] });
  });

  it('a broken frame or state never throws out of the recorder', () => {
    expect(() => agent._looksNoteFrame(null, null)).not.toThrow();
    expect(() => agent._looksNoteFrame({ rows: [null] }, { target_name: 5 })).not.toThrow();
  });
});

describe('GET /api/local/track/looks — the look picked, the models built, who looks like what', () => {
  it('old unless the Models window picked new', () => {
    expect(agent._localTrackLooks().body.set).toBe('old');
    fs.writeFileSync(process.env.WOLFPACK_MODELS_PREFS, JSON.stringify({ replay: 'new' }));
    expect(agent._localTrackLooks().body.set).toBe('new');
    fs.writeFileSync(process.env.WOLFPACK_MODELS_PREFS, 'not json');
    expect(agent._localTrackLooks().body.set).toBe('old');
  });

  it('lists exactly the models built for the picked look', () => {
    buildModel('old', 6, true);
    buildModel('old', 1, false);
    buildModel('new', 2, false);
    expect(agent._localTrackLooks().body.built.sort()).toEqual(['1m', '6f']);
    fs.writeFileSync(process.env.WOLFPACK_MODELS_PREFS, JSON.stringify({ replay: 'new' }));
    expect(agent._localTrackLooks().body.built).toEqual(['2m']);
  });

  it('a plain agent run (no models folder from Mimic) lists none, so the replay keeps its dots', () => {
    delete process.env.WOLFPACK_MODELS_DIR;
    expect(agent._localTrackLooks().body.built).toEqual([]);
  });
});

describe('the model route', () => {
  const res = () => {
    const r = new PassThrough();
    r.status = 0; r.headers = null; r.chunks = [];
    r.writeHead = (s, h) => { r.status = s; r.headers = h; };
    r.on('data', (c) => r.chunks.push(c));
    r.done = new Promise(ok => r.on('finish', ok));
    return r;
  };
  const call = async (url, method = 'GET') => {
    const r = res();
    const handled = agent._localTrackRoute({ method, url }, r);
    if (handled) await r.done;
    return { handled, status: r.status, headers: r.headers, body: Buffer.concat(r.chunks).toString() };
  };

  it('streams a built model as model/gltf-binary, uncached', async () => {
    buildModel('new', 128, false, 'iksar');
    const out = await call('/api/local/track/model/new/128m.glb');
    expect(out).toMatchObject({ handled: true, status: 200, body: 'iksar' });
    expect(out.headers['Content-Type']).toBe('model/gltf-binary');
    expect(out.headers['Cache-Control']).toBe('no-store');
  });

  it('a model not built here, or no such race, is a 404', async () => {
    expect((await call('/api/local/track/model/old/1m.glb')).status).toBe(404);
    expect((await call('/api/local/track/model/old/42m.glb')).status).toBe(404);
  });

  it('nothing else in the URL reaches the file system', async () => {
    for (const u of ['/api/local/track/model/old/../../x.glb', '/api/local/track/model/mid/1m.glb', '/api/local/track/model/old/1x.glb',
      '/api/local/track/model/old/1m.gltf', '/api/local/track/model/old/%2e%2e/1m.glb']) {
      expect((await call(u)).handled, u).toBe(false);
    }
    expect((await call('/api/local/track/model/old/1m.glb', 'POST')).handled).toBe(false);
  });

  it('the looks route is GET only and uncached', async () => {
    const out = await call('/api/local/track/looks');
    expect(out).toMatchObject({ handled: true, status: 200 });
    expect(out.headers['Cache-Control']).toBe('no-store');
    expect(Object.keys(JSON.parse(out.body)).sort()).toEqual(['built', 'looks', 'set']);
    expect((await call('/api/local/track/looks', 'POST')).handled).toBe(false);
  });
});

describe('the agent and the Models window agree on where a model is', () => {
  it('same archive folder and file for every race, gender and look', () => {
    for (const r of lib.RACES) {
      for (const g of ['male', 'female']) {
        for (const set of ['old', 'new']) {
          const src = lib._source(r.code, g, set);
          const want = path.join(process.env.WOLFPACK_MODELS_DIR, src.folder, 'Characters', src.model + '.glb');
          expect(agent._looksModelFile(set, r.id, g === 'female'), `${r.name} ${g} ${set}`).toBe(want);
        }
      }
    }
  });

  it('modelPaths() names the folders a library uses, and the replay pick round-trips', () => {
    const data = path.join(dir, 'userData');
    const m = lib.createModelLibrary({ dataDir: data, eqDirCandidates: () => [] });
    expect(lib.modelPaths(data)).toEqual({ exportsDir: m.exportsDir, prefsFile: m.prefsFile, zonesDir: m.zonesRoot });
    expect(m.getPrefs()).toEqual({ replay: 'old' });
    expect(m.setPrefs({ replay: 'new' })).toEqual({ replay: 'new' });
    expect(m.getPrefs()).toEqual({ replay: 'new' });
    expect(m.setPrefs({ replay: 'sideways' })).toEqual({ replay: 'old' });
  });

  it('main.js hands both to the agent at spawn', () => {
    const main = read('apps/mimic/main.js');
    expect(main).toMatch(/env\.WOLFPACK_MODELS_DIR = mp\.exportsDir;/);
    expect(main).toMatch(/env\.WOLFPACK_MODELS_PREFS = mp\.prefsFile;/);
  });

  it('setting the pick and building all are file:// only (STRICT), and the bridge exposes them', () => {
    const { STRICT_CHANNELS } = require('../apps/mimic/ipcGuard.js');
    expect(STRICT_CHANNELS.has('models-prefs-set')).toBe(true);
    expect(STRICT_CHANNELS.has('models-build-all')).toBe(true);
    const pre = read('apps/mimic/preload.js');
    for (const k of ['modelsPrefsGet', 'modelsPrefsSet', 'modelsBuildAll']) expect(pre).toContain(k + ':');
  });
});

describe('only the local site gives the board figures (no client art on the website, DECISIONS §220)', () => {
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => {
    const p = path.join(d, e.name);
    if (e.isDirectory()) return e.name === 'node_modules' || e.name.startsWith('.') ? [] : walk(p);
    return /\.(tsx?|jsx?)$/.test(e.name) ? [p] : [];
  });
  it('no file under web/ outside web/local sets figures, and Figures3D is reached only through Replay3D', () => {
    const offenders = [];
    for (const f of walk(path.join(ROOT, 'web'))) {
      const rel = path.relative(ROOT, f).replace(/\\/g, '/');
      if (rel.startsWith('web/local/')) continue;
      const src = stripJs(fs.readFileSync(f, 'utf8'));
      if (/\bfigures\s*[:=]\s*(?!FigureSource|bounded\?\.figures)[^,;)]/.test(src) && !/Figures3D\.ts$|Replay3D\.tsx$|ReplayBoard\.tsx$/.test(rel)) offenders.push(rel);
      if (/import\(\s*'\.\/Figures3D'\s*\)/.test(src) && !rel.endsWith('Replay3D.tsx')) offenders.push(rel + ' (loads figures)');
    }
    expect(offenders).toEqual([]);
  });
  it('Replay3D loads the figure layer lazily, and only when a source is given', () => {
    const r3 = stripJs(read('web/app/spectator/replay/Replay3D.tsx'));
    expect(r3).not.toMatch(/^import \{[^}]*FigureLayer[^}]*\} from '\.\/Figures3D'/m);   // type-only import at most
    expect(r3).toMatch(/import type \{ FigureLayer, FigureSource \} from '\.\/Figures3D'/);
    expect(r3).toMatch(/if \(!c \|\| !wantFigures \|\| c\.figs\) return;/);
  });
  it('the local page reads looks and models from the agent only', () => {
    const page = stripJs(read('web/local/app/replay/LocalReplay.tsx'));
    expect(page).toMatch(/fetch\(`\$\{API\}\/looks`/);
    expect(page).toMatch(/`\$\{API\}\/model\/\$\{set\}\/\$\{k\}\.glb`/);
  });
});

describe('the Models window logs to the file, never stdout (EPIPE crash, 2026-11-27)', () => {
  it("main.js hands the model library Mimic's log file, not console.log", () => {
    const main = stripJs(read('apps/mimic/main.js'));
    const at = main.indexOf("require('./modelLibrary').createModelLibrary(");
    expect(at).toBeGreaterThan(0);
    const call = main.slice(at, main.indexOf('});', at));
    expect(call).toMatch(/log: \(m\) => appendAgentLog\(/);
    expect(call).not.toMatch(/console\.log/);
  });
  it('main.js ignores a closed stdout/stderr pipe before anything writes to the console', () => {
    const main = stripJs(read('apps/mimic/main.js'));
    const guard = main.indexOf('for (const s of [process.stdout, process.stderr])');
    expect(guard).toBeGreaterThan(0);
    expect(guard).toBeLessThan(main.indexOf('console.log('));
    expect(main.slice(guard, guard + 200)).toMatch(/s\.on\('error', \(e\) => \{ if \(!e \|\| e\.code !== 'EPIPE'\) throw e; \}\)/);
  });
  it('the guard swallows EPIPE and rethrows anything else', () => {
    const main = stripJs(read('apps/mimic/main.js'));
    const src = /s\.on\('error', (\(e\) => \{[^}]*\})\)/.exec(main)[1];
    const handler = eval(src); // eslint-disable-line no-eval
    expect(() => handler(Object.assign(new Error('x'), { code: 'EPIPE' }))).not.toThrow();
    expect(() => handler(Object.assign(new Error('x'), { code: 'EACCES' }))).toThrow();
  });
});
