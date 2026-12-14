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
  it('fetches exactly the local bridge URL', () => {
    expect(client).toContain("const BRIDGE_URL = 'http://127.0.0.1:7777/api/web-bridge'");
    expect(client).toMatch(/fetch\(BRIDGE_URL,/);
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
