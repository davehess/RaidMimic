// The replay's side list: who is in the zone now, one raider per line (class dot, name, raid group right-aligned).
// A section of the replay's raider drawer (layout B, DECISIONS §693), under the picker. Pure rows come from lib/replaySide.ts.
'use client';
import { useMemo } from 'react';
import { canonicalClass, classColor } from '@/lib/spectator';
import { GLYPH_FAMILY, classGlyph } from '@/lib/raiderBadge';
import { isPicked } from '@/lib/replayFollow';
import { buildSide, groupTag, type SideMode, type SideRaider } from '@/lib/replaySide';

const tab = 'px-2 py-1 text-xs transition-colors ';

export default function SidePanel({ raiders, mode, onMode, picked, onPick }: {
  raiders: SideRaider[]; mode: SideMode; onMode: (m: SideMode) => void;
  picked: ReadonlySet<string>; onPick: (name: string) => void;
}) {
  const sections = useMemo(() => buildSide(raiders, mode), [raiders, mode]);
  return (
    <aside aria-label="Raiders in this zone" className="min-w-0 border-t border-border bg-panel">
      <div className="flex flex-col">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-2 py-1.5">
          <h2 className="text-xs font-semibold text-text">In zone ({raiders.length})</h2>
          <div className="flex overflow-hidden rounded border border-border" role="group" aria-label="Side list view">
            {(['list', 'groups'] as const).map(m => (
              <button key={m} type="button" aria-pressed={mode === m} onClick={() => onMode(m)}
                className={tab + (mode === m ? 'bg-accent text-white' : 'text-text hover:bg-raised')}>
                {m === 'list' ? 'List' : 'Groups'}
              </button>
            ))}
          </div>
        </div>
        <div className="max-h-64 min-h-0 flex-1 overflow-y-auto py-1">
          {sections.length === 0 && <p className="px-2 py-1 text-xs text-dim">Nobody is recorded in this zone.</p>}
          {sections.map(s => (
            <section key={s.label ?? 'all'}>
              {s.label && <h3 className="px-2 pb-0.5 pt-1.5 text-[11px] uppercase tracking-wider text-dim">{s.label}</h3>}
              <ul>
                {s.raiders.map(r => (
                  <li key={r.name}>
                    <button type="button" aria-pressed={isPicked(picked, r.name)} onClick={() => onPick(r.name)}
                      className={`flex w-full items-center gap-2 px-2 py-1 text-left text-xs hover:bg-raised ${isPicked(picked, r.name) ? 'bg-raised text-text' : 'text-text'}`}>
                      <span aria-hidden="true" title={canonicalClass(r.cls) ?? undefined} className="w-4 shrink-0 text-center text-base leading-none" style={{ color: classColor(r.cls), fontFamily: GLYPH_FAMILY }}>{classGlyph(r.cls)}</span>
                      <span className="min-w-0 flex-1 truncate">{r.name}</span>
                      <span className="shrink-0 tabular-nums text-dim" aria-label={groupTag(r.group) === '—' ? 'group not known' : `group ${r.group}`}>{groupTag(r.group)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </aside>
  );
}
