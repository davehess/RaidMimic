// test/live-from-pc.test.js — /live reads Raid Mimic on the player's own PC and nothing else.
// The point of the page: ZERO requests to our own backend for the live data.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, stripJs } from './_source-slice.js';

const read = (f) => fs.readFileSync(path.join(ROOT, 'web', 'app', 'live', f), 'utf8');
const client = stripJs(read('LiveFromPc.tsx'));
const page = stripJs(read('page.tsx'));

describe('/live client', () => {
  it('fetches only the local bridge URL, on whichever of Mimic\'s ports the agent answers', async () => {
    expect(client).toMatch(/fetch\(bridgeUrl\(port\),/);
    const lb = await import('../web/lib/localBridge.ts');
    expect(lb.bridgeUrl(7781)).toBe('http://127.0.0.1:7781/api/web-bridge');
    // Mimic's own order (apps/mimic/main.js: BASE_PORT 7779, probe 7777-7799, 7777/7778 last).
    expect(lb.BRIDGE_PORTS[0]).toBe(7779);
    expect([...lb.BRIDGE_PORTS].sort((a, b) => a - b)).toEqual(Array.from({ length: 23 }, (_, i) => 7777 + i));
    expect(lb.BRIDGE_PORTS.slice(-2)).toEqual([7777, 7778]);
    expect(lb.portOrder(7785)[0]).toBe(7785);
    expect(lb.portOrder(8080)).toEqual(lb.BRIDGE_PORTS);
    // Another program on the port (a GPU monitor on 7777, 2026-12-14) is not mistaken for the agent.
    expect(lb.isBridgeReply(200, { v: 1, agent: '4.1.25', me: {} })).toBe(true);
    expect(lb.isBridgeReply(403, { error: 'not_allowed', allow_url: 'x' })).toBe(true);
    expect(lb.isBridgeReply(200, { gpu: 'Tesla P40' })).toBe(false);
    expect(lb.isBridgeReply(200, null)).toBe(false);
    expect(lb.isBridgeReply(404, { v: 1 })).toBe(false);
  });

  it('makes no other fetch and imports no backend client', () => {
    const fetches = client.match(/\bfetch\(/g) || [];
    expect(fetches.length).toBe(1);
    expect(client).not.toMatch(/fetch\(\s*['"`]\//);
    expect(client).not.toMatch(/supabase/i);
    expect(client).not.toMatch(/wolfpack\.quest/);
  });

  it('polls only while the tab is visible', () => {
    expect(client).toMatch(/visibilityState\s*!==\s*'visible'/);
  });

  it('skips a tick while a request is in flight', () => {
    expect(client).toMatch(/if \(inFlight\.current/);
  });
});

describe('/live page', () => {
  it('carries the [beta] marker and metadata', () => {
    expect(page).toContain('<b className="tracking-wider">[beta]</b>');
    expect(page).toMatch(/export const metadata/);
    expect(page).toContain("title: '[beta] Live from your PC'");
  });

  it('renders the tabs wrapper, and the tabs offer all three sources', () => {
    expect(page).toContain('<LiveTabs />');
    const tabs = stripJs(read('LiveTabs.tsx'));
    for (const label of ['Mimic on this PC', 'My log file', 'Watch a raid']) expect(tabs).toContain(`label: '${label}'`);
    expect(tabs).toMatch(/try \{[\s\S]*localStorage\.getItem/);
    expect(tabs).toMatch(/try \{ localStorage\.setItem/);
  });

  // The guild lead, 2026-12-16: "we need this available on raidmimic.com too". Every path a raidmimic host does not
  // list is rewritten to its landing page, so /live must be on the open list (exactly /live, nothing that merely starts so).
  it('is served on raidmimic.com, not rewritten to the landing page', async () => {
    const { isRaidmimicOpenPath } = await import('../web/lib/raidmimicHost.ts');
    expect(isRaidmimicOpenPath('/live')).toBe(true);
    for (const p of ['/lively', '/live/x', '/liv']) expect(isRaidmimicOpenPath(p), p).toBe(false);
  });
});

describe('/live log reader', () => {
  const log = stripJs(read('LogReader.tsx'));
  it('makes no network request at all', () => {
    expect(log).not.toMatch(/\bfetch\(/);
    expect(log).not.toMatch(/WebSocket|sendBeacon|XMLHttpRequest/);
    expect(log).not.toMatch(/supabase/i);
  });
  it('reads only new bytes, once a second, only while visible, never overlapping', () => {
    expect(log).toMatch(/const READ_MS = 1000/);
    expect(log).toMatch(/visibilityState !== 'visible' \|\| busy\.current/);
    expect(log).toMatch(/file\.slice\(pos\.current, size\)\.text\(\)/);
    expect(log).toMatch(/pos\.current = file\.size/);   // starts at the end
    expect(log).toMatch(/size < pos\.current/);          // a shrunk file resets
  });
  it('follows the log that grows, not the newest-looking one, until the player picks one', async () => {
    const { growingLog } = await import('../web/lib/eqLogLive.ts');
    const prev = new Map([['eqlog_A_pq.proj.txt', 100], ['eqlog_B_pq.proj.txt', 500]]);
    expect(growingLog([{ name: 'eqlog_A_pq.proj.txt', size: 180 }, { name: 'eqlog_B_pq.proj.txt', size: 500 }], prev)).toBe('eqlog_A_pq.proj.txt');
    expect(growingLog([{ name: 'eqlog_A_pq.proj.txt', size: 100 }, { name: 'eqlog_B_pq.proj.txt', size: 500 }], prev)).toBe(null);
    expect(growingLog([{ name: 'eqlog_C_pq.proj.txt', size: 9000 }], prev)).toBe(null);   // first sight is not growth
    expect(log).toMatch(/if \(!followRef\.current \|\| !grew \|\| grew === current\.current\?\.name\) return;/);
    expect(log).toMatch(/followRef\.current = auto;/);
  });
  it('reads the Zeal file every 500 ms, only while visible, only when it changed, never overlapping', () => {
    expect(log).toMatch(/const ZEAL_MS = 500/);
    expect(log).toMatch(/visibilityState !== 'visible' \|\| zealBusy\.current \|\| !h/);
    expect(log).toMatch(/if \(!snap \|\| snap\.seq === zealMod\.current\) return;/);
    expect(log).toMatch(/`zeal_live_\$\{character\}\.json`\.toLowerCase\(\)/);   // case-insensitive name match
    // The live eqlog sits in the EverQuest folder, Zeal's file in its Logs subfolder: both places are searched.
    expect(log).toMatch(/e\.kind === 'directory' && e\.name\.toLowerCase\(\) === 'logs'\) logs = e as DirHandle/);
    expect(log).toMatch(/for await \(const e of logs\.values\(\)\)/);
    expect(log).toMatch(/await refreshZeal\(dir, current\.current\?\.character\)/);   // re-listed on the 4 s rescan
    expect(log).toContain('Health, mana and target show here with /pipefile on');
    expect(log).toContain("'Zeal stopped' : 'Zeal live'");
    expect(stripJs(fs.readFileSync(path.join(ROOT, 'web', 'lib', 'zealSnapshot.ts'), 'utf8'))).not.toMatch(/\bfetch\(|WebSocket/);
  });
  it('asks permission only from a click and says why it cannot run elsewhere', () => {
    expect(log).toMatch(/queryPermission\(\{ mode: 'read' \}\)/);
    expect(log).toMatch(/async function resume\(\)[\s\S]*requestPermission/);
    expect(log).toContain("Your browser can&apos;t read folders. Use Chrome or Edge on a computer.");
  });
});

describe('/live raid watch', () => {
  const raid = stripJs(read('RaidWatch.tsx'));
  const lib = stripJs(fs.readFileSync(path.join(ROOT, 'web', 'lib', 'raidRelay.ts'), 'utf8'));
  it('connects only to the relay constant and sends a viewer hello', () => {
    expect(lib).toContain("export const RELAY_URL = 'wss://raidmimic-relay-production.up.railway.app/v1/party'");
    expect(raid).toMatch(/new WebSocket\(RELAY_URL\)/);
    expect(raid).toMatch(/type: 'hello', viewer: true, party: code/);
    expect(raid.match(/new WebSocket\(/g).length).toBe(1);
    expect(raid).not.toMatch(/\bfetch\(/);
  });
  it('never renders relay text as HTML', () => {
    expect(raid).not.toMatch(/dangerouslySetInnerHTML|innerHTML/);
  });
  it('a socket let go of by Stop or a newer Watch never reconnects (Flame trial, 2026-12-16)', () => {
    expect(raid).toMatch(/ws\.onclose = \(e\) => \{\s*if \(wsRef\.current !== ws\) return;\s*wsRef\.current = null;/);
  });
  it('the party code rule matches the relay (apps/raidmimic-relay/lib.js)', async () => {
    const { normalizeCode, CODE_ALPHABET, errorText, codeFromClose, FATAL_CODES } = await import('../web/lib/raidRelay.ts');
    const relay = (await import('node:module')).createRequire(import.meta.url)('../apps/raidmimic-relay/lib.js');
    expect(CODE_ALPHABET).toBe(relay.CODE_ALPHABET);
    expect(normalizeCode(' ab3k7m ')).toBe('AB3K7M');
    expect(normalizeCode('AB3K70')).toBeNull();   // 0 is not in the alphabet
    expect(normalizeCode('AB3K7')).toBeNull();
    expect(errorText('no_party')).toBe('No party with that code.');
    expect(errorText('busy')).toBe('That party is full of watchers. Try later.');
    expect(errorText('party_ended')).toBe('The party ended.');
    expect(errorText('slow_down')).toBe("Couldn't connect.");
    expect(codeFromClose(4404)).toBe('no_party');
    expect(codeFromClose(1013)).toBe('busy');
    expect(codeFromClose(1006)).toBeNull();
    expect(FATAL_CODES).toEqual(['no_party', 'party_ended']);
  });
});
