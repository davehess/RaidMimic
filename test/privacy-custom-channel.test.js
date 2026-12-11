// Custom channels never leave the machine (docs/PRIVACY.md). A channel name with a hyphen, and the player's own
// outgoing "You tell <Channel>:N" line, used to slip past the drop list (2026-12-11), which also let them into a
// feedback log excerpt. These run the real filters, not their source text.
import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
const agent = createRequire(import.meta.url)('../packages/wolfpack-logsync/index.js');

const TS = '[Thu Dec 11 10:53:54 2026] ';
const dropped = (line) => agent.DEFAULT_DROP_PATTERNS.some((rx) => rx.test(line));

describe('custom channel lines are dropped before anything else sees them', () => {
  const lines = [
    "Aldenmar tells Bcqc-heals:6, '666 - CH - Brackwyn - 78%'",
    "You tell Bcqc-heals:6, 'BBB - CH - Brackwyn'",
    "You tell General:3, 'anyone selling a bronze bar'",
    "Aldenmar tells General:3, 'hello'",
    "Aldenmar tells Some_chan2:4, 'x'",
    "Aldenmar tells Lfg:3, \"lfg\"",
    "You tell Ztwolfpacktag:4, 'tag 1234'",
  ];
  for (const l of lines) {
    it('drops: ' + l.slice(0, 40), () => {
      expect(dropped(TS + l)).toBe(true);
      expect(agent.shouldKeep(TS + l)).toBe(false);
      expect(agent._feedbackLineAllowed(TS + l)).toBe(false);
    });
  }

  it('still keeps combat and system lines', () => {
    for (const l of [
      'Aldenmar hits a skeleton for 120 points of damage.',
      'You have entered Plane of Tranquility.',
      'Brackwyn has been slain by Gintolaken!',
    ]) {
      expect(dropped(TS + l)).toBe(false);
      expect(agent._feedbackLineAllowed(TS + l)).toBe(true);
    }
  });
});
