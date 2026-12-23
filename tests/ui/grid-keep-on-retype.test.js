// @vitest-environment jsdom
// A retyped or pasted time and what stays with the cell (review 12 and 13, backlog 153): the "next day" mark only while the time
// really follows the one above by less than a day, and an interchange stays when a time is pasted over it, as when it is typed.
import { describe, it, expect, beforeEach } from 'vitest';
import { setup, click, press, type, paste, td, times, grid, loadGrid, stop, cell, col } from './grid-driver.js';

beforeEach(() => { setup(); });
const stops = (/** @type {number} */ n) => ['A', 'B', 'C', 'E', 'F', 'G'].slice(0, n).map((s, i) => stop(s, 'q' + (i + 1)));

describe('the next day mark of a retyped or pasted time (review 12)', () => {
  const night = () => loadGrid({ stops: stops(4), cols: [col(['2340', '2355', cell('0010', { dayOffset: 1 }), cell('0020', { dayOffset: 1 })])] });
  it('typed an hour earlier: the times that were after midnight are not +1 any more', () => {
    night(); click(td(0, 0)); for (const s of ['2240', '2255', '2310', '2320']) { type(s); press('Enter'); }
    expect(times()[0]).toBe('2240 2255 2310 2320');
  });
  it('a daytime column pasted over it', () => {
    night(); click(td(0, 0)); paste('0800\n0810\n0820\n0830');
    expect(times()[0]).toBe('0800 0810 0820 0830');
  });
  it('0010 retyped as 0012 stays after midnight', () => {
    night(); click(td(2, 0)); type('0012'); press('Enter');
    expect(times()[0]).toBe('2340 2355 0012+1 0020+1');
  });
  it('a pasted 0012 over 0010 stays after midnight too', () => {
    night(); click(td(2, 0)); paste('0012');
    expect(times()[0]).toBe('2340 2355 0012+1 0020+1');
  });
  it('the first time of a trip that starts after midnight keeps its day mark when retyped', () => {
    loadGrid({ stops: stops(3), cols: [col([cell('0010', { dayOffset: 1 }), cell('0020', { dayOffset: 1 }), cell('0030', { dayOffset: 1 })])] });
    click(td(0, 0)); type('0015'); press('Enter');
    expect(times()[0]).toBe('0015+1 0020+1 0030+1');
  });
  it('a copy from inside Nepos brings its own day mark', () => {
    loadGrid({ stops: stops(2), cols: [col([cell('0010', { dayOffset: 1 }), cell('0020', { dayOffset: 1 })]), col(['0800', '0810'])] });
    click(td(0, 0)); press('ArrowDown', { shiftKey: true }); press('c', { ctrlKey: true });
    click(td(0, 1)); paste('0010\n0020');
    expect(times()[1]).toBe('0010+1 0020+1');
  });
});

describe('an interchange stays when a time is pasted over it (review 13)', () => {
  const load = () => loadGrid({ stops: stops(2), cols: [col([cell('0700'), cell('0710', { note: 'N', interchange: { targetC: 1, targetR: 0, type: 'guaranteed', maxWait: 7 } })]), col(['0715', '0730'])] });
  const ix = () => grid.cols[0].cells[1].interchange;
  it('typed', () => { load(); click(td(1, 0)); type('0711'); press('Enter'); expect(ix()?.maxWait).toBe(7); });
  it('pasted text', () => { load(); click(td(1, 0)); paste('0711'); expect(ix()?.maxWait).toBe(7); expect(grid.cols[0].cells[1].note).toBe('N'); });
  it('a pasted copy made in Nepos', () => { load(); click(td(0, 1)); press('c', { ctrlKey: true }); click(td(1, 0)); paste('0715'); expect(ix()?.maxWait).toBe(7); expect(grid.cols[0].cells[1].time).toBe('0715'); });
  it('the interchange of the cell that was copied does not come along', () => {
    load(); click(td(1, 0)); press('c', { ctrlKey: true }); click(td(0, 1)); paste('0710');
    expect(grid.cols[1].cells[0].interchange ?? null).toBeNull();
  });
});
