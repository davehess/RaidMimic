// test/feedback-fight.test.js — FB-143: a report filed from a parse carries that fight.
//
// The guild lead's report: the local "My parses" page had no link to the website's parse, and the feedback log slice
// covered only the minute before filing. Now the page links to wolfpack.quest, "Report a problem with this parse" opens
// the feedback window with the fight, the form defaults to "Attach this fight (HH:MM–HH:MM)", the agent cuts the log
// to that window (60 s padding), and log_meta carries the fight, the link and a name-free summary of the difference.
// Names below are invented.
//
// Run: npx vitest run test/feedback-fight.test.js

import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { readSource, sliceBlock, evalBlock, stripJs, ROOT } from './_source-slice.js';

const require = createRequire(import.meta.url);
const agent = require('../packages/wolfpack-logsync/index.js');

const dash = stripJs(readSource(path.join(ROOT, 'packages', 'wolfpack-logsync', 'dashboard.html')));
const mainSrc = readSource(path.join(ROOT, 'apps', 'mimic', 'main.js'));
const agentSrc = stripJs(readSource(path.join(ROOT, 'packages', 'wolfpack-logsync', 'index.js')));
const page = stripJs(readSource(path.join(ROOT, 'web', 'local', 'app', 'parses', 'LocalParses.tsx')));

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const p2 = (n) => String(n).padStart(2, '0');
const stamp = (ms) => { const d = new Date(ms); return `[${DOW[d.getDay()]} ${MON[d.getMonth()]} ${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())} ${d.getFullYear()}]`; };

const T0 = new Date(2026, 10, 2, 21, 0, 0).getTime();        // 21:00:00 local
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb-fight-'));
afterAll(() => { agent._setWatchedLogsForTest([]); fs.rmSync(dir, { recursive: true, force: true }); });

function watch(name, lines) {
  const file = path.join(dir, name);
  fs.writeFileSync(file, lines.join('\n') + '\n');
  agent._setWatchedLogsForTest([{ character: 'Aldenmar', logPath: file, lastSeen: 1 }]);
}
const kick = (ms, i) => `${stamp(ms)} You kick an elemental deceiver for ${i} points of damage.`;
const at = (sec) => T0 + sec * 1000;

describe('the windowed log slice', () => {
  // One line every 10 s from 20:50 to 21:20; the fight is 21:05:00 - 21:10:00.
  const lines = [];
  for (let s = -600; s <= 1200; s += 10) lines.push(kick(at(s), s));
  const win = { fromMs: at(300), toMs: at(600) };

  it('keeps the fight and 60 s either side, and nothing else', () => {
    watch('win.txt', lines);
    const r = agent.buildFeedbackLogSlice(30, at(1300), win);
    expect(r.ok).toBe(true);
    const secs = r.text.split('\n').map(l => Number(/for (-?\d+) points/.exec(l)[1]));
    expect(Math.min(...secs)).toBe(240);                       // 21:04:00 = start - 60 s
    expect(Math.max(...secs)).toBe(660);                       // 21:11:00 = end + 60 s
    expect(r.lines).toBe((660 - 240) / 10 + 1);
    expect(r.truncated).toBe(false);
    expect(r.window_unavailable).toBe(false);
    expect(r.window.from).toBe(new Date(at(240)).toISOString());
    expect(r.window.to).toBe(new Date(at(660)).toISOString());
  });

  it('ignores the minutes cutoff: a fight older than the minutes still slices', () => {
    watch('win2.txt', lines);
    const r = agent.buildFeedbackLogSlice(1, at(5000), win);   // "last minute" would be empty
    expect(r.lines).toBeGreaterThan(40);
  });

  it('still drops a tell inside the window', () => {
    watch('win3.txt', [kick(at(310), 310), `${stamp(at(320))} Uilnayar tells you, 'private words'`, kick(at(330), 330)]);
    const r = agent.buildFeedbackLogSlice(30, at(1300), win);
    expect(r.text).not.toMatch(/tells you|private words/);
    expect(r.removed).toBe(1);
    expect(r.lines).toBe(2);
  });

  it('keeps the beginning and the end of a window over the caps and drops the middle', () => {
    const many = [];
    for (let i = 0; i < 9000; i++) many.push(kick(at(300 + Math.floor(i / 30)), i));   // 9,000 lines inside the fight
    watch('big.txt', many);
    const r = agent.buildFeedbackLogSlice(30, at(1300), win);
    const out = r.text.split('\n');
    expect(r.truncated).toBe(true);
    expect(r.lines).toBeLessThanOrEqual(6000);
    expect(r.bytes).toBeLessThanOrEqual(512 * 1024);
    expect(out[0]).toBe(many[0]);                              // the opening is in
    expect(out[out.length - 1]).toBe(many[8999]);              // the ending is in
    const mark = out.find(l => /lines omitted from the middle/.test(l));
    expect(mark).toBeTruthy();
    expect(Number(/\[\.\.\. (\d+) lines/.exec(mark)[1])).toBe(r.omitted);
    expect(r.omitted).toBe(9000 - (out.length - 1));
  });

  it('says so when the log does not reach the fight, instead of sending another window', () => {
    watch('late.txt', [kick(at(2000), 1), kick(at(2010), 2)]);   // the file starts after the fight
    const r = agent.buildFeedbackLogSlice(30, at(2100), win);
    expect(r.ok).toBe(true);
    expect(r.window_unavailable).toBe(true);
    expect(r.lines).toBe(0);
    expect(r.text).toBe('');
  });

  it('with no window it behaves as before', () => {
    watch('plain.txt', lines);
    const r = agent.buildFeedbackLogSlice(5, at(1200));
    expect(r.window).toBeUndefined();
    expect(r.lines).toBeGreaterThan(0);
    expect(r.lines).toBeLessThan(40);
  });
});

describe('the fight in a report', () => {
  const good = { id: 'mfq3z1-0a1b2c', web_id: '7d9e4a52-1111-4222-8333-944455556666', from: new Date(at(300)).toISOString(), to: new Date(at(600)).toISOString() };

  it('accepts ids and ISO times only', () => {
    expect(agent._feedbackFightClean(good)).toEqual(good);
    expect(agent._feedbackFightClean({ ...good, id: "x'; drop" })).toBeNull();
    expect(agent._feedbackFightClean({ ...good, from: 'yesterday' })).toBeNull();
    expect(agent._feedbackFightClean({ ...good, to: good.from.replace(/\d\d:\d\d:\d\d/, '00:00:00') })).toBeNull();   // ends before it starts
    expect(agent._feedbackFightClean({ ...good, web_id: '<script>' }).web_id).toBeNull();
    expect(agent._feedbackFightClean(null)).toBeNull();
  });

  it("the link is the guild's own site /parses/<id>, or nothing (no site built in)", () => {
    expect(agent._feedbackParseUrl(good.web_id, 'https://guild.example/')).toBe('https://guild.example/parses/' + good.web_id);
    expect(agent._feedbackParseUrl(good.web_id, '')).toBeNull();                       // site unknown: no link
    expect(agent._feedbackParseUrl(good.web_id, 'javascript:alert(1)')).toBeNull();    // only an https origin
    expect(agent._feedbackParseUrl(good.web_id)).toBeNull();                           // not linked to a guild in a test
    expect(agent._feedbackParseUrl('../admin', 'https://guild.example')).toBeNull();
    expect(agent._feedbackParseUrl(null, 'https://guild.example')).toBeNull();
  });

  it('the summary is totals and counts, with no raider named', () => {
    const fight = { key: 'corvale the pale', start: at(300), dur: 300, players: [
      { name: 'Aldenmar', dmg: 90000 }, { name: 'Brackwyn', dmg: 70000 }, { name: 'Zarrin', dmg: 5000 }], mine: [{ char: 'Aldenmar', dmg: 90000 }] };
    const enc = { id: good.web_id, name: 'Corvale the Pale', started_at: new Date(at(305)).toISOString(), duration_sec: 298, total_damage: 400000, total_dps: 1300,
      players: [{ name: 'Aldenmar', damage: 91000 }, { name: 'Brackwyn', damage: 70000 }, { name: 'Rethlan', damage: 150000 }, { name: 'Nyssara', damage: 89000 }] };
    const s = agent._feedbackDiffSummary(agent._localParseDiff(fight, enc));
    const json = JSON.stringify(s);
    for (const n of ['Aldenmar', 'Brackwyn', 'Zarrin', 'Rethlan', 'Nyssara']) expect(json).not.toContain(n);
    expect(s.guild_damage).toBe(400000);
    expect(s.guild_players).toBe(4);
    expect(s.only_others).toBe(2);
    expect(s.only_here).toBe(1);
    expect(s.mine).toEqual([expect.objectContaining({ here: 90000, guild: 91000, delta: -1000, guild_place: 2 })]);
    expect(agent._feedbackDiffSummary(null)).toBeNull();
  });

  it('log_meta gets the fight even when the PC has no guild record (the link needs a known guild site)', async () => {
    const m = await agent._feedbackFightMeta(good);
    expect(m.fight).toEqual(good);
    expect(m.url).toBeNull();   // not linked to a guild in a test, so no site and no link
    expect(m).toHaveProperty('diff');
    expect(await agent._feedbackFightMeta({ id: 'bad' })).toBeNull();
  });

  it('the send route puts fight, url, diff and window_unavailable into log_meta, and the preview takes the same window', () => {
    const send = sliceBlock(agentSrc, "if (req.url === '/api/feedback-send'", "return res.end(JSON.stringify({ ok: false, reason: 'could not reach the bot: '");
    expect(send).toContain('...(fightMeta || {})');
    expect(send).toContain('window_unavailable: true');
    expect(send).toContain('use_fight');
    const prev = sliceBlock(agentSrc, "if (req.url === '/api/feedback-preview'", 'preview_lines');
    expect(prev).toContain('_feedbackFightClean(p.fight)');
    expect(prev).toContain('fromMs: Date.parse(pf.from)');
  });
});

describe('the feedback form', () => {
  const { _wpFbFightFromSearch, _wpFbHm } = evalBlock(
    sliceBlock(dash, 'function _wpFbFightFromSearch(search) {', "\nvar _wpFbFight = null;").replace(/\nvar _wpFbFight = null;$/, ''),
    ['_wpFbFightFromSearch', '_wpFbHm']);
  const qs = '?feedback=1&fight=mfq3z1-0a1b2c&web=7d9e4a52-1111-4222-8333-944455556666&from=2026-11-03T02%3A05%3A00.000Z&to=2026-11-03T02%3A10%3A00.000Z';

  it('reads the fight from the window address, and only valid ones', () => {
    expect(_wpFbFightFromSearch(qs)).toEqual({ id: 'mfq3z1-0a1b2c', web_id: '7d9e4a52-1111-4222-8333-944455556666',
      from: '2026-11-03T02:05:00.000Z', to: '2026-11-03T02:10:00.000Z' });
    expect(_wpFbFightFromSearch('?feedback=1')).toBeNull();
    expect(_wpFbFightFromSearch(qs.replace('mfq3z1-0a1b2c', '<b>'))).toBeNull();
    expect(_wpFbFightFromSearch(qs.replace(/from=[^&]*/, 'from=nope'))).toBeNull();
  });

  it('labels the choice HH:MM–HH:MM', () => {
    const iso = new Date(2026, 10, 2, 21, 5, 0).toISOString();
    expect(_wpFbHm(iso)).toBe('21:05');
    expect(dash).toContain("'Attach this fight (' + _wpFbHm(_wpFbFight.from) + '–' + _wpFbHm(_wpFbFight.to) + ')'");
  });

  it('sends the fight context with BOTH the preview and the send, and leaves 15/30/60 as alternatives', () => {
    expect(dash).toContain('Object.assign({ minutes: _wpFbMin }, _wpFbFightBody())');
    expect(dash).toMatch(/screenshots: _wpFbShots\.slice\(0, WP_FB_MAX_SHOTS\),\s*\}, _wpFbFightBody\(\)\)/);
    expect(dash).toContain('data-min="15"');
    expect(dash).toContain('data-min="60"');
    const body = new Function('_wpFbFight', '_wpFbUseFight', sliceBlock(dash, 'function _wpFbFightBody() {', '\n') + '\nreturn _wpFbFightBody();');
    const f = { id: 'a-bbbbbb', web_id: null, from: 'x', to: 'y' };
    expect(body(f, true)).toEqual({ fight: f, use_fight: true });
    expect(body(f, false)).toEqual({ fight: f, use_fight: false });
    expect(body(null, false)).toEqual({});
  });

  it('still attaches nothing unless the box is ticked', () => {
    expect(dash).toContain('attach_log: !!(cb && cb.checked)');
  });
});

describe('Mimic and the local page', () => {
  const { _feedbackFightQuery } = evalBlock(
    sliceBlock(mainSrc, 'function _feedbackFightQuery(ctx) {', '\n}\n'), ['_feedbackFightQuery']);
  const ctx = { fight: 'mfq3z1-0a1b2c', web: '7d9e4a52-1111-4222-8333-944455556666', from: '2026-11-03T02:05:00Z', to: '2026-11-03T02:10:00Z' };

  it('open-feedback validates the context: ids and ISO times only', () => {
    const q = _feedbackFightQuery(ctx);
    expect(q).toBe('&fight=mfq3z1-0a1b2c&web=7d9e4a52-1111-4222-8333-944455556666&from=2026-11-03T02%3A05%3A00.000Z&to=2026-11-03T02%3A10%3A00.000Z');
    expect(_feedbackFightQuery(undefined)).toBe('');
    expect(_feedbackFightQuery({ ...ctx, fight: 'a&b=c' })).toBe('');
    expect(_feedbackFightQuery({ ...ctx, to: '2020-01-01T00:00:00Z' })).toBe('');
    expect(_feedbackFightQuery({ ...ctx, web: 'x y' })).not.toContain('web=');
  });

  it('the page links to wolfpack.quest/parses/<guild id> and reports through the bridge or a plain link', () => {
    expect(page).toContain('https://wolfpack.quest/parses/${encodeURIComponent(id)}');
    expect(page).toContain('href={webParseUrl(guild.id)}');
    expect(page).toContain('m.openFeedback({ fight: f.id, web: webId ?? undefined, from: f.t, to: f.end })');
    expect(page).toContain("const q = new URLSearchParams({ feedback: '1', fight: fightId });");
    expect(page).toContain('return `/?${q.toString()}`;');
  });

  it('the guild id the page links with is the encounters id /parses/[id] reads', () => {
    const sync = stripJs(readSource(path.join(ROOT, 'utils', 'localSync.js')));
    expect(sync).toMatch(/select=id,npc_id,started_at[^']*eqemu_npc_types\(name\)/);
    expect(sync).toMatch(/id: e\.id,/);
    const web = stripJs(readSource(path.join(ROOT, 'web', 'app', 'parses', '[id]', 'page.tsx')));
    expect(web).toContain(".from('encounters')");
    expect(web).toContain(".eq('id', id)");
  });
});
