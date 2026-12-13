// test/replay-textures.test.js — the textured zone in Mimic's local replay, slice 1 (DECISIONS §693; agent 4.1.8, web 2.2.67).
//
// The guild lead's call: the 3D replay may show the zone's real textures in local Mimic only, read from the player's own
// EverQuest folder, never uploaded and never served by the website. Pinned here: the zone name whitelist and the route that
// serves the converted file, the gate that keeps the conversion out of a fight, the one axis mapping, and that the Textured
// button exists only where the local page gives the replay a source.
//
// Not covered, because nothing here can run it: the converter itself (Windows), and whether the model lines up with the walls.
//
// Run: npx vitest run test/replay-textures.test.js

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { createRequire } from 'node:module';
import { stripJs, ROOT } from './_source-slice.js';
import {
  clientToServer, gltfToClient, glbToThree, glbToThreeMatrix, zoneModelUrl, ZONE_MODEL_ROUTE,
} from '../web/lib/zoneModel.ts';
import { serverToThree } from '../web/lib/zoneMesh.ts';

const require = createRequire(import.meta.url);
const agent = require('../packages/wolfpack-logsync/index.js');
const lib = require('../apps/mimic/modelLibrary.js');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

let dir;
let saved;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wp-zones-'));
  saved = process.env.WOLFPACK_ZONES_DIR;
  process.env.WOLFPACK_ZONES_DIR = path.join(dir, 'zones');
});
afterEach(() => {
  if (saved === undefined) delete process.env.WOLFPACK_ZONES_DIR; else process.env.WOLFPACK_ZONES_DIR = saved;
  fs.rmSync(dir, { recursive: true, force: true });
});

function keep(zone, bytes = 'glb-bytes') {
  const f = path.join(process.env.WOLFPACK_ZONES_DIR, zone, zone + '.glb');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, bytes);
  return f;
}

describe('the zone model route: whitelist and traversal', () => {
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

  it('builds the path from a plain zone name only', () => {
    expect(agent._zoneModelFile('qeynos')).toBe(path.join(process.env.WOLFPACK_ZONES_DIR, 'qeynos', 'qeynos.glb'));
    expect(agent._zoneModelFile('QEYNOS2')).toBe(path.join(process.env.WOLFPACK_ZONES_DIR, 'qeynos2', 'qeynos2.glb'));
    for (const bad of ['..', '../x', 'a/b', 'a\\b', 'x%2e%2e', 'qeynos_obj', 'global_chr', 'a', 'q'.repeat(25), '', null, undefined, 5, 'qey nos', 'qeynos.glb']) {
      expect(agent._zoneModelFile(bad), String(bad)).toBeNull();
    }
  });

  it('no folder from Mimic (a plain agent run) serves nothing', () => {
    delete process.env.WOLFPACK_ZONES_DIR;
    expect(agent._zoneModelFile('qeynos')).toBeNull();
  });

  it('streams a converted zone as model/gltf-binary, uncached', async () => {
    keep('qeynos', 'zone-bytes');
    const out = await call('/api/local/track/zone-model?zone=qeynos');
    expect(out).toMatchObject({ handled: true, status: 200, body: 'zone-bytes' });
    expect(out.headers['Content-Type']).toBe('model/gltf-binary');
    expect(out.headers['Cache-Control']).toBe('no-store');
  });

  it('the probe answers without sending the file', async () => {
    keep('qeynos', 'zone-bytes');
    const out = await call('/api/local/track/zone-model?zone=qeynos&probe=1');
    expect(out.status).toBe(200);
    expect(JSON.parse(out.body)).toEqual({ ready: true });
  });

  it('a zone not converted here is a 404; a bad name is a 400; nothing outside the folder is ever read', async () => {
    expect((await call('/api/local/track/zone-model?zone=qeynos')).status).toBe(404);
    expect((await call('/api/local/track/zone-model?zone=qeynos&probe=1')).status).toBe(404);
    fs.writeFileSync(path.join(dir, 'secret.glb'), 'secret');
    for (const z of ['..%2Fsecret', '../secret', '..', 'a%2Fb', '']) {
      const out = await call('/api/local/track/zone-model?zone=' + z);
      expect(out.status, z).toBe(400);
      expect(out.body).not.toContain('secret');
    }
  });

  it('is GET only, like the rest of the local routes', () => {
    expect(agent._localTrackRoute({ method: 'POST', url: '/api/local/track/zone-model?zone=qeynos' }, res())).toBe(false);
  });
});

describe('the export gate', () => {
  it('waits for a fight, a raid, or an agent that does not answer', () => {
    expect(lib.zoneExportBlocked({ fightLive: true })).toMatch(/fight/i);
    expect(lib.zoneExportBlocked({ raidHold: true })).toMatch(/raid/i);
    expect(lib.zoneExportBlocked(null)).toMatch(/cannot tell/i);
    expect(lib.zoneExportBlocked(undefined)).not.toBeNull();
  });

  it('lets a quiet agent through', () => {
    expect(lib.zoneExportBlocked({ fightLive: false, raidHold: false })).toBeNull();
  });

  it('only a plain zone name is a zone: no underscore, so no _obj, _chr or global archives', () => {
    for (const ok of ['qeynos', 'qeynos2', 'poknowledge', 'gfaydark']) expect(lib.ZONE_RE.test(ok), ok).toBe(true);
    for (const bad of ['global_chr', 'qeynos_obj', '..', 'a/b', 'a', 'Qeynos', '']) expect(lib.ZONE_RE.test(bad), bad).toBe(false);
  });

  it('loadZone asks the gate before it downloads or runs the converter, and the agent reports what the gate reads', () => {
    const src = stripJs(read('apps/mimic/modelLibrary.js'));
    const body = src.slice(src.indexOf('async function loadZone'), src.indexOf('function clearCache'));
    const gate = body.indexOf('zoneExportBlocked(state)');
    expect(gate).toBeGreaterThan(0);
    expect(body.indexOf('ensureLantern(')).toBeGreaterThan(gate);
    expect(body.indexOf('run(lanternExe')).toBeGreaterThan(gate);
    expect(body).toContain("fs.renameSync(kept + '.part', kept)");   // a half-written file is never served
    const main = stripJs(read('apps/mimic/main.js'));
    expect(main).toContain("zoneGate: () => _agentCall('GET', '/api/state')");
    const ag = stripJs(read('packages/wolfpack-logsync/index.js'));
    expect(ag).toMatch(/fightLive:\s+!!_liveFightActive\(\)/);
    expect(ag).toMatch(/raidHold:\s+!!_raidHold/);
  });

  it('nothing is uploaded: the zone code touches no network call of its own', () => {
    const src = stripJs(read('apps/mimic/modelLibrary.js'));
    const body = src.slice(src.indexOf('async function loadZone'), src.indexOf('function clearCache'));
    expect(body).not.toMatch(/https?:|\.post\(|fetch\(|download\(/);
  });
});

describe('clientToServer: the one axis rule', () => {
  it('swaps x and y and keeps z (the client frame is the server\'s with x and y exchanged)', () => {
    expect(clientToServer([10, 20, 30])).toEqual([20, 10, 30]);
    expect(clientToServer([-5, 7, -1])).toEqual([7, -5, -1]);
  });

  it('is its own inverse, so a point survives the round trip', () => {
    const p = [123.5, -88, 42];
    expect(clientToServer(clientToServer(p))).toEqual(p);
  });

  it('gltfToClient undoes the converter\'s (x, z, y)', () => {
    // a WLD vertex (x, y, z) is written to the glb as (x, z, y)
    const wld = [3, 4, 5];
    const glb = [wld[0], wld[2], wld[1]];
    expect(gltfToClient(glb)).toEqual(wld);
  });

  it('a glb vertex lands where the collision mesh puts the same spot', () => {
    // server (x, y, z) = (100, -200, 7): the client has it as WLD (-200, 100, 7), the glb as (-200, 7, 100)
    const server = [100, -200, 7];
    const glb = [-200, 7, 100];
    expect(glbToThree(glb)).toEqual(serverToThree(server[0], server[1], server[2]));
  });

  it('the matrix the page applies agrees with the function, point by point', () => {
    const m = glbToThreeMatrix();
    for (const p of [[1, 2, 3], [-40, 9, 250], [0, 0, 0]]) {
      const via = [
        m[0] * p[0] + m[1] * p[1] + m[2] * p[2],
        m[3] * p[0] + m[4] * p[1] + m[5] * p[2],
        m[6] * p[0] + m[7] * p[1] + m[8] * p[2],
      ];
      expect(via.map(v => v + 0)).toEqual(glbToThree(p).map(v => v + 0));
    }
  });

  it('builds the route the agent serves', () => {
    expect(ZONE_MODEL_ROUTE).toBe('/api/local/track/zone-model');
    expect(zoneModelUrl('qeynos2')).toBe('/api/local/track/zone-model?zone=qeynos2');
  });

  it('no other file hand-swaps the zone model axes', () => {
    const r3d = stripJs(read('web/app/spectator/replay/Replay3D.tsx'));
    expect(r3d).toContain('glbToThreeMatrix()');
    expect(r3d).not.toMatch(/clientToServer|gltfToClient/);
  });
});

describe('the Textured button exists only where the local page gives a source', () => {
  const r3d = stripJs(read('web/app/spectator/replay/Replay3D.tsx'));

  it('is drawn only with a texturedUrl and an answering probe', () => {
    expect(r3d).toMatch(/\{texturedUrl && texStatus === 'ready' && \(\s*<button[^>]*aria-pressed=\{texOn\}/);
  });

  it('Build textures needs Mimic\'s bridge as well, and is shown only when the zone is not converted', () => {
    expect(r3d).toMatch(/\{texturedUrl && texStatus === 'none' && mimicBridge\(\)\?\.zoneExport && \(/);
  });

  it('does nothing at all without a source: no fetch, no loader', () => {
    const probe = r3d.slice(r3d.indexOf('if (!zone || !texturedUrl)'));
    expect(probe.indexOf("setTexStatus('idle')")).toBeGreaterThan(-1);
    expect(probe.indexOf("setTexStatus('idle')")).toBeLessThan(probe.indexOf('fetch(texturedUrl(zone, true)'));
    expect(r3d).toContain("import('three/examples/jsm/loaders/GLTFLoader.js')");   // dynamic: never in the website's bundle
    expect(r3d).not.toMatch(/^import .*GLTFLoader/m);
  });

  it('only the local page supplies one; the website\'s urls and its public replay never do', () => {
    expect(stripJs(read('web/local/app/replay/LocalReplay.tsx'))).toMatch(/zoneModel: \(zone, probe\) =>/);
    const board = stripJs(read('web/app/spectator/replay/ReplayBoard.tsx'));
    expect(board).toContain('texturedUrl={bounded?.urls.zoneModel}');
    for (const f of ['web/app/spectator/replay/page.tsx']) expect(stripJs(read(f))).not.toMatch(/zoneModel|texturedUrl/);
    expect(fs.existsSync(path.join(ROOT, 'web/app/api/spectator/zone-model'))).toBe(false);
  });

  it('hides the walls and floors while on, and puts them back off', () => {
    expect(r3d).toContain('if (c.wall) c.wall.visible = !on;');
    expect(r3d).toContain('if (c.floor) c.floor.visible = !on && floorsRef.current;');
  });
});

// zone-export runs the converter but is reachable from the local http page (not a STRICT channel), so Mimic asks first:
// a page alone can only raise a native question, never start the converter.
describe('zone-export asks the player before it runs the converter', () => {
  const mainSrc = stripJs(fs.readFileSync(path.join(ROOT, 'apps', 'mimic', 'main.js'), 'utf8'));
  const at = mainSrc.indexOf("ipcMain.handle('zone-export'");
  const handler = mainSrc.slice(at, mainSrc.indexOf('ipcMain.handle(', at + 10));
  it('checks the name, shows a native Build/Cancel dialog, and converts only on Build', () => {
    expect(at).toBeGreaterThan(-1);
    expect(handler).toMatch(/\/\^\[a-z0-9\]\{2,24\}\$\/\.test\(z\)/);
    expect(handler).toMatch(/dialog\.showMessageBox\(/);
    expect(handler).toMatch(/if \(ask\.response !== 0\) return \{ ok: false, error: 'cancelled' \}/);
    expect(handler.indexOf('showMessageBox')).toBeLessThan(handler.indexOf('loadZone('));
  });
});
