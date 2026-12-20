// test/encounter-clocks.test.js — the data-driven scripted encounter clock (first entry: Acrylia's Ring of Fire).
//
// Server script: acrylia/encounters/RingOfFire.lua (SecretsOTheP/quests at b8ce996). First wave 70-80 s after the start, then the gap
// alternates 90-100 s / 70-80 s starting long; waves 10, 20, 30... are a single boss. Runs the agent's REAL functions (sliced from
// the source) and the overlay's REAL encounterClockHtml. The start and end lines are the guild trigger's own text taken as plain
// log lines (an assumption: no live capture of the start emote exists yet).
//
// Run: npx vitest run test/encounter-clocks.test.js

import { describe, it, expect, beforeEach } from 'vitest';
import path from 'node:path';
import { readSource, sliceBlock, evalBlock, AGENT_INDEX, ROOT } from './_source-slice.js';

const agentSrc = readSource(AGENT_INDEX);
const deathBlock = sliceBlock(agentSrc, 'const _DEATH_SLAIN_BY_RX', '  return null;\n}\n');
const encBlock = sliceBlock(agentSrc, 'const ENCOUNTER_CLOCKS = [', '// ── end encounter clocks');
const make = () => new Function(deathBlock + '\n' + encBlock + '\nreturn { note: _encNoteLine, snap: _encounterClocksSnapshot, win: _encWaveWindow, state: _encState, entry: ENCOUNTER_CLOCKS[0] };')();

let T;
beforeEach(() => { T = make(); });

const WHO = 'Aldenmar';
const t0 = Date.UTC(2026, 11, 17, 20, 30, 0);
const say = (text, now = t0) => T.note(`[Thu Dec 17 20:30:00 2026] ${text}`, WHO, now);
const START = 'A grimling emotes, "Brave fools, you step into the grimling\'s ring of fire!"';
const END = 'The warder shouts, \'The sacred ring of fire has been cleansed of trespassers.\'';
const slain = (mob, now = t0) => say(`${mob} has been slain by Brackwyn!`, now);
const snap = (now = t0) => { const s = T.snap(WHO, now); return s ? s[0] : null; };
const sec = (n) => n * 1000;

describe('wave windows (RingOfFire.lua:54, 108-119)', () => {
  it('wave 1 is 70-80 s, wave 2 adds a long gap, wave 3 a short one', () => {
    expect(T.win(T.entry, 1)).toEqual([sec(70), sec(80)]);
    expect(T.win(T.entry, 2)).toEqual([sec(160), sec(180)]);
    expect(T.win(T.entry, 3)).toEqual([sec(230), sec(260)]);
  });
  it('wave 10 is 800-900 s and wave 20 is 1600-1800 s', () => {
    expect(T.win(T.entry, 10)).toEqual([sec(800), sec(900)]);
    expect(T.win(T.entry, 20)).toEqual([sec(1600), sec(1800)]);
  });
  it('a fixed clock (wavesAtS) fits the same function', () => {
    expect(T.win({ wavesAtS: [0, 180, [290, 310]] }, 3)).toEqual([sec(290), sec(310)]);
    expect(T.win({ wavesAtS: [0, 180] }, 3)).toBeNull();
    expect(T.win({ id: 'timer' }, 1)).toBeNull();
  });
});

describe('a run', () => {
  it('is null before the start line', () => { expect(snap()).toBeNull(); });

  it('start, waves advance with the clock, end line, over, then gone after 2 minutes', () => {
    say(START);
    expect(snap(t0 + sec(10))).toMatchObject({ id: 'ring_of_fire', state: 'running', wave: 0, next_wave: 1, next_min_at: t0 + sec(70), next_max_at: t0 + sec(80), next_special_wave: 10 });
    expect(snap(t0 + sec(81)).wave).toBe(1);
    expect(snap(t0 + sec(181))).toMatchObject({ wave: 2, next_wave: 3, next_min_at: t0 + sec(230) });
    expect(snap(t0 + sec(299)).wave).toBe(3);
    say(END, t0 + sec(300));
    expect(snap(t0 + sec(300))).toMatchObject({ state: 'over', wave: 3 });
    expect(snap(t0 + sec(300) + sec(100))).not.toBeNull();
    expect(snap(t0 + sec(300) + sec(130))).toBeNull();
  });

  it('a second start line while running does not reset it', () => {
    say(START);
    say(START, t0 + sec(200));
    expect(snap(t0 + sec(201))).toMatchObject({ started_at: t0, wave: 2 });
  });

  it('a new start after the end begins a fresh run', () => {
    say(START);
    say(END, t0 + sec(100));
    say(START, t0 + sec(110));
    expect(snap(t0 + sec(111))).toMatchObject({ state: 'running', started_at: t0 + sec(110), kills: 0 });
  });

  it('a run with no end line is dropped after the max time', () => {
    say(START);
    expect(snap(t0 + 3 * 3600e3 - 1)).not.toBeNull();
    expect(snap(t0 + 3 * 3600e3 + 1)).toBeNull();
  });

  it('keeps one clock per character', () => {
    say(START);
    expect(T.snap('Corvale', t0)).toBeNull();
  });
});

describe('kills and the boss resync', () => {
  it('counts trash, minibosses and bosses, not other mobs; kills only count while running', () => {
    slain('a possessed corpse');
    say(START);
    slain('a possessed corpse'); slain('a possessed priest'); slain('A Possessed Battlelord'); slain('a rat');
    expect(snap(t0 + sec(5))).toMatchObject({ kills: 3, specials_down: 0 });
    slain('A Possessed Warlord', t0 + sec(850));
    expect(snap(t0 + sec(851))).toMatchObject({ kills: 4, specials_down: 1 });
  });

  it('a boss seen at an estimated wave 9 resyncs to wave 10 (forward only)', () => {
    say(START);
    expect(snap(t0 + sec(850)).wave).toBe(9);
    say('You have slain A Possessed Underking!', t0 + sec(850));
    expect(snap(t0 + sec(850))).toMatchObject({ wave: 10, next_special_wave: 20 });
  });

  it('a boss merely named in a combat line resyncs too, and a late sighting never moves it back', () => {
    say(START);
    say('A Possessed Warmonger hits Aldenmar for 300 points of damage.', t0 + sec(700));
    expect(snap(t0 + sec(700)).wave).toBe(10);
    // the same fight, five minutes later: still the same boss
    say('A Possessed Warmonger hits Aldenmar for 300 points of damage.', t0 + sec(1000));
    expect(snap(t0 + sec(1000)).wave).toBeGreaterThanOrEqual(10);
    expect(snap(t0 + sec(1000)).wave).toBeLessThan(20);
  });

  it('a raider naming the boss in chat is not a sighting', () => {
    say(START);
    say("Aldenmar tells the raid,  'A Possessed Warmonger up, everyone on it'", t0 + sec(300));
    expect(snap(t0 + sec(300)).wave).toBe(3);
  });

  it('when the next wave is the boss wave the snapshot says so', () => {
    say(START);
    const s = snap(t0 + sec(850));
    expect(s).toMatchObject({ next_wave: 10, next_special_wave: 10, special_label: 'boss' });
  });
});

describe('Command Center row', () => {
  const cmd = readSource(path.join(ROOT, 'apps', 'mimic', 'command.html'));
  const escLine = sliceBlock(cmd, '  function esc(s){', '\n');
  const render = new Function(escLine + '\n' + sliceBlock(cmd, '  function encounterClockHtml(v, nowMs){', '\n  }') + '\nreturn encounterClockHtml;')();
  const plain = (h) => h.replace(/<[^>]+>/g, '');
  const now = 1_000_000_000;
  const base = { id: 'ring_of_fire', label: 'Ring of Fire', state: 'running', wave: 7, next_wave: 8, next_min_at: now + 42e3, next_max_at: now + 52e3,
    special_label: 'boss', next_special_wave: 10, next_special_min_at: now + 250e3, next_special_max_at: now + 280e3, kills: 18, specials_down: 0 };

  it('a normal row', () => {
    const h = render(base, now);
    expect(plain(h)).toBe('🔥 Ring of Fire · wave 7 · next 0:42-0:52 · boss (wave 10) 4:10-4:40 · 18 down');
    expect(h).not.toContain('crit');
  });
  it('flashes when the next wave is the boss wave', () => {
    const h = render({ ...base, wave: 9, next_wave: 10, next_special_wave: 10 }, now);
    expect(h).toContain('crit');
    expect(plain(h)).toBe('🔥 Ring of Fire · wave 9 · next 0:42-0:52 · boss next · 18 down');
  });
  it('the over row', () => {
    expect(plain(render({ ...base, state: 'over', wave: 12 }, now))).toBe('Ring of Fire over · reached wave 12');
  });
  it('escapes the label', () => {
    expect(render({ ...base, label: '<b>x</b>' }, now)).not.toContain('<b>x');
  });
});

// ── Plane of Time attempt clock (potimeb/223077.lua at SecretsOTheP/quests b4b932f) ──────────────────────────────────────────
describe('Plane of Time deadline clock', () => {
  const timeBlock = () => new Function(deathBlock + '\n' + encBlock + '\nreturn { note: _encNoteLine, snap: _encounterClocksSnapshot, state: _encState };')();
  const hr = 3600e3;
  const warn = (w) => `In the distance, an hourglass appears, the grains of sand falling methodically into place.  As quickly as the image was formed, it dissipates.  You have ${w} left.`;
  const extra = (w) => `As the path before you opens up in a swirl of mystical energy, the faded image of an hourglass appears. You have ${w}.`;
  const FAIL = 'An hourglass appears in the distance, the few remaining sands trickling down.  As the last grain falls, multicolored lights erupt from it, surrounding you in a brilliant flash.';
  let P;
  const tsay = (text, now = t0) => P.note(`[Thu Dec 17 20:30:00 2026] ${text}`, WHO, now);
  const tsnap = (now = t0) => { const s = P.snap(WHO, now); return s ? s.find((x) => x.id === 'potimeb') || null : null; };
  beforeEach(() => { P = timeBlock(); });

  it('is absent until an hourglass message', () => {
    tsay('You slash a rat for 10 points of damage.');
    expect(tsnap()).toBeNull();
  });
  it('a warning sets the deadline from now; the next warning corrects it', () => {
    tsay(warn('one hour'));
    expect(tsnap()).toMatchObject({ kind: 'deadline', state: 'running', phase: null, deadline_at: t0 + hr });
    tsay(warn('thirty minutes'), t0 + 31 * 60e3);
    expect(tsnap(t0 + 31 * 60e3).deadline_at).toBe(t0 + 61 * 60e3);
  });
  it('the extension emote adds its hours and commits the phase named by the clear speech', () => {
    tsay(warn('thirty minutes'));
    tsay("Solusek Ro says, 'This is absurd, why are we wasting our time and energy on this!?  Direct action is needed, now!'", t0 + 5e3);
    expect(tsnap(t0 + 5e3).phase).toBeNull();
    tsay(extra('one additional hour'), t0 + 40e3);
    expect(tsnap(t0 + 40e3)).toMatchObject({ phase: 2, deadline_at: t0 + 0.5 * hr + hr });
    tsay('A bright aura streaks through the sky.  The power of it sends a surge through your body that makes your hair stand on end.', t0 + 90e3);
    tsay(extra('an additional one hour and fifteen minutes'), t0 + 130e3);
    expect(tsnap(t0 + 130e3)).toMatchObject({ phase: 3, deadline_at: t0 + 0.5 * hr + hr + 1.25 * hr });
  });
  it('the saved-progress line names the phase', () => {
    tsay(warn('one hour'));
    tsay('Your guild has already cleared Phases 1 through 3 this cycle. Your saved progress opens the way to Phase 4.', t0 + 1e3);
    tsay(extra('two additional hours'), t0 + 2e3);
    expect(tsnap(t0 + 2e3).phase).toBe(4);
  });
  // 4.1.44: a checkpoint attempt prints nothing before these two lines, 45 s after the dial click, in the same second
  // (SetupPhaseOne :1362-1373 sets now + 3601 s; PhaseDialog :1268-1271 then PhaseStart :1222 add 1.25 h): 2:15:01 in all.
  it('a cold checkpoint start opens Phase 3 with 2:15:01 on the clock', () => {
    tsay('Your guild has already cleared Phases 1 through 2 this cycle. Your saved progress opens the way to Phase 3.');
    tsay(extra('an additional one hour and fifteen minutes'));
    expect(tsnap(t0)).toMatchObject({ state: 'running', phase: 3, deadline_at: t0 + 8101e3 });
    tsay(warn('two hours'), t0 + 902e3);   // 223077 re-arms its warning at the next whole hour left
    expect(tsnap(t0 + 902e3)).toMatchObject({ phase: 3, deadline_at: t0 + 902e3 + 2 * hr });
  });
  it('a saved-progress line starts a new attempt over a stale clock', () => {
    tsay(warn('one hour'));
    const first = P.state.get(WHO.toLowerCase() + '|potimeb').startedAt;
    tsay('Your guild has already cleared Phases 1 through 2 this cycle. Your saved progress opens the way to Phase 3.', t0 + 600e3);
    tsay(extra('an additional one hour and fifteen minutes'), t0 + 600e3);
    const st = P.state.get(WHO.toLowerCase() + '|potimeb');
    expect(st.startedAt).not.toBe(first);
    expect(tsnap(t0 + 600e3)).toMatchObject({ phase: 3, deadline_at: t0 + 600e3 + 8101e3 });
  });
  it('a late-phase renewal clears the deadline until the next warning', () => {
    tsay(warn('one hour'));
    tsay('The hourglass turns. Your progress against the gods remains.', t0 + hr);
    expect(tsnap(t0 + hr).deadline_at).toBeNull();
  });
  it('the fail emote ends it, then a new warning starts a fresh attempt', () => {
    tsay(warn('one hour'));
    tsay(FAIL, t0 + hr);
    expect(tsnap(t0 + hr)).toMatchObject({ state: 'over', deadline_at: null });
    expect(tsnap(t0 + hr + 130e3)).toBeNull();
    tsay(warn('one hour'), t0 + 2 * hr);
    expect(tsnap(t0 + 2 * hr)).toMatchObject({ state: 'running', deadline_at: t0 + 3 * hr });
  });
  it('the two-minute shutdown warning sets the deadline to two minutes (223077.lua:1018-1021)', () => {
    tsay(warn('three hours'));
    tsay('WARNING: Instance is shutting down in two minutes.  Players will be removed from the combat area.', t0 + 60e3);
    expect(tsnap(t0 + 60e3).deadline_at).toBe(t0 + 180e3);
  });
  it('a player pasting the lines into chat moves nothing', () => {
    tsay(`Brackwyn tells the raid,  '${warn('one hour')}'`);
    tsay(`You say, '${warn('two hours')}'`);
    tsay(`Corvale shouts, '${warn('two hours')}'`);
    expect(tsnap()).toBeNull();
    tsay(warn('one hour'));
    tsay(`Brackwyn tells the guild, '${FAIL}'`, t0 + 10e3);
    tsay(`Corvale says, 'Something is wrong.  I feel Tallon and Vallon's spirits have weakened.'`, t0 + 11e3);
    tsay(extra('one additional hour'), t0 + 12e3);
    expect(tsnap(t0 + 12e3)).toMatchObject({ state: 'running', phase: null, deadline_at: t0 + 2 * hr });
  });
  it('a god\'s scripted speech still counts (two-word speaker)', () => {
    tsay(warn('one hour'));
    tsay('Rallos Zek says, \'Something is wrong.  I feel Tallon and Vallon\'s spirits have weakened.\'', t0 + 10e3);
    tsay(extra('one additional hour'), t0 + 12e3);
    expect(tsnap(t0 + 12e3).phase).toBe(5);
  });
  it('the Command Center row draws it', () => {
    const cmd = readSource(path.join(ROOT, 'apps', 'mimic', 'command.html'));
    const escLine = sliceBlock(cmd, '  function esc(s){', '\n');
    const render = new Function(escLine + '\n' + sliceBlock(cmd, '  function encounterClockHtml(v, nowMs){', '\n  }') + '\nreturn encounterClockHtml;')();
    const plain = (h) => h.replace(/<[^>]+>/g, '');
    const now = 1_000_000_000;
    const v = { id: 'potimeb', label: 'Plane of Time', kind: 'deadline', state: 'running', phase: 3, deadline_at: now + 3725e3 };
    expect(plain(render(v, now))).toBe('⏳ Plane of Time · phase 3 · closes in 1:02:05');
    expect(render(v, now)).not.toContain('crit');
    expect(render({ ...v, deadline_at: now + 1500e3 }, now)).toContain('crit');
    expect(plain(render({ ...v, deadline_at: null, phase: null }, now))).toContain('next hourglass message');
    expect(plain(render({ ...v, state: 'over' }, now))).toBe('Plane of Time attempt over');
  });
});

describe('chat never moves the Ring of Fire clock (3.3.2 Lashing trial)', () => {
  it('a pasted start line starts nothing; a pasted end line ends nothing', () => {
    say(`Brackwyn tells the raid,  '${START}'`);
    expect(snap()).toBeNull();
    say(START);
    say(`Corvale tells the guild, '${END}'`, t0 + 5e3);
    expect(snap(t0 + 5e3).state).toBe('running');
  });
});
