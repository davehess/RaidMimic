// test/office-data.test.js: /tribunal (was /office) maps feedback rows, versions and releases to the scene
// (web/lib/officeData.ts).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { feedbackWorkers, releaseParcels, releaseKeepers, zealBuilds, reportTexts, mimicHeads } from '../web/lib/officeData.ts';
import { canOpenReport } from '../web/lib/feedbackReport.ts';
import { stripJs } from './_source-slice.js';

describe('tribunal desks show what runs there', () => {
  it('beta, main · live, Tower and fork each get their running versions; a missing or odd version is skipped', () => {
    const k = releaseKeepers({
      bot: '4.1.52', web: '2.2.86', agent: '4.1.24', bristlebane: '1.0.0', webBeta: '2.2.87', agentBeta: '<img>',
      mimicStable: '3.3.1', mimicBeta: '3.3.2-beta.14', zealBuilds: [{ name: 'pipefile', tag: 'test-pipefile-build' }, { name: 'x"><script>', tag: 'bad' }],
    });
    const at = d => k.filter(w => w.desk === d).map(w => w.title);
    expect(at('beta')).toEqual(['Mimic 3.3.2-beta.14', 'Web 2.2.87']);
    expect(at('main')).toEqual(['Bot 4.1.52', 'Web 2.2.86', 'Mimic 3.3.1', 'Agent 4.1.24']);
    expect(at('tower')).toEqual(['Bristlebane 1.0.0']);
    expect(at('fork')).toEqual(['Zeal pipefile']);
    expect(k.every(w => w.kind === 'release' && !w.text)).toBe(true);
    expect(k.find(w => w.title === 'Mimic 3.3.1').href).toBe('https://github.com/davehess/raidmimic/releases/tag/v3.3.1');
  });
  it('the fork desk shows the newest three test builds, not the old rolling betas', () => {
    const z = zealBuilds([
      { tag_name: 'wolfpack-beta', name: 'Wolf Pack Zeal beta', draft: false, published_at: '2026-12-20' },
      { tag_name: 'test-a-build', name: '', draft: false, published_at: '2026-12-10' },
      { tag_name: 'test-b-build', name: '', draft: false, published_at: '2026-12-16' },
      { tag_name: 'test-c-build', name: '', draft: true, published_at: '2026-12-17' },
      { tag_name: 'test-d-build', name: '', draft: false, published_at: '2026-12-12' },
      { tag_name: 'test-e-build', name: '', draft: false, published_at: '2026-12-01' },
    ]);
    expect(z.map(b => b.name)).toEqual(['b', 'd', 'a']);
  });
  it('the Mimic heads are the newest stable and the newest -beta.N', () => {
    const asset = [{ name: 'Raid-Mimic-Setup-1.exe' }];
    const r = (tag, pre, at) => ({ tag_name: tag, prerelease: pre, draft: false, published_at: at, assets: asset });
    expect(mimicHeads([r('v3.3.2-beta.14', true, '2026-12-16'), r('v3.3.1', false, '2026-12-10'), r('v3.0.0-alpha.9', true, '2026-12-17')]))
      .toEqual({ stable: '3.3.1', beta: '3.3.2-beta.14' });
  });
});

describe('a report\'s words reach only a viewer who may open it', () => {
  const rows = [
    { ref: 1, message: '[from wolfpack.quest] mine', submitter_discord_id: 'me' },
    { ref: 2, message: 'someone else', submitter_discord_id: 'other' },
    { ref: 3, message: 'no submitter', submitter_discord_id: null },
  ];
  it('a member sees only their own report, without the source prefix', () => {
    const t = reportTexts(rows, s => canOpenReport('me', s, false));
    expect([...t.entries()]).toEqual([[1, 'mine']]);
  });
  it('an officer sees every one', () => {
    expect([...reportTexts(rows, s => canOpenReport('me', s, true)).keys()]).toEqual([1, 2, 3]);
  });
  it('a viewer with no linked Discord id sees none', () => {
    expect(reportTexts(rows, s => canOpenReport(null, s, false)).size).toBe(0);
  });
  it('the page checks the viewer before attaching words, and never sends the submitter id to the browser', () => {
    const src = readFileSync(new URL('../web/app/tribunal/page.tsx', import.meta.url), 'utf8').split('\n').filter(l => !/^\s*\/\//.test(l)).join('\n');
    expect(src).toMatch(/canOpenReport\(viewer\.discordId, submitter, viewer\.officer\)/);
    expect(src).not.toMatch(/submitter_discord_id[^\n]*OfficeSceneIso|w\.submitter/);
  });
});

describe('the picked party and case views are the only ones left', () => {
  const code = f => stripJs(readFileSync(new URL(`../web/app/tribunal/${f}`, import.meta.url), 'utf8'));
  it('no ?party or ?v search param, no timeline, no plain-chip or name-plate party', () => {
    expect(code('page.tsx')).not.toMatch(/searchParams|party=|variant=/);
    expect(code('CaseFiles.tsx')).not.toMatch(/Timeline|variant/);
    expect(code('OfficeSceneIso.tsx')).not.toMatch(/party\?:|party ===/);
    expect(code('TribunalRoom.tsx')).not.toMatch(/PartyMode|mode === '[ab]'|agentVer|trunc\(/);
  });
  it('a case with a guilty verdict and no written finding gets the short "failed, no notes kept" row', () => {
    expect(code('CaseFiles.tsx')).toMatch(/failed, no notes kept/);
  });
});

describe('old /office links', () => {
  it('redirect to /tribunal', () => {
    expect(readFileSync(new URL('../web/next.config.js', import.meta.url), 'utf8')).toMatch(/source: '\/office', destination: '\/tribunal'/);
  });
});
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
  it('the queued changes are one party for the next stable; none is guilty, and none has passed all six yet', () => {
    const q = TRIBUNAL_CASES.filter(x => x.end === 'queued');
    expect(q.length).toBeGreaterThan(1);
    for (const c of q) {
      for (const l of c.verdicts) expect(['p', '?', 'n']).toContain(l[l.length - 1]);
      expect(c.verdicts.some(l => l[l.length - 1] === '?'), `${c.title} is fully judged: it is not queued`).toBe(true);
    }
    expect(partyOf(TRIBUNAL_CASES, q[0]).map(x => x.title)).toEqual(q.map(x => x.title));
    expect(new Set(q.map(x => x.release)).size).toBe(1);
    expect(q.every(x => !x.big)).toBe(true);
    // the party's release has not shipped: nothing with that release stands in the victors' hall
    expect(TRIBUNAL_CASES.some(x => x.end === 'ship' && x.release === q[0].release)).toBe(false);
  });
  it('every queued change names the Mimic beta build that carries it, or is marked next; builds never go backwards with the agent version', () => {
    const q = TRIBUNAL_CASES.filter(x => x.end === 'queued');
    for (const c of q) expect(c.beta === 'next' || Number.isInteger(c.beta), `${c.title} has no beta number`).toBe(true);
    const nums = q.map(c => c.beta).filter(b => typeof b === 'number');
    expect(nums).toEqual([...nums].sort((a, b) => a - b));
    expect(q.filter(c => c.beta === 'next').length).toBeLessThan(q.length);
  });
  it('a finding sits on a trial that ran, and a named round is a verdict that trial has', () => {
    let seen = 0;
    for (const c of TRIBUNAL_CASES) {
      for (const [ji, list] of Object.entries(c.findings ?? {})) {
        const vs = c.verdicts[Number(ji)];
        expect(vs, `${c.title} trial ${ji}`).toBeDefined();
        expect(vs.every(v => v === 'n' || v === '?'), `${c.title}: a finding on a trial that did not run`).toBe(false);
        for (const f of list) {
          seen++;
          expect(f.text.length).toBeGreaterThan(10);
          if (f.round !== undefined) expect(f.round, `${c.title} ${TRIALS[ji]}`).toBeLessThan(vs.length);
        }
      }
    }
    expect(seen).toBeGreaterThan(5);
  });
  it('every shipped case that convicted says what each conviction trial found, or that it was not written down', () => {
    for (const c of TRIBUNAL_CASES.filter(x => x.end === 'ship')) {
      c.verdicts.forEach((vs, ji) => {
        if (vs.includes('g')) expect(c.findings?.[ji]?.length, `${c.title} ${TRIALS[ji]}`).toBeGreaterThan(0);
      });
    }
  });
});
