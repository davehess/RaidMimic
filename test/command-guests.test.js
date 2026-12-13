// test/command-guests.test.js — the Command Center's officer-only Guests card: the agent reads the bot's guest list and
// forwards +1h / +3h, and command.html draws the rows (the guild lead, 2026-10-30: "add guests to the command center for
// officers/admins with an extend button for +1/+3"). The bot half is test/guest-extend.test.js on main.
//
// The agent's REAL fetch / extend functions run against a throwaway local HTTP server standing in for the bot, and the
// card's REAL guestsHtml runs from command.html's own source. Source assertions run on comment-stripped text.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { readSource, sliceBlock, stripJs, AGENT_INDEX, ROOT } from './_source-slice.js';

const agentSrc = readSource(AGENT_INDEX);
const cmd = readSource(path.join(ROOT, 'apps', 'mimic', 'command.html'));
const SID = '7b2f0c1e-0000-4000-8000-000000000001';
const H = 3600_000;

// ── the agent's block, evaluated for real ────────────────────────────────────
const agentBlock = sliceBlock(agentSrc, '// ── Guest links for officers (Command Center "Guests" card)', '\n// ── PoP raid objectives proxy (popraid.html)');
function loadAgent(logs) {
  const fakeConsole = { log: (m) => logs.push(String(m)) };
  // eslint-disable-next-line no-new-func
  return new Function('http', 'https', 'console', 'AGENT_VERSION',
    'let _uploadOpts = null; let _mimicIdentity = null;\n' + agentBlock + '\n'
    + 'return { fetchGuestLinks, _guestLinksSnapshot, extendGuestLink, forwardGuestAction, _guestAskingSnapshot, _guestRaidViewOnSnapshot, state: () => _guestLinks,'
    + ' setOpts: (o) => { _uploadOpts = o; }, setIdentity: (i) => { _mimicIdentity = i; } };')(http, https, fakeConsole, 't');
}

let server, port, hits, listAnswer, extendAnswer, logs, agent;
beforeEach(async () => {
  hits = []; logs = [];
  listAnswer = { status: 200, body: { ok: true, guests: [{ id: SID, label: 'Brackwyn of Another Guild', expires_at: new Date(Date.now() + H).toISOString(), revoked: false, fights: 2 }] } };
  extendAnswer = { status: 200, body: { ok: true, guest: { id: SID, expires_at: new Date(Date.now() + 4 * H).toISOString() } } };
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => {
      hits.push({ method: req.method, url: req.url, auth: req.headers.authorization, body });
      const a = req.url === '/api/agent/guest-links/extend' ? extendAnswer : listAnswer;
      res.writeHead(a.status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(a.body));
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
  agent = loadAgent(logs);
  agent.setOpts({ botUrl: `http://127.0.0.1:${port}/api/agent/encounter`, token: 'wpms_x' });
});
afterEach(async () => { await new Promise(r => server.close(r)); vi.restoreAllMocks(); });
const settle = async () => { for (let i = 0; i < 40 && agent.state().inflight; i++) await new Promise(r => setTimeout(r, 10)); await new Promise(r => setTimeout(r, 10)); };

describe('agent: reading the guest list', () => {
  it('never calls the bot for anyone who is not an officer, and the card state stays null', async () => {
    agent.setIdentity({ is_officer: false });
    expect(agent._guestLinksSnapshot()).toBeNull();
    agent.setIdentity(null);
    expect(agent._guestLinksSnapshot()).toBeNull();
    await settle();
    expect(hits).toHaveLength(0);
  });
  it('an officer asks once with the bearer token, then serves the list, and rereads only after 30 s', async () => {
    agent.setIdentity({ is_officer: true });
    expect(agent._guestLinksSnapshot()).toBeNull();   // nothing known yet: the read is lazy and in flight
    await settle();
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ method: 'GET', url: '/api/agent/guest-links', auth: 'Bearer wpms_x' });
    expect(agent._guestLinksSnapshot()).toHaveLength(1);
    await settle();
    expect(hits).toHaveLength(1);   // inside the TTL: no second call
    agent.state().at = Date.now() - 31_000;
    agent._guestLinksSnapshot();
    await settle();
    expect(hits).toHaveLength(2);
  });
  it('a bot without the route (404) or a refusal (403) hides the card, logs once, and backs off 5 minutes', async () => {
    agent.setIdentity({ is_officer: true });
    listAnswer = { status: 404, body: { error: 'not found' } };
    agent._guestLinksSnapshot();
    await settle();
    expect(agent._guestLinksSnapshot()).toBeNull();
    expect(agent.state().retryAt).toBeGreaterThan(Date.now() + 4 * 60_000);
    agent.state().at = 0;
    agent._guestLinksSnapshot(); await settle();
    expect(hits).toHaveLength(1);   // backed off: no retry before the window
    agent.state().retryAt = 0;
    listAnswer = { status: 403, body: { error: 'officers only' } };
    agent._guestLinksSnapshot(); await settle();
    expect(hits).toHaveLength(2);
    expect(logs.filter(l => l.includes('[guest-links]'))).toHaveLength(1);
  });
  it('a passing failure keeps the last good list, so the card does not flicker off', async () => {
    agent.setIdentity({ is_officer: true });
    agent._guestLinksSnapshot(); await settle();
    expect(agent._guestLinksSnapshot()).toHaveLength(1);
    listAnswer = { status: 503, body: { error: 'unavailable' } };
    agent.state().at = 0;
    agent._guestLinksSnapshot(); await settle();
    expect(agent._guestLinksSnapshot()).toHaveLength(1);
  });
  it('does nothing without a bot connection', async () => {
    agent.setIdentity({ is_officer: true });
    agent.setOpts(null);
    expect(agent._guestLinksSnapshot()).toBeNull();
    expect(hits).toHaveLength(0);
  });
});

describe('agent: extending', () => {
  it('forwards id and hours to the bot with the bearer token and passes the answer through', async () => {
    const r = await agent.extendGuestLink(SID, 3);
    expect(r.status).toBe(200);
    expect(r.body.ok).toBe(true);
    expect(hits[0]).toMatchObject({ method: 'POST', url: '/api/agent/guest-links/extend', auth: 'Bearer wpms_x' });
    expect(JSON.parse(hits[0].body)).toEqual({ id: SID, hours: 3 });
  });
  it('puts the new expiry on the cached row at once and marks the list for a refetch', async () => {
    agent.setIdentity({ is_officer: true });
    agent._guestLinksSnapshot(); await settle();
    const before = agent._guestLinksSnapshot()[0].expires_at;
    await agent.extendGuestLink(SID, 3);
    expect(agent._guestLinksSnapshot()[0].expires_at).toBe(extendAnswer.body.guest.expires_at);
    expect(agent._guestLinksSnapshot()[0].expires_at).not.toBe(before);
    expect(agent.state().at).toBe(0);
  });
  it('passes a refusal (revoked, too old) through and leaves the cache alone', async () => {
    agent.setIdentity({ is_officer: true });
    agent._guestLinksSnapshot(); await settle();
    const before = JSON.stringify(agent._guestLinksSnapshot());
    extendAnswer = { status: 409, body: { error: 'revoked' } };
    const r = await agent.extendGuestLink(SID, 1);
    expect(r).toEqual({ status: 409, body: { error: 'revoked' } });
    expect(JSON.stringify(agent._guestLinksSnapshot())).toBe(before);
  });
  it('answers 503 when there is no bot connection', async () => {
    agent.setOpts(null);
    expect((await agent.extendGuestLink(SID, 1)).status).toBe(503);
  });
});

describe('agent: visitors (asking list, decide, revoke, pause)', () => {
  const ASKER = '123456789012345678';
  beforeEach(() => {
    listAnswer = { status: 200, body: { ok: true, guests: listAnswer.body.guests, asking: [{ discord_id: ASKER, name: 'Corvale', requested_at: new Date().toISOString() }], raid_view_on: true } };
    agent.setIdentity({ is_officer: true });
  });
  it('keeps asking and raid_view_on from the list answer', async () => {
    agent._guestLinksSnapshot(); await settle();
    expect(agent._guestAskingSnapshot()).toHaveLength(1);
    expect(agent._guestAskingSnapshot()[0].name).toBe('Corvale');
    expect(agent._guestRaidViewOnSnapshot()).toBe(true);
  });
  it('an old bot (no asking, no raid_view_on) reads as an empty list and null', async () => {
    listAnswer = { status: 200, body: { ok: true, guests: listAnswer.body.guests } };
    agent._guestLinksSnapshot(); await settle();
    expect(agent._guestLinksSnapshot()).toHaveLength(1);
    expect(agent._guestAskingSnapshot()).toEqual([]);
    expect(agent._guestRaidViewOnSnapshot()).toBeNull();
  });
  it('decide forwards to /guest-links/decide and drops the asking row at once', async () => {
    agent._guestLinksSnapshot(); await settle();
    listAnswer = { status: 200, body: { ok: true, status: 'allowed' } };
    const r = await agent.forwardGuestAction('decide', { discord_id: ASKER, decision: 'allow', raid_view: true });
    expect(r.status).toBe(200);
    expect(hits[hits.length - 1]).toMatchObject({ method: 'POST', url: '/api/agent/guest-links/decide', auth: 'Bearer wpms_x' });
    expect(JSON.parse(hits[hits.length - 1].body)).toEqual({ discord_id: ASKER, decision: 'allow', raid_view: true });
    expect(agent._guestAskingSnapshot()).toEqual([]);
    expect(agent.state().at).toBe(0);
  });
  it('revoke forwards to /guest-links/revoke and marks the cached pass revoked', async () => {
    agent._guestLinksSnapshot(); await settle();
    listAnswer = { status: 200, body: { ok: true } };
    await agent.forwardGuestAction('revoke', { id: SID });
    expect(hits[hits.length - 1]).toMatchObject({ method: 'POST', url: '/api/agent/guest-links/revoke' });
    expect(JSON.parse(hits[hits.length - 1].body)).toEqual({ id: SID });
    expect(agent._guestLinksSnapshot()[0].revoked).toBe(true);
  });
  it('pause forwards to /guest-links/pause and sets the cached switch', async () => {
    agent._guestLinksSnapshot(); await settle();
    listAnswer = { status: 200, body: { ok: true, raid_view_on: false } };
    await agent.forwardGuestAction('pause', { paused: true });
    expect(hits[hits.length - 1]).toMatchObject({ method: 'POST', url: '/api/agent/guest-links/pause' });
    expect(JSON.parse(hits[hits.length - 1].body)).toEqual({ paused: true });
    expect(agent._guestRaidViewOnSnapshot()).toBe(false);
  });
  it('a refusal passes through and leaves the cache alone; no bot connection answers 503', async () => {
    agent._guestLinksSnapshot(); await settle();
    listAnswer = { status: 404, body: { error: 'unknown visitor' } };
    const r = await agent.forwardGuestAction('decide', { discord_id: ASKER, decision: 'deny', raid_view: false });
    expect(r).toEqual({ status: 404, body: { error: 'unknown visitor' } });
    expect(agent._guestAskingSnapshot()).toHaveLength(1);
    agent.setOpts(null);
    expect((await agent.forwardGuestAction('pause', { paused: false })).status).toBe(503);
  });
});

describe('agent wiring: visitors', () => {
  const src = stripJs(agentSrc);
  it('puts guestsAsking and guestsRaidViewOn on the state under the same officer gate as guests', () => {
    expect(src).toMatch(/guestsAsking:\s+\(_mimicIdentity && _mimicIdentity\.is_officer\) \? _guestAskingSnapshot\(\) : null,/);
    expect(src).toMatch(/guestsRaidViewOn:\s+\(_mimicIdentity && _mimicIdentity\.is_officer\) \? _guestRaidViewOnSnapshot\(\) : null,/);
  });
  it('the three local routes are officer-gated, body-capped, validate, and forward to the matching bot path', () => {
    const route = sliceBlock(src, "if ((req.url === '/api/guest-decide' || req.url === '/api/guest-revoke' || req.url === '/api/guest-pause') && req.method === 'POST') {", 'return res.end(JSON.stringify(vr.body));');
    expect(route).toContain("if (!(_mimicIdentity && _mimicIdentity.is_officer)) { res.writeHead(403");
    expect(route).toContain('_readBody(req, 2 * 1024)');
    expect(route).toContain("vp.decision === 'allow' || vp.decision === 'deny'");
    expect(route).toContain('[0-9]{5,25}');
    expect(route).toContain('[0-9a-f-]{36}');
    expect(route).toContain("typeof vp.paused === 'boolean'");
    expect(route).toContain('await forwardGuestAction(vkind, vbody)');
    expect(src).toContain("_guestLinksUrl('/guest-links/' + kind)");
  });
  it('the forward helper only ever builds the three known bot paths from fixed kinds', () => {
    const route = sliceBlock(src, "if ((req.url === '/api/guest-decide'", 'return res.end(JSON.stringify(vr.body));');
    for (const k of ["vkind = 'decide'", "vkind = 'revoke'", "vkind = 'pause'"]) expect(route).toContain(k);
  });
});

describe('agent wiring', () => {
  const src = stripJs(agentSrc);
  it('puts guests on the Command Center state for officers only', () => {
    expect(src).toMatch(/guests:\s+\(_mimicIdentity && _mimicIdentity\.is_officer\) \? _guestLinksSnapshot\(\) : null,/);
  });
  it('the local extend route is officer-gated, takes only 1 or 3 hours and a session id, and forwards', () => {
    const route = sliceBlock(src, "if (req.url === '/api/guest-extend' && req.method === 'POST') {", 'return res.end(JSON.stringify(gr.body));');
    expect(route).toContain("if (!(_mimicIdentity && _mimicIdentity.is_officer)) { res.writeHead(403");
    expect(route).toContain('ghours !== 1 && ghours !== 3');
    expect(route).toContain('[0-9a-f-]{36}');
    expect(route).toContain('await extendGuestLink(gid, ghours)');
  });
  it('the fetch gate is the officer flag, before any request', () => {
    const fn = sliceBlock(src, 'function fetchGuestLinks() {', 'const url = _guestLinksUrl');
    expect(fn).toContain('if (!(_mimicIdentity && _mimicIdentity.is_officer)) return;');
  });
});

// ── the card, from command.html's own source ─────────────────────────────────
describe('command.html: the Guests card', () => {
  const END = '\n  function guestExtend(id, hours){';
  const block = sliceBlock(cmd, '  var GUEST_REVIVE_MS = ', END).replace(END, '');
  const NOW = Date.UTC(2026, 9, 31, 1, 0, 0);
  function html(list, over = {}) {
    // eslint-disable-next-line no-new-func
    const f = new Function('esc', '_isCollapsed', 'secToggle', 'Date', block + '\nreturn { guestsHtml, _guestFlash, _guestPend, _visPend, _visErr, _visView };');
    // A callable stand-in: `new Date(ms)` still builds a real Date, now() is frozen.
    const fakeDate = Object.assign(function (...a) { return new Date(...a); }, { now: () => NOW, parse: Date.parse });
    const env = f((s) => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]),
      () => !!over.collapsed, (key, label, count) => `<span class="sec-toggle" data-collapse-key="${key}">${label}${count != null ? ` (${count})` : ''}</span>`, fakeDate);
    if (over.pend) env._guestPend[over.pend] = true;
    if (over.flash) env._guestFlash[over.flash.id] = { txt: over.flash.txt, bad: !!over.flash.bad, until: NOW + 4000 };
    if (over.vpend) env._visPend[over.vpend] = true;
    if (over.verr) env._visErr[over.verr] = { until: NOW + 4000 };
    if (over.view) env._visView[over.view] = 'raid';
    return env.guestsHtml(list, over.asking, over.rvOn);
  }
  const g = (over) => ({ id: SID, label: 'Brackwyn of Another Guild', approved_by: 'Approver Ann', expires_at: new Date(NOW + 42 * 60_000).toISOString(), revoked: false, fights: 3, ...over });

  it('a running pass reads "running · until <time>", the fight count, and +1h / +3h / Revoke as real buttons', () => {
    const out = html([g({ running: true, raid_view: true })], { rvOn: true });
    expect(out).toContain('Brackwyn of Another Guild');
    expect(out).toContain('running · until ');
    expect(out).toContain('Raid view · 3 fights');
    expect(out).toContain('vdot run');
    expect(out).toContain('data-guest-h="1"');
    expect(out).toContain('data-guest-h="3"');
    expect(out.match(/<button type="button" class="vbtn ext guestExt"/g)).toHaveLength(2);
    expect(out).toMatch(/<button type="button" class="vbtn danger" data-vact="revoke" data-guest-id="7b2f0c1e-0000-4000-8000-000000000001"[^>]*>Revoke<\/button>/);
    expect(out).toContain('+1h');
    expect(out).toContain('+3h');
    expect(out).toContain('1 running · 0 asking');
  });
  it('a pass that is not running has a grey dot and reads "not running · seen 40m ago"; upload-only passes say so', () => {
    const out = html([g({ running: false, raid_view: false, last_used_at: new Date(NOW - 40 * 60_000).toISOString() })], { rvOn: true });
    expect(out).toContain('not running · seen 40m ago');
    expect(out).not.toContain('vdot run');
    expect(out).toContain('Upload only · 3 fights');
    expect(out).toContain('0 running');
    expect(html([g()])).toContain('not running · not used yet');
  });
  it('an old bot (guests only) still draws today\'s rows plus Revoke, with no Pause button', () => {
    const out = html([g()]);   // no asking, no raid_view_on
    expect(out).toContain('Brackwyn of Another Guild');
    expect(out).toContain('data-vact="revoke"');
    expect(out).toContain('data-guest-h="1"');
    expect(out).not.toContain('data-vact="pause"');
    expect(out).not.toContain('vpause');
    expect(html([g()], { rvOn: null })).not.toContain('data-vact="pause"');
  });
  it('asking visitors draw first with the view picker (Upload only is the default) and Allow / Deny', () => {
    const asking = [{ discord_id: '123456789012345678', name: 'Corvale', requested_at: new Date(NOW - 2 * 60_000).toISOString() }];
    const out = html([], { asking });
    expect(out).toContain('Corvale');
    expect(out).toContain('asking · 2 min ago');
    expect(out).toContain('vdot ask');
    expect(out).toContain('1 asking');
    expect(out).toMatch(/class="vopt on" data-vact="view" data-vid="123456789012345678" data-vval="upload" title="Their fights reach the guild\. They see nothing of ours\.">Upload only</);
    expect(out).toMatch(/class="vopt" data-vact="view" data-vid="123456789012345678" data-vval="raid" title="They also get our callouts and timers\.">\+ Raid view</);
    expect(out).toMatch(/<button type="button" class="vbtn allow" data-vact="allow" data-vid="123456789012345678"\s*>Allow<\/button>/);
    expect(out).toMatch(/<button type="button" class="vbtn danger" data-vact="deny" data-vid="123456789012345678"\s*>Deny<\/button>/);
    // the picker choice shows
    expect(html([], { asking, view: '123456789012345678' })).toMatch(/class="vopt on" data-vact="view"[^>]*data-vval="raid"/);
    // an asking row alone (no passes) still draws the card
    expect(out).toContain('guests-card');
  });
  it('the pause button reads Hide raid view (all), or Show raid view while hidden, with its one-line note', () => {
    const on = html([g()], { rvOn: true });
    expect(on).toContain('Hide raid view (all)');
    expect(on).toContain('data-vpaused="1"');
    expect(on).toContain('PvP or private pull?</b> Hides our callouts and timers from every visitor. Uploads keep working.');
    const off = html([g()], { rvOn: false });
    expect(off).toContain('Show raid view');
    expect(off).toContain('data-vpaused="0"');
    expect(off).toContain('Raid view is hidden from every visitor. Uploads keep working.');
    // a paused switch makes even a raid-view pass read Upload only
    expect(html([g({ raid_view: true })], { rvOn: false })).toContain('Upload only · 3 fights');
  });
  it('buttons disable while their request is in flight, and a failure leaves one short line', () => {
    const asking = [{ discord_id: '123456789012345678', name: 'Corvale', requested_at: new Date(NOW - 60_000).toISOString() }];
    const pend = html([g()], { asking, rvOn: true, vpend: 'd:123456789012345678' });
    expect(pend).toMatch(/data-vact="allow"[^>]* disabled>Allow/);
    expect(pend).toMatch(/data-vact="deny"[^>]* disabled>Deny/);
    expect(pend).not.toMatch(/data-vact="revoke"[^>]* disabled/);
    expect(html([g()], { rvOn: true, vpend: 'p:all' })).toMatch(/data-vact="pause"[^>]* disabled>/);
    const bad = html([g()], { asking, verr: 'd:123456789012345678' });
    expect(bad).toContain("Didn't go through. Check the list and try again.");
    expect(html([g()], { asking })).not.toContain("Didn't go through");
  });
  describe('Deny, Revoke and the pause button take two presses', () => {
    const END2 = '\n  function guestExtend(id, hours){';
    const blk = sliceBlock(cmd, '  var GUEST_REVIVE_MS = ', END2).replace(END2, '');
    function rig() {
      const clock = { t: NOW };
      const fakeDate = Object.assign(function (...a) { return new Date(...a); }, { now: () => clock.t, parse: Date.parse });
      const calls = [];
      const timers = [];
      const st = { rvOn: true };
      const asking = [{ discord_id: '123456789012345678', name: 'Corvale', requested_at: new Date(NOW).toISOString() }];
      const list = [g()];
      // eslint-disable-next-line no-new-func
      const f = new Function('esc', '_isCollapsed', 'secToggle', 'Date', 'fetch', 'PORT', 'tick', 'render', 'setTimeout', '_lastStateBox',
        'var _lastState = _lastStateBox.v;\n' + blk + '\nreturn { guestsHtml, visitorPress };');
      const env = f((s) => String(s == null ? '' : s), () => false, (k, l, c) => l + ' (' + c + ')', fakeDate,
        (url, o) => { calls.push({ url, body: JSON.parse(o.body) }); return new Promise(() => {}); }, 1, () => {},
        () => { st.drawn = env.guestsHtml(list, asking, st.rvOn); }, (fn) => timers.push(fn), { v: {} });
      const draw = () => env.guestsHtml(list, asking, st.rvOn);
      const btn = (attrs) => ({ getAttribute: (k) => attrs[k] == null ? null : attrs[k] });
      return { env, clock, calls, draw, btn, timers };
    }
    const cases = [
      ['deny', { 'data-vact': 'deny', 'data-vid': '123456789012345678' }, 'Deny', 'Deny?', '/api/guest-decide'],
      ['revoke', { 'data-vact': 'revoke', 'data-guest-id': SID }, 'Revoke', 'Revoke?', '/api/guest-revoke'],
      ['pause', { 'data-vact': 'pause', 'data-vpaused': '1' }, 'Hide raid view (all)', 'Hide raid view?', '/api/guest-pause'],
    ];
    for (const [name, attrs, label, armed, route] of cases) {
      it(name + ': first press arms (no request), second within 3 s acts, after 3 s it reverts', () => {
        const r = rig();
        const b = r.btn(attrs);
        expect(r.draw()).toContain('>' + label + '</button>');
        r.env.visitorPress(b);
        expect(r.calls.length).toBe(0);
        expect(r.draw()).toContain('>' + armed + '</button>');   // survives a re-render from state
        // an armed button looks armed (filled), not only relabelled: the "?" alone was missed at this size (Tribunal, 2026-12-13)
        expect(r.draw()).toMatch(new RegExp('class="vbtn danger armed" data-vact="' + name + '"'));
        r.clock.t += 1500;
        expect(r.draw()).toContain('>' + armed + '</button>');
        r.env.visitorPress(b);
        expect(r.calls.length).toBe(1);
        expect(r.calls[0].url).toContain(route);
        expect(r.draw()).toContain('>' + label + '</button>');   // acting disarms
        // a fresh arm that is left alone reverts after 3 s, and a late second press only re-arms
        r.env.visitorPress(b);
        r.clock.t += 3001;
        expect(r.draw()).toContain('>' + label + '</button>');
        r.env.visitorPress(b);
        expect(r.calls.length).toBe(1);
      });
    }
    it('Allow, +1h and +3h stay one press', () => {
      const r = rig();
      r.env.visitorPress(r.btn({ 'data-vact': 'allow', 'data-vid': '123456789012345678' }));
      expect(r.calls.length).toBe(1);
      // the button pressed is the answer sent: Allow never posts a deny, and the reverse
      expect(r.calls[0].body).toMatchObject({ discord_id: '123456789012345678', decision: 'allow', raid_view: false });
    });
    it('the second press on Deny posts a deny for that visitor', () => {
      const r = rig();
      const b = r.btn({ 'data-vact': 'deny', 'data-vid': '123456789012345678' });
      r.env.visitorPress(b); r.env.visitorPress(b);
      expect(r.calls.length).toBe(1);
      expect(r.calls[0].body).toMatchObject({ discord_id: '123456789012345678', decision: 'deny', raid_view: false });
    });
    it('the armed style exists, so an armed button is filled', () => {
      expect(cmd).toMatch(/\.vbtn\.armed\{[^}]*background:/);
    });
  });
  it('escapes a hostile visitor name and a hostile pass label', () => {
    const evil = '<img src=x onerror=1>';
    const out = html([g({ label: evil })], { asking: [{ discord_id: '123456789012345678', name: evil, requested_at: new Date(NOW).toISOString() }] });
    expect(out).not.toContain('<img');
    expect(out).toContain('&lt;img src=x onerror=1&gt;');
  });
  it('a lapsed guest reads "expired 5m ago" and can still be extended; one fight is singular', () => {
    const out = html([g({ expires_at: new Date(NOW - 5 * 60_000).toISOString(), fights: 1 })]);
    expect(out).toContain('expired 5m ago');
    expect(out).toContain('gwhen out');
    expect(out).toContain('1 fight<');
    expect(out).toContain('guestExt');
  });
  it('colors the last ten minutes, and counts hours as 1h05m', () => {
    expect(html([g({ expires_at: new Date(NOW + 9 * 60_000).toISOString() })])).toContain('gwhen soon');
    const seen = html([g({ last_used_at: new Date(NOW - 65 * 60_000).toISOString() })]);
    expect(seen).toContain('seen 1h05m ago');
  });
  it('leaves off a revoked guest and one that ended more than 12 hours ago, and is empty when none are left', () => {
    expect(html([g({ revoked: true })])).toBe('');
    expect(html([g({ expires_at: new Date(NOW - 13 * H).toISOString() })])).toBe('');
    const out = html([g({ revoked: true }), g({ id: 'b', label: 'Other', expires_at: new Date(NOW - 11 * H).toISOString() })]);
    expect(out).toContain('Other');
    expect(out).not.toContain('Brackwyn');
  });
  it('escapes a label, shows the pending dots and the answer in place of the buttons, and folds away', () => {
    expect(html([g({ label: '<b>x</b>' })])).toContain('&lt;b&gt;x&lt;/b&gt;');
    const pend = html([g()], { pend: SID });
    expect(pend).toContain('gflash">…');
    expect(pend).not.toContain('class="vbtn ext guestExt"');
    const flash = html([g()], { flash: { id: SID, txt: '+3h ✓' } });
    expect(flash).toContain('+3h ✓');
    expect(flash).not.toContain('class="vbtn ext guestExt"');
    const folded = html([g()], { collapsed: true });
    expect(folded).toContain('Visitors (1)');
    expect(folded).not.toContain('guest-row');
  });
  it('is drawn when the state has guests or asking visitors, and the presses call the local agent routes', () => {
    const src = stripJs(cmd);
    expect(src).toMatch(/guestsHtml\(s\.guests, s\.guestsAsking, s\.guestsRaidViewOn\)/);
    expect(src).toContain("fetch('http://127.0.0.1:' + PORT + '/api/guest-extend'");
    expect(src).toContain("'/api/guest-' + kind");
    for (const k of ["visitorPost('decide'", "visitorPost('revoke'", "visitorPost('pause'"]) expect(src).toContain(k);
    expect(src).toMatch(/closest\('\[data-vact\]'\)[\s\S]{0,200}visitorPress\(ext\)/);
    expect(src).toMatch(/guestExtend\(btn\.getAttribute\('data-guest-id'\), Number\(btn\.getAttribute\('data-guest-h'\)\)\)/);
    expect(src).toMatch(/mousedown/);
  });
  it('keeps command.html free of the characters the verbatim embed bans', () => {
    expect(cmd.includes('`')).toBe(false);
    expect(cmd.includes('${')).toBe(false);
    expect(cmd.includes('\\')).toBe(false);
  });
});
