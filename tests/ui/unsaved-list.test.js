// @vitest-environment jsdom
// One list of "what is unsaved" (review 2, backlog 153): leaving, "Save all", "Discard all", the menu, Lists and the tab-close
// guard all count and handle lines, calendars, fares, resources (brands, labels, vehicles, organisations) and networks the same way.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadAppMarkup, flush } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { setLang } from '../../src/i18n/strings.js';
import { initShell, setPage, beforeLeave, refreshAll } from '../../src/ui/shell.js';
import { initNavigator } from '../../src/ui/navigator.js';
import { initProjectUi, openFs, closeProject } from '../../src/ui/project-ui.js';
import { initGrid } from '../../src/ui/grid.js';
import { initFootnoteEditor } from '../../src/ui/footnote-editor.js';
import { initRouteEditor, discardAllChanges } from '../../src/ui/route-editor.js';
import { initCalendarsPage } from '../../src/ui/calendars-page.js';
import { initResourcesPage } from '../../src/ui/resources-page.js';
import { initListsPage } from '../../src/ui/lists-page.js';
import { initFaresPage } from '../../src/ui/fares-page.js';
import { MENUS, initMenus } from '../../src/ui/menus.js';
import { unsavedTotal } from '../../src/ui/unsaved.js';
import { createMemoryFs, readText } from '../../src/project/fs.js';
import { createProject } from '../../src/project/create.js';
import { writeRoute } from '../../src/project/routes.js';
import { writeBrandings } from '../../src/project/brandings-store.js';
import { sample } from '../fixtures/sample-project.js';

const B = { id: 'TST:Branding:x', name: 'Ekspressen', shortName: '', description: '', url: 'https://ex.no', imageUrl: '' };
const NET = { id: 'n1', name: 'Bybane', code: 'B2', authorityId: 'TST:Authority:1', colour: '', isNew: true, applyTo: [] };
const cat = { id: 'x1', name: 'Honnør', userType: 'senior', minAge: 67, maxAge: null };
const brandDraft = (name = 'NYTT NAVN') => app.resourceDrafts.set('b:TST:Branding:x', { ...B, name });
const key = (o) => document.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...o }));
const settle = async () => { for (let i = 0; i < 6; i++) await flush(); };
const editItem = (label) => /** @type {any} */ (MENUS[1].items()).find((i) => typeof i === 'object' && i.label === label);
let fs, wired = false;
beforeEach(async () => {
  loadAppMarkup(); initShell(); setPage('edit'); initNavigator(); await initProjectUi({ restoreLast: false });
  if (!wired) { initGrid(); initFootnoteEditor(); wired = true; }
  initRouteEditor(); initMenus(); initCalendarsPage(); initResourcesPage(); initListsPage(); initFaresPage();
  window.confirm = vi.fn(() => true); window.alert = vi.fn(); setLang('no');
  fs = createMemoryFs(); await createProject(fs, { name: 'Test', codespace: 'TST' });
  await writeRoute(fs, '20', sample.routes[1].text); await writeBrandings(fs, [B]); await openFs(fs);
  /** @type {HTMLDialogElement} */ (document.getElementById('check-dlg')).close();
});
const brandingsOnDisk = async () => JSON.parse(await readText(fs, 'data/brandings.json'));

describe('closing the project', () => {
  it('asks about an unsaved brand, and "yes" saves it first', async () => {
    brandDraft(); await closeProject(); await settle();
    expect(window.confirm).toHaveBeenCalledTimes(1);
    expect(app.meta).toBeNull();
    expect(JSON.stringify(await brandingsOnDisk())).toContain('NYTT NAVN');
  });
  it('"no" keeps the project open and the brand unsaved', async () => {
    brandDraft(); window.confirm = vi.fn(() => false); await closeProject(); await settle();
    expect(app.meta).not.toBeNull(); expect(app.resourceDrafts.size).toBe(1);
  });
  it('asks about an unapplied network, and "yes" applies it', async () => {
    app.networkDrafts.set('n1', { ...NET }); await closeProject(); await settle();
    expect(window.confirm).toHaveBeenCalledTimes(1); expect(app.meta).toBeNull(); expect(app.networkDrafts.size).toBe(0);
  });
  it('a network without a name cannot be applied: the project stays open and the draft stays', async () => {
    app.networkDrafts.set('n1', { ...NET, name: '' }); await closeProject(); await settle();
    expect(app.meta).not.toBeNull(); expect(app.networkDrafts.size).toBe(1);
  });
  it('a new brand without a name cannot be saved: the project stays open and the draft stays', async () => {
    app.resourceDrafts.set('b:new', { ...B, id: 'TST:Branding:new', name: '' }); await closeProject(); await settle();
    expect(app.meta).not.toBeNull(); expect(app.resourceDrafts.size).toBe(1);
  });
  it('the export check asks about a unsaved brand too', async () => {
    brandDraft(); expect(await beforeLeave('export')).toBe(true);
    expect(/** @type {any} */ (window.confirm).mock.calls[0][0]).toContain('Eksporten');
    expect(JSON.stringify(await brandingsOnDisk())).toContain('NYTT NAVN');
  });
});

describe('just visiting Fares (review 50)', () => {
  it('seeds the three starting categories, but they are not an unsaved change', async () => {
    setPage('fares'); await settle();
    expect(app.fareDrafts.size).toBe(3); expect(unsavedTotal()).toBe(0);
    expect(editItem('Lagre alle endringer').disabled).toBe(true);
  });
  it('closing the project does not ask, and "Save all" does not write them', async () => {
    setPage('fares'); await settle();
    await closeProject(); await settle();
    expect(window.confirm).not.toHaveBeenCalled(); expect(app.meta).toBeNull();
  });
  it('Ctrl+Shift+S after a visit does not create data/fares.json', async () => {
    setPage('fares'); await settle(); key({ key: 's', ctrlKey: true, shiftKey: true }); await settle();
    expect(await readText(fs, 'data/fares.json')).toBeNull();
  });
  it('they count once a category is edited, and Save on the page writes them', async () => {
    setPage('fares'); await settle();
    const first = [...app.fareDrafts][0]; app.fareDrafts.set(first[0], { kind: 'category', value: { ...first[1].value, name: 'Vanlig' } });
    expect(unsavedTotal()).toBe(3);
    app.fareSelected = first[0]; setPage('edit'); setPage('fares'); await settle();
    /** @type {HTMLButtonElement} */ (document.querySelector('#fares-body .ce-save')).click(); await settle();
    expect(await readText(fs, 'data/fares.json')).toContain('Vanlig'); expect(app.fareDrafts.size).toBe(0);
  });
  it('the Save button of a seeded category still writes the starting categories', async () => {
    setPage('fares'); await settle();
    app.fareSelected = [...app.fareDrafts.keys()][0]; setPage('edit'); setPage('fares'); await settle();
    /** @type {HTMLButtonElement} */ (document.querySelector('#fares-body .ce-save')).click(); await settle();
    expect(await readText(fs, 'data/fares.json')).toContain('Honnør'); expect(app.fareDrafts.size).toBe(0);
  });
});

describe('the question says what is unsaved', () => {
  it('one calendar is not "1 linjer"', async () => {
    app.calendarDrafts.set('c9', { id: 'c9', name: 'Ny', ranges: [['20260101', '20260102']] });
    await beforeLeave();
    const text = /** @type {any} */ (window.confirm).mock.calls[0][0];
    expect(text).not.toContain('linjer'); expect(text).toContain('1 ulagret endring');
  });
  it('several kinds are added up and counted as changes', async () => {
    brandDraft(); app.calendarDrafts.set('c9', { id: 'c9', name: 'Ny', ranges: [['20260101', '20260102']] }); app.fareDrafts.set('c:x1', { kind: 'category', value: cat });
    await beforeLeave();
    expect(/** @type {any} */ (window.confirm).mock.calls[0][0]).toContain('3 ulagrede endringer');
  });
  it('in English too', async () => {
    setLang('en'); app.calendarDrafts.set('c9', { id: 'c9', name: 'Ny', ranges: [['20260101', '20260102']] });
    await beforeLeave();
    expect(/** @type {any} */ (window.confirm).mock.calls[0][0]).toContain('1 unsaved change.');
  });
});

describe('Discard all', () => {
  it('is on, asks and works when only a brand is unsaved', async () => {
    brandDraft(); const item = editItem('Forkast alle endringer');
    expect(item.disabled).toBe(false);
    discardAllChanges();
    expect(window.confirm).toHaveBeenCalledTimes(1); expect(app.resourceDrafts.size).toBe(0);
  });
  it('is on when only a network is unsaved, and drops it', async () => {
    app.networkDrafts.set('n1', { ...NET });
    expect(editItem('Forkast alle endringer').disabled).toBe(false);
    discardAllChanges(); expect(app.networkDrafts.size).toBe(0);
  });
  it('is off when nothing is unsaved', async () => {
    expect(editItem('Forkast alle endringer').disabled).toBe(true); expect(editItem('Lagre alle endringer').disabled).toBe(true);
  });
});

describe('Save all', () => {
  it('Ctrl+Shift+S saves a fare edit, a brand and applies a network', async () => {
    brandDraft(); app.fareDrafts.set('c:x1', { kind: 'category', value: cat }); app.networkDrafts.set('n1', { ...NET });
    key({ key: 's', ctrlKey: true, shiftKey: true }); await settle();
    expect(app.resourceDrafts.size).toBe(0); expect(app.fareDrafts.size).toBe(0); expect(app.networkDrafts.size).toBe(0);
    expect(await readText(fs, 'data/fares.json')).toContain('Honnør');
  });
  it('the menu item is on for a network alone', async () => {
    app.networkDrafts.set('n1', { ...NET }); expect(editItem('Lagre alle endringer').disabled).toBe(false);
  });
  it('Lists: Ctrl+S and the footer save fare edits and networks too', async () => {
    setPage('lists'); app.fareDrafts.set('c:x1', { kind: 'category', value: cat }); app.networkDrafts.set('n1', { ...NET });
    key({ key: 's', ctrlKey: true }); await settle();
    expect(app.fareDrafts.size).toBe(0); expect(app.networkDrafts.size).toBe(0);
  });
  it('Lists: the footer button is on for a fare edit or a network alone, and saves it', async () => {
    setPage('lists'); app.fareDrafts.set('c:x1', { kind: 'category', value: cat });
    const save = () => /** @type {HTMLButtonElement} */ (document.querySelector('#lists-root .lv-foot-save'));
    refreshAll(); await settle();
    expect(save().disabled).toBe(false); save().click(); await settle();
    expect(app.fareDrafts.size).toBe(0);
    app.networkDrafts.set('n1', { ...NET }); refreshAll(); await settle();
    expect(save().disabled).toBe(false); save().click(); await settle();
    expect(app.networkDrafts.size).toBe(0);
  });
});

describe('closing the browser tab', () => {
  it('warns for a fare edit, a brand and a network, and not for nothing', async () => {
    const warns = () => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; };
    expect(warns()).toBe(false);
    brandDraft(); expect(warns()).toBe(true); app.resourceDrafts.clear();
    app.networkDrafts.set('n1', { ...NET }); expect(warns()).toBe(true); app.networkDrafts.clear();
    app.fareDrafts.set('c:x1', { kind: 'category', value: cat }); expect(warns()).toBe(true);
  });
});
