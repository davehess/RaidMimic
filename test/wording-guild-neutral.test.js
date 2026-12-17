// Raid Mimic is for any guild (the guild lead, 2026-12-03: "go ahead with the Wolf Pack wording sweep"). A player of
// another guild, or a local-only player, must never see Wolf Pack's name or website in the desktop app; a Wolf Pack
// player still does, because the wording comes from the guild the app is linked to.
//
// Two halves:
//   1. TEXT: the comment-stripped source of every page that talks to the player has no hard-coded "Wolf Pack" or
//      "wolfpack.quest" except what the allow-list below names, each with the reason it is the right thing to keep.
//   2. BEHAVIOUR: the helpers that supply the name and the site return "your guild" / no link with no guild, and the
//      guild's own name and site when one is linked. Each is the REAL function, sliced out of its file.
//
// Run: npx vitest run test/wording-guild-neutral.test.js
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ROOT, AGENT_INDEX, sliceBlock, stripJs } from './_source-slice.js';
import { START, END } from './_tray-menu-harness.js';

const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const stripHtml = (s) => stripJs(s.replace(/<!--[\s\S]*?-->/g, ''));
const require_ = createRequire(import.meta.url);

// What may stay, as fragments removed from a line before it is checked. Anything left that still says Wolf Pack fails.
const ALLOWED = [
  [/WOLFPACK_[A-Z_]+/g, 'environment variable names are identifiers, not wording'],
  [/wolfpack-logsync(\/|\\\\)?/gi, 'the agent\'s package, file and header name'],
  [/x-wolfpack-[a-z-]+/gi, 'a request header name'],
  [/wolfpackQuestLink/g, 'an element id'],
  [/slug: 'wolfpack'/g, 'the built-in guild\'s slug: an identifier (its display name is "your guild" until the status arrives)'],
  [/\(testall\|wolfpack\)-/g, 'the tag Zeal prints for the guild\'s own Zeal build: a pattern, not wording'],
  [/\^wolfpack-\//g, 'the same Zeal build tag, in the dashboard'],
  [/'🐺 Wolf Pack Zeal'/g, 'the guild\'s own Zeal build label, shown only on a crash from that build (genuinely about Wolf Pack)'],
  [/wolfpack-mimic/g, 'the install\'s folder name in a path'],
  [/wolfpackparse\.up\.railway\.app(\/api\/agent\/encounter)?/g, 'the built-in guild\'s bot address: a default config value, not wording'],
  [/new Set\(\['https:\/\/b\.wolfpack\.quest'\]\)/g, 'the web bridge\'s allowed origin (WEB_BRIDGE_ORIGINS): config, not wording; the page names it from there'],
];
// Whole lines that stay: the setup page's stand-in answers for a browser preview without Mimic (sample data, never shown to a player).
const LINES = [/^\s*hubList: ok\(/];
const left = (line) => {
  let t = line;
  for (const [rx] of ALLOWED) t = t.replace(rx, '');
  return t;
};
const offenders = (src) => src.split('\n').map((l, i) => ({ l, n: i + 1 }))
  .filter((x) => !LINES.some((rx) => rx.test(x.l)) && /wolf ?pack|wolfpack\.quest/i.test(left(x.l)));

describe('no hard-coded Wolf Pack wording in what the player reads', () => {
  it('the scan itself bites: wording is caught, identifiers and comments are not', () => {
    expect(offenders("x = 'Sign in to Wolf Pack';")).toHaveLength(1);
    expect(offenders("x = 'Open wolfpack.quest ↗';")).toHaveLength(1);
    expect(offenders("x = process.env.WOLFPACK_TOKEN; y = 'wolfpack-logsync/1';")).toHaveLength(0);
    expect(offenders(stripHtml("<!-- Wolf Pack -->\n// Wolf Pack\nx = 1;"))).toHaveLength(0);
  });

  const pages = {
    'packages/wolfpack-logsync/dashboard.html': stripHtml(read('packages', 'wolfpack-logsync', 'dashboard.html')),
    'apps/mimic/settings.html': stripHtml(read('apps', 'mimic', 'settings.html')),
    'apps/mimic/welcome.html': stripHtml(read('apps', 'mimic', 'welcome.html')),
    'apps/mimic/loading.html': stripHtml(read('apps', 'mimic', 'loading.html')),
    'apps/mimic/chat.html': stripHtml(read('apps', 'mimic', 'chat.html')),
    'apps/mimic/mobinfo.html': stripHtml(read('apps', 'mimic', 'mobinfo.html')),
    'apps/mimic/popraid.html': stripHtml(read('apps', 'mimic', 'popraid.html')),
    'apps/mimic/zealhealth.html': stripHtml(read('apps', 'mimic', 'zealhealth.html')),
  };
  for (const [file, src] of Object.entries(pages)) {
    it(file, () => {
      // The base64 logo in the dashboard header is not text.
      const text = src.replace(/data:image\/[a-z]+;base64,[A-Za-z0-9+/=]+/g, '');
      expect(offenders(text).map((x) => x.n + ': ' + x.l.trim().slice(0, 140))).toEqual([]);
    });
  }

  it('the tray labels in main.js', () => {
    const main = read('apps', 'mimic', 'main.js');
    const a = main.indexOf(START), b = main.indexOf(END, a);
    expect(a).toBeGreaterThan(-1);
    const tray = stripJs(main.slice(a, b + END.length));
    expect(offenders(tray).map((x) => x.n + ': ' + x.l.trim().slice(0, 140))).toEqual([]);
    // The uninstall dialog and the not-heard note name the guild through the helper, never in the string.
    const code = stripJs(main);
    expect(code).toContain("((_guildForUi(loadConfig()) || {}).name || 'guild') + ' login");
    expect(code).not.toMatch(/'[^'\n]*Wolf Pack login/);
    expect(code).not.toMatch(/so wolfpack\.quest has not heard it/);
  });

  it('the agent\'s user-facing messages and the model licence line', () => {
    const agent = stripJs(read('packages', 'wolfpack-logsync', 'index.js').split('const WEB_HTML = `')[0]) + '\n' + stripJs(read('packages', 'wolfpack-logsync', 'index.js').split('</html>`;')[1] || '');
    const bad = offenders(agent).map((x) => x.l.trim().slice(0, 140));
    // Kept: the standalone parser's own download name in the restart hint (the file the guild's announcement channel hands out),
    // the Wolf Pack default shown only when a standalone agent is on the built-in bot address (the helper below), the tell regexes
    // for an officer chat channel's name, the OpenDKP client name default, and the list of web origins allowed to read the
    // local bridge (addresses the code checks, never shown to the player).
    expect(bad.filter((l) => !/WolfPackParser\.zip|name: 'Wolf Pack', site: 'https:\/\/wolfpack\.quest'|Wolfpackofficer|client_name|OPENDKP_CLIENT_NAME|x-wolfpack-local|wolfpack-logsync v|^const WEB_BRIDGE_ORIGINS = new Set\(/.test(l))).toEqual([]);
    expect(read('apps', 'mimic', 'neuralVoice.js')).toContain("'Licence not checked by Raid Mimic — read the model card'");
    expect(JSON.parse(read('apps', 'mimic', 'piper-voices.json')) && read('apps', 'mimic', 'piper-voices.json')).not.toMatch(/not checked by Wolf Pack/);
  });
});

describe('the dashboard helper: "your guild" with no guild, the guild\'s name and site with one', () => {
  const dash = read('packages', 'wolfpack-logsync', 'dashboard.html');
  const src = dash.slice(dash.indexOf('// The guild this install is linked to'), dash.indexOf('\nasync function refresh() {'));
  const make = (state) => new Function('window', src + '\nreturn { wpGuildName, wpGuildAccount, wpGuildRecord, wpGuildSite, wpGuildSiteWord };')({ __wpLastState: state });

  it('no state, no guild, local-only: neutral wording and no link', () => {
    for (const state of [undefined, {}, { guild: null }, { guild: 'Wolf Pack' }]) {
      const g = make(state);
      expect(g.wpGuildName()).toBe('your guild');
      expect(g.wpGuildAccount()).toBe('guild account');
      expect(g.wpGuildRecord()).toBe("your guild's record");
      expect(g.wpGuildSite('/admin/triggers')).toBe('');
      expect(g.wpGuildSiteWord()).toBe("your guild's site");
    }
  });
  it('a guild with a name but no website names it and still shows no link', () => {
    const g = make({ guild: { name: 'Ashen Vow', site: '' } });
    expect(g.wpGuildName()).toBe('Ashen Vow');
    expect(g.wpGuildAccount()).toBe('Ashen Vow account');
    expect(g.wpGuildSite('/me')).toBe('');
  });
  it('a linked guild gives its own name and its own website, never another\'s', () => {
    const g = make({ guild: { name: 'Ashen Vow', site: 'https://ashenvow.example/' } });
    expect(g.wpGuildName()).toBe('Ashen Vow');
    expect(g.wpGuildRecord()).toBe('the Ashen Vow record');
    expect(g.wpGuildSite('/admin/triggers')).toBe('https://ashenvow.example/admin/triggers');
    expect(g.wpGuildSite('')).toBe('https://ashenvow.example');
    expect(g.wpGuildSiteWord()).toBe('ashenvow.example');
    expect(g.wpGuildSite('/me')).not.toMatch(/wolfpack/);
  });
  it('a site that is not a plain https address is dropped (it goes into href attributes)', () => {
    expect(make({ guild: { name: 'X', site: 'javascript:alert(1)' } }).wpGuildSite('/me')).toBe('');
    expect(make({ guild: { name: 'X', site: 'https://a.example/"onmouseover="x' } }).wpGuildSite('/me')).toBe('');
  });
});

describe('Mimic main: which guild the pages name', () => {
  const hubs = require_(path.join(ROOT, 'apps', 'mimic', 'hubs.js'));
  const main = read('apps', 'mimic', 'main.js');
  const block = sliceBlock(main, 'function _guildForUi(cfg) {', ': "your guild\'s site"; }');
  const run = (cfg, token) => new Function('hubs', 'resolveUploadToken', 'cfg', block + '\nreturn { g: _guildForUi(cfg), word: _guildSiteWord(_guildForUi(cfg)) };')(hubs, () => token || null, cfg);

  it('a fresh install that never signed in names no guild (local-only)', () => {
    const r = run({}, null);
    expect(r.g).toBeNull();
    expect(r.word).toBe("your guild's site");
  });
  it('the built-in default counts once there is a token or a sign-in', () => {
    expect(run({}, 'tok').g).toEqual({ name: 'Wolf Pack', site: 'https://wolfpack.quest' });
    expect(run({ session: { identity: { discord_id: '1' } } }, null).g).toMatchObject({ name: 'Wolf Pack' });
  });
  it('a guild picked in Settings counts at once, with its own name and site', () => {
    const cfg = { botUrl: 'https://bot.ashenvow.example/api/agent/encounter', hub: { slug: 'ashen-vow', display_name: 'Ashen Vow', url: 'https://bot.ashenvow.example', site: 'https://ashenvow.example' } };
    const r = run(cfg, null);
    expect(r.g).toEqual({ name: 'Ashen Vow', site: 'https://ashenvow.example' });
    expect(r.word).toBe('ashenvow.example');
  });
  it('a pasted self-hosted guild has a name (its host) and no site', () => {
    const cfg = { botUrl: 'https://bot.other.example/api/agent/encounter' };
    expect(run(cfg, null).g).toEqual({ name: 'bot.other.example', site: '' });
  });
  it('the no-guild flag-sync link names none, even signed in', () => {
    const cfg = { botUrl: hubs.PLAYER_HUB.url + '/api/agent/encounter', hub: hubs.PLAYER_HUB, session: { identity: { scope: 'player' } } };
    expect(run(cfg, 'tok').g).toBeNull();
  });
  it('the status the pages read carries it, and the agent is told the guild through the environment', () => {
    const code = stripJs(main);
    expect(code).toMatch(/guild: _guildForUi\(cfg\),/);
    expect(code).toMatch(/env\.WOLFPACK_GUILD_NAME = hub\.display_name;/);
  });
});

describe('the agent: the dashboard\'s guild', () => {
  const agent = read('packages', 'wolfpack-logsync', 'index.js');
  const block = sliceBlock(agent, 'function _guildForUi() {', ": 'guild account'; }");
  const guild = (env, { token, uploadOpts }) => new Function('process', '_mimicSessionToken', '_uploadOpts', 'DEFAULT_BOT_URL',
    block + '\nreturn { g: _guildForUi(), srv: _guildServerWord(), acct: _guildAccountWord() };')({ env }, token || '', uploadOpts || null, 'https://wolfpackparse.up.railway.app/api/agent/encounter');

  it('local-only (no token): no guild', () => {
    const r = guild({ WOLFPACK_CLIENT: 'mimic', WOLFPACK_GUILD_NAME: 'Wolf Pack', WOLFPACK_GUILD_SITE: 'https://wolfpack.quest' }, { uploadOpts: { botUrl: 'x', token: '' } });
    expect(r.g).toBeNull();
    expect(r.srv).toBe("your guild's server");
    expect(r.acct).toBe('guild account');
  });
  it('under Mimic, the hub it names once there is a token', () => {
    const r = guild({ WOLFPACK_CLIENT: 'mimic', WOLFPACK_GUILD_NAME: 'Ashen Vow', WOLFPACK_GUILD_SITE: 'https://ashenvow.example' }, { uploadOpts: { botUrl: 'https://bot.ashenvow.example/api/agent/encounter', token: 't' } });
    expect(r.g).toEqual({ name: 'Ashen Vow', site: 'https://ashenvow.example' });
    expect(r.srv).toBe('the Ashen Vow server');
    expect(r.acct).toBe('Ashen Vow account');
  });
  it('under Mimic with no name handed over: no guild', () => {
    expect(guild({ WOLFPACK_CLIENT: 'mimic' }, { token: 'abc' }).g).toBeNull();
  });
  it('a standalone parser on the built-in bot address is Wolf Pack\'s; on any other address it names none', () => {
    const on = guild({}, { uploadOpts: { botUrl: 'https://wolfpackparse.up.railway.app/api/agent/encounter', token: 't' } });
    expect(on.g).toEqual({ name: 'Wolf Pack', site: 'https://wolfpack.quest' });
    expect(guild({}, { uploadOpts: { botUrl: 'https://bot.other.example/api/agent/encounter', token: 't' } }).g).toBeNull();
  });
});
