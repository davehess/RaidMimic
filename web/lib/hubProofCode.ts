// Claim proof, the web half (DECISIONS §721): a signed-in player asks for a short code to say once in chat on a character
// they hold. The bot's POST /api/agent/char-proof/start (utils/hubProof.js) does the same thing for an agent; both write
// hub_proof_codes with the same rules, so a code from either is vouched for the same way. The code is 'RM-' + 4 characters
// from the relay's alphabet (no 0 O 1 I L), good for 15 minutes, one active code per player and name, 5 asks an hour.
// The database work is handed in, so the rules are tested without one.
import { NAME_RX } from './hubImport';

export const PROOF_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';   // apps/raidmimic-relay/lib.js CODE_ALPHABET
export const PROOF_TTL_MS = 15 * 60_000;
export const PROOF_STARTS_PER_HOUR = 5;
const HOUR_MS = 3600_000;

// Web Crypto (also in Node 20), rejection-sampled so every character is equally likely. This file is imported by a client
// component for proofSentence, so it takes nothing from node:.
function randomBelow(n: number): number {
  const limit = 0x100000000 - (0x100000000 % n);
  const buf = new Uint32Array(1);
  do { globalThis.crypto.getRandomValues(buf); } while (buf[0] >= limit);
  return buf[0] % n;
}

export function makeProofCode(rand: (n: number) => number = randomBelow): string {
  let s = 'RM-';
  for (let i = 0; i < 4; i++) s += PROOF_ALPHABET[rand(PROOF_ALPHABET.length)];
  return s;
}

/** The sentence the player is told to say, exactly. */
export function proofSentence(code: string, name: string): string {
  return `Say ${code} in raid chat on ${name}. Only say a code you made yourself.`;
}

export type ProofDeps = {
  now: () => number;
  rand?: (n: number) => number;
  /** The proof of the player's own row for this name ('claimed' | 'proven' | 'contested'), null = not held, undefined = unreadable. */
  heldProof(lc: string): Promise<string | null | undefined>;
  /** Codes this player asked for since the time, null = unreadable. */
  recentCount(sinceIso: string): Promise<number | null>;
  /** Retire the player's unused code for the name; an error message or null. */
  retire(lc: string, nowIso: string): Promise<string | null>;
  /** Insert the new code; an error message or null. */
  insert(row: { code: string; name_lc: string; issued_at: string; expires_at: string }): Promise<string | null>;
};

export type ProofResult = { ok: true; code: string; expiresAt: string } | { ok: false; error: string };

export async function issueProofCode(rawName: string, deps: ProofDeps): Promise<ProofResult> {
  const name = String(rawName ?? '').trim();
  if (!NAME_RX.test(name)) return { ok: false, error: 'Not a character name.' };
  const lc = name.toLowerCase();
  const held = await deps.heldProof(lc);
  if (held === undefined) return { ok: false, error: 'Could not check that just now. Try again in a minute.' };
  if (held === null) return { ok: false, error: 'You do not hold that character.' };
  if (held === 'proven') return { ok: false, error: 'This character is already proven.' };

  const now = deps.now();
  const n = await deps.recentCount(new Date(now - HOUR_MS).toISOString());
  if (n === null) return { ok: false, error: 'Could not check that just now. Try again in a minute.' };
  if (n >= PROOF_STARTS_PER_HOUR) return { ok: false, error: 'You asked for a lot of codes in the last hour. Wait a while and try again.' };

  const issued = new Date(now).toISOString();
  const expiresAt = new Date(now + PROOF_TTL_MS).toISOString();
  // A second asker or a code collision loses the unique index: a few fresh codes, then give up.
  for (let attempt = 0; attempt < 3; attempt++) {
    if (await deps.retire(lc, issued)) break;
    const code = makeProofCode(deps.rand);
    if (!(await deps.insert({ code, name_lc: lc, issued_at: issued, expires_at: expiresAt }))) return { ok: true, code, expiresAt };
  }
  return { ok: false, error: 'Could not make a code just now. Try again in a minute.' };
}
