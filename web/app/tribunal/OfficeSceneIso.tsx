'use client';
// /tribunal: the scene in a 2:1 isometric projection, drawn as a dungeon hall (the guild lead's pick). Click a worker, the GM
// tour + bubble, reduced-motion parking, plumbob colours by status, board text. The drawing (officeThemes.tsx)
// is the hall, the prop for a desk, the prop for a release, the worker figure, the GM and a few free-standing props.
// The Tribunal is a stone room at the top right of the same map (TribunalRoom.tsx): its layer is drawn last, and its
// stepper goes under the scene.
//
// Everything lives on a 10 x 10 floor grid and goes through ONE helper, toIso(gx, gy, z) (isoKit.tsx). The flat layout's
// DESKS (x/y in a 1000 x 600 plan) map to the grid with deskGrid(); adding a desk to DESKS needs no drawing code.
//
// Depth: every drawable (desk, worker, parcel, prop) carries data-d = gx + gy and the list is drawn in that order, so
// nearer things cover farther ones. The GM walks, so it is re-sorted as it moves: the rAF loop moves its <g> inside
// the same layer (one insertBefore when it crosses another item's depth, none otherwise), so it passes behind a desk
// when it is behind it and in front when it is in front. No React render per frame.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { OfficeParcel, OfficeWorker } from '@/lib/officeData';
import type { TribunalCase } from '@/lib/officeTribunal';
import { ART, DESKS, SHIRTS, STATUS_LABEL } from './officeArt';
import { VB_H, VB_W, VB_X, VB_Y, deskGrid, toIso } from './isoKit';
import { DUNGEON as theme } from './officeThemes';
import { useTribunal } from './TribunalRoom';
import WorkerDetail from './WorkerDetail';

const BOB_CSS = `@media (prefers-reduced-motion: no-preference){.office-bob{animation:office-bob 1.6s ease-in-out infinite}}
@keyframes office-bob{50%{transform:translateY(-3px)}}`;

const GM_START = { gx: 9, gy: 8.4 };
const GM_SPEED = 0.0013;       // grid cells per ms (about what the flat scene walks)

type Placed = OfficeWorker & { gx: number; gy: number; shirt: string };
type Item = { key: string; d: number; node: React.ReactNode };

export default function OfficeSceneIso({ workers, parcels, board, cases, party }: { workers: OfficeWorker[]; parcels: OfficeParcel[]; board: [string, string]; cases: TribunalCase[]; party?: string }) {
  const { Shell, Desk, Worker, Gm } = theme;
  const tri = useTribunal(cases, parcels, party === 'a' || party === 'b' ? party : undefined);
  const placed = useMemo<Placed[]>(() => {
    const byDesk: Record<string, number[]> = {};
    workers.forEach((w, i) => (byDesk[w.desk] ||= []).push(i));
    return workers.map((w, i) => {
      const d = deskGrid(DESKS.find(m => m.id === w.desk)!);
      const list = byDesk[w.desk];
      return { ...w, gx: d.gx + (list.indexOf(i) - (list.length - 1) / 2) * 0.55, gy: d.gy + 1.35, shirt: SHIRTS[i % SHIRTS.length] };
    });
  }, [workers]);

  // The phone camera (the whole map is about ten pixels a figure at phone width): on a narrow screen the scene zooms in and
  // follows the story, or the worker just picked; "Whole map" turns it off. Desktop always shows the whole map.
  const [narrow, setNarrow] = useState(false);
  const [follow, setFollow] = useState(true);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 640px)');
    const on = () => setNarrow(mq.matches);
    on(); mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  const [sel, setSel] = useState(-1);
  const selRef = useRef(-1);
  selRef.current = sel;
  const layerRef = useRef<SVGGElement>(null);
  const gmRef = useRef<SVGGElement>(null);
  const bubRef = useRef<SVGGElement>(null);
  const bubRect = useRef<SVGRectElement>(null);
  const bubText = useRef<SVGTextElement>(null);
  const targetRef = useRef(0);

  useEffect(() => {
    if (!placed.length) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let gx = GM_START.gx, gy = GM_START.gy, pause = 0, tour = 0, last = 0, raf = 0;
    targetRef.current = 0;
    // Keep the GM among the sorted items: just before the first item that is nearer than it.
    const place = () => {
      const gm = gmRef.current, layer = layerRef.current;
      if (!gm || !layer) return;
      const [x, y] = toIso(gx, gy);
      gm.setAttribute('transform', `translate(${x} ${y})`);
      const k = gx + gy;
      let before: Element | null = null;
      for (const c of Array.from(layer.children)) {
        if (c === gm) continue;
        if (Number(c.getAttribute('data-d')) > k) { before = c; break; }
      }
      if (before) { if (gm.nextElementSibling !== before) layer.insertBefore(gm, before); }
      else if (gm.nextElementSibling) layer.appendChild(gm);
    };
    const show = (i: number) => {
      const a = placed[i], t = bubText.current, r = bubRect.current, b = bubRef.current;
      if (!a || !t || !r || !b) return;
      t.textContent = a.say;
      const w = Math.min(300, t.getComputedTextLength() + 24);
      r.setAttribute('width', String(w));
      const [sx, sy] = toIso(a.gx, a.gy, 78);
      b.setAttribute('transform', `translate(${Math.max(8, Math.min(VB_W - w - 8, sx - w / 2))} ${sy - 34})`);
      b.setAttribute('opacity', '1');
    };
    if (reduce) {
      gx = placed[0].gx + 0.7; gy = placed[0].gy + 0.1; place(); show(0);
      return;
    }
    const step = (t: number) => {
      const dt = Math.min(50, t - (last || t)); last = t;
      const a = placed[targetRef.current];
      if (!a) return;
      const dx = a.gx + 0.7 - gx, dy = a.gy + 0.1 - gy, d = Math.hypot(dx, dy);
      if (pause > 0) {
        pause -= dt;
        if (pause <= 0) {
          bubRef.current?.setAttribute('opacity', '0');
          if (selRef.current < 0 || targetRef.current === selRef.current) { tour = (tour + 1) % placed.length; targetRef.current = tour; }
          setSel(-1);
        }
      } else if (d < 0.05) { pause = 2600; show(targetRef.current); }
      else { const v = Math.min(GM_SPEED * dt, d); gx += dx / d * v; gy += dy / d * v; }
      place();
      raf = requestAnimationFrame(step);
    };
    place();
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [placed]);

  const pick = (i: number) => { setSel(i); targetRef.current = i; };
  const w = sel >= 0 ? placed[sel] : null;

  // ---- drawables, sorted by depth ---------------------------------------------------------------------------------
  const items: Item[] = [];
  const labels: React.ReactNode[] = [];
  DESKS.forEach((m, idx) => {
    const { gx, gy } = deskGrid(m);
    const empty = !placed.some(p => p.desk === m.id);
    const [lx, ly] = toIso(gx, gy - 0.28, theme.labelZ);
    const lw = m.label.length * 8.6 + 18;
    items.push({
      key: `desk-${m.id}`, d: gx + gy + 0.9,
      node: (
        <g key={`desk-${m.id}`} data-d={gx + gy + 0.9}>
          <ellipse cx={toIso(gx, gy + 0.15)[0]} cy={toIso(gx, gy + 0.15)[1] + 4} rx="112" ry="30" fill={ART.shadow} />
          <Desk gx={gx} gy={gy} empty={empty} idx={idx} />
        </g>
      ),
    });
    // Desk names go in their own layer drawn after everything, so a nearer prop never clips a farther desk's name.
    labels.push(
      <g key={`label-${m.id}`} pointerEvents="none">
        <rect x={lx - lw / 2} y={ly - 15} width={lw} height="22" rx="6" fill="rgba(0,0,0,.55)" />
        <text x={lx} y={ly} textAnchor="middle" fill={ART.label} fontSize="14">{m.label}</text>
      </g>,
    );
  });
  placed.forEach((p, i) => {
    const [x, y] = toIso(p.gx, p.gy);
    items.push({
      key: p.id, d: p.gx + p.gy,
      node: (
        <g key={p.id} data-d={p.gx + p.gy} transform={`translate(${x} ${y})`} tabIndex={0} role="button" aria-label={p.title}
          className="cursor-pointer focus-visible:outline focus-visible:outline-2"
          onClick={() => pick(i)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(i); } }}>
          {i === sel && <ellipse cy="2" rx="22" ry="11" fill="none" stroke={ART.paper} strokeWidth="2" />}
          <ellipse cy="2" rx="15" ry="6" fill={ART.shadow} />
          <Worker shirt={p.shirt} idx={i} />
          <g className="office-bob"><path d="M0 -76 L7 -66 L0 -56 L-7 -66Z" fill={ART[p.st]} stroke="rgba(0,0,0,.25)" /></g>
        </g>
      ),
    });
  });
  // The release queue is not in the hall: it waits in the lair, after the Tribunal (TribunalRoom.tsx).
  theme.extras.forEach(e => items.push({ key: e.key, d: e.d, node: <g key={e.key} data-d={e.d} pointerEvents="none">{e.node}</g> }));
  items.sort((a, b) => a.d - b.d);

  // The camera: scale ZOOM about the focus, held inside the map's edges.
  const ZOOM = 2.4;
  const target = sel >= 0 && placed[sel] ? toIso(placed[sel].gx, placed[sel].gy) : tri.focus;
  let cam: string | undefined;
  if (narrow && follow && target) {
    const hw = VB_W / (2 * ZOOM), hh = VB_H / (2 * ZOOM);
    const fx = Math.min(VB_X + VB_W - hw, Math.max(VB_X + hw, target[0]));
    const fy = Math.min(VB_Y + VB_H - hh, Math.max(VB_Y + hh, target[1] - 40));
    cam = `translate(${VB_X + VB_W / 2}px, ${VB_Y + VB_H / 2}px) scale(${ZOOM}) translate(${-fx}px, ${-fy}px)`;
  }

  return (
    <>
      <style>{BOB_CSS + (theme.css ?? '')}</style>
      <div className="relative rounded-xl overflow-hidden border border-border" style={{ background: theme.bg }}>
        {narrow && (
          <button type="button" onClick={() => setFollow(f => !f)}
            className="absolute right-2 top-2 z-10 min-h-[44px] rounded-md border border-border bg-panel px-3 text-sm text-text focus-visible:outline focus-visible:outline-2">
            {follow ? 'Whole map' : 'Follow'}
          </button>
        )}
        <svg viewBox={`${VB_X} ${VB_Y} ${VB_W} ${VB_H}`} role="img" aria-label={theme.aria} className="block w-full h-auto" fontFamily="inherit">
          <rect x={VB_X} y={VB_Y} width={VB_W} height={VB_H} fill={theme.bg} />
          <g style={{ transform: cam, transformOrigin: '0 0', transition: 'transform 900ms ease-in-out' }}>
          <Shell board={board} parcelsEmpty={parcels.length === 0} />
          {/* desks, workers, parcels, props and the GM, nearest last */}
          <g ref={layerRef}>
            {items.map(it => it.node)}
            {/* GM: re-sorted among the items above as it walks */}
            <g ref={gmRef} transform={`translate(${toIso(GM_START.gx, GM_START.gy).join(' ')})`}>
              <Gm />
              <text y="22" textAnchor="middle" fill={ART.label} fontSize="13">{theme.gmName}</text>
            </g>
          </g>
          {labels}
          <g ref={bubRef} opacity="0" aria-hidden="true">
            <rect ref={bubRect} width="10" height="34" rx="10" fill={ART.bubble} stroke={ART.ink} strokeWidth="1.5" />
            <text ref={bubText} x="12" y="22" fill={ART.ink} fontSize="14" fontWeight="700" />
          </g>
          {tri.layer}
          </g>
        </svg>
      </div>
      {tri.controls}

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
            <WorkerDetail w={w} />
          ) : (
            <>
              <h2 className="text-lg text-gold">Click a worker</h2>
              <p className="mt-2 text-sm text-dim">Each worker is a feedback report, or the version running at that desk. Its diamond shows where it stands.</p>
            </>
          )}
        </section>
      </div>
    </>
  );
}
