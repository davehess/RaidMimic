// The Raid Mimic party relay, as /live "Watch a raid" talks to it. Same URL the agent uses
// (PARTY_RELAY_URL in packages/wolfpack-logsync/index.js); the protocol is apps/raidmimic-relay/index.js.

export const RELAY_URL = 'wss://raidmimic-relay-production.up.railway.app/v1/party';
export const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const CODE_RE = /^[2-9A-HJKMNP-Z]{6}$/;

// "abc 234" → null, " ab3k7m " → "AB3K7M".
export function normalizeCode(v: unknown): string | null {
  const s = String(v ?? '').trim().toUpperCase();
  return CODE_RE.test(s) ? s : null;
}

export const FATAL_CODES = ['no_party', 'party_ended'];   // no reconnect after these

export function errorText(code: string): string {
  switch (code) {
    case 'no_party': return 'No party with that code.';
    case 'busy': return 'That party is full of watchers. Try later.';
    case 'party_ended': return 'The party ended.';
    default: return "Couldn't connect.";
  }
}

// A close without an error frame still says why through its code.
export function codeFromClose(closeCode: number): string | null {
  if (closeCode === 4404) return 'no_party';
  if (closeCode === 1013) return 'busy';
  return null;
}
