// /visit — for a raider from another guild who is joining a Wolf Pack raid tonight.
//
// Public, like /start: a visitor has no account here, so nothing below reads the database or the session, and the
// route needs no entry in the middleware (it gates nothing by path). New page, so it carries the [beta] marker.
//
// ⚠ NOTHING HERE IS INVENTED. Every button name in bold is a label a visitor will see, copied from where it lives
// (Mimic + agent dashboard on the beta branch):
//   · "Set up Mimic" / "Step 2 · Your EverQuest folder" / "Browse for your EverQuest folder…" / "Save folder"
//                                       → apps/mimic/loading.html (the first-run page)
//   · "Join a guild — sign in with Discord" (first run) / "Sign in to Wolf Pack" (Settings)
//                                       → apps/mimic/loading.html, apps/mimic/settings.html
//   · the guest half of the sign-in page ("Raiding with Wolf Pack as a guest?", the 6-character code, 10 minutes)
//     and "Sign in and ask to join"     → web/app/auth/mimic-link/page.tsx
//   · "Just me — stays on this PC (no uploads)" → apps/mimic/loading.html
//   · "Setup" card, "Set up for me", "Check / install Zeal", the "Overlays" tab, "Add", the overlay names
//                                       → packages/wolfpack-logsync/dashboard.html (WP_OVERLAY_ROWS)
//   · the "Raid Mimic party" card (Logsync tab) with its code box and "Join"; and the DIFFERENT "Join a raid with a
//     code" button, which keeps a raid's data on the visitor's PC and is not the party
//                                       → packages/wolfpack-logsync/dashboard.html
//   · the CH call macro                 → web/lib/macroSuggestions.ts ('ch_num'); the format the CH chain overlay reads
//                                         is the agent's _CH_CALL_RX
//   · "Tonight (until 1 AM Eastern)"    → web/app/admin/links/page.tsx
// The pictures are the real Mimic captures on invented raiders already published for raidmimic.com
// (web/lib/raidmimicLanding.ts SHOTS); there is none for the Threat meter, so it has none.
import Link from 'next/link';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: '[beta] Raiding with Wolf Pack tonight',
  description: 'Visiting a Wolf Pack raid? Four steps, about ten minutes: turn on your log, install Raid Mimic, get a guest pass from an officer, and join the party code.',
};

const BONE = 'text-[rgb(var(--wp-bone))]';
const LINK = 'text-blue no-underline hover:underline';

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <b className={`break-words rounded border border-border bg-bg px-1.5 py-0.5 font-mono text-[0.9em] font-semibold ${BONE}`}>
      {children}
    </b>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <li className="relative border-l border-border pb-8 pl-8 last:pb-0">
      <span className="absolute -left-[15px] top-0 flex h-[30px] w-[30px] items-center justify-center rounded-full border border-gold/60 bg-bg font-mono text-sm text-gold">
        {n}
      </span>
      <h3 className={`font-[family-name:var(--font-display)] text-xl ${BONE}`}>{title}</h3>
      <div className="mt-2 space-y-2 text-base leading-7 text-text">{children}</div>
    </li>
  );
}

// A picture of the real overlay, cropped to its top so the tall ones stay a sensible height on a phone.
function Overlay({ name, file, alt, shows, why, children }: {
  name: string; file?: string; alt?: string; shows: string; why: string; children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col overflow-hidden rounded-lg border border-border bg-panel">
      {file && (
        <img src={`/raidmimic/shots/${file}`} alt={alt ?? ''} loading="lazy" decoding="async"
             className="aspect-video w-full border-b border-border object-cover object-top" />
      )}
      <div className="space-y-2 p-4 text-sm leading-6 text-text">
        <h3 className={`font-[family-name:var(--font-display)] text-lg ${BONE}`}>{name}</h3>
        <p>{shows}</p>
        <p><b className={BONE}>Tonight:</b> {why}</p>
        {children}
      </div>
    </div>
  );
}

export default function VisitPage() {
  return (
    <div className="mx-auto max-w-[68ch] py-2">
      <div role="note" className="mb-4 inline-flex items-center gap-2 rounded-md border border-orange/50 bg-orange/10 px-3 py-1.5 font-mono text-xs text-orange">
        <b className="tracking-wider">[beta]</b>
        <span>New page.</span>
      </div>

      <h1 className={`font-[family-name:var(--font-display)] text-3xl leading-tight sm:text-4xl ${BONE}`}>
        Raiding with Wolf Pack tonight
      </h1>
      <p className="mt-3 text-base leading-7 text-text">
        About 10 minutes, once. You need EverQuest and a Windows PC.
      </p>

      <ol className="mt-8 list-none">
        <Step n={1} title="Turn on your EverQuest log">
          <p>In game, type <Kbd>/log on</Kbd>. Mimic reads that log to see the fight.</p>
        </Step>

        <Step n={2} title="Install Raid Mimic and ask for a pass">
          <p>
            Get it at <Link href="/mimic" className={LINK}>wolfpack.quest/mimic</Link> and run the installer.
            It opens on <Kbd>Set up Mimic</Kbd>.
          </p>
          <p>
            Under <b className={BONE}>Step 1</b>, press <Kbd>Join a guild — sign in with Discord</Kbd>. Your browser
            opens. Under <b className={BONE}>Member or visitor tonight?</b> press <Kbd>Sign in with Discord</Kbd>.
          </p>
          <p>
            The page says <b className={BONE}>Asked</b>. An officer then lets you in, usually within a few minutes.
          </p>
          <ul className="ml-5 list-disc space-y-1 marker:text-text">
            <li>You need the Visitor role in our Discord server. Ask an officer there if you don&rsquo;t have it.</li>
            <li>Keep Mimic open. It signs in a few seconds after the officer says yes.</li>
            <li>If Mimic stops waiting, press the sign-in button again.</li>
            <li>
              Still stuck after 10 minutes? The same browser page shows a 6-character code under{' '}
              <b className={BONE}>Raiding with Wolf Pack as a guest?</b> Post it in our Discord and an officer approves
              it by hand.
            </li>
          </ul>
        </Step>

        <Step n={3} title="Point Mimic at EverQuest">
          <ul className="ml-5 list-disc space-y-1 marker:text-text">
            <li>
              Under <Kbd>Step 2 · Your EverQuest folder</Kbd>, tick the folder it found, or press{' '}
              <Kbd>Browse for your EverQuest folder…</Kbd>. Then press <Kbd>Save folder</Kbd>.
            </li>
            <li>Close EverQuest.</li>
            <li>
              In the dashboard&rsquo;s left menu, open <Kbd>Setup</Kbd>. On the <Kbd>Setup checklist</Kbd> card, press{' '}
              <Kbd>Set up for me</Kbd>.
            </li>
            <li>
              Then press <Kbd>Check / install Zeal</Kbd>. Zeal is a free add-on that lets Mimic see your target.
            </li>
          </ul>
        </Step>

        <Step n={4} title="Join tonight&rsquo;s party code">
          <p>
            In the dashboard, open the <Kbd>Logsync</Kbd> tab. On the <Kbd>Raid Mimic party</Kbd> card, type the
            code an officer gives you and press <Kbd>Join</Kbd>.
          </p>
          <p className="rounded-md border border-orange/50 bg-orange/10 px-3 py-2 text-sm text-text">
            Use the <Kbd>Raid Mimic party</Kbd> card. Do not use the <Kbd>Join a raid with a code</Kbd> button near it:
            that one shares nothing.
          </p>
        </Step>
      </ol>

      <section className="mt-12" aria-labelledby="ov">
        <h2 id="ov" className={`font-[family-name:var(--font-display)] text-2xl ${BONE}`}>Overlays worth turning on</h2>
        <p className="mt-2 text-base leading-7 text-text">
          In the dashboard open <Kbd>Overlays</Kbd>. In the <Kbd>Add an overlay</Kbd> panel, click the
          overlay&rsquo;s name. As a visitor, each one shows what your own Mimic sees.
        </p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Overlay name="Target Info" file="target-stats.webp"
            alt="The Target Info overlay on a raid boss: health, who is casting on it, the debuffs on it with a draining bar each, resists and what it can do."
            shows="Your target&rsquo;s health, resists and special attacks, the debuffs on it, and who is casting on it."
            why="See what the boss can do, and whether the slow and resist debuffs are still on." />
          <Overlay name="Command Center" file="cc.webp"
            alt="The Command Center overlay: the main tank’s health, a rampage warning, healers’ mana and who has Divine Intervention ready."
            shows="One window for the fight: tank health, and warnings when the boss is about to rampage (hit everyone near it) or enrage."
            why="If you open only one, open this." />
          <Overlay name="Extended Target" file="ext-target.webp"
            alt="The Extended Target overlay: every mob the raid is on, with health, debuffs and how many raiders are on it."
            shows="The mobs you have targeted or fought, each with its health and the debuffs on it."
            why="With extra mobs up, you can see which one still needs killing." />
          <Overlay name="Threat meter"
            shows="Who each mob is angriest at (its hate list), and how far you are behind the top."
            why="The first boss forgets who it hates again and again during the fight, so the meter shows who it turns on next.">
            <p className="rounded-md border border-orange/50 bg-orange/10 px-3 py-2">
              Per-mob threat numbers are new and still being tuned. Use them as a guide, not the last word.
            </p>
          </Overlay>
        </div>
      </section>

      <section className="mt-12" aria-labelledby="ch">
        <h2 id="ch" className={`font-[family-name:var(--font-display)] text-2xl ${BONE}`}>Complete Heal chain</h2>
        <div className="mt-3 grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,16rem)]">
          <div className="space-y-3 text-base leading-7 text-text">
            <p>
              Clerics take turns casting Complete Heal on the tank, a few seconds apart. Your place in the order and
              the timing come from the raid leader. Mimic&rsquo;s <Kbd>CH chain</Kbd> overlay shows the order once the
              chain starts.
            </p>
            <p>
              Clerics: the overlay reads this call, with your slot in place of <code className="font-mono">{'{NUM}'}</code>{' '}
              (001, 002 and so on). <code className="font-mono">%T</code> is your target and{' '}
              <code className="font-mono">%mana</code> your mana percent.
            </p>
            <pre className="select-all whitespace-pre-wrap break-words rounded-md border border-border bg-panel p-3 font-mono text-sm text-text">/rs {'{NUM}'} - CH - %T - Mana: %mana</pre>
            <p className="text-sm leading-6">
              Mimic also reads many other guilds&rsquo; CH calls.{' '}
              <Link href="/platform/architecture" className={LINK}>How the overlay works →</Link>
            </p>
          </div>
          <img src="/raidmimic/shots/ch-chain.webp" loading="lazy" decoding="async"
               alt="The CH chain overlay: numbered cleric slots with mana, the next one marked GO, and a countdown to the next heal."
               className="aspect-video w-full rounded-lg border border-border object-cover object-top sm:aspect-auto sm:self-start" />
        </div>
      </section>

      <section className="mt-12" aria-labelledby="get">
        <h2 id="get" className={`font-[family-name:var(--font-display)] text-2xl ${BONE}`}>What you get, and what you don&rsquo;t</h2>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <div className="rounded-lg border border-border bg-panel p-4">
            <h3 className="text-sm font-semibold text-green">You get</h3>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-6 text-text marker:text-green">
              <li>Your own overlays</li>
              <li>The raid&rsquo;s callouts and timers</li>
              <li>Shared damage meters, once you join the party code</li>
            </ul>
          </div>
          <div className="rounded-lg border border-border bg-panel p-4">
            <h3 className="text-sm font-semibold text-red">You don&rsquo;t get</h3>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-6 text-text marker:text-red">
              <li>Guild pages</li>
              <li>DKP and loot bids</li>
              <li>Guild history</li>
            </ul>
          </div>
        </div>
        <ul className="mt-4 list-disc space-y-1 pl-5 text-base leading-7 text-text marker:text-text">
          <li>Your pass ends at 1 AM Eastern.</li>
          <li>Your fight numbers upload marked as a guest.</li>
          <li>
            Rather keep everything on your PC? Press <Kbd>Just me — stays on this PC (no uploads)</Kbd> instead of
            signing in. Your own overlays and triggers still work.
          </li>
        </ul>
      </section>

      <section className="mt-12" aria-labelledby="join">
        <h2 id="join" className={`font-[family-name:var(--font-display)] text-2xl ${BONE}`}>Want to join Wolf Pack?</h2>
        <p className="mt-2 text-base leading-7 text-text">
          When Mimic opens the sign-in page, press <Kbd>Sign in and ask to join</Kbd> instead of{' '}
          <Kbd>Sign in with Discord</Kbd>. You still get tonight&rsquo;s pass, and an officer will message you in Discord.
        </p>
      </section>

      <p className={`mt-12 rounded-lg border border-border bg-panel p-4 text-base ${BONE}`}>
        Stuck? Ask in our Discord. An officer will help.
      </p>
    </div>
  );
}
