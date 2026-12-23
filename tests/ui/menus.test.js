// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadAppMarkup, flush } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell, setPage, currentPage } from '../../src/ui/shell.js';
import { initCalendarsPage } from '../../src/ui/calendars-page.js';
import { initResourcesPage, newBrandingDraft } from '../../src/ui/resources-page.js';
import { initNetworkEditor, newNetworkDraft } from '../../src/ui/network-editor.js';
import { showInEditor } from '../../src/ui/editor-host.js';
import { initNavigator } from '../../src/ui/navigator.js';
import { initProjectUi, openFs, openRecent } from '../../src/ui/project-ui.js';
import { initGrid, grid } from '../../src/ui/grid.js';
import { quayInfo } from '../../src/ui/quays.js';
import { initFootnoteEditor } from '../../src/ui/footnote-editor.js';
import { initRouteEditor, selectRoute } from '../../src/ui/route-editor.js';
import { initMenus, reloadRecent } from '../../src/ui/menus.js';
import { setRecentStore, rememberFolder, loadRecentFolders } from '../../src/ui/recent-folders.js';
import { createMemoryFs } from '../../src/project/fs.js';
import { createProject } from '../../src/project/create.js';
import { writeRoute } from '../../src/project/routes.js';
import { sample } from '../fixtures/sample-project.js';

let wired = false;

beforeEach(async () => {
  loadAppMarkup();
  initShell();
  setPage('edit');
  initNavigator();
  await initProjectUi({ restoreLast: false });
  if (!wired) { initGrid(); initFootnoteEditor(); wired = true; }
  initRouteEditor();
  initMenus();
  initCalendarsPage();
  initResourcesPage();
  initNetworkEditor();
  window.confirm = vi.fn(() => true);
  app.settings.lang = 'no';
  const fs = createMemoryFs();
  await createProject(fs, { name: 'Test', codespace: 'TST' });
  await writeRoute(fs, '20', sample.routes[1].text);
  await openFs(fs);
  /** @type {any} */ (document.getElementById('check-dlg')).close();
});

const openMenu = (/** @type {number} */ i) => /** @type {HTMLElement} */ (document.querySelector(`.mb-menu[data-menu="${i}"]`)).click();
const items = () => [...document.querySelectorAll('.mb-drop:not(.mb-subdrop) > .mb-item')].map((e) => e.querySelector('.mb-label')?.textContent);
const item = (/** @type {string} */ label) => /** @type {HTMLElement} */ ([...document.querySelectorAll('.mb-item')].find((e) => e.querySelector('.mb-label')?.textContent === label));

describe('menu bar', () => {
  it('has the four menus with their items', () => {
    openMenu(0);
    expect(items()).toEqual(['Nytt prosjekt…', 'Åpne prosjekt…', 'Åpne nylig', 'Prosjektinnstillinger…', 'Lag kopi av prosjekt…', 'Bytt codespace…', 'Lukk prosjekt']);
    openMenu(1);
    expect(document.querySelector('.mb-menu[data-menu="1"]')?.textContent).toBe('Rediger');
    expect(items()).toEqual(['Ny linje', 'Ny kalender', 'Lagre', 'Lagre alle endringer', 'Forkast alle endringer']);
    openMenu(2);
    expect(items()).toEqual(['Språk', 'Lys/mørk', 'Fargetema', 'Vis stoppenes privatkode', 'Automatisk ruting']);
    openMenu(3);
    expect(items()).toEqual(['Hurtigtaster', 'Brukerveiledning', 'Levering til Entur', 'Versjonshistorikk', 'GitHub']);
  });

  it('switches the stops\' private codes on and off from Visning, and remembers it', () => {
    openMenu(0);
    openMenu(2);
    const was = !!app.settings.showPrivateCode;
    item('Vis stoppenes privatkode').click();
    expect(app.settings.showPrivateCode).toBe(!was);
    app.settings.showPrivateCode = was;
  });

  it('turns automatic routing on and off from Visning (routing editor, 2026-10-31)', () => {
    openMenu(0);
    openMenu(2);
    const was = !!app.settings.autoRoute;
    item('Automatisk ruting').click();
    expect(app.settings.autoRoute).toBe(!was);
    app.settings.autoRoute = was;
  });

  it('shows the private codes in the open timetable at once, with no reload (user 2026-10-19)', async () => {
    await selectRoute('20');
    for (const st of grid.stops) if (st.stopId != null) quayInfo.set(String(st.stopId), /** @type {any} */ ({ quayId: String(st.stopId), publicCode: '', privateCode: '06', stopPlaceId: '', stopPlaceName: '', mode: 'bus', lat: 0, lon: 0 }));
    app.settings.showPrivateCode = false;
    openMenu(0);
    openMenu(2);
    item('Vis stoppenes privatkode').click();
    await flush();
    expect(document.querySelector('#tbl .g-priv')?.textContent).toBe('06');
    app.settings.showPrivateCode = false;
    quayInfo.clear();
  });

  it('shows the keyboard shortcuts and the Entur contact from the Hjelp menu', () => {
    openMenu(0); // the menu bar keeps its open menu between tests: switch to Hjelp
    openMenu(3);
    item('Hurtigtaster').click();
    const dlg = /** @type {any} */ (document.getElementById('help-dlg'));
    expect(dlg.open).toBe(true);
    expect(dlg.textContent).toContain('Alt+M');
    expect(dlg.textContent).toContain('Ctrl+S');
    dlg.close();
    openMenu(0);
    openMenu(3);
    item('Levering til Entur').click();
    expect(dlg.querySelector('a[href="mailto:kollektivdata@entur.org"]')).not.toBeNull();
  });

  it('disables save-all and discard-all when nothing is unsaved', () => {
    openMenu(1);
    expect(item('Lagre alle endringer').classList.contains('disabled')).toBe(true);
    expect(item('Forkast alle endringer').classList.contains('disabled')).toBe(true);
  });

  it('closes on Escape and on a click outside', () => {
    openMenu(0);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(document.querySelector('.mb-drop')).toBe(null);
    openMenu(0);
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(document.querySelector('.mb-drop')).toBe(null);
  });

  it('switches language from the Visning menu', () => {
    openMenu(2);
    item('Språk').click();
    item('English').click();
    expect(app.settings.lang).toBe('en');
    expect(document.querySelector('.mb-menu[data-menu="2"]')?.textContent).toBe('View');
  });

  it('closes the project after the unsaved-changes check', async () => {
    window.confirm = vi.fn(() => true);
    openMenu(0);
    item('Lukk prosjekt').click();
    await flush(); await flush();
    expect(app.meta).toBe(null);
    expect(app.routes).toEqual([]);
  });

  it('keeps the project when a recent folder refuses access', async () => {
    const handle = { name: 'Gammel', queryPermission: async () => 'prompt', requestPermission: async () => 'denied' };
    window.confirm = vi.fn(() => false);
    await openRecent(handle);
    expect(app.meta?.name).toBe('Test');
    expect(/** @type {any} */ (window.confirm).mock.calls[0][0]).toContain('Gammel');
  });
});

describe('recent folders that are gone', () => {
  /** @type {Map<string, any>} */
  let store;
  beforeEach(async () => {
    store = new Map();
    setRecentStore({ get: async (k) => store.get(k) ?? null, put: async (k, v) => { store.set(k, v); } });
  });

  it('offers to take a folder off the list when it cannot be opened, and keeps the project', async () => {
    const gone = { name: 'Gammel', queryPermission: async () => 'granted', requestPermission: async () => 'granted',
      values: () => ({ next: async () => { throw new DOMException('gone', 'NotFoundError'); }, [Symbol.asyncIterator]() { return this; } }) };
    await rememberFolder(gone);
    window.confirm = vi.fn(() => true);
    await openRecent(gone);
    expect(window.confirm).toHaveBeenCalled();
    expect(await loadRecentFolders()).toEqual([]);
    expect(app.meta?.name).toBe('Test');
  });

  it('keeps it on the list when the user says no', async () => {
    const denied = { name: 'Gammel', queryPermission: async () => 'prompt', requestPermission: async () => 'denied' };
    await rememberFolder(denied);
    window.confirm = vi.fn(() => false);
    await openRecent(denied);
    expect((await loadRecentFolders()).map((f) => f.name)).toEqual(['Gammel']);
  });

  it('clears the whole list from the menu', async () => {
    await rememberFolder({ name: 'A' });
    await rememberFolder({ name: 'B' });
    await reloadRecent();
    openMenu(0);
    item('Åpne nylig').click();
    item('Tøm listen').click();
    await flush(); await flush();
    expect(await loadRecentFolders()).toEqual([]);
  });
});

describe('project settings and title', () => {
  it('shows the project as a title on the right, not as a button', () => {
    expect(document.getElementById('delivery-btn')).toBeNull();
    expect(document.getElementById('project-title')?.textContent).toBe('Test (TST)');
  });

  it('says in the tooltip where the data is: name · codespace, then the folder name (never a path)', async () => {
    const { app } = await import('../../src/ui/state.js');
    const { refreshAll } = await import('../../src/ui/shell.js');
    const was = app.handle;
    app.handle = /** @type {any} */ ({ name: 'MinMappe' });
    refreshAll();
    expect(document.getElementById('project-title')?.title).toBe('Test · TST\nMappe: MinMappe');
    app.handle = null;
    refreshAll();
    expect(document.getElementById('project-title')?.title).toBe('Test · TST');
    app.handle = was;
  });

  it("sets the project's speed limits in Prosjektinnstillinger (customer 2026-10-19)", async () => {
    openMenu(0);
    item('Prosjektinnstillinger…').click();
    const bus = /** @type {HTMLInputElement} */ (document.querySelector('#settings-speed input[data-mode="bus"]'));
    expect(bus.value).toBe('');
    expect(bus.placeholder).toBe('80');
    bus.value = '120';
    document.getElementById('pop-save')?.click();
    await flush(); await flush();
    expect(app.meta?.speedLimits).toEqual({ bus: 120 });
    openMenu(0);
    item('Prosjektinnstillinger…').click();
    expect(/** @type {HTMLInputElement} */ (document.querySelector('#settings-speed input[data-mode="bus"]')).value).toBe('120');
    /** @type {any} */ (document.getElementById('settings-dlg')).close();
  });

  it('review 59 (F-2): a speed limit in the project file that is not a number is not put in the dialog as markup', async () => {
    const was = app.meta;
    app.meta = /** @type {any} */ ({ ...app.meta, speedLimits: { bus: '"><img src=x onerror="window.__ran = 1">', tram: 90 } });
    openMenu(0);
    item('Prosjektinnstillinger…').click();
    expect(document.querySelector('#settings-speed img')).toBeNull();
    expect(/** @type {HTMLInputElement} */ (document.querySelector('#settings-speed input[data-mode="bus"]')).value).toBe('');
    expect(/** @type {HTMLInputElement} */ (document.querySelector('#settings-speed input[data-mode="tram"]')).value).toBe('90');
    /** @type {any} */ (document.getElementById('settings-dlg')).close();
    app.meta = was;
  });

  it('has "Prosjektinnstillinger…" in the Prosjekt menu, where the name is changed', async () => {
    openMenu(0);
    item('Prosjektinnstillinger…').click();
    const dlg = /** @type {any} */ (document.getElementById('settings-dlg'));
    expect(dlg.open).toBe(true);
    expect(dlg.textContent).toContain('TST');
    /** @type {HTMLInputElement} */ (document.getElementById('pop-name')).value = 'Nytt navn';
    document.getElementById('pop-save')?.click();
    await flush(); await flush();
    expect(app.meta?.name).toBe('Nytt navn');
    expect(dlg.open).toBe(false);
    expect(document.getElementById('project-title')?.textContent).toBe('Nytt navn (TST)');
  });
});

describe('changing the codespace', () => {
  it('rewrites the project to a new codespace from "Bytt codespace…"', async () => {
    openMenu(0);
    item('Bytt codespace…').click();
    const dlg = /** @type {any} */ (document.getElementById('cs-dlg'));
    expect(dlg.open).toBe(true);
    expect(dlg.textContent).not.toMatch(/koderom/i);
    const input = /** @type {HTMLInputElement} */ (document.getElementById('cs-new'));
    input.value = 'ab';
    document.getElementById('cs-ok')?.click();
    await flush();
    expect(dlg.open).toBe(true);                       // two letters: refused, the dialog stays
    expect(document.getElementById('cs-error')?.textContent).not.toBe('');
    input.value = 'abc';
    document.getElementById('cs-ok')?.click();
    for (let i = 0; i < 10; i++) await flush();
    expect(app.meta?.codespace).toBe('ABC');
    expect(app.routes.find((r) => r.code === '20')?.text).toMatch(/^#LEV;[^;\r\n]*;ABC/);
    expect(document.getElementById('project-title')?.textContent).toBe('Test (ABC)');
  });

  it('never says "koderom": codespace is a technical term', () => {
    for (const lang of ['no']) {
      app.settings.lang = lang;
      expect(JSON.stringify(Object.values(document.querySelectorAll('[data-lk]')).map((e) => e.textContent))).not.toMatch(/koderom|kodeområde/i);
    }
  });
});

describe('the Rediger menu covers lines and calendars', () => {
  it('"Ny kalender" opens a new, unsaved calendar in the Editor', () => {
    openMenu(0); openMenu(1);
    item('Ny kalender').click();
    expect(currentPage()).toBe('edit');
    expect(app.editorKind).toBe('calendar');
    expect(app.calendarDrafts.size).toBe(1);
    expect(app.calendarSelected).toBe([...app.calendarDrafts.keys()][0]);
    app.calendarDrafts.clear(); app.calendarSelected = null;
  });

  it('"Lagre alle endringer" and "Forkast alle endringer" include unsaved calendars', async () => {
    app.calendarDrafts.set('k1', { id: 'k1', name: 'Høst', ranges: [] });
    openMenu(0); openMenu(1);
    expect(item('Lagre alle endringer').classList.contains('disabled')).toBe(false);
    item('Lagre alle endringer').click();
    for (let i = 0; i < 8; i++) await flush();
    expect(app.calendars.map((c) => c.name)).toContain('Høst');
    expect(app.calendarDrafts.size).toBe(0);
    app.calendarDrafts.set('k1', { id: 'k1', name: 'Vinter', ranges: [] });
    openMenu(0); openMenu(1);
    item('Forkast alle endringer').click();
    expect(app.calendarDrafts.size).toBe(0);
  });

  it('Ctrl+Shift+S saves all changes from any page, and the menu says so', async () => {
    app.calendarDrafts.set('k3', { id: 'k3', name: 'Høst', ranges: [] });
    setPage('lists');
    openMenu(0); openMenu(1);
    expect(item('Lagre alle endringer').textContent).toContain('Ctrl+Shift+S');
    document.body.click();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'S', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }));
    for (let i = 0; i < 8; i++) await flush();
    expect(app.calendars.map((c) => c.name)).toContain('Høst');
    expect(app.calendarDrafts.size).toBe(0);
    setPage('edit');
  });

  it('Ctrl+S saves the calendar the Editor shows', async () => {
    app.calendarDrafts.set('k2', { id: 'k2', name: 'Vår', ranges: [] });
    app.calendarSelected = 'k2'; app.editorKind = 'calendar';
    setPage('edit');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true }));
    for (let i = 0; i < 8; i++) await flush();
    expect(app.calendars.map((c) => c.name)).toContain('Vår');
    app.editorKind = 'line';
  });
});

describe('Save follows what the Editor shows (review 52, E-11)', () => {
  const saveItem = () => { openMenu(0); openMenu(1); return item('Lagre'); };
  const closeMenus = () => document.body.click();
  const ctrlS = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true }));

  it('a resource shown and unsaved: Save is enabled though the line is clean; a clean resource shown and the line unsaved: disabled', async () => {
    await selectRoute('20');
    expect(app.dirty).toBe(false);
    newBrandingDraft();
    expect(app.editorKind).toBe('resource');
    expect(saveItem().classList.contains('disabled')).toBe(false);
    closeMenus();
    // the line is dirty but hidden behind a resource with nothing to save
    app.resourceDrafts.clear();
    app.dirty = true;
    expect(saveItem().classList.contains('disabled')).toBe(true);
    closeMenus();
    app.dirty = false; showInEditor('line'); app.resourceSelected = null;
  });

  it('a network draft shown: Save is enabled, and Ctrl+S applies it', async () => {
    await selectRoute('20');
    newNetworkDraft();
    const id = /** @type {string} */ (app.networkSelected);
    expect(app.editorKind).toBe('network');
    const d = /** @type {any} */ (app.networkDrafts.get(id));
    d.name = 'Nett'; d.code = 'N1'; d.authorityId = d.authorityId || 'TST:Authority:1';
    expect(saveItem().classList.contains('disabled')).toBe(false);
    closeMenus();
    ctrlS();
    for (let i = 0; i < 8; i++) await flush();
    expect(app.networkDrafts.size).toBe(0);
    showInEditor('line'); app.networkSelected = null;
  });

  it('the status bar says unsaved for the resource shown though the line is clean', async () => {
    await selectRoute('20');
    const bar = () => document.getElementById('sb-save')?.textContent ?? '';
    expect(bar()).toBe('Lagret');
    newBrandingDraft();
    expect(bar()).toBe('Ulagrede endringer');
    app.resourceDrafts.clear(); showInEditor('line'); app.resourceSelected = null;
    expect(bar()).toBe('Lagret');
  });
});
