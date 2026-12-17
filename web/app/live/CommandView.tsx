'use client';

// Command Center variant of the raid watch (?v=cc). Everything in the view is untrusted text from other clients:
// it is only ever rendered as React text. Each block hides itself when it has nothing to show.

import { pickCallouts, lowHealth, hpTone, threatBars, damageBars, activeTimers, clock, councilLines, councilHpTone, type CcView, type Cc } from '@/lib/raidCommand';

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

const CHIP = { red: 'text-red', green: 'text-green', plain: 'text-text2' } as const;

function CcBlocks({ cc, now }: { cc: Cc; now: number }) {
  const lines = cc.council ? councilLines(cc.council.rows, now) : [];
  const weakened = cc.council?.weaken_until && cc.council.weaken_until > now ? cc.council.weaken_until : null;
  const healers = [...cc.healers].sort((a, b) => a.mana - b.mana);
  const defs = cc.defensives.filter(d => d.until !== null && d.until > now);
  return (
    <>
      {cc.stale ? <div className="text-xs tabular-nums text-gold lg:col-span-2">data {Math.max(0, Math.round((now - cc.at) / 1000))} s old</div> : null}

      {cc.engaged ? (
        <section className="rounded-lg border border-border bg-panel p-4 lg:col-span-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="truncate text-xl font-semibold">{cc.engaged.name}</div>
            <div className="flex gap-3 text-sm tabular-nums">
              {cc.engaged.enrage ? <span className="font-semibold text-red">ENRAGED</span> : null}
              {cc.engaged.dt_at !== null && cc.engaged.dt_at > now ? <span>Death Touch in {clock(cc.engaged.dt_at - now)}</span> : null}
            </div>
          </div>
          {cc.engaged.hp !== null ? (
            <div className="mt-2 flex items-center gap-2">
              <Bar pct={Math.round(cc.engaged.hp)} label={`${cc.engaged.name} health`} tone={TONE[hpTone(cc.engaged.hp)]} />
              <span className="w-10 text-right text-sm tabular-nums text-text2">{Math.round(cc.engaged.hp)}%</span>
            </div>
          ) : null}
          {cc.mt ? (
            <div className="mt-2 flex items-center gap-2 text-sm">
              <span className="w-24 shrink-0 truncate">{cc.mt.name}</span>
              {cc.mt.hp !== null ? (
                <>
                  <Bar pct={Math.round(cc.mt.hp)} label={`${cc.mt.name} health`} tone={TONE[hpTone(cc.mt.hp)]} />
                  <span className="w-10 text-right tabular-nums text-text2">{Math.round(cc.mt.hp)}%</span>
                </>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}

      {cc.council ? (
        <Block title={`Rathe Council · ${cc.council.seen} of 12 seen · ${cc.council.down} down`} className="lg:col-span-2">
          {cc.council.warn ? <div className="mb-2 break-words text-sm text-gold">{cc.council.warn}</div> : null}
          {weakened ? <div className="mb-2 text-sm">Gintolaken weakened until {new Date(weakened).toLocaleString()}</div> : null}
          {lines.length > 0 ? (
            <ul className="m-0 list-none space-y-1.5 p-0 text-sm">
              {lines.map(l => (
                <li key={l.id} className={`flex flex-wrap items-center gap-x-2 gap-y-1 ${l.dead ? 'opacity-70' : ''}`}>
                  <span className="w-32 shrink-0 truncate">{l.label}</span>
                  {!l.dead && l.hp !== null ? (
                    <>
                      <Bar pct={Math.round(l.hp)} label={`${l.label} health`} tone={TONE[councilHpTone(l.hp)]} />
                      <span className="w-10 text-right tabular-nums text-text2">{Math.round(l.hp)}%</span>
                    </>
                  ) : null}
                  {l.chips.map((c, i) => <span key={i} className={`text-xs tabular-nums ${CHIP[c.tone]}`}>{c.text}</span>)}
                </li>
              ))}
            </ul>
          ) : null}
        </Block>
      ) : null}

      {healers.length > 0 ? (
        <Block title="Healers' mana">
          <ul className="m-0 list-none space-y-1 p-0 text-sm">
            {healers.map(h => (
              <li key={h.name} className="flex items-center gap-2">
                <span className="w-24 shrink-0 truncate">{h.name}</span>
                <Bar pct={Math.round(h.mana)} label={`${h.name} mana`} />
                <span className="w-10 text-right tabular-nums text-text2">{Math.round(h.mana)}%</span>
              </li>
            ))}
          </ul>
        </Block>
      ) : null}

      {defs.length > 0 ? (
        <Block title="Defensives">
          <ul className="m-0 list-none space-y-0.5 p-0 text-sm">
            {defs.map((d, i) => (
              <li key={`${d.name}-${i}`} className="flex justify-between gap-2">
                <span className="truncate">{d.name}<span className="text-text2"> · {d.what}</span></span>
                <span className="tabular-nums">{clock((d.until ?? now) - now)}</span>
              </li>
            ))}
          </ul>
        </Block>
      ) : null}

      {cc.rez.length > 0 ? (
        <Block title="Needs rez">
          <ul className="m-0 list-none space-y-0.5 p-0 text-sm">
            {cc.rez.map((r, i) => (
              <li key={`${r.name}-${i}`} className="flex justify-between gap-2">
                <span className="truncate">{r.name}</span>
                <span className="tabular-nums text-text2">dead {clock(now - r.at)}</span>
              </li>
            ))}
          </ul>
        </Block>
      ) : null}
    </>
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
      {view.cc ? <CcBlocks cc={view.cc} now={now} /> : null}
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
