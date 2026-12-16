// test/relay-watch.test.js — utils/relayWatch.js: DM the site owner as the Raid Mimic relay nears its cap (2026-12-15).
import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
const rw = createRequire(import.meta.url)('../utils/relayWatch');

function harness({ responses, env = { SITE_OWNER_DISCORD_IDS: '1234567890' }, kvState = null }) {
  const sent = []; const logs = []; const kvWrites = [];
  let clock = 1_000_000; let i = 0;
  const client = { users: { fetch: async () => ({ send: async (m) => { sent.push(m.content); } }) } };
  const supabase = {
    isEnabled: () => true,
    select: async () => (kvState ? [{ value: kvState }] : []),
    upsert: async (_t, rows) => { kvWrites.push(rows[0].value); },
  };
  const fetchFn = async () => {
    const r = responses[Math.min(i++, responses.length - 1)];
    if (r instanceof Error) throw r;
    return { ok: true, json: async () => r };
  };
  const w = rw.createRelayWatch({ client, supabase, env, fetchFn, now: () => clock, log: (m) => logs.push(m) });
  return { w, sent, logs, kvWrites, tick: (ms) => { clock += ms; } };
}
const h = (autos, auto_cap = 650) => ({ autos, auto_cap });

describe('decide', () => {
  it('thresholds: 79% none, 80% warn, 100% full', () => {
    expect(rw.decide(h(519), {}).alert).toBe(null);          // 79.8%
    expect(rw.decide(h(520), {}).alert).toBe('warn');        // 80%
    expect(rw.decide(h(650), {}).alert).toBe('full');
    expect(rw.decide(h(700), {}).alert).toBe('full');
  });
  it('one alert per level', () => {
    let r = rw.decide(h(520), {}); expect(r.alert).toBe('warn');
    r = rw.decide(h(560), r.state); expect(r.alert).toBe(null);
    r = rw.decide(h(650), r.state); expect(r.alert).toBe('full');
    r = rw.decide(h(650), r.state); expect(r.alert).toBe(null);
  });
  it('re-arms only below 70%', () => {
    let r = rw.decide(h(650), {});
    r = rw.decide(h(480), r.state);          // 73.8%: still latched
    expect(r.state).toEqual({ warn: true, full: true });
    r = rw.decide(h(440), r.state);          // 67.7%: re-armed
    expect(r.state).toEqual({ warn: false, full: false });
    expect(rw.decide(h(520), r.state).alert).toBe('warn');
  });
  it('missing or bad fields = no alert, state untouched', () => {
    const s = { warn: true, full: false };
    for (const bad of [null, {}, { autos: 600 }, { auto_cap: 650 }, { autos: 'x', auto_cap: 650 }, { autos: 5, auto_cap: 0 }]) {
      const r = rw.decide(bad, s);
      expect(r.alert).toBe(null);
      expect(r.state).toEqual(s);
    }
  });
});

describe('createRelayWatch', () => {
  it('sends one DM at 80%, one at 100%, none while latched', async () => {
    const t = harness({ responses: [h(520), h(530), h(650), h(650)] });
    for (let n = 0; n < 4; n++) await t.w.check();
    expect(t.sent.length).toBe(2);
    expect(t.sent[0]).toMatch(/520 of 650/);
    expect(t.sent[1]).toMatch(/AT its cap/);
  });
  it('re-arms below 70% and alerts again', async () => {
    const t = harness({ responses: [h(520), h(400), h(520)] });
    for (let n = 0; n < 3; n++) await t.w.check();
    expect(t.sent.length).toBe(2);
  });
  it('persisted state suppresses a repeat after a redeploy', async () => {
    const t = harness({ responses: [h(530)], kvState: { warn: true, full: false } });
    await t.w.check();
    expect(t.sent.length).toBe(0);
  });
  it('writes state to bot_kv when it changes', async () => {
    const t = harness({ responses: [h(520)] });
    await t.w.check();
    expect(t.kvWrites).toEqual([{ warn: true, full: false }]);
  });
  it('missing fields: no DM', async () => {
    const t = harness({ responses: [{ ok: true, version: '1' }] });
    await t.w.check();
    expect(t.sent.length).toBe(0);
  });
  it('fetch failure never throws and logs at most once an hour', async () => {
    const t = harness({ responses: [new Error('boom')] });
    await expect(t.w.check()).resolves.toBeTruthy();
    await t.w.check(); await t.w.check();
    expect(t.logs.length).toBe(1);
    t.tick(61 * 60_000);
    await t.w.check();
    expect(t.logs.length).toBe(2);
  });
  it('no reachable owner: stays armed, retries next pass', async () => {
    const t = harness({ responses: [h(520)], env: {} });
    await t.w.check();
    expect(t.sent.length).toBe(0);
    expect(t.w.getState()).toEqual({ warn: false, full: false });
  });
});

describe('config', () => {
  it('default URL is the relay /health; env overrides', () => {
    expect(rw.healthUrl({})).toBe('https://raidmimic-relay-production.up.railway.app/health');
    expect(rw.healthUrl({ RELAY_HEALTH_URL: 'https://x.test/health' })).toBe('https://x.test/health');
  });
  it('startRelayWatch is off without owner ids', () => {
    expect(rw.startRelayWatch({ env: {} })).toBe(null);
  });
});
