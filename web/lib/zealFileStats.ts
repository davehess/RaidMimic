// Counters for the "File activity" block on /live: what this page did to zeal_live_<Character>.json and what Zeal did to
// it. Pure: no DOM, no clock. The caller passes each read in; the component only displays the result.
// "seq" is Zeal's rewrite counter, "at" the time of the rewrite (ms). A gap is seq advances the page never saw.

export type FileStats = {
  startedAt: number;          // ms, first read in this page load
  reads: number;
  bytes: number;
  rewrites: number;           // distinct seq values seen
  gap: number;                // seq advances between two seen rewrites that the page missed
  firstSeq: number | null; lastSeq: number | null;
  firstAt: number | null; lastAt: number | null;
  size: number;               // last file size in bytes
  lastMs: number; maxMs: number;   // read time, last and worst
};
export type ReadNote = { bytes: number; ms: number; size: number; seq: number | null; at: number | null };

export const initStats = (nowMs: number): FileStats => ({
  startedAt: nowMs, reads: 0, bytes: 0, rewrites: 0, gap: 0, firstSeq: null, lastSeq: null,
  firstAt: null, lastAt: null, size: 0, lastMs: 0, maxMs: 0,
});

// seq/at are null when the read did not parse (half-written file): it still counts as a read.
export function noteRead(s: FileStats, r: ReadNote): FileStats {
  const n: FileStats = {
    ...s, reads: s.reads + 1, bytes: s.bytes + Math.max(0, r.bytes), size: r.size,
    lastMs: r.ms, maxMs: Math.max(s.maxMs, r.ms),
  };
  if (r.seq != null && r.seq !== s.lastSeq) {
    n.rewrites = s.rewrites + 1;
    if (s.lastSeq != null && r.seq > s.lastSeq) n.gap = s.gap + (r.seq - s.lastSeq - 1);
    n.firstSeq = s.firstSeq ?? r.seq;
    n.lastSeq = r.seq;
    if (r.at != null) { n.firstAt = s.firstAt ?? r.at; n.lastAt = r.at; }
  }
  return n;
}

// Average ms between rewrites, from the file's own "at" (not this page's clock). Null before two rewrites.
export function avgRewriteMs(s: FileStats): number | null {
  return s.rewrites >= 2 && s.firstAt != null && s.lastAt != null ? Math.round((s.lastAt - s.firstAt) / (s.rewrites - 1)) : null;
}

// One line of numbers for the clipboard.
export function statsLine(s: FileStats, endMs: number, zealVersion: string): string {
  return JSON.stringify({
    zeal: zealVersion,
    started: new Date(s.startedAt).toISOString(), ended: new Date(endMs).toISOString(),
    reads: s.reads, bytes_read: s.bytes, rewrites: s.rewrites, seq_gap: s.gap,
    avg_ms_between_rewrites: avgRewriteMs(s), file_bytes: s.size,
    read_ms_last: Math.round(s.lastMs * 10) / 10, read_ms_max: Math.round(s.maxMs * 10) / 10,
  });
}
