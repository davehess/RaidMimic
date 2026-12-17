// The detail panel for one worker (one feedback report), shared by the flat and isometric office scenes.
// Shows only what officeData.ts put on the worker: no report text ever reaches this page.
import type { OfficeWorker } from '@/lib/officeData';
import { DESKS, STATUS_LABEL } from './officeArt';

export default function WorkerDetail({ w }: { w: OfficeWorker }) {
  const desk = DESKS.find(d => d.id === w.desk);
  return (
    <>
      <h2 className="text-lg text-gold tabular-nums">{w.title}</h2>
      <p className="mt-2 text-sm">{STATUS_LABEL[w.st]}{desk ? <> · at <b>{desk.label}</b></> : null}</p>
      <p className="mt-2 text-sm text-dim">{w.detail}</p>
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
      <p className="mt-3 text-sm">
        <a className="text-accent underline" href={`/feedback/${w.id}`}>Open {w.id}</a>
        <span className="text-dim"> · its author and officers</span>
      </p>
    </>
  );
}
