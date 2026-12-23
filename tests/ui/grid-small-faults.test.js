// @vitest-environment jsdom
// The smaller faults of the timetable editor (review 44, backlog 153): Unpack leaves the selection in the table, a destination undo
// is dropped when the rows changed, a box left open closes when the table changes under it, Delete on several stop names empties all.
import { describe, it, expect, beforeEach } from 'vitest';
import { setup, load43, click, rightClick, press, type, td, dc, name, rowPlus, rowX, colPlus, colX, times, grid, q, loadGrid, stop, col } from './grid-driver.js';
import { setTool } from '../../src/ui/power-tools.js';
import { toggleDestColumns, destColumnsOpen } from '../../src/ui/dest-columns.js';
import { onGridRender } from '../../src/ui/grid.js';

let renders = 0, counting = false;

beforeEach(() => { setup(); if (!counting) { onGridRender(() => { renders++; }); counting = true; } if (destColumnsOpen()) toggleDestColumns(); load43(); });
const stops = (/** @type {number} */ n) => ['A', 'B', 'C', 'E', 'F', 'G'].slice(0, n).map((s, i) => stop(s, 'q' + (i + 1)));
const dests = () => grid.cols[0].dests.map((d) => d?.text ?? null);

describe('Unpack leaves the selection in the table', () => {
  for (const at of ['end', 'band', 'parent']) it(`from the ${at} column`, () => {
    loadGrid({ stops: stops(2), cols: [col(['0800', '0830'], { block: { every: 30, span: 120 } }), col(['1200', '1230'])] });
    setTool('intervals');
    const ci = at === 'parent' ? 0 : grid.cols.findIndex((c) => c.virt === at);
    click(td(0, ci));
    click(q('.pt-unpack')); setTool('');
    expect(q('#tbl .is-anchor')).not.toBeNull();
    type('0901'); press('Enter');
    expect(times().some((t) => t.includes('0901'))).toBe(true);
  });
});

describe('Ctrl+Z on destinations after the rows changed', () => {
  it('a row added and another deleted: the old undo is dropped, the destination stays on its stop', () => {
    grid.cols[0].dests[1] = { text: 'B-way', vias: [] };
    if (!destColumnsOpen()) toggleDestColumns();
    click(q('.cw-dest[data-dr="2"][data-dc="0"]'));
    press('Delete'); // a destination action: takes the undo step
    click(rowPlus(0)); click(rowX(4));
    expect(grid.stops.map((s) => s.name)).toEqual(['', 'A', 'B', 'C']); expect(dests()).toEqual([null, null, 'B-way', null]);
    click(q('.cw-dest[data-dr="1"][data-dc="0"]')); press('z', { ctrlKey: true });
    expect(dests()).toEqual([null, null, 'B-way', null]);
  });
  it('without a change of rows, Ctrl+Z still undoes', () => {
    if (!destColumnsOpen()) toggleDestColumns();
    grid.cols[0].dests[1] = { text: 'B-way', vias: [] };
    click(q('.cw-dest[data-dr="1"][data-dc="0"]')); press('Delete');
    expect(dests()[1]).toBeNull();
    press('z', { ctrlKey: true });
    expect(dests()[1]).toBe('B-way');
  });
});

describe('a box left open closes when the table changes under it', () => {
  it('the day code helper, then a trip is added: the box is gone and no other trip gets the code', () => {
    rightClick(dc(1)); click(q('#gc-dc-days')); expect(q('.float-box')).not.toBeNull();
    const before = grid.cols.map((c) => [c.uid, c.dayCode]);
    click(colPlus(0));
    expect(q('.float-box')).toBeNull();
    for (const [uid, code] of before) expect(grid.cols.find((c) => c.uid === uid)?.dayCode).toBe(code); // none of the old trips changed
  });
  it('a note box, then its trip is deleted: no note lands on another trip', () => {
    click(td(1, 1)); press('F7'); /** @type {HTMLInputElement} */ (q('.float-box .note-text')).value = 'Hello';
    click(colX(1));
    expect(q('.float-box')).toBeNull();
    expect(grid.cols.flatMap((c) => c.cells.map((x) => x?.note ?? '')).join('')).toBe('');
  });
  it('a box stays open when only the selection moves', () => {
    click(td(1, 1)); press('F7'); click(td(2, 1));
    expect(q('.float-box')).not.toBeNull();
  });
});

describe('Delete on several stop names', () => {
  it('empties every selected stop, not only the first', () => {
    click(name(0)); click(name(2), { shiftKey: true }); press('Delete');
    expect(grid.stops.map((s) => `${s.name}/${s.stopId}`)).toEqual(['/null', '/null', '/null', 'E/q4']);
  });
  it('a waiting stop: deleting its departure row empties both of its rows', () => {
    loadGrid({ stops: [stop('A', 'q1'), stop('B', 'q2', { isDwellArr: true }), stop('B', 'q2'), stop('C', 'q3')], cols: [col(['0700', '0710', '0712', '0720'])] });
    click(name(2)); press('Delete');
    expect(grid.stops.map((s) => `${s.name}/${s.stopId}`)).toEqual(['A/q1', '/null', '/null', 'C/q3']);
  });
  it('one stop still works', () => {
    click(name(1)); press('Delete');
    expect(grid.stops.map((s) => s.name)).toEqual(['A', '', 'C', 'E']);
  });
});

describe('deleting several rows or trips draws the table once (review 45)', () => {
  it('three rows', () => {
    loadGrid({ stops: stops(5), cols: [col(['0700', '0710', '0720', '0730', '0740'])] });
    click(name(0)); click(name(2), { shiftKey: true }); renders = 0; click(rowX(1));
    expect(grid.stops.length).toBe(2); expect(renders).toBe(1);
  });
  it('one row, as before', () => {
    renders = 0; click(rowX(1));
    expect(grid.stops.length).toBe(3); expect(renders).toBe(1);
  });
  it('three trips', () => {
    loadGrid({ stops: stops(2), cols: [0, 1, 2, 3].map(() => col(['0800', '0830'])) });
    click(dc(0)); click(dc(2), { shiftKey: true }); renders = 0; click(colX(1));
    expect(grid.cols.length).toBe(1); expect(renders).toBe(1);
  });
});
