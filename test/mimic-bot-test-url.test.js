// A test run against a local stand-in bot (scripts/hate-sim-bot.js; docs/RUNBOOK-mimic-tripwire.md): Mimic launched with MIMIC_BOT_URL talks to that
// bot instead of the guild's, but only a localhost address is taken, and the override is read at call time, never saved.
import { describe, it, expect, afterEach } from 'vitest';
import { readSource, sliceBlock, evalBlock, stripJs, ROOT } from './_source-slice.js';
import path from 'node:path';

const MAIN = path.join(ROOT, 'apps/mimic/main.js');
const src = readSource(MAIN);
const block = sliceBlock(src, 'function _botTestUrl() {', 'function _botBaseUrl(cfg) {').replace(/function _botBaseUrl\(cfg\) \{$/, '');
const { _botTestUrl, _effectiveBotUrl } = evalBlock(block, ['_botTestUrl', '_effectiveBotUrl']);
const CFG = { botUrl: 'https://wolfpackparse.up.railway.app/api/agent/encounter' };

describe('MIMIC_BOT_URL: a local stand-in bot for test runs', () => {
  const saved = process.env.MIMIC_BOT_URL;
  afterEach(() => { if (saved == null) delete process.env.MIMIC_BOT_URL; else process.env.MIMIC_BOT_URL = saved; });
  it('unset: the saved bot', () => {
    delete process.env.MIMIC_BOT_URL;
    expect(_botTestUrl()).toBe(null);
    expect(_effectiveBotUrl(CFG)).toBe(CFG.botUrl);
  });
  it('a localhost stand-in replaces it', () => {
    process.env.MIMIC_BOT_URL = 'http://127.0.0.1:8787/api/agent/encounter';
    expect(_effectiveBotUrl(CFG)).toBe('http://127.0.0.1:8787/api/agent/encounter');
    process.env.MIMIC_BOT_URL = ' http://localhost:9000/api/agent/encounter ';
    expect(_effectiveBotUrl(CFG)).toBe('http://localhost:9000/api/agent/encounter');
  });
  it('anything that is not a localhost bot address is ignored', () => {
    for (const bad of ['https://evil.example/api/agent/encounter', 'http://127.0.0.1.evil.example/api/agent/encounter',
      'http://192.168.1.5:8787/api/agent/encounter', 'http://127.0.0.1:8787/', 'javascript:alert(1)']) {
      process.env.MIMIC_BOT_URL = bad;
      expect(_effectiveBotUrl(CFG)).toBe(CFG.botUrl);
    }
  });
  it('every bot address Mimic uses goes through the override, and it is never written into the config', () => {
    const code = stripJs(src);
    expect(code).toMatch(/new URL\(_effectiveBotUrl\(cfg\)\)\.origin/);
    expect(code).toMatch(/args\.push\('--bot-url', _effectiveBotUrl\(cfg\)\)/);
    expect(code).toMatch(/if \(_botTestUrl\(\)\) env\.WOLFPACK_BOT_URL = _botTestUrl\(\)/);
    expect(code).not.toMatch(/cfg\.botUrl\s*=\s*_effectiveBotUrl|cfg\.botUrl\s*=\s*process\.env\.MIMIC_BOT_URL/);
  });
});
