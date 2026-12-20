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
  /**
   * What each trial found, by trial index (TRIALS order), copied from the ruling (pull request, commit body). `round` is the
   * verdict it belongs to (an index into that trial's list) when the ruling says so; leave it out when the ruling lists the
   * fixes for a trial without saying which round each answered. Never fill a round in by guessing.
   */
  findings?: Partial<Record<number, { round?: number; text: string; fix?: string; after?: string }[]>>;
  // `fix` = what changed in answer to a guilty round, `after` = what the passing round showed. Both optional: most rulings
  // wrote them into `text` ("Fixed: ...") and were not split; /tribunal says "not written down" where they are missing.
  /** Why the trials marked 'n' had nothing to judge, in one line. */
  skipped?: string;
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
    // Ruling: the pull request for relay 1.4.0 (#133) and commits f402780c, 47fc0ea6.
    findings: {
      0: [{ round: 0, text: 'All 120 relay tests pass; the health check reports 1.4.0.' }],
      1: [{ round: 0, text: 'A 72-player raid was over the party cap of 64; the cap was raised to 96 before it passed.' }],
      2: [
        { round: 0, text: 'A sender stamping its updates 5 s in the future always looked newest and shut out every other sender. Fixed: the relay stamps the time it received them.' },
        { round: 1, text: 'A guest joining and leaving under 70 new names pushed out a quiet member’s record. Fixed: guests go first when the relay is full.' },
        { round: 2, text: 'The reviewer’s own attack, run again: the member’s record stays.' },
      ],
    },
    skipped: 'No Mimic or database change, and undoing it is a revert: Stoning, Torture and Hanging had nothing to judge.',
  },
  {
    title: 'Bank: all 30 bags',
    big: false,
    release: 'Web, 17 Dec',
    verdicts: [['p'], ['p'], ['n'], ['n'], ['n'], ['n']],
    end: 'ship',
    why: 'A web fix to main: Execution and Flame only. Both not guilty.',
    skipped: 'A fix to main that is not a Mimic cut or a database change: only Execution and Flame sit on it.',
  },
  {
    title: 'Councilman split (bot + database)',
    big: true,
    release: 'Bot 4.1.51',
    verdicts: [['g', 'p'], ['g', 'p'], ['g', 'g', 'g', 'p'], ['p'], ['g', 'p'], ['g', 'p']],
    end: 'ship',
    why: 'A database change, so all six trials. Lashing convicted three times before it passed; every finding was fixed and re-tried.',
    // Ruling: commit e2d7a686 and the migration 20261217070000_encounter_spawn_id.sql. They list the fixes by trial; which
    // round each fix answered was not written down, so no `round` here.
    findings: {
      0: [{ text: 'The first finding was not written down; it passed after the fixes below.' }],
      1: [
        { text: 'A row for the same spawn lost to a nearer unknown one, because blank ids sorted first. Fixed: blanks now compare as equal.' },
        { text: 'A later upload could stamp a guessed spawn onto an unknown fight for good. Fixed: unknown rows are never stamped.' },
        { text: 'A wipe’s row hid the row the re-pull belonged to. Fixed: only rows the kill splitter would accept are ranked.' },
        { text: 'A wrong spawn id could split or mislabel a fight card. Fixed: the split stays off until an officer turns it on for a boss.' },
      ],
      2: [
        { text: 'The three Flame findings above were Lashing’s too, with the same fixes.' },
        { text: 'Spawn ids outside 1 to 65535 were accepted. Fixed: the bot and the database ignore them.' },
        { text: 'A wrong spawn id could split or mislabel a fight card. Fixed: the officer switch per boss.' },
      ],
      3: [{ round: 0, text: 'Checked against the server’s scripts and our data: passed.' }],
      4: [{ text: 'The finding was not written down; the fix the record gives is the officer switch per boss.' }],
      5: [{ text: 'Deploying the bot and the database in the wrong order could drop uploads. Fixed: the bot retries without the spawn id, and the migration carries its own undo.' }],
    },
  },
  {
    title: 'Coirnav 25-minute clock (stable)',
    big: false,
    release: 'Agent 4.1.24',
    verdicts: [['p'], ['p'], ['n'], ['n'], ['n'], ['n']],
    end: 'ship',
    why: 'A one-line fix for every stable player before Sunday: Execution and Flame only, both not guilty.',
    // Ruling: commit 16c9b494.
    findings: {
      0: [{ round: 0, text: 'The full suite passes, and putting the old 15 minutes back fails three Coirnav tests.' }],
      1: [{ round: 0, text: 'The number only sets when the timer row ends; nothing runs more often in a raid.' }],
    },
    skipped: 'A fix to main that is not a Mimic cut or a database change: only Execution and Flame sit on it.',
  },
  {
    title: 'Patch notes of 15 Dec',
    big: false,
    release: 'Bot 4.1.52 · Web 2.2.83',
    verdicts: [['p'], ['p'], ['n'], ['n'], ['n'], ['n']],
    end: 'ship',
    why: 'Guide and bot wording for the server patch: Execution and Flame, both not guilty.',
    skipped: 'A fix to main that is not a Mimic cut or a database change: only Execution and Flame sit on it.',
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
  // Ruling of 2026-12-20: two independent reviewers on commit 170a077e (pull request #140); the Flame note was answered in 1b012dcc.
  {
    title: 'Engaged card and trial wall line (agent 4.1.47)',
    big: false,
    release: 'Mimic 3.3.3',
    verdicts: [['p'], ['p'], ['?'], ['?'], ['?'], ['?']],
    end: 'ship',
    why: 'Going to main tonight, so Execution and Flame sat on it: both not guilty. The other four run at the stable cut.',
    findings: {
      0: [{ round: 0, text: 'Tests, lint and the dashboard check pass; four of the reviewer’s own mutations were caught.',
        fix: 'One gap: reading your own target from Zeal had no test. Three tests were added.',
        after: 'The new tests catch both mutations they target.' }],
      1: [{ round: 0, text: 'Cost per poll is small, nothing can crash the poll, and Zeal-only kills still mark a trial done.',
        fix: 'Note: if the Zeal pipe dropped mid-fight, the card would keep a frozen health as live. Your own target now counts only while Zeal updated in the last 15 s.',
        after: 'A stale pipe gives no target; the test fails if the 15 s rule is removed.' }],
    },
  },
];
