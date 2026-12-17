// The detail panel for one worker: a feedback report, or a release running at a desk (a keeper).
// A report's own words appear only when the page put them on the worker, which it does only for a viewer allowed to open
// that report (an officer, or the person who filed it; the same rule as /feedback/FB-n). Everyone else sees the facts.
import type { OfficeWorker } from '@/lib/officeData';
import { DESKS, STATUS_LABEL } from './officeArt';

export default function WorkerDetail({ w }: { w: OfficeWorker }) {
  const desk = DESKS.find(d => d.id === w.desk);
  const release = w.kind === 'release';
  return (
    <>
      <h2 className="text-lg text-gold tabular-nums">{w.title}</h2>
      <p className="mt-2 text-sm">{release ? (w.desk === 'beta' ? 'on beta' : 'running now') : STATUS_LABEL[w.st]}{desk ? <> · at <b>{desk.label}</b></> : null}</p>
      <p className="mt-2 text-sm text-dim">{w.detail}</p>
      {w.text && (
        <blockquote className="mt-3 border-l-2 border-accent pl-3 text-sm text-text whitespace-pre-wrap break-words">{w.text}</blockquote>
      )}
      {w.facts.length > 0 && (
        <ul className="mt-3 space-y-1 text-sm tabular-nums">
          {w.facts.map(f => <li key={f}>{f}</li>)}
        </ul>
      )}
      {w.history.length > 0 && (
        <ol className="mt-3 space-y-2 border-l border-border pl-3 text-sm">
          {w.history.map((h, i) => (
            <li key={`${h.date}-${i}`}>
              <span className="tabular-nums text-dim">{h.date}</span> {h.label}
              {h.changed && <span className="block text-dim">{h.changed}</span>}
            </li>
          ))}
        </ol>
      )}
      {release ? (
        w.href && <p className="mt-3 text-sm"><a className="text-accent underline" href={w.href}>Open {w.title}</a></p>
      ) : (
        <p className="mt-3 text-sm">
          <a className="text-accent underline" href={`/feedback/${w.id}`}>Open {w.id}</a>
          <span className="text-dim">{w.text ? ' · replies and history' : ' · its author and officers'}</span>
        </p>
      )}
    </>
  );
}
