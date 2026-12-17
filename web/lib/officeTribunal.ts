// The Tribunal verdicts shown on /office ("Pack office"). There is NO data store for these: the six trials
// (CLAUDE.md "the Tribunal", DECISIONS §680) are run by reviewer sessions and their rulings live in pull
// requests. So this file is the store, edited by hand by the session that ships a change. Add an entry
// when a change has stood before the judges; never add one for a trial that was not run (use 'n' for a
// trial that had nothing to judge, '?' for one still to run). Do not invent verdicts.
//
// Per trial, a list of verdicts IN ORDER: 'p' passed, 'g' guilty (held until answered), 'n' not needed,
// '?' not yet run. A guilty followed by a pass means: found, fixed, tried again.
// No member or character names in here (public repo); boss names are plain game labels.

export const TRIALS = ['Execution', 'Flame', 'Lashing', 'Stoning', 'Torture', 'Hanging'] as const;

export type Verdict = 'p' | 'g' | 'n' | '?';

export type TribunalCase = {
  title: string;
  /** A big feature walks in as a champion and fights a bigger boss. */
  big: boolean;
  boss: string;
  /** One verdict list per trial, in the order of TRIALS. */
  verdicts: [Verdict[], Verdict[], Verdict[], Verdict[], Verdict[], Verdict[]];
  /** 'ship' = fights the boss; 'held' = waits outside the court. */
  end: 'ship' | 'held';
  why: string;
};

// Snapshot of 2026-12-17, typed in from the three rulings of that night.
export const TRIBUNAL_CASES: TribunalCase[] = [
  {
    title: 'Relay 1.4.0',
    big: true,
    boss: 'The Rathe Council',
    verdicts: [['p'], ['p'], ['g', 'g', 'p'], ['n'], ['n'], ['n']],
    end: 'ship',
    why: 'Lashing found two holes (a future time stamp, guests pushing out a member). Both fixed, then passed.',
  },
  {
    title: 'Bank: all 30 bags',
    big: false,
    boss: 'a Rathe Councilman',
    verdicts: [['p'], ['p'], ['n'], ['n'], ['n'], ['n']],
    end: 'ship',
    why: 'A web fix to main: Execution and Flame only. Both not guilty.',
  },
  {
    title: 'Councilman split (bot + database)',
    big: true,
    boss: 'The Rathe Council',
    verdicts: [['g', '?'], ['g', 'p'], ['g', 'g', 'g', 'p'], ['p'], ['g', 'p'], ['g', 'p']],
    end: 'held',
    why: 'A database change, so all six trials. Lashing convicted three times before it passed; Execution\'s last finding is fixed and waits for its re-trial.',
  },
];
