// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadAppMarkup, newVia } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell, setPage, refreshAll, currentPage } from '../../src/ui/shell.js';
import { initNavigator } from '../../src/ui/navigator.js';
import { initProjectUi, openFs } from '../../src/ui/project-ui.js';
import { initGrid } from '../../src/ui/grid.js';
import { initFootnoteEditor } from '../../src/ui/footnote-editor.js';
import { initRouteEditor, selectRoute } from '../../src/ui/route-editor.js';
import { initLineTable } from '../../src/ui/line-table.js';
import { initCalendarsPage } from '../../src/ui/calendars-page.js';
import { resetListStates, resetGroupedStates } from '../../src/ui/list-view.js';
import { initListsPage, openList } from '../../src/ui/lists-page.js';
import { createMemoryFs } from '../../src/project/fs.js';
import { createProject } from '../../src/project/create.js';
import { writeRoute } from '../../src/project/routes.js';
import { writeCalendars } from '../../src/project/calendars-store.js';
import { quayInfo } from '../../src/ui/quays.js';
import { routeAllLegs } from '../fixtures/links.js';

const route = (/** @type {string} */ code, /** @type {string} */ pub, /** @type {string} */ name, cal = 'cal-new') => [
  '#LEV;Test;TST', `#RUT;-1;${pub};${name};;1;`, '#EKS;1', '#OFF;1', '#SEK;NOG:Operator:bbbbbbbbbb2;B;0;1;0;0', '#CUR;neposcoin;1', '#TRA;A - B',
  '#PER;;;;;;', `#KAL;${cal}`, '#TAB;0;;;;', '#TUR;0;D;0;0;0;0',
  '#TRL;0;NSR:Quay:1;A;34;0;-1;-1;34;-1', '#TRC;0;0700;0;0;0;0;0',
  '#TRL;1;NSR:Quay:2;B;34;0;-1;-1;34;-1', '#TRC;0;0710;0;0;0;0;0',
].join('\r\n') + '\r\n';

const key = (/** @type {string} */ k, opts = {}) => document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...opts }));
const table = () => /** @type {HTMLElement} */ (document.getElementById('lists-root'));
const rows = () => /** @type {HTMLElement[]} */ ([...document.querySelectorAll('#lists-root [data-kind="line"] .lv-row')]);
const names = () => rows().map((r) => r.querySelector('.lv-c-name')?.textContent);
const btn = (/** @type {string} */ id) => /** @type {HTMLButtonElement} */ (document.getElementById(id));
const field = (/** @type {string} */ id) => /** @type {HTMLInputElement & HTMLSelectElement} */ (document.getElementById(id));
const click = (/** @type {HTMLElement} */ el, opts = {}) => el.dispatchEvent(new MouseEvent('click', { bubbles: true, ...opts }));

let wired = false;
beforeEach(async () => {
  resetListStates(); resetGroupedStates();
  loadAppMarkup();
  initShell();
  setPage('edit');
  initNavigator();
  await initProjectUi({ restoreLast: false });
  if (!wired) { initGrid(); initFootnoteEditor(); wired = true; }
  initRouteEditor();
  initLineTable(); initCalendarsPage(); initListsPage();
  window.confirm = vi.fn(() => true);
  const fs = createMemoryFs();
  await createProject(fs, { name: 'Test', codespace: 'TST' });
  await writeCalendars(fs, [{ id: 'cal-new', name: 'Ny', ranges: [['20990101', '20991231']] }, { id: 'cal-old', name: 'Gammel', ranges: [['20200101', '20200630']] }]);
  await writeRoute(fs, 'a', route('a', '10', 'Bergen'));
  await writeRoute(fs, 'b', route('b', '2', 'Alta', 'cal-old'));
  await writeRoute(fs, 'c', route('c', '33', 'Drammen'));
  await openFs(fs);
  /** @type {any} */ (document.getElementById('check-dlg')).close();
});

describe('Linjer on the shared list frame', () => {
  it('shows how many of each line’s journey patterns are routed (2.6, by pattern since the routing editor)', () => {
    quayInfo.set('NSR:Quay:1', /** @type {any} */ ({ lon: 10, lat: 59 }));
    quayInfo.set('NSR:Quay:2', /** @type {any} */ ({ lon: 10.01, lat: 59 }));
    setPage('lists');
    const routing = (/** @type {string} */ name) => rows().find((r) => r.querySelector('.lv-c-name')?.textContent === name)?.querySelector('.lv-c-routing')?.textContent;
    expect(table().querySelector('.lv-head [data-col="routing"]')?.textContent).toBe('Ruting');
    expect(routing('Alta')).toBe('Ikke rutet');
    routeAllLegs('b');
    refreshAll();
    expect(routing('Alta')).toBe('1 / 1');
    quayInfo.set('NSR:Quay:2', /** @type {any} */ ({ lon: 10.02, lat: 59 })); // moved since it was routed
    refreshAll();
    expect(routing('Alta')).toBe('0 / 1, 1 å sjekke');
    quayInfo.clear();
  });

  it('is its own page (Alt+3), sorted by public code, with Finn and Verktøy in a left pane', () => {
    key('3', { altKey: true });
    expect(currentPage()).toBe('lists');
    expect(table().querySelector('.lv-pane .lv-find #lv-search')).not.toBeNull();
    expect(table().querySelector('.lv-pane .lv-tools #lt-edit')).not.toBeNull();
    expect(names()).toEqual(['Alta', 'Bergen', 'Drammen']);
  });

  it('shows each line as a record over its timeline band, with a validity strip; drafts are hatched', () => {
    setPage('lists');
    const alta = rows()[0];
    expect(alta.querySelector('.lv-band .vb')).not.toBeNull();
    expect(alta.classList.contains('lv-expired')).toBe(true);
    expect(alta.textContent).toContain('Utløpt');
    expect(rows()[1].classList.contains('lv-future')).toBe(true); // cal-new is 2099
  });

  it('has no Gyldig column (the timeline shows it) and no mode column: the mode icon sits before the code (user 2026-10-30)', () => {
    setPage('lists');
    expect(rows()[0].querySelector('.lv-c-valid')).toBeNull();
    expect(table().querySelector('.lv-head')?.textContent).not.toMatch(/gyldig/i);
    expect(rows()[0].querySelector('.lv-c-mode')).toBeNull();
    const code = /** @type {HTMLElement} */ (rows()[0].querySelector('.lv-c-code'));
    expect(code.querySelector('svg')).not.toBeNull();
    expect(code.textContent?.trim()).toBe('2');
  });

  it('searches and sorts', () => {
    setPage('lists');
    field('lv-search').value = 'berg';
    field('lv-search').dispatchEvent(new Event('input'));
    expect(names()).toEqual(['Bergen']);
    field('lv-search').value = '';
    field('lv-search').dispatchEvent(new Event('input'));
    /** @type {HTMLElement} */ (table().querySelector('.lv-head [data-col="name"]')).click();
    /** @type {HTMLElement} */ (table().querySelector('.lv-head [data-col="name"]')).click();
    expect(names()).toEqual(['Drammen', 'Bergen', 'Alta']);
  });

  it('selects by click and Shift-click; Rediger opens the line in the timetable', () => {
    setPage('lists');
    expect(btn('lt-edit').disabled).toBe(true);
    click(rows()[0]);
    click(rows()[2], { shiftKey: true });
    expect(rows().filter((r) => r.classList.contains('selected'))).toHaveLength(3);
    click(rows()[1]);
    btn('lt-edit').click();
    expect(app.activeRoute).toBe('a');
    expect(currentPage()).toBe('edit');
  });

  it('opens a line on double-click', () => {
    setPage('lists');
    rows()[1].dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(app.activeRoute).toBe('a');
    expect(currentPage()).toBe('edit');
  });

  it('filters on validity', () => {
    setPage('lists');
    field('lt-f-status').value = 'expired';
    field('lt-f-status').dispatchEvent(new Event('change'));
    expect(names()).toEqual(['Alta']);
  });

  const sw = (/** @type {number} */ i, /** @type {string} */ flag) => /** @type {HTMLElement} */ (rows()[i].querySelector(`.lv-switch[data-flag="${flag}"]`));
  const fileOf = (/** @type {string} */ code) => /** @type {any} */ (app.routes.find((r) => r.code === code)).text;

  it('a switch saves at once: only the flag changes in the file, nothing unsaved', async () => {
    setPage('lists');
    const before = fileOf('b');
    click(sw(0, 'exported'));
    await vi.waitFor(() => expect(fileOf('b')).toContain('#EKS;0'));
    expect(fileOf('b')).toBe(before.replace('#EKS;1', '#EKS;0'));
    expect(app.drafts.has('b')).toBe(false);
    expect(rows()[0].classList.contains('lv-draft')).toBe(true);
    expect(sw(0, 'exported').getAttribute('aria-checked')).toBe('false');
  });

  it('on a selected row, sets every selected line', async () => {
    setPage('lists');
    click(rows()[0]); click(rows()[1], { shiftKey: true });
    click(sw(1, 'isPublic'));
    await vi.waitFor(() => expect(fileOf('a')).toContain('#OFF;0'));
    expect(fileOf('b')).toContain('#OFF;0');
    expect(fileOf('c')).toContain('#OFF;1');
  });

  it('the open line keeps its unsaved timetable edits, which now carry the flag', async () => {
    await selectRoute('a');
    app.routeState.routeName = 'Endret'; app.dirty = true;
    setPage('lists');
    click(sw(1, 'exported')); // row 1 = line a (sorted by public code: 2, 10, 33)
    await vi.waitFor(() => expect(fileOf('a')).toContain('#EKS;0'));
    expect(fileOf('a')).not.toContain('Endret');
    expect(app.dirty).toBe(true);
    expect(app.routeState.exported).toBe(false);
  });

  it('a damaged line is left alone and named; the others are set', async () => {
    const entry = /** @type {any} */ (app.routes.find((r) => r.code === 'c'));
    app.routes = app.routes.map((r) => (r.code === 'c' ? { ...entry, status: 'damaged' } : r));
    setPage('lists');
    expect(/** @type {HTMLButtonElement} */ (sw(2, 'exported')).disabled).toBe(true);
    click(rows()[0]); click(rows()[2], { shiftKey: true });
    click(sw(0, 'exported'));
    await vi.waitFor(() => expect(fileOf('a')).toContain('#EKS;0'));
    expect(fileOf('b')).toContain('#EKS;0');
    expect(fileOf('c')).toContain('#EKS;1');
    expect(document.getElementById('msg-text')?.textContent).toContain(': c'); // named by its file code, as the other batch edits do
  });

  it('the Verktøy pane has no export/public dropdowns any more; the status has no Utkast / Lukket tags', () => {
    setPage('lists');
    click(rows()[0]);
    expect(document.getElementById('lt-exp')).toBeNull();
    expect(document.getElementById('lt-pub')).toBeNull();
    expect(rows()[0].querySelector('.lv-tag.draft, .lv-tag.closed')).toBeNull();
  });

  it('looks the same after a visit to another page', () => {
    setPage('lists');
    field('lv-search').value = 'a';
    field('lv-search').dispatchEvent(new Event('input'));
    click(rows()[0]);
    setPage('edit');
    setPage('lists');
    expect(field('lv-search').value).toBe('a');
    expect(rows().filter((r) => r.classList.contains('selected'))).toHaveLength(1);
  });

  it('a calendar chip opens the calendar in the Editor', () => {
    setPage('lists');
    /** @type {HTMLElement} */ (rows()[0].querySelector('.lt-calchip')).click();
    expect(currentPage()).toBe('edit');
    expect(app.editorKind).toBe('calendar');
    expect(app.calendarSelected).toBe('cal-old');
  });

  it('follows a language switch, keeping the search', () => {
    setPage('lists');
    field('lv-search').value = 'berg';
    field('lv-search').dispatchEvent(new Event('input'));
    app.settings.lang = 'en';
    refreshAll();
    expect(table().querySelector('.lv-head [data-col="name"]')?.textContent).toBe('Name');
    expect(field('lv-search').value).toBe('berg');
    app.settings.lang = 'no';
    refreshAll();
  });

  it('"+ Ny linje" opens the new line in the timetable', async () => {
    setPage('lists');
    newVia('line');
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    expect(app.routes).toHaveLength(4);
    expect(currentPage()).toBe('edit');
  });
});

describe('two line files with the same IDs show their file names (point 14, user 2026-12-24)', () => {
  const withIds = (/** @type {string} */ t) => t.replace('#TUR;0;D;0;0;0;0', '#TUR;0;D;0;0;0;0\r\n#UID;5f0c2e1a-1111-4aaa-8bbb-000000000001');
  const own = '3f2a8c4e-1b2d-4c3e-9f10-aabbccddeeff';
  const addCopies = () => {
    app.routes = [...app.routes,
      { code: own, text: withIds(route(own, '40', 'Hamar')), status: 'ok', issues: [] },
      { code: 'Hamar - Copy', text: withIds(route('Hamar - Copy', '40', 'Hamar')), status: 'ok', issues: [] }];
    refreshAll();
  };
  const fileTag = (/** @type {HTMLElement} */ r) => r.querySelector('.lt-file')?.textContent ?? '';
  it('Lists shows the file name on both rows, and on no other row', () => {
    addCopies();
    setPage('lists');
    const byName = rows().filter((r) => r.querySelector('.lv-c-name')?.textContent?.startsWith('Hamar'));
    expect(byName.map(fileTag).sort()).toEqual([own + '.txt', 'Hamar - Copy.txt'].sort());
    expect(rows().filter((r) => !r.querySelector('.lv-c-name')?.textContent?.startsWith('Hamar')).map(fileTag)).toEqual(['', '', '']);
  });
  it('the navigator tooltip gives the file name too', () => {
    addCopies();
    const items = [...document.querySelectorAll('.route-item[data-kind="line"]')].filter((i) => /** @type {HTMLElement} */ (i).title.startsWith('Hamar'));
    expect(items).toHaveLength(2);
    for (const i of items) expect(/** @type {HTMLElement} */ (i).title).toMatch(/\.txt/);
    expect([...document.querySelectorAll('.route-item[data-kind="line"]')].filter((i) => /\.txt/.test(/** @type {HTMLElement} */ (i).title))).toHaveLength(2);
  });
  it('a line that does not share IDs has no file name tag', () => {
    setPage('lists');
    expect(rows().map(fileTag)).toEqual(['', '', '']);
  });
});

describe('the Replace calendar window speaks the language of the project (review 54, E-19)', () => {
  it('English: heading and buttons in English, though the window was built before the language was known', () => {
    app.settings.lang = 'en';
    refreshAll();
    setPage('lists');
    click(rows()[0]);
    click(btn('lt-cal'));
    const dlg = /** @type {HTMLElement} */ (document.getElementById('lt-cal-dlg'));
    expect(dlg.textContent).toContain('Replace calendar');
    expect(dlg.textContent).toContain('Cancel');
    expect(dlg.textContent).not.toContain('Bytt kalender');
    expect(dlg.textContent).not.toContain('Avbryt');
    app.settings.lang = 'no';
    refreshAll();
  });
});

describe('the timetable\'s navigator follows Linjer', () => {
  it('lists the lines Linjer shows, in its order, keeping the open line', async () => {
    setPage('lists');
    field('lv-search').value = 'en'; // Bergen, Drammen
    field('lv-search').dispatchEvent(new Event('input'));
    /** @type {HTMLElement} */ (table().querySelector('.lv-head [data-col="name"]')).click();
    /** @type {HTMLElement} */ (table().querySelector('.lv-head [data-col="name"]')).click(); // name, descending
    rows()[0].dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); // Drammen
    const nav = [...document.querySelectorAll('#route-list .route-item[data-kind="line"]')].map((e) => /** @type {HTMLElement} */ (e).title.split(' · ')[0]);
    expect(nav).toEqual(['Drammen', 'Bergen']);
  });
});

describe('public and export flags in plain words (42)', () => {
  const optionTexts = (/** @type {string} */ id) => [...field(id).options].map((o) => o.textContent);

  it('offers "Åpen rute" / "Lukket rute" and "Eksporteres" / "Eksporteres ikke" in the filters', () => {
    setPage('lists');
    expect(optionTexts('lt-f-pub').slice(1)).toEqual(['Åpen rute', 'Lukket rute']);
    expect(optionTexts('lt-f-exp').slice(1)).toEqual(['Eksporteres', 'Eksporteres ikke']);
  });

  it('shows a closed line in the list: its Offentlig switch is off', async () => {
    setPage('lists');
    click(/** @type {HTMLElement} */ (rows()[0].querySelector('.lv-switch[data-flag="isPublic"]')));
    await vi.waitFor(() => expect(rows()[0].querySelector('.lv-switch[data-flag="isPublic"]')?.getAttribute('aria-checked')).toBe('false'));
  });
});

describe('the save / discard bar on Linjer (2.5)', () => {
  it("a bar saves and discards the list's own changes", async () => {
    setPage('lists');
    const save = /** @type {HTMLButtonElement} */ (document.querySelector('#lists-root .lv-foot-save'));
    expect(save.disabled).toBe(true);
    click(rows()[0]);
    field('lt-brand').value = '-'; field('lt-brand').dispatchEvent(new Event('change'));
    expect(save.disabled).toBe(false);
    click(save);
    await vi.waitFor(() => expect(app.drafts.size).toBe(0));
  });

  it('one footer counts the unsaved lines, calendars and resources together', () => {
    app.calendarDrafts.set('cal-new', { id: 'cal-new', name: 'Ny 2', ranges: [] });
    app.resourceDrafts.set('b:x', /** @type {any} */ ({ id: 'TST:Branding:x', name: 'X' }));
    setPage('lists');
    click(rows()[0]);
    field('lt-brand').value = '-'; field('lt-brand').dispatchEvent(new Event('change'));
    expect(document.querySelectorAll('#lists-root .lv-foot')).toHaveLength(1);
    click(/** @type {HTMLElement} */ (document.querySelector('#lists-root .lv-foot-discard')));
    expect(/** @type {any} */ (window.confirm).mock.calls[0][0]).toContain('3');
    expect(app.resourceDrafts.size).toBe(0);
  });

  it('Discard all on the list throws away the unsaved calendars too, asking once', () => {
    app.calendarDrafts.set('cal-new', { id: 'cal-new', name: 'Ny 2', ranges: [] });
    setPage('lists');
    click(rows()[0]);
    field('lt-brand').value = '-'; field('lt-brand').dispatchEvent(new Event('change'));
    click(/** @type {HTMLElement} */ (document.querySelector('#lists-root .lv-foot-discard')));
    expect(app.drafts.size).toBe(0);
    expect(app.calendarDrafts.size).toBe(0);
    expect(window.confirm).toHaveBeenCalledTimes(1);
  });
});
