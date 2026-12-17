'use client';

// Command Center variant of the raid watch (?v=cc). Everything in the view is untrusted text from other clients:
// it is only ever rendered as React text. Each block hides itself when it has nothing to show.

import { pickCallouts, lowHealth, hpTone, threatBars, damageBars, activeTimers, type CcView } from '@/lib/raidCommand';

const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
const left = (ms: number) => {
  const s = Math.ceil(ms / 1000);
  return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s}s`;
};
const TONE = { red: 'bg-red', gold: 'bg-gold', green: 'bg-green' } as const;

function Bar({ pct, label, tone = 'bg-blue' }: { pct: number; label: string; tone?: string }) {
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}
      className="h-2 flex-1 overflow-hidden rounded-full bg-raised">
      <div className={`h-full rounded-full ${tone}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

function Block({ title, children, className = '' }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-lg border border-border bg-panel p-4 ${className}`}>
      <h3 className="m-0 mb-2 text-xs font-normal uppercase tracking-wide text-text2">{title}</h3>
      {children}
    </section>
  );
}

export default function CommandView({ view, now }: { view: CcView; now: number }) {
  const { latest, older } = pickCallouts(view.fires, now);
  const threat = threatBars(view.players);
  const hp = lowHealth(view.roster);
  const timers = activeTimers(view.timers, now);
  const dmg = damageBars(view.players);

  return (
    <div className="grid gap-4 text-text lg:grid-cols-2" data-variant="cc">
      <section className="rounded-lg border border-border bg-panel p-4 lg:col-span-2">
        <div className="truncate text-2xl font-semibold">{view.target ?? 'No target'}</div>
        {view.casting ? <div className="mt-1 truncate text-sm text-orange">Casting {view.casting}</div> : null}
        <div className="mt-2 flex flex-wrap gap-x-3 text-xs tabular-nums text-text2">
          <span>{view.members} in party</span>
          <span>{view.viewers} watching</span>
          {view.stale ? <span className="text-gold">stale</span> : null}
        </div>
      </section>

      {latest || older.length > 0 ? (
        <Block title="Callouts" className="lg:col-span-2">
          {latest ? (
            <div className="rounded-md border border-red p-3">
              <div className="break-words text-xl font-semibold text-red">{latest.text}</div>
              <div className="text-xs tabular-nums text-text2">{latest.ageSec}s ago</div>
            </div>
          ) : null}
          {older.length > 0 ? (
            <ul className="m-0 mt-2 list-none space-y-0.5 p-0 text-sm" aria-label="Earlier callouts">
              {older.map((f, i) => (
                <li key={`${f.at}-${i}`} className="flex justify-between gap-2">
                  <span className="truncate">{f.text}</span>
                  <span className="tabular-nums text-text2">{Math.max(0, Math.round((now - f.at) / 1000))}s</span>
                </li>
              ))}
            </ul>
          ) : null}
        </Block>
      ) : null}

      {threat.length > 0 ? (
        <Block title="Threat">
          <ul className="m-0 list-none space-y-1 p-0 text-sm">
            {threat.map(t => (
              <li key={t.name} className="flex items-center gap-2">
                <span className="w-24 shrink-0 truncate">{t.name}</span>
                <Bar pct={t.pct} label={`${t.name} threat`} tone={t.on ? 'bg-orange' : 'bg-blue'} />
                <span className="w-12 text-right text-xs tabular-nums text-text2">{t.on ? 'on' : `${t.pct}%`}</span>
              </li>
            ))}
          </ul>
        </Block>
      ) : null}

      {hp.low.length > 0 || hp.full > 0 ? (
        <Block title="Raid health">
          {hp.low.length > 0 ? (
            <ul className="m-0 list-none space-y-1 p-0 text-sm" aria-label="Health">
              {hp.low.map(r => (
                <li key={r.name} className="flex items-center gap-2">
                  <span className="w-24 shrink-0 truncate">{r.name}</span>
                  <Bar pct={Math.round(r.hp)} label={`${r.name} health`} tone={TONE[hpTone(r.hp)]} />
                  <span className="w-10 text-right tabular-nums text-text2">{Math.round(r.hp)}%</span>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="mt-2 text-xs tabular-nums text-text2">
            {hp.more > 0 ? `+${hp.more} more` : ''}{hp.more > 0 && hp.full > 0 ? ' · ' : ''}{hp.full > 0 ? `${hp.full} at full health` : ''}
          </div>
        </Block>
      ) : null}

      {timers.length > 0 ? (
        <Block title="Timers on the boss">
          <ul className="m-0 list-none space-y-0.5 p-0 text-sm">
            {timers.map((t, i) => (
              <li key={`${t.spell}-${t.target}-${i}`} className={`flex justify-between gap-2 ${t.soon ? 'text-red' : ''}`}>
                <span className="truncate">{t.spell}{t.caster ? <span className="text-text2"> · {t.caster}</span> : null}</span>
                <span className="tabular-nums">{left(t.endsAt - now)} left</span>
              </li>
            ))}
          </ul>
        </Block>
      ) : null}

      {dmg.length > 0 ? (
        <Block title="Damage">
          <ul className="m-0 list-none space-y-1 p-0 text-sm">
            {dmg.map(p => (
              <li key={p.name} className="flex items-center gap-2">
                <span className="w-24 shrink-0 truncate">{p.name}</span>
                <Bar pct={p.pct} label={`${p.name} damage share`} />
                <span className="w-20 text-right text-xs tabular-nums text-text2">{fmt(p.dmg)}</span>
              </li>
            ))}
          </ul>
        </Block>
      ) : null}
    </div>
  );
}
