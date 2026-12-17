// test/office-data.test.js: /office maps feedback rows and releases to the scene (web/lib/officeData.ts).
import { describe, it, expect } from 'vitest';
import { feedbackWorkers, releaseParcels } from '../web/lib/officeData.ts';
import { TRIBUNAL_CASES, TRIALS, partyOf } from '../web/lib/officeTribunal.ts';

describe('office feedback workers', () => {
  const rows = [
    { ref: 9, category: 'bug', status: 'new' },
    { ref: 8, category: 'idea', status: 'on_beta' },
    { ref: 7, category: 'bug', status: 'addressed' },
    { ref: 6, category: 'bug', status: 'wont_fix' },
    { ref: 5, category: 'bug', status: 'duplicate' },
    { ref: 4, category: 'weird', status: 'acked' },
  ];
  it('puts each status at its desk and drops closed ones', () => {
    const w = feedbackWorkers(rows);
    expect(w.map(x => [x.id, x.desk, x.st])).toEqual([
      ['FB-9', 'desk', 'wait'], ['FB-8', 'beta', 'ok'], ['FB-7', 'ship', 'ship'], ['FB-4', 'desk', 'wait'],
    ]);
  });
  it('never carries report text and reads an unknown category as Feedback', () => {
    const w = feedbackWorkers(rows);
    expect(w[3].title).toBe('FB-4 · Feedback');
  });
  it('carries filed / seen / app facts and only the bot history lines, never officer notes or the report text', () => {
    const [w] = feedbackWorkers([{
      ref: 144, category: 'bug', status: 'addressed', submitted_at: '2026-12-11T16:34:22Z', acked_at: '2026-12-11T18:08:50Z',
      client: 'mimic', client_version: '3.3.0-beta.8', platform: 'win32', message: 'SECRET REPORT TEXT',
      notes: '2026-12-11 🧪 On beta (4822d2e) — CH metronome: never blank now.\nofficer: call them back, SECRET NOTE\n2026-12-13 ✅ Implemented (40c12f1) — stable cut',
    }]);
    expect(w.facts).toEqual(['Filed Dec 11 from Mimic 3.3.0-beta.8 on Windows', 'Seen by an officer Dec 11']);
    expect(w.history.map(h => [h.date, h.label])).toEqual([['2026-12-11', '🧪 On the beta'], ['2026-12-13', '✅ Fixed and live']]);
    expect(JSON.stringify(w)).not.toMatch(/SECRET/);
  });
  it('an odd client version string is dropped, not shown', () => {
    const [w] = feedbackWorkers([{ ref: 1, category: 'bug', status: 'new', submitted_at: '2026-12-01T00:00:00Z', client: 'mimic', client_version: '<b>x</b>' }]);
    expect(w.facts[0]).toBe('Filed Nov 30 from Mimic');
  });
  it('caps each desk', () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ ref: i + 1, category: 'bug', status: 'new' }));
    expect(feedbackWorkers(many, 4)).toHaveLength(4);
  });
});

describe('office release parcels', () => {
  const asset = [{ name: 'Raid-Mimic-Setup-1.0.0.exe' }];
  const rel = (tag, prerelease, at, assets = asset) => ({ tag_name: tag, prerelease, draft: false, published_at: at, assets });
  it('keeps stable and -beta.N only, newest first', () => {
    const p = releaseParcels([
      rel('v3.0.0-alpha.12', true, '2026-12-17'),
      rel('v3.3.2', false, '2026-12-15'),
      rel('v3.3.3-beta.4', true, '2026-12-16'),
      rel('v3.3.3-linux.2', true, '2026-12-16'),
      rel('v3.3.3-beta.4-win7.12', true, '2026-12-18'),
      rel('v3.3.1', false, '2026-12-10', [{ name: 'notes.txt' }]),
    ]);
    expect(p).toEqual([{ tag: '3.3.3-beta.4', kind: 'beta' }, { tag: '3.3.2', kind: 'stable' }]);
  });
});

describe('tribunal data', () => {
  it('has one verdict list per trial and only known verdicts', () => {
    for (const c of TRIBUNAL_CASES) {
      expect(c.verdicts).toHaveLength(TRIALS.length);
      for (const l of c.verdicts) for (const v of l) expect(['p', 'g', 'n', '?']).toContain(v);
    }
  });
  it('the boss is the release: every case names one, and none names a boss from the game', () => {
    for (const c of TRIBUNAL_CASES) {
      expect(typeof c.release).toBe('string');
      expect(c.release.length).toBeGreaterThan(0);
      expect(c).not.toHaveProperty('boss');
    }
    expect(JSON.stringify(TRIBUNAL_CASES)).not.toMatch(/Rathe|Council(?!man )/);
  });
  it('a normal change fights with every shipped change of its release; a big or held one goes alone', () => {
    const mk = (title, release, big = false, end = 'ship') => ({ title, release, big, end, verdicts: [[], [], [], [], [], []], why: '' });
    const a = mk('a', 'Web 1'), b = mk('b', 'Web 1'), c = mk('c', 'Web 2'), big = mk('d', 'Web 1', true), held = mk('e', 'Web 1', false, 'held');
    const all = [a, b, c, big, held];
    expect(partyOf(all, a).map(x => x.title)).toEqual(['a', 'b']);
    expect(partyOf(all, c)).toEqual([c]);
    expect(partyOf(all, big)).toEqual([big]);
    expect(partyOf(all, held)).toEqual([held]);
    const q1 = mk('q1', 'Mimic 1', false, 'queued'), q2 = mk('q2', 'Mimic 1', false, 'queued');
    expect(partyOf([a, q1, q2], q1).map(x => x.title)).toEqual(['q1', 'q2']);
    expect(partyOf([a, q1, q2], a)).toEqual([a]);
  });
  it('a queued change has had no trial run: every verdict is "?", and the Mimic 3.3.2 beta queue is one party of three', () => {
    for (const c of TRIBUNAL_CASES.filter(x => x.end === 'queued')) for (const l of c.verdicts) expect(l).toEqual(['?']);
    const q = TRIBUNAL_CASES.filter(x => x.end === 'queued');
    expect(q).toHaveLength(3);
    expect(partyOf(TRIBUNAL_CASES, q[0]).map(x => x.title)).toEqual(q.map(x => x.title));
    expect(q.every(x => x.release === 'Mimic 3.3.2' && !x.big)).toBe(true);
  });
});
