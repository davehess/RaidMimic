// test/visitor-ping.test.js — a visitor asking for a pass puts one line in the officer channel (utils/visitorPing.js).
// Behaviour only: the pinger runs against a fake store and a fake channel. Names are invented.
//
// Run: npx vitest run test/visitor-ping.test.js

import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { readSource, stripJs } from './_source-slice.js';

const vp = createRequire(import.meta.url)('../utils/visitorPing.js');
const NOW = Date.parse('2026-12-13T23:30:00Z');
const iso = (ms) => new Date(ms).toISOString();
const ID1 = '123456789012345678', ID2 = '223456789012345678';

function rig({ mark, rows, kvDown, selectThrows, sendThrows, saveFails, slowSelect } = {}) {
  const st = { kv: mark === undefined ? [] : [{ value: { mark } }], rows: rows || [], sent: [], ids: [], saved: [], now: NOW, order: [], logs: [] };
  const tick = vp.createPinger({
    guildId: 'wolfpack',
    log: (m) => st.logs.push(m),
    now: () => st.now,
    select: async (table, q) => {
      if (selectThrows) throw new Error('down');
      if (slowSelect) await new Promise(r => setTimeout(r, 30));
      if (table === 'bot_kv') return kvDown ? null : st.kv;
      const gt = decodeURIComponent((/requested_at=gt\.([^&]+)/.exec(q) || [])[1] || '');
      expect(q).toContain('status=eq.asking');
      expect(q).toContain('join_requested_at');   // the select must carry it, or the join wording could never appear
      return st.rows.filter(r => Date.parse(r.requested_at) > Date.parse(gt));
    },
    // like the bot's own helper: the saved rows on success, null on failure (it does not throw)
    upsert: async (table, rws) => {
      if (saveFails) return null;
      st.order.push('save'); st.saved.push(rws[0].value.mark); st.kv = [{ value: rws[0].value }];
      return rws;
    },
    send: async (text, id) => { st.order.push('send'); if (sendThrows) throw new Error('discord'); st.sent.push(text); st.ids.push(id); },
  });
  return { st, tick };
}
const ask = (id, name, agoMs) => ({ discord_id: id, display_name: name, requested_at: iso(NOW - agoMs) });

describe('the officer ping for a visitor who asks', () => {
  it('the first run ever only sets the watermark: nobody who asked before the feature is announced', async () => {
    const r = rig({ rows: [ask(ID1, 'Corvale', 60_000)] });
    expect(await r.tick()).toBe(0);
    expect(r.st.sent).toEqual([]);
    expect(r.st.saved).toEqual([iso(NOW)]);
  });

  it('a new request posts one line with the name and where to allow it, and is never posted twice', async () => {
    const r = rig({ mark: iso(NOW - 120_000), rows: [ask(ID1, 'Corvale', 30_000)] });
    expect(await r.tick()).toBe(1);
    expect(r.st.sent).toEqual(['🎟 **Corvale** is asking to raid with us tonight as a visitor. Allow or deny with the buttons below, in Mimic\'s Command Center → Visitors, or https://wolfpack.quest/admin/links']);
    expect(r.st.ids).toEqual([ID1]);                // the visitor's id rides along, for the line's buttons
    expect(r.st.order).toEqual(['save', 'send']);   // the watermark is saved before the post
    expect(await r.tick()).toBe(0);                 // the same row again: nothing
    expect(r.st.sent.length).toBe(1);
  });

  it('a request that also asks to join says so on the line; one that does not is unchanged', async () => {
    expect(vp.pingLine('Corvale')).toBe(vp.pingLine('Corvale', false));
    expect(vp.pingLine('Corvale')).not.toContain('join the guild');
    expect(vp.pingLine('Corvale', true)).toBe(vp.pingLine('Corvale') + ' They also want to join the guild.');
    const r = rig({ mark: iso(NOW - 120_000), rows: [
      { ...ask(ID1, 'Corvale', 30_000), join_requested_at: iso(NOW - 29_000) },
      ask(ID2, 'Nyssara', 20_000),
    ] });
    expect(await r.tick()).toBe(2);
    expect(r.st.sent[0]).toContain('**Corvale**');
    expect(r.st.sent[0]).toMatch(/ They also want to join the guild\.$/);
    expect(r.st.sent[1]).not.toContain('join the guild');
  });

  it('a redeploy cannot repeat a request: a fresh pinger reads the saved watermark', async () => {
    const a = rig({ mark: iso(NOW - 120_000), rows: [ask(ID1, 'Corvale', 30_000)] });
    await a.tick();
    const b = rig({ mark: a.st.saved[0], rows: [ask(ID1, 'Corvale', 30_000)] });
    expect(await b.tick()).toBe(0);
    expect(b.st.sent).toEqual([]);
  });

  it('the store not answering means silence, not a guess', async () => {
    const down = rig({ mark: iso(NOW - 120_000), rows: [ask(ID1, 'Corvale', 30_000)], kvDown: true });
    expect(await down.tick()).toBe(0);
    expect(down.st.sent).toEqual([]);
    expect(down.st.saved).toEqual([]);
    const thrown = rig({ selectThrows: true });
    await expect(thrown.tick()).resolves.toBe(0);
  });

  it('a watermark that cannot be saved posts nothing (or the same request would come back every tick)', async () => {
    const r = rig({ mark: iso(NOW - 120_000), rows: [ask(ID1, 'Corvale', 30_000)], saveFails: true });
    expect(await r.tick()).toBe(0);
    expect(await r.tick()).toBe(0);
    expect(r.st.sent).toEqual([]);
  });

  it('two passes never run at once: a second tick during a slow one does nothing', async () => {
    const r = rig({ mark: iso(NOW - 120_000), rows: [ask(ID1, 'Corvale', 30_000)], slowSelect: true });
    const [a, b] = await Promise.all([r.tick(), r.tick()]);
    expect(a + b).toBe(1);
    expect(r.st.sent.length).toBe(1);
    expect(await r.tick()).toBe(0);   // and it is free again afterwards
  });

  it('a request stamped exactly at the watermark is not announced again', () => {
    const mark = iso(NOW - 60_000);
    const out = vp.pickNew([{ discord_id: ID1, display_name: 'Corvale', requested_at: mark }], mark, NOW, new Map());
    expect(out.send).toEqual([]);
    expect(out.mark).toBe(mark);
  });

  it('a request older than 30 minutes is marked seen and not announced', async () => {
    const r = rig({ mark: iso(NOW - 3 * 3600_000), rows: [ask(ID1, 'Corvale', 31 * 60_000), ask(ID2, 'Rethlan', 29 * 60_000)] });
    expect(await r.tick()).toBe(1);
    expect(r.st.sent[0]).toContain('**Rethlan**');
    expect(await r.tick()).toBe(0);
  });

  it('one visitor re-asking inside ten minutes gets one line; after ten minutes, another', async () => {
    const r = rig({ mark: iso(NOW - 120_000), rows: [ask(ID1, 'Corvale', 30_000)] });
    expect(await r.tick()).toBe(1);
    r.st.now = NOW + 60_000;
    r.st.rows = [{ discord_id: ID1, display_name: 'Corvale', requested_at: iso(NOW + 50_000) }];
    expect(await r.tick()).toBe(0);
    r.st.now = NOW + 11 * 60_000;
    r.st.rows = [{ discord_id: ID1, display_name: 'Corvale', requested_at: iso(NOW + 10.5 * 60_000) }];
    expect(await r.tick()).toBe(1);
    expect(r.st.sent.length).toBe(2);
  });

  it('at most five lines a tick; the rest follow on the next tick, oldest first', async () => {
    const rows = [];
    for (let i = 0; i < 8; i++) rows.push(ask(String(300000000000000000n + BigInt(i)), 'Visitor' + i, (80 - i * 10) * 1000));
    const r = rig({ mark: iso(NOW - 120_000), rows });
    expect(await r.tick()).toBe(5);
    expect(r.st.sent.map(s => /\*\*(.+?)\*\*/.exec(s)[1])).toEqual(['Visitor0', 'Visitor1', 'Visitor2', 'Visitor3', 'Visitor4']);
    expect(await r.tick()).toBe(3);
    expect(r.st.sent.length).toBe(8);
    expect(await r.tick()).toBe(0);
  });

  it('a failed post is lost, not repeated, and the next request still posts', async () => {
    const r = rig({ mark: iso(NOW - 120_000), rows: [ask(ID1, 'Corvale', 30_000)], sendThrows: true });
    expect(await r.tick()).toBe(0);
    expect(r.st.saved.length).toBe(1);
    expect(await r.tick()).toBe(0);   // not retried
    expect(r.st.logs.length).toBe(1); // and it says so once, on stdout, not every pass
    expect(r.st.logs[0]).toMatch(/^\[visitor-ping\] a line could not be posted \(discord\)/);
  });

  it('at most thirty lines an hour for the whole channel, whoever is asking', async () => {
    const r = rig({ mark: iso(NOW - 120_000) });
    let sent = 0;
    for (let t = 0; t < 8; t++) {                   // 8 passes x 5 new strangers = 40 requests inside one hour
      r.st.now = NOW + t * 60_000;
      r.st.rows = [];
      for (let i = 0; i < 5; i++) r.st.rows.push({ discord_id: String(400000000000000000n + BigInt(t * 5 + i)), display_name: 'V' + (t * 5 + i), requested_at: iso(r.st.now - 1000 + i) });
      sent += await r.tick();
    }
    expect(sent).toBe(vp.MAX_PER_HOUR);
    expect(r.st.sent.length).toBe(30);
    expect(r.st.logs.some(l => /over 30 lines this hour/.test(l))).toBe(true);
    r.st.now = NOW + 61 * 60_000;                   // the next hour: lines again
    r.st.rows = [{ discord_id: ID1, display_name: 'Corvale', requested_at: iso(r.st.now - 1000) }];
    expect(await r.tick()).toBe(1);
  });

  it('a store that does not answer is said once in ten minutes, on stdout', async () => {
    const r = rig({ mark: iso(NOW - 120_000), kvDown: true });
    for (let i = 0; i < 5; i++) { r.st.now = NOW + i * 30_000; await r.tick(); }
    expect(r.st.logs.length).toBe(1);
    r.st.now = NOW + 11 * 60_000; await r.tick();
    expect(r.st.logs.length).toBe(2);
  });

  it('a stranger\'s name cannot mention, format or link', () => {
    expect(vp.cleanName('@everyone **loud** <@123> [x](http://e.vil) `c`')).toBe('everyone loud 123 xhttpe.vil c');
    expect(vp.cleanName('  \n\t ')).toBe('A visitor');
    expect(vp.cleanName(null)).toBe('A visitor');
    expect(vp.cleanName('x'.repeat(90)).length).toBe(40);
    expect(vp.pingLine('<@&999> hi')).toContain('**&999 hi**');
  });

  it('rows with a bad id or a bad time are ignored, and a time in the future is not trusted', () => {
    const mark = iso(NOW - 120_000);
    const out = vp.pickNew([
      { discord_id: 'abc', display_name: 'x', requested_at: iso(NOW - 1000) },
      { discord_id: ID1, display_name: 'x', requested_at: 'nope' },
      { discord_id: ID2, display_name: 'x', requested_at: iso(NOW + 3600_000) },
    ], mark, NOW, new Map());
    expect(out.send).toEqual([]);
    expect(out.mark).toBe(mark);
  });

  describe('where the line is posted', () => {
    // The first live line (2026-12-13) landed in the audit-trail thread, which officers do not watch.
    const chan = (o) => Object.assign({ send: async () => {}, isThread: () => false }, o);
    it('a channel named on purpose is used as it is, thread or not', async () => {
      const thread = chan({ id: 't', isThread: () => true, parentId: 'p', parent: chan({ id: 'p' }) });
      expect((await vp.postTargets(thread, true)).map(c => c.id)).toEqual(['t']);
      const plain = chan({ id: 'c' });
      expect((await vp.postTargets(plain, true)).map(c => c.id)).toEqual(['c']);
    });
    it('the fallback thread posts to the channel it sits in, and to the thread only if that refuses', async () => {
      const parent = chan({ id: 'p' });
      const thread = chan({ id: 't', isThread: () => true, parentId: 'p', parent });
      expect((await vp.postTargets(thread, false)).map(c => c.id)).toEqual(['p', 't']);
      // the parent is not cached: it is fetched by id
      const cold = chan({ id: 't', isThread: () => true, parentId: 'p', parent: null });
      expect((await vp.postTargets(cold, false, async (id) => (id === 'p' ? parent : null))).map(c => c.id)).toEqual(['p', 't']);
    });
    it('a parent that cannot be found, or a fallback that is not a thread, leaves the one channel', async () => {
      const orphan = chan({ id: 't', isThread: () => true, parentId: 'p', parent: null });
      expect((await vp.postTargets(orphan, false, async () => null)).map(c => c.id)).toEqual(['t']);
      expect((await vp.postTargets(orphan, false, async () => { throw new Error('x'); })).map(c => c.id)).toEqual(['t']);
      expect((await vp.postTargets(chan({ id: 'c' }), false)).map(c => c.id)).toEqual(['c']);
      expect(await vp.postTargets(null, false)).toEqual([]);
      // a parent that cannot take a message (a forum) is not a target
      const inForum = chan({ id: 't', isThread: () => true, parentId: 'p', parent: { id: 'p' } });
      expect((await vp.postTargets(inForum, false)).map(c => c.id)).toEqual(['t']);
      // a channel object whose isThread throws is treated as not a thread
      const odd = chan({ id: 'c', isThread: () => { throw new Error('x'); }, parentId: 'p', parent: chan({ id: 'p' }) });
      expect((await vp.postTargets(odd, false)).map(c => c.id)).toEqual(['c']);
    });
    it('the bot tries each target in order and only fails when all of them refuse', () => {
      const src = stripJs(readSource(new URL('../index.js', import.meta.url).pathname));
      expect(src).toMatch(/const _visitorPingExplicit = process\.env\.OFFICER_ALERT_CHANNEL_ID;/);
      expect(src).toMatch(/postTargets\(ch, !!_visitorPingExplicit,/);
      expect(src).toMatch(/for \(const t of targets\) \{\s*\n\s*try \{ await t\.send\(msg\); return; \} catch \(e\) \{ lastErr = e; \}/);
    });
  });

  it('the bot starts it for the logged-in holder, with mentions off, and only when a channel is set', () => {
    const src = stripJs(readSource(new URL('../index.js', import.meta.url).pathname));
    expect(src).toMatch(/require\('\.\/utils\/visitorPing'\)\.createPinger\(/);
    expect(src).toMatch(/const _visitorPingCh = _visitorPingExplicit \|\| process\.env\.AUDIT_TRAIL_THREAD_ID;\s*\n\s*if \(_visitorPingCh\) \{/);
    expect(src).toMatch(/const msg = \{ content: text, components, allowedMentions: \{ parse: \[\] \} \};/);
    expect(src).toMatch(/setInterval\(\(\) => _visitorPing\(\), 30_000\)/);
    // its reads and its save are quiet, and its own notices go to stdout: a store outage is not a warn line every 30 s
    expect(src).toMatch(/select: \(t, q\) => _sb\.select\(t, q, \{ quiet: true \}\)/);
    expect(src).toMatch(/upsert: \(t, rows, on\) => _sb\.upsert\(t, rows, on, \{ quiet: true \}\)/);
    expect(src).toMatch(/log: \(msg\) => console\.log\(msg\)/);
    expect(stripJs(readSource(new URL('../utils/visitorPing.js', import.meta.url).pathname))).not.toMatch(/console\.(warn|error)/);
  });
});

// The guild lead, 2026-12-13: "add buttons to this for accept, accept with raid page, reject".
describe('the buttons under the line', () => {
  it('each button id carries its decision and the visitor, and parses back', () => {
    expect(vp.BUTTONS.map(b => b.label)).toEqual(['Allow', 'Allow + raid view', 'Deny']);
    expect(vp.parseButtonId(vp.buttonId('allow', ID1))).toEqual({ discordId: ID1, allow: true, raidView: false });
    expect(vp.parseButtonId(vp.buttonId('allow_rv', ID1))).toEqual({ discordId: ID1, allow: true, raidView: true });
    expect(vp.parseButtonId(vp.buttonId('deny', ID2))).toEqual({ discordId: ID2, allow: false, raidView: false });
    for (const b of vp.BUTTONS) expect(vp.buttonId(b.decision, ID1).length).toBeLessThanOrEqual(100);   // Discord's limit
  });
  it('anything else is not a decision: a forged or mangled id decides nothing', () => {
    for (const bad of ['', null, 'visitor_decide:allow:', 'visitor_decide:approve:' + ID1, 'visitor_decide:allow:12',
      'visitor_decide:allow:' + ID1 + ':x', 'visitor_decide:deny:' + ID1 + ' ', 'kill:' + ID1, 'visitor_decide:allow_rv:abc']) {
      expect(vp.parseButtonId(bad)).toBeNull();
    }
  });
  it('the decided line keeps the request, says what was done and by whom, with the name made safe', () => {
    const line = vp.pingLine('Corvale');
    expect(vp.decidedLine(line, { allow: true, raidView: false }, 'Brackwyn')).toBe(`${line}\n✅ Allowed (upload only) by Brackwyn`);
    expect(vp.decidedLine(line, { allow: true, raidView: true }, 'Brackwyn')).toBe(`${line}\n✅ Allowed with raid view by Brackwyn`);
    expect(vp.decidedLine(line + '\n❌ Denied by X', { allow: false }, '<@&1> Bra*ck')).toBe(`${line}\n❌ Denied by &1 Brack`);
  });
  it('the bot puts them on the line, routes them to handleButton, and decides only a pass still asking', () => {
    const src = stripJs(readSource(new URL('../index.js', import.meta.url).pathname));
    expect(src).toMatch(/send: async \(text, visitorId\) => \{/);
    expect(src).toMatch(/setCustomId\(vp\.buttonId\(b\.decision, visitorId\)\)/);
    expect(src).toMatch(/if \(interaction\.customId\.startsWith\('visitor_decide:'\)\)\s+\{ await handleVisitorButton\(interaction\); return; \}/);
    const fn = src.slice(src.indexOf('async function handleVisitorButton('), src.indexOf('async function handleAuditUndo('));
    expect(fn).toMatch(/isOfficer: \(m\) => hasOfficerRole\(m\)/);
    expect(fn).toMatch(/decide: \(identity, id, allow, raidView\) => require\('\.\/utils\/guestLinks'\)\.decideVisitor\(identity, id, allow, raidView,\s*'discord_button', \{ onlyIfAsking: true \}\)/);
  });
});

// The press itself, with a fake interaction: what a non-officer, an officer and every answer from the store do.
describe('a press on a button', () => {
  const LINE = vp.pingLine('Corvale');
  function press(decision, { officer = true, result = { code: 200, body: { ok: true }, stamped: true }, member = true, deferFails = false } = {}) {
    const calls = [];
    const interaction = {
      customId: vp.buttonId(decision, ID1),
      member: member ? { displayName: 'Brackwyn' } : null,
      user: { id: '900', username: 'brack' },
      message: { content: LINE },
      reply: async (m) => { calls.push(['reply', m]); },
      deferUpdate: async () => { calls.push(['defer']); if (deferFails) throw new Error('expired'); },
      editReply: async (m) => { calls.push(['edit', m]); },
      followUp: async (m) => { calls.push(['followUp', m]); },
    };
    const deps = {
      isOfficer: () => officer,
      rolesText: () => 'Officer',
      decide: async (identity, id, allow, raidView) => { calls.push(['decide', identity, id, allow, raidView]); if (result instanceof Error) throw result; return result; },
    };
    return vp.handleButton(interaction, deps).then(() => calls);
  }
  const kinds = (calls) => calls.map(c => c[0]);

  it('a non-officer, or a press with no member (a DM), gets a private refusal and nothing is decided', async () => {
    for (const c of [await press('allow', { officer: false }), await press('deny', { member: false })]) {
      expect(kinds(c)).toEqual(['reply']);
      expect(c[0][1].flags).toBe(64);
      expect(c[0][1].content).toMatch(/Only officers/);
    }
  });
  it('an officer\'s press decides exactly what the button says, then rewrites the line and drops the buttons', async () => {
    const a = await press('allow');
    expect(a.find(c => c[0] === 'decide').slice(1)).toEqual([{ discord_id: '900', display_name: 'Brackwyn' }, ID1, true, false]);
    const rv = await press('allow_rv');
    expect(rv.find(c => c[0] === 'decide').slice(3)).toEqual([true, true]);
    const d = await press('deny');
    expect(d.find(c => c[0] === 'decide').slice(3)).toEqual([false, false]);
    expect(kinds(d)).toEqual(['defer', 'decide', 'edit']);
    const edit = d.find(c => c[0] === 'edit')[1];
    expect(edit).toEqual({ content: `${LINE}\n❌ Denied by Brackwyn`, components: [], allowedMentions: { parse: [] } });
    expect(rv.find(c => c[0] === 'edit')[1].content).toBe(`${LINE}\n✅ Allowed with raid view by Brackwyn`);
  });
  it('an Allow that found no Mimic sign-in waiting says so on the line', async () => {
    const c = await press('allow', { result: { code: 200, body: { ok: true }, stamped: false } });
    expect(c.find(x => x[0] === 'edit')[1].content).toMatch(/Allowed \(upload only\) by Brackwyn \(no Mimic sign-in was waiting/);
  });
  it('already decided by someone else: the line says so and loses its buttons; nothing is overturned', async () => {
    const c = await press('allow', { result: { code: 409, body: { error: 'already decided', status: 'denied' } } });
    expect(c.find(x => x[0] === 'edit')[1]).toMatchObject({ components: [] });
    expect(c.find(x => x[0] === 'edit')[1].content).toMatch(/was already denied; nothing changed/);
  });
  it('a store failure, a thrown error or a vanished visitor keeps the buttons and tells only the presser', async () => {
    for (const result of [{ code: 503 }, new Error('boom'), { code: 404 }]) {
      const c = await press('allow', { result });
      expect(kinds(c)).toEqual(['defer', 'decide', 'followUp']);
      expect(c[2][1].flags).toBe(64);
    }
  });
  it('an expired interaction (deferUpdate fails) decides nothing and does not throw', async () => {
    expect(kinds(await press('allow', { deferFails: true }))).toEqual(['defer']);
  });
  it('a button id the bot did not make decides nothing', async () => {
    const calls = [];
    await vp.handleButton({ customId: 'visitor_decide:approve:' + ID1, reply: async (m) => calls.push(m) },
      { isOfficer: () => true, rolesText: () => '', decide: async () => { calls.push('decided'); return { code: 200 }; } });
    expect(calls).toHaveLength(1);
    expect(calls[0].content).toMatch(/not one this bot made/);
  });
});
