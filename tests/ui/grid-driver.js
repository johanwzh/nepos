// Verifier D: the real grid, wired as main.js does it, driven by events in browser order.
import { loadAppMarkup } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell, setPage } from '../../src/ui/shell.js';
import { grid, initGrid, loadGrid } from '../../src/ui/grid.js';
import { initPowerTools, setTool } from '../../src/ui/power-tools.js';
import { initGridDock } from '../../src/ui/grid-dock.js';
import { initFootnoteEditor } from '../../src/ui/footnote-editor.js';
import { initMarey, mareyOn, toggleMarey } from '../../src/ui/marey-view.js';
import { initSpeedStrip } from '../../src/ui/speed-strip.js';
import { newRouteState } from '../../src/ui/route-state.js';
import { quayInfo } from '../../src/ui/quays.js';

export const stop = (name, stopId = null, more = {}) => ({ name, stopId, bold: false, sep: false, isDwellArr: false, price: null, ...more });
export const cell = (time, more = {}) => ({ time, dayOffset: 0, suffix: '', interchange: null, ...more });
export const col = (cells, more = {}) => ({ dayCode: 'D', note: '', dates: [], uid: crypto.randomUUID(), cells: cells.map((c) => (typeof c === 'string' ? cell(c) : c)), ...more });
export const q = (s) => /** @type {HTMLElement} */ (document.querySelector(s));
export const td = (r, c) => q(`#tbl td[data-r="${r}"][data-c="${c}"]`);
export const name = (r) => q(`#tbl .g-td-name[data-ri="${r}"]`);
export const dc = (c) => q(`#tbl .g-dc-cell[data-ci="${c}"]`);
export const rowPlus = (r) => /** @type {HTMLElement} */ (document.querySelectorAll('#tbl .g-row-stop')[r].querySelector('.g-ibtn:not(.g-ibtn-del)'));
export const rowX = (r) => /** @type {HTMLElement} */ (document.querySelectorAll('#tbl .g-row-stop')[r].querySelector('.g-ibtn-del'));
export const colPlus = (c) => /** @type {HTMLElement} */ (document.querySelectorAll('#tbl .g-row-ins .cw-time')[c].querySelector('.g-ibtn'));
export const colX = (c) => /** @type {HTMLElement} */ (document.querySelectorAll('#tbl .g-row-bot .cw-time')[c].querySelector('.g-ibtn-del'));

/** A real left click: mousedown; unless prevented the focus moves (blur, focus); mouseup and click where the pointer still is. */
export function click(el, opts = {}) {
  const o = { bubbles: true, cancelable: true, button: 0, buttons: 1, detail: 1, ...opts };
  const go = el.dispatchEvent(new MouseEvent('mousedown', o));
  if (go) {
    const act = /** @type {any} */ (document.activeElement);
    const f = /** @type {any} */ (el.closest?.('button,input,select,textarea,a[href],[tabindex]'));
    if (act && act !== document.body && act !== f) act.blur();
    f?.focus?.();
  }
  const up = el.isConnected ? el : document.body; // redrawn under the pointer: the up goes to what is there now
  up.dispatchEvent(new MouseEvent('mouseup', { ...o, buttons: 0 }));
  if (el.isConnected) el.dispatchEvent(new MouseEvent('click', { ...o, buttons: 0 })); // no click when the pressed element is gone
}
export function rightClick(el) {
  const o = { bubbles: true, cancelable: true, button: 2, buttons: 2 };
  el.dispatchEvent(new MouseEvent('mousedown', o));
  document.body.dispatchEvent(new MouseEvent('mouseup', { ...o, buttons: 0 }));
  (el.isConnected ? el : document.body).dispatchEvent(new MouseEvent('contextmenu', o));
}
/** A key goes to the focused element, as in a browser. */
export const press = (key, opts = {}) => (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...opts }));
export const type = (s) => [...s].forEach((k) => press(k));
export const paste = (text) => { const ev = new Event('paste', { bubbles: true, cancelable: true }); /** @type {any} */ (ev).clipboardData = { getData: () => text }; (document.activeElement ?? document.body).dispatchEvent(ev); };
export const times = () => grid.cols.map((c) => c.cells.map((x) => (x ? x.time + (x.dayOffset ? `+${x.dayOffset}` : '') + (x.suffix || '') : '-')).join(' '));
export const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

let wired = false;
export function setup() {
  document.body.className = '';
  loadAppMarkup();
  initShell();
  setPage('edit');
  initGrid();
  initPowerTools();
  setTool('');
  if (!wired) { initFootnoteEditor(); wired = true; }
  initGridDock();
  initMarey();
  initSpeedStrip();
  window.confirm = () => true;
  app.settings.lang = 'en';
  app.calendars = [{ id: 'h1', name: 'Year', ranges: [['20270101', '20271231']] }];
  app.routeState = newRouteState('no');
  app.routeState.periods[0].calendarIds = ['h1'];
  if (mareyOn()) toggleMarey();
}
/** 4 stops x 3 trips with known positions. */
export function load43() {
  ['q1', 'q2', 'q3', 'q4'].forEach((id, i) => quayInfo.set(id, /** @type {any} */ ({ quayId: id, publicCode: '', stopPlaceId: 'S' + id, stopPlaceName: id, mode: 'bus', lat: 60 + i / 100, lon: 10 })));
  loadGrid({ stops: [stop('A', 'q1'), stop('B', 'q2'), stop('C', 'q3'), stop('E', 'q4')], cols: [
    col(['0700', '0710', '0720', '0730']), col(['0800', '0810', '0820', '0830']), col(['0900', '0910', '0920', '0930'])] });
}
export { grid, loadGrid, app };
