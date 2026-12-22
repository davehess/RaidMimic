// test/time-phase-countdown.test.js — Plane of Time: the countdown to the next phase after the gods' speech, and the timed-events upload.
//
// Server script: potimeb/223077.lua at SecretsOTheP/quests b4b932f. The speech is one line per 3 s (:1275); the phase opens on its last
// line (DIALOG_START_STOPS :79): 2 = 39 s, 3 = 30, 4 = 12, 5 = 18, 6 = 15 from the FIRST line. Runs the agent's REAL functions and the
// overlay's REAL encounterClockHtml. Run: npx vitest run test/time-phase-countdown.test.js

import { describe, it, expect, beforeEach } from 'vitest';
import path from 'node:path';
import { readSource, sliceBlock, AGENT_INDEX, ROOT } from './_source-slice.js';

const agentSrc = readSource(AGENT_INDEX);
const deathBlock = sliceBlock(agentSrc, 'const _DEATH_SLAIN_BY_RX', '  return null;\n}\n');
const encBlock = sliceBlock(agentSrc, 'const ENCOUNTER_CLOCKS = [', '// ── end encounter clocks');
const cmdSrc = readSource(path.join(ROOT, 'apps/mimic/command.html'));
const clockHtml = new Function('esc', sliceBlock(cmdSrc, '  function encounterClockHtml(v, nowMs){', '\n  // Tower of Solusek Ro braziers') + '\nreturn encounterClockHtml;')((x) => String(x));

let T, sent;
beforeEach(() => {
  sent = [];
  T = new Function(deathBlock + '\n' + encBlock + '\nreturn { note: _encNoteLine, snap: _encounterClocksSnapshot, state: _encState, entry: ENCOUNTER_CLOCKS.find(e => e.id === "potimeb"), setSink: (f) => { _timedEventsSink = f; } };')();
  T.setSink((character, ev) => sent.push({ character, ev }));
});

const WHO = 'Aldenmar';
const t0 = Date.UTC(2026, 11, 18, 1, 0, 0);
const say = (text, now = t0) => T.note(`[Thu Dec 17 20:00:00 2026] ${text}`, WHO, now);
const WARN = 'an hourglass appears, the grains of sand falling methodically into place. As quickly as the image was formed, it dissipates. You have two hours left.';
const ADD = 'the faded image of an hourglass appears. You have one additional hour.';
const SPEECH2 = "Solusek Ro says, 'This is absurd, why are we wasting our time and energy on this!?  Direct action is needed, now!'";
const snap = (now = t0) => { const s = T.snap(WHO, now); return s ? s.find(r => r.id === 'potimeb') : null; };

describe('speech lead table (223077.lua:79, :1275)', () => {
  it('has the five server values', () => {
    expect(T.entry.deadline.speechLeadS).toEqual({ 2: 39, 3: 30, 4: 12, 5: 18, 6: 15 });
  });
});

describe('phaseOpenAt', () => {
  it('is set on the first speech line and cleared by the hourglass line', () => {
    say(WARN);
    say(SPEECH2, t0 + 1000);
    const r = snap(t0 + 2000);
    expect(r.next_phase).toBe(2);
    expect(r.phase_open_at).toBe(t0 + 1000 + 39000);
    say(ADD, t0 + 40000);
    const r2 = snap(t0 + 41000);
    expect(r2.phase).toBe(2);
    expect(r2.next_phase).toBeNull();
    expect(r2.phase_open_at).toBeNull();
  });
  it('is dropped when more than 60 s past, and on fail', () => {
    say(WARN);
    say(SPEECH2, t0);
    expect(snap(t0 + 39000 + 59000).phase_open_at).not.toBeNull();
    expect(snap(t0 + 39000 + 61000).phase_open_at).toBeNull();
    say(SPEECH2, t0 + 100000);
    say('An hourglass appears in the distance, the few remaining sands trickling down.', t0 + 101000);
    expect(snap(t0 + 102000).phase_open_at).toBeNull();
  });
  it('a saved-progress line sets no countdown', () => {
    say(WARN);
    say('Your guild has already cleared Phases 1 through 2 this cycle. Your saved progress opens the way to Phase 3.', t0 + 500);
    expect(snap(t0 + 600).phase_open_at).toBeNull();
  });
});

describe('overlay text', () => {
  it('shows the opens-in countdown and flags the last 10 s', () => {
    const row = { kind: 'deadline', state: 'running', label: 'Plane of Time', phase: 1, deadline_at: t0 + 7200e3, next_phase: 2, phase_open_at: t0 + 39000 };
    expect(clockHtml(row, t0)).toContain('phase 2 opens in <span class="n">0:39</span>');
    expect(clockHtml(row, t0)).toContain('closes in');
    expect(clockHtml(row, t0)).not.toContain('<span class="crit">');
    expect(clockHtml(row, t0 + 30000)).toContain('<span class="crit">phase 2 opens in');
  });
});

describe('upload payloads', () => {
  it('sends phase_open on the speech and instance_clock on warn / add / shutdown / fail', () => {
    say(WARN);
    say(SPEECH2, t0 + 1000);
    say(ADD, t0 + 40000);
    say('WARNING: Instance is shutting down in two minutes.', t0 + 50000);
    say('An hourglass appears in the distance, the few remaining sands trickling down.', t0 + 60000);
    const evs = sent.map(s => s.ev);
    expect(sent.every(s => s.character === WHO)).toBe(true);
    expect(evs[0]).toEqual({ zone: 'potimeb', event: 'instance_clock', phase: null, seen_at: new Date(t0).toISOString(), ends_at: new Date(t0 + 7200e3).toISOString(), cite: '223077.lua:633-685' });
    expect(evs[1]).toEqual({ zone: 'potimeb', event: 'phase_open', phase: 2, seen_at: new Date(t0 + 1000).toISOString(), ends_at: new Date(t0 + 40000).toISOString(), cite: '223077.lua:1275' });
    expect(evs[2].event).toBe('instance_clock');
    expect(evs[2].phase).toBe(2);
    expect(evs[2].ends_at).toBe(new Date(t0 + 7200e3 + 3600e3).toISOString());
    expect(evs[3].ends_at).toBe(new Date(t0 + 50000 + 120e3).toISOString());
    expect(evs[4].event).toBe('instance_clock');
    expect(evs[4].ends_at).toBe(evs[4].seen_at);
    expect(evs).toHaveLength(5);
  });
});

describe('wiring', () => {
  it('posts timed_events to /timed-events through the queue', () => {
    expect(agentSrc).toMatch(/case 'timed_events':\s+return base \+ '\/timed-events';/);
    expect(agentSrc).toMatch(/enqueueUpload\('timed_events', \{ character, agent_version: AGENT_VERSION, events: \[ev\] \}\)/);
  });
});

// 2026-12-17: no hourglass line reached this client in Phase 1 (it was zoning at the thirty-minute warning), so the Phase 2 speech
// found no clock and was dropped, and the clock that started at `... one additional hour.` never knew its phase.
describe('a phase-clear speech with no clock running (finding: countdown left running)', () => {
  it('starts the clock with the phase pending and no deadline; the extension line commits the phase', () => {
    say(SPEECH2, t0);
    const st = T.state.get(WHO.toLowerCase() + '|potimeb');
    expect(st).toMatchObject({ state: 'running', deadlineAt: null, phase: null, pendingPhase: 2, phaseOpenAt: t0 + 39000 });
    say(ADD, t0 + 39000);
    expect(T.state.get(WHO.toLowerCase() + '|potimeb')).toMatchObject({ phase: 2, pendingPhase: null, deadlineAt: null });
    say(WARN.replace('two hours', 'one hour'), t0 + 6 * 60000);
    expect(T.state.get(WHO.toLowerCase() + '|potimeb')).toMatchObject({ phase: 2, deadlineAt: t0 + 6 * 60000 + 3600e3 });
  });
  it('a player quoting the speech starts nothing', () => {
    say("Brackwyn tells the raid, 'This is absurd, why are we wasting our time and energy on this!?'", t0);
    expect(T.state.get(WHO.toLowerCase() + '|potimeb')).toBeUndefined();
  });
});
