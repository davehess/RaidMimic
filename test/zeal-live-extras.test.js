// test/zeal-live-extras.test.js: the PQDI target lookup and the file-activity counters on the /live log tab.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, stripJs } from './_source-slice.js';
import { npcNameKey, npcLikePattern, npcIdRange, pickNpc, lookupNpcId, pqdiUrlFor } from '../web/lib/zealNpcLookup.ts';
import { initStats, noteRead, avgRewriteMs, statsLine } from '../web/lib/zealFileStats.ts';

describe('npc lookup', () => {
  it('normalises pipe and catalog spellings to one key', () => {
    expect(npcNameKey('A Rathe Councilman')).toBe('a rathe councilman');
    expect(npcNameKey('a_rathe_councilman00')).toBe('a rathe councilman');
    expect(npcNameKey('#Lord_Nagafen')).toBe('lord nagafen');
    expect(npcNameKey("A Shik`nar Forager")).toBe(npcNameKey('a_shiknar_forager'));
    expect(npcNameKey(null)).toBe('');
  });
  it('searches the zone id range and escapes LIKE specials', () => {
    expect(npcIdRange(222)).toEqual([222000, 222999]);
    expect(npcLikePattern('A Rathe  Councilman')).toBe('A_Rathe_Councilman');
    expect(npcLikePattern('50% off\\x')).toBe('50\\%_off\\\\x');
  });
  it('picks the lowest id whose name matches exactly, never a longer name', () => {
    const rows = [{ id: 222050, name: 'a_rathe_councilman_lord' }, { id: 222012, name: 'A_Rathe_Councilman01' }, { id: 222004, name: 'a_rathe_councilman' }];
    expect(pickNpc(rows, 'A Rathe Councilman')).toBe(222004);
    expect(pickNpc([rows[0]], 'A Rathe Councilman')).toBeNull();
    expect(pickNpc(null, 'x')).toBeNull();
    expect(pickNpc(rows, '')).toBeNull();
  });
  it('asks once per (zone, name) and again after a failure; links nothing when unfound', async () => {
    let calls = 0;
    const ok = async () => { calls++; return [{ id: 301007, name: 'a_test_mob' }]; };
    expect(await lookupNpcId(301, 'A Test Mob', ok)).toBe(301007);
    expect(await lookupNpcId(301, 'a test mob', ok)).toBe(301007);
    expect(calls).toBe(1);
    let n = 0;
    const flaky = async () => { if (n++ === 0) throw new Error('down'); return []; };
    await expect(lookupNpcId(302, 'Flaky', flaky)).rejects.toThrow();
    expect(await lookupNpcId(302, 'Flaky', flaky)).toBeNull();
    expect(await lookupNpcId(0, 'x', ok)).toBeNull();
    expect(pqdiUrlFor(null)).toBeNull();
    expect(pqdiUrlFor(222004)).toBe('https://www.pqdi.cc/npc/222004');
  });
});

describe('file activity counters', () => {
  const read = (s, seq, at, ms = 2, bytes = 1000) => noteRead(s, { bytes, ms, size: bytes, seq, at });
  it('counts reads and bytes, distinct rewrites, and the seq the page never saw', () => {
    let s = initStats(1000);
    s = read(s, 10, 5000);
    s = read(s, 10, 5000);          // same rewrite read twice
    s = read(s, 11, 5500);
    s = read(s, 14, 6500);          // 12 and 13 were missed
    expect(s).toMatchObject({ reads: 4, bytes: 4000, rewrites: 3, gap: 2, firstSeq: 10, lastSeq: 14 });
    expect(avgRewriteMs(s)).toBe(750);   // (6500 - 5000) / 2
  });
  it('counts a half-written read as a read but not a rewrite', () => {
    const s = noteRead(read(initStats(0), 1, 100), { bytes: 40, ms: 1, size: 40, seq: null, at: null });
    expect(s).toMatchObject({ reads: 2, rewrites: 1, size: 40 });
    expect(avgRewriteMs(s)).toBeNull();
  });
  it('tracks the last and the worst read time', () => {
    let s = read(initStats(0), 1, 1, 4.5);
    s = read(s, 2, 2, 1.5);
    expect(s.lastMs).toBe(1.5);
    expect(s.maxMs).toBe(4.5);
  });
  it('writes one JSON line with both ISO times and the Zeal version', () => {
    const s = read(read(initStats(Date.UTC(2026, 11, 16, 1, 0, 0)), 5, 100), 7, 300);
    const line = statsLine(s, Date.UTC(2026, 11, 16, 1, 5, 0), '1.5.2');
    expect(line.includes('\n')).toBe(false);
    expect(JSON.parse(line)).toMatchObject({ zeal: '1.5.2', started: '2026-12-16T01:00:00.000Z', ended: '2026-12-16T01:05:00.000Z',
      reads: 2, bytes_read: 2000, rewrites: 2, seq_gap: 1, avg_ms_between_rewrites: 200, file_bytes: 1000 });
  });
});

describe('ZealPanel wiring', () => {
  const panel = stripJs(fs.readFileSync(path.join(ROOT, 'web', 'app', 'live', 'ZealPanel.tsx'), 'utf8'));
  const log = stripJs(fs.readFileSync(path.join(ROOT, 'web', 'app', 'live', 'LogReader.tsx'), 'utf8'));
  it('renders file values as text only', () => {
    expect(panel).not.toMatch(/dangerouslySetInnerHTML|innerHTML/);
  });
  it('is the only live file that touches the catalog; the log reader stays request-free', () => {
    expect(panel).toMatch(/supabaseBrowser\(\)\.from\('eqemu_npc_types'\)/);
    expect(log).not.toMatch(/supabase|eqemu_/i);
    expect(log).toMatch(/<ZealPanel snap=\{zeal\}/);
  });
  it('looks up the link per new target, not per poll', () => {
    expect(panel).toMatch(/\}, \[tName, tZone, tNpc\]\);/);
  });
  it('keeps AAs and Raw collapsed and copies the stats with a try/catch', () => {
    expect(panel).not.toMatch(/<details[^>]*\sopen/);
    expect(panel).toMatch(/try \{ await navigator\.clipboard\.writeText\(statsLine\(/);
  });
});
