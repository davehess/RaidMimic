// Extended Target freshness (the guild lead, 2026-12-11): "extended target health percentage is so far behind that when a
// mob was at 40 percent it showed at 49% ... when you swap targets you should be able to update extended targets locally
// and add to that list. put a bar at the bottom of each row that counts down 12 seconds (separated into server/mob ticks)".
//
// Four parts, all in the agent + overlay (no bot change):
//   1. target HP uploads on its own rule, not a 10-point signature bucket;
//   2. my own tabbed-to target gets a local row until the bot's row for it arrives;
//   3. the proxy cache is 2 s;
//   4. every row carries the tick anchors and the overlay draws a CSS-driven bar that is not rebuilt per poll.
// The functions are sliced from the real sources and run. Names are invented.
//
// Run: npx vitest run test/ext-target-freshness.test.js

import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { readSource, sliceBlock, evalBlock, stripJs, AGENT_INDEX, ROOT } from './_source-slice.js';

const src = readSource(AGENT_INDEX);
const agent = stripJs(src);

// ── 1. the upload rule ──────────────────────────────────────────────────────
const { _liveTargetHpDue, _liveTargetHpKey } = evalBlock(
  sliceBlock(src, 'const LIVE_TARGET_HP_MIN_MS', '  return moved >= LIVE_TARGET_HP_STEP;\n}'),
  ['_liveTargetHpDue', '_liveTargetHpKey'],
);
const T0 = 1_700_000_000_000;
const sent = (hp, over) => ({ key: 'id:4829', hp, at: T0, ...over });

describe('target HP upload rule', () => {
  it('keys by spawn id, else by lowercased name; no target is no key', () => {
    expect(_liveTargetHpKey({ target_name: 'A Cliff Golem', target_id: 4829 })).toBe('id:4829');
    expect(_liveTargetHpKey({ target_name: 'A Cliff Golem', target_id: 0 })).toBe('n:a cliff golem');
    expect(_liveTargetHpKey({ target_name: '', target_id: 5 })).toBeNull();
  });
  it('a 1-point move is not enough, a 2-point move is (after the throttle)', () => {
    expect(_liveTargetHpDue(sent(60), 'id:4829', 59, T0 + 3000)).toBe(false);
    expect(_liveTargetHpDue(sent(60), 'id:4829', 58, T0 + 3000)).toBe(true);
    expect(_liveTargetHpDue(sent(60), 'id:4829', 63, T0 + 3000)).toBe(true);   // a heal counts too
  });
  it('never twice inside 2 s, however far it moved', () => {
    expect(_liveTargetHpDue(sent(60), 'id:4829', 40, T0 + 1999)).toBe(false);
    expect(_liveTargetHpDue(sent(60), 'id:4829', 40, T0 + 2000)).toBe(true);
  });
  it('under 20% any change counts, still not inside 2 s', () => {
    expect(_liveTargetHpDue(sent(19), 'id:4829', 18, T0 + 2500)).toBe(true);
    expect(_liveTargetHpDue(sent(19), 'id:4829', 19, T0 + 2500)).toBe(false);
    expect(_liveTargetHpDue(sent(19), 'id:4829', 18, T0 + 1500)).toBe(false);
    expect(_liveTargetHpDue(sent(21), 'id:4829', 20, T0 + 2500)).toBe(false);   // 20 itself is not below 20: still the 2-point rule
    expect(_liveTargetHpDue(sent(21), 'id:4829', 19, T0 + 2500)).toBe(true);
  });
  it('a different target, no earlier send, or no HP is never decided here (the signature owns swaps)', () => {
    expect(_liveTargetHpDue(sent(60), 'id:9999', 30, T0 + 5000)).toBe(false);
    expect(_liveTargetHpDue(undefined, 'id:4829', 30, T0 + 5000)).toBe(false);
    expect(_liveTargetHpDue(sent(60), 'id:4829', null, T0 + 5000)).toBe(false);
    expect(_liveTargetHpDue(sent(60), null, 30, T0 + 5000)).toBe(false);
  });
});

describe('target HP upload wiring', () => {
  it('the flush sends on targetHpDue and records what it sent', () => {
    expect(agent).toContain('if (!sigChanged && !heartbeatDue && !targetMoved && !targetHpDue) continue;');
    expect(agent).toMatch(/_liveTargetHpSent\.set\(ch, \{ key: _liveTargetHpKey\(st\), hp: rec\.target_hp_pct, at: now \}\)/);
  });
  it('the 10-point bucket is gone from the signature', () => {
    expect(agent).not.toMatch(/targetHpBucket/);
  });
  it('a Zeal frame that makes the HP due asks for a flush itself, right after the self-target feed', () => {
    const feed = agent.slice(agent.indexOf('_zealState[character] = { ...st, updatedAt: Date.now() };'));
    expect(feed.slice(0, 6000)).toContain('_liveTargetHpQuickFlush(character, _zealState[character], Date.now());');
  });
  it('the quick flush checks the rule first and runs at most once a second', () => {
    const fn = sliceBlock(agent, 'function _liveTargetHpQuickFlush(', '\n}');
    expect(fn).toContain('_liveTargetHpDue(');
    expect(fn).toMatch(/now - _liveTargetHpFlushAt < 1000/);
  });
});

// ── 3. proxy cache ──────────────────────────────────────────────────────────
describe('proxy cache', () => {
  it('is 2 s by default and still overridable by env', () => {
    expect(agent).toContain('const EXT_TARGET_TTL_MS = parseInt(process.env.WP_EXT_TARGET_TTL_MS, 10) || 2000;');
  });
});

// ── 2 + 4a. local row, tick anchors ─────────────────────────────────────────
const NOW = T0 + 10_000;
const ticks = { servers: [], mobs: new Map() };
// The block closes over `ticks` (stand-ins for _serverTicksNow / _mobTickFor), passed in as a parameter.
const { _injectLocalTargetRow, _attachTickToExtRows } = new Function('ticks',
  'const _serverTicksNow = () => ticks.servers; const _mobTickFor = (n) => ticks.mobs.get(String(n).toLowerCase()) || null;\n'
  + sliceBlock(src, 'function _injectLocalTargetRow(', "  } catch { return rows; }\n}\n\n// Local and immediate")
  + '\nreturn { _injectLocalTargetRow, _attachTickToExtRows };')(ticks);

const me = (over) => ({ updatedAt: NOW - 300, target_name: 'a cliff golem', target_id: 4829, target_type: 1, ...over });
const botRow = (over) => ({ name: 'a cliff golem', kind: 'npc', spawn_id: 4829, hp_pct: 60, raiders: ['Corvale'], ...over });

describe('local row on a target swap', () => {
  it('no row for my target in the bot answer: one is injected at the top, marked local, with the gauge HP', () => {
    const out = _injectLocalTargetRow([botRow({ name: 'a stone golem', spawn_id: 5001 })], 'Aldenmar', me(), 41, NOW);
    expect(out.length).toBe(2);
    expect(out[0]).toMatchObject({ name: 'a cliff golem', kind: 'npc', spawn_id: 4829, id_proven: true, hp_pct: 41,
      hp_source: 'local_live', local: true, raiders: ['Aldenmar'], raider_count: 1 });
    expect(out[1].name).toBe('a stone golem');
  });
  it('works on an empty answer (no bot, or still loading)', () => {
    expect(_injectLocalTargetRow([], 'Aldenmar', me(), 41, NOW).length).toBe(1);
  });
  it('the bot row for the same spawn id arrives: nothing is added', () => {
    const rows = [botRow()];
    expect(_injectLocalTargetRow(rows, 'Aldenmar', me(), 41, NOW)).toBe(rows);
  });
  it('same name but another spawn id is a different mob: still injected', () => {
    const out = _injectLocalTargetRow([botRow({ spawn_id: 4830 })], 'Aldenmar', me(), 41, NOW);
    expect(out.length).toBe(2);
    expect(out[0].spawn_id).toBe(4829);
  });
  it('with no id on my side the name decides', () => {
    const noId = me({ target_id: 0 });
    const rows = [botRow({ spawn_id: null })];
    expect(_injectLocalTargetRow(rows, 'Aldenmar', noId, 41, NOW)).toBe(rows);
    expect(_injectLocalTargetRow([], 'Aldenmar', noId, 41, NOW)[0].spawn_id).toBeNull();
  });
  it('a bot row with no id and mine with one: matched by name (no duplicate)', () => {
    const rows = [botRow({ spawn_id: null })];
    expect(_injectLocalTargetRow(rows, 'Aldenmar', me(), 41, NOW)).toBe(rows);
  });
  it('a dead, player, corpse, stale or HP-less target adds nothing', () => {
    expect(_injectLocalTargetRow([], 'Aldenmar', me(), 0, NOW)).toEqual([]);
    expect(_injectLocalTargetRow([], 'Aldenmar', me(), null, NOW)).toEqual([]);
    expect(_injectLocalTargetRow([], 'Aldenmar', me({ target_type: 0 }), 50, NOW)).toEqual([]);
    expect(_injectLocalTargetRow([], 'Aldenmar', me({ target_name: "a cliff golem's corpse" }), 50, NOW)).toEqual([]);
    expect(_injectLocalTargetRow([], 'Aldenmar', me({ updatedAt: NOW - 90_000 }), 50, NOW)).toEqual([]);
  });
  it('is wired after the live-HP override, in the same guarded block', () => {
    const blk = sliceBlock(agent, 'outPayload = { ...outPayload, targets: _overrideExtLocalHp(', 'try { outPayload = _enrichExtTargetV2(');
    expect(blk).toContain('_injectLocalTargetRow(outPayload.targets, selfCharacter, selfSt, locHp, Date.now())');
  });
});

describe('tick anchors on rows', () => {
  it('every row gets my server tick; an NPC also gets its own tick when learned, else null', () => {
    ticks.servers = [{ character: 'Aldenmar', at: NOW + 2500 }, { character: 'Brackwyn', at: NOW + 900 }];
    ticks.mobs = new Map([['a cliff golem', { at: NOW + 4100 }]]);
    const out = _attachTickToExtRows([botRow(), botRow({ name: 'a stone golem', spawn_id: 5001 }), { name: 'Corvale', kind: 'player' }], 'aldenmar', NOW);
    expect(out.map(t => t.server_tick_at)).toEqual([NOW + 2500, NOW + 2500, NOW + 2500]);
    expect(out.map(t => t.mob_tick_at)).toEqual([NOW + 4100, null, null]);
  });
  it('no Zeal stream: server tick null, rows still returned', () => {
    ticks.servers = []; ticks.mobs = new Map();
    const out = _attachTickToExtRows([botRow()], 'aldenmar', NOW);
    expect(out[0]).toMatchObject({ server_tick_at: null, mob_tick_at: null });
  });
  it('both the raid/group answer and the Self answer carry them', () => {
    expect(agent).toContain('_attachTickToExtRows(outPayload.targets, selfCharacter, Date.now())');
    expect(agent).toContain('_attachTickToExtRows(_attachRingToExtRows(selfPayload.targets, selfCharacter, Date.now()), selfCharacter, Date.now())');
  });
});

// ── 4b. the overlay ─────────────────────────────────────────────────────────
const html = fs.readFileSync(path.join(ROOT, 'apps', 'mimic', 'extarget.html'), 'utf8');
const clean = stripJs(html);

describe('tick bar markup', () => {
  const { selfRowHtml, tickBarHtml } = evalBlock(
    sliceBlock(html, 'function esc(s){', '\n') + '\n'
      + sliceBlock(html, 'function hpTier(h){', '\n') + '\n'
      + sliceBlock(html, 'var EXT_CD_SHOW = 3;', "\n    return '<div class=\"cds\" data-wp-sect=\"timers\">' + h + '</div>';\n  }") + '\n'
      + sliceBlock(html, 'function selfKey(t){', '\n') + '\n'
      + sliceBlock(html, 'var TB_TICK = 6000, TB_CYCLE = 12000;', '\n') + '\n'
      + sliceBlock(html, 'function tickBarHtml(key, keepMs){', "</div>';\n  }") + '\n'
      + sliceBlock(html, 'function selfAgo(s){', '\n') + '\n'
      + sliceBlock(html, 'function selfRowHtml(t, keep){', "\n      +  '</div>';\n  }"),
    ['selfRowHtml', 'tickBarHtml'],
  );
  const row = { name: 'a cliff golem', spawn_id: 4829, hp_pct: 50, seen_secs: 1 };
  it('a TARGETED row has no bar; an untargeted one has it, and its HTML does not change with the anchors', () => {
    expect(selfRowHtml(row, 60)).not.toContain('tickbar');
    const a = selfRowHtml({ ...row, untargeted: true, keep_ms: 12000, untargeted_at: 1000, server_tick_at: 1000, mob_tick_at: 2000 }, 60);
    const b = selfRowHtml({ ...row, untargeted: true, keep_ms: 12000, untargeted_at: 77777, server_tick_at: 99999, mob_tick_at: null }, 60);
    expect(a).toContain('class="tickbar off" data-tbk="self:4829"');
    expect(a).toBe(b);
  });
  it('the bar carries one server mark and one mob mark per 6 s of the keep window (+1)', () => {
    const n = (h, c) => (h.match(new RegExp('class="' + c + '"', 'g')) || []).length;
    expect(n(tickBarHtml('k', 12000), 'tb-t')).toBe(3);
    expect(n(tickBarHtml('k', 120000), 'tb-t')).toBe(21);
    expect(n(tickBarHtml('k', 30000), 'tb-m')).toBe(6);
  });
  it('the full, mini and Self row builders add the bar only for an untargeted row', () => {
    const full = sliceBlock(clean, 'function rowHtml(t, suppressDeb){', "    +  '</div>';\n  }");
    const mini = sliceBlock(clean, 'function miniRowHtml(t){', "    +  '</div>';\n  }");
    expect(full).toContain('(t.untargeted ? tickBarHtml(key, t.keep_ms) : \'\')');
    expect(mini).toContain('(t.untargeted ? tickBarHtml(rowKey(t), t.keep_ms) : \'\')');
    expect(full).not.toMatch(/\+\s+tickBarHtml\(key/);
  });
  it('the bar drains once over the keep window by CSS; paintTicks touches only the bar and sets no timer', () => {
    expect(clean).toContain('animation:tbdrain var(--tb-dur,12s) linear forwards');
    expect(clean).toContain('@keyframes tbdrain');
    const paint = sliceBlock(clean, 'function paintTicks(root){', '\n  }\n');
    expect(paint).not.toMatch(/setInterval|setTimeout|requestAnimationFrame|innerHTML/);
    expect(paint).toContain("el.classList.toggle('near', row.near)");
  });
  it('a row with no countdown info stays an idle bar; unknown mob tick draws the server marks alone', () => {
    const paint = sliceBlock(clean, 'function paintTicks(root){', '\n  }\n');
    expect(paint).toContain("if (!row) { el.classList.add('off'); continue; }");
    expect(clean).toContain("if (anchor == null || off > keep) { list[i].style.display = 'none'; continue; }");
  });
  it('both renders paint after their row diff and feed the anchors first', () => {
    expect(clean).toContain('noteTicks(all, rowKey);');
    expect(clean).toContain('noteTicks(list, selfKey);');
    expect((clean.match(/paintTicks\(rowsEl\);/g) || []).length).toBe(2);
  });
  it('colours come from the overlay tokens', () => {
    const css = clean.slice(clean.indexOf('.tickbar{'), clean.indexOf('.row.untgt{'));
    expect(css).toContain('var(--wp-blue)');
    expect(css).toContain('var(--wp-orange)');
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  });
});
