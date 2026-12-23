// @vitest-environment jsdom
// a and p only on the stops in between, applied when the trip is finished (review 9, backlog 153): while you work in a column the
// time before an emptied end, or the time typed last, keeps its a or p; leaving the column (or saving) applies the rule.
import { describe, it, expect, beforeEach } from 'vitest';
import { setup, click, press, type, paste, td, dc, times, grid, loadGrid, stop, cell, col } from './grid-driver.js';
import { gridData } from '../../src/ui/grid.js';

beforeEach(() => { setup(); });
const stops = (/** @type {number} */ n) => ['A', 'B', 'C', 'E', 'F', 'G'].slice(0, n).map((s, i) => stop(s, 'q' + (i + 1)));
const suffixes = (/** @type {number} */ ci = 0) => grid.cols[ci].cells.map((c) => c?.suffix ?? '');
const two = () => loadGrid({ stops: stops(4), cols: [col(['0700', '0710', cell('0720', { suffix: 'p' }), '0730']), col(['0800', '0810', '0820', '0830'])] });

describe('an end that is emptied or not yet typed does not take the a or p of the time before it', () => {
  it('delete the last time, type a new one: the p stays on the time between', () => {
    two(); click(td(3, 0)); press('Delete');
    expect(suffixes()).toEqual(['', '', 'p', '']);
    type('0735'); press('Enter');
    expect(suffixes()).toEqual(['', '', 'p', '']); expect(times()[0]).toBe('0700 0710 0720p 0735');
  });
  it('a new trip typed from the top: 0710p keeps its p when 0720 follows', () => {
    loadGrid({ stops: stops(3), cols: [col([null, null, null]), col(['0800', '0810', '0820'])] });
    click(td(0, 0)); for (const s of ['0700', '0710p', '0720']) { type(s); press('Enter'); }
    expect(suffixes()).toEqual(['', 'p', '']); // the p of 0710 stays, 0720 is the end
    expect(times()[0]).toBe('0700 0710p 0720');
  });
  it('the two end cells cleared and two new ones pasted: the p stays', () => {
    loadGrid({ stops: stops(5), cols: [col(['0700', '0710', cell('0720', { suffix: 'p' }), '0730', '0740'])] });
    click(td(3, 0)); press('ArrowDown', { shiftKey: true }); press('Delete');
    paste('0731\n0741');
    expect(suffixes()).toEqual(['', '', 'p', '', '']);
  });
  it('the first time deleted: the next one keeps its p while you are in the column', () => {
    loadGrid({ stops: stops(4), cols: [col(['0700', cell('0710', { suffix: 'p' }), '0720', '0730']), col(['0800', '0810', '0820', '0830'])] });
    click(td(0, 0)); press('Delete'); expect(suffixes()).toEqual(['', 'p', '', '']);
    type('0705'); press('Enter'); expect(suffixes()).toEqual(['', 'p', '', '']);
  });
});

describe('the rule is applied when the trip is finished', () => {
  it('leaving the column takes the a or p off the ends', () => {
    two(); click(td(3, 0)); press('Delete');
    expect(suffixes()).toEqual(['', '', 'p', '']); // 0720p is the end for now
    click(td(0, 1));
    expect(suffixes()).toEqual(['', '', '', '']);
    expect(td(2, 0).textContent).not.toContain('p');
  });
  it('typed a or p on a last stop shows while you are there and is gone when you leave', () => {
    two(); click(td(3, 0)); type('0735a'); press('Enter');
    expect(suffixes()).toEqual(['', '', 'p', 'a'].map((s, i) => (i === 3 ? 'a' : s)));
    click(dc(0)); // the day code row: not in the times any more
    expect(suffixes()).toEqual(['', '', 'p', '']);
  });
  it('what is saved never has an a or p on an end, also while the column is still selected', () => {
    two(); click(td(3, 0)); press('Delete');
    expect(suffixes()).toEqual(['', '', 'p', '']);
    expect(gridData().cols[0].cells.map((c) => c?.suffix ?? '')).toEqual(['', '', '', '']);
    expect(suffixes()).toEqual(['', '', 'p', '']); // the table itself is not changed by that copy
  });
  it('a file with an a or p on an end is tidied when it opens', () => {
    loadGrid({ stops: stops(3), cols: [col([cell('0700', { suffix: 'a' }), cell('0710', { suffix: 'p' }), cell('0720', { suffix: 'a' })])] });
    expect(suffixes()).toEqual(['', 'p', '']);
  });
});
