// @vitest-environment jsdom
// Ctrl+S while the cursor is still in a field saves what is typed there (review 16, backlog 153): a price on the Fares page, the line's
// name in the header and a line note. Before, the value was left out of the file, or lost when the page redrew.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadAppMarkup, flush } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell, setPage } from '../../src/ui/shell.js';
import { initNavigator } from '../../src/ui/navigator.js';
import { initProjectUi, openFs } from '../../src/ui/project-ui.js';
import { initGrid } from '../../src/ui/grid.js';
import { initFootnoteEditor } from '../../src/ui/footnote-editor.js';
import { initRouteEditor, selectRoute } from '../../src/ui/route-editor.js';
import { initFaresPage } from '../../src/ui/fares-page.js';
import { initMenus } from '../../src/ui/menus.js';
import { createMemoryFs, readText } from '../../src/project/fs.js';
import { createProject } from '../../src/project/create.js';
import { writeRoute, readRoute } from '../../src/project/routes.js';
import { newProduct, defaultCategories } from '../../src/core/fares.js';
import { sample } from '../fixtures/sample-project.js';

const settle = async () => { for (let i = 0; i < 8; i++) await flush(); };
const key = (o, el = /** @type {Document | HTMLElement} */ (document)) => el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...o }));
const cats = defaultCategories({ adult: 'V', child: 'B', senior: 'H' });
let fs, wired = false;
beforeEach(async () => {
  loadAppMarkup(); initShell(); setPage('edit'); initNavigator(); await initProjectUi({ restoreLast: false });
  if (!wired) { initGrid(); initFootnoteEditor(); wired = true; }
  initRouteEditor(); initMenus(); initFaresPage();
  window.confirm = vi.fn(() => true); window.alert = vi.fn();
  fs = createMemoryFs(); await createProject(fs, { name: 'Test', codespace: 'TST' });
  await writeRoute(fs, '20', sample.routes[1].text); await openFs(fs);
  /** @type {HTMLDialogElement} */ (document.getElementById('check-dlg')).close();
  await selectRoute('20');
});

/** A product on the open table set, so the Fares page shows its matrix. */
const giveProduct = () => {
  const p = newProduct('Enkel', cats); app.fares = { categories: cats, products: [p] };
  const set = app.routeState.tableSets.find((s) => s.id === app.routeState.activeSet);
  set.uid ??= 'u-1'; set.fareIds = [p.id];
  return p;
};
const cells = () => /** @type {HTMLInputElement[]} */ ([...document.querySelectorAll('#fares-body .fm input')]).filter((i) => !i.readOnly);
const typeNoChange = (/** @type {HTMLInputElement} */ i, /** @type {string} */ v) => { i.focus(); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); };

describe('a price on the Fares page', () => {
  it('Ctrl+S while the cursor is in the cell saves it', async () => {
    giveProduct(); setPage('fares'); await settle();
    const i = cells()[0]; typeNoChange(i, '42');
    key({ key: 's', ctrlKey: true }); await settle();
    expect(JSON.stringify(JSON.parse(await readText(fs, 'data/fares.json')).products[0].prices)).toContain('42');
  });
  it('when something else is unsaved too, the page is redrawn and the price is still there', async () => {
    const p = giveProduct(); setPage('fares'); await settle();
    app.fareDrafts.set(`c:${cats[0].id}`, { kind: 'category', value: { ...cats[0], name: 'Voksen 2' } }); // another unsaved edit: Ctrl+S saves it and redraws the page
    typeNoChange(cells()[0], '55');
    key({ key: 's', ctrlKey: true }); await settle();
    const f = JSON.parse(await readText(fs, 'data/fares.json'));
    expect(f.categories[0].name).toBe('Voksen 2');
    expect(JSON.stringify(f.products.find((x) => x.id === p.id).prices)).toContain('55');
  });
  it('Ctrl+Shift+S does the same', async () => {
    giveProduct(); setPage('fares'); await settle();
    typeNoChange(cells()[0], '42');
    key({ key: 's', ctrlKey: true, shiftKey: true }); await settle();
    expect(JSON.stringify(JSON.parse(await readText(fs, 'data/fares.json')).products[0].prices)).toContain('42');
  });
});

describe('the line header', () => {
  it('a name still being typed is in the file after Ctrl+Shift+S', async () => {
    const n = /** @type {HTMLInputElement} */ (document.getElementById('rh-name')); n.focus(); n.value = 'Nytt linjenavn'; n.dispatchEvent(new Event('input', { bubbles: true }));
    key({ key: 's', ctrlKey: true, shiftKey: true }); await settle();
    expect(await readRoute(fs, '20')).toContain('Nytt linjenavn');
    expect(app.dirty).toBe(false);
  });
});

describe('a line note being typed', () => {
  const openNote = () => { /** @type {HTMLElement} */ (document.getElementById('kom-bar')).click(); return /** @type {HTMLInputElement} */ (document.querySelector('.kom-edit')); };
  it('the first Ctrl+S in the field writes it', async () => {
    const input = openNote(); input.focus(); input.value = 'Ny merknad';
    key({ key: 's', ctrlKey: true }, input); await settle();
    expect(await readRoute(fs, '20')).toContain('Ny merknad');
    expect(app.dirty).toBe(false);
  });
  it('the blur that follows when the field goes away changes nothing and does not throw', async () => {
    const input = openNote(); input.focus(); input.value = 'Ny merknad';
    key({ key: 's', ctrlKey: true }, input); await settle();
    expect(() => input.dispatchEvent(new Event('blur'))).not.toThrow();
    expect(app.dirty).toBe(false); expect(document.getElementById('kom-bar')?.textContent).toContain('Ny merknad');
  });
  it('Ctrl+Shift+S saves the note and the other kinds too', async () => {
    const input = openNote(); input.focus(); input.value = 'Ny merknad';
    app.calendars = [{ id: 'c1', name: 'Vinter', ranges: [['20260101', '20260131']] }];
    app.calendarDrafts.set('c1', { id: 'c1', name: 'Vinter 2', ranges: [['20260101', '20260131']] });
    key({ key: 's', ctrlKey: true, shiftKey: true }, input); await settle();
    expect(await readRoute(fs, '20')).toContain('Ny merknad');
    expect(app.calendarDrafts.size).toBe(0);
  });
  it('Enter still keeps the note once', async () => {
    const input = openNote(); input.focus(); input.value = 'Fra Enter';
    key({ key: 'Enter' }, input); await settle();
    expect(app.routeState.kom).toBe('Fra Enter');
  });
});
