// @vitest-environment jsdom
// Kalendere (calendars page spec, part A): a tab of its own with a list of calendars, and an editor
// with a switcher, a run of months, and save/discard like lines.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { loadAppMarkup, flush, newVia } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell, setPage, currentPage } from '../../src/ui/shell.js';
import { showInEditor, renderEditorContent } from '../../src/ui/editor-host.js';
import { initCalendarsPage } from '../../src/ui/calendars-page.js';
import { createMemoryFs, readText } from '../../src/project/fs.js';
import { writeCalendars } from '../../src/project/calendars-store.js';
import { writeRoute, readRoute } from '../../src/project/routes.js';
import { initCalendarReplace } from '../../src/ui/calendar-replace-ui.js';
import { resetListStates, resetGroupedStates } from '../../src/ui/list-view.js';
import { initListsPage, openList } from '../../src/ui/lists-page.js';
import { calendarDays } from '../../src/core/calendars.js';

/** @type {any} */ let fs;
const page = () => /** @type {HTMLElement} */ (document.getElementById('lists-root'));
const other = () => /** @type {HTMLElement} */ (document.getElementById('edit-other'));
// the list is on its tab; the editor is in the Editor's content area (2.8 step 4)
const q = (/** @type {string} */ sel) => /** @type {HTMLElement} */ (page().querySelector(sel) ?? other().querySelector(sel));
const click = (/** @type {string} */ sel) => q(sel).click();
const rows = () => /** @type {HTMLElement[]} */ ([...page().querySelectorAll('.lv-group[data-kind="calendar"] .lv-row')]);
const titles = () => [...other().querySelectorAll('.yv-title')].map((e) => e.textContent);
const day = (/** @type {string} */ d) => q(`.yv-day[data-date="${d}"]`);
/** @param {string} d */
const toggle = (d) => { day(d).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 })); document.body.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })); };
const saved = async () => JSON.parse((await readText(fs, 'data/calendars.json')) ?? '[]');
const key = (/** @type {string} */ k) => document.dispatchEvent(new KeyboardEvent('keydown', { key: k, altKey: true, bubbles: true, cancelable: true }));

const ROUTE = '#LEV;T;TST\r\n#RUT;-1;10;Oslo - Gol;;1;\r\n#TRA;Oslo - Gol\r\n#PER;;;;;;\r\n#KAL;c1\r\n#TAB;0;;;;\r\n';

beforeEach(() => {
  resetListStates(); resetGroupedStates();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-16T12:00:00'));
  loadAppMarkup();
  initShell(); initCalendarsPage(); initListsPage(); initCalendarReplace();
  fs = createMemoryFs();
  Object.assign(app, { fs, meta: { formatVersion: 1, name: 'X', codespace: 'TST' }, calendars: [], calendarsError: null, calendarDrafts: new Map(),
    calendarSelected: null, editorKind: 'line', calendarMonth: '', routes: [], orgs: [], orgsError: null, drafts: new Map(), activeRoute: null, routeState: null });
  window.confirm = vi.fn(() => true);
  openList('calendar');
});
afterEach(() => vi.useRealTimers());

describe('Kalendere: a page of its own', () => {
  it('is a group of the Lists tab (Alt+3), after the lines', () => {
    setPage('edit');
    key('3');
    expect(currentPage()).toBe('lists');
    expect([...document.querySelectorAll('#lists-root .lv-group')].map((g) => /** @type {HTMLElement} */ (g).dataset.kind).slice(0, 2)).toEqual(['line', 'calendar']);
  });

  it('lists the calendars with their span, days, use and status; double-click opens one', () => {
    app.calendars = [{ id: 'c1', name: 'Vinter 26/27', ranges: [['20261201', '20270131']] }, { id: 'c2', name: 'Gammel', ranges: [['20250101', '20250110']] }];
    app.routes = [{ code: 'r', text: ROUTE, status: 'ok', issues: [] }];
    openList('calendar');
    expect(rows().map((r) => r.querySelector('.lv-c-name')?.textContent)).toEqual(['Gammel', 'Vinter 26/27']);
    const vinter = rows()[1];
    expect(vinter.textContent).toContain('01.12.2026 – 31.01.2027');
    expect(vinter.textContent).toContain('62');
    // Linjer: a chip per line, like the calendar chips on Linjer; the tables on hover
    const chip = /** @type {HTMLElement} */ (vinter.querySelector('.lv-c-lines .cl-linechip'));
    expect(chip.textContent).toBe('10');
    expect(chip.title).toBe('Tabell: Oslo - Gol');
    expect([...page().querySelectorAll('.lv-group[data-kind="calendar"] .lv-head span')].map((h) => h.textContent)).toEqual(['Navn', 'Dager', 'Linjer', 'Gyldig', 'Status']);
    expect(rows()[0].querySelector('.lv-c-status')?.textContent).toContain('Utløpt');
    expect(rows()[0].classList.contains('lv-expired')).toBe(true);
    vinter.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(app.calendarSelected).toBe('c1');
    expect(q('.cl-editor')).not.toBeNull();
  });
});

describe('the calendar editor', () => {
  it('removes and adds the public holidays in the months shown', () => {
    app.calendars = [{ id: 'c1', name: 'V', ranges: [['20261201', '20270131']] }];
    showInEditor('calendar', 'c1');
    click('.ce-hol-off');
    let days = app.calendarDrafts.get('c1') ? calendarDays(/** @type {any} */ (app.calendarDrafts.get('c1'))) : [];
    expect(days).not.toContain('20261225');
    expect(days).not.toContain('20270101');
    expect(days).toContain('20261224');
    click('.ce-hol-on');
    days = calendarDays(/** @type {any} */ (app.calendarDrafts.get('c1')));
    expect(days).toContain('20261225');
    expect(days).toContain('20270325'); // skjærtorsdag, within the 12 months shown
    expect(days).not.toContain('20280101'); // not shown
  });

  it('opens at the first valid month with the span as its heading, and steps a row of three months', () => {
    app.calendars = [{ id: 'c1', name: 'V', ranges: [['20270104', '20270619']] }];
    showInEditor('calendar', 'c1');
    expect(q('.ce-span').textContent).toBe('04.01.2027 – 19.06.2027');
    expect(titles()).toHaveLength(12);
    expect(titles()[0]).toContain('Januar 2027');
    click('.ce-next');
    expect(titles()[0]).toContain('April 2027');
    click('.ce-prev');
    click('.ce-prev');
    expect(titles()[0]).toContain('Oktober 2026');
  });

  it('never moves the months when days change; "I dag" puts this month in the middle of the second row', () => {
    app.calendars = [{ id: 'c1', name: 'V', ranges: [['20261201', '20270301']] }];
    showInEditor('calendar', 'c1');
    expect(titles()[0]).toContain('Desember 2026');
    toggle('20261201');                 // take the first day away: the view stays
    toggle('20261202');
    expect(titles()[0]).toContain('Desember 2026');
    click('.ce-today');
    expect(titles()[4]).toContain('Oktober 2026'); // today is 16 Oct 2026
    expect(titles()[0]).toContain('Juni 2026');
  });

  it('review 53 (E-21): a day clicked redraws the editor, which keeps its scroll; another calendar starts at the top', () => {
    app.calendars = [{ id: 'c1', name: 'V', ranges: [['20261201', '20270301']] }, { id: 'c2', name: 'W', ranges: [['20261201', '20261231']] }];
    showInEditor('calendar', 'c1');
    other().querySelector('.ce-main').scrollTop = 150;
    toggle('20261201');
    expect(other().querySelector('.ce-main').scrollTop).toBe(150);
    showInEditor('calendar', 'c2');
    expect(other().querySelector('.ce-main').scrollTop).toBe(0);
  });

  it('opens an empty calendar at the current month', () => {
    newVia('calendar');
    expect(titles()[0]).toContain('Oktober 2026');
    expect(q('.ce-span').textContent).toBe('Ingen datoer');
  });

  it('keeps edits unsaved until Lagre, marks them, and Forkast throws them away', async () => {
    app.calendars = [{ id: 'c1', name: 'V', ranges: [['20270104', '20270105']] }];
    await writeCalendars(fs, app.calendars);
    showInEditor('calendar', 'c1');
    toggle('20270106');
    expect(app.calendars[0].ranges).toEqual([['20270104', '20270105']]); // lines still see the saved one
    expect(document.querySelector('#edit-other .ce-state .n-unsaved')).not.toBe(null);
    click('.ce-discard');
    expect(app.calendarDrafts.size).toBe(0);
    expect(day('20270106').classList.contains('on')).toBe(false);
    toggle('20270106');
    click('.ce-save');
    await flush(); await flush();
    expect((await saved())[0].ranges).toEqual([['20270104', '20270106']]);
    expect(app.calendarDrafts.size).toBe(0);
  });

  it('a new calendar is unsaved until it has a name and is saved', async () => {
    newVia('calendar');
    expect(/** @type {HTMLButtonElement} */ (q('.ce-save')).disabled).toBe(true);
    const name = /** @type {HTMLInputElement} */ (q('.ce-name'));
    name.value = 'Sommer';
    name.dispatchEvent(new Event('input'));
    toggle('20261020');
    expect(await saved()).toEqual([]);
    click('.ce-save');
    await flush(); await flush();
    expect(await saved()).toMatchObject([{ name: 'Sommer', ranges: [['20261020', '20261020']] }]);
  });

  it('throwing away a new calendar that was never saved returns the Editor to the line', () => {
    showInEditor('calendar', null);
    expect(app.editorKind).toBe('line'); // nothing to show
    app.calendars = [{ id: 'c1', name: 'A', ranges: [] }];
    showInEditor('calendar', 'c1');
    expect(app.editorKind).toBe('calendar');
    app.calendars = [];
    app.calendarSelected = 'c1';
    renderEditorContent();
    expect(app.editorKind).toBe('line');
    expect(other().hidden).toBe(true);
  });

  it('duplicates as next season, 52 weeks later, as an unsaved calendar', async () => {
    app.calendars = [{ id: 'c1', name: 'Vinter 26/27', ranges: [['20260817', '20261220']] }];
    showInEditor('calendar', 'c1');
    click('.ce-dup');
    const copy = app.calendarDrafts.get(/** @type {string} */ (app.calendarSelected));
    expect(copy).toMatchObject({ name: 'Vinter 26/27 (kopi)', ranges: [['20270816', '20271219']] });
    click('.ce-save');
    await flush(); await flush();
    expect((await saved())).toHaveLength(2);
  });

  it('asks before deleting a calendar lines use, naming them', async () => {
    app.calendars = [{ id: 'c1', name: 'Vinter', ranges: [] }];
    await writeCalendars(fs, app.calendars);
    app.routes = [{ code: 'r', text: ROUTE, status: 'ok', issues: [] }];
    showInEditor('calendar', 'c1');
    click('.ce-del');
    await flush();
    expect(/** @type {any} */ (window.confirm).mock.calls[0][0]).toContain('10 Oslo - Gol · Oslo - Gol');
    expect(await saved()).toEqual([]);
    expect(app.calendarSelected).toBeNull();
  });

  it('says how many table sets were changed, not how many periods (review 54, G-10)', async () => {
    // one table set with two periods that both name c1, and a second route with one table set
    const r1 = '#TRA;A\r\n#PER;;;;;;\r\n#KAL;c1\r\n#TAB;0;;;;\r\n#PER;;;;;;\r\n#KAL;c1\r\n#TAB;0;;;;\r\n', r2 = '#TRA;B\r\n#PER;;;;;;\r\n#KAL;c1\r\n#TAB;0;;;;\r\n';
    await writeRoute(fs, 'r1', r1);
    await writeRoute(fs, 'r2', r2);
    app.routes = [{ code: 'r1', text: r1, status: 'ok', issues: [] }, { code: 'r2', text: r2, status: 'ok', issues: [] }];
    app.calendars = [{ id: 'c1', name: 'Gammel', ranges: [] }, { id: 'c2', name: 'Ny', ranges: [] }];
    showInEditor('calendar', 'c1');
    click('.ce-replace');
    /** @type {HTMLSelectElement} */ (document.getElementById('cal-replace-to')).value = 'c2';
    /** @type {HTMLElement} */ (document.getElementById('cal-replace-ok')).click();
    await flush(); await flush();
    expect(document.getElementById('msg-text')?.textContent).toContain('2 tabellsett er endret');
  });

  it('replaces a calendar in every saved route, telling which file could not be saved', async () => {
    const r1 = '#TRA;A\r\n#PER;;;;;;\r\n#KAL;c1\r\n#TAB;0;;;;\r\n', r2 = '#TRA;B\r\n#PER;;;;;;\r\n#KAL;c1\r\n#TAB;0;;;;\r\n';
    await writeRoute(fs, 'r1', r1);
    await writeRoute(fs, 'r2', r2);
    app.routes = [{ code: 'r1', text: r1, status: 'ok', issues: [] }, { code: 'r2', text: r2, status: 'ok', issues: [] }];
    app.calendars = [{ id: 'c1', name: 'Gammel', ranges: [] }, { id: 'c2', name: 'Ny', ranges: [] }];
    const write = fs.writeBytes;
    fs.writeBytes = async (/** @type {string} */ p, /** @type {Uint8Array} */ b) => { if (p.includes('r2')) throw new Error('låst'); return write(p, b); };
    showInEditor('calendar', 'c1');
    click('.ce-replace');
    /** @type {HTMLSelectElement} */ (document.getElementById('cal-replace-to')).value = 'c2';
    /** @type {HTMLElement} */ (document.getElementById('cal-replace-ok')).click();
    await flush(); await flush();
    expect(await readRoute(fs, 'r1')).toContain('#KAL;c2');
    expect(document.getElementById('msg-text')?.textContent).toContain('r2');
  });
});

describe('Kalendere list, unified with Linjer', () => {
  const two = () => { app.calendars = [{ id: 'c1', name: 'Vinter', ranges: [['20261201', '20270131']] }, { id: 'c2', name: 'Sommer', ranges: [['20270601', '20270815']] }]; };
  const names = () => rows().map((r) => r.querySelector('.lv-c-name')?.textContent);

  it('selects with a click and opens with a double-click; every row has a validity bar', () => {
    two();
    openList('calendar');
    rows()[0].click();
    expect(app.calendarSelected).toBeNull();
    expect(rows()[0].classList.contains('selected')).toBe(true);
    expect(rows().every((r) => r.querySelector('.vb'))).toBe(true);
  });

  it('searches, and sorts by a header, remembering the sort', () => {
    two();
    openList('calendar');
    const search = /** @type {HTMLInputElement} */ (q('#lv-search'));
    search.value = 'som';
    search.dispatchEvent(new Event('input'));
    expect(names()).toEqual(['Sommer']);
    search.value = '';
    search.dispatchEvent(new Event('input'));
    q('.lv-group[data-kind="calendar"] .lv-head [data-col="name"]').click();        // already by name: now descending
    expect(names()).toEqual(['Vinter', 'Sommer']);
  });

  it('filters on status: only the unsaved ones', () => {
    two();
    app.calendarDrafts.set('c2', { id: 'c2', name: 'Sommer', ranges: [] });
    openList('calendar');
    const status = /** @type {HTMLSelectElement} */ (q('#cl-f-status'));
    status.value = 'unsaved';
    status.dispatchEvent(new Event('change'));
    expect(names()).toEqual(['Sommer']);
    expect(rows()[0].querySelector('.n-unsaved')).not.toBe(null);
  });

  it('deletes several at once after asking once; there is no Lagre on the list (saving is in the editor)', async () => {
    two();
    await writeCalendars(fs, app.calendars);
    openList('calendar');
    expect(page().querySelector('#cl-save')).toBeNull();
    rows()[0].click();
    rows()[1].dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    click('#cl-del');
    await flush(); await flush();
    expect(window.confirm).toHaveBeenCalledTimes(1);
    expect(await saved()).toEqual([]);
  });

  it('a line chip opens the line in the timetable, at the first table that uses the calendar', async () => {
    two();
    const text = ROUTE + '#TRA;Gol - Oslo\r\n#PER;;;;;;\r\n#KAL;c2\r\n#TAB;0;;;;\r\n#TRA;Ekstra\r\n#PER;;;;;;\r\n#KAL;c2\r\n#TAB;0;;;;\r\n';
    await writeRoute(fs, 'r', text);
    app.routes = [{ code: 'r', text, status: 'ok', issues: [] }];
    openList('calendar');
    const chip = /** @type {HTMLElement} */ (rows().find((r) => r.textContent?.includes('Sommer'))?.querySelector('.cl-linechip'));
    expect(chip.title).toBe('Tabell: Gol - Oslo\nTabell: Ekstra');
    chip.click();
    await flush(); await flush();
    expect(currentPage()).toBe('edit');
    expect(app.activeRoute).toBe('r');
    const rs = /** @type {any} */ (app.routeState);
    expect(rs.tableSets.find((/** @type {any} */ x) => x.id === rs.activeSet).name).toBe('Gol - Oslo');
  });

  it('with no calendars: a hint and "+ Ny kalender"', () => {
    openList('calendar');
    expect(page().textContent).toContain('Ingen kalendere ennå');
    expect(q('#lv-new')).not.toBeNull();
  });
});

describe('the calendars tab is the list only; the editor is in the Editor (2.8 step 4)', () => {
  it('opens a double-clicked calendar in the Editor, with no navigator of its own, and the tab stays a list', () => {
    app.calendars = [{ id: 'c1', name: 'Vinter', ranges: [] }, { id: 'c2', name: 'Sommer', ranges: [] }];
    openList('calendar');
    rows()[0].dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(currentPage()).toBe('edit');
    expect(app.editorKind).toBe('calendar');
    expect(other().hidden).toBe(false);
    expect(other().querySelector('.cl-editor')).not.toBeNull();
    expect(other().querySelector('.ce-switch, .ce-back, .ce-add')).toBeNull();
    openList('calendar');
    expect(page().querySelector('.cl-editor')).toBeNull();
    expect(rows()).toHaveLength(2);
  });
});

describe('the save / discard bar on Kalendere (2.5)', () => {
  it('is enabled with a draft, and Save empties the drafts', async () => {
    app.calendars = [{ id: 'c1', name: 'Vinter', ranges: [['20261201', '20261231']] }];
    app.calendarDrafts.set('c1', { id: 'c1', name: 'Vinter 2', ranges: [['20261201', '20261231']] });
    openList('calendar');
    const save = /** @type {HTMLButtonElement} */ (q('.lv-foot-save'));
    expect(save.disabled).toBe(false);
    save.click();
    await vi.waitFor(() => expect(app.calendarDrafts.size).toBe(0));
    expect((await saved())[0].name).toBe('Vinter 2');
  });
});

describe('a name typed first is not lost at the next click (review 5)', () => {
  const typeName = (/** @type {string} */ v) => { const i = /** @type {HTMLInputElement} */ (other().querySelector('.ce-name')); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); };
  const clickDay = (/** @type {string} */ d) => { day(d).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 })); document.body.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })); };
  it('rename a saved calendar, then click a day: the draft has the new name and the new day', () => {
    app.calendars = [{ id: 'c1', name: 'Vinter', ranges: [['20261201', '20261231']] }];
    showInEditor('calendar', 'c1');
    typeName('Vinter 2027');
    clickDay('20261215');
    const d = app.calendarDrafts.get('c1');
    expect(d?.name).toBe('Vinter 2027');
    expect(calendarDays(/** @type {any} */ (d)).includes('20261215')).toBe(false);
    expect(/** @type {HTMLInputElement} */ (other().querySelector('.ce-name')).value).toBe('Vinter 2027');
  });
  it('rename, then "remove holidays": the name stays', () => {
    app.calendars = [{ id: 'c1', name: 'Vinter', ranges: [['20261201', '20261231']] }];
    showInEditor('calendar', 'c1');
    typeName('Vinter 2027');
    /** @type {HTMLElement} */ (other().querySelector('.ce-hol-off')).click();
    expect(app.calendarDrafts.get('c1')?.name).toBe('Vinter 2027');
  });
  it('rename, then Duplicate: the copy is named after the new name', () => {
    app.calendars = [{ id: 'c1', name: 'Vinter', ranges: [['20261201', '20261231']] }];
    showInEditor('calendar', 'c1');
    typeName('Vinter 2027');
    /** @type {HTMLElement} */ (other().querySelector('.ce-dup')).click();
    expect([...app.calendarDrafts.values()].find((c) => c.id !== 'c1')?.name).toContain('Vinter 2027');
    expect(app.calendarDrafts.get('c1')?.name).toBe('Vinter 2027');
  });
});

describe('fare products use calendars too (review 49)', () => {
  const product = (/** @type {string[]} */ ids) => ({ id: 'p1', name: 'Periodebillett', calendarIds: ids, basis: 'pointToPoint', coverage: 'single', minutes: null, purchase: 'either', currency: 'NOK', baseCategoryId: 'a', discounts: [], prices: {}, mirror: {}, confirmed: {} });
  const setUp = () => {
    app.calendars = [{ id: 'c1', name: 'Gammel', ranges: [['20260101', '20260331']] }, { id: 'c2', name: 'Ny', ranges: [['20260401', '20260630']] }];
    app.fares = { categories: [{ id: 'a', name: 'Voksen', userType: 'adult', minAge: null, maxAge: null }], products: [/** @type {any} */ (product(['c1']))] };
    app.routes = []; app.fareDrafts = new Map();
  };
  it('a calendar only a fare product uses is not "not in use"', () => {
    setUp(); openList('calendar');
    const row = rows().find((r) => r.textContent?.includes('Gammel'));
    expect(row?.querySelector('.lv-c-status')?.textContent).not.toContain('Ikke i bruk');
    expect(rows().find((r) => r.textContent?.includes('Ny'))?.querySelector('.lv-c-status')?.textContent).toContain('Ikke i bruk');
  });
  it('deleting it asks, and the question names the product', async () => {
    setUp(); showInEditor('calendar', 'c1'); click('.ce-del'); await flush();
    expect(/** @type {any} */ (window.confirm).mock.calls[0][0]).toContain('Periodebillett');
  });
  it('replacing it changes the product too, as an unsaved fare edit, and says so', async () => {
    setUp(); showInEditor('calendar', 'c1'); click('.ce-replace');
    /** @type {HTMLSelectElement} */ (document.getElementById('cal-replace-to')).value = 'c2';
    /** @type {HTMLElement} */ (document.getElementById('cal-replace-ok')).click(); await flush(); await flush();
    expect(app.fareDrafts.get('p:p1')?.value.calendarIds).toEqual(['c2']);
    expect(document.getElementById('msg-text')?.textContent).toContain('Periodebillett');
  });
  it('a product with no calendar is not listed as a user of anything', () => {
    setUp(); app.fares.products[0] = /** @type {any} */ (product([])); openList('calendar');
    expect(rows().find((r) => r.textContent?.includes('Gammel'))?.querySelector('.lv-c-status')?.textContent).toContain('Ikke i bruk');
  });
});

describe('the status bar follows the calendar shown while it is typed in (click test 52 E-11, backlog 153)', () => {
  const bar = () => document.getElementById('sb-save')?.textContent ?? '';
  const typeName = (/** @type {string} */ v) => { const i = /** @type {HTMLInputElement} */ (other().querySelector('.ce-name')); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); };
  beforeEach(() => { app.calendars = [{ id: 'c1', name: 'Vinter', ranges: [['20261201', '20261231']] }]; showInEditor('calendar', 'c1'); });
  it('a name typed: "Ulagrede endringer" at once, not "Lagret"', () => {
    expect(bar()).toBe('Lagret');
    typeName('Vinter 2027');
    expect(bar()).toBe('Ulagrede endringer');
  });
  it('a day clicked: unsaved too; saving puts "Lagret" back', async () => {
    toggle('20261215');
    expect(bar()).toBe('Ulagrede endringer');
    /** @type {HTMLButtonElement} */ (q('.ce-save')).click();
    await vi.waitFor(() => expect(app.calendarDrafts.size).toBe(0));
    expect(bar()).toBe('Lagret');
  });
});
