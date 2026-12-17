// How many containers of a family (General / Bank / SharedBank) an uploaded inventory carries: the highest container
// number seen on its own row ("Bank27") or on a row inside it ("Bank27-Slot4"), never below `min`, never above 100 (a
// row's label is uploaded text). The bank page was capped at 24 and dropped Quarm's B25–B30 (the guild lead, 2026-12-17).
export function highestSlot(labels: Iterable<string>, prefix: string, min: number): number {
  const rx = new RegExp(`^${prefix}(\\d+)(?:-Slot\\d+)?$`);
  let hi = min;
  for (const label of labels) {
    const m = rx.exec(label);
    if (m) hi = Math.max(hi, Math.min(100, parseInt(m[1], 10)));
  }
  return hi;
}
