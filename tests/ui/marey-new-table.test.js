// @vitest-environment jsdom
// The visual timetable follows the table it shows (review 46, backlog 153): another table set, period or line starts on its own
// day, with no trip marked and no zoom from the one before.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { setup, load43, click, press, q, loadGrid, stop, col, app } from './grid-driver.js';
import { toggleMarey, mareyOn } from '../../src/ui/marey-view.js';

beforeEach(() => {
  setup(); load43();
  app.calendars = [{ id: 'h1', name: 'Y', ranges: [['20270101', '20271231']] }, { id: 'h2', name: 'Z', ranges: [['20280601', '20280831']] }];
  app.routeState.periods[0].calendarIds = ['h1']; app.activeRoute = 'L1';
});
afterEach(() => { if (mareyOn()) toggleMarey(); });
const lit = () => document.querySelectorAll('#marey .mr-lit').length;
const info = () => q('#marey .mr-info').textContent ?? '';
const stops2 = [stop('A', 'q1'), stop('B', 'q2')];

describe('a table is shown while the chart is open', () => {
  it('a trip marked in one table is not marked in the next, which starts on its own first day', () => {
    toggleMarey(); expect(mareyOn()).toBe(true);
    click(q('#marey .mr-trip .mr-hit')); expect(lit()).toBeGreaterThan(0);
    expect(info()).toContain('2027-01-01');
    app.routeState.periods.push({ ...app.routeState.periods[0], id: 99, calendarIds: ['h2'] }); app.routeState.activePer = 99;
    loadGrid({ stops: stops2, cols: [col(['1000', '1010']), col(['1100', '1110'])] });
    expect(lit()).toBe(0);
    expect(info()).toContain('2028-06-01');
    expect(document.querySelectorAll('#marey .mr-trip').length).toBe(2);
  });
  it('another line starts afresh too, even with the same table set and period numbers', () => {
    toggleMarey();
    click(q('#marey .mr-trip .mr-hit')); expect(lit()).toBeGreaterThan(0);
    app.activeRoute = 'L2';
    loadGrid({ stops: stops2, cols: [col(['1000', '1010'])] });
    expect(lit()).toBe(0);
  });
  it('the same table redrawn keeps what was picked', () => {
    toggleMarey();
    click(q('#marey .mr-trip .mr-hit')); const n = lit();
    load43(); // the same table drawn again (a save, a reopen of the page)
    expect(lit()).toBe(n);
  });
});
