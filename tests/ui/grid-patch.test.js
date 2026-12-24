// @vitest-environment jsdom
// Backlog 66: typing, moving and committing a time repaint only the cells that change. The picture must be exactly what
// a full redraw draws, and the table must not be rebuilt.
import { describe, it, expect, beforeEach } from 'vitest';
import { loadAppMarkup } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell } from '../../src/ui/shell.js';
import { grid, initGrid, loadGrid, render, onGridChange, onGridRender, selectCell } from '../../src/ui/grid.js';
import { initFootnoteEditor } from '../../src/ui/footnote-editor.js';
import { initPowerTools, setTool } from '../../src/ui/power-tools.js';
import { destColumnsOpen, toggleDestColumns } from '../../src/ui/dest-columns.js';
import { newRouteState } from '../../src/ui/route-state.js';

const stop = (name) => ({ name, stopId: null, bold: false, sep: false, isDwellArr: false, price: null });
const cell = (time, more = {}) => ({ time, dayOffset: 0, suffix: '', interchange: null, ...more });
const col = (cells, more = {}) => ({ dayCode: 'D', note: '', dates: [], uid: crypto.randomUUID(), cells, ...more });
const press = (key, opts = {}) => document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...opts }));
const typeKeys = (s) => [...s].forEach((k) => press(k));
const td = (r, c) => /** @type {HTMLElement} */ (document.querySelector(`#tbl td[data-r="${r}"][data-c="${c}"]`));
const mouse = (el, type, opts = {}) => el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: 1, ...opts }));
const tbl = () => /** @type {HTMLTableElement} */ (document.getElementById('tbl'));

/** The table as text: every element with its classes sorted, empty style attributes dropped, and the interchange chains. */
function picture() {
  const copy = /** @type {HTMLElement} */ (tbl().cloneNode(true));
  for (const el of [copy, ...copy.querySelectorAll('*')]) {
    if (el.getAttribute('class') !== null) el.setAttribute('class', [...el.classList].sort().join(' '));
    if (el.getAttribute('style') === '') el.removeAttribute('style');
  }
  return copy.outerHTML + (document.getElementById('ix-chains')?.innerHTML ?? '');
}
/** What is on screen now must be what a full redraw draws. (The redraw becomes the next step's starting point.) */
function expectAsFullRedraw() {
  const now = picture();
  render();
  expect(now).toBe(picture());
}

let paneRuns = 0;
let changes = 0;
let wired = false;

// 4 stops. Column 0 plain; 1 has a note on row 1 and an interchange from row 2 to column 3 row 3; 2 runs past
// midnight (day marks); 3 is the interchange's target; 4 is a block's first trip (band and end follow).
const table = () => ({
  stops: [stop('A'), stop('B'), stop('C'), stop('D')],
  cols: [
    col([cell('0700'), cell('0710'), cell('0720'), cell('0730')]),
    col([cell('0800'), cell('0810', { note: 'Bytt her' }), cell('0820', { interchange: { targetC: 3, targetR: 3, type: 'guaranteed', maxWait: 5 } }), cell('0830')]),
    col([cell('2350'), cell('2355'), cell('0005', { dayOffset: 1 }), cell('0010', { dayOffset: 1 })]),
    col([cell('0815'), cell('0825'), cell('0830'), cell('0840')]),
    col([cell('0900'), cell('0910'), cell('0920'), cell('0930')], { block: { every: 30, span: 120 } }),
  ],
});
const BLOCK = 4; // the block's first trip; its band columns follow, then the end

beforeEach(() => {
  loadAppMarkup();
  initShell();
  initGrid();
  initPowerTools();
  setTool('');
  if (!wired) { initFootnoteEditor(); onGridRender(() => { paneRuns++; }); wired = true; }
  if (destColumnsOpen()) toggleDestColumns();
  app.routeState = newRouteState('no');
  onGridChange(() => { changes++; });
  loadGrid(table());
  selectCell(0, 0);
  paneRuns = 0;
  changes = 0;
});

describe('the same picture as a full redraw (backlog 66)', () => {
  it('typing a time: each digit, Backspace, a/p, Enter', () => {
    selectCell(1, 0);
    for (const k of ['0', '7', '1', '5', 'Backspace', '2']) { press(k); expectAsFullRedraw(); }
    press('Enter');
    expectAsFullRedraw();
    expect(grid.cols[0].cells[1].time).toBe('0712');
  });

  // (changed 24 December 2026, point 4: the end loses its a or p when the time is confirmed, not when the trip is left; Escape still puts the old time back)
  it('typing on a trip end: its a and p go when the time is confirmed, and the patch paints the same as a full redraw; Escape puts the old time back', () => {
    selectCell(3, 0);
    typeKeys('0735a');
    expectAsFullRedraw();
    press('Enter');
    expectAsFullRedraw();
    expect(grid.cols[0].cells[3].suffix).toBe('');
    selectCell(0, 1);
    expectAsFullRedraw();
    expect(grid.cols[0].cells[3].suffix).toBe('');
    selectCell(3, 0);
    typeKeys('08');
    press('Escape');
    expectAsFullRedraw();
    expect(grid.cols[0].cells[3].time).toBe('0735');
  });

  it('a time past midnight keeps its day mark; one before the stop above is marked', () => {
    selectCell(2, 2);
    typeKeys('0007');
    press('Enter');
    expectAsFullRedraw();
    expect(td(2, 2).classList.contains('g-day')).toBe(true);
    selectCell(1, 0);
    typeKeys('0650'); // earlier than the stop above (07:00)
    press('Enter');
    expectAsFullRedraw();
    expect(td(1, 0).classList.contains('is-dec')).toBe(true);
  });

  it('a time with a note keeps its letter; the block follows its first trip', () => {
    selectCell(1, 1);
    typeKeys('0812');
    press('Enter');
    expectAsFullRedraw();
    expect(grid.cols[1].cells[1].note).toBe('Bytt her');
    selectCell(0, BLOCK);
    typeKeys('0905');
    press('ArrowDown');
    expectAsFullRedraw();
    expect(grid.cols.find((c) => c.virt === 'end')?.cells[0].time).toBe('1105');
  });

  it('moving: arrows, Shift+arrows, onto and away from an interchange', () => {
    selectCell(1, 1);
    for (const [k, shift] of [['ArrowDown', false], ['ArrowRight', false], ['ArrowLeft', false], ['ArrowDown', true], ['ArrowRight', true], ['ArrowUp', false], ['ArrowRight', false], ['ArrowRight', false]]) {
      press(/** @type {string} */ (k), { shiftKey: shift });
      expectAsFullRedraw();
    }
  });

  it('a click while typing commits the time and moves; dragging selects a range', () => {
    selectCell(0, 0);
    typeKeys('0702');
    mouse(td(2, 3), 'mousedown');
    expectAsFullRedraw();
    expect(grid.cols[0].cells[0].time).toBe('0702');
    mouse(td(3, 3), 'mouseover');
    mouse(td(3, 4), 'mouseover');
    expectAsFullRedraw();
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });

  it('a long session without full redraws in between ends as a full redraw would draw it', () => {
    selectCell(0, 0);
    typeKeys('0701'); press('Enter');
    typeKeys('0711'); press('ArrowRight');
    typeKeys('0811'); press('Enter');
    press('ArrowDown'); press('ArrowRight', { shiftKey: true }); press('ArrowLeft');
    selectCell(0, BLOCK);
    typeKeys('0902'); press('Enter');
    press('ArrowUp'); typeKeys('09'); press('Backspace'); press('Escape');
    expectAsFullRedraw();
  });

  it('a commit that leaves the selection where it was repaints the old interchange partner (review 2026-11-07)', () => {
    // Two times on the last row point to (3,2); clearing the first keeps (3,2) a target but no longer linked
    const ix = { targetC: 2, targetR: 3, type: 'guaranteed', maxWait: 5 };
    loadGrid({
      stops: [stop('A'), stop('B'), stop('C'), stop('D')],
      cols: [col([cell('0700'), cell('0710'), cell('0720'), cell('0730', { interchange: { ...ix } })]),
        col([cell('0705'), cell('0715'), cell('0725'), cell('0735', { interchange: { ...ix } })]),
        col([cell('0740'), cell('0750'), cell('0800'), cell('0810')])],
    });
    selectCell(3, 0);
    expect(td(3, 2).classList.contains('g-ix-lg')).toBe(true);
    press('Delete'); // the time on the last row and its interchange go, the selection stays (Enter no longer clears, review 43)
    expect(grid.cols[0].cells[3]).toBe(null);
    expectAsFullRedraw();
    selectCell(3, 1);
    press('Enter'); typeKeys('0736'); press('ArrowRight'); // the same with a new time, moving right
    expectAsFullRedraw();
  });

  it('a Time shifter step (+) repaints the moved times as a full redraw would (the flash aside)', () => {
    selectCell(1, 0);
    press('ArrowDown', { shiftKey: true });
    press('+');
    for (const el of document.querySelectorAll('.g-flash-up, .g-flash-down')) el.classList.remove('g-flash-up', 'g-flash-down');
    expect(grid.cols[0].cells[1].time).toBe('0711');
    expectAsFullRedraw();
  });

  it('dates on a time keep their letter while typing over it', () => {
    grid.cols[0].cells[2].dates = [{ from: '20260101', to: '20260101', on: false }];
    render();
    selectCell(2, 0);
    typeKeys('0721'); press('Enter');
    expectAsFullRedraw();
    expect(td(2, 0).querySelector('.g-fn-l')).not.toBe(null);
  });

  it('read-only: moving', () => {
    loadGrid(table(), { readOnly: true });
    for (const k of ['ArrowDown', 'ArrowRight', 'ArrowRight', 'ArrowUp']) { press(k); expectAsFullRedraw(); }
  });
});

describe('only what changed is redrawn (backlog 66)', () => {
  it('typing a time rebuilds nothing: the side panes and the change report run once, at Enter', () => {
    selectCell(1, 0);
    paneRuns = 0; changes = 0;
    const first = tbl().rows[0];
    typeKeys('0712');
    expect(paneRuns).toBe(0);
    expect(changes).toBe(0);
    press('Enter');
    expect(tbl().rows[0]).toBe(first);
    expect(paneRuns).toBe(1);
    expect(changes).toBe(1);
    expect(td(1, 0).textContent).toBe('0712');
    expect(td(2, 0).classList.contains('is-anchor')).toBe(true);
  });

  it('a move rebuilds nothing and tells the side panes once', () => {
    const first = tbl().rows[0];
    press('ArrowDown'); press('ArrowRight');
    expect(tbl().rows[0]).toBe(first);
    expect(paneRuns).toBe(2);
    expect(changes).toBe(0);
  });

  it('a block edited in its first trip repaints its columns without a rebuild', () => {
    selectCell(0, BLOCK);
    const first = tbl().rows[0];
    typeKeys('0905'); press('Enter');
    expect(tbl().rows[0]).toBe(first);
    expect(td(0, BLOCK + 3).textContent).toContain('1105');
  });
});

describe('big table (backlog 66)', () => {
  it('typing a time in a 40 × 44 table does not rebuild the table (it was six full redraws)', () => {
    const pad = (n) => String(n).padStart(2, '0');
    const rows = 44;
    loadGrid({
      stops: Array.from({ length: rows }, (_, i) => stop(`S${i}`)),
      cols: Array.from({ length: 40 }, (_, c) => col(Array.from({ length: rows }, (_, r) => { const m = 300 + c * 7 + r * 2; return cell(pad(Math.floor(m / 60)) + pad(m % 60)); }))),
    });
    selectCell(3, 2);
    render(); render();
    const first = tbl().rows[0];
    typeKeys('0559'); press('Enter');
    expect(grid.cols[2].cells[3].time).toBe('0559');
    expect(tbl().rows[0]).toBe(first); // not rebuilt
    // The row-identity check above is the guard. A timing check next to it failed now and then on a busy machine (review 80).
  }, 30000);
});

describe('changes of shape still redraw everything (backlog 66)', () => {
  it('clearing an interchange or a time with a note, the destination columns open, a move into the day codes', () => {
    selectCell(2, 1);
    let first = tbl().rows[0];
    press('Delete'); // clearing the time: its interchange goes (Enter no longer clears, review 43)
    expect(grid.cols[1].cells[2]).toBe(null);
    expect(tbl().rows[0]).not.toBe(first);
    expectAsFullRedraw();

    selectCell(1, 1);
    first = tbl().rows[0];
    press('Delete'); // clearing the time and its note
    expect(grid.cols[1].cells[1]).toBe(null);
    expect(tbl().rows[0]).not.toBe(first);
    expectAsFullRedraw();

    toggleDestColumns();
    selectCell(0, 0);
    first = tbl().rows[0];
    typeKeys('0703'); press('Enter');
    expect(tbl().rows[0]).not.toBe(first);
    expectAsFullRedraw();
    toggleDestColumns();

    selectCell(0, 0);
    first = tbl().rows[0];
    press('ArrowUp');
    expect(tbl().rows[0]).not.toBe(first);
    expectAsFullRedraw();

    selectCell(1, 0); // left out of the first column: into the stop names
    first = tbl().rows[0];
    press('ArrowLeft');
    expect(tbl().rows[0]).not.toBe(first);
    expect(document.querySelector('.g-td-name.stop-sel')).not.toBe(null);
    expectAsFullRedraw();
  });
});
