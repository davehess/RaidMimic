// Decision logs live in a private repo, never in this public one (the guild lead, 2026-12-31). This fails if one comes
// back, for example with an old branch.
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

const DOCS = path.join(__dirname, '..', 'docs');

describe('decision logs stay out of the public repo', () => {
  it('has no docs/decisions folder', () => {
    expect(fs.existsSync(path.join(DOCS, 'decisions'))).toBe(false);
  });

  it('has no dated decision logs', () => {
    expect(fs.readdirSync(DOCS).filter(f => /^DECISIONS-/i.test(f))).toEqual([]);
  });
});
