// @vitest-environment jsdom
// Point 4b of the user's 15 (backlog 153): Space in the timetable. Enter confirms and steps down; Space confirms and steps right; Shift reverses
// (Shift+Enter up, Shift+Space left). Space never scrolls the page. Where text is typed (a stop name, a note, a trip number without numbering
// rules) it stays a space; on a focused button or link it is theirs, as Enter is.
import { describe, it, expect, beforeEach } from 'vitest';
import { setup, load43, click, press, type, td, dc, name, times, grid, loadGrid } from './grid-driver.js';
import { STRINGS } from '../../src/i18n/strings.js';
import { setTool } from '../../src/ui/power-tools.js';

beforeEach(() => { setup(); load43(); });
const anchored = (/** @type {number} */ r, /** @type {number} */ c) => td(r, c).classList.contains('is-anchor');
const editing = () => document.querySelectorAll('#tbl .is-edit').length;
/** Press and say whether the page's own handling (scrolling) was left alone: false = prevented. */
const scrolls = (/** @type {string} */ key, opts = {}) => press(key, opts);

describe('Space on a selected time steps right, Shift+Space left, Shift+Enter up', () => {
  it('right, with nothing opened or changed, and the page does not scroll', () => {
    click(td(1, 0));
    expect(scrolls(' ')).toBe(false);
    expect(anchored(1, 1)).toBe(true); expect(editing()).toBe(0);
    expect(times()).toEqual(['0700 0710 0720 0730', '0800 0810 0820 0830', '0900 0910 0920 0930']);
  });
  it('Shift+Space is left, and Shift+Enter is up', () => {
    click(td(2, 2));
    expect(scrolls(' ', { shiftKey: true })).toBe(false); expect(anchored(2, 1)).toBe(true);
    expect(scrolls('Enter', { shiftKey: true })).toBe(false); expect(anchored(1, 1)).toBe(true);
    press('Enter'); expect(anchored(2, 1)).toBe(true); // plain Enter is still down
  });
  it('on the last column it stays, and the page still does not scroll', () => {
    click(td(1, 2));
    expect(scrolls(' ')).toBe(false); expect(anchored(1, 2)).toBe(true);
  });
});

describe('Space and Shift+Enter while a time is typed', () => {
  it('Space confirms the time and steps right', () => {
    click(td(1, 0)); type('0715');
    expect(scrolls(' ')).toBe(false);
    expect(times()[0]).toBe('0700 0715 0720 0730'); expect(anchored(1, 1)).toBe(true);
  });
  it('Shift+Space confirms and steps left; Shift+Enter confirms and steps up', () => {
    click(td(1, 1)); type('0815'); press(' ', { shiftKey: true });
    expect(times()[1]).toBe('0800 0815 0820 0830'); expect(anchored(1, 0)).toBe(true);
    click(td(2, 1)); type('0825'); press('Enter', { shiftKey: true });
    expect(times()[1]).toBe('0800 0815 0825 0830'); expect(anchored(1, 1)).toBe(true);
  });
});

describe('Space in the other rows of the table', () => {
  it('a line open read-only: Space steps right and Enter down, and nothing scrolls', () => {
    loadGrid({ stops: grid.stops, cols: grid.cols }, { readOnly: true });
    click(td(1, 0));
    expect(scrolls(' ')).toBe(false); expect(anchored(1, 1)).toBe(true);
    expect(scrolls('Enter')).toBe(false); expect(anchored(2, 1)).toBe(true);
    expect(scrolls(' ', { shiftKey: true })).toBe(false); expect(anchored(2, 0)).toBe(true);
  });
  it('the day-code row: Space steps right, Shift+Space left; typing a day code then Space confirms it and steps right', () => {
    click(dc(0));
    expect(scrolls(' ')).toBe(false); expect(dc(1).classList.contains('dc-sel')).toBe(true);
    expect(scrolls(' ', { shiftKey: true })).toBe(false); expect(dc(0).classList.contains('dc-sel')).toBe(true);
    type('D'); // starts editing the code
    expect(dc(0).classList.contains('dc-edit')).toBe(true);
    expect(scrolls(' ')).toBe(false);
    expect(dc(0).classList.contains('dc-edit')).toBe(false); expect(dc(1).classList.contains('dc-sel')).toBe(true);
  });
  it('the trip-number row: Space steps right when nothing is typed, and is a space in a free number', () => {
    loadGrid({ stops: grid.stops, cols: grid.cols, tripRow: true });
    click(dc(0)); press('ArrowDown'); // into the trip-number row
    expect(scrolls(' ')).toBe(false);
    type('A B'); press('Enter'); // typed in the column Space stepped to, and the Space in it is a space
    expect(grid.cols[1].tripNo).toBe('A B');
  });
  it('the stop column: Space goes into the times (it does not start a name with a space)', () => {
    click(name(1));
    expect(scrolls(' ')).toBe(false);
    expect(document.querySelector('#tbl .g-td-name input')).toBeNull();
    expect(anchored(1, 0)).toBe(true);
  });
});

describe('where Space is not a step', () => {
  it('on a focused button it is the button\'s own (not taken, not moved)', () => {
    click(td(1, 0));
    const b = document.createElement('button'); document.body.appendChild(b); b.focus();
    const ok = b.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
    expect(ok).toBe(true); expect(anchored(1, 0)).toBe(true);
    b.remove();
  });
  it('with a power tool open the table is locked: Space does nothing and does not scroll', () => {
    click(td(1, 0)); setTool('intervals');
    expect(scrolls(' ')).toBe(false); expect(anchored(1, 0)).toBe(true);
    setTool('');
  });
});

describe('the shortcut list in Help names Enter and Space (both languages)', () => {
  for (const lang of /** @type {const} */ (['en', 'no'])) {
    it(lang, () => {
      const rows = /** @type {string[][]} */ (STRINGS[lang].helpKeys);
      const keys = rows.map((r) => r[0]);
      expect(keys).toContain('Enter');
      const space = rows.find((r) => /^(Space|Mellomrom)\b/.test(r[0]));
      expect(space, 'a Space row').toBeTruthy();
      expect(rows.find((r) => r[0] === 'Enter')?.[1]).toMatch(/Shift/);
      expect(space?.[1]).toMatch(/Shift/);
    });
  }
});
