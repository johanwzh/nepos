// @vitest-environment jsdom
// The Editor shows the open line, a calendar or a resource (2.8 step 4): the line's parts are hidden, not unloaded.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadAppMarkup } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell, setPage, currentPage } from '../../src/ui/shell.js';
import { initNavigator } from '../../src/ui/navigator.js';
import { initProjectUi, openFs } from '../../src/ui/project-ui.js';
import { initGrid, grid } from '../../src/ui/grid.js';
import { initFootnoteEditor } from '../../src/ui/footnote-editor.js';
import { initRouteEditor, selectRoute } from '../../src/ui/route-editor.js';
import { initCalendarsPage } from '../../src/ui/calendars-page.js';
import { initResourcesPage } from '../../src/ui/resources-page.js';
import { initListsPage } from '../../src/ui/lists-page.js';
import { resetGroupedStates, resetListStates } from '../../src/ui/list-view.js';
import { showInEditor, renderEditorContent } from '../../src/ui/editor-host.js';
import { createMemoryFs } from '../../src/project/fs.js';
import { createProject } from '../../src/project/create.js';
import { writeRoute } from '../../src/project/routes.js';
import { writeOrgs } from '../../src/project/orgs-store.js';
import { sample } from '../fixtures/sample-project.js';
import { projectCopy } from '../fixtures/orgs.js';
import { parseERN } from '../../src/core/ern/parse.js';
import { serializeERN } from '../../src/core/ern/serialize.js';

const route20 = serializeERN(parseERN(sample.routes[1].text), '20', { delivery: { name: 'Test', codespace: 'TST' }, orgs: sample.orgs });
const press = (/** @type {string} */ key, opts = {}) => document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...opts }));
const el = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));
const shown = (/** @type {string} */ id) => getComputedStyle(el(id)).display !== 'none';
let wired = false;

beforeEach(async () => {
  loadAppMarkup();
  initShell();
  initNavigator();
  await initProjectUi({ restoreLast: false });
  if (!wired) { initGrid(); initFootnoteEditor(); wired = true; }
  resetListStates(); resetGroupedStates();
  initRouteEditor(); initCalendarsPage(); initResourcesPage(); initListsPage();
  window.confirm = vi.fn(() => true);
  const fs = createMemoryFs();
  await createProject(fs, { name: 'Test', codespace: 'TST' });
  await writeOrgs(fs, projectCopy());
  await writeRoute(fs, '20', route20);
  await openFs(fs);
  /** @type {any} */ (document.getElementById('check-dlg')).close();
  app.calendars = [{ id: 'c1', name: 'Vinter', ranges: [['20261201', '20261231']] }];
  app.brandings = [{ id: 'TST:Branding:b', name: 'Ekspress', shortName: '', description: '', url: '', imageUrl: '' }];
});

describe('showInEditor', () => {
  it('shows a calendar or a resource in the content area and hides the line, keeping it loaded', async () => {
    await selectRoute('20');
    setPage('edit');
    expect(el('edit-other').hidden).toBe(true);
    const rs = app.routeState, sets = rs.activeSet, rows = grid.stops.length;
    showInEditor('calendar', 'c1');
    expect(app.editorKind).toBe('calendar');
    expect(el('edit-other').hidden).toBe(false);
    expect(el('edit-other').querySelector('.cl-editor')).not.toBeNull();
    expect(document.body.classList.contains('edit-kind-calendar')).toBe(true);
    expect(app.routeState).toBe(rs); // not unloaded
    showInEditor('resource', 'b:TST:Branding:b');
    expect(el('edit-other').querySelector('.re-editor')).not.toBeNull();
    expect(el('edit-other').querySelector('.cl-editor')).toBeNull();
    showInEditor('line');
    expect(app.editorKind).toBe('line');
    expect(el('edit-other').hidden).toBe(true);
    expect(el('edit-other').childElementCount).toBe(0);
    expect(app.routeState).toBe(rs);
    expect(app.routeState.activeSet).toBe(sets);
    expect(grid.stops).toHaveLength(rows);
  });

  it('goes to the Editor from another tab', () => {
    setPage('lists');
    showInEditor('calendar', 'c1');
    expect(currentPage()).toBe('edit');
    expect(el('edit-other').querySelector('.cl-editor')).not.toBeNull();
  });

  it('Alt+M and Alt+D act only on the line: nothing happens while a calendar is shown', async () => {
    await selectRoute('20');
    setPage('edit');
    showInEditor('calendar', 'c1');
    const open = el('panel-map').classList.contains('open') || el('panel-map').style.width;
    press('m', { altKey: true });
    press('d', { altKey: true });
    expect(el('panel-map').classList.contains('open') || el('panel-map').style.width).toEqual(open);
    expect(document.body.classList.contains('dest-on')).toBe(false);
  });

  it('a calendar that is gone sends the Editor back to the line', () => {
    showInEditor('calendar', 'c1');
    expect(app.editorKind).toBe('calendar');
    app.calendars = [];
    renderEditorContent();
    expect(app.editorKind).toBe('line');
    expect(el('edit-other').hidden).toBe(true);
  });

  it('opening a line from a calendar or resource shows the line again', async () => {
    showInEditor('resource', 'b:TST:Branding:b');
    await selectRoute('20');
    expect(app.editorKind).toBe('line');
    expect(el('edit-other').hidden).toBe(true);
  });

  it('the ⤢ of the navigator opens the Lists tab at the group of the item shown', () => {
    const current = () => /** @type {HTMLElement | null} */ (document.querySelector('#lists-root .lv-group.current'))?.dataset.kind;
    showInEditor('calendar', 'c1');
    el('close-nav').click();
    expect(currentPage()).toBe('lists');
    expect(current()).toBe('calendar');
    showInEditor('resource', 'b:TST:Branding:b');
    el('close-nav').click();
    expect(currentPage()).toBe('lists');
    expect(current()).toBe('branding');
  });
});
