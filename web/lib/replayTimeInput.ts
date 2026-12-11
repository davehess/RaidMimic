// Typed time for the replay board: "8:45 pm", "20:45:10", "9:05" -> the moment in the window that reads that
// on an Eastern Time clock. Pure, so the cross-midnight and am/pm rules are tested without a browser.

export type EtTimeResult = { t: number } | { error: 'garbage' | 'outside' };

const ET = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', hourCycle: 'h23',
  year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
});

function etParts(ms: number) {
  const o: Record<string, number> = {};
  for (const p of ET.formatToParts(ms)) if (p.type !== 'literal') o[p.type] = Number(p.value);
  return o;
}

// Epoch ms of a wall-clock time on a calendar day in ET (the day is y-m-d; d may overflow into a neighbour).
function etWall(y: number, m: number, d: number, h: number, mi: number, s: number): number {
  const guess = Date.UTC(y, m - 1, d, h, mi, s);
  const g = etParts(guess);
  const asUtc = Date.UTC(g.year, g.month - 1, g.day, g.hour, g.minute, g.second);
  return guess - (asUtc - guess);
}

/** `start` inclusive, `end` exclusive (ms). Returns the first matching moment inside the window. */
export function parseEtTime(input: string, start: number, end: number): EtTimeResult {
  const m = /^\s*(\d{1,2})(?::(\d{2}))?(?::(\d{2}))?\s*([ap])?\.?(?:m\.?)?\s*$/i.exec(input);
  if (!m || (m[2] === undefined && !m[4])) return { error: 'garbage' };
  const h = Number(m[1]), mi = m[2] ? Number(m[2]) : 0, s = m[3] ? Number(m[3]) : 0;
  const suffix = m[4]?.toLowerCase();
  if (mi > 59 || s > 59) return { error: 'garbage' };
  let hours: number[];
  if (suffix) {
    if (h < 1 || h > 12) return { error: 'garbage' };
    hours = [(h % 12) + (suffix === 'p' ? 12 : 0)];
  } else if (h > 23) {
    return { error: 'garbage' };
  } else if (h >= 1 && h <= 12) {
    hours = [h % 12, (h % 12) + 12];   // no am/pm given: either reading, whichever falls in the window
  } else {
    hours = [h];
  }
  const a = etParts(start), b = etParts(end);
  const first = Date.UTC(a.year, a.month - 1, a.day);
  const last = Date.UTC(b.year, b.month - 1, b.day);
  const hits: number[] = [];
  for (let day = first; day <= last; day += 86_400_000) {
    const dt = new Date(day);
    for (const hh of hours) {
      const t = etWall(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate(), hh, mi, s);
      if (t >= start && t < end) hits.push(t);
    }
  }
  if (!hits.length) return { error: 'outside' };
  return { t: Math.min(...hits) };
}
