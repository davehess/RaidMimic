'use client';

import { useEffect, useState } from 'react';
import LiveFromPc from './LiveFromPc';
import LogReader from './LogReader';
import RaidWatch from './RaidWatch';

const TABS = [
  { id: 'mimic', label: 'Mimic on this PC' },
  { id: 'log', label: 'My log file' },
  { id: 'raid', label: 'Watch a raid' },
] as const;
type TabId = (typeof TABS)[number]['id'];
const KEY = 'wp-live-tab';

export default function LiveTabs() {
  const [tab, setTab] = useState<TabId>('mimic');

  useEffect(() => {
    try {
      const v = localStorage.getItem(KEY);
      if (TABS.some(t => t.id === v)) setTab(v as TabId);
      // A shared link opens straight on the raid.
      if (new URLSearchParams(window.location.search).get('party')) setTab('raid');
    } catch { /* storage blocked: stay on the default */ }
  }, []);

  function pick(id: TabId) {
    setTab(id);
    try { localStorage.setItem(KEY, id); } catch { /* not remembered */ }
  }

  return (
    <div className="mt-6">
      <div role="tablist" aria-label="Source" className="flex flex-wrap gap-2">
        {TABS.map(t => (
          <button key={t.id} type="button" role="tab" id={`tab-${t.id}`} aria-selected={tab === t.id} aria-controls={`panel-${t.id}`}
            onClick={() => pick(t.id)}
            className={`rounded-md border px-3 py-1.5 text-sm ${tab === t.id ? 'border-accent bg-raised text-text' : 'border-border text-text2 hover:border-blue'}`}>
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === 'mimic' ? <LiveFromPc /> : tab === 'log' ? <LogReader /> : <RaidWatch />}
      </div>
    </div>
  );
}
