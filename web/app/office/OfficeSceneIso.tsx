'use client';
// /office?v=b: the same office as OfficeScene, drawn in a 2:1 isometric projection. [beta variant]
// Same props, data and behaviour: click a worker, the GM tour + bubble, reduced-motion parking, plumbob colours by
// status, release parcels, board text. Only the drawing changes.
//
// Everything lives on a 10 x 10 floor grid and goes through ONE helper, toIso(gx, gy, z). The flat layout's DESKS
// (x/y in a 1000 x 600 plan) map to the grid with deskGrid(); adding a desk to DESKS needs no drawing code.
//
// Depth: every drawable (desk, worker, parcel) carries data-d = gx + gy and the list is drawn in that order, so
// nearer things cover farther ones. The GM walks, so it is re-sorted as it moves: the rAF loop moves its <g> inside
// the same layer (one insertBefore when it crosses another item's depth, none otherwise), so it passes behind a desk
// when it is behind it and in front when it is in front. No React render per frame.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { OfficeParcel, OfficeWorker } from '@/lib/officeData';
import { ART, DESKS, SHIRTS, STATUS_LABEL } from './officeArt';
import WorkerDetail from './WorkerDetail';

const BOB_CSS = `@media (prefers-reduced-motion: no-preference){.office-bob{animation:office-bob 1.6s ease-in-out infinite}}
@keyframes office-bob{50%{transform:translateY(-3px)}}`;

// ---- projection -------------------------------------------------------------------------------------------------
const TW = 40, TH = 20;        // half tile: 2:1 diamonds, 80 x 40 px
const OX = 500, OY = 210;      // screen position of the grid's back corner (gx 0, gy 0)
const N = 10;                  // floor is N x N tiles
const WALL = 170;              // wall height in px
const VB_W = 1000, VB_H = 640;

type Pt = [number, number];
export const toIso = (gx: number, gy: number, z = 0): Pt => [OX + (gx - gy) * TW, OY + (gx + gy) * TH - z];
const pts = (a: Pt[]) => a.map(p => `${p[0]},${p[1]}`).join(' ');
const shadeDark = 'rgba(0,0,0,.28)';
const shadeMid = 'rgba(0,0,0,.12)';
const lift = 'rgba(255,255,255,.18)';
const edge = 'rgba(0,0,0,.22)';

// Flat plan (x 0..1000, y 200..600) -> grid cell.
const deskGrid = (d: { x: number; y: number }) => ({ gx: d.x / 100, gy: (d.y - 200) / 40 });
const GM_START = { gx: 9, gy: 8.4 };
const GM_SPEED = 0.0013;       // grid cells per ms (about what the flat scene walks)

// A box on the floor: lit top, plain front (the gy+ face) and dark side (the gx+ face), three tones of one colour.
function Box({ gx0, gy0, gx1, gy1, z0 = 0, z1, fill }: { gx0: number; gy0: number; gx1: number; gy1: number; z0?: number; z1: number; fill: string }) {
  const top = pts([toIso(gx0, gy0, z1), toIso(gx1, gy0, z1), toIso(gx1, gy1, z1), toIso(gx0, gy1, z1)]);
  const front = pts([toIso(gx0, gy1, z0), toIso(gx1, gy1, z0), toIso(gx1, gy1, z1), toIso(gx0, gy1, z1)]);
  const side = pts([toIso(gx1, gy0, z0), toIso(gx1, gy1, z0), toIso(gx1, gy1, z1), toIso(gx1, gy0, z1)]);
  return (
    <g stroke={edge} strokeWidth="1" strokeLinejoin="round">
      <polygon points={front} fill={fill} />
      <polygon points={side} fill={fill} /><polygon points={side} fill={shadeDark} />
      <polygon points={top} fill={fill} /><polygon points={top} fill={lift} />
    </g>
  );
}

// A point on a box's front face, u across (0..1) and v up (0..1).
const onFront = (gx0: number, gx1: number, gy: number, z0: number, z1: number, u: number, v: number): Pt =>
  toIso(gx0 + (gx1 - gx0) * u, gy, z0 + (z1 - z0) * v);

type Placed = OfficeWorker & { gx: number; gy: number; shirt: string };
type Item = { key: string; d: number; node: React.ReactNode };

export default function OfficeSceneIso({ workers, parcels, board }: { workers: OfficeWorker[]; parcels: OfficeParcel[]; board: [string, string] }) {
  const placed = useMemo<Placed[]>(() => {
    const byDesk: Record<string, number[]> = {};
    workers.forEach((w, i) => (byDesk[w.desk] ||= []).push(i));
    return workers.map((w, i) => {
      const d = deskGrid(DESKS.find(m => m.id === w.desk)!);
      const list = byDesk[w.desk];
      return { ...w, gx: d.gx + (list.indexOf(i) - (list.length - 1) / 2) * 0.55, gy: d.gy + 1.35, shirt: SHIRTS[i % SHIRTS.length] };
    });
  }, [workers]);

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
  for (const m of DESKS) {
    const { gx, gy } = deskGrid(m);
    const empty = !placed.some(p => p.desk === m.id);
    const my = gy - 0.28;              // monitor sits toward the back of the desk
    const [lx, ly] = toIso(gx, my, 84);
    const lw = m.label.length * 8.6 + 18;
    const sc = [onFront(gx - 0.28, gx + 0.28, my + 0.05, 34, 66, 0.1, 0.1), onFront(gx - 0.28, gx + 0.28, my + 0.05, 34, 66, 0.9, 0.1), onFront(gx - 0.28, gx + 0.28, my + 0.05, 34, 66, 0.9, 0.92), onFront(gx - 0.28, gx + 0.28, my + 0.05, 34, 66, 0.1, 0.92)];
    items.push({
      key: `desk-${m.id}`, d: gx + gy + 0.9,
      node: (
        <g key={`desk-${m.id}`} data-d={gx + gy + 0.9}>
          <ellipse cx={toIso(gx, gy + 0.15)[0]} cy={toIso(gx, gy + 0.15)[1] + 4} rx="112" ry="30" fill={ART.shadow} />
          <Box gx0={gx - 0.8} gy0={gy - 0.45} gx1={gx + 0.8} gy1={gy + 0.45} z1={26} fill={ART.desk} />
          <Box gx0={gx - 0.06} gy0={my - 0.04} gx1={gx + 0.06} gy1={my + 0.04} z0={26} z1={34} fill={ART.monitor} />
          <Box gx0={gx - 0.3} gy0={my - 0.05} gx1={gx + 0.3} gy1={my + 0.05} z0={34} z1={68} fill={ART.monitor} />
          <polygon points={pts(sc as Pt[])} fill={ART.screen} opacity={empty ? 0.35 : 1} />
        </g>
      ),
    });
    // Desk names go in their own layer drawn after everything, so a nearer monitor never clips a farther desk's name.
    labels.push(
      <g key={`label-${m.id}`} pointerEvents="none">
        <rect x={lx - lw / 2} y={ly - 15} width={lw} height="22" rx="6" fill="rgba(0,0,0,.55)" />
        <text x={lx} y={ly} textAnchor="middle" fill={ART.label} fontSize="14">{m.label}</text>
      </g>,
    );
  }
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
          <g shapeRendering="crispEdges">
            <rect x="-6" y="-16" width="5" height="16" fill={ART.hair} />
            <rect x="1" y="-16" width="5" height="16" fill={ART.hair} />
            <rect x="-9" y="-32" width="18" height="17" fill={p.shirt} />
            <rect x="-9" y="-32" width="18" height="17" fill={shadeMid} />
            <rect x="-12" y="-31" width="3" height="12" fill={p.shirt} />
            <rect x="9" y="-31" width="3" height="12" fill={p.shirt} />
            <rect x="-7" y="-46" width="14" height="14" fill={ART.skin} />
            <rect x="-7" y="-46" width="14" height="5" fill={ART.hair} />
            <rect x="-7" y="-41" width="3" height="4" fill={ART.hair} />
          </g>
          <g className="office-bob"><path d="M0 -76 L7 -66 L0 -56 L-7 -66Z" fill={ART[p.st]} stroke="rgba(0,0,0,.25)" /></g>
        </g>
      ),
    });
  });
  // release queue: a column of parcels along the door side of the floor, tags to their right
  const PX = 8.6;
  parcels.forEach((q, i) => {
    const gy = 1.4 + i * 1.5;
    const gx0 = PX - 0.35, gx1 = PX + 0.35, gy0 = gy - 0.28, gy1 = gy + 0.28;
    const band = q.kind === 'beta' ? ART.wait : ART.stable;
    const [tx, ty] = toIso(gx1, gy, 8);
    const tw = q.tag.length * 7.6 + 14;
    items.push({
      key: `parcel-${q.tag}`, d: PX + gy,
      node: (
        <g key={`parcel-${q.tag}`} data-d={PX + gy}>
          <title>{`${q.kind === 'beta' ? 'Beta' : 'Stable'} ${q.tag}`}</title>
          <Box gx0={gx0} gy0={gy0} gx1={gx1} gy1={gy1} z1={20} fill={ART.parcel} />
          <polygon points={pts([toIso(PX - 0.07, gy0, 20), toIso(PX + 0.07, gy0, 20), toIso(PX + 0.07, gy1, 20), toIso(PX - 0.07, gy1, 20)])} fill={band} />
          <polygon points={pts([toIso(PX - 0.07, gy1, 0), toIso(PX + 0.07, gy1, 0), toIso(PX + 0.07, gy1, 20), toIso(PX - 0.07, gy1, 20)])} fill={band} />
          <rect x={tx + 8} y={ty - 14} width={tw} height="20" rx="5" fill="rgba(0,0,0,.4)" />
          <text x={tx + 15} y={ty} fill={ART.paper} fontSize="13" fontWeight="700">{q.tag}</text>
        </g>
      ),
    });
  });
  items.sort((a, b) => a.d - b.d);

  // ---- room -------------------------------------------------------------------------------------------------------
  const tiles: React.ReactNode[] = [];
  for (let gx = 0; gx < N; gx++) for (let gy = 0; gy < N; gy++) {
    const p = pts([toIso(gx, gy), toIso(gx + 1, gy), toIso(gx + 1, gy + 1), toIso(gx, gy + 1)]);
    tiles.push(<g key={`${gx}-${gy}`}><polygon points={p} fill={ART.floor} />{(gx + gy) % 2 === 0 && <polygon points={p} fill={ART.floor2} />}</g>);
  }
  const wallL = pts([toIso(0, 0), toIso(0, N), toIso(0, N, WALL), toIso(0, 0, WALL)]);
  const wallR = pts([toIso(0, 0), toIso(N, 0), toIso(N, 0, WALL), toIso(0, 0, WALL)]);
  const baseL = pts([toIso(0, 0), toIso(0, N), toIso(0, N, 10), toIso(0, 0, 10)]);
  const baseR = pts([toIso(0, 0), toIso(N, 0), toIso(N, 0, 10), toIso(0, 0, 10)]);
  const [bx, by] = toIso(0, 8.5, WALL);  // board: left wall, local x runs toward the back corner
  const [rx, ry] = toIso(0, 0, WALL);    // right wall origin
  const mat = pts([toIso(PX - 0.7, 0.6), toIso(PX + 0.7, 0.6), toIso(PX + 0.7, 6.6), toIso(PX - 0.7, 6.6)]);

  return (
    <>
      <style>{BOB_CSS}</style>
      <div className="rounded-xl overflow-hidden border border-border" style={{ background: ART.stone }}>
        <svg viewBox={`0 0 ${VB_W} ${VB_H}`} role="img" aria-label="Isometric office scene with desks, workers, a release queue and a walking game master" className="block w-full h-auto" fontFamily="inherit">
          <rect width={VB_W} height={VB_H} fill={ART.stone} />
          {/* back walls */}
          <polygon points={wallL} fill={ART.wall} /><polygon points={wallL} fill={shadeDark} />
          <polygon points={wallR} fill={ART.wall} /><polygon points={wallR} fill={shadeMid} />
          <polygon points={baseL} fill={shadeDark} /><polygon points={baseR} fill={shadeDark} />
          <line x1={OX} y1={OY - WALL} x2={OX} y2={OY} stroke={edge} strokeWidth="2" />
          {/* floor */}
          {tiles}
          <polygon points={mat} fill="rgba(0,0,0,.14)" />
          {/* left wall: the board, fed by the live counts (local x runs along the wall, rising toward the back corner) */}
          <g transform={`matrix(1 -0.5 0 1 ${bx} ${by})`}>
            <rect y="30" width="250" height="104" rx="6" fill={ART.frame} />
            <rect x="8" y="38" width="234" height="88" rx="3" fill={ART.chalk} />
            <text x="125" y="78" textAnchor="middle" fill={ART.chalkText} fontSize="18">{board[0]}</text>
            <text x="125" y="106" textAnchor="middle" fill={ART.chalkSub} fontSize="13">{board[1]}</text>
          </g>
          {/* right wall: a window, and the door the release queue waits at */}
          <g transform={`matrix(1 0.5 0 1 ${rx} ${ry})`}>
            <rect x="50" y="40" width="120" height="86" rx="4" fill={ART.sky} />
            <path d="M50 104 Q85 84 112 102 T170 96 V126 H50Z" fill={ART.hill} />
            <rect x="50" y="40" width="120" height="86" rx="4" fill="none" stroke={ART.trim} strokeWidth="5" />
            <line x1="110" y1="40" x2="110" y2="126" stroke={ART.trim} strokeWidth="4" />
            <rect x="290" y="38" width="84" height="132" rx="3" fill={ART.door} />
            <circle cx="362" cy="106" r="4" fill={ART.knob} />
            <text x="332" y="28" textAnchor="middle" fill={ART.paper} fontSize="14">release queue</text>
          </g>
          {parcels.length === 0 && (() => { const [x, y] = toIso(PX, 3.2); return <text x={x} y={y} textAnchor="middle" fill={ART.paper} fontSize="13">no releases to show</text>; })()}
          {/* desks, workers, parcels and the GM, nearest last */}
          <g ref={layerRef}>
            {items.map(it => it.node)}
            {/* GM: robed figure with a staff, re-sorted among the items above as it walks */}
            <g ref={gmRef} transform={`translate(${toIso(GM_START.gx, GM_START.gy).join(' ')})`}>
              <ellipse cy="2" rx="17" ry="6" fill={ART.shadow} />
              <path d="M-15 0 L-10 -32 Q0 -38 10 -32 L15 0Z" fill={ART.gmRobe} />
              <path d="M-4 -32 L0 0 L4 -32Z" fill={ART.gmSash} />
              <circle cy="-42" r="10" fill={ART.skin} />
              <path d="M-13 -44 L0 -68 L13 -44Z" fill={ART.gmRobe} />
              <line x1="21" y1="-58" x2="21" y2="0" stroke={ART.gmStaff} strokeWidth="3" />
              <circle cx="21" cy="-61" r="5" fill={ART.gmOrb} />
              <text y="22" textAnchor="middle" fill={ART.label} fontSize="13">GM</text>
            </g>
          </g>
          {labels}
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
            <WorkerDetail w={w} />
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
