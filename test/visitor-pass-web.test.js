// test/visitor-pass-web.test.js — the web side of visitor passes: a Visitor-role member who signs in from Mimic asks an
// officer for a pass instead of being refused, and never keeps a website session.
// web/lib/visitorPass.ts is pure where it matters and imported directly; the callback is checked on comment-stripped text.
import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { ROOT, readSource, stripJs } from './_source-slice.js';
import { mimicCodeFromNext, joinFromNext, markJoinRequest, askForPass, visitorDecision, guestStampFields, isVisitorRoles } from '../web/lib/visitorPass.ts';

describe('join request in next', () => {
  // The officer line reads the asking row; the join mark must land in that same write or the line can miss it.
  it('askForPass carries join_requested_at in its one upsert only when the visitor asked to join', async () => {
    const rows = [];
    const admin = { from: () => ({ upsert: (row) => { rows.push(row); return Promise.resolve({ error: null }); } }) };
    expect(await askForPass(admin, { discordId: '111111111111111111', displayName: 'Aldenmar', code: 'ABCD23', wantsJoin: true })).toBe(true);
    expect(await askForPass(admin, { discordId: '111111111111111111', displayName: 'Aldenmar', code: 'ABCD23' })).toBe(true);
    expect(rows[0].join_requested_at).toBe(rows[0].requested_at);
    expect('join_requested_at' in rows[1]).toBe(false);
  });
  it('mimicCodeFromNext still returns the code with exactly &join=1 after it', () => {
    expect(mimicCodeFromNext('/auth/mimic-link?code=7KQ2WV&join=1')).toBe('7KQ2WV');
    expect(mimicCodeFromNext('/auth/mimic-link?code=7KQ2WV')).toBe('7KQ2WV');
  });
  it('rejects any other suffix', () => {
    for (const bad of [
      '/auth/mimic-link?code=7KQ2WV&join=2',
      '/auth/mimic-link?code=7KQ2WV&join=1&x=1',
      '/auth/mimic-link?code=7KQ2WV&x=1&join=1',
      '/auth/mimic-link?code=7KQ2WV&join=',
      '/auth/mimic-link?code=7KQ2WV&join=11',
      '/auth/mimic-link?code=7KQ2WV&JOIN=1',
    ]) expect(mimicCodeFromNext(bad)).toBeNull();
  });
  it('joinFromNext is true only for a valid next that ends in &join=1', () => {
    expect(joinFromNext('/auth/mimic-link?code=7KQ2WV&join=1')).toBe(true);
    expect(joinFromNext('/auth/mimic-link?code=7KQ2WV')).toBe(false);
    expect(joinFromNext('/auth/mimic-link?code=7KQ2WV&join=2')).toBe(false);
    expect(joinFromNext('/me&join=1')).toBe(false);
    expect(joinFromNext('/auth/mimic-link?join=1')).toBe(false);
    expect(joinFromNext(null)).toBe(false);
    expect(joinFromNext(1)).toBe(false);
  });
  it('markJoinRequest writes only join_requested_at, on that visitor, and reports whether a row changed', async () => {
    const calls = [];
    const fake = (rows, err) => ({
      from: (t) => ({
        update: (v) => {
          const q = { t, v, eq: [] };
          calls.push(q);
          const chain = {
            eq: (k, val) => { q.eq.push([k, val]); return chain; },
            select: async () => ({ data: rows, error: err || null }),
          };
          return chain;
        },
      }),
    });
    expect(await markJoinRequest(fake([{ discord_id: '222222222222222222' }]), '222222222222222222')).toBe(true);
    expect(calls[0].t).toBe('visitor_passes');
    expect(Object.keys(calls[0].v)).toEqual(['join_requested_at']);
    expect(Date.parse(calls[0].v.join_requested_at)).toBeGreaterThan(0);
    expect(calls[0].eq).toContainEqual(['discord_id', '222222222222222222']);
    expect(calls[0].eq.map(e => e[0])).toContain('guild_id');
    expect(await markJoinRequest(fake([]), '1')).toBe(false);
    expect(await markJoinRequest(fake(null, { message: 'x' }), '1')).toBe(false);
  });
});

describe('mimicCodeFromNext', () => {
  it('accepts exactly /auth/mimic-link?code=<CODE>', () => {
    expect(mimicCodeFromNext('/auth/mimic-link?code=7KQ2WV')).toBe('7KQ2WV');
    expect(mimicCodeFromNext('/auth/mimic-link?code=ABCD')).toBe('ABCD');
  });
  it('rejects every other shape', () => {
    for (const bad of [
      'https://wolfpack.quest/auth/mimic-link?code=7KQ2WV',
      '//evil.example/auth/mimic-link?code=7KQ2WV',
      '/auth/mimic-link?code=7KQ2WV&x=1',
      '/auth/mimic-link?x=1&code=7KQ2WV',
      '/auth/mimic-link',
      '/auth/mimic-link?code=',
      '/me?code=7KQ2WV',
      '/auth/mimic-link?code=7kq2wv',
      '/auth/mimic-link?code=ABC',
      '/auth/mimic-link?code=ABCDEFGHIJKLM',
      '/auth/mimic-link?code=7KQ2WV#x',
      '/auth/mimic-link?code=7KQ2WV\n',
      '/', '', null, undefined, 5,
    ]) expect(mimicCodeFromNext(bad)).toBeNull();
  });
});

describe('visitorDecision', () => {
  const now = Date.parse('2026-12-13T23:00:00Z');
  const future = '2026-12-14T06:00:00Z';
  const past = '2026-12-13T05:00:00Z';
  it('truth table', () => {
    expect(visitorDecision(null, now)).toBe('ask');
    expect(visitorDecision(undefined, now)).toBe('ask');
    expect(visitorDecision({ status: 'asking', expires_at: null }, now)).toBe('ask');
    expect(visitorDecision({ status: 'asking', expires_at: future }, now)).toBe('ask');
    expect(visitorDecision({ status: 'allowed', expires_at: future }, now)).toBe('in');
    expect(visitorDecision({ status: 'denied', expires_at: future }, now)).toBe('denied');
  });
  it('a lapsed or unreadable decision asks again; unknown status asks', () => {
    expect(visitorDecision({ status: 'allowed', expires_at: past }, now)).toBe('ask');
    expect(visitorDecision({ status: 'denied', expires_at: past }, now)).toBe('ask');
    expect(visitorDecision({ status: 'allowed', expires_at: null }, now)).toBe('ask');
    expect(visitorDecision({ status: 'allowed', expires_at: 'garbage' }, now)).toBe('ask');
    expect(visitorDecision({ status: 'allowed', expires_at: new Date(now).toISOString() }, now)).toBe('ask');
    expect(visitorDecision({ status: 'weird', expires_at: future }, now)).toBe('ask');
  });
});

describe('visitor role test', () => {
  it('matches the default Visitor/Inactive role id and nothing else', () => {
    expect(isVisitorRoles(['1168909305135763456'])).toBe(true);
    expect(isVisitorRoles(['1', '2'])).toBe(false);
    expect(isVisitorRoles(undefined)).toBe(false);
  });
});

describe('stamping shape', () => {
  it('carries every field of the contract', () => {
    const f = guestStampFields({ officerDiscordId: '111111', label: 'Aldenmar', expiresAt: '2026-12-14T06:00:00.000Z', raidView: true, visitorDiscordId: '222222' }, '2026-12-13T23:00:00.000Z');
    expect(f).toEqual({
      authorized_at: '2026-12-13T23:00:00.000Z',
      authorized_user_id: null,
      authorized_discord_id: null,
      authorized_via: 'guest',
      authorized_by_discord_id: '111111',
      guest_label: 'Aldenmar',
      guest_expires_at: '2026-12-14T06:00:00.000Z',
      guest_raid_view: true,
      visitor_discord_id: '222222',
    });
  });
});

describe('callback visitor branch (source)', () => {
  const src = stripJs(readSource(path.join(ROOT, 'web', 'app', 'auth', 'callback', 'route.ts')));
  const gate = src.indexOf('if (!hasAllowedRole) {');
  const gateEnd = src.indexOf('isLockedOut(', gate);
  const branch = src.slice(gate, gateEnd);

  it('lives only inside the role-gate refusal', () => {
    expect(gate).toBeGreaterThan(0);
    expect(branch).toContain('mimicCodeFromNext(next)');
    expect(branch).toContain('askForPass(');
    expect(src.indexOf('mimicCodeFromNext(next)')).toBe(src.indexOf('mimicCodeFromNext(next)', gate));
    expect(src.split('mimicCodeFromNext(next)').length - 1).toBe(1);
    expect(src.split('askForPass(').length - 1).toBe(1);
  });
  it('signs out before every redirect in the branch', () => {
    const redirects = [...branch.matchAll(/NextResponse\.redirect/g)].map(m => m.index);
    expect(redirects.length).toBeGreaterThanOrEqual(2);
    for (const at of redirects) {
      const before = branch.slice(0, at);
      expect(before.lastIndexOf('supabase.auth.signOut()')).toBeGreaterThan(-1);
      // no other statement-ending return between the last signOut and this redirect
      const sinceSignOut = before.slice(before.lastIndexOf('supabase.auth.signOut()'));
      expect(sinceSignOut).not.toMatch(/return NextResponse/);
    }
  });
  it('marks a join request only once a visit is decided, and tells the result page', () => {
    expect(branch).toContain('wantsJoin');
    expect(branch).toMatch(/askForPass\(admin, \{[^}]*wantsJoin \}\)/);
    expect(branch.indexOf('markJoinRequest(')).toBeGreaterThan(branch.indexOf('askForPass('));
    expect(branch).toContain("joinMarked ? '&join=1' : ''");
  });
  it('never writes wolfpack_members in the branch', () => {
    expect(branch).not.toContain('wolfpack_members');
  });
  it('a visitor with no code gets the Mimic hint on the old refusal', () => {
    expect(branch).toContain('Visiting? Start from the Sign in button in Raid Mimic.');
  });
});
