'use client';

// The "Zeal" section of the My log file tab: everything Zeal's /pipefile file carries, decoded, in this browser only.
// The one request this makes is a read of the PUBLIC mob catalog (zone number + target name) for the PQDI link, once per
// new target (web/lib/zealNpcLookup.ts). Values come from a file on the player's disk: they render as React text only.
//
// TODO tags: the target's /tag labels belong in the Target block. web/lib/eqLogLive.ts parses no /tag line and the Zeal
// file carries none, so there is no format to read yet. Add it here once the log reader parses tags by spawn id.

import { useEffect, useState } from 'react';
import {
  decodeSheet, decodeBuffs, decodeGems, decodeAas, decodeTarget, decodePet, rawRows, type Snapshot,
} from '@/lib/zealSnapshot';
import { avgRewriteMs, statsLine, type FileStats } from '@/lib/zealFileStats';
import { lookupNpcId, npcIdRange, pqdiUrlFor, type NpcRow } from '@/lib/zealNpcLookup';
import { supabaseBrowser } from '@/lib/supabase-browser';

const fmt = (n: number | null, d = 0) => (n == null ? '–' : n.toLocaleString('en-US', { maximumFractionDigits: d }));
const fmtSecs = (s: number | null) => {
  if (s == null) return '–';
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : m > 0 ? `${m}m ${s % 60}s` : `${s}s`;
};

async function readCatalog(zone: number, pattern: string): Promise<NpcRow[]> {
  const [lo, hi] = npcIdRange(zone);
  const { data, error } = await supabaseBrowser().from('eqemu_npc_types').select('id, name')
    .gte('id', lo).lte('id', hi).ilike('name', `%${pattern}%`).limit(50);
  if (error) throw error;
  return (data ?? []) as NpcRow[];
}

function Block({ title, children, className = '' }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-lg border border-border bg-panel p-4 ${className}`}>
      <h3 className="m-0 mb-2 text-sm font-medium text-text2">{title}</h3>
      {children}
    </section>
  );
}
const Row = ({ k, v }: { k: string; v: React.ReactNode }) => (
  <div className="flex justify-between gap-3 text-sm"><span className="text-text2">{k}</span><span className="truncate tabular-nums">{v}</span></div>
);

export default function ZealPanel({ snap, stats, now }: { snap: Snapshot; stats: FileStats | null; now: number }) {
  const sheet = decodeSheet(snap);
  const target = decodeTarget(snap);
  const buffs = decodeBuffs(snap);
  const gems = decodeGems(snap);
  const aas = decodeAas(snap);
  const pet = decodePet(snap);
  const raw = rawRows(snap);
  const [npcId, setNpcId] = useState<number | null>(null);

  const tName = target?.name ?? '', tZone = target?.zone ?? 0, tNpc = !!target?.isNpc;
  useEffect(() => {
    let live = true;
    setNpcId(null);
    if (!tName || !tNpc || tZone <= 0) return;
    lookupNpcId(tZone, tName, readCatalog).then(id => { if (live) setNpcId(id); }).catch(() => { /* no link */ });
    return () => { live = false; };
  }, [tName, tZone, tNpc]);
  const pqdi = pqdiUrlFor(npcId);

  const [copied, setCopied] = useState<'' | 'done' | 'failed'>('');
  async function copyStats() {
    if (!stats) return;
    try { await navigator.clipboard.writeText(statsLine(stats, Date.now(), snap.zeal)); setCopied('done'); }
    catch { setCopied('failed'); }
  }

  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <Block title="Character">
        <p className="m-0 mb-2 text-sm">
          <b className="text-[rgb(var(--wp-bone))]">{sheet.name}</b>{sheet.lastName ? ` ${sheet.lastName}` : ''}
          {sheet.title ? <span className="text-text2"> · {sheet.title}</span> : null}
          <span className="tabular-nums text-text2"> · {sheet.level ?? '–'} {sheet.className}{sheet.deity ? ` · ${sheet.deity}` : ''}</span>
        </p>
        <div className="mb-1 space-y-0.5">
          <Row k="HP" v={`${fmt(sheet.hp.cur)} / ${fmt(sheet.hp.max)}`} />
          {sheet.mana.max ? <Row k="Mana" v={`${fmt(sheet.mana.cur)} / ${fmt(sheet.mana.max)}`} /> : null}
        </div>
        <div className="grid grid-cols-2 gap-x-4 gap-y-0.5">
          <Row k="AC" v={fmt(sheet.ac)} />
          <Row k="ATK" v={fmt(sheet.atk)} />
          <Row k="Weight" v={`${fmt(sheet.weight.cur)} / ${fmt(sheet.weight.max)}`} />
          <Row k="XP" v={sheet.xpPct == null ? '–' : `${fmt(sheet.xpPct)}%`} />
          <Row k="AA XP" v={sheet.aaXpPct == null ? '–' : `${fmt(sheet.aaXpPct)}%`} />
          <Row k="AA banked" v={fmt(sheet.aaBanked)} />
          {sheet.stats.map(r => <Row key={r.label} k={r.label} v={fmt(r.value)} />)}
        </div>
        {sheet.resists.length ? (
          <p className="m-0 mt-2 text-sm"><span className="text-text2">Resists</span>{' '}
            <span className="tabular-nums">{sheet.resists.map(r => `${r.label} ${fmt(r.value)}`).join(' · ')}</span>
          </p>
        ) : null}
        {pet ? <p className="m-0 mt-2 text-sm"><span className="text-text2">Pet</span> {pet.name} <span className="tabular-nums text-text2">{pet.hpPct == null ? '' : `${Math.round(pet.hpPct)}%`}</span></p> : null}
      </Block>

      <Block title="Target">
        {target ? (
          <div className="space-y-0.5">
            <p className="m-0 mb-1 text-sm">
              <b>{target.name}</b>
              {pqdi ? <> <a href={pqdi} target="_blank" rel="noopener noreferrer" className="text-blue hover:underline">PQDI ↗</a></> : null}
            </p>
            <Row k="Spawn id" v={target.spawnId ?? '–'} />
            <Row k="Level · class" v={`${target.level ?? '–'}${target.className ? ` ${target.className}` : ''}`} />
            <Row k="Health" v={target.hpPct == null ? '–' : `${Math.round(target.hpPct)}%`} />
            <Row k="Distance" v={target.distance == null ? '–' : `${fmt(target.distance, 1)} units`} />
          </div>
        ) : <p className="m-0 text-sm text-text2">No target.</p>}
      </Block>

      <Block title={`Buffs (${buffs.length})`}>
        {buffs.length ? (
          <ul className="m-0 list-none space-y-0.5 p-0 text-sm">
            {buffs.map(b => (
              <li key={b.slot} className="flex justify-between gap-3">
                <span className="truncate">{b.name}</span><span className="shrink-0 tabular-nums text-text2">{fmtSecs(b.secs)}</span>
              </li>
            ))}
          </ul>
        ) : <p className="m-0 text-sm text-text2">None.</p>}
      </Block>

      <Block title="Spell gems">
        {gems.length ? (
          <ol className="m-0 list-none space-y-0.5 p-0 text-sm">
            {gems.map(g => (
              <li key={g.gem} className="flex justify-between gap-3">
                <span className="truncate"><span className="tabular-nums text-text2">{g.gem}</span> {g.spell}</span>
                <span className="shrink-0 tabular-nums text-gold">{g.recastPct == null ? '' : `${Math.round(g.recastPct)}%`}</span>
              </li>
            ))}
          </ol>
        ) : <p className="m-0 text-sm text-text2">No spells memorized.</p>}
      </Block>

      <details className="rounded-lg border border-border bg-panel p-4 lg:col-span-2">
        <summary className="cursor-pointer text-sm font-medium text-text2">AAs ({aas.length})</summary>
        {aas.length ? (
          <ul className="m-0 mt-2 grid list-none gap-x-4 gap-y-0.5 p-0 text-sm sm:grid-cols-2 lg:grid-cols-3">
            {aas.map(a => (
              <li key={`${a.id}-${a.name}`} className="flex justify-between gap-3">
                <span className="truncate">{a.name}</span><span className="shrink-0 tabular-nums text-text2">{a.rank ?? ''}</span>
              </li>
            ))}
          </ul>
        ) : <p className="m-0 mt-2 text-sm text-text2">Zeal sends the AA list when you open the window or zone.</p>}
      </details>

      <details className="rounded-lg border border-border bg-panel p-4 lg:col-span-2">
        <summary className="cursor-pointer text-sm font-medium text-text2">Raw ({raw.length})</summary>
        <ul className="m-0 mt-2 grid list-none gap-x-4 gap-y-0.5 p-0 text-sm sm:grid-cols-2">
          {raw.map(r => (
            <li key={r.key} className="flex justify-between gap-3">
              <span className="truncate text-text2">{r.key}</span><span className="truncate tabular-nums">{r.value}</span>
            </li>
          ))}
        </ul>
      </details>

      <details className="rounded-lg border border-border bg-panel p-4 lg:col-span-2">
        <summary className="cursor-pointer text-sm font-medium text-text2">File activity</summary>
        {stats ? (
          <div className="mt-2 space-y-0.5">
            <Row k="Reads" v={fmt(stats.reads)} />
            <Row k="Bytes read" v={fmt(stats.bytes)} />
            <Row k="Rewrites seen" v={fmt(stats.rewrites)} />
            <Row k="Missed (seq gap)" v={fmt(stats.gap)} />
            <Row k="Avg between rewrites" v={avgRewriteMs(stats) == null ? '–' : `${fmt(avgRewriteMs(stats))} ms`} />
            <Row k="File size" v={`${fmt(stats.size)} bytes`} />
            <Row k="Read time, last · max" v={`${fmt(stats.lastMs, 1)} · ${fmt(stats.maxMs, 1)} ms`} />
            <Row k="Watching for" v={fmtSecs(Math.max(0, Math.round((now - stats.startedAt) / 1000)))} />
            <button type="button" onClick={copyStats}
              className="mt-2 rounded-md border border-border bg-raised px-3 py-1.5 text-sm text-text hover:border-blue">
              Copy stats
            </button>
            {copied ? <span role="status" className="ml-2 text-sm text-text2">{copied === 'done' ? 'Copied.' : "Couldn't copy."}</span> : null}
          </div>
        ) : <p className="m-0 mt-2 text-sm text-text2">No reads yet.</p>}
      </details>
    </div>
  );
}
