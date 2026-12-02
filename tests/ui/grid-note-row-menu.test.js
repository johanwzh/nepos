// @vitest-environment jsdom
// Backlog 148: the note row above the day codes is a click-here cell (a button with a menu: note, dates, booking); the
// show/hide of the trip-number, label and vehicle rows has its own menu in the corner; the day-code menu keeps only
// choose days, the two sorts and delete.
import { describe, it, expect, beforeEach } from 'vitest';
import { loadAppMarkup } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell } from '../../src/ui/shell.js';
import { grid, initGrid, loadGrid } from '../../src/ui/grid.js';
import { initFootnoteEditor } from '../../src/ui/footnote-editor.js';
import { newRouteState } from '../../src/ui/route-state.js';

const stop = (/** @type {string} */ name) => ({ name, stopId: null, bold: false, sep: false, isDwellArr: false, price: null });
const cell = (/** @type {string} */ time) => ({ time, dayOffset: 0, suffix: '', interchange: null });
const down = (/** @type {Element} */ el, opts = {}) => el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, ...opts }));
const fn = (/** @type {number} */ ci) => /** @type {HTMLElement} */ (document.querySelector(`.g-fn-cell[data-ci="${ci}"]`));
const btn = (/** @type {number} */ ci) => /** @type {HTMLElement} */ (document.querySelector(`.g-fn-cell[data-ci="${ci}"] .fn-btn`));
const menuOpen = () => /** @type {HTMLElement} */ (document.getElementById('grid-ctx')).style.display === 'block';
const shown = (/** @type {string} */ panel) => /** @type {HTMLElement} */ (document.getElementById(panel)).style.display !== 'none';
const el = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));

let wired = false;
beforeEach(() => {
  loadAppMarkup();
  initShell();
  initGrid();
  if (!wired) { initFootnoteEditor(); wired = true; }
  app.routeState = newRouteState('no');
  loadGrid({ stops: [stop('A'), stop('B')], cols: ['0700', '0800'].map((t0) => ({ dayCode: 'D', cells: [cell(t0), cell(t0.slice(0, 2) + '10')], note: '', dates: [] })) }, { readOnly: false });
});

describe('the note row\'s button', () => {
  it('every column has one, even with nothing set', () => {
    expect(btn(0)).not.toBeNull();
    expect(btn(1)).not.toBeNull();
    expect(btn(0).classList.contains('on')).toBe(false);
  });

  it('is marked when a note, dates or a booking is set, with a mark for each of them', () => {
    grid.cols[0].note = 'x';
    grid.cols[1].dates = [{ from: '20261201', to: '20261201', on: true }];
    loadGrid({ stops: grid.stops, cols: grid.cols });
    expect(btn(0).classList.contains('on')).toBe(true);
    expect(fn(0).querySelector('.fn-mark-note')).not.toBeNull();
    expect(fn(0).querySelector('.fn-mark-dates')).toBeNull();
    expect(fn(1).querySelector('.fn-mark-dates')).not.toBeNull();
    grid.cols[1].booking = { phone: '55' };
    loadGrid({ stops: grid.stops, cols: grid.cols });
    expect(fn(1).querySelector('.fn-mark-booking')).not.toBeNull();
    expect(fn(1).querySelector('.fn-mark-dates')).not.toBeNull();
  });

  it('a click on the button selects the cell and opens the menu with note, dates and booking', () => {
    down(btn(1));
    expect(fn(1).classList.contains('fn-sel')).toBe(true);
    expect(menuOpen()).toBe(true);
    expect(shown('gctx-fn')).toBe(true);
    expect(shown('gctx-dc')).toBe(false);
  });

  it('a click beside the button only selects the cell', () => {
    down(fn(1));
    expect(fn(1).classList.contains('fn-sel')).toBe(true);
    expect(menuOpen()).toBe(false);
  });

  it('a right-click anywhere in the cell does what the button does', () => {
    fn(0).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    expect(fn(0).classList.contains('fn-sel')).toBe(true);
    expect(shown('gctx-fn')).toBe(true);
  });

  it('the menu\'s three items open the note, the date picker and the booking form', () => {
    down(btn(0));
    el('gc-fn-note').click();
    expect(document.querySelector('.float-box .note-text')).not.toBeNull();
    document.querySelector('.float-box')?.remove();
    down(btn(0));
    el('gc-fn-dates').click();
    expect(document.querySelector('.dp-box')).not.toBeNull();
    document.querySelector('.float-box')?.remove();
    down(btn(0));
    el('gc-fn-booking').click();
    expect(document.querySelector('.bk-form')).not.toBeNull();
  });
});

describe('the rows menu in the corner', () => {
  const corner = () => /** @type {HTMLElement} */ (document.querySelector('.g-fn-view'));

  it('opens from the corner button and shows ticks for the rows that are shown', () => {
    grid.labelRow = true;
    loadGrid({ stops: grid.stops, cols: grid.cols, labelRow: true });
    down(corner());
    expect(shown('gctx-view')).toBe(true);
    expect(el('gc-tripno').textContent).toMatch(/^\s+Vis turnummer/);
    expect(el('gc-labels').textContent).toMatch(/^✓ Vis etiketter/);
  });

  it('a right-click in the corner opens the same menu', () => {
    corner().parentElement?.firstElementChild; // the row's first cell is not the corner
    /** @type {HTMLElement} */ (corner().parentElement).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    expect(shown('gctx-view')).toBe(true);
  });

  it('toggles the trip-number row', () => {
    down(corner());
    el('gc-tripno').click();
    expect(document.querySelector('.g-row-tn')).not.toBeNull();
  });
});

describe('the day-code menu', () => {
  it('holds choose days, the two sorts and delete, and nothing else', () => {
    /** @type {HTMLElement} */ (document.querySelector('.g-dc-cell[data-ci="0"]')).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    expect(shown('gctx-dc')).toBe(true);
    const ids = [...document.querySelectorAll('#gctx-dc .gci')].map((x) => x.id);
    expect(ids).toEqual(['gc-dc-days', 'gc-sort-time', 'gc-sort-dc', 'gc-del-cols']);
  });
});

describe('Clear (backlog 148): the same button, left in the bottom strip, in all three dialogs', () => {
  const clearBtn = () => /** @type {HTMLButtonElement | null} */ (document.querySelector('.float-box .fb-foot .fb-clear'));
  const cancelOpen = () => /** @type {HTMLElement} */ (document.querySelector('.fb-cancel')).click();

  it('the note dialog: Clear removes the note; there is no link above the strip any more', () => {
    grid.cols[0].note = 'Hei';
    loadGrid({ stops: grid.stops, cols: grid.cols });
    down(btn(0)); el('gc-fn-note').click();
    expect(document.querySelector('.note-remove')).toBeNull();
    expect(clearBtn()?.disabled).toBe(false);
    expect(document.querySelector('.fb-foot')?.firstElementChild).toBe(clearBtn()); // left of Cancel and Apply
    clearBtn()?.click();
    expect(grid.cols[0].note).toBe('');
    expect(document.querySelector('.float-box')).toBeNull();
  });

  it('is disabled when the dialog has nothing to clear', () => {
    down(btn(0)); el('gc-fn-note').click();
    expect(clearBtn()?.disabled).toBe(true);
    cancelOpen();
    down(btn(0)); el('gc-fn-dates').click();
    expect(clearBtn()?.disabled).toBe(true);
    cancelOpen();
    down(btn(0)); el('gc-fn-booking').click();
    expect(clearBtn()?.disabled).toBe(true);
  });

  it('the dates dialog: Clear removes the trip\'s own dates and its cancelled days', () => {
    grid.cols[0].dates = [{ from: '20261201', to: '20261201', on: true }];
    grid.cols[0].cancelled = [{ from: '20261202', to: '20261202' }];
    loadGrid({ stops: grid.stops, cols: grid.cols });
    down(btn(0)); el('gc-fn-dates').click();
    expect(clearBtn()?.disabled).toBe(false);
    clearBtn()?.click();
    expect(grid.cols[0].dates).toEqual([]);
    expect(grid.cols[0].cancelled).toBeUndefined();
    expect(document.querySelector('.float-box')).toBeNull();
  });

  it('the booking dialog: Clear removes the booking', () => {
    grid.cols[0].booking = { phone: '55', access: 'public', methods: ['callOffice'] };
    loadGrid({ stops: grid.stops, cols: grid.cols });
    down(btn(0)); el('gc-fn-booking').click();
    expect(clearBtn()?.disabled).toBe(false);
    clearBtn()?.click();
    expect(grid.cols[0].booking).toBeUndefined();
    expect(document.querySelector('.float-box')).toBeNull();
  });
});

describe('Clear all in the note row\'s menu', () => {
  it('removes the note, dates, cancelled days and booking of every selected column', () => {
    for (const c of grid.cols) { c.note = 'x'; c.dates = [{ from: '20261201', to: '20261201', on: true }]; c.cancelled = [{ from: '20261202', to: '20261202' }]; c.booking = { phone: '55' }; }
    loadGrid({ stops: grid.stops, cols: grid.cols });
    down(fn(0)); down(fn(1), { shiftKey: true });
    fn(0).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    expect(el('gc-fn-clear').className).not.toContain('dis');
    el('gc-fn-clear').click();
    for (const c of grid.cols) { expect(c.note).toBe(''); expect(c.dates).toEqual([]); expect(c.cancelled).toBeUndefined(); expect(c.booking).toBeUndefined(); }
    expect(document.querySelector('.fn-btn.on')).toBeNull();
  });

  it('is greyed out when there is nothing to clear', () => {
    down(btn(0));
    expect(el('gc-fn-clear').className).toContain('dis');
  });
});
