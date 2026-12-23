// @vitest-environment jsdom
// Interchanges are kept as column and row numbers, so every insert, delete and typed-over time must correct them (review 78, backlog 153).
// Each test holds a fault in place that the older tests let through when it was put into the code on purpose.
import { describe, it, expect, beforeEach } from 'vitest';
import { loadAppMarkup } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell } from '../../src/ui/shell.js';
import { grid, initGrid, loadGrid, gridData, addStopRowAt, selectCell } from '../../src/ui/grid.js';
import { initFootnoteEditor } from '../../src/ui/footnote-editor.js';
import * as P from '../../src/ui/power-tools.js';
import { t } from '../../src/i18n/strings.js';
import { newRouteState } from '../../src/ui/route-state.js';

const press = (key, opts = {}) => document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...opts }));
const typeKeys = (s) => [...s].forEach((k) => press(k));
const down = (el, o = {}) => el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, ...o }));
const stop = (name) => ({ name, stopId: null, bold: false, sep: false, isDwellArr: false, price: null });
const cell = (time, o = {}) => ({ time, dayOffset: 0, suffix: '', interchange: null, ...o });

let wired = false;
beforeEach(() => { loadAppMarkup(); initShell(); initGrid(); if (!wired) { initFootnoteEditor(); wired = true; } app.routeState = newRouteState('no'); window.confirm = () => true; });

describe('interchanges follow rows and columns', () => {
  const ix = (targetC, targetR) => ({ targetC, targetR, guaranteed: true, wait: 0 });
  const col = (t0) => ({ dayCode: 'D', note: '', dates: [], uid: crypto.randomUUID(), dests: [null, null, null], cells: [cell(`${t0}00`), cell(`${t0}10`), cell(`${t0}20`)] });
  /** Four trips at 06, 07, 08 and 09; the first trip's first time has an interchange to the cell (c, r) */
  const load = (c, r) => { const cols = ['06', '07', '08', '09'].map(col); cols[0].cells[0].interchange = ix(c, r); loadGrid({ stops: ['A', 'B', 'C'].map(stop), cols }); };
  const at = () => gridData().cols.flatMap((x) => x.cells).map((x) => x?.interchange).find(Boolean) ?? null;
  const colX = () => [...document.querySelectorAll('.g-row-bot .g-ibtn-del')], rowX = () => [...document.querySelectorAll('.g-ibtn-del')].filter((x) => !x.closest('.g-row-bot'));
  it('a time typed over another keeps its interchange', () => { load(1, 1); typeKeys('0605'); press('Enter'); expect(at()).toMatchObject({ targetC: 1, targetR: 1 }); });
  it('a column inserted right before the target trip', () => {
    load(1, 1); down([...document.querySelectorAll('.g-ibtn')].filter((x) => /** @type {HTMLElement} */ (x).title === t('insColLeft'))[1]);
    const g = gridData(); expect(g.cols).toHaveLength(5); expect(g.cols[at().targetC].cells[0].time).toBe('0700');
  });
  it('a row inserted right above the target stop', () => { load(1, 1); addStopRowAt(1); expect(gridData().stops[at().targetR].name).toBe('B'); });
  it('deleting the target trip removes the interchange', () => { load(1, 1); down(colX()[1]); expect(gridData().cols).toHaveLength(3); expect(at()).toBe(null); });
  it('deleting a row above the target stop moves the interchange with it', () => { load(1, 2); down(rowX()[1]); expect(gridData().stops).toHaveLength(2); expect(gridData().stops[at().targetR].name).toBe('C'); });
  it('unpacking a block moves an interchange to a trip on its right', () => {
    const c2 = (a, b, o = {}) => ({ dayCode: 'D', note: '', dates: [], uid: crypto.randomUUID(), dests: [null, null], cells: [cell(a), cell(b)], ...o });
    const blk = c2('0605', '0625', { block: { every: 30, span: 120 } }), a = c2('0500', '0510'); a.cells[1].interchange = { targetC: 2, targetR: 0, guaranteed: true, wait: 0 };
    loadGrid({ stops: [stop('A'), stop('B')], cols: [a, blk, c2('0900', '0910')] });
    P.initPowerTools(); P.setTool('intervals'); selectCell(0, grid.cols.findIndex((c) => c.block));
    /** @type {HTMLElement} */ (document.querySelector('#gd-tool .pt-unpack')).click();
    const d = gridData(); expect(d.cols.length).toBeGreaterThan(4); expect(d.cols[d.cols[0].cells[1].interchange.targetC].cells[0].time).toBe('0900');
  });
});
