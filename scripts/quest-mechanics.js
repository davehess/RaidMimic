// scripts/quest-mechanics.js — boss tricks that exist only in the server's quest scripts, found by reading a
// per-NPC script as text (nothing is executed). Used by scripts/quest-scripted-extract.js, which writes the
// result into data/quest-scripted.json as `mechanics`; Mob Info shows each one on the target.
//
// Conservative on purpose: a pattern is emitted only when every part of it is literal in the script, and a
// script that does something similar in a shape these regexes do not recognise is skipped, not guessed at.
//   hate_drop   `math.random() < p` inside a repeating timer, then `SetHate(target, ... hate * m ...)`
//               -> { type, pct: m*100, every_s: 1/p x the timer's period, script }
//               or, with no chance test, a timer that re-arms at `math.random(a, b)` ms (2026-12-15): every_s = mean of a..b
//   hate_wipe   `WipeHateList()` directly under ONE coordinate test (`if ( e.self:GetX() < -137 )`)
//               -> { type, axis, op, value, script }
//   reset_heal  event_combat's leave branch: `GMMove` home + `SetHP(GetHP() + floor(GetMaxHP() * m))`
//               -> { type, pct: m*100, below_hp_pct?, script }  (below_hp_pct: the `ratio < N` half of the gate)
//   hate_drop may also carry `removes: true` (the script calls `RemoveFromHateList(target)`, so `pct` is absent) and
//   `near: { npc, npc_id, within, pct_to }` (within `within` units of that npc the hate is set to `pct_to` instead of removed).
// Every entry's `script` is `<zone>/<file>.lua:<line>` of the call that does it.
// detectEncounterMechanics (bottom) reads <zone>/encounters/*.lua, where one handler serves a LIST of npc ids.

// Blank out comments but keep every newline, so line numbers stay true.
function stripLua(src) {
  let s = src.replace(/--\[(=*)\[[\s\S]*?\]\1\]/g, m => m.replace(/[^\n]/g, ' '));
  let res = '';
  for (const line of s.split('\n')) {
    let inS = null, cut = -1;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (inS) { if (c === '\\') i++; else if (c === inS) inS = null; }
      else if (c === '"' || c === "'") inS = c;
      else if (c === '-' && line[i + 1] === '-') { cut = i; break; }
    }
    res += (cut < 0 ? line : line.slice(0, cut)) + '\n';
  }
  return res.slice(0, -1);
}

const num = (t) => { const v = Number(String(t).trim()); return Number.isFinite(v) ? v : null; };
// "0.05", "1/45", "(1.0 / 45.0)" -> number, else null
function literalChance(expr) {
  const m = String(expr).trim().replace(/^\(\s*|\s*\)$/g, '').match(/^(\d*\.?\d+)(?:\s*\/\s*(\d*\.?\d+))?$/);
  if (!m) return null;
  const v = m[2] ? num(m[1]) / num(m[2]) : num(m[1]);
  return v > 0 && v < 1 ? v : null;
}
const roundPct = (v) => Math.round(v * 1e6) / 1e4;   // 0.01 -> 1, 0.3 -> 30, no float tails

// s: the script text (comments are stripped here); rel: '<zone>/<file>.lua' for the cite.
// range ({ from, to }, 0-based lines) limits the scan to one handler function (encounter scripts); backward looks
// then never leave it, and the timers' periods are still read from the whole file.
// `consts` (name -> { id, name }, from constantsWithNames) lets a `near` target resolve to an npc id and name.
function detectMechanics(src, rel, range, consts) {
  const lines = stripLua(src).split('\n');
  const text = lines.join('\n');
  const out = [];
  const at = (i) => rel + ':' + (i + 1);
  const lo = range ? range.from : 0;

  // The repeating timers the script starts, name -> period ms.
  const periods = new Map();
  for (const m of text.matchAll(/eq\.set_timer\(\s*"([^"]+)"\s*,\s*(\d+)\s*\)/g)) periods.set(m[1], Number(m[2]));
  // A timer that re-arms itself at a random period (`eq.set_timer("t", math.random(45000, 60000))`, the 2026-12-15 shape
  // of the Earth A / Earth B / Air hate drops): the branch has no chance test, it fires every time, so the period is
  // the mean of the range and the chance is 1. A fixed period above wins if the script also has one.
  const randomTimers = new Map();
  for (const m of text.matchAll(/eq\.set_timer\(\s*"([^"]+)"\s*,\s*math\.random\(\s*(\d+)\s*,\s*(\d+)\s*\)\s*\)/g)) {
    if (periods.has(m[1])) continue;
    periods.set(m[1], (Number(m[2]) + Number(m[3])) / 2);
    randomTimers.set(m[1], true);
  }

  lines.forEach((ln, i) => {
    if (range && (i < range.from || i > range.to)) return;

    // hate_drop, removing shape: `RemoveFromHateList(target)` under a literal chance in a timer branch. When an
    // `if <npc>:CalculateDistance(...) < N then SetHate(target, K) else RemoveFromHateList(target)` holds it, the
    // near-that-npc half is recorded too: { removes: true, near: { npc, npc_id, within, pct_to } }.
    if (/:RemoveFromHateList\(/.test(ln)) {
      let chance = null, timer = null;
      for (let j = i - 1; j >= lo && i - j <= 25; j--) {
        const r = lines[j].match(/math\.random\(\s*\)\s*<\s*(\([^)]*\)|[\d./]+)/);
        if (r && chance === null) chance = literalChance(r[1]);
        const t = lines[j].match(/e\.timer\s*==\s*"([^"]+)"/);
        if (t) { timer = t[1]; break; }
      }
      if (chance === null && timer && randomTimers.has(timer)) chance = 1;
      if (chance !== null && timer && periods.has(timer)) {
        const m = { type: 'hate_drop', removes: true, every_s: Math.round(periods.get(timer) / 1000 / chance) };
        for (let j = i - 1; j >= lo && i - j <= 12; j--) {
          const d = lines[j].match(/(\w+):CalculateDistance\(.*\)\s*<\s*(\d+(?:\.\d+)?)/);
          if (!d) continue;
          const between = lines.slice(j + 1, i);
          const set = between.map((b) => b.match(/:SetHate\(\s*\w+\s*,\s*(\d+)\s*\)/)).find(Boolean);
          const target = lines.slice(lo, j).join('\n').match(new RegExp('local\\s+' + d[1] + '\\s*=\\s*[\\w.:()]*GetNPCByNPCTypeID\\(\\s*([\\w]+)\\s*\\)'));
          const c = target && consts && consts.get(target[1]);
          if (set && c && between.some((b) => /^\s*else\s*$/.test(b))) {
            m.near = { npc: c.name, npc_id: c.id, within: Number(d[2]), pct_to: Number(set[1]) };
          }
          break;
        }
        out.push({ ...m, script: at(i) });
      }
    }

    // hate_drop: the SetHate line, a chance test above it, and the timer branch that holds both.
    const sh = ln.match(/:SetHate\(\s*[\w.]+\s*,\s*math\.max\(\s*1\s*,\s*math\.floor\(\s*hate\s*\*\s*(\d*\.?\d+)\s*\)\s*\)\s*\)/);
    if (sh) {
      let chance = null, timer = null;
      for (let j = i - 1; j >= lo && i - j <= 15; j--) {
        const r = lines[j].match(/math\.random\(\s*\)\s*<\s*(\([^)]*\)|[\d./]+)/);
        if (r && chance === null) chance = literalChance(r[1]);
        const t = lines[j].match(/e\.timer\s*==\s*"([^"]+)"/);
        if (t) { timer = t[1]; break; }
      }
      if (chance === null && timer && randomTimers.has(timer)) chance = 1;
      if (chance !== null && timer && periods.has(timer)) {
        out.push({ type: 'hate_drop', pct: roundPct(Number(sh[1])), every_s: Math.round(periods.get(timer) / 1000 / chance), script: at(i) });
      }
    }

    // hate_wipe: only when the `if` right above it is a single coordinate test.
    if (/:WipeHateList\(\s*\)/.test(ln)) {
      for (let j = i - 1; j >= lo && i - j <= 4; j--) {
        if (!/^\s*if\b/.test(lines[j])) continue;
        const tests = [...lines[j].matchAll(/:Get([XYZ])\(\)\s*([<>]=?)\s*(-?\d+(?:\.\d+)?)/g)];
        if (tests.length === 1 && !/\b(and|or)\b/.test(lines[j].replace(/^\s*if\s*\(/, ''))) {
          out.push({ type: 'hate_wipe', axis: tests[0][1].toLowerCase(), op: tests[0][2], value: Number(tests[0][3]), script: at(i) });
        }
        break;
      }
    }

    // reset_heal: the heal line, with the home warp just above it.
    const hp = ln.match(/:SetHP\(\s*[\w.:]*GetHP\(\)\s*\+\s*math\.floor\(\s*[\w.:]*GetMaxHP\(\)\s*\*\s*(\d*\.?\d+)\s*\)\s*\)/);
    if (hp) {
      let warp = false, below = null;
      for (let j = i - 1; j >= lo && i - j <= 3; j--) {
        if (/:GMMove\(/.test(lines[j])) warp = true;
        const g = lines[j].match(/\bratio\s*<\s*(\d+)\s+or\b/);
        if (g) below = Number(g[1]);
      }
      if (warp) out.push({ type: 'reset_heal', pct: roundPct(Number(hp[1])), ...(below !== null ? { below_hp_pct: below } : {}), script: at(i) });
    }
  });
  return out;
}

// ---- encounter scripts: <zone>/encounters/<File>.lua hand ONE handler to a LIST of npcs -----------------------------
// `eq.register_npc_event("Xegony", Event.timer, <ids>, Handler)` is the whole link between an npc and the code, so the
// mechanics are read from the handler's body and attached to every id it is registered for:
//   Event.timer  handlers -> hate_drop    Event.combat handlers -> reset_heal
// <ids> may be a number, a `local NAME_TYPE = 215005; -- Name_Here` constant, or `t[1]`/`t[2]` inside
// `for i, t in ipairs(ROWS) do` over a `local ROWS = { { A, B, x, y, z }, ... }` table (column k of every row).
// Anything else (an expression, an anonymous handler, a handler with no column-0 `end`) is skipped and returned in
// `skipped`, never guessed.
function constantsWithNames(src) {
  const map = new Map();
  for (const ln of src.split('\n')) {
    const m = ln.match(/^local\s+([A-Za-z_]\w*)\s*=\s*(\d+)\s*;?\s*(?:--\s*(.*))?$/);
    if (!m) continue;
    // The trailing comment names the npc only when it is one `Name_With_Underscores` token (`#` marks a unique).
    const c = (m[3] || '').trim().match(/^#?([A-Za-z][\w`'.-]*)$/);
    map.set(m[1], { id: Number(m[2]), name: c ? c[1].replace(/_/g, ' ').trim() : null });
  }
  return map;
}

const splitCells = (row) => row.split(',').map((c) => c.trim()).filter(Boolean);

function detectEncounterMechanics(src, rel) {
  const lines = stripLua(src).split('\n');
  const consts = constantsWithNames(src);
  const skipped = [];
  const skip = (i, why) => skipped.push({ script: rel + ':' + (i + 1), why });
  const resolve = (tok) => (/^\d+$/.test(tok) ? { id: Number(tok), name: null } : consts.get(tok) || null);

  // `local ROWS = {` ... `}` tables of `{ a, b, ... }` rows, name -> array of cell arrays
  const tables = new Map();
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].match(/^local\s+(\w+)\s*=\s*\{\s*$/);
    if (!t) continue;
    const rows = [];
    for (let j = i + 1; j < lines.length && !/^\}/.test(lines[j]); j++) {
      const r = lines[j].match(/^\s*\{([^{}]*)\}\s*,?\s*$/);
      if (r) rows.push(splitCells(r[1]));
    }
    tables.set(t[1], rows);
  }

  // Each handler once: its body range and what is in it.
  const bodies = new Map();
  const bodyOf = (name) => {
    if (bodies.has(name)) return bodies.get(name);
    const from = lines.findIndex((l) => new RegExp('^function\\s+' + name + '\\s*\\(').test(l));
    let to = -1;
    if (from >= 0) for (let j = from + 1; j < lines.length; j++) if (/^end\b/.test(lines[j])) { to = j; break; }
    const r = from >= 0 && to > from ? { from, to } : null;
    bodies.set(name, r);
    return r;
  };

  const byId = new Map();   // npc_id -> { npc_id, npc_name, mechanics }
  const attach = (id, mechs) => {
    if (!mechs.length) return;
    let row = byId.get(id.id);
    if (!row) { row = { npc_id: id.id, npc_name: id.name, mechanics: [] }; byId.set(id.id, row); }
    if (!row.npc_name && id.name) row.npc_name = id.name;
    for (const m of mechs) if (!row.mechanics.some((x) => x.type === m.type && x.script === m.script)) row.mechanics.push(m);
  };

  lines.forEach((ln, i) => {
    const m = ln.match(/\beq\.register_npc_event\(\s*"[^"]*"\s*,\s*Event\.(timer|combat)\s*,\s*([^,]+?)\s*,\s*(.+?)\s*\)\s*;?\s*$/);
    if (!m) return;
    const kind = m[1], idTok = m[2];
    const hm = m[3].match(/^(?:[\w.:]*\()*([A-Za-z_]\w*)\)*$/);   // Handler, or guard:wrap(Handler) / Safe(Handler)
    if (!hm || m[3] === 'function') return skip(i, 'handler is not a named function');
    const range = bodyOf(hm[1]);
    if (!range) return skip(i, 'handler ' + hm[1] + ' has no column-0 function/end');

    // A handler with nothing to find needs no ids; only a handler that HAS a mechanic can be skipped for its id shape.
    const mechs = detectMechanics(src, rel, range, consts)
      .filter((x) => (kind === 'timer' ? x.type === 'hate_drop' : x.type === 'reset_heal'));
    if (!mechs.length) return;

    let ids = [];
    const col = idTok.match(/^(\w+)\[(\d+)\]$/);
    if (col) {
      let tbl = null;   // the nearest `for _, t in ipairs(TABLE) do` above, on that loop variable
      for (let j = i - 1; j >= 0 && i - j <= 12 && !tbl; j--) {
        const f = lines[j].match(/^\s*for\s+\w+\s*,\s*(\w+)\s+in\s+ipairs\(\s*(\w+)\s*\)\s+do\b/);
        if (f && f[1] === col[1]) tbl = f[2];
      }
      const rows = tbl && tables.get(tbl);
      if (!rows || !rows.length) return skip(i, 'table ' + idTok + ' not found');
      for (const r of rows) { const c = resolve(r[Number(col[2]) - 1] || ''); if (c) ids.push(c); else return skip(i, 'table cell not a constant'); }
    } else {
      const c = resolve(idTok);
      if (!c) return skip(i, 'id ' + idTok + ' is not a number or a local constant');
      ids = [c];
    }

    for (const id of ids) attach(id, mechs);
  });

  return { rows: [...byId.values()], skipped };
}

module.exports = { detectMechanics, detectEncounterMechanics, stripLua };
