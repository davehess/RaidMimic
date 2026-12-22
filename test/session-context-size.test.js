// What a session is handed at start must stay small enough to be read. CLAUDE.md grew to 1,616 lines, and the digest to
// 30 KB, which Claude Code cuts to a 2,000-character preview.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');

describe('session start context', () => {
  it('keeps CLAUDE.md under 200 lines', () => {
    expect(read('CLAUDE.md').split('\n').length).toBeLessThan(200);
  });

  it('keeps the digest under the hook output cap, with the file map and open items in it', () => {
    const out = execFileSync('bash', [path.join(ROOT, '.claude/hooks/session-digest.sh')], { encoding: 'utf8' });
    expect(Buffer.byteLength(out)).toBeLessThan(8000);
    expect(out.indexOf('docs/HOW-ITS-BUILT.md')).toBeLessThan(2000);
    expect((out.match(/^- /gm) || []).length).toBeGreaterThan(5);
  });

  it('lists every area rule file in CLAUDE.md, and every listed file exists with paths', () => {
    const listed = [...new Set([...read('CLAUDE.md').matchAll(/\.claude\/rules\/([\w-]+\.md)/g)].map(m => m[1]))].sort();
    const onDisk = fs.readdirSync(path.join(ROOT, '.claude/rules')).sort();
    expect(listed).toEqual(onDisk);
    for (const f of onDisk) expect(read('.claude/rules/' + f)).toMatch(/^---\npaths:\n( {2}- "[^"]+"\n)+---\n/);
  });
});
