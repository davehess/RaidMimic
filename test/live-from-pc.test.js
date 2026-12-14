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
});
