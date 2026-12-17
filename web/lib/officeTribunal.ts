// The Tribunal verdicts shown on /office ("Pack office"). There is NO data store for these: the six trials
// (CLAUDE.md "the Tribunal", DECISIONS §680) are run by reviewer sessions and their rulings live in pull
// requests. So this file is the store, edited by hand by the session that ships a change. Add an entry
// when a change has stood before the judges; never add one for a trial that was not run (use 'n' for a
// trial that had nothing to judge, '?' for one still to run). Do not invent verdicts.
//
// Per trial, a list of verdicts IN ORDER: 'p' passed, 'g' guilty (held until answered), 'n' not needed,
// '?' not yet run. A guilty followed by a pass means: found, fixed, tried again.
// The boss is the RELEASE a change ships in: a change that passes waits in the beta queue, and when its release
// ships it fights that release's boss. Normal changes fight it together as a party (same `release`); a `big`
// change goes alone. No member or character names in here (public repo), and no names from the game.

export const TRIALS = ['Execution', 'Flame', 'Lashing', 'Stoning', 'Torture', 'Hanging'] as const;

export type Verdict = 'p' | 'g' | 'n' | '?';

export type TribunalCase = {
  title: string;
  /** A big change goes in as a champion and fights its release boss alone. */
  big: boolean;
  /** The release the change ships in, e.g. "Bot 4.1.51". It names the boss. */
  release: string;
  /** One verdict list per trial, in the order of TRIALS. */
  verdicts: [Verdict[], Verdict[], Verdict[], Verdict[], Verdict[], Verdict[]];
  /**
   * 'ship' = passed, waits in the beta queue for its release; 'held' = stays in the tribunal room;
   * 'queued' = a change on the beta channel whose six trials run at the stable cut (every verdict '?').
   */
  end: 'ship' | 'held' | 'queued';
  why: string;
};

/** Who fights the release boss with `c`: every normal change with the same release and end, only itself when big or held. */
export function partyOf(cases: TribunalCase[], c: TribunalCase): TribunalCase[] {
  if (c.big || c.end === 'held') return [c];
  return cases.filter(o => !o.big && o.end === c.end && o.release === c.release);
}

// Snapshot of 2026-12-17, typed in from the rulings of that night.
export const TRIBUNAL_CASES: TribunalCase[] = [
  {
    title: 'Relay 1.4.0',
    big: true,
    release: 'Relay 1.4.0',
    verdicts: [['p'], ['p'], ['g', 'g', 'p'], ['n'], ['n'], ['n']],
    end: 'ship',
    why: 'Lashing found two holes (a future time stamp, guests pushing out a member). Both fixed, then passed.',
  },
  {
    title: 'Bank: all 30 bags',
    big: false,
    release: 'Web, 17 Dec',
    verdicts: [['p'], ['p'], ['n'], ['n'], ['n'], ['n']],
    end: 'ship',
    why: 'A web fix to main: Execution and Flame only. Both not guilty.',
  },
  {
    title: 'Councilman split (bot + database)',
    big: true,
    release: 'Bot 4.1.51',
    verdicts: [['g', 'p'], ['g', 'p'], ['g', 'g', 'g', 'p'], ['p'], ['g', 'p'], ['g', 'p']],
    end: 'ship',
    why: 'A database change, so all six trials. Lashing convicted three times before it passed; every finding was fixed and re-tried.',
  },
  {
    title: 'Coirnav 25-minute clock (stable)',
    big: false,
    release: 'Agent 4.1.24',
    verdicts: [['p'], ['p'], ['n'], ['n'], ['n'], ['n']],
    end: 'ship',
    why: 'A one-line fix for every stable player before Sunday: Execution and Flame only, both not guilty.',
  },
  {
    title: 'Patch notes of 15 Dec',
    big: false,
    release: 'Bot 4.1.52 · Web 2.2.83',
    verdicts: [['p'], ['p'], ['n'], ['n'], ['n'], ['n']],
    end: 'ship',
    why: 'Guide and bot wording for the server patch: Execution and Flame, both not guilty.',
  },
  // The Mimic beta queue: on the beta channel, shipping in the next stable. Trials run at the stable cut, so nothing is judged yet.
  {
    title: 'Councilman spawn ids (agent 4.1.33)',
    big: false,
    release: 'Mimic 3.3.2',
    verdicts: [['?'], ['?'], ['?'], ['?'], ['?'], ['?']],
    end: 'queued',
    why: 'Mimic notes which councilman you fought, so each can get his own parse. Its six trials run at the stable cut.',
  },
  {
    title: 'Coirnav 25-minute clock (agent 4.1.34)',
    big: false,
    release: 'Mimic 3.3.2',
    verdicts: [['?'], ['?'], ['?'], ['?'], ['?'], ['?']],
    end: 'queued',
    why: 'The beta half of the Coirnav fix. Its six trials run at the stable cut.',
  },
  {
    title: 'Ring of Fire clock (agent 4.1.35)',
    big: false,
    release: 'Mimic 3.3.2',
    verdicts: [['?'], ['?'], ['?'], ['?'], ['?'], ['?']],
    end: 'queued',
    why: 'The first scripted encounter clock. Its six trials run at the stable cut.',
  },
];
