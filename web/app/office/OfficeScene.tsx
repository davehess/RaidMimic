'use client';
// The office floor: desks, workers with plumbobs, the release queue by the door and the GM doing rounds.
// Port of the Pack office prototype. The GM walk is an rAF loop that moves one <g> by ref (no React render
// per frame); `prefers-reduced-motion` parks the GM at the first worker with the bubble showing, and the
// plumbob bob is a CSS animation that the same media query turns off.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { OfficeParcel, OfficeWorker } from '@/lib/officeData';
import { ART, DESKS, SHIRTS, STATUS_LABEL } from './officeArt';

const BOB_CSS = `@media (prefers-reduced-motion: no-preference){.office-bob{animation:office-bob 1.6s ease-in-out infinite}}
@keyframes office-bob{50%{transform:translateY(-3px)}}`;

type Placed = OfficeWorker & { x: number; y: number; shirt: string };

export default function OfficeScene({ workers, parcels, board }: { workers: OfficeWorker[]; parcels: OfficeParcel[]; board: [string, string] }) {
  const placed = useMemo<Placed[]>(() => {
    const byDesk: Record<string, number[]> = {};
    workers.forEach((w, i) => (byDesk[w.desk] ||= []).push(i));
    return workers.map((w, i) => {
      const d = DESKS.find(m => m.id === w.desk)!;
      const list = byDesk[w.desk];
      return { ...w, x: d.x + (list.indexOf(i) - (list.length - 1) / 2) * 44, y: d.y + 70, shirt: SHIRTS[i % SHIRTS.length] };
    });
  }, [workers]);

  const [sel, setSel] = useState(-1);
  const selRef = useRef(-1);
  selRef.current = sel;
  const gmRef = useRef<SVGGElement>(null);
  const bubRef = useRef<SVGGElement>(null);
  const bubRect = useRef<SVGRectElement>(null);
  const bubText = useRef<SVGTextElement>(null);
  const targetRef = useRef(0);

  useEffect(() => {
    if (!placed.length) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let gx = 880, gy = 560, pause = 0, tour = 0, last = 0, raf = 0;
    targetRef.current = 0;
    const place = () => gmRef.current?.setAttribute('transform', `translate(${gx} ${gy})`);
    const show = (i: number) => {
      const a = placed[i], t = bubText.current, r = bubRect.current, b = bubRef.current;
      if (!a || !t || !r || !b) return;
      t.textContent = a.say;
      const w = Math.min(300, t.getComputedTextLength() + 24);
      r.setAttribute('width', String(w));
      b.setAttribute('transform', `translate(${Math.max(8, Math.min(1000 - w - 8, a.x - w / 2))} ${a.y - 86})`);
      b.setAttribute('opacity', '1');
    };
    if (reduce) {
      gx = placed[0].x + 34; gy = placed[0].y + 6; place(); show(0);
      return;
    }
    const step = (t: number) => {
      const dt = Math.min(50, t - (last || t)); last = t;
      const a = placed[targetRef.current];
      if (!a) return;
      const dx = a.x + 34 - gx, dy = a.y + 6 - gy, d = Math.hypot(dx, dy);
      if (pause > 0) {
        pause -= dt;
        if (pause <= 0) {
          bubRef.current?.setAttribute('opacity', '0');
          if (selRef.current < 0 || targetRef.current === selRef.current) { tour = (tour + 1) % placed.length; targetRef.current = tour; }
          setSel(-1);
        }
      } else if (d < 2) { pause = 2600; show(targetRef.current); }
      else { const v = Math.min(0.09 * dt, d); gx += dx / d * v; gy += dy / d * v; }
      place();
      raf = requestAnimationFrame(step);
    };
    place();
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [placed]);

  const pick = (i: number) => { setSel(i); targetRef.current = i; };
  const w = sel >= 0 ? placed[sel] : null;

  return (
    <>
      <style>{BOB_CSS}</style>
      <div className="rounded-xl overflow-hidden border border-border" style={{ background: ART.wall }}>
        <svg viewBox="0 0 1000 600" role="img" aria-label="Office scene with machines, workers, a release queue and a walking game master" className="block w-full h-auto" fontFamily="inherit">
          <rect width="1000" height="200" fill={ART.wall} />
          <rect y="200" width="1000" height="400" fill={ART.floor} />
          {Array.from({ length: 10 }, (_, i) => <rect key={i} y={200 + i * 40} width="1000" height="20" fill={ART.floor2} opacity=".35" />)}
          <rect y="192" width="1000" height="10" fill="rgba(0,0,0,.18)" />
          {/* chalkboard, fed by the live counts */}
          <rect x="300" y="40" width="400" height="120" rx="8" fill={ART.frame} />
          <rect x="310" y="50" width="380" height="100" rx="4" fill={ART.chalk} />
          <text x="500" y="92" textAnchor="middle" fill={ART.chalkText} fontSize="22">{board[0]}</text>
          <text x="500" y="126" textAnchor="middle" fill={ART.chalkSub} fontSize="15">{board[1]}</text>
          {/* window */}
          <rect x="60" y="40" width="170" height="110" rx="6" fill={ART.sky} />
          <path d="M60 120 Q110 95 150 118 T230 110 V150 H60Z" fill={ART.hill} />
          <rect x="60" y="40" width="170" height="110" rx="6" fill="none" stroke={ART.trim} strokeWidth="6" />
          <line x1="145" y1="40" x2="145" y2="150" stroke={ART.trim} strokeWidth="5" />
          {/* door + release queue */}
          <rect x="830" y="60" width="110" height="140" rx="4" fill={ART.door} />
          <circle cx="920" cy="135" r="5" fill={ART.knob} />
          <text x="885" y="52" textAnchor="middle" fill={ART.paper} fontSize="15">release queue</text>
          <rect x="800" y="230" width="170" height="340" rx="10" fill="rgba(0,0,0,.12)" />
          {parcels.length === 0 && <text x="885" y="400" textAnchor="middle" fill={ART.paper} fontSize="13">no releases to show</text>}
          {parcels.map((q, i) => (
            <g key={q.tag} transform={`translate(820 ${250 + i * 80})`}>
              <title>{`${q.kind === 'beta' ? 'Beta' : 'Stable'} ${q.tag}`}</title>
              <rect y="8" width="130" height="52" rx="6" fill="rgba(0,0,0,.2)" />
              <rect width="130" height="52" rx="6" fill={ART.parcel} />
              <rect x="58" width="14" height="52" fill={q.kind === 'beta' ? ART.wait : ART.stable} />
              <text x="65" y="76" textAnchor="middle" fill={ART.paper} fontSize="14" fontWeight="700">{q.tag}</text>
            </g>
          ))}
          {/* desks */}
          {DESKS.map(m => {
            const empty = !placed.some(p => p.desk === m.id);
            return (
              <g key={m.id} transform={`translate(${m.x} ${m.y})`}>
                <ellipse cy="56" rx="96" ry="14" fill="rgba(0,0,0,.18)" />
                <rect x="-90" width="180" height="42" rx="6" fill={ART.desk} />
                <rect x="-90" width="180" height="10" rx="5" fill={ART.deskTop} />
                <rect x="-40" y="-58" width="80" height="52" rx="5" fill={ART.monitor} />
                <rect x="-34" y="-52" width="68" height="40" rx="3" fill={ART.screen} opacity={empty ? 0.35 : 1} />
                <rect x="-8" y="-6" width="16" height="8" fill={ART.monitor} />
                <text y="30" textAnchor="middle" fill={ART.label} fontSize="15">{m.label}</text>
              </g>
            );
          })}
          {/* workers */}
          {placed.map((p, i) => (
            <g key={p.id} transform={`translate(${p.x} ${p.y})`} tabIndex={0} role="button" aria-label={p.title}
              className="cursor-pointer focus-visible:outline focus-visible:outline-2"
              onClick={() => pick(i)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(i); } }}>
              <ellipse cy="32" rx="15" ry="5" fill={ART.shadow} />
              <rect x="-11" y="2" width="22" height="28" rx="9" fill={p.shirt} />
              <circle cy="-8" r="11" fill={ART.skin} />
              <path d="M-11 -10 Q0 -24 11 -10 Q6 -16 0 -15 Q-6 -16 -11 -10Z" fill={ART.hair} />
              <g className="office-bob"><path d="M0 -40 L7 -30 L0 -20 L-7 -30Z" fill={ART[p.st]} stroke="rgba(0,0,0,.25)" /></g>
            </g>
          ))}
          {/* GM: robed figure with a staff */}
          <g ref={gmRef} transform="translate(880 560)">
            <ellipse cy="34" rx="17" ry="5" fill="rgba(0,0,0,.25)" />
            <path d="M-15 32 L-10 0 Q0 -6 10 0 L15 32Z" fill={ART.gmRobe} />
            <path d="M-4 0 L0 32 L4 0Z" fill={ART.gmSash} />
            <circle cy="-10" r="11" fill={ART.skin} />
            <path d="M-13 -12 L0 -34 L13 -12Z" fill={ART.gmRobe} />
            <line x1="20" y1="-24" x2="20" y2="32" stroke={ART.gmStaff} strokeWidth="3" />
            <circle cx="20" cy="-27" r="5" fill={ART.gmOrb} />
            <text y="52" textAnchor="middle" fill={ART.label} fontSize="13">GM</text>
          </g>
          <g ref={bubRef} opacity="0" aria-hidden="true">
            <rect ref={bubRect} width="10" height="34" rx="10" fill={ART.bubble} stroke={ART.ink} strokeWidth="1.5" />
            <text ref={bubText} x="12" y="22" fill={ART.ink} fontSize="14" fontWeight="700" />
          </g>
        </svg>
      </div>

      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-dim">
        {(Object.keys(STATUS_LABEL) as (keyof typeof STATUS_LABEL)[]).map(k => (
          <span key={k} className="inline-flex items-center gap-1.5">
            <i className="inline-block h-2.5 w-2.5 rotate-45 rounded-sm" style={{ background: ART[k] }} />{STATUS_LABEL[k]}
          </span>
        ))}
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <section className="bg-panel border border-border rounded-lg p-4">
          <h2 className="text-lg text-gold mb-2">On the floor</h2>
          {placed.length === 0 && <p className="text-sm text-dim">No reports to show right now.</p>}
          <ul>
            {placed.map((p, i) => (
              <li key={p.id} className={`border-t border-border first:border-t-0 ${i === sel ? 'bg-accent/15 rounded' : ''}`}>
                <button type="button" onClick={() => pick(i)} className="grid w-full grid-cols-[14px_minmax(0,1fr)] gap-2.5 py-2 text-left">
                  <i className="mt-1.5 h-2.5 w-2.5 rotate-45 rounded-sm" style={{ background: ART[p.st] }} />
                  <span><span className="font-bold text-text tabular-nums">{p.title}</span><br /><span className="text-sm text-dim">{STATUS_LABEL[p.st]}</span></span>
                </button>
              </li>
            ))}
          </ul>
        </section>
        <section className="bg-panel border border-border rounded-lg p-4" aria-live="polite">
          {w ? (
            <>
              <h2 className="text-lg text-gold tabular-nums">{w.title}</h2>
              <p className="mt-2 text-sm">{STATUS_LABEL[w.st]} · at <b>{DESKS.find(d => d.id === w.desk)!.label}</b></p>
              <p className="mt-2 text-sm text-dim">{w.detail}</p>
            </>
          ) : (
            <>
              <h2 className="text-lg text-gold">Click a worker</h2>
              <p className="mt-2 text-sm text-dim">Each worker is one feedback report. Its diamond shows where it stands.</p>
            </>
          )}
        </section>
      </div>
    </>
  );
}
