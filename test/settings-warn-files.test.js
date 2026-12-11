// test/settings-warn-files.test.js — Mimic Settings "Why Windows warns about these files" (the guild lead, 2026-12-11).
// The list is a data array rendered by one function. Pins: every entry's hash reaches the page, a hash is 64 hex
// characters, and nothing on the card tells a player to turn Defender off.
//
// Run: npx vitest run test/settings-warn-files.test.js

import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { ROOT, readSource } from './_source-slice.js';

const raw = readSource(path.join(ROOT, 'apps', 'mimic', 'settings.html'));
const decl = raw.indexOf('const WARN_FILES = [');
// The array is indented inside the page's script, so bound on its own closing line.
const WARN_FILES = new Function('return ' + raw.slice(raw.indexOf('[', decl), raw.indexOf('\n  ];', decl) + 4))();

// Whole-line comment strip only (a `//`-anywhere strip would eat https:// inside strings).
const stripped = raw.replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '')
  .split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');

// Run the real renderer against a tiny DOM stand-in.
function render() {
  const start = stripped.indexOf('function renderWarnFiles()');
  const end = stripped.indexOf('renderWarnFiles();', start);
  const fn = stripped.slice(start, end);
  const mk = (tag) => ({ tag, className: '', textContent: '', innerHTML: '', childNodes: [],
    appendChild(c) { this.childNodes.push(c); return c; } });
  const els = { warnFiles: mk('div'), warnCheck: mk('div') };
  const document = { getElementById: (id) => els[id], createElement: mk };
  // eslint-disable-next-line no-new-func
  new Function('document', 'WARN_FILES', 'WARN_GENERAL', fn + '\nrenderWarnFiles();')(document, WARN_FILES, 'general');
  const all = [];
  const walk = (n) => { all.push(n.textContent + ' ' + n.innerHTML); n.childNodes.forEach(walk); };
  walk(els.warnFiles); walk(els.warnCheck);
  return all.join('\n');
}

describe('Settings: why Windows warns', () => {
  it('has the Windows Defender neighbour and its own section in the This PC group', () => {
    expect(stripped).toMatch(/<h2 data-group="This PC" data-nav="Why Windows warns">/);
    expect(stripped).toMatch(/id="warnFiles"/);
  });

  it('every hash is 64 hex characters and appears on the rendered page with its check command', () => {
    const hashed = WARN_FILES.filter((f) => f.sha256);
    expect(hashed.length).toBeGreaterThanOrEqual(2);
    const out = render();
    for (const f of hashed) {
      expect(f.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(out).toContain(f.sha256);
      expect(out).toContain('Get-FileHash .\\' + f.file);
    }
  });

  it('every entry is rendered by name and says a match is not a safety verdict', () => {
    const out = render();
    for (const f of WARN_FILES) expect(out).toContain(f.name);
    expect(out).toMatch(/does not mean the file is safe/);
  });

  it('no entry or line tells the player to disable Defender or antivirus', () => {
    const out = render() + JSON.stringify(WARN_FILES);
    expect(out).not.toMatch(/\b(turn|switch)\b[^.]{0,30}\boff\b/i);
    expect(out).not.toMatch(/\bdisabl\w*\b/i);
    expect(out).not.toMatch(/\bexclu\w*\b/i);
  });
});
