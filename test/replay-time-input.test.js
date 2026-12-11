// test/replay-time-input.test.js — typed time on the replay board, and the fullscreen button's wiring.

import { describe, it, expect } from 'vitest';
import { parseEtTime } from '../web/lib/replayTimeInput.ts';
import { readSource, stripJs } from './_source-slice.js';

// 2026-12-10 23:00 ET to 2026-12-11 01:00 ET (EST, UTC-5): a window that crosses midnight.
const START = Date.parse('2026-12-11T04:00:00Z');
const END = Date.parse('2026-12-11T06:00:00Z');
const at = s => Date.parse(s);

describe('parseEtTime', () => {
  it('reads 12-hour times with am/pm', () => {
    expect(parseEtTime('11:30 pm', START, END)).toEqual({ t: at('2026-12-11T04:30:00Z') });
    expect(parseEtTime('11:30PM', START, END)).toEqual({ t: at('2026-12-11T04:30:00Z') });
    expect(parseEtTime('12:30 am', START, END)).toEqual({ t: at('2026-12-11T05:30:00Z') });
    expect(parseEtTime('12:30a', START, END)).toEqual({ t: at('2026-12-11T05:30:00Z') });
  });

  it('reads 24-hour times and seconds', () => {
    expect(parseEtTime('23:15', START, END)).toEqual({ t: at('2026-12-11T04:15:00Z') });
    expect(parseEtTime('00:05:10', START, END)).toEqual({ t: at('2026-12-11T05:05:10Z') });
  });

  it('picks the am/pm reading that falls inside the window when none is given', () => {
    expect(parseEtTime('11:30', START, END)).toEqual({ t: at('2026-12-11T04:30:00Z') });
    expect(parseEtTime('12:30', START, END)).toEqual({ t: at('2026-12-11T05:30:00Z') });
  });

  it('chooses the occurrence on the right side of midnight', () => {
    // 11:30 pm is the first evening, 12:30 am the next calendar day: one window, two dates.
    const a = parseEtTime('11:30 pm', START, END), b = parseEtTime('12:30 am', START, END);
    expect(b.t - a.t).toBe(60 * 60_000);
  });

  it('is outside when the time is not in the window', () => {
    expect(parseEtTime('9:00 pm', START, END)).toEqual({ error: 'outside' });
    expect(parseEtTime('1:00 am', START, END)).toEqual({ error: 'outside' });   // end is exclusive
    expect(parseEtTime('14:00', START, END)).toEqual({ error: 'outside' });
  });

  it('rejects garbage', () => {
    for (const s of ['', 'abc', '25:00', '8:75', '13 pm', '0 pm', '8', '8:30:99', '8:30 xm'])
      expect(parseEtTime(s, START, END), s).toEqual({ error: 'garbage' });
  });

  it('handles the daylight-saving offset', () => {
    // 2026-07-15 20:30 ET is EDT (UTC-4).
    const s = Date.parse('2026-07-16T00:00:00Z'), e = Date.parse('2026-07-16T04:00:00Z');
    expect(parseEtTime('8:45 pm', s, e)).toEqual({ t: Date.parse('2026-07-16T00:45:00Z') });
  });
});

describe('fullscreen explorer wiring', () => {
  const src = stripJs(readSource('web/app/spectator/replay/ReplayBoard.tsx'));
  it('has a labelled button that toggles fullscreen on the board container', () => {
    expect(src).toMatch(/aria-label="Fullscreen"/);
    expect(src).toMatch(/title="Fullscreen \(F\)"/);
    expect(src).toMatch(/onClick=\{toggleFs\}/);
    expect(src).toMatch(/boardRef\.current\?\.requestFullscreen/);
    expect(src).toMatch(/<div ref=\{boardRef\}/);
  });
  it('is hidden without the Fullscreen API and drops the height cap only while fullscreen', () => {
    expect(src).toMatch(/\{fsOk && \(\s*<button/);
    expect(src).toMatch(/fs \? 'flex-1' : 'h-\[70vh\] sm:h-\[calc\(100vh-16rem\)\]/);
  });
  it('ignores F while typing in a field', () => {
    expect(src).toMatch(/INPUT\|TEXTAREA\|SELECT/);
  });
});
