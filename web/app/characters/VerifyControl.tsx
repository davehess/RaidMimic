'use client';
import { useEffect, useState, useTransition } from 'react';
import { requestProofCode } from './actions';
import { proofSentence } from '@/lib/hubProofCode';

// "Verify": asks for a one-time code, shows it with its countdown and the exact sentence to say in raid chat (DECISIONS
// §721). A Mimic user whose own character is strongly owned sees the line and vouches; the badge appears on the next load.
function left(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export default function VerifyControl({ name }: { name: string }) {
  const [busy, start] = useTransition();
  const [got, setGot] = useState<{ code: string; endsAt: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!got) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [got]);

  function ask() {
    setError(null);
    start(async () => {
      const r = await requestProofCode(name);
      if (r.ok) { setNow(Date.now()); setGot({ code: r.code, endsAt: Date.parse(r.expiresAt) }); }
      else setError(r.error);
    });
  }

  const remaining = got ? got.endsAt - now : 0;
  return (
    <div className="mt-3 text-sm">
      {!got || remaining <= 0 ? (
        <>
          <button type="button" onClick={ask} disabled={busy}
            className="min-h-11 rounded border border-border px-3 text-text hover:border-blue focus-visible:ring-2 focus-visible:ring-blue disabled:opacity-50">
            {busy ? 'Making a code…' : got ? 'Get a new code' : 'Verify'}
          </button>
          {got && <span className="ml-2 text-xs text-dim">That code ran out.</span>}
        </>
      ) : (
        <div role="status" aria-live="polite" className="rounded border border-border bg-bg p-3">
          <p className="font-mono text-lg text-gold">{got.code} <span className="ml-2 text-xs text-dim">{left(remaining)} left</span></p>
          <p className="mt-1 text-text">{proofSentence(got.code, name)}</p>
        </div>
      )}
      {error && <p role="alert" className="mt-1 text-xs text-red">{error}</p>}
    </div>
  );
}

/** The badge a proven character carries. */
export function ProvenBadge() {
  return <span className="rounded border border-green/60 px-2 text-xs text-green">proven</span>;
}
