// test/mimic-tripwire.test.js - Mimic Tripwire (scripts/mimic-tripwire.js): the local, no-upload grader for the agent's
// per-mob hate model. Two fake client logs in a temp EverQuest folder, a one-spell catalog, and a fake Zeal pipe reader
// (no network, no real pipes). Names are invented.
//
// Run: npx vitest run test/mimic-tripwire.test.js

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

const req = createRequire(import.meta.url);
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const p2 = (n) => String(n).padStart(2, '0');
// An EverQuest log timestamp for "now", so the fixture lines are as fresh as a live tail's.
function stamp() {
  const d = new Date();
  return `[${DAYS[d.getDay()]} ${MONTHS[d.getMonth()]} ${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())} ${d.getFullYear()}]`;
}
function get(port, urlPath, headers = {}) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: urlPath, headers }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => resolve({ status: res.statusCode, body }));
    }).on('error', reject);
  });
}
function listTree(dir) {
  const out = [];
  for (const n of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, n.name);
    out.push(p);
    if (n.isDirectory()) out.push(...listTree(p));
  }
  return out.sort();
}

const MOB = 'a Shissar acolyte';
let root, eqDir, outDir, sim, port, handlers, stopped;
const written = {};   // log file -> exactly what the test wrote to it
const logOf = (name) => path.join(eqDir, 'Logs', `eqlog_${name}_test.txt`);
function append(name, text) {
  fs.appendFileSync(logOf(name), text);
  written[logOf(name)] = (written[logOf(name)] || '') + text;
}

beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'tripwire-test-'));
  eqDir = path.join(root, 'EverQuest');
  outDir = path.join(root, 'out');
  fs.mkdirSync(path.join(eqDir, 'Logs'), { recursive: true });
  for (const n of ['Aldenmar', 'Corvale']) { fs.writeFileSync(logOf(n), ''); written[logOf(n)] = ''; }
  // Lines already in the file when the tool starts are skipped: it reads from the end.
  append('Aldenmar', `${stamp()} You begin casting Word of Morell.\r\n`);
  const { createSim } = req('../scripts/mimic-tripwire.js');
  process.env.WOLFPACK_BOT_URL = 'http://bot.invalid/api/agent/encounter';   // must be removed before the agent loads
  process.env.WOLFPACK_AGENT_TOKEN = 'not-a-real-token';
  handlers = null;
  stopped = false;
  sim = createSim({
    eqDir, port: 0, out: outDir, log: () => {},
    catalogEntries: [{ name: 'Word of Morell', good: 0, cast_time: 3000, hx: { s: 1, n: 0, d: 0, i: 0 } }],
    startZealWatch: (h) => { handlers = h; return { stop() { stopped = true; } }; },
    serverHate: path.join(root, 'server-hate'),
  });
  fs.mkdirSync(path.join(root, 'server-hate'), { recursive: true });
  port = await sim.ready;
});
afterAll(async () => {
  if (sim) await sim.stop();
  if (root) fs.rmSync(root, { recursive: true, force: true });
});

describe('Mimic Tripwire', () => {
  it('merges two logs and a Zeal target into one hate list, and serves it', async () => {
    // The pipe of the first client says its character is looking at the mob.
    expect(handlers && typeof handlers.onEvent).toBe('function');
    handlers.onEvent(4242, { type: 2, character: 'Aldenmar', data: JSON.stringify([{ type: 1, value: 1000 }, { type: 6, value: 900, text: MOB }]) });
    handlers.onStatus({ connectedPids: [4242] });
    sim.flushZeal();
    append('Aldenmar', `${stamp()} You begin casting Word of Morell.\r\n`);
    append('Corvale', `${stamp()} Corvale hits ${MOB} for 200 points of damage.\r\n`);
    await sim.pump();

    const r = await get(port, '/api/state');
    expect(r.status).toBe(200);
    const s = JSON.parse(r.body);
    expect(s.character).toBe('Aldenmar');          // the character whose pipe spoke last
    expect(s.currentEncounterThreat === null || typeof s.currentEncounterThreat === 'object').toBe(true);
    expect(s.hateView.mobs).toHaveLength(1);
    const mob = s.hateView.mobs[0];
    expect(mob.key).toBe(MOB.toLowerCase());
    const by = Object.fromEntries(mob.entries.map(e => [e.name, e]));
    expect(by.Aldenmar).toMatchObject({ hate: 1220, src: 'self' });   // the standard 1200 for a spell with no mob HP known, plus the 20 baseline
    expect(by.Corvale.hate).toBeGreaterThan(0);                        // a different log, merged into the same list
    expect(mob.entries).toHaveLength(2);

    expect(JSON.parse((await get(port, '/api/state?me=Corvale')).body).character).toBe('Corvale');
  });

  it("reads the server's own lists (tripwire_hate.lua) and shows them next to the model", async () => {
    const d = new Date();
    const day = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const f = path.join(root, 'server-hate', `tripwire-hate-${day}.jsonl`);
    fs.writeFileSync(f, JSON.stringify({ t: 1, zone: 'test', npc_id: 312, npc_type: 1, npc: MOB, hp: 90, entries: [
      { name: 'Aldenmar', id: 1, client: true, pet_owner: '', feigned: false, hate: 1200, damage: 0, bonus: 0 },
      { name: 'Corvale', id: 2, client: true, pet_owner: '', feigned: false, hate: 220, damage: 200, bonus: 2250 },
    ] }) + '\nnot json\n');
    await sim.pump();
    const s = JSON.parse((await get(port, '/api/state')).body);
    const by = Object.fromEntries(s.hateView.mobs[0].entries.map(e => [e.name, e]));
    expect(by.Aldenmar).toMatchObject({ hate: 1220, server_hate: 1200 });
    expect(by.Corvale).toMatchObject({ server_hate: 220, server_bonus: 2250 });
    const st = JSON.parse((await get(port, '/api/sim')).body);
    expect(st.server_hate).toMatchObject({ lines_read: 2, taken: 1, bad: 1 });
  });
  it('gives the in-process agent no way to reach a bot, and turns the #hatelist reader on', () => {
    expect(process.env.WOLFPACK_BOT_URL).toBeUndefined();
    expect(process.env.WOLFPACK_AGENT_TOKEN).toBeUndefined();
    expect(process.env.WOLFPACK_HATE_TRUTH).toBe('1');
    expect(process.env.WP_LOCAL_DIR).toBe(path.join(outDir, 'agent-local'));
  });

  it('serves the meter pointed at itself, and refuses a foreign Host header', async () => {
    const page = await get(port, '/');
    expect(page.status).toBe(200);
    expect(page.body).toContain(`let PORT = ${port};`);
    expect(page.body).not.toContain('let PORT = 7779;');
    expect(page.body).toContain('<title>Mimic Tripwire</title>');
    expect((await get(port, '/theme.css')).status).toBe(200);
    expect((await get(port, '/', { Host: 'evil.example' })).status).toBe(403);
    expect((await get(port, '/nope')).status).toBe(404);
  });

  it('reports pipes, logs, builders and the catalog', async () => {
    const st = JSON.parse((await get(port, '/api/sim')).body);
    expect(st.name).toBe('Mimic Tripwire');
    expect(st.pipes).toEqual([expect.objectContaining({ pid: 4242, character: 'Aldenmar', connected: true })]);
    expect(st.logs.map(l => l.character).sort()).toEqual(['Aldenmar', 'Corvale']);
    expect(st.logs.find(l => l.character === 'Aldenmar').lines_read).toBe(1);   // only the line written after start
    expect(st.catalog_count).toBe(1);
    expect(st.builders.sort()).toEqual(['Aldenmar', 'Corvale']);
    expect(path.basename(st.hate_truth_file)).toBe('logsync.hate-truth.jsonl');
  });

  it('writes the grading line, and writes nothing under the EverQuest folder', () => {
    expect(sim.grade()).toBe(true);
    const file = sim.gradeFile();
    expect(path.dirname(file)).toBe(outDir);
    expect(path.basename(file)).toMatch(/^mimic-tripwire-view-\d{4}-\d{2}-\d{2}\.jsonl$/);
    const rows = fs.readFileSync(file, 'utf8').trim().split('\n').map(l => JSON.parse(l));
    expect(rows[0].me).toBe('Aldenmar');
    expect(rows[0].view.mobs).toHaveLength(1);
    // The EQ folder holds exactly the two logs, byte for byte what the test put there.
    expect(listTree(eqDir)).toEqual([path.join(eqDir, 'Logs'), logOf('Aldenmar'), logOf('Corvale')].sort());
    for (const [f, text] of Object.entries(written)) expect(fs.readFileSync(f, 'utf8')).toBe(text);
  });

  it('retires a character whose pipe closed, and stops the pipe reader on stop', async () => {
    handlers.onStatus({ connectedPids: [] });
    expect(JSON.parse((await get(port, '/api/sim')).body).pipes[0].connected).toBe(false);
    await sim.stop();
    expect(stopped).toBe(true);
  });
});
