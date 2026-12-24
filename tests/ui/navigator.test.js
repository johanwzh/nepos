// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadAppMarkup } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell, refreshAll, setPage, currentPage } from '../../src/ui/shell.js';
import { initCalendarsPage, newDraft } from '../../src/ui/calendars-page.js';
import { initResourcesPage } from '../../src/ui/resources-page.js';
import { createMemoryFs } from '../../src/project/fs.js';
import { t, setLang } from '../../src/i18n/strings.js';
import { initNavigator } from '../../src/ui/navigator.js';
import { initListsPage } from '../../src/ui/lists-page.js';
import { lineRows, sortLines } from '../../src/ui/line-rows.js';

const text = (/** @type {string} */ rut, extra = '') => `#LEV;T;TST\r\n${rut}\r\n${extra}#TRA;\r\n`;
const G = 'aaaaaaaa-0000-4000-8000-000000000001', F = 'aaaaaaaa-0000-4000-8000-000000000002';
beforeEach(() => {
  localStorage.clear();
  loadAppMarkup();
  initShell();
  initCalendarsPage(); initResourcesPage();
  setPage('edit');
  initNavigator();
  Object.assign(app, { meta: { formatVersion: 1, name: 'T', codespace: 'TST' }, activeRoute: null, routeState: null, drafts: new Map(),
    brandings: [{ id: 'TST:Branding:b', name: 'Randsfjordferja', shortName: '', description: '', url: '', imageUrl: '' }],
    calendars: [{ id: 'cal-1', name: 'V', ranges: [['20200101', '20200301'], ['20200601', '20200630']] }],
    routes: [
      { code: G, text: text('#RUT;-1;X20;Oslo - Gol;;13;', '#MOD;bus;expressBus\r\n'), status: 'ok', issues: [] },
      { code: F, text: text('#RUT;-1;;Ferjerute;;7;', '#MOD;water;localCarFerry\r\n#BRA;TST:Branding:b\r\n'), status: 'ok', issues: [] },
    ] });
  refreshAll();
});

const items = () => /** @type {HTMLElement[]} */ ([...document.querySelectorAll('.route-item[data-kind="line"]')]);

describe('lines pane, mini view', () => {
  it('shows the mode icon and the public code or branding; the name only on hover; never the UUID', () => {
    const gol = /** @type {HTMLElement} */ (items().find((i) => i.title.includes('Oslo - Gol')));
    const ferje = /** @type {HTMLElement} */ (items().find((i) => i.title.includes('Ferjerute')));
    expect(gol.querySelector('svg.mode-icon')).not.toBe(null);
    expect(gol.textContent).toContain('X20');
    expect(gol.textContent).not.toContain('Oslo - Gol');
    expect(ferje.textContent).toContain('Randsfjordferja');
    expect(items().map((i) => i.textContent + i.title).join('')).not.toContain('aaaaaaaa-');
  });

  it('shows the problems in small print under the name, red with errors, no triangle', () => {
    const issues = /** @type {HTMLElement} */ (items()[0].querySelector('.nav-issues'));
    expect(issues.textContent).toMatch(/^\d+ feil( · \d+ advars(el|ler))?$/);
    expect(issues.classList.contains('has-errors')).toBe(true);
    expect(items()[0].querySelector('.rl-warn')).toBe(null);
    expect(items()[0].textContent).not.toContain('⚠');
  });

  it('follows the stored sort order', () => {
    expect(items().map((i) => i.title.split(' · ')[0])).toEqual(['Ferjerute', 'Oslo - Gol']); // by code: none first
    localStorage.setItem('nepos.lineSort', JSON.stringify({ col: 'name', dir: -1 }));
    refreshAll();
    expect(items().map((i) => i.title.split(' · ')[0])).toEqual(['Oslo - Gol', 'Ferjerute']);
  });

  it('sits left of the timetable, the map to its right, the header over both and the footer under all', () => {
    const el = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));
    const before = (/** @type {string} */ a, /** @type {string} */ b) => !!(el(a).compareDocumentPosition(el(b)) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(before('panel-nav', 'edit-main')).toBe(true);   // the lines
    expect(before('edit-sheet', 'panel-map')).toBe(true);  // the map
    expect(el('edit-main').contains(el('route-hdr'))).toBe(true);
    expect(el('edit-main').contains(el('panel-map'))).toBe(true);
    expect(el('edit-main').contains(el('edit-footer'))).toBe(false);
    expect(before('edit-main', 'edit-footer')).toBe(true);
    // 2.8 step 2: the actions pane belongs to the workspace (content + map), not to the navigator column
    expect(el('edit-footer').parentElement?.id).toBe('edit-right');
    expect(el('edit-right').contains(el('edit-main'))).toBe(true);
    expect(el('edit-right').contains(el('panel-nav'))).toBe(false);
    expect(el('edit-body').contains(el('edit-footer'))).toBe(true);
  });
});

describe('line rows', () => {
  it('gives the valid period from the line calendars and sorts by any column', () => {
    app.routes[0].text = app.routes[0].text.replace('#TRA;\r\n', '#TRA;A\r\n#PER;;;;;;\r\n#KAL;cal-1\r\n');
    const rows = lineRows();
    const gol = /** @type {any} */ (rows.find((r) => r.code === G));
    expect([gol.firstDay, gol.lastDay]).toEqual(['20200101', '20200630']);
    expect(gol.expired).toBe(true);
    expect(sortLines(rows, { col: 'valid', dir: -1 })[0].code).toBe(G);
  });
});

describe('what the mini list shows for a line', () => {
  it('public code, else branding, else private code, else the name, else the ID', () => {
    const label = (/** @type {string} */ rut, extra = '') => {
      app.routes = [{ code: 'id-123', text: text(rut, extra), status: 'ok', issues: [] }];
      return lineRows()[0].label;
    };
    expect(label('#RUT;P7;X20;Oslo - Gol;;13;', '#BRA;TST:Branding:b\r\n')).toBe('X20');
    expect(label('#RUT;P7;;Oslo - Gol;;13;', '#BRA;TST:Branding:b\r\n')).toBe('Randsfjordferja');
    expect(label('#RUT;P7;;Oslo - Gol;;13;')).toBe('P7');
    expect(label('#RUT;-1;;Oslo - Gol;;13;')).toBe('Oslo - Gol');
    expect(label('#RUT;-1;;;;13;')).toBe('id-123');
  });
});

// ─── 2.8 step 2: the navigator for all content ───────────────────────────────
const groups = () => /** @type {HTMLElement[]} */ ([...document.querySelectorAll('#route-list .nav-group')]);
const kinds = () => groups().map((g) => g.dataset.kind);
const search = (/** @type {string} */ v) => {
  const inp = /** @type {HTMLInputElement} */ (document.getElementById('nav-search'));
  inp.value = v;
  inp.dispatchEvent(new Event('input', { bubbles: true }));
};
const reset = () => {
  Object.assign(app, { calendarDrafts: new Map(), resourceDrafts: new Map(), vehicles: [], labels: [], labelsError: null, brandingsError: null, vehiclesError: null, calendarsError: null });
  search('');
  refreshAll();
};

describe('navigator: groups', () => {
  beforeEach(reset);

  it('shows the groups in the fixed order, with the line rows inside the first', () => {
    expect(kinds()).toEqual(['line', 'calendar', 'branding', 'vehicle', 'org', 'label', 'network']);
    expect(groups()[0].querySelectorAll('.route-item').length).toBe(2);
    expect(groups()[0].querySelector('.nav-gname')?.textContent).toBe('Linjer');
  });

  it('shows a calendar with its marker state and an unsaved dot after a draft', () => {
    const cal = () => /** @type {HTMLElement} */ (document.querySelector('.nav-calendar'));
    expect(cal().classList.contains('nav-state-expired')).toBe(true);
    expect(cal().querySelector('svg.nav-cal')).not.toBe(null);
    expect(cal().querySelector('.n-unsaved')).toBe(null);
    app.calendarDrafts.set('cal-1', { id: 'cal-1', name: 'V2', ranges: [['20200101', '20200301']] });
    refreshAll();
    expect(cal().querySelector('.n-unsaved')).not.toBe(null);
    expect(cal().querySelector('.nav-ic ~ .rl-code + .n-unsaved')).not.toBe(null); // right after the name
    expect(cal().textContent).toContain('V2');
  });

  it('folds a group with its header and remembers the fold', () => {
    const hdr = () => /** @type {HTMLElement} */ (groups()[0].querySelector('.nav-ghdr'));
    hdr().click();
    expect(groups()[0].classList.contains('folded')).toBe(true);
    expect(groups()[0].querySelectorAll('.route-item').length).toBe(0);
    expect(JSON.parse(localStorage.getItem('nepos.navFolds') ?? '{}')).toEqual({ line: true });
    refreshAll(); // "after a reload": the folds are read from storage
    expect(groups()[0].classList.contains('folded')).toBe(true);
    hdr().click();
    expect(groups()[0].querySelectorAll('.route-item').length).toBe(2);
  });
});

describe('navigator: search', () => {
  beforeEach(reset);

  it('hides groups without matches, case-insensitive, and shows the rest', () => {
    search('FERJ');
    expect(kinds()).toEqual(['line', 'branding']); // the line "Ferjerute" and the branding "Randsfjordferja"
    expect(document.querySelectorAll('#route-list .route-item').length).toBe(2);
    search('zzzz');
    expect(kinds()).toEqual([]);
    expect(document.getElementById('route-list')?.textContent).toContain('Ingen treff');
  });

  it('shows matching groups open whatever their fold, and an empty search restores the folds', () => {
    /** @type {HTMLElement} */ (groups()[0].querySelector('.nav-ghdr')).click();
    expect(groups()[0].classList.contains('folded')).toBe(true);
    search('gol');
    expect(groups()[0].classList.contains('folded')).toBe(false);
    expect(groups()[0].querySelectorAll('.route-item').length).toBe(1);
    search('');
    expect(groups()[0].classList.contains('folded')).toBe(true);
  });

  it('Esc in the field clears the search, and keys do not reach the grid', () => {
    search('gol');
    const inp = /** @type {HTMLInputElement} */ (document.getElementById('nav-search'));
    const onDoc = vi.fn();
    document.addEventListener('keydown', onDoc);
    inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    expect(onDoc).not.toHaveBeenCalled();
    inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    document.removeEventListener('keydown', onDoc);
    expect(inp.value).toBe('');
    expect(kinds().length).toBe(7);
  });
});

describe('navigator: the issues line', () => {
  it('words errors and warnings in English and Norwegian, singular and plural, leaving out zero parts', () => {
    setLang('en');
    expect(t('navIssues', 2, 1)).toBe('2 errors · 1 warning');
    expect(t('navIssues', 1, 3)).toBe('1 error · 3 warnings');
    expect(t('navIssues', 0, 2)).toBe('2 warnings');
    expect(t('navIssues', 1, 0)).toBe('1 error');
    setLang('no');
    expect(t('navIssues', 2, 1)).toBe('2 feil · 1 advarsel');
    expect(t('navIssues', 0, 3)).toBe('3 advarsler');
    expect(t('navIssues', 1, 0)).toBe('1 feil');
  });
});

describe('navigator: the New menu', () => {
  beforeEach(reset);
  const open = () => { /** @type {HTMLElement} */ (document.getElementById('nav-new')).click(); return /** @type {HTMLButtonElement[]} */ ([...document.querySelectorAll('.nav-new-menu button')]); };
  const close = () => document.querySelector('.nav-new-menu')?.remove();

  it('sits below the list (the navigator has the full height: no tools pane), and offers the kinds', () => {
    const el = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));
    expect(!!(el('route-list').compareDocumentPosition(el('nav-new')) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
    expect(document.getElementById('power-tools')).toBeNull();
    expect(el('nav-new').textContent).toBe('Ny');
    expect(open().map((b) => b.dataset.kind)).toEqual(['line', 'calendar', 'branding', 'vehicle', 'compound', 'label', 'network']);
    close();
  });

  it('Calendar, Branding and Label make a draft and open it in the Editor', () => {
    open().find((b) => b.dataset.kind === 'calendar')?.click();
    expect(currentPage()).toBe('edit');
    expect(app.editorKind).toBe('calendar');
    expect(app.calendarDrafts.size).toBe(1);
    expect(document.querySelector('.nav-calendar.active')).not.toBe(null); // the navigator marks the shown item
    setPage('edit');
    open().find((b) => b.dataset.kind === 'branding')?.click();
    expect(app.editorKind).toBe('resource');
    expect([...app.resourceDrafts.keys()].some((k) => k.startsWith('b:'))).toBe(true);
    setPage('edit');
    open().find((b) => b.dataset.kind === 'label')?.click();
    expect([...app.resourceDrafts.keys()].some((k) => k.startsWith('l:'))).toBe(true);
  });

  it('Line makes a new line', async () => {
    app.fs = createMemoryFs(); initListsPage();
    const before = app.routes.length;
    open().find((b) => b.dataset.kind === 'line')?.click();
    await new Promise((r) => setTimeout(r, 20));
    expect(app.routes.length).toBe(before + 1);
  });

  it('an entry is disabled when its source cannot be read', () => {
    app.labelsError = 'unreadable';
    const btns = open();
    expect(btns.find((b) => b.dataset.kind === 'label')?.disabled).toBe(true);
    expect(btns.find((b) => b.dataset.kind === 'branding')?.disabled).toBe(false);
    close();
    app.labelsError = null;
  });
});

describe('navigator: as a list (step 3)', () => {
  beforeEach(reset);

  it('puts an icon slot in every row, whatever the kind', () => {
    app.vehicles = [{ id: 'v1', name: 'Bus 12', colour: '#00ff00', transportMode: 'bus' }];
    app.labels = [{ id: 'l1', name: 'Rush', colour: '#ff0000' }];
    app.networks = new Map([['TST:Network:n', { id: 'TST:Network:n', name: 'Nordnett', code: 'NN', authorityId: '', colour: '' }]]);
    refreshAll();
    const rows = /** @type {HTMLElement[]} */ ([...document.querySelectorAll('.nav-item')]);
    expect(rows.length).toBeGreaterThan(6);
    for (const r of rows) expect(r.querySelector('.nav-ic svg, .nav-ic .nav-swatch'), r.dataset.kind).not.toBe(null);
    expect(document.querySelector('.nav-branding .nav-ic svg.kind-icon')).not.toBe(null);
    expect(document.querySelector('.nav-network .nav-ic svg.kind-icon')).not.toBe(null);
  });

  it('gives line rows the heavy inverted icon, unlike vehicles', () => {
    expect(document.querySelector('.nav-line .nav-ic svg.mode-icon')).not.toBe(null);
    expect(document.querySelector('.nav-line')?.classList.contains('nav-line')).toBe(true);
  });

  it('shows the count in each group band, and the number of matches while searching', () => {
    const count = (/** @type {string} */ k) => document.querySelector('.nav-group[data-kind="'+k+'"] .nav-gcount')?.textContent;
    expect(count('line')).toBe('2');
    expect(count('calendar')).toBe('1');
    expect(count('branding')).toBe('1');
    search('ferje');
    expect(count('line')).toBe('1');
  });
});

describe('chips in the navigator rows (2.8.1 step 7b)', () => {
  beforeEach(reset);
  it('a vehicle row has its hexagon chip at the end, after the unsaved dot; a label row has a cut-corner swatch; a network row its pill', () => {
    app.vehicles = [{ id: 'v1', name: 'Tram 2000', shortCode: 'T2', colour: '#f2d200', transportMode: 'tram' }];
    app.labels = [{ id: 'l1', name: 'Rush', colour: '#1a237e' }];
    app.routes = [{ code: G, text: text('#RUT;-1;X20;Oslo - Gol;;13;', '#MOD;bus;expressBus\r\n'), status: 'ok', issues: [] }];
    app.networkDrafts.set('n1', { id: 'n1', name: 'Bybane', code: 'BB', colour: '#2e8b57', authorityId: 'x' });
    refreshAll();
    const row = (/** @type {string} */ kind) => /** @type {HTMLElement} */ (document.querySelector(`.route-item[data-kind="${kind}"]`));
    const veh = row('vehicle');
    const chip = /** @type {HTMLElement} */ (veh.querySelector('.rl-top > .nav-chip .ic-vehicle'));
    expect(chip.textContent).toBe('T2');
    expect(chip.classList.contains('ic-sm')).toBe(true);
    expect(veh.querySelector('.rl-top')?.lastElementChild?.classList.contains('nav-chip')).toBe(true);
    expect(veh.querySelector('.nav-ic svg.mode-icon')).not.toBe(null); // the mode icon stays
    expect(row('label').querySelector('.nav-ic .nav-swatch.nav-swatch-label')).not.toBe(null);
    expect(row('label').querySelector('.nav-chip')).toBe(null);
    expect(row('network').querySelector('.rl-top > .nav-chip .ic-network')?.textContent).toBe('BB');
  });
});

describe('a new calendar made in the editor (backlog 161)', () => {
  it('stays in the navigator after Save, even when the Lists tab was last shown without it', async () => {
    app.fs = createMemoryFs(); initListsPage();
    setPage('lists'); refreshAll(); setPage('edit'); // the list's last view holds only the old calendar
    newDraft();
    const nameEl = /** @type {HTMLInputElement} */ (document.querySelector('#edit-other .ce-name'));
    nameEl.value = 'Ny kalender';
    nameEl.dispatchEvent(new Event('input', { bubbles: true }));
    const calRows = () => [...document.querySelectorAll('.route-item[data-kind="calendar"]')].map((r) => r.textContent);
    /** @type {HTMLButtonElement} */ (document.querySelector('.ce-save')).click();
    await vi.waitFor(() => expect(app.calendars.some((c) => c.name === 'Ny kalender')).toBe(true));
    await new Promise((r) => setTimeout(r, 0));
    expect(calRows().some((x) => x?.includes('Ny kalender'))).toBe(true);
  });
});

describe('a new line made in the editor (backlog 161)', () => {
  it('stays in the navigator after another line is opened, when the Lists tab was last shown without it', async () => {
    app.fs = createMemoryFs(); initListsPage();
    setPage('lists'); refreshAll(); setPage('edit');
    const { newRoute, selectRoute } = await import('../../src/ui/route-editor.js');
    await newRoute();
    const fresh = app.activeRoute;
    await selectRoute(G);
    refreshAll();
    expect([...document.querySelectorAll('.route-item[data-kind="line"]')].some((r) => /** @type {HTMLElement} */ (r).dataset.id === fresh)).toBe(true);
  });
});

describe('a line made by Duplicate or found in the folder (user 2026-12-24)', () => {
  it('a duplicate stays in the navigator when the Lists tab was last shown without it', async () => {
    app.fs = createMemoryFs(); initListsPage();
    setPage('lists'); refreshAll(); setPage('edit');
    const { duplicateLines } = await import('../../src/ui/line-batch.js');
    const made = await duplicateLines([G]);
    expect(made).toHaveLength(1);
    refreshAll();
    expect([...document.querySelectorAll('.route-item[data-kind="line"]')].some((r) => /** @type {HTMLElement} */ (r).dataset.id === made[0])).toBe(true);
  });
});
