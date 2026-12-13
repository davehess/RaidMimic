// test/replay-drawer.test.js: replay layout B (DECISIONS §693): a big map and one slide-out raider drawer.
import { describe, it, expect } from 'vitest';
import { readSource, stripJs } from './_source-slice.js';

const board = stripJs(readSource('web/app/spectator/replay/ReplayBoard.tsx'));
const side = stripJs(readSource('web/app/spectator/replay/SidePanel.tsx'));

describe('replay raider drawer', () => {
  it('has a handle button with aria-expanded and aria-controls pointing at the drawer', () => {
    expect(board).toMatch(/aria-expanded=\{drawer\} aria-controls="replay-drawer"/);
    expect(board).toMatch(/<aside id="replay-drawer"/);
  });
  it('remembers open/closed under wp.replay.drawer, in try/catch, and defaults open from 1280px', () => {
    expect(board).toMatch(/localStorage\.getItem\('wp\.replay\.drawer'\)/);
    expect(board).toMatch(/localStorage\.setItem\('wp\.replay\.drawer'/);
    expect(board).toMatch(/min-width: 1280px/);
    expect(board).toMatch(/try \{[^}]*localStorage/);
  });
  it('closes on Escape and gives focus back to the handle', () => {
    expect(board).toMatch(/e\.key === 'Escape'/);
    expect(board).toMatch(/replay-drawer-handle'\)\?\.focus\(\)/);
  });
  it('the map is tall with no 720px cap; the drawer overlays it rather than sitting beside it', () => {
    expect(board).not.toMatch(/max-h-\[720px\]/);
    expect(board).toMatch(/sm:min-h-\[480px\]/);
    expect(board).toMatch(/absolute inset-x-0 bottom-0 [^`]*sm:right-0 sm:top-0[^`]*sm:w-72/);
  });
  it('the old standalone picker box and its toolbar toggle are gone; the picker lives inside the drawer', () => {
    expect(board).not.toMatch(/pickerOpen/);
    const drawerAt = board.indexOf('<aside id="replay-drawer"');
    const drawerEnd = board.indexOf('</aside>', drawerAt);
    const inside = board.slice(drawerAt, drawerEnd);
    for (const needle of ['aria-label="Search raiders"', 'aria-label="Classes"', 'aria-label="Highlighted raiders"', '<SidePanel']) {
      expect(inside).toContain(needle);
      expect(board.split(needle).length - 1).toBe(1);
    }
  });
  it('the side list no longer takes its own column', () => {
    expect(side).not.toMatch(/sm:w-56/);
  });
});
