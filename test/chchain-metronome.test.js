// test/chchain-metronome.test.js — the CH chain overlay's metronome.
//
// The guild lead, 2026-11-25: "implement a metronome for the CH overlay so that I can set what the delay is and a metronome
// watching for the previous number". ⚙ → Metronome, after #N, wait S s: N's call starts a countdown that clicks each second
// and ends in GO.
//
// metroPhase and metroUpdate run as shipped, with a stub page and a recorded click.
//
// Mutation-checked (by hand, 2026-11-25): drop the "older than the wait + 1 s" guard and "an old call at load starts nothing"
// fails; click on every render instead of on each new second and "one click per second" fails.
//
// Run: npx vitest run test/chchain-metronome.test.js

import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { readSource, sliceBlock, stripJs, stripCss, ROOT } from './_source-slice.js';

const SRC = readSource(path.join(ROOT, 'apps', 'mimic', 'chchain.html'));
const BLOCK = sliceBlock(SRC, '  var METRO_GO_SHOW_MS = 2000;', '\n  function metroUpdate(c, now) {');
const UPDATE = sliceBlock(SRC, '  function metroUpdate(c, now) {', "      el.className = 'metro'; el.textContent = '♩ waiting for #' + lbl + ' · ' + (waitMs / 1000).toFixed(1) + 's after';\n    }\n  }");

function boot({ on = true, after = 2, wait = 3, auto = false } = {}) {
  const el = { style: {}, className: '', textContent: '' };
  const clicks = [];
  const store = { chchain_metro_on: on ? '1' : '0' };
  if (!auto) { store.chchain_metro_after = String(after); store.chchain_metro_wait = String(wait); }
  const f = new Function('document', 'localStorage', 'window',
    BLOCK.replace('\n  function metroUpdate(c, now) {', '') + '\n' + UPDATE.replace(/function metroClick[\s\S]*?\n  \}\n/, '')
    + '\nreturn { metroPhase, metroUpdate, metroSlot, metroAuto, metroWatch, metroTestChain, M };');
  const api = f({ getElementById: () => el }, { getItem: (k) => store[k] ?? null }, {});
  return { api, el, clicks };
}
const chain = (n, at) => ({ slots: { [n]: { lastAtMs: at } } });

describe('metroPhase', () => {
  const { api } = boot();
  it('waits with no call, counts down after one, shows GO for 2 s, then waits again', () => {
    expect(api.metroPhase(0, 3000, 10).phase).toBe('wait');
    expect(api.metroPhase(1000, 3000, 1500)).toEqual({ phase: 'count', remMs: 2500, sec: 3 });
    expect(api.metroPhase(1000, 3000, 3100)).toEqual({ phase: 'count', remMs: 900, sec: 1 });
    expect(api.metroPhase(1000, 3000, 4000).phase).toBe('go');
    expect(api.metroPhase(1000, 3000, 5999).phase).toBe('go');
    expect(api.metroPhase(1000, 3000, 6000).phase).toBe('wait');
  });
});

describe('metroSlot: what you type in "after #"', () => {
  const { api } = boot();
  it('4, 04, and the chain\'s own 444 or 44 all mean slot 4; 12 is 12; nonsense is null', () => {
    for (const v of ['4', '04', '444', '44']) expect(api.metroSlot(v)).toBe(4);
    expect(api.metroSlot('12')).toBe(12);
    for (const v of ['0', '000', '31', '1234', 'x', '']) expect(api.metroSlot(v)).toBeNull();
  });
});

describe('metroUpdate', () => {
  it('reads its saved settings', () => {
    const { api } = boot({ after: 4, wait: 2.5 });
    expect(api.M).toMatchObject({ on: true, after: 4, waitMs: 2500 });
  });
  it('hidden while off', () => {
    const { api, el } = boot({ on: false });
    api.metroUpdate(chain(2, 1000), 1000);
    expect(el.style.display).toBe('none');
  });
  it('waits for the number it follows; another number does nothing', () => {
    const { api, el } = boot();
    api.metroUpdate(chain(3, 1000), 1100);
    expect(el.textContent).toBe('♩ waiting for #2 · 3.0s after');
  });
  it('the followed call starts the count; GO at the end', () => {
    const { api, el } = boot();
    api.metroUpdate(chain(2, 1000), 1200);
    expect(el.className).toBe('metro count');
    expect(el.textContent).toBe('♩ #2 called · 2.8s');
    api.metroUpdate(chain(2, 1000), 4100);
    expect(el.className).toBe('metro go');
    expect(el.textContent).toBe('GO');
  });
  it('an old call at load starts nothing', () => {
    const { api, el } = boot();
    api.metroUpdate(chain(2, 1000), 60000);
    expect(el.className).toBe('metro');
    expect(api.M.startAt).toBe(0);
  });
  it('a new call from the same number restarts it', () => {
    const { api } = boot();
    api.metroUpdate(chain(2, 1000), 1100);
    api.metroUpdate(chain(2, 9000), 9100);
    expect(api.M.startAt).toBe(9000);
  });
});

describe('clicks', () => {
  it('one click per second of the count, one high tone at GO', () => {
    const src = stripJs(UPDATE);
    expect(src).toMatch(/if \(p\.sec !== M\.lastSec\) \{ M\.lastSec = p\.sec; metroClick\(880, 60\); \}/);
    expect(src).toMatch(/if \(!M\.went\) \{ M\.went = true; metroClick\(1760, 220\); \}/);
  });
});

describe('the page', () => {
  const js = stripJs(SRC);
  it('⚙ has the switch, after # and wait; the line sits above the rows; render drives it', () => {
    expect(SRC).toMatch(/<input id="metroOn" type="checkbox" \/> Metronome/);
    expect(SRC).toMatch(/<input id="metroAfter" type="number" min="1" max="999"/);
    expect(SRC).toMatch(/<input id="metroWait" type="number" min="0" max="15" step="0\.5"/);
    expect(SRC).toMatch(/<div id="metro" class="metro" style="display:none"><\/div>\s*<div id="otherline"[^>]*><\/div>\s*<div id="rows" class="rows"><\/div>/);
    expect(js).toMatch(/function render\(\)\{\s*applyKind\(\);\s*metroUpdate\(primaryChain\(\), Date\.now\(\)\);/);
  });
  it('colours from the theme', () => {
    const css = stripCss(SRC);
    expect(css).toMatch(/\.metro\.count\{color:var\(--wp-gold\)/);
    expect(css).toMatch(/\.metro\.go\{color:var\(--wp-bg\);background:var\(--wp-green\)/);
  });
});

// The guild lead, 2026-12-11: "You can't easily set the numbers for metronome. It should just run the metronome with the timer."
// With nothing typed, the metronome follows the call before YOUR slot and waits the chain's own measured beat.
describe('automatic metronome (no numbers typed)', () => {
  const mk = (extra = {}) => Object.assign({
    you_nums: [4], beat_ms: 2500,
    slots: { 1: { lastAtMs: 0 }, 2: { lastAtMs: 0 }, 3: { lastAtMs: 1000 }, 4: { lastAtMs: 0 } },
  }, extra);
  it('metroAuto: the slot before yours, the measured beat as the wait', () => {
    const { api } = boot({ auto: true });
    expect(api.metroAuto(mk())).toEqual({ after: 3, waitMs: 2500 });
  });
  it('wraps: slot 1 follows the last slot; the declared beat, then 3 s, stand in for an unmeasured one', () => {
    const { api } = boot({ auto: true });
    expect(api.metroAuto(mk({ you_nums: [1] })).after).toBe(4);
    expect(api.metroAuto(mk({ beat_ms: null, declared_beat_ms: 4000 })).waitMs).toBe(4000);
    expect(api.metroAuto(mk({ beat_ms: null })).waitMs).toBe(3000);
  });
  it('nothing to follow without a slot of your own or a second slot', () => {
    const { api } = boot({ auto: true });
    expect(api.metroAuto(mk({ you_nums: [] }))).toBeNull();
    expect(api.metroAuto({ you_nums: [1], slots: { 1: {} } })).toBeNull();
    expect(api.metroAuto(null)).toBeNull();
  });
  it('runs the count off the beat with no saved settings: call before yours, then GO one beat later', () => {
    const { api, el } = boot({ auto: true });
    expect(api.M).toMatchObject({ on: true, after: null, waitMs: null });
    api.metroUpdate(mk(), 1200);
    expect(el.className).toBe('metro count');
    expect(el.textContent).toBe('♩ #3 called · 2.3s');
    api.metroUpdate(mk(), 3600);
    expect(el.className).toBe('metro go');
  });
  it('with Watch off and no slot of your own it says why, never blank', () => {
    const { api, el } = boot({ auto: true });
    api.M.watch = false;
    api.metroUpdate(mk({ you_nums: [] }), 1200);
    expect(el.textContent).toBe('♩ not in the chain · tick Watch');
  });
  it('no chain yet says what it waits for', () => {
    const { api, el } = boot({ auto: true });
    api.metroUpdate(null, 1200);
    expect(el.textContent).toBe('♩ waiting for a CH chain · Test in ⚙');
    api.metroUpdate({ slots: { 1: { lastAtMs: 1000 } } }, 1200);
    expect(el.textContent).toBe('♩ waiting for a 2nd healer');
  });
  it('a typed number still overrides', () => {
    const { api, el } = boot({ after: 2, wait: 3 });
    api.metroUpdate(mk(), 1200);   // slot 3 called, but the override follows 2
    expect(el.textContent).toBe('♩ waiting for #2 · 3.0s after');
  });
});

// FB-144 (a member, 2026-12-11): "This can't be empty for CH metronome. There should be a 'test metronome' or toggle on as well
// for nonhealers to watch the chain go off."
describe('watch mode and the test chain', () => {
  const mk = () => ({ you_nums: [], beat_ms: 2500, slots: { 1: { lastAtMs: 0 }, 2: { lastAtMs: 1000 }, 3: { lastAtMs: 0 } } });
  it('a non-healer follows the call that just landed and counts one beat to the next', () => {
    const { api, el } = boot({ auto: true });
    expect(api.metroWatch(mk())).toEqual({ after: 2, waitMs: 2500 });
    api.metroUpdate(mk(), 1200);
    expect(el.className).toBe('metro count');
    expect(el.textContent).toBe('♩ #2 called · 2.3s');
    api.metroUpdate(mk(), 3600);
    expect(el.textContent).toBe('NEXT');
  });
  it('a chain you own a slot in still says GO', () => {
    const { api, el } = boot({ auto: true });
    api.metroUpdate(Object.assign(mk(), { you_nums: [3] }), 3600 - 2400);
    api.metroUpdate(Object.assign(mk(), { you_nums: [3] }), 3600);
    expect(el.textContent).toBe('GO');
  });
  it('the test chain runs with the metronome off, ignores typed overrides, then ends', () => {
    const { api, el } = boot({ on: false, after: 9, wait: 1 });
    api.M.testAt = 100000;
    const c = api.metroTestChain(100000 + 7000);   // calls 0,1,2 landed: slots 1,2,3
    expect(Object.keys(c.slots).map((k) => c.slots[k].lastAtMs > 0)).toEqual([true, true, true, false]);
    api.metroUpdate(null, 100000 + 6100);          // slot 3 called at +6000, you are #4
    expect(el.style.display).toBe('block');
    expect(el.textContent).toBe('♩ TEST #3 called · 2.9s');
    api.metroUpdate(null, 100000 + 15000);
    expect(el.style.display).toBe('none');
    expect(api.M.testAt).toBe(0);
  });
  it('the page has the Watch box and the Test button, and nothing in the test path sends', () => {
    expect(SRC).toMatch(/<input id="metroWatch" type="checkbox" checked \/> Watch/);
    expect(SRC).toMatch(/<button id="metroTest"[^>]*>Test metronome<\/button>/);
    const test = stripJs(BLOCK + UPDATE);
    expect(test).not.toMatch(/fetch|mimic\.|sendBeacon|XMLHttpRequest/);
  });
});
