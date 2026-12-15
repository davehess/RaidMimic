// test/zeal-account-sync.test.js — the Zeal watch list + chosen source follow the Discord account (kind 'zeal').
// Pure merge rules (zealUpdater.mergeZealSync), the bot's account-only kind, the agent's kind acceptance, and the
// Mimic wiring (text, comments stripped).
// Run: npx vitest run test/zeal-account-sync.test.js
import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import path from 'node:path';
import { readSource, sliceBlock, stripJs, ROOT, AGENT_INDEX } from './_source-slice.js';

const require = createRequire(import.meta.url);
const zu = require('../apps/mimic/zealUpdater.js');

const W1 = { id: 'a1', label: 'Test repo', repo: 'someone/zeal', mode: 'newest', pin: '' };
const W2 = { id: 'b2', label: 'Pinned', repo: 'other/zeal', mode: 'pinned', pin: 'v1.0' };
const OLD = '2026-12-01T10:00:00.000Z', NEW = '2026-12-02T10:00:00.000Z';

describe('mergeZealSync', () => {
  it('adopts a newer server copy', () => {
    const m = zu.mergeZealSync({ watch: [W1], source: 'official', syncAt: OLD }, { watch: [W1, W2], source: 'w:b2', updated_at: NEW });
    expect(m.action).toBe('adopt');
    expect(m.next.watch.map(w => w.id)).toEqual(['a1', 'b2']);
    expect(m.next.source).toBe('w:b2');
    expect(m.next.syncAt).toBe(NEW);
  });
  it('pushes when the local copy is newer', () => {
    const m = zu.mergeZealSync({ watch: [W1], source: 'pre', syncAt: NEW }, { watch: [], source: 'official', updated_at: OLD });
    expect(m.action).toBe('push');
    expect(m.next).toMatchObject({ source: 'pre', syncAt: NEW });
    expect(m.next.watch).toHaveLength(1);
  });
  it('adopts when this PC is unstamped and has nothing saved', () => {
    const m = zu.mergeZealSync({ watch: [], source: 'official', syncAt: null }, { watch: [W2], source: 'w:b2', updated_at: OLD });
    expect(m.action).toBe('adopt');
    expect(m.next.source).toBe('w:b2');
  });
  it('pushes (stamping now) when unstamped but it has a list', () => {
    const m = zu.mergeZealSync({ watch: [W1], source: 'official', syncAt: null }, { watch: [], source: 'official', updated_at: OLD });
    expect(m.action).toBe('push');
    expect(Date.parse(m.next.syncAt)).toBeGreaterThan(Date.parse(NEW));
  });
  it('does nothing when the stamps are equal, or nothing exists anywhere', () => {
    expect(zu.mergeZealSync({ watch: [W1], source: 'official', syncAt: OLD }, { watch: [W1], source: 'official', updated_at: OLD }).action).toBe('none');
    expect(zu.mergeZealSync({ watch: [], source: 'official', syncAt: null }, null).action).toBe('none');
  });
  it('pushes a stamped local copy when the server has none', () => {
    expect(zu.mergeZealSync({ watch: [W1], source: 'official', syncAt: OLD }, null).action).toBe('push');
  });
  it('ignores bad server data', () => {
    const local = { watch: [W1], source: 'official', syncAt: OLD };
    for (const bad of [{ watch: 'x', source: 'official', updated_at: NEW }, { watch: [], source: 5, updated_at: NEW },
      { watch: [], source: 'official', updated_at: 'nope' }, { watch: [], source: 'official' }, 'junk']) {
      const m = zu.mergeZealSync(local, bad);
      expect(m.action).toBe('none');
      expect(m.next.watch).toHaveLength(1);
    }
  });
  it('an unknown watch source falls back to official; junk list entries are cleaned', () => {
    const m = zu.mergeZealSync({ watch: [], source: 'official', syncAt: OLD },
      { watch: [W1, { id: '../x', repo: 'bad' }], source: 'w:gone', updated_at: NEW });
    expect(m.action).toBe('adopt');
    expect(m.next.source).toBe('official');
    expect(m.next.watch).toHaveLength(1);
  });
});

describe('agent /api/settings accepts zeal', () => {
  const block = sliceBlock(readSource(AGENT_INDEX), '// ── Settings sync', '// ── end Settings sync ──');
  const make = () => {
    return new Function(`
      const sent = []; const _mapFetchAllowed = () => true;
      const _mapActiveCharacter = () => 'Aldenmar';
      const _mapSyncRequest = (m, q, b, done) => { sent.push({ m, q, b }); done(null, 200, Buffer.from('{"account":{"watch":[]}}')); };
      ${block}
      return { sent, _settingsKind, _settingsGet };
    `)();
  };
  it('kind check and no character in the relayed query', () => {
    const r = make();
    expect(r._settingsKind('zeal')).toBe('zeal');
    expect(r._settingsKind('nope')).toBe('');
    r._settingsGet('zeal', '', () => {});
    expect(r.sent[0].q).toBe('?kind=zeal');
  });
  it('the handlers force account level for zeal', () => {
    const src = stripJs(block);
    expect(src).toMatch(/_settingsAccountOnly\(kind\) \? ''/);
    expect(src).toMatch(/const wantChar = !_settingsAccountOnly\(kind\)/);
  });
});

describe('Mimic wiring', () => {
  const main = stripJs(readSource(path.join(ROOT, 'apps', 'mimic', 'main.js')));
  it('both change handlers stamp and send; the pull starts with the agent', () => {
    const watchH = sliceBlock(main, "ipcMain.handle('zeal-watch-save'", "ipcMain.handle('zeal-list-releases'");
    expect(watchH).toMatch(/_zealSyncTouch\(cfg\)/);
    const srcH = sliceBlock(main, "ipcMain.handle('zeal-set-source'", '\n});');
    expect(srcH).toMatch(/_zealSyncTouch\(cfg\)/);
    expect(main).toMatch(/_zealSyncStart\(\)/);
    expect(main).toMatch(/30 \* 60 \* 1000/);
  });
  it('the pull never installs Zeal', () => {
    const pull = sliceBlock(main, 'async function _zealSyncPull', 'let _zealSyncTimer');
    expect(pull).not.toMatch(/\.install\(/);
    expect(pull).toMatch(/mergeZealSync/);
  });
});
