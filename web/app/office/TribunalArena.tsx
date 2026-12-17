'use client';
// "The Tribunal, then the boss": six judges show signs for a change's verdicts (web/lib/officeTribunal.ts), a
// change that passes walks to the arena and fights a boss with an HP bar; a BIG feature goes in as a
// champion. The hero's walk is a CSS transition on its transform, so only the signs, speech and HP are
// React state. With prefers-reduced-motion everything lands at once and nothing auto-advances.
import { useCallback, useEffect, useRef, useState } from 'react';
import { TRIALS, type TribunalCase, type Verdict } from '@/lib/officeTribunal';
import { ART } from './officeArt';
import type { ArenaTheme } from './tribunalThemes';

const COL: Record<Verdict, string> = { p: ART.vp, g: ART.vg, n: ART.vn, '?': ART.vq };
const SYM: Record<Verdict, string> = { p: '✓', g: '✗', n: '–', '?': '?' };
const WORD: Record<Verdict, string> = { p: 'passed', g: 'guilty', n: 'not needed', '?': 'not yet run' };
const BOB_CSS = `@media (prefers-reduced-motion: no-preference){.office-bob{animation:office-bob 1.6s ease-in-out infinite}}
@keyframes office-bob{50%{transform:translateY(-3px)}}`;

type Sign = { v: Verdict } | null;
type Say = { x: number; y: number; text: string } | null;

function Hero({ c }: { c: TribunalCase }) {
  const s = c.big ? 1.6 : 1;
  return (
    <g transform={`scale(${s})`}>
      <ellipse cy="32" rx="15" ry="5" fill="rgba(0,0,0,.3)" />
      <rect x="-11" y="2" width="22" height="28" rx="9" fill={ART.ship} />
      <circle cy="-8" r="11" fill={ART.skin} />
      {c.big ? (
        <>
          <path d="M-12 -10 Q0 -28 12 -10 L12 -6 L-12 -6Z" fill={ART.helm} />
          <rect x="-2" y="-30" width="4" height="10" fill={ART.plume} />
          <path d="M-24 4 Q-26 22 -15 30 Q-6 22 -8 4Z" fill={ART.shield} stroke={ART.shieldRim} strokeWidth="1.5" />
          <rect x="14" y="-22" width="4" height="34" fill={ART.blade} /><rect x="9" y="10" width="14" height="4" fill={ART.shield} />
        </>
      ) : (
        <>
          <path d="M-11 -10 Q0 -24 11 -10 Q6 -16 0 -15 Q-6 -16 -11 -10Z" fill={ART.hair} />
          <rect x="13" y="-4" width="3" height="22" fill={ART.bladeSmall} />
        </>
      )}
    </g>
  );
}

function Boss({ c }: { c: TribunalCase }) {
  return (
    <g transform={`scale(${c.big ? 1.25 : 0.8})`}>
      <ellipse cy="58" rx="46" ry="10" fill="rgba(0,0,0,.35)" />
      <path d="M-38 56 L-30 -6 Q0 -24 30 -6 L38 56Z" fill={ART.boss} />
      <path d="M-30 -6 Q0 -24 30 -6 L26 8 Q0 -6 -26 8Z" fill={ART.bossLight} />
      <circle cy="-34" r="20" fill={ART.bossHead} />
      <circle cx="-7" cy="-36" r="3" fill={ART.bossEye} /><circle cx="7" cy="-36" r="3" fill={ART.bossEye} />
      <path d="M-20 -46 L-28 -64 L-12 -52Z M20 -46 L28 -64 L12 -52Z" fill={ART.bossHorn} />
      {c.big && [-62, 62].map(dx => (
        <g key={dx} transform={`translate(${dx} 18) scale(.6)`}>
          <path d="M-30 56 L-24 -6 Q0 -20 24 -6 L30 56Z" fill={ART.bossSide} /><circle cy="-30" r="17" fill={ART.bossSideHead} />
        </g>
      ))}
    </g>
  );
}

// theme (?v=c / ?v=d) swaps only the drawing: backdrop, judges' seats and the boss. No theme keeps the original.
export default function TribunalArena({ cases, theme }: { cases: TribunalCase[]; theme?: ArenaTheme }) {
  const [cur, setCur] = useState(0);
  const [signs, setSigns] = useState<Sign[]>(() => TRIALS.map(() => null));
  const [hero, setHero] = useState({ x: -40, y: 300 });
  const [walkMs, setWalkMs] = useState(0);
  const [say, setSay] = useState<Say>(null);
  const [bossOn, setBossOn] = useState<'off' | 'live' | 'dead'>('off');
  const [hp, setHp] = useState(120);
  const [dmg, setDmg] = useState<{ text: string; y: number } | null>(null);
  const [banner, setBanner] = useState('');
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const auto = useRef(true);
  const n = cases.length;
  const c = cases[cur];

  const run = useCallback((i: number) => {
    timers.current.forEach(clearTimeout); timers.current = [];
    const f = cases[i];
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const later = (ms: number, fn: () => void) => {
      const id = setTimeout(() => { timers.current = timers.current.filter(t => t !== id); fn(); }, reduce ? 0 : ms);
      timers.current.push(id);
    };
    setSigns(TRIALS.map(() => null)); setSay(null); setBossOn('off'); setHp(120); setDmg(null); setBanner('');
    setWalkMs(0); setHero({ x: -40, y: 300 });
    const walk = (x: number, y: number, ms: number, done: () => void) => {
      later(30, () => { setWalkMs(reduce ? 0 : ms); setHero({ x, y }); });
      later(ms + 60, done);
    };
    walk(250, 300, 1200, () => {
      let t = 0;
      f.verdicts.forEach((list, ji) => list.forEach(v => {
        t += 550;
        later(t, () => {
          setSigns(s => s.map((o, k) => (k === ji ? { v } : o)));
          if (v === 'g') setSay({ x: 250, y: 200, text: `${TRIALS[ji]}: guilty, fixed and tried again` });
        });
      }));
      later(t + 900, () => {
        if (f.end === 'held') { setSay({ x: 250, y: 200, text: 'Trials not yet run. Waiting outside the court.' }); setBanner(f.why); return; }
        setSay({ x: 250, y: 200, text: 'Not guilty on every trial it faced. To the arena!' });
        later(1100, () => {
          setSay(null);
          walk(660, 320, 1100, () => {
            setBossOn('live');
            const hits = f.big ? 7 : 4;
            for (let k = 1; k <= hits; k++) later(k * 420, () => {
              setHp(Math.max(0, 120 - 120 * k / hits));
              setDmg({ text: Math.round((f.big ? 42000 : 9000) * (0.7 + 0.6 * ((k * 37) % 10) / 10)).toLocaleString('en-US'), y: 200 - (k % 3) * 12 });
              setHero({ x: 676, y: 320 }); later(140, () => setHero({ x: 660, y: 320 }));
            });
            later(hits * 420 + 400, () => { setDmg(null); setBossOn('dead'); setSay({ x: 700, y: 150, text: `${f.boss} defeated. Shipped.` }); setBanner(f.why); });
          });
        });
      });
    });
  }, [cases]);

  useEffect(() => {
    run(cur);
    return () => { timers.current.forEach(clearTimeout); };
  }, [cur, run]);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || n < 2) return;
    const id = setInterval(() => { if (auto.current) setCur(k => (k + 1) % n); }, 16000);
    return () => clearInterval(id);
  }, [n]);

  const go = (d: number) => { auto.current = false; setCur(k => (k + d + n) % n); };
  const sayW = say ? Math.min(420, say.text.length * 7.4 + 24) : 0;

  if (!c) return null;
  return (
    <>
      <style>{BOB_CSS + (theme?.css ?? '')}</style>
      <div className="rounded-xl overflow-hidden border border-border" style={{ background: ART.stone }}>
        <svg viewBox="0 0 1000 460" role="img" aria-label={theme?.aria ?? 'Tribunal of six judges and a boss arena'} className="block w-full h-auto" fontFamily="inherit">
          <rect width="1000" height="460" fill={ART.stone} />
          {theme ? <theme.Backdrop /> : (
            <>
              {Array.from({ length: 6 }, (_, r) => Array.from({ length: 11 }, (_, k) => (
                <rect key={`${r}-${k}`} x={k * 92 + (r % 2 ? 46 : 0) - 20} y={r * 36} width="88" height="32" rx="3" fill={r % 2 ? ART.stoneA : ART.stoneB} />
              )))}
              <rect y="216" width="1000" height="244" fill={ART.courtA} />
              {Array.from({ length: 14 }, (_, k) => <rect key={k} x={k * 74} y="216" width="70" height="244" fill={k % 2 ? ART.courtA : ART.courtB} />)}
              <rect x="500" y="216" width="6" height="244" fill={ART.seam} />
              {[40, 470, 540, 960].map(x => (
                <g key={x}>
                  <rect x={x - 4} y="70" width="8" height="40" fill={ART.frame} />
                  <path className="office-bob" d={`M${x} 46 Q${x + 12} 62 ${x} 72 Q${x - 12} 62 ${x} 46Z`} fill={ART.torch} />
                  <circle cx={x} cy="62" r="40" fill={ART.torch} opacity=".08" />
                </g>
              ))}
              <rect x="30" y="120" width="440" height="70" rx="8" fill={ART.bench} />
              <rect x="30" y="120" width="440" height="12" rx="6" fill={ART.benchTop} />
            </>
          )}
          {[[250, 'The Tribunal'], [750, 'The arena']].map(([x, t]) => (
            <g key={t}>
              {theme && <rect x={Number(x) - 76} y="9" width="152" height="30" rx="8" fill={ART.pill} />}
              <text x={x} y="30" textAnchor="middle" fill={ART.paper} fontSize="22">{t}</text>
            </g>
          ))}
          {TRIALS.map((name, i) => {
            const s = signs[i];
            return (
              <g key={name} transform={`translate(${70 + i * 72} 100)`}>
                {theme ? <theme.Judge i={i} /> : (
                  <>
                    <circle r="13" fill={ART.judgeSkin} />
                    <path d="M-16 30 L-12 10 Q0 4 12 10 L16 30Z" fill={ART.judgeRobe} />
                    <rect x="-15" y="-18" width="30" height="9" rx="3" fill={ART.wig} />
                  </>
                )}
                {s && (
                  <g>
                    <rect x="-15" y="-58" width="30" height="30" rx="6" fill={COL[s.v]} />
                    <text y="-37" textAnchor="middle" fill={ART.signText} fontSize="18" fontWeight="700">{SYM[s.v]}</text>
                  </g>
                )}
                {theme && <rect x="-33" y="48" width="66" height="19" rx="5" fill={ART.pill} />}
                <text y="62" textAnchor="middle" fill={ART.parchment} fontSize="12">{name}</text>
              </g>
            );
          })}
          <g style={{ transform: `translate(${hero.x}px, ${hero.y}px)`, transition: walkMs ? `transform ${walkMs}ms linear` : 'none' }}>
            <Hero c={c} />
          </g>
          {bossOn !== 'off' && (
            <g transform="translate(820 290)" opacity={bossOn === 'dead' ? 0.25 : 1}>
              {theme ? <theme.Boss c={c} /> : <Boss c={c} />}
              <text y="-92" textAnchor="middle" fill={ART.bossName} fontSize="15">{c.boss}</text>
              <rect x="-60" y="-84" width="120" height="10" rx="5" fill={ART.hpBack} />
              <rect x="-60" y="-84" width={hp} height="10" rx="5" fill={ART.hp} />
            </g>
          )}
          {dmg && <text x="820" y={dmg.y} textAnchor="middle" fill={ART.dmg} fontSize="20" fontWeight="700">{dmg.text}</text>}
          {say && (
            <g transform={`translate(${Math.max(6, Math.min(994 - sayW, say.x - sayW / 2))} ${say.y})`}>
              <rect width={sayW} height="30" rx="10" fill={ART.bubble} />
              <text x="12" y="20" fill={ART.ink} fontSize="13" fontWeight="700">{say.text}</text>
            </g>
          )}
          {theme && banner && <rect x={500 - Math.min(490, banner.length * 4.2 + 14)} y="422" width={Math.min(980, banner.length * 8.4 + 28)} height="26" rx="8" fill={ART.pill} />}
          <text x="500" y="440" textAnchor="middle" fill={ART.label} fontSize="16">{banner}</text>
        </svg>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => go(-1)} className="min-h-[44px] rounded-md border border-border bg-panel px-4 text-text hover:border-accent focus-visible:outline focus-visible:outline-2">Previous</button>
        <span className="flex-1 basis-48 font-bold text-text" aria-live="polite">{cur + 1} of {n}: {c.title}{c.big ? ' (champion)' : ''}</span>
        <button type="button" onClick={() => go(1)} className="min-h-[44px] rounded-md border border-border bg-panel px-4 text-text hover:border-accent focus-visible:outline focus-visible:outline-2">Next</button>
      </div>
      <p className="mt-2 text-xs text-dim">
        {TRIALS.map((t, i) => `${t}: ${c.verdicts[i].map(v => WORD[v]).join(', then ')}`).join(' · ')}
      </p>
    </>
  );
}
