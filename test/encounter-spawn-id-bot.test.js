// The twelve Rathe Councilmen share one name (and resolve to one npc id), so find_or_create_encounter merged a night of them
// into a few encounters. The agent now sends encounter.target_spawn_id; for a boss listed in tuning spawn_split_bosses the
// bot passes it as p_spawn_id and the migration lets the RPC keep two spawns apart (the Tribunal's fixes, 2026-12-17, are
// pinned below; the SQL's behaviour was also run in PGlite against the reviewers' sequences).
//
// Behaviour for the bot half (findOrCreateEncounter runs against a stubbed fetch and the real request body is read), text for
// the migration and the ingest wiring (comments stripped first: the migration header explains every rule it asserts on).
//
// Run: npx vitest run test/encounter-spawn-id-bot.test.js

import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ROOT, stripSql, stripJs } from './_source-slice.js';
const require = createRequire(import.meta.url);

const norm = (s) => s.replace(/--[^\n]*/g, '').replace(/\s+/g, ' ').trim();
const MIG = norm(stripSql(fs.readFileSync(path.join(ROOT, 'supabase', 'migrations', '20261217070000_encounter_spawn_id.sql'), 'utf8')));

describe('findOrCreateEncounter passes the spawn id', () => {
  let supabase; const realFetch = globalThis.fetch; let bodies;
  beforeAll(() => {
    process.env.SUPABASE_URL = 'https://example.invalid';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-key';
    supabase = require('../utils/supabase.js');
  });
  afterEach(() => { globalThis.fetch = realFetch; });
  const call = async (extra) => {
    bodies = [];
    globalThis.fetch = async (url, opts) => {
      if (String(url).includes('find_or_create_encounter')) bodies.push(JSON.parse(opts.body));
      return new Response(JSON.stringify('11111111-1111-1111-1111-111111111111'), { status: 200, headers: { 'content-type': 'application/json' } });
    };
    const id = await supabase.findOrCreateEncounter({ npcId: 222003, startedAtMs: Date.UTC(2026, 11, 17, 2, 0, 0), durationSec: 60, ...extra });
    return { id, body: bodies[0] };
  };

  it('sends p_spawn_id when the agent proved one', async () => {
    const { id, body } = await call({ spawnId: 112 });
    expect(id).toBe('11111111-1111-1111-1111-111111111111');
    expect(body.p_spawn_id).toBe(112);
  });

  it('sends NO p_spawn_id for an older agent (null), 0 ("no target") or junk, so the call is exactly today\'s', async () => {
    for (const spawnId of [null, undefined, 0, -3, 1.5, '112', 65536, 2 ** 31]) {
      const { body } = await call({ spawnId });
      expect(body, String(spawnId)).toBeTruthy();
      expect('p_spawn_id' in body, String(spawnId)).toBe(false);
    }
  });

  it('retries without p_spawn_id when the database does not know the argument yet (404), so no upload is lost', async () => {
    bodies = [];
    globalThis.fetch = async (url, opts) => {
      const b = JSON.parse(opts.body); bodies.push(b);
      if ('p_spawn_id' in b) return new Response(JSON.stringify({ code: 'PGRST202', message: 'Could not find the function' }), { status: 404, headers: { 'content-type': 'application/json' } });
      return new Response(JSON.stringify('22222222-2222-2222-2222-222222222222'), { status: 200, headers: { 'content-type': 'application/json' } });
    };
    const id = await supabase.findOrCreateEncounter({ npcId: 222003, startedAtMs: Date.UTC(2026, 11, 17, 2, 0, 0), durationSec: 60, spawnId: 112 });
    expect(id).toBe('22222222-2222-2222-2222-222222222222');
    expect(bodies.length).toBe(2);
    expect(bodies[0].p_spawn_id).toBe(112);
    expect('p_spawn_id' in bodies[1]).toBe(false);
  });

  it('does not retry other failures', async () => {
    bodies = [];
    globalThis.fetch = async (url, opts) => { bodies.push(JSON.parse(opts.body)); return new Response('{"message":"bad"}', { status: 400, headers: { 'content-type': 'application/json' } }); };
    const id = await supabase.findOrCreateEncounter({ npcId: 222003, startedAtMs: Date.UTC(2026, 11, 17, 2, 0, 0), durationSec: 60, spawnId: 112 });
    expect(id).toBeNull();
    expect(bodies.length).toBe(1);
  });
});

describe('the bot reads encounter.target_spawn_id from the ingest', () => {
  const idx = stripJs(fs.readFileSync(path.join(ROOT, 'index.js'), 'utf8'));
  it('hands a 16-bit positive spawn id to recordParse only for a boss listed in tuning spawn_split_bosses (empty by default)', () => {
    expect(idx).toMatch(/const list = String\(\(await _overlayTuningMap\(\)\)\.spawn_split_bosses \|\| ''\)\.toLowerCase\(\)\.split\(','\)\.map\(s => s\.trim\(\)\)\.filter\(Boolean\);/);
    expect(idx).toMatch(/spawnSplit = list\.includes\(String\(encounter\.boss_name \|\| ''\)\.trim\(\)\.toLowerCase\(\)\);/);
    expect(idx).toMatch(/const tsid = encounter\.target_spawn_id;/);
    expect(idx).toMatch(/spawnId: spawnSplit && Number\.isInteger\(tsid\) && tsid > 0 && tsid <= 65535 \? tsid : null/);
  });
  it('recordParse forwards spawnId to findOrCreateEncounter', () => {
    const src = stripJs(fs.readFileSync(path.join(ROOT, 'utils', 'supabase.js'), 'utf8'));
    const rp = src.slice(src.indexOf('async function recordParse('));
    expect(rp.slice(0, 400)).toMatch(/spawnId = null/);
    expect(rp).toMatch(/await findOrCreateEncounter\(\{[^}]*spawnId,/);
  });
});

describe('migration 20261217070000_encounter_spawn_id', () => {
  it('adds a nullable encounters.spawn_id idempotently', () => {
    expect(MIG).toMatch(/alter table public\.encounters add column if not exists spawn_id integer;/i);
    expect(MIG).not.toMatch(/spawn_id integer not null/i);
  });

  it('drops the old 6-argument signature so the new one cannot be ambiguous, and drops nothing else', () => {
    const drops = MIG.match(/drop [a-z]+ [^;]*;/gi) || [];
    expect(drops).toEqual(['drop function if exists public.find_or_create_encounter(text, integer, timestamp with time zone, integer, integer, text);']);
  });

  it('adds p_spawn_id as the LAST argument with a null default', () => {
    expect(MIG).toMatch(/create or replace function public\.find_or_create_encounter\(p_guild_id text, p_npc_id integer, p_started_at timestamp with time zone, p_duration integer, p_window_min integer DEFAULT 30, p_zone_short text DEFAULT NULL::text, p_spawn_id integer DEFAULT NULL::integer\)/i);
  });

  it('keeps SECURITY DEFINER, the pinned search_path and the guild guard', () => {
    expect(MIG).toMatch(/language plpgsql security definer set search_path to 'public'/i);
    expect(MIG).toMatch(/if public\.app_guild_id\(\) is not null and p_guild_id is distinct from public\.app_guild_id\(\) then raise exception 'guild mismatch'; end if;/);
  });

  it('keeps the live dedup rules (lock, window, confirmed-kill splitter, gap split)', () => {
    expect(MIG).toMatch(/pg_advisory_xact_lock\(hashtextextended\(p_guild_id \|\| ':' \|\| p_npc_id::text, 0\)\)/);
    expect(MIG).toMatch(/started_at between p_started_at - \(p_window_min \|\| ' minutes'\)::interval and p_started_at \+ \(p_window_min \|\| ' minutes'\)::interval/);
    expect(MIG).toMatch(/v_dmg >= 0\.9 \* v_hp and v_ended is not null and p_started_at > v_start \+ make_interval\(secs => greatest\(v_dur, 60\) \+ 120\)/);
    expect(MIG).toMatch(/v_gap interval := interval '15 minutes'/);
    expect(MIG).toMatch(/p_started_at > v_match_end \+ v_gap or p_started_at \+ make_interval\(secs => greatest\(coalesce\(p_duration, 0\), 60\)\) \+ v_gap < v_start/);
  });

  it('candidates need an unknown or equal spawn id, so a null on either side matches as before', () => {
    expect(MIG).toMatch(/and \(p_spawn_id is null or spawn_id is null or spawn_id = p_spawn_id\) and \(p_spawn_id is null or \(/);
  });

  it('prefers a row with the SAME spawn over a nearer unknown one (Lashing)', () => {
    // `is not distinct from`: with `=` a null spawn_id sorts FIRST under DESC and the unknown row wins (seen in PGlite).
    expect(MIG).toMatch(/order by \(p_spawn_id is not null and spawn_id is not distinct from p_spawn_id\) desc, abs\(extract\(epoch from \(started_at - p_started_at\)\)\) limit 1;/);
  });

  it('treats an id outside 1..65535 as unknown inside the function too', () => {
    expect(MIG).toMatch(/if p_spawn_id is not null and \(p_spawn_id < 1 or p_spawn_id > 65535\) then p_spawn_id := null; end if;/);
  });

  it('reads the boss HP before the candidate SELECT, which the splitter filter in it needs', () => {
    expect(MIG).toMatch(/select hp into v_hp from eqemu_npc_types where id = p_npc_id; select id, started_at, coalesce\(duration_sec, 0\)/);
  });

  it('a spawn upload ranks only rows the splitters would accept, so a rejected same-spawn row cannot hide the right one', () => {
    expect(MIG).toMatch(/and \(p_spawn_id is null or \( not \(v_hp is not null and v_hp > 0 and coalesce\(total_damage, 0\) >= 0\.9 \* v_hp and ended_at is not null/);
    expect(MIG).toMatch(/and not \(p_started_at > greatest\(started_at \+ make_interval\(secs => greatest\(coalesce\(duration_sec, 0\), 60\)\), coalesce\(ended_at, started_at\)\) \+ v_gap or p_started_at \+ make_interval\(secs => greatest\(coalesce\(p_duration, 0\), 60\)\) \+ v_gap < started_at\)/);
  });

  it('never stamps an unknown row with a later upload\'s spawn (Flame + Lashing); new rows carry the id', () => {
    expect(MIG).not.toMatch(/update encounters set spawn_id/);
    expect(MIG).toMatch(/insert into encounters \(guild_id, npc_id, started_at, duration_sec, zone_short, spawn_id\) values \(p_guild_id, p_npc_id, p_started_at, p_duration, v_zone, p_spawn_id\)/);
  });

  it('restates the grants of the old function: service_role and guild_scoped only', () => {
    const sig = 'public\\.find_or_create_encounter\\(text, integer, timestamp with time zone, integer, integer, text, integer\\)';
    expect(MIG).toMatch(new RegExp(`revoke all on function ${sig} from public, anon, authenticated;`));
    expect(MIG).toMatch(new RegExp(`grant execute on function ${sig} to service_role, guild_scoped;`));
  });
});
