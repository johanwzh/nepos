// @vitest-environment jsdom
// Closing or replacing a project takes its views with it: the Fares view and the visual timetable of the old project do not
// stay on screen over the start page or the new project (click test 117, backlog 153).
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadAppMarkup, flush } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell } from '../../src/ui/shell.js';
import { initNavigator } from '../../src/ui/navigator.js';
import { initProjectUi, openFs, closeProject } from '../../src/ui/project-ui.js';
import { initGrid } from '../../src/ui/grid.js';
import { initPowerTools, setTool } from '../../src/ui/power-tools.js';
import { initMarey, mareyOn, toggleMarey } from '../../src/ui/marey-view.js';
import { fareViewOn, toggleFareView } from '../../src/ui/fare-view.js';
import { initFootnoteEditor } from '../../src/ui/footnote-editor.js';
import { initRouteEditor, selectRoute } from '../../src/ui/route-editor.js';
import { createMemoryFs } from '../../src/project/fs.js';
import { createProject } from '../../src/project/create.js';
import { writeRoute } from '../../src/project/routes.js';
import { sample } from '../fixtures/sample-project.js';
import { parseERN } from '../../src/core/ern/parse.js';
import { serializeERN } from '../../src/core/ern/serialize.js';

const route20 = serializeERN(parseERN(sample.routes[1].text), '20', { delivery: { name: 'Test', codespace: 'TST' } });
let wired = false;
/** @type {any} */
let fs;
beforeEach(async () => {
  loadAppMarkup(); initShell(); initNavigator(); await initProjectUi({ restoreLast: false });
  if (!wired) { initGrid(); initFootnoteEditor(); wired = true; }
  initPowerTools(); setTool(''); initMarey(); initRouteEditor();
  window.confirm = vi.fn(() => true);
  fs = createMemoryFs();
  await createProject(fs, { name: 'Test', codespace: 'TST' });
  await writeRoute(fs, '20', route20);
  await openFs(fs); /** @type {HTMLDialogElement} */ (document.getElementById('check-dlg')).close();
  await selectRoute('20'); await flush();
});
const noViews = () => {
  expect(fareViewOn()).toBe(false); expect(document.body.classList.contains('fare-on')).toBe(false);
  expect(mareyOn()).toBe(false); expect(document.body.classList.contains('marey-on')).toBe(false);
};

describe('the views of a project that goes away', () => {
  it('Close project from the Fares view leaves no Fares view on the start page', async () => {
    toggleFareView(); expect(fareViewOn()).toBe(true);
    await closeProject();
    expect(app.meta).toBeNull(); noViews();
  });
  it('Close project from the visual timetable leaves no visual timetable', async () => {
    toggleMarey(); expect(mareyOn()).toBe(true);
    await closeProject();
    expect(app.meta).toBeNull(); noViews();
  });
  it('a project opened over the open one starts without the old project\'s views', async () => {
    toggleFareView();
    const other = createMemoryFs();
    await createProject(other, { name: 'Other', codespace: 'OTH' });
    await openFs(other); /** @type {HTMLDialogElement} */ (document.getElementById('check-dlg')).close();
    expect(app.fs).toBe(other); noViews();
  });
  it('a refused question keeps the project and its view', async () => {
    toggleFareView();
    app.calendarDrafts.set('c1', { id: 'c1', name: 'Ny', ranges: [['20260101', '20260102']] }); // something unsaved: the question comes
    window.confirm = vi.fn(() => false);
    await closeProject();
    expect(app.meta).not.toBeNull(); expect(fareViewOn()).toBe(true);
  });
});
