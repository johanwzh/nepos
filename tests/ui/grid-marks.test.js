// @vitest-environment jsdom
// Marks on a time (booking spec 2026-10-22): a/p, x (request stop or booking), one note letter. x is never typed.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadAppMarkup } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell } from '../../src/ui/shell.js';
import { grid, initGrid, loadGrid, selectCell, selectDayCode, selectStopCell, gridData, render } from '../../src/ui/grid.js';
import { initFootnoteEditor } from '../../src/ui/footnote-editor.js';
import { newRouteState } from '../../src/ui/route-state.js';

const stop = (name) => ({ name, stopId: null, bold: false, sep: false, isDwellArr: false, price: null });
const cell = (time, more = {}) => ({ time, dayOffset: 0, suffix: '', interchange: null, ...more });
const press = (key, opts = {}) => document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...opts }));
const td = (/** @type {number} */ r, /** @type {number} */ c) => /** @type {HTMLElement} */ (document.querySelector(`td[data-r="${r}"][data-c="${c}"]`));
const marks = (/** @type {number} */ r, /** @type {number} */ c) => td(r, c)?.querySelector('.g-m')?.textContent ?? '';

let wired = false;
beforeEach(() => {
  loadAppMarkup();
  initShell();
  initGrid();
  if (!wired) { initFootnoteEditor(); wired = true; }
  app.routeState = newRouteState('no');
  loadGrid({ stops: [stop('S'), stop('A'), stop('B'), stop('E')], cols: [
    { dayCode: 'D', cells: [cell('0650'), cell('0700', { suffix: 'a', req: true }), cell('0710', { suffix: 'x' }), cell('0720')], note: '', dates: [] },
  ] });
});

describe('a cancelled trip', () => {
  it('shows the 📅 mark on the trip', () => {
    grid.cols[0].cancelled = [{ from: '20261101', to: '20261101' }];
    loadGrid({ stops: grid.stops, cols: grid.cols });
    const mark = document.querySelector('.fn-mark-dates');
    expect(mark?.textContent).toBe('📅');
  });
});

describe('a/p and x on a time', () => {
  it('shows a then x', () => {
    expect(marks(1, 0)).toBe('ax');
  });

  it('turns a 2.3 x suffix into a request stop on load', () => {
    expect(grid.cols[0].cells[2]).toMatchObject({ suffix: '', req: true });
    expect(gridData().cols[0].cells[2].suffix).toBe('');
  });

  it('shows a/p, x and the note letter, with no hover text', () => {
    loadGrid({ stops: [stop('S'), stop('A'), stop('B'), stop('E')], cols: [
      { dayCode: 'D', cells: [cell('0600'), cell('0605', { suffix: 'a', req: true, note: 'Bytt her' }), cell('0610', { dates: [{ from: '20260101', to: '20260101', on: false }] }), cell('0620')], note: '', dates: [] },
    ] });
    expect(marks(1, 0)).toBe('axb');
    expect(marks(2, 0)).toBe('c');
    expect(td(1, 0).title).toBe('');
    expect(td(2, 0).title).toBe('');
  });

  it('F8 sets a request stop on every selected time at once', () => {
    loadGrid({ stops: [stop('A'), stop('B')], cols: [{ dayCode: 'D', cells: [cell('0700'), cell('0710')], note: '', dates: [] }] });
    selectCell(0, 0);
    press('ArrowDown', { shiftKey: true });
    press('F8');
    const req = /** @type {HTMLInputElement} */ (document.querySelector('.bk-kind[value="req"]'));
    req.checked = true; req.dispatchEvent(new Event('change', { bubbles: true }));
    /** @type {HTMLElement} */ (document.querySelector('.fb-apply')).click();
    expect(grid.cols[0].cells.map((c) => !!c.req)).toEqual([true, true]);
    expect(marks(0, 0)).toBe('x');
  });

  it('F8 booking starts as a copy of the trip booking and shows x on the time', () => {
    loadGrid({ stops: [stop('A'), stop('B')], cols: [{ dayCode: 'D', cells: [cell('0700'), cell('0710')], note: '', dates: [], booking: { access: 'public', phone: '77', methods: ['callOffice'], minAhead: 'PT1H' } }] });
    selectCell(1, 0);
    press('F8');
    const bk = /** @type {HTMLInputElement} */ (document.querySelector('.bk-kind[value="booking"]'));
    bk.checked = true; bk.dispatchEvent(new Event('change', { bubbles: true }));
    expect(/** @type {HTMLInputElement} */ (document.querySelector('.bk-phone')).value).toBe('77');
    /** @type {HTMLElement} */ (document.querySelector('.fb-apply')).click();
    expect(grid.cols[0].cells[1].booking).toEqual({ access: 'public', phone: '77', methods: ['callOffice'], minAhead: 'PT1H' });
    expect(marks(1, 0)).toBe('x');
    expect(marks(0, 0)).toBe(''); // a bookable trip puts no x on its times
  });

  it('a guaranteed interchange asks for its maximum wait time, and the menu can change it (user 2026-10-24)', () => {
    loadGrid({ stops: [stop('A'), stop('B')], cols: [{ dayCode: 'D', cells: [cell('0700'), cell('0710')], note: '', dates: [] }, { dayCode: 'D', cells: [cell('0715'), cell('0725')], note: '', dates: [] }] });
    const answers = ['5', '8'];
    window.prompt = () => answers.shift() ?? null;
    td(1, 0).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    /** @type {HTMLElement} */ (document.getElementById('gc-ix-g')).click();
    td(0, 1).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
    expect(grid.cols[0].cells[1].interchange).toMatchObject({ type: 'guaranteed', maxWait: 5 });
    td(1, 0).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    /** @type {HTMLElement} */ (document.getElementById('gc-ix-wait')).click();
    expect(grid.cols[0].cells[1].interchange.maxWait).toBe(8);
  });

  it('a trip\'s booking from its day code: F8, or right-click → Bestilling for turen (user 2026-10-26)', () => {
    loadGrid({ stops: [stop('A'), stop('B')], cols: [{ dayCode: 'D', cells: [cell('0700'), cell('0710')], note: '', dates: [] }] });
    const dc = /** @type {HTMLElement} */ (document.querySelector('.g-dc-cell[data-ci="0"]'));
    dc.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    press('F8');
    expect(document.querySelector('.bk-form')).not.toBeNull();
    expect(/** @type {HTMLInputElement} */ (document.querySelector('.bk-kind[value="req"]')).disabled).toBe(true);
    /** @type {HTMLElement} */ (document.querySelector('.fb-cancel')).click();
    /** @type {HTMLElement} */ (document.querySelector('.g-fn-cell[data-ci="0"]')).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    /** @type {HTMLElement} */ (document.getElementById('gc-fn-booking')).click();
    expect(document.querySelector('.bk-form')).not.toBeNull();
  });

  it('the note bar shows a guaranteed interchange\'s maximum wait time (user 2026-10-26)', () => {
    loadGrid({ stops: [stop('A'), stop('B')], cols: [
      { dayCode: 'D', cells: [cell('0700'), cell('0710', { interchange: { targetC: 1, targetR: 0, type: 'guaranteed', maxWait: 15 } })], note: '', dates: [] },
      { dayCode: 'D', cells: [cell('0715'), cell('0725')], note: '', dates: [] },
    ] });
    selectCell(1, 0);
    expect(document.getElementById('fn-preview')?.textContent).toContain('15 min');
  });

  it('the note row: F8 sets the trip booking, shown as an icon next to the dates', () => {
    loadGrid({ stops: [stop('A'), stop('B')], cols: [{ dayCode: 'D', cells: [cell('0700'), cell('0710')], note: '', dates: [] }] });
    const fnCell = /** @type {HTMLElement} */ (document.querySelector('.g-fn-cell[data-ci="0"]'));
    fnCell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    press('F8');
    expect(/** @type {HTMLInputElement} */ (document.querySelector('.bk-kind[value="req"]')).disabled).toBe(true); // a trip has no request stop
    const bk = /** @type {HTMLInputElement} */ (document.querySelector('.bk-kind[value="booking"]'));
    bk.checked = true; bk.dispatchEvent(new Event('change', { bubbles: true }));
    /** @type {HTMLElement} */ (document.querySelector('.bk-access .bk-chip[data-v="public"]')).click();
    /** @type {HTMLElement} */ (document.querySelector('.bk-methods .bk-chip[data-v="callOffice"]')).click();
    const phone = /** @type {HTMLInputElement} */ (document.querySelector('.bk-phone'));
    phone.value = '55';
    const ahead = /** @type {HTMLInputElement} */ (document.querySelector('.bk-mode[value="ahead"]'));
    ahead.checked = true; ahead.dispatchEvent(new Event('change', { bubbles: true }));
    /** @type {HTMLElement} */ (document.querySelector('.bk-dur[data-k="minAhead"] .bk-dur-read')).click();
    const dur = /** @type {HTMLInputElement} */ (document.querySelector('.bk-dur-input'));
    dur.value = '1t';
    dur.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    phone.dispatchEvent(new Event('input', { bubbles: true }));
    /** @type {HTMLElement} */ (document.querySelector('.fb-apply')).click();
    expect(grid.cols[0].booking).toEqual({ access: 'public', methods: ['callOffice'], phone: '55', minAhead: 'PT1H' });
    expect(document.querySelector('.g-fn-cell[data-ci="0"] .fn-mark-booking')).not.toBeNull();
  });

  it('the note bar shows the note, dates, boarding rule, request stop and booking in full', () => {
    loadGrid({ stops: [stop('S'), stop('A'), stop('B'), stop('E')], cols: [{ dayCode: 'D', note: '', dates: [], booking: { url: 'https://t.no' }, cells: [
      cell('0650'),
      cell('0700', { suffix: 'a', req: true, note: 'Bytt her', dates: [{ from: '20260101', to: '20260101', on: false }] }),
      cell('0710', { suffix: 'p', booking: { phone: '22', methods: ['callOffice', 'online'], bookWhen: 'untilPreviousDay', latest: '1800' } }),
      cell('0720'),
    ] }] });
    selectCell(1, 0);
    const bar = () => /** @type {HTMLElement} */ (document.getElementById('fn-preview')).textContent ?? '';
    expect(bar()).toContain('Bytt her');
    expect(bar()).toContain('Kun avstigning');
    expect(bar()).toContain('Stopper ved behov');
    expect(bar()).toContain('1 fjernet');
    selectCell(2, 0);
    expect(bar()).toContain('Kun påstigning');
    expect(bar()).toContain('Bestilling');
    expect(bar()).toContain('22');
    expect(bar()).toContain('Ring kontoret, På nett');
    expect(bar()).toContain('Innen dagen før');
    expect(bar()).toContain('18:00');
  });

  it('the note bar shows the trip\'s booking on a time of a bookable trip', () => {
    loadGrid({ stops: [stop('A')], cols: [{ dayCode: 'D', note: '', dates: [], booking: { url: 'https://t.no' }, cells: [cell('0700')] }] });
    selectCell(0, 0);
    expect(document.getElementById('fn-preview')?.textContent).toContain('https://t.no');
  });

  it('a and p only on the stops in between: not on a trip\'s first or last stop (user 2026-10-27)', () => {
    loadGrid({ stops: [stop('A'), stop('B'), stop('C')], cols: [{ dayCode: 'D', cells: [cell('0700'), cell('0710'), cell('0720')], note: '', dates: [] }] });
    const ctx = (/** @type {number} */ r) => td(r, 0).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    ctx(0);
    expect(document.getElementById('gc-sfx-a')?.className).toContain('dis');
    expect(document.getElementById('gc-sfx-p')?.className).toContain('dis');
    ctx(1);
    expect(document.getElementById('gc-sfx-a')?.className).not.toContain('dis');
    // the whole column selected: only the middle stop gets it
    selectCell(0, 0);
    press('ArrowDown', { shiftKey: true });
    press('ArrowDown', { shiftKey: true });
    td(1, 0).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    /** @type {HTMLElement} */ (document.getElementById('gc-sfx-p')).click();
    expect(grid.cols[0].cells.map((c) => c.suffix)).toEqual(['', 'p', '']);
    // typed on a first or last stop: the time stays, the a or p does not
    selectCell(2, 0);
    for (const k of ['0', '7', '2', '5', 'a']) press(k);
    press('Enter');
    selectDayCode(0); // the trip is finished when you leave its times (review 9: the rule is applied then, not at once)
    expect(grid.cols[0].cells[2]).toMatchObject({ time: '0725', suffix: '' });
  });

  it('a and p never stay on a trip\'s first or last stop: also when the ends move, and when a file has them (user 2026-10-27)', () => {
    loadGrid({ stops: [stop('A'), stop('B'), stop('C'), stop('D')], cols: [{ dayCode: 'D', cells: [cell('0700'), cell('0710', { suffix: 'p' }), cell('0720', { suffix: 'a' }), cell('0730', { suffix: 'a' })], note: '', dates: [] }] });
    expect(grid.cols[0].cells.map((c) => c.suffix)).toEqual(['', 'p', 'a', '']); // tidied on open: a on the last stop
    selectCell(0, 0);
    press('Delete'); // the trip now starts at B
    selectDayCode(0); // finished: the rule is applied when you leave the times (review 9)
    expect(grid.cols[0].cells[1].suffix).toBe('');
    expect(grid.cols[0].cells[2].suffix).toBe('a');
  });

  it('keeps the request stop when the time is typed again', () => {
    selectCell(1, 0);
    for (const k of ['0', '7', '0', '5', 'p']) press(k);
    press('Enter');
    expect(grid.cols[0].cells[1]).toMatchObject({ time: '0705', suffix: 'p', req: true });
  });
});

describe('day offsets without +1 text (backlog 78)', () => {
  it('the note bar says how many days after the day code a time is', () => {
    loadGrid({ stops: [stop('A'), stop('B')], cols: [{ dayCode: 'D', cells: [cell('2350'), cell('0150', { dayOffset: 2 })], note: '', dates: [] }] });
    selectCell(1, 0);
    expect(document.getElementById('fn-preview')?.textContent).toContain('2 dager etter dagkoden'); // the test app is in Norwegian
  });

  it('time cells are 56 px', () => {
    const css = readFileSync('src/ui/styles.css', 'utf8');
    expect(css).toMatch(/\.cw-time\s*\{\s*width: 56px; min-width: 56px; max-width: 56px;/);
  });
});

describe('first look at 2.5 (user 2026-10-30)', () => {
  const css = () => readFileSync('src/ui/styles.css', 'utf8');
  it('time cells never draw an ellipsis', () => {
    expect(css()).not.toMatch(/\.cw-time[^{]*\{[^}]*text-overflow: ellipsis/);
  });

  it('the label, vehicle and trip-number rows have a bottom edge that moves with them (user 2026-10-30)', () => {
    expect(css()).toMatch(/#tbl tr:is\(\.g-row-lb, \.g-row-tn\) > td \{ box-shadow: inset 0 -1px 0 var\(--border\); \}/);
  });

  it('the trip-number row\'s caption lines up with Label and Vehicle (user 2026-10-30)', () => {
    const n2 = readFileSync('src/ui/nepos2.css', 'utf8');
    expect(n2).toMatch(/\.g-row-tn \.g-tn-label \{[^}]*text-align: left; padding-left: 8px;/);
  });
});

// The note box under the grid lists every note letter of the table (backlog 116, user 2026-11-04)
describe('the note box lists the letters', () => {
  const dates1 = [{ from: '20260101', to: '20260101', on: false }];
  const box = () => /** @type {HTMLElement} */ (document.getElementById('fn-preview'));
  const legend = () => [...document.querySelectorAll('#fn-preview .fn-leg')].map((e) => e.textContent);
  const marked = () => [...document.querySelectorAll('#fn-preview .fn-leg.is-sel')].map((e) => e.querySelector('.fn-leg-l')?.textContent);
  const load = () => loadGrid({ stops: [stop('S'), stop('A'), stop('B'), stop('E')], cols: [
    { dayCode: 'D', cells: [cell('0600'), cell('0605', { note: 'Bytt her' }), cell('0610', { dates: dates1 }), cell('0620', { note: 'Bytt her' })], note: '', dates: [] },
    { dayCode: 'D', cells: [cell('0700'), cell('0705', { note: 'Kun skoledager', dates: dates1 }), cell('0710'), cell('0720')], note: '', dates: [] },
  ] });

  it('shows every letter in use once, in letter order, with its note and dates', () => {
    load();
    selectCell(0, 0);
    expect(box().classList.contains('visible')).toBe(true);
    expect(legend()).toEqual(['b Bytt her', 'c Datoer: 1 fjernet', 'd Kun skoledager · Datoer: 1 fjernet']); // the test app is in Norwegian
  });

  it('marks the letter of the selected time, and none on a time without a letter', () => {
    load();
    selectCell(2, 0);
    expect(marked()).toEqual(['c']);
    selectCell(1, 1);
    expect(marked()).toEqual(['d']);
    selectCell(0, 0);
    expect(marked()).toEqual([]);
    expect(legend()).toHaveLength(3); // the list stays whole
  });

  it('follows the notes: a new note gets the next letter, a removed one is gone', () => {
    load();
    selectCell(0, 0);
    grid.cols[1].cells[3].note = 'Ny';
    render();
    expect(legend().at(-1)).toBe('e Ny');
    grid.cols[0].cells[1].note = ''; grid.cols[0].cells[3].note = '';
    render();
    expect(legend()).toEqual(['b Datoer: 1 fjernet', 'c Kun skoledager · Datoer: 1 fjernet', 'd Ny']);
  });

  it('is hidden when no time has a note or dates and the selected time says nothing', () => {
    loadGrid({ stops: [stop('A'), stop('B')], cols: [{ dayCode: 'D', cells: [cell('0700'), cell('0710')], note: '', dates: [] }] });
    selectCell(0, 0);
    expect(box().classList.contains('visible')).toBe(false);
    expect(legend()).toEqual([]);
  });

  // One box (backlog 119, user 2026-11-04): the old line for the selected time is gone; its click-to-edit lives in the rows
  const rows = () => [...document.querySelectorAll('#fn-preview .fn-leg')];
  const rowOf = (/** @type {string} */ letter) => /** @type {HTMLElement} */ (rows().find((e) => e.querySelector('.fn-leg-l')?.textContent === letter));
  const marksTable = () => loadGrid({ stops: [stop('S'), stop('A'), stop('B'), stop('E')], cols: [
    { dayCode: 'D', cells: [cell('0600'), cell('0605', { suffix: 'a', req: true, note: 'Bytt her' }), cell('0610', { suffix: 'p' }), cell('0620')], note: '', dates: [] },
  ] });

  it('has no separate line for the selected time: its note is in the list only', () => {
    load();
    selectCell(1, 0);
    expect(box().querySelector('.fn-sel')).toBeNull();
    expect((box().textContent ?? '').match(/Bytt her/g)).toHaveLength(1);
    expect(marked()).toEqual(['b']);
  });

  it('explains a, p and x as rows of the same list, when the table uses them, and marks the selected time\'s', () => {
    marksTable();
    selectCell(0, 0);
    expect(legend()).toEqual(['b Bytt her', 'a Kun avstigning', 'p Kun påstigning', 'x Stopper ved behov']);
    expect(marked()).toEqual([]);
    selectCell(1, 0);
    expect(marked()).toEqual(['b', 'a', 'x']);
    selectCell(2, 0);
    expect(marked()).toEqual(['p']);
    load();
    selectCell(0, 0);
    expect(legend()).toEqual(['b Bytt her', 'c Datoer: 1 fjernet', 'd Kun skoledager · Datoer: 1 fjernet']); // none used: no a, p, x rows
  });

  it('a click on an a, p or x row edits nothing', () => {
    marksTable();
    selectCell(1, 0);
    rowOf('a').click();
    rowOf('x').click();
    expect(document.querySelector('.note-box')).toBeNull();
    expect(document.querySelector('.bk-form')).toBeNull();
  });

  it('a click on a letter row opens its note, and saving puts it on every selected time', () => {
    load();
    selectCell(2, 0);
    press('ArrowDown', { shiftKey: true }); // the times 0610 (c) and 0620 (b) of the first trip
    rowOf('b').querySelector('.fn-leg-l')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const text = /** @type {HTMLInputElement} */ (document.querySelector('.note-box .note-text'));
    expect(text.value).toBe('Bytt her');
    text.value = 'Nytt';
    text.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(grid.cols[0].cells.map((c) => c.note ?? '')).toEqual(['', 'Bytt her', 'Nytt', 'Nytt']); // 0610 had no note: it gets it now
  });

  it('saving a row\'s note unchanged adds it to selected times that lack it', () => {
    load();
    selectCell(2, 0);
    rowOf('b').querySelector('.fn-leg-l')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    document.querySelector('.note-box .note-text')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(grid.cols[0].cells[2].note).toBe('Bytt her');
  });

  it('without a selected time a letter row edits the times that carry the letter', () => {
    load();
    selectStopCell(0); // a stop is selected, no times
    rowOf('b').querySelector('.fn-leg-l')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const text = /** @type {HTMLInputElement} */ (document.querySelector('.note-box .note-text'));
    text.value = 'Felles';
    text.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(grid.cols[0].cells.map((c) => c.note ?? '')).toEqual(['', 'Felles', '', 'Felles']);
  });

  it('the dates of a row open the date picker', () => {
    load();
    selectCell(2, 0);
    /** @type {HTMLElement} */ (rowOf('c').querySelector('.fn-leg-d')).click();
    expect(document.querySelector('.dp')).not.toBeNull();
  });

  it('the selected time\'s other info is in the same box, and a click on it opens its editor', () => {
    loadGrid({ stops: [stop('A'), stop('B')], cols: [
      { dayCode: 'D', note: 'Hele turen', dates: [], cells: [cell('2350'), cell('0150', { dayOffset: 2 })] },
    ] });
    selectCell(1, 0);
    const info = () => [...document.querySelectorAll('#fn-preview .fn-info')];
    expect(info().map((e) => e.textContent)).toEqual(expect.arrayContaining([expect.stringContaining('2 dager etter dagkoden'), expect.stringContaining('Hele turen')]));
    const prompt = vi.spyOn(window, 'prompt').mockReturnValue('1');
    /** @type {HTMLElement} */ (info().find((e) => e.textContent?.includes('dager etter')))?.click();
    expect(prompt).toHaveBeenCalled();
    expect(grid.cols[0].cells[1].dayOffset).toBe(1);
    prompt.mockRestore();
    /** @type {HTMLElement} */ (info().find((e) => e.textContent?.includes('Hele turen')))?.click();
    expect(/** @type {HTMLInputElement} */ (document.querySelector('.note-box .note-text')).value).toBe('Hele turen');
  });

  it('a long info list wraps to a second row', () => {
    const css = readFileSync('src/ui/styles.css', 'utf8');
    expect(css).toMatch(/#fn-preview \.fn-info-list \{[^}]*flex-wrap: wrap;/);
  });

  it('a long list scrolls inside the box instead of growing it', () => {
    const css = readFileSync('src/ui/styles.css', 'utf8');
    expect(css).toMatch(/#fn-preview \.fn-legend \{[^}]*max-height: [^;]+; overflow-y: auto;/);
  });
});
