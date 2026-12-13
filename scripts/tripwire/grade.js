#!/usr/bin/env node
// Mimic Tripwire grader: reads Tripwire's view file (mimic-tripwire-view-<date>.jsonl) and scores the model's hate
// against the server's own number for every player on every mob, using the last sample where both were present.
//   node scripts/tripwire/grade.js <view.jsonl> [--tolerance 0.05] [--names anon|real]
// Prints a summary that can be pasted anywhere: by default players are shown as P1, P2... (anon), mobs by name.
'use strict';
const fs = require('fs');

function parseArgs(argv) {
  const o = { file: null, tol: 0.05, names: 'anon' };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--tolerance') o.tol = Number(argv[++i]) || 0.05;
    else if (argv[i] === '--names') o.names = argv[++i] === 'real' ? 'real' : 'anon';
    else if (!o.file) o.file = argv[i];
  }
  return o;
}

// Returns { rows: [{ mob, name, model, server, bonus, diff, rel, ok, at }], summary } from the view file's lines.
function grade(lines, tol = 0.05) {
  const last = new Map();   // mob|name -> latest sample with both numbers
  for (const line of lines) {
    let j;
    try { j = JSON.parse(line); } catch { continue; }
    const mobs = j && j.view && Array.isArray(j.view.mobs) ? j.view.mobs : [];
    for (const m of mobs) {
      for (const e of m.entries || []) {
        if (e == null || e.server_hate == null || !Number.isFinite(Number(e.server_hate))) continue;
        last.set(`${m.mob}|${e.name}`, { mob: m.mob, name: e.name, model: Number(e.hate) || 0, server: Number(e.server_hate),
          bonus: Number(e.server_bonus) || 0, src: e.src, at: j.at });
      }
    }
  }
  const rows = [...last.values()].map(r => {
    const diff = r.model - r.server;
    const rel = r.server ? Math.abs(diff) / Math.abs(r.server) : (r.model ? 1 : 0);
    return { ...r, diff, rel, ok: rel <= tol || Math.abs(diff) <= 10 };
  }).sort((a, b) => b.rel - a.rel);
  const ok = rows.filter(r => r.ok).length;
  const missed = rows.filter(r => r.model === 0 && r.server > 0).length;
  return { rows, summary: { compared: rows.length, within: ok, missed, tolerance: tol } };
}

function main() {
  const o = parseArgs(process.argv.slice(2));
  if (!o.file) { console.error('usage: node scripts/tripwire/grade.js <mimic-tripwire-view-YYYY-MM-DD.jsonl> [--tolerance 0.05] [--names anon|real]'); process.exit(2); }
  const lines = fs.readFileSync(o.file, 'utf8').split('\n').filter(Boolean);
  const { rows, summary } = grade(lines, o.tol);
  const alias = new Map();
  const nm = n => o.names === 'real' ? n : (alias.get(n) || (alias.set(n, 'P' + (alias.size + 1)), alias.get(n)));
  console.log(`Mimic Tripwire grade: ${summary.within} of ${summary.compared} player-on-mob numbers within ${Math.round(summary.tolerance * 100)}% (or 10 hate) of the server; ${summary.missed} the model missed entirely.`);
  console.log('mob | player | model | server | +bonus | off by');
  for (const r of rows) {
    console.log(`${r.mob} | ${nm(r.name)} | ${Math.round(r.model)} | ${r.server} | ${r.bonus} | ${r.diff >= 0 ? '+' : ''}${Math.round(r.diff)} (${Math.round(r.rel * 100)}%)${r.ok ? '' : '  <<'}`);
  }
}

if (require.main === module) main();
module.exports = { grade, parseArgs };
