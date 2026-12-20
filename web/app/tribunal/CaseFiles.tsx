'use client';
// /tribunal?v=b and ?v=c: which trials were first found guilty, and what the fix and the pass looked like.
// Reads TRIBUNAL_CASES only; nothing is invented. Where the ruling did not split a finding into failed / fix / passed,
// the existing text is shown and the missing part says "not written down".
import { useState, type ReactNode } from 'react';
import { TRIALS, type TribunalCase, type Verdict } from '@/lib/officeTribunal';

const NONE = 'Not written down.';
const btn = 'min-h-[44px] rounded-md border text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent';

type Round = { k: number; v: Verdict; text: string[]; fix: string[]; after: string[]; loose: boolean };

/** One verdict of one trial, with what the ruling says about it. A guilty round with no round-tagged line gets the trial's
 *  untagged lines (the ruling listed the fixes without saying which round each answered), flagged `loose`. */
function roundOf(c: TribunalCase, ji: number, k: number): Round {
  const list = c.findings?.[ji] ?? [];
  const v = c.verdicts[ji][k];
  const own = list.filter(f => f.round === k);
  const loose = !own.length && v === 'g' && list.some(f => f.round === undefined);
  const src = loose ? list.filter(f => f.round === undefined) : own;
  return {
    k, v, loose,
    text: src.map(f => f.text),
    fix: src.flatMap(f => (f.fix ? [f.fix] : [])),
    after: src.flatMap(f => (f.after ? [f.after] : [])),
  };
}

/** The round that answered guilty round k: the next 'p' after it (or the next verdict if none passes). */
function passAfter(c: TribunalCase, ji: number, k: number): Round | null {
  const vs = c.verdicts[ji];
  const next = vs.findIndex((v, i) => i > k && v === 'p');
  return next < 0 ? null : roundOf(c, ji, next);
}

const failedTrials = (c: TribunalCase) => c.verdicts.map((vs, i) => (vs[0] === 'g' ? i : -1)).filter(i => i >= 0);

function Lines({ lines, empty = NONE }: { lines: string[]; empty?: string }) {
  if (!lines.length) return <p className="text-sm text-dim">{empty}</p>;
  return <ul className="space-y-1 text-sm text-text">{lines.map((t, i) => <li key={i}>{t}</li>)}</ul>;
}

function Part({ label, tone, children }: { label: string; tone: string; children: ReactNode }) {
  return (
    <section className="rounded-md border border-border bg-bg p-3">
      <h4 className={`text-xs font-semibold uppercase tracking-wider mb-1 ${tone}`}>{label}</h4>
      {children}
    </section>
  );
}

/** Failed / Fix / Passed for the guilty round `k` of trial `ji`. */
function Detail({ c, ji, k }: { c: TribunalCase; ji: number; k: number }) {
  const bad = roundOf(c, ji, k);
  const pass = passAfter(c, ji, k);
  const passLines = pass ? (pass.after.length ? pass.after : pass.text) : [];
  return (
    <div className="grid gap-2 md:grid-cols-3">
      <Part label="Failed" tone="text-red">
        <Lines lines={bad.text} empty="The finding was not written down." />
        {bad.loose && <p className="mt-1 text-xs text-dim">The ruling lists this trial&apos;s findings without saying which round each belongs to.</p>}
      </Part>
      <Part label="Fix" tone="text-gold">
        <Lines lines={bad.fix} empty={bad.text.some(t => /fixed/i.test(t)) ? 'Not written down apart from the finding: its text says what was fixed.' : NONE} />
      </Part>
      <Part label="Passed" tone="text-green">
        {pass
          ? <Lines lines={passLines} empty={`Round ${pass.k + 1} passed; what it showed is not written down.`} />
          : <p className="text-sm text-dim">No passing round yet.</p>}
      </Part>
    </div>
  );
}

const pill = (v: Verdict) => v === 'g' ? 'bg-red/20 text-red border-red/50' : v === 'p' ? 'bg-green/20 text-green border-green/50' : 'bg-panel text-dim border-border';
const word = (v: Verdict) => v === 'g' ? 'Guilty' : v === 'p' ? 'Passed' : v === 'n' ? 'Not needed' : 'Not run';

/** ?v=b: every case with a trial that began guilty; each such trial is a row; a click opens the three parts. */
function CaseList({ cases }: { cases: TribunalCase[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const rows = cases.map((c, ci) => ({ c, ci, trials: failedTrials(c) })).filter(r => r.trials.length);
  return (
    <div className="space-y-3">
      {rows.map(({ c, ci, trials }) => (
        <div key={ci} className="rounded-lg border border-border bg-panel p-3">
          <h3 className="text-base text-text">{c.title}</h3>
          <p className="text-xs text-dim mb-2">{c.release}</p>
          <div className="flex flex-wrap gap-2">
            {trials.map(ji => {
              const id = `${ci}-${ji}`, on = open === id, vs = c.verdicts[ji];
              return (
                <button key={id} type="button" aria-expanded={on} aria-controls={`cf-${id}`} onClick={() => setOpen(on ? null : id)}
                  className={`${btn} px-3 flex items-center gap-2 ${on ? 'border-accent bg-accent/10' : 'border-border bg-bg hover:border-accent'}`}>
                  <span className="text-sm text-text">{TRIALS[ji]}</span>
                  <span className="text-xs text-red tabular-nums">{vs.filter(v => v === 'g').length} guilty</span>
                  <span className="text-xs text-dim">then {vs[vs.length - 1] === 'p' ? 'passed' : word(vs[vs.length - 1]).toLowerCase()}</span>
                </button>
              );
            })}
          </div>
          {trials.map(ji => open === `${ci}-${ji}` && (
            <div key={ji} id={`cf-${ci}-${ji}`} className="mt-3 space-y-3">
              {c.verdicts[ji].map((v, k) => v === 'g' && (
                <div key={k}>
                  <p className="text-xs text-dim mb-1">{TRIALS[ji]}, round {k + 1}</p>
                  <Detail c={c} ji={ji} k={k} />
                </div>
              ))}
            </div>
          ))}
        </div>
      ))}
      {!rows.length && <p className="text-sm text-dim">No trial was found guilty on its first round.</p>}
    </div>
  );
}

/** ?v=c: per case, six trial columns of stacked rounds; a click shows that round. */
function Timeline({ cases }: { cases: TribunalCase[] }) {
  const [sel, setSel] = useState<{ ci: number; ji: number; k: number } | null>(null);
  return (
    <div className="space-y-3">
      {cases.map((c, ci) => {
        const here = sel && sel.ci === ci ? sel : null;
        const r = here ? roundOf(c, here.ji, here.k) : null;
        return (
          <div key={ci} className="rounded-lg border border-border bg-panel p-3">
            <h3 className="text-base text-text">{c.title}</h3>
            <p className="text-xs text-dim mb-2">{c.release}</p>
            <div className="grid grid-cols-3 gap-2 md:grid-cols-6">
              {TRIALS.map((t, ji) => (
                <div key={t} className="space-y-1">
                  <p className="text-xs text-dim">{t}</p>
                  {c.verdicts[ji].map((v, k) => {
                    const on = here?.ji === ji && here.k === k;
                    return (
                      <button key={k} type="button" aria-pressed={on} aria-label={`${t}, round ${k + 1}: ${word(v)}`}
                        onClick={() => setSel(on ? null : { ci, ji, k })}
                        className={`${btn} w-full px-2 text-center text-xs border ${pill(v)} ${on ? 'ring-2 ring-accent' : ''}`}>
                        {word(v)}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
            {here && r && (
              <div className="mt-3 space-y-2" aria-live="polite">
                <p className="text-xs text-dim">{TRIALS[here.ji]}, round {here.k + 1}: {word(r.v)}</p>
                {r.v === 'g'
                  ? <Detail c={c} ji={here.ji} k={here.k} />
                  : (
                    <Part label={word(r.v)} tone={r.v === 'p' ? 'text-green' : 'text-dim'}>
                      <Lines lines={r.after.length ? r.after : r.text} empty={r.v === 'n' ? (c.skipped ?? NONE) : NONE} />
                    </Part>
                  )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export default function CaseFiles({ cases, variant }: { cases: TribunalCase[]; variant: 'b' | 'c' }) {
  return (
    <section aria-label={variant === 'b' ? 'Case files' : 'Trial timeline'} className="space-y-2">
      <h2 className="text-lg text-gold">{variant === 'b' ? 'Case files: trials that began guilty' : 'Trial timeline'}</h2>
      {variant === 'b' ? <CaseList cases={cases} /> : <Timeline cases={cases} />}
    </section>
  );
}
