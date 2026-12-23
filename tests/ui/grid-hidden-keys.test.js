// @vitest-environment jsdom
// No editing of the timetable behind the visual timetable or the Fares view, and the Time shifter only moves times that are
// marked (review 11, backlog 153; the user decided: no editing at all while the visual timetable is open).
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { setup, load43, click, press, type, paste, td, times, q, loadGrid, stop, col, app } from './grid-driver.js';
import { activeTool, setTool } from '../../src/ui/power-tools.js';
import { toggleMarey, mareyOn } from '../../src/ui/marey-view.js';
import { initFareView, toggleFareView, fareViewOn } from '../../src/ui/fare-view.js';
import { toggleDestColumns, destColumnsOpen } from '../../src/ui/dest-columns.js';

beforeEach(() => { setup(); if (destColumnsOpen()) toggleDestColumns(); load43(); });
afterEach(() => { if (mareyOn()) toggleMarey(); if (fareViewOn()) toggleFareView(); setTool(''); });
const BEFORE = '0800 0810 0820 0830';
const altKey = (/** @type {string} */ k) => press(k, { altKey: true });
const tryEverything = () => {
  press('+'); press('-'); press('Delete'); press('Backspace'); type('0915'); press('Enter'); paste('2222\n2233');
  altKey('j'); altKey('i'); altKey('l');
};

describe('the visual timetable is open', () => {
  it('Delete, +, digits, paste and the tool keys change nothing', () => {
    click(td(1, 1)); toggleMarey(); expect(mareyOn()).toBe(true);
    tryEverything();
    expect(times()[1]).toBe(BEFORE); expect(times()[0]).toBe('0700 0710 0720 0730'); expect(activeTool()).toBe('');
  });
  it('the tool tiles are off while it is open, and back after', () => {
    click(td(1, 1)); toggleMarey();
    expect([...document.querySelectorAll('.gd-tile')].every((b) => /** @type {HTMLButtonElement} */ (b).disabled)).toBe(true);
    toggleMarey();
    expect(/** @type {HTMLButtonElement} */ (q('.gd-tile[data-tile="jog"]')).disabled).toBe(false);
  });
  it('after it is closed the keys work again', () => {
    click(td(1, 1)); toggleMarey(); toggleMarey();
    type('0815'); press('Enter');
    expect(times()[1]).toBe('0800 0815 0820 0830');
  });
});

describe('the Fares view is open', () => {
  it('Delete, digits and paste change nothing', () => {
    initFareView(); app.routes = /** @type {any} */ ([{ code: 'r1', status: 'ok', text: '', issues: [] }]);
    Object.assign(app, { activeRoute: 'r1', drafts: new Map(), fares: { categories: [], products: [] }, faresError: null, fareDrafts: new Map() });
    click(td(1, 1)); toggleFareView(); expect(fareViewOn()).toBe(true);
    tryEverything();
    expect(times()[1]).toBe(BEFORE); expect(activeTool()).toBe('');
  });
});

describe('a dialog is open', () => {
  it('a paste does not get through to the timetable', () => {
    click(td(1, 1));
    const d = /** @type {HTMLDialogElement} */ (document.querySelector('dialog')); d.setAttribute('open', '');
    paste('2222'); press('Delete');
    d.removeAttribute('open');
    expect(times()[1]).toBe(BEFORE);
  });
});

describe('the Time shifter moves only marked times', () => {
  const dial = () => q('.ts-box .jd, .ts-box [tabindex]');
  const step = () => dial().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
  it('a label cell selected: a step moves nothing', () => {
    loadGrid({ stops: [stop('A', 'q1'), stop('B', 'q2')], cols: [col(['0700', '0710']), col(['0800', '0810'])], labelRow: true });
    click(td(1, 0)); click(q('.g-lb-cell[data-ci="1"]')); altKey('j'); step();
    expect(times()).toEqual(['0700 0710', '0800 0810']);
  });
  it('a destination cell selected: a step moves nothing', () => {
    toggleDestColumns(); click(td(1, 0)); click(q('.cw-dest[data-dr="0"][data-dc="1"]')); altKey('j'); step();
    expect(times()[0]).toBe('0700 0710 0720 0730');
  });
  it('a time selected: a step still moves it', () => {
    click(td(1, 1)); altKey('j'); step();
    expect(times()[1]).not.toBe(BEFORE);
  });
});
