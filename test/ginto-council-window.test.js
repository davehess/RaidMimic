// test/ginto-council-window.test.js — Ginto's 84-hour Rathe Council window on Mob Info (the guild lead, 2026-12-16).
//
// The server's script (quarm-quests 05a3ec0) depops a hidden marker when Warlord Gintolaken dies and brings it back 84 h
// later; while it is up the Rathe Councilmen never advance their damage stages (#Warlord_Gintolaken.lua:61-67,
// A_Rathe_Councilman.lua:91-94). Guarded here, on the REAL agent and overlay code:
//   · the window is the newer of this PC's log kill and the bot's, absolute ms, null when neither is known;
//   · only a councilman or Gintolaken gets it in the Mob Info payload;
//   · the bot is asked at most every 5 minutes, only in Plane of Earth B or with such a target, never dormant / guest /
//     dry-run / unlinked, and a failure keeps the last value;
//   · the chip says time left (open) or "closed Nh ago" (muted), nothing when unknown, and its html is byte-stable.
//
// Run: npx vitest run test/ginto-council-window.test.js

import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { readSource, ROOT, sliceBlock, evalBlock, stripJs } from './_source-slice.js';

const agent = readSource(path.join(ROOT, 'packages', 'wolfpack-logsync', 'index.js'));
const lib = evalBlock(
  sliceBlock(agent, 'const COUNCIL_ZONE_ID = 222;', '    low, rows,\n  };\n}\n'),
  ['_council', 'COUNCIL_WEAKEN_MS', 'gintoSlain', 'gintoRaidNote', 'gintoWindow', 'councilWindowFor', 'gintoRaidDue', 'GINTO_RAID_EVERY_MS', 'councilCard', 'councilNote', '_isGintoName']);
const { COUNCIL_WEAKEN_MS, gintoSlain, gintoRaidNote, gintoWindow, councilWindowFor, gintoRaidDue, GINTO_RAID_EVERY_MS, councilCard, councilNote } = lib;

const H = 3600_000;
const T0 = 1_800_000_000_000;
const fresh = () => ({ mobs: new Map(), lastSlainAt: 0, ginto_at: 0 });

describe('gintoWindow: the newer of the log and the raid', () => {
  it('is null when neither is known', () => {
    expect(gintoWindow(fresh())).toBeNull();
  });
  it('log only: 84 h after the kill, source log', () => {
    const st = fresh(); gintoSlain(st, T0);
    expect(gintoWindow(st)).toEqual({ at: T0, until: T0 + 84 * H, source: 'log' });
    expect(COUNCIL_WEAKEN_MS).toBe(302_400_000);   // the script's 302,400,000 ms
  });
  it('raid only: source raid', () => {
    const st = fresh(); gintoRaidNote(st, T0, T0 + H);
    expect(gintoWindow(st)).toEqual({ at: T0, until: T0 + 84 * H, source: 'raid' });
  });
  it('the newer one wins, either way round', () => {
    const a = fresh(); gintoSlain(a, T0); gintoRaidNote(a, T0 + 5 * H, T0 + 6 * H);
    expect(gintoWindow(a)).toMatchObject({ at: T0 + 5 * H, source: 'raid' });
    const b = fresh(); gintoSlain(b, T0 + 5 * H); gintoRaidNote(b, T0, T0 + 6 * H);
    expect(gintoWindow(b)).toMatchObject({ at: T0 + 5 * H, source: 'log' });
  });
  it('a bot time that is null, zero, junk or in the future is not taken, and keeps the last one', () => {
    const st = fresh(); gintoRaidNote(st, T0, T0 + H);
    for (const bad of [null, 0, -5, 'x', NaN, T0 + 10 * H]) expect(gintoRaidNote(st, bad, T0 + H)).toBe(false);
    expect(st.ginto_raid_at).toBe(T0);
  });
});

describe('the council card and Mob Info agree', () => {
  it('the card reads the raid time when the log has none', () => {
    const st = fresh(); councilNote(st, { id: 1, hp: 80, at: T0, src: 'ext' }, T0);
    expect(councilCard(st, T0).weaken).toBeNull();
    gintoRaidNote(st, T0 - 2 * H, T0);
    expect(councilCard(st, T0).weaken).toEqual({ until: T0 - 2 * H + 84 * H });
    expect(councilCard(st, T0).weaken.until).toBe(gintoWindow(st).until);
  });
});

describe('council_window on the Mob Info payload', () => {
  const st = fresh(); gintoSlain(st, T0);
  it('a Rathe Councilman and Warlord Gintolaken get it (with or without article, # and underscores)', () => {
    for (const n of ['a Rathe Councilman', 'Rathe Councilman', '#Warlord_Gintolaken', 'Warlord Gintolaken']) {
      expect(councilWindowFor(n, st), n).toMatchObject({ at: T0, source: 'log' });
    }
  });
  it('other targets get null', () => {
    for (const n of ['Lord Nagafen', 'a Rathe Guard', 'Warlord Gintolakenx', '', null]) expect(councilWindowFor(n, st), String(n)).toBeNull();
  });
  it('an unknown kill is null even on a councilman', () => {
    expect(councilWindowFor('a Rathe Councilman', fresh())).toBeNull();
  });
  it('the payload helper lives in buildMobInfo as council_window', () => {
    expect(stripJs(agent)).toMatch(/council_window:\s*_councilWindowPayload\(st\.target_name, selfChar\)/);
  });
  it('is absolute ms only, so two polls of the same state are byte-identical', () => {
    expect(JSON.stringify(councilWindowFor('a Rathe Councilman', st))).toBe(JSON.stringify(councilWindowFor('a Rathe Councilman', st)));
  });
});

describe('gintoRaidDue: when the bot may be asked', () => {
  const ok = { now: T0, nextAt: 0, canAsk: true, down: false, guest: false, inflight: false, inZone: true, councilTarget: false };
  it('asks in Plane of Earth B', () => expect(gintoRaidDue(ok)).toBe(true));
  it('asks on a councilman / Gintolaken target anywhere', () => expect(gintoRaidDue({ ...ok, inZone: false, councilTarget: true })).toBe(true));
  it('does not ask elsewhere with another target', () => expect(gintoRaidDue({ ...ok, inZone: false })).toBe(false));
  it('waits five minutes between asks', () => {
    expect(GINTO_RAID_EVERY_MS).toBe(300_000);
    expect(gintoRaidDue({ ...ok, nextAt: T0 + 1 })).toBe(false);
    expect(gintoRaidDue({ ...ok, nextAt: T0 })).toBe(true);
  });
  for (const [why, over] of [['dormant (kill switch / version floor)', { down: true }], ['a guest', { guest: true }],
    ['dry-run or no guild link', { canAsk: false }], ['one already in flight', { inflight: true }]]) {
    it('never asks while ' + why, () => expect(gintoRaidDue({ ...ok, ...over })).toBe(false));
  }
});

describe('_gintoRaidMaybeAsk: the real ask', () => {
  const body = sliceBlock(agent, 'const _gintoRaid = { nextAt: 0, inflight: false };', '\n}\n');
  function build({ opts, down = false, guest = false, reply } = {}) {
    const calls = [];
    const council = { ginto_raid_at: 0 };
    const fetchStub = async (url, init) => {
      calls.push({ url, init });
      if (reply instanceof Error) throw reply;
      return reply;
    };
    // eslint-disable-next-line no-new-func
    const fn = new Function('_uploadOpts', '_controlStandDown', '_isGuestChar', 'gintoRaidDue', 'GINTO_RAID_EVERY_MS', 'fetch', '_council', 'gintoRaidNote',
      body + '\nreturn { ask: _gintoRaidMaybeAsk, st: _gintoRaid };')(
      opts === undefined ? { botUrl: 'https://bot.example/api/agent/encounter', token: 'tok', dryRun: false } : opts,
      () => ({ down }), () => guest, gintoRaidDue, GINTO_RAID_EVERY_MS, fetchStub, council, gintoRaidNote);
    return { ...fn, calls, council };
  }
  const flush = () => new Promise((r) => setTimeout(r, 5));
  const good = (at) => ({ ok: true, json: async () => ({ at, source: 'raid' }) });

  it('asks the bot once, sends the token, and stores the time', async () => {
    const at = Date.now() - 2 * H;
    const t = build({ reply: good(at) });
    t.ask('Aldenmar', true, false); await flush();
    expect(t.calls).toHaveLength(1);
    expect(t.calls[0].url).toBe('https://bot.example/api/agent/ginto-kill');
    expect(t.calls[0].init.headers.Authorization).toBe('Bearer tok');
    expect(t.council.ginto_raid_at).toBe(at);
  });
  it('a second look inside five minutes does not ask again', async () => {
    const t = build({ reply: good(Date.now() - H) });
    t.ask('Aldenmar', true, false); await flush(); t.ask('Aldenmar', true, false); await flush();
    expect(t.calls).toHaveLength(1);
  });
  it('a failed ask keeps the last value and still waits five minutes', async () => {
    const t = build({ reply: new Error('down') });
    t.council.ginto_raid_at = 123;
    t.ask('Aldenmar', true, false); await flush(); t.ask('Aldenmar', true, false); await flush();
    expect(t.calls).toHaveLength(1);
    expect(t.council.ginto_raid_at).toBe(123);
  });
  it('a null answer or a 404 keeps the last value', async () => {
    for (const reply of [good(null), { ok: false, status: 404, json: async () => ({}) }]) {
      const t = build({ reply }); t.council.ginto_raid_at = 456;
      t.ask('Aldenmar', true, false); await flush();
      expect(t.council.ginto_raid_at).toBe(456);
    }
  });
  it('stands down: dormant, guest, dry-run, no token, out of zone with another target', async () => {
    for (const o of [{ down: true }, { guest: true }, { opts: { botUrl: 'https://b/api/agent/encounter', token: 't', dryRun: true } },
      { opts: { botUrl: 'https://b/api/agent/encounter', token: '' } }, { opts: null }]) {
      const t = build({ reply: good(Date.now()), ...o });
      t.ask('Aldenmar', true, false); await flush();
      expect(t.calls, JSON.stringify(Object.keys(o))).toHaveLength(0);
    }
    const t = build({ reply: good(Date.now()) });
    t.ask('Aldenmar', false, false); await flush();
    expect(t.calls).toHaveLength(0);
  });
  it('is called from the council snapshot with the zone, and from Mob Info with the target', () => {
    const code = stripJs(agent);
    expect(code).toMatch(/_gintoRaidMaybeAsk\(character, !!st && Number\(st\.zone\) === COUNCIL_ZONE_ID, false\)/);
    expect(code).toMatch(/_gintoRaidMaybeAsk\(character, false, true\)/);
  });
});

describe('the Mob Info chip', () => {
  const html = readSource(path.join(ROOT, 'apps', 'mimic', 'mobinfo.html'));
  const chipLib = evalBlock(sliceBlock(html, '  function cwFmt(ms){', "Council window</span>';\n  }\n"),
    ['cwFmt', 'cwWhen', 'councilWindowView', 'councilWindowChip']);
  const { councilWindowView, councilWindowChip, cwWhen } = chipLib;
  const paintSrc = sliceBlock(html, '  function paintCouncilWindow(root, now){', '\n  }\n');
  // eslint-disable-next-line no-new-func
  const paint = new Function('councilWindowView', paintSrc + '\nreturn paintCouncilWindow;')(councilWindowView);
  const AT = T0, UNTIL = T0 + 84 * H;

  it('open: "Council window · 17h 40m left", ok style, tooltip with both times and the zone-reset caveat', () => {
    const v = councilWindowView(UNTIL, AT, UNTIL - (17 * H + 40 * 60_000));
    expect(v.text).toBe('Council window \u00b7 17h 40m left');
    expect(v.cls).toBe('ok');
    expect(v.tip).toBe('Warlord Gintolaken died ' + cwWhen(AT) + '; the Rathe Council can be weakened for 84 hours, until ' + cwWhen(UNTIL)
      + '. In the open zone a zone reset can close it early.');
  });
  it('under an hour left shows minutes only; the last seconds do not read 0m while open', () => {
    expect(councilWindowView(UNTIL, AT, UNTIL - 40 * 60_000).text).toBe('Council window \u00b7 40m left');
    expect(councilWindowView(UNTIL, AT, UNTIL - 20_000).text).toBe('Council window \u00b7 1m left');
  });
  it('closed: "Council window closed 3h ago", muted', () => {
    const v = councilWindowView(UNTIL, AT, UNTIL + 3 * H + 5 * 60_000);
    expect(v.text).toBe('Council window closed 3h ago');
    expect(v.cls).toBe('mute');
    expect(councilWindowView(UNTIL, AT, UNTIL + 20 * 60_000).text).toBe('Council window closed 20m ago');
  });
  it('unknown (null, zero, junk) draws no chip', () => {
    for (const cw of [null, undefined, {}, { until: 0, at: 0 }, { until: 'x', at: 'y' }]) expect(councilWindowChip(cw)).toBe('');
    expect(councilWindowView(0, 0, T0)).toBeNull();
  });
  it('the html is byte-stable: data attributes only, no countdown text, same string at any time', () => {
    const h = councilWindowChip({ at: AT, until: UNTIL, source: 'raid' });
    expect(h).toBe('<span class="chip cwin" data-until="' + UNTIL + '" data-at="' + AT + '">Council window</span>');
    expect(councilWindowChip({ at: AT, until: UNTIL, source: 'log' })).toBe(h);   // the source does not change the markup
  });
  it('the painter fills text, class and tooltip, and leaves an unchanged chip alone', () => {
    const el = { _t: 'Council window', className: 'chip cwin', title: '', sets: 0,
      getAttribute(k) { return k === 'data-until' ? String(UNTIL) : String(AT); } };
    Object.defineProperty(el, 'textContent', { get() { return this._t; }, set(v) { this._t = v; this.sets++; } });
    const root = { querySelectorAll: () => [el] };
    paint(root, UNTIL - 2 * H);
    expect(el.textContent).toBe('Council window \u00b7 2h 0m left');
    expect(el.className).toBe('chip cwin ok');
    expect(el.title).toContain('84 hours');
    paint(root, UNTIL - 2 * H + 1000);
    expect(el.sets).toBe(1);                          // same minute: nothing rewritten
    paint(root, UNTIL + H);
    expect(el.textContent).toBe('Council window closed 1h ago');
    expect(el.className).toBe('chip cwin mute');
  });
  it('is wired into the chip row and painted after each body write and on a clock', () => {
    const code = stripJs(html);
    expect(code).toMatch(/chips \+= councilWindowChip\(mi\.council_window\)/);
    expect(code).toMatch(/paintCouncilWindow\(bodyEl, Date\.now\(\)\)/);
    expect(code).toMatch(/setInterval\(function\(\)\{ paintCouncilWindow\(document, Date\.now\(\)\); \}, 1000\)/);
  });
  it('adds no new hex colour: the two styles use platform tokens', () => {
    const css = html.split('\n').filter((l) => /chip\.cwin/.test(l)).join('\n');
    expect(css).toContain('var(--wp-green)');
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });
});
