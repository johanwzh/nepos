// @vitest-environment jsdom
// a and p only on the stops in between (review 9, backlog 153; changed by the user 24 December 2026, point 4): the time that was just
// confirmed (Enter, an arrow, a click elsewhere, a paste) loses its a or p at once if it is the trip's first or last time; only that time is
// looked at, so the time before an emptied end keeps its letter while you work in the column; leaving the column and saving tidy the rest.
import { describe, it, expect, beforeEach } from 'vitest';
import { setup, click, press, type, paste, td, dc, times, grid, loadGrid, stop, cell, col } from './grid-driver.js';
import { gridData, markGridClean } from '../../src/ui/grid.js';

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
  it('a new trip typed from the top: a p typed on the time that is the last so far goes on Enter; one typed after the times stays', () => {
    loadGrid({ stops: stops(4), cols: [col([null, null, null, null]), col(['0800', '0810', '0820', '0830'])] });
    click(td(0, 0)); for (const s of ['0700', '0710p']) { type(s); press('Enter'); }
    expect(suffixes()).toEqual(['', '', '', '']); // 0710p was the last time so far: its p goes at once (user 2026-12-24)
    for (const s of ['0720', '0730']) { type(s); press('Enter'); }
    click(td(1, 0)); type('0715p'); press('Enter'); // the p applied afterwards, on a stop in between
    expect(suffixes()).toEqual(['', 'p', '', '']);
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
  it('a or p typed on a last stop is gone when the time is confirmed, not when the column is left', () => {
    two(); click(td(3, 0)); type('0735a'); press('Enter');
    expect(suffixes()).toEqual(['', '', 'p', '']); // gone on Enter, the cursor is still in the column
    expect(times()[0]).toBe('0700 0710 0720p 0735');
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

describe('a time is finished when it is confirmed (point 4, user 24 December 2026)', () => {
  it('a typed on the first time goes on Enter', () => {
    two(); click(td(0, 0)); type('0655a'); press('Enter');
    expect(suffixes()).toEqual(['', '', 'p', '']); expect(times()[0]).toBe('0655 0710 0720p 0730');
  });
  it('a time in between keeps its a or p on Enter', () => {
    two(); click(td(1, 0)); type('0715a'); press('Enter');
    expect(suffixes()).toEqual(['', 'a', 'p', '']);
  });
  it('an arrow key and a click elsewhere confirm the time too', () => {
    two(); click(td(3, 0)); type('0735p'); press('ArrowUp');
    expect(suffixes()).toEqual(['', '', 'p', '']);
    click(td(3, 0)); type('0736a'); click(td(0, 1));
    expect(suffixes()).toEqual(['', '', 'p', '']); expect(times()[0]).toBe('0700 0710 0720p 0736');
  });
  it('only the confirmed time is looked at: deleting the last time leaves the p above it, typing a new last time takes only its own letter', () => {
    two(); click(td(3, 0)); press('Delete');
    expect(suffixes()).toEqual(['', '', 'p', '']);
    type('0735a'); press('Enter');
    expect(suffixes()).toEqual(['', '', 'p', '']); expect(times()[0]).toBe('0700 0710 0720p 0735');
  });
  it('a pasted time that is the first or last of its trip loses its letter, a pasted time in between keeps it', () => {
    two(); click(td(3, 0)); paste('0735p');
    expect(suffixes()).toEqual(['', '', 'p', '']);
    expect(td(3, 0).textContent).not.toContain('p'); // and the drawing agrees
    click(td(1, 0)); paste('0715a');
    expect(suffixes()).toEqual(['', 'a', 'p', '']);
  });
  it('after Save the screen shows what was saved: the letter on a time that became an end is gone, in the table and in the file text', () => {
    two(); click(td(3, 0)); press('Delete');
    expect(suffixes()).toEqual(['', '', 'p', '']); // on screen while the marker is in the column
    markGridClean(); // what Save does when the file is written
    expect(suffixes()).toEqual(['', '', '', '']);
    expect(td(2, 0).textContent).not.toContain('p');
    expect(gridData().cols[0].cells.map((c) => c?.suffix ?? '')).toEqual(['', '', '', '']);
  });
});
