// test/visitor-expiry.test.js — the "passes are running low" line and its +1h buttons (utils/visitorExpiry.js,
// bot 4.1.47). The guild lead, 2026-12-13: "extend to 1hr from now and list all of the visitors/guests", "how many
// times they've been guests". Names are invented.
//
// Run: npx vitest run test/visitor-expiry.test.js

import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { readSource, stripJs } from './_source-slice.js';

const ve = createRequire(import.meta.url)('../utils/visitorExpiry.js');
const NOW = Date.parse('2026-12-14T05:50:00Z');   // 12:50 AM Eastern
const iso = (ms) => new Date(ms).toISOString();
const S1 = '11111111-1111-4111-8111-111111111111', S2 = '22222222-2222-4222-8222-222222222222';
const V1 = '555500001111222233', V2 = '555500001111222244';
const guest = (id, label, minsLeft, visitor) => ({ id, guest_label: label, expires_at: iso(NOW + minsLeft * 60_000), visitor_discord_id: visitor || null });

function rig({ guests, kv = [], saveFails = false, audit = [], sendFails = 0 } = {}) {
  const st = { sent: [], saved: [], kv, selects: [], guests, sendFails, order: [] };
  const tick = ve.createNotifier({
    guildId: 'wolfpack', now: () => NOW,
    select: async (table, q) => {
      st.selects.push([table, q]);
      if (table === 'mimic_sessions') return st.guests;
      if (table === 'bot_kv') return st.kv;
      if (table === 'audit_log') return audit;
      return [];
    },
    upsert: async (t, rows) => { st.order.push('save'); if (saveFails) return null; st.saved.push(rows[0].value); st.kv = [{ value: rows[0].value }]; return rows; },
    send: async (text, specs) => { st.order.push('send'); if (st.sendFails > 0) { st.sendFails--; throw new Error('discord'); } st.sent.push({ text, specs }); },
  });
  return { st, tick };
}

describe('the passes-running-low line', () => {
  it('posts nothing while the soonest pass has more than 15 minutes, or nobody is in', async () => {
    expect(await rig({ guests: [guest(S1, 'Corvale', 16, V1)] }).tick()).toBe(0);
    expect(await rig({ guests: [] }).tick()).toBe(0);
  });
  it('lists every live guest, soonest first, with minutes left and visit count, and a +1h button each plus everyone', async () => {
    const r = rig({ guests: [guest(S1, 'Corvale', 10, V1), guest(S2, 'Brackwyn', 40, null)],
      audit: [{ payload: { discord_id: V1 } }, { payload: { discord_id: V1 } }, { payload: { discord_id: V2 } }] });
    expect(await r.tick()).toBe(1);
    expect(r.st.sent[0].text).toBe('⏳ Visitor passes are running low. Extend to 1 hour from now:\n'
      + '• **Corvale**: 10 min left · visit 2\n• **Brackwyn**: 40 min left · guest link');
    expect(r.st.sent[0].specs).toEqual([
      { id: `visitor_extend:${S1}`, label: '+1h Corvale' }, { id: `visitor_extend:${S2}`, label: '+1h Brackwyn' },
      { id: 'visitor_extend:all', label: 'Extend everyone +1h' }]);
    // only live, unrevoked guest sessions of this guild are read
    expect(r.st.selects[0][1]).toMatch(/guild_id=eq\.wolfpack&scope=eq\.guest&revoked_at=is\.null&expires_at=gt\./);
  });
  it('posts at exactly 15 minutes left, not at 16', async () => {
    expect(await rig({ guests: [guest(S1, 'Corvale', 15, V1)] }).tick()).toBe(1);
  });
  it('posts once per guest and expiry: the next tick, or a redeploy, is quiet', async () => {
    const r = rig({ guests: [guest(S1, 'Corvale', 10, V1)] });
    expect(await r.tick()).toBe(1);
    expect(await r.tick()).toBe(0);
    const again = rig({ guests: [guest(S1, 'Corvale', 10, V1)], kv: r.st.kv });
    expect(await again.tick()).toBe(0);
  });
  // Flame trial 2026-12-13: keyed on the soonest time alone, a visitor allowed after the line, ending at the same 1 AM,
  // never got a line; and a guest whose extended time ran low again was silent.
  it('a visitor allowed after the line went out, ending at the same time, gets a new line', async () => {
    const r = rig({ guests: [guest(S1, 'Corvale', 10, V1)] });
    expect(await r.tick()).toBe(1);
    r.st.guests = [guest(S1, 'Corvale', 10, V1), guest(S2, 'Brackwyn', 10, V2)];
    expect(await r.tick()).toBe(1);
    expect(r.st.sent[1].text).toContain('Brackwyn');
  });
  it('a guest extended once is warned again when the new time runs low', async () => {
    const r = rig({ guests: [guest(S1, 'Corvale', 10, V1)] });
    await r.tick();
    r.st.guests = [guest(S1, 'Corvale', 70, V1)];
    expect(await r.tick()).toBe(0);
    r.st.guests = [guest(S1, 'Corvale', 5, V1)];   // the extended expiry, now low (a different expires_at)
    r.st.guests[0].expires_at = iso(NOW + 5 * 60_000 + 1);
    expect(await r.tick()).toBe(1);
  });
  it('the post goes first: a Discord failure is retried next minute, never lost; only a post that landed is recorded', async () => {
    const r = rig({ guests: [guest(S1, 'Corvale', 10, V1)], sendFails: 1 });
    expect(await r.tick()).toBe(0);
    expect(r.st.order).toEqual(['send']);
    expect(r.st.saved).toEqual([]);
    expect(await r.tick()).toBe(1);
    expect(r.st.order).toEqual(['send', 'send', 'save']);
  });
  it('a store that cannot save does not make the line repeat every minute', async () => {
    const r = rig({ guests: [guest(S1, 'Corvale', 10, V1)], saveFails: true });
    expect(await r.tick()).toBe(1);
    expect(await r.tick()).toBe(0);
    expect(r.st.sent).toHaveLength(1);
  });
  it('a store that does not answer the read posts nothing', async () => {
    const r = rig({ guests: null });
    expect(await r.tick()).toBe(0);
    const k = rig({ guests: [guest(S1, 'Corvale', 10, V1)], kv: null });
    expect(await k.tick()).toBe(0);
  });
  it('a stranger\'s name cannot ping or format: mention and markdown marks are stripped', () => {
    const line = ve.noticeLine([guest(S1, '<@&1> **x**', 5, V1)], new Map(), NOW);
    expect(line).toContain('• **&1 x**: 5 min left');
  });
  it('never more buttons than Discord takes: 19 guests and "everyone" at most', () => {
    const many = Array.from({ length: 30 }, (_, i) => guest(`${String(i).padStart(8, '0')}-1111-4111-8111-111111111111`, `G${i}`, 10 + i, null));
    expect(ve.buttonSpecs(many)).toHaveLength(20);
  });
});

describe('an extend', () => {
  function store({ sessions }) {
    const st = { updates: [], inserts: [], forgot: [] };
    const deps = {
      guildId: 'wolfpack', now: () => NOW,
      select: async () => [],
      update: async (table, q, body) => { st.updates.push([table, q, body]); return table === 'mimic_sessions' ? sessions : []; },
      insert: async (t, rows) => { st.inserts.push(...rows); return rows; },
      forget: (id, token, hash) => st.forgot.push([id, token, hash]),
    };
    return { st, deps };
  }
  const UNTIL = iso(NOW + 3600_000);
  const REVIVE = encodeURIComponent(iso(NOW - 2 * 3600_000));
  it('one guest: that session to an hour from now, never shortening a later one, then the pass behind it', async () => {
    const { st, deps } = store({ sessions: [{ id: S1, guest_label: 'Corvale', visitor_discord_id: V1, session_token: 't', token_hash: 'h' }] });
    const r = await ve.extend(deps, { discord_id: '900', display_name: 'Officer' }, { all: false, sessionId: S1 });
    expect(r).toMatchObject({ code: 200, extended: ['Corvale'], until: UNTIL });
    expect(st.updates[0]).toEqual(['mimic_sessions',
      `guild_id=eq.wolfpack&scope=eq.guest&revoked_at=is.null&id=eq.${S1}&expires_at=gt.${REVIVE}&expires_at=lt.${encodeURIComponent(UNTIL)}`, { expires_at: UNTIL }]);
    expect(st.updates[1]).toEqual(['visitor_passes',
      `guild_id=eq.wolfpack&status=eq.allowed&discord_id=in.(${V1})&expires_at=lt.${encodeURIComponent(UNTIL)}`, { expires_at: UNTIL }]);
    expect(st.forgot).toEqual([[S1, 't', 'h']]);   // (id, token, hash), the order mimicLink.forgetGuestSession takes
    expect(st.inserts[0]).toMatchObject({ action: 'guest_link_extended', actor_discord_id: '900', payload: { via: 'discord_button', to: UNTIL } });
  });
  it('everyone: every session live or ended in the last 15 minutes (not two hours), revoked ones never; a guest link touches no pass', async () => {
    const { st, deps } = store({ sessions: [{ id: S2, guest_label: 'Brackwyn', visitor_discord_id: null }] });
    const r = await ve.extend(deps, { discord_id: '900' }, { all: true });
    expect(r.extended).toEqual(['Brackwyn']);
    const RECENT = encodeURIComponent(iso(NOW - 15 * 60_000));
    expect(st.updates[0][1]).toBe(`guild_id=eq.wolfpack&scope=eq.guest&revoked_at=is.null&expires_at=gt.${RECENT}&expires_at=lt.${encodeURIComponent(UNTIL)}`);
    expect(st.updates.filter(u => u[0] === 'visitor_passes')).toEqual([]);
  });
  it('the bot wires the cache drop and the audit insert through unchanged', () => {
    const src = stripJs(readSource(new URL('../index.js', import.meta.url).pathname));
    expect(src).toMatch(/forget: \(id, token, hash\) => require\('\.\/utils\/mimicLink'\)\.forgetGuestSession\(id, token, hash\)/);
    expect(src).toMatch(/insert: \(t, rows\) => sb\.insert\(t, rows\)/);
  });
  it('a store that does not answer is a 503 and writes nothing else', async () => {
    const { st, deps } = store({ sessions: null });
    expect((await ve.extend(deps, { discord_id: '900' }, { all: true })).code).toBe(503);
    expect(st.updates).toHaveLength(1);
    expect(st.inserts).toEqual([]);
  });
});

describe('a press on +1h', () => {
  function press(customId, { officer = true, result = { code: 200, extended: ['Corvale'] }, member = true } = {}) {
    const calls = [];
    const interaction = {
      customId, member: member ? { displayName: 'Rethlan' } : null, user: { id: '900' }, message: { content: 'line' },
      reply: async (m) => { calls.push(['reply', m]); }, deferUpdate: async () => { calls.push(['defer']); },
      editReply: async (m) => { calls.push(['edit', m]); }, followUp: async (m) => { calls.push(['followUp', m]); },
    };
    return ve.handleButton(interaction, { isOfficer: () => officer, rolesText: () => 'Officer',
      extend: async (identity, t) => { calls.push(['extend', identity, t]); return result; } }).then(() => calls);
  }
  it('a non-officer or a DM is refused privately and nothing is extended', async () => {
    for (const c of [await press('visitor_extend:all', { officer: false }), await press('visitor_extend:all', { member: false })]) {
      expect(c.map(x => x[0])).toEqual(['reply']);
      expect(c[0][1].flags).toBe(64);
    }
  });
  it('an officer extends exactly what the button names; everyone drops the buttons, one guest keeps them for the rest', async () => {
    const one = await press(`visitor_extend:${S1}`);
    expect(one.find(c => c[0] === 'extend')[2]).toEqual({ all: false, sessionId: S1 });
    expect(one.find(c => c[0] === 'edit')[1]).toEqual({ content: 'line\n✅ Rethlan extended Corvale to an hour from now', allowedMentions: { parse: [] } });
    const all = await press('visitor_extend:all', { result: { code: 200, extended: ['Corvale', 'Brackwyn'] } });
    expect(all.find(c => c[0] === 'extend')[2]).toEqual({ all: true, sessionId: null });
    // the line names exactly who was extended, for "everyone" too
    expect(all.find(c => c[0] === 'edit')[1]).toMatchObject({ components: [], content: 'line\n✅ Rethlan extended Corvale, Brackwyn to an hour from now' });
  });
  it('a store failure keeps the buttons and tells only the presser; a forged id does nothing', async () => {
    const c = await press('visitor_extend:all', { result: { code: 503 } });
    expect(c.map(x => x[0])).toEqual(['defer', 'extend', 'followUp']);
    for (const bad of ['visitor_extend:', 'visitor_extend:nope', `visitor_extend:${S1}x`, 'visitor_extend:ALL']) {
      const f = await press(bad);
      expect(f.map(x => x[0])).toEqual(['reply']);
    }
  });
  it('the bot posts it with the ask line and routes its buttons through the officer check', () => {
    const src = stripJs(readSource(new URL('../index.js', import.meta.url).pathname));
    expect(src).toMatch(/require\('\.\/utils\/visitorExpiry'\)\.createNotifier\(/);
    expect(src).toMatch(/setInterval\(\(\) => _visitorExpiry\(\), 60_000\)/);
    expect(src).toMatch(/if \(interaction\.customId\.startsWith\('visitor_extend:'\)\)\s+\{ await handleVisitorExtendButton\(interaction\); return; \}/);
    expect(src).toMatch(/isOfficer: \(m\) => hasOfficerRole\(m\),\s*rolesText: \(\) => officerRolesList\(\),\s*extend:/);
  });
});
