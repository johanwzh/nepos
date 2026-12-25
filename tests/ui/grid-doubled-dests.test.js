// @vitest-environment jsdom
// A destination change follows its stop when two calls become one or one becomes two (point 8, 25 December 2026): the same stop twice in a row is one
// stop, whose row is the later one. Every edit that merges or splits the pair leaves the change on the stop's row, so Save always works
// and keeps it (before: "Ikke lagret … #DSK ville blitt endret eller gått tapt ved lagring").
import { describe, it, expect, beforeEach } from 'vitest';
import { setup, click, press, type, paste, td, rowX, grid, loadGrid, stop, cell, col, tick } from './grid-driver.js';
import { gridData, setStopOnRow } from '../../src/ui/grid.js';
import { parseERN } from '../../src/core/ern/parse.js';
import { serializeERN } from '../../src/core/ern/serialize.js';
import { findLostRecords } from '../../src/core/integrity/roundtrip.js';
import { checkRouteFile } from '../../src/core/integrity/check.js';
import { ern } from '../core/netex/review-c-helpers.js';

const Q = ['q1', 'q2', 'q3', 'q4'];
const d = (/** @type {string} */ text) => ({ text, vias: [] });
/** Rows: S (q4), A (q1), X (q2, passed), A (q1), C (q3). A trip that has times on rows 1 and 3 calls twice in a row at A. */
const rows = () => [stop('S', 'q4'), stop('A', 'q1'), stop('X', 'q2'), stop('A', 'q1'), stop('C', 'q3')];
const trip = (/** @type {(string | null)[]} */ t) => /** @type {any} */ (col)(t.map((x) => x ?? null).map((x) => (x === null ? null : cell(x))), { dest: d('Oslo'), dests: [null, null, null, null, null] });
const both = () => ['0650', '0700', null, '0713', '0720'];
const dests = (ci = 0) => /** @type {any} */ (grid.cols[ci]).dests.map((/** @type {any} */ x) => x?.text ?? null);

beforeEach(() => { setup(); try { localStorage.removeItem('nepos.destOpen'); } catch { /* none */ } if (document.querySelector('.cw-dest')) press('d', { altKey: true }); });

/** What Save writes: the grid's data in a parsed file, serialized, then read by the project check. */
function save() {
  const text0 = ern({ rows: [3, 0, 1, 0, 2], cols: grid.cols.map(() => ({ t: ['0650', '0700', '', '0713', '0720'] })), extra: ['#DST;2;Bergen;', '#DST;3;Stavanger;'] });
  const rs = parseERN(text0);
  const per = rs.periods[0];
  const g = rs.grids[`${per.id}:${per.setId}`];
  Object.assign(g, gridData());
  const text = serializeERN(rs, '50', { delivery: { name: 'T', codespace: 'TST' } });
  return { text, lost: findLostRecords(text), status: checkRouteFile(text).status, dsk: text.split(/\r?\n/).filter((l) => l.startsWith('#DSK')) };
}
const saveWorks = () => { const s = save(); expect(s.lost).toEqual([]); expect(s.status).not.toBe('damaged'); return s; };
const withChangeOn = (/** @type {number} */ r, /** @type {(string | null)[]} */ t, name = 'Bergen') => {
  const c = trip(t); c.dests[r] = d(name);
  loadGrid({ stops: rows(), cols: [c, trip(both())] });
};
const destCell = (r, c) => /** @type {HTMLElement} */ (document.querySelector(`.cw-dest[data-dr="${r}"][data-dc="${c}"]`));
const typeDest = (r, s) => {
  if (!document.querySelector('.cw-dest')) press('d', { altKey: true }); // the destination columns
  destCell(r, 0).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'D', bubbles: true }));
  const box = /** @type {HTMLInputElement} */ (document.querySelector('.dest-box .de-text'));
  box.value = s; box.dispatchEvent(new Event('input'));
  box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
};

describe('the reported case: clear the second time, type a change on the first row, type the time back', () => {
  it('Save works and the change is on the stop\'s row', () => {
    loadGrid({ stops: rows(), cols: [trip(both()), trip(both())] });
    click(td(3, 0)); press('Delete'); // one call at A now: the first row
    typeDest(1, 'Bergen');
    expect(dests()).toEqual([null, 'Bergen', null, null, null]);
    expect(saveWorks().dsk).toContain('#DSK;0;1;;2');
    click(td(3, 0)); type('0713'); press('Enter'); // two times again: one call, on the second row
    expect(dests()).toEqual([null, null, null, 'Bergen', null]);
    expect(saveWorks().dsk).toEqual(['#DSK;0;0;;1', '#DSK;0;3;;2', '#DSK;1;0;;1']);
  });
});

describe('every edit that merges the two rows', () => {
  const start = () => withChangeOn(1, ['0650', '0700', null, null, '0720']);
  it('typing a time into the second row', () => {
    start(); click(td(3, 0)); type('0713'); press('Enter');
    expect(dests()).toEqual([null, null, null, 'Bergen', null]); saveWorks();
  });
  it('pasting a time into the second row', () => {
    start(); click(td(3, 0)); paste('0713');
    expect(dests()).toEqual([null, null, null, 'Bergen', null]); saveWorks();
  });
  it('pasting a block over both rows (a trip copied from another column)', () => {
    start(); click(td(0, 1)); press('ArrowDown', { shiftKey: true }); // the other trip is whole; its times go into the first
    click(td(3, 0)); paste('0713\n0722');
    expect(dests()).toEqual([null, null, null, 'Bergen', null]); saveWorks();
  });
  it('typing a time over a | (passed) on the second row', () => {
    start(); click(td(3, 0)); type('|'); press('Enter');
    expect(dests()).toEqual([null, 'Bergen', null, null, null]); // a pass is not a call: nothing merges
    click(td(3, 0)); type('0713'); press('Enter');
    expect(dests()).toEqual([null, null, null, 'Bergen', null]); saveWorks();
  });
  it('Fill in passed stops leaves the change on the call, and the time typed after it merges', () => {
    start();
    /** @type {HTMLElement} */ (document.getElementById('gc-pipes')).click();
    expect(grid.cols[0].cells[3]?.time).toBe('|');
    expect(dests()).toEqual([null, 'Bergen', null, null, null]); saveWorks();
    click(td(3, 0)); type('0713'); press('Enter');
    expect(dests()).toEqual([null, null, null, 'Bergen', null]); saveWorks();
  });
  it('a stop row renamed to the stop of the row above', () => {
    withChangeOn(1, ['0650', '0700', '0705', null, '0720']); // A (row 1), X (row 2), A (row 3, no time): rename X to A
    setStopOnRow(2, { quayId: 'q1', name: 'A', info: undefined });
    expect(dests()).toEqual([null, null, 'Bergen', null, null]); saveWorks();
  });
  it('the first row of the pair removed: the change stays with the stop', () => {
    withChangeOn(1, ['0650', '0700', '0705', null, '0720']);
    setStopOnRow(2, { quayId: 'q1', name: 'A', info: undefined }); // A, A in rows 1 and 2: the change is on row 2 already
    expect(dests()).toEqual([null, null, 'Bergen', null, null]);
    click(rowX(1));
    expect(grid.stops.length).toBe(4); expect(dests()).toEqual([null, 'Bergen', null, null]); saveWorks();
  });
  it('the row the change sits on removed: it goes with its row, as with any stop, and Save works', () => {
    withChangeOn(1, ['0650', '0700', '0705', null, '0720']);
    setStopOnRow(2, { quayId: 'q1', name: 'A', info: undefined });
    click(rowX(2));
    expect(grid.stops.length).toBe(4); expect(dests().filter(Boolean)).toEqual([]); saveWorks();
  });
  it('the time shifter does not move a change off its call', () => {
    start();
    click(td(3, 0)); type('0713'); press('Enter');
    expect(dests()).toEqual([null, null, null, 'Bergen', null]);
    click(td(0, 0)); press('ArrowDown', { shiftKey: true, repeat: 4 }); // select the column's times
    for (let i = 0; i < 4; i++) press('ArrowDown', { shiftKey: true });
    document.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: -100, altKey: true })); // no jog is on: nothing happens, nothing breaks
    expect(dests()).toEqual([null, null, null, 'Bergen', null]); saveWorks();
  });
});

describe('every edit that splits the pair, or clears the time the change sits on', () => {
  const start = () => withChangeOn(3, both()); // loaded: the change is on the second row, the stop's row
  it('Delete on the time the change sits on: it goes to the first row', () => {
    start(); expect(dests()).toEqual([null, null, null, 'Bergen', null]);
    click(td(3, 0)); press('Delete');
    expect(dests()).toEqual([null, 'Bergen', null, null, null]); expect(saveWorks().dsk).toContain('#DSK;0;1;;2');
  });
  it('Backspace on the selected time clears it as Delete does', () => {
    start(); click(td(3, 0)); press('Backspace');
    expect(dests()).toEqual([null, 'Bergen', null, null, null]); saveWorks();
  });
  it('cut (Ctrl+X) on the time the change sits on', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => {} }, configurable: true });
    start(); click(td(3, 0)); press('x', { ctrlKey: true }); await tick(5);
    expect(dests()).toEqual([null, 'Bergen', null, null, null]); saveWorks();
  });
  it('pasting empty cells over it (a block copied in Nepos)', () => {
    const c = trip(['0650', '0700', null, '0713', '0720']); c.dests[3] = d('Bergen');
    loadGrid({ stops: rows(), cols: [c, trip(['0650', '0700', null, null, '0720'])] });
    click(td(1, 1)); press('ArrowDown', { shiftKey: true }); press('ArrowDown', { shiftKey: true }); press('c', { ctrlKey: true }); // 0700 and two empty cells
    click(td(1, 0)); press('ArrowDown', { shiftKey: true }); press('ArrowDown', { shiftKey: true });
    paste('0700\n\n');
    expect(grid.cols[0].cells[3]?.time ?? '').toBe('');
    expect(dests()).toEqual([null, 'Bergen', null, null, null]); saveWorks();
  });
  it('clearing the first time of the pair, change on the second row (the pair is one call on the second row)', () => {
    start(); click(td(1, 0)); press('Delete');
    expect(dests()).toEqual([null, null, null, 'Bergen', null]); saveWorks();
  });
  it('the time of the first row cleared while the change is on the first row of a pair that has none on the second', () => {
    withChangeOn(3, ['0650', '0700', null, '0713', '0720']);
    click(td(3, 0)); press('Delete'); click(td(1, 0)); press('Delete'); // no time at A: the change is on a row nothing serves
    expect(dests().filter(Boolean)).toEqual(['Bergen']); saveWorks();
  });
  it('typing a time into the first row (the second is empty, the change was on the second)', () => {
    withChangeOn(3, [ '0650', null, null, '0713', '0720']);
    click(td(1, 0)); type('0700'); press('Enter');
    expect(dests()).toEqual([null, null, null, 'Bergen', null]); saveWorks();
  });
});

describe('a change on both rows is kept on both; nothing vanishes', () => {
  it('a different change on each row stays where it is when the pair merges, and Save keeps both', () => {
    const c = trip(['0650', '0700', null, null, '0720']); c.dests[1] = d('Bergen'); c.dests[3] = d('Stavanger');
    loadGrid({ stops: rows(), cols: [c, trip(both())] });
    click(td(3, 0)); type('0713'); press('Enter');
    expect(dests()).toEqual([null, 'Bergen', null, 'Stavanger', null]);
    const s = saveWorks();
    expect(s.dsk).toContain('#DSK;0;1;;2'); expect(s.dsk).toContain('#DSK;0;3;;3');
  });
});

describe('a start destination is untouched', () => {
  it('two times at the first stop: the start stays the start (on the first call\'s row)', () => {
    const c = trip([null, '0700', null, null, '0720']); // A is the first stop of this trip
    loadGrid({ stops: rows(), cols: [c, trip(both())] });
    click(td(3, 0)); type('0713'); press('Enter');
    expect(grid.cols[0].dest?.text).toBe('Oslo'); saveWorks();
  });
});
