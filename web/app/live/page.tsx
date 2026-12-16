// /live — a web page that reads the player's LIVE game data straight from Raid Mimic on their own PC.
//
// Public, like /visit: nothing here reads the database or the session, and the middleware gates nothing by
// path. New page, so it carries the [beta] marker. Proof of concept: the client component fetches
// http://127.0.0.1:7777/api/web-bridge from the browser and makes NO request to our own backend for the data.
import type { Metadata } from 'next';
import LiveTabs from './LiveTabs';

export const metadata: Metadata = {
  title: '[beta] Live from your PC',
  description: 'Your character live in a web page: from Raid Mimic on your PC, from your own EverQuest log folder read in your browser, or from a shared raid by party code.',
};

export default function LivePage() {
  return (
    <div className="mx-auto max-w-[68ch] py-2">
      <div role="note" className="mb-4 inline-flex items-center gap-2 rounded-md border border-orange/50 bg-orange/10 px-3 py-1.5 font-mono text-xs text-orange">
        <b className="tracking-wider">[beta]</b>
        <span>New page.</span>
      </div>
      <h1 className="font-[family-name:var(--font-display)] text-3xl leading-tight text-[rgb(var(--wp-bone))] sm:text-4xl">
        Live from your PC
      </h1>
      <p className="mt-3 text-base leading-7 text-text">
        Your character, or a whole raid, right now.
      </p>
      <LiveTabs />
    </div>
  );
}
