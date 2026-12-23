// @vitest-environment jsdom
// A time (or day code) typed but not confirmed lands in the cell it was typed in, whatever is clicked next: a + or × on a row or
// trip, the sort menu, a dot in the speed strip (review 8, backlog 153). From the kept probe VD-commit.
import { describe, it, expect, beforeEach } from 'vitest';
import { setup, load43, click, rightClick, press, type, td, dc, rowPlus, rowX, colPlus, colX, times, grid, q } from './grid-driver.js';
beforeEach(() => { setup(); load43(); });
const log = (/** @type {string} */ _l) => {};
const editing = () => { click(td(2, 1)); type('1111'); };

describe('D-1: a time being typed at stop C, trip 2 (0820)', () => {
  it('control: click another cell', () => { editing(); click(td(0, 0)); log('cell'); expect(grid.cols[1].cells[2].time).toBe('1111'); });
  it('+ above the first row', () => { editing(); click(rowPlus(0)); log('+row, after click'); click(td(4, 2)); log('+row, after next click'); expect(grid.cols[1].cells[3]?.time).toBe('1111'); });
  it('+ at the bottom', () => { editing(); click(/** @type {any} */ (document.querySelector('.g-row-bot .g-ibtn-end'))); click(td(0, 2)); log('+end'); expect(grid.cols[1].cells[2]?.time).toBe('1111'); });
  it('x on a row above', () => { editing(); click(rowX(0)); log('xrow, after click'); press('Enter'); log('xrow, after Enter'); expect(grid.cols[1].cells[1]?.time).toBe('1111'); });
  it('x on the row being typed in', () => { editing(); click(rowX(2)); log('xrow same, after click'); press('Enter'); log('xrow same, after Enter'); expect(times()[1]).toBe('0800 0810 0830'); });
  it('x on a row below', () => { editing(); click(rowX(3)); press('Enter'); log('xrow below'); expect(times()[1]).toBe('0800 0810 1111'); });
  it('+ on a trip to the left', () => { editing(); click(colPlus(0)); press('Enter'); log('+col'); expect(grid.cols[2].cells[2]?.time).toBe('1111'); });
  it('x on a trip to the left', () => { editing(); click(colX(0)); log('xcol, after click'); press('Enter'); log('xcol, after Enter'); expect(times()[0]).toBe('0800 0810 1111 0830'); });
  it('x on the trip being typed in', () => { editing(); click(colX(1)); press('Enter'); log('xcol same'); expect(times()[1]).toBe('0900 0910 0920 0930'); });
  it('sort from the day-code menu', () => { editing(); rightClick(dc(2)); click(q('#gc-sort-time')); log('sort, after click'); press('Enter'); log('sort, after Enter'); expect(times()[0]).toBe('0700 0710 0720 0730'); });
  it('a dot in the speed strip', () => {
    editing();
    const dots = [...document.querySelectorAll('#speed-strip .sp-dot')];
    expect(dots.length).toBe(4);
    click(dots[0]); log('dot, after click'); press('Enter'); log('dot, after Enter'); expect(times()[1]).toBe('0800 0810 1111 0830');
  });
  it('a day code being typed, x on a trip to the left', () => {
    grid.cols[1].dayCode = '6'; grid.cols[2].dayCode = '7';
    click(dc(1)); type('DX67'); click(colX(0)); log('dc, after click'); press('Enter'); log('dc, after Enter'); expect(grid.cols.map((c) => c.dayCode)).toEqual(['DX67', '7']);
  });
  it('a day code being typed, + on a row / x on a row / x same column', () => {
    click(dc(1)); type('DX67'); click(rowPlus(0)); log('dc +row, after'); press('Enter'); click(td(0, 0)); log('dc +row, later'); expect(grid.cols[1].dayCode).toBe('DX67');
  });
  it('a time being typed, right-click a day code, then day-code helper / Esc', () => { editing(); rightClick(dc(2)); press('Escape'); log('dc ctx+Esc'); press('Escape'); log('Esc2'); click(td(0, 0)); log('later'); expect(grid.cols[1].cells[2]?.time).toBe('1111'); });
  it('selection after deleting before it (not typing)', () => { click(td(2, 1)); click(colX(0)); console.log('anchor', q('#tbl .is-anchor')?.dataset.r, q('#tbl .is-anchor')?.dataset.c, q('#tbl .is-anchor')?.textContent); });
});
