// scripts/bench/* pure parts: timestamp shifting, log naming, the guild guard, the tokens-outside-repo guard.
import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
import fs from 'fs';
import os from 'os';
import path from 'path';

const require = createRequire(import.meta.url);
const lib = require('../scripts/bench/lib.js');
const { cleanupSteps } = require('../scripts/bench/cleanup.js');
const { encounterUrl, agentArgv } = require('../scripts/bench/run.js');
const { expectedMerge } = require('../scripts/bench/check.js');

const LOG = [
  '[Sun Aug 02 23:59:58 2026] You slash a gnoll for 10 points of damage.',
  'a continuation line with no stamp',
  '[Sun Aug 02 23:59:59 2026] a gnoll hits YOU for 5 points of damage.',
  '[Mon Aug 03 00:00:02 2026] a gnoll has been slain by You!',
].join('\n');

describe('shiftLog', () => {
  it('keeps order, format and unstamped lines, and rolls the day over', () => {
    const out = lib.shiftLog(LOG, 5000).split('\n');
    expect(out[0]).toBe('[Mon Aug 03 00:00:03 2026] You slash a gnoll for 10 points of damage.');
    expect(out[1]).toBe('a continuation line with no stamp');
    expect(out[2]).toBe('[Mon Aug 03 00:00:04 2026] a gnoll hits YOU for 5 points of damage.');
    const times = out.map(lib.stampMs).filter(t => t !== null);
    expect([...times].sort((a, b) => a - b)).toEqual(times);
    for (const l of out) if (lib.stampMs(l) !== null) expect(l).toMatch(/^\[(Sun|Mon|Tue|Wed|Thu|Fri|Sat) [A-Z][a-z]{2} \d{2} \d{2}:\d{2}:\d{2} \d{4}\] /);
  });
  it('shifts backwards, and by zero is the identity', () => {
    expect(lib.shiftLog(LOG, 0)).toBe(LOG);
    expect(lib.shiftLog(LOG, -86400000).split('\n')[0]).toMatch(/^\[Sat Aug 01 23:59:58 2026\]/);
  });
  it('deltaFor lands the last line agoSec before now, plus skew', () => {
    const now = Date.UTC(2026, 11, 18, 12, 0, 0);
    const d = lib.deltaFor(LOG, { nowMs: now, agoSec: 180, skewSec: 7 });
    const last = lib.logSpan(lib.shiftLog(LOG, d)).last;
    expect(last).toBe(now - 173000);
    expect(lib.deltaFor('no stamps here', { nowMs: now })).toBeNull();
  });
  it('skew is bounded, deterministic per (seed, name), and differs between names', () => {
    const a = lib.skewFor('Aldenmar', 20, 1);
    expect(a).toBe(lib.skewFor('Aldenmar', 20, 1));
    for (const n of lib.RIG_CHARACTERS) expect(Math.abs(lib.skewFor(n, 20, 1))).toBeLessThanOrEqual(20);
    expect(new Set(lib.RIG_CHARACTERS.map(n => lib.skewFor(n, 20, 1))).size).toBeGreaterThan(3);
    expect(lib.skewFor('Aldenmar', 0, 1)).toBe(0);
  });
});

describe('log naming', () => {
  it('builds the Quarm-named file the agent will upload, and reads names back', () => {
    expect(lib.logFileName('Aldenmar')).toBe('eqlog_Aldenmar_pq.proj.txt');
    expect(() => lib.logFileName('Aldenmar2')).toThrow();
    expect(() => lib.logFileName('a_b')).toThrow();
    expect(lib.characterFromLogName('/x/eqlog_Brackwyn_pq.proj.txt')).toBe('Brackwyn');
    expect(lib.characterFromLogName('Corvale.txt')).toBe('Corvale');
  });
});

describe('guards', () => {
  it('cleanup only ever accepts rig-test', () => {
    expect(cleanupSteps('rig-test').length).toBeGreaterThan(5);
    for (const g of ['wolfpack', 'rig-tes', 'Rig-Test', '', undefined]) expect(() => cleanupSteps(g)).toThrow(/refusing/);
    for (const [, f] of cleanupSteps('rig-test')) expect(f).toMatch(/rig-test|rigtest/);
  });
  it('refuses a tokens path inside the repo (also via .. and symlink), allows one outside', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rig-root-'));
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'rig-out-'));
    fs.mkdirSync(path.join(root, 'sub'));
    fs.symlinkSync(root, path.join(outside, 'link'));
    expect(() => lib.assertOutsideRepo(path.join(root, 'tokens.json'), root)).toThrow(/inside the repository/);
    expect(() => lib.assertOutsideRepo(path.join(root, 'sub', 'x', 'tokens.json'), root)).toThrow();
    expect(() => lib.assertOutsideRepo(path.join(outside, 'a', '..', '..', path.basename(root), 'sub', 't.json'), root)).toThrow();
    expect(() => lib.assertOutsideRepo(path.join(outside, 'link', 't.json'), root)).toThrow();
    expect(() => lib.assertOutsideRepo(root, root)).toThrow();
    expect(lib.assertOutsideRepo(path.join(outside, 'tokens.json'), root)).toContain('tokens.json');
    expect(() => lib.assertOutsideRepo('', root)).toThrow();
  });
  it('the real repo root is refused too', () => {
    expect(() => lib.assertOutsideRepo(path.join(lib.REPO_ROOT, 'rig-tokens.json'))).toThrow();
  });
});

describe('tokens, run and check helpers', () => {
  it('mints a token the bot would accept and hashes it like the bot', () => {
    const t = lib.newSessionToken();
    expect(t).toMatch(lib.SESSION_TOKEN_RX);
    expect(lib.hashToken(t)).toMatch(/^[0-9a-f]{64}$/);
    expect(require('../utils/mimicLink.js').hashToken(t)).toBe(lib.hashToken(t));
  });
  it('test discord ids can never be a real snowflake', () => {
    expect(lib.RIG_DISCORD_PREFIX + 'aldenmar').not.toMatch(/^\d+$/);
  });
  it('encounterUrl takes a base or a full URL; agentArgv carries the flags the agent has', () => {
    expect(encounterUrl('https://bot.example/')).toBe('https://bot.example/api/agent/encounter');
    expect(encounterUrl('https://bot.example/api/agent/encounter')).toBe('https://bot.example/api/agent/encounter');
    expect(() => encounterUrl('nope')).toThrow();
    const a = agentArgv({ logPath: 'l', sinceIso: 's', untilIso: 'u', botUrl: 'b', token: 't', webPort: 1 });
    expect(a).toEqual(expect.arrayContaining(['--since', '--until', '--log', '--bot-url', '--token', '--no-service-check', '--web-port', '--no-auto-open']));
    expect(a).not.toContain('--once');
  });
  it('expectedMerge is max per name and drops the mob', () => {
    const m = expectedMerge([
      { players: [{ name: 'Aldenmar', damage: 100 }, { name: 'Lord of Ire', damage: 9 }] },
      { players: [{ name: 'Aldenmar', damage: 140 }, { name: 'Zarrin', damage: 5 }] },
    ], 'Lord_of_Ire');
    expect([...m.entries()]).toEqual([['Aldenmar', 140], ['Zarrin', 5]]);
  });
});
