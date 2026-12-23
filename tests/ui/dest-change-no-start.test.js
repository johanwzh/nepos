// @vitest-environment jsdom
// A destination typed on a middle stop of a trip that has no start destination (review 38a, backlog 153): saving is refused with a
// plain message that names the table, the trip and the stop, and nothing is written. Once the trip has a start it saves.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadAppMarkup, flush } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell, setPage } from '../../src/ui/shell.js';
import { initNavigator } from '../../src/ui/navigator.js';
import { initProjectUi, openFs } from '../../src/ui/project-ui.js';
import { initGrid, grid } from '../../src/ui/grid.js';
import { initFootnoteEditor } from '../../src/ui/footnote-editor.js';
import { initRouteEditor, selectRoute, saveRoute, saveRoutes } from '../../src/ui/route-editor.js';
import { createMemoryFs } from '../../src/project/fs.js';
import { createProject } from '../../src/project/create.js';
import { writeRoute, readRoute } from '../../src/project/routes.js';
import { changesWithoutStart } from '../../src/core/destinations.js';
import { miniErn } from '../fixtures/mini-line.js';

const settle = async () => { for (let i = 0; i < 8; i++) await flush(); };
let fs, wired = false;
beforeEach(async () => {
  loadAppMarkup(); initShell(); setPage('edit'); initNavigator(); await initProjectUi({ restoreLast: false });
  if (!wired) { initGrid(); initFootnoteEditor(); wired = true; }
  initRouteEditor();
  window.confirm = vi.fn(() => true); window.alert = vi.fn();
  fs = createMemoryFs(); await createProject(fs, { name: 'Test', codespace: 'TST' });
  await writeRoute(fs, '31', miniErn()); await openFs(fs);
  /** @type {HTMLDialogElement} */ (document.getElementById('check-dlg')).close();
  await selectRoute('31');
});
const msg = () => document.getElementById('msg-text')?.textContent ?? '';
/** A change on the second stop and no start, on the first trip. */
const middleOnly = () => { grid.cols[0].dest = null; grid.cols[0].dests[1] = { text: 'Beta', vias: [] }; app.dirty = true; };

describe('changesWithoutStart', () => {
  it('finds a trip with a change and no start, and none otherwise', () => {
    middleOnly();
    expect(changesWithoutStart(grid)).toEqual([{ ci: 0, ri: 1 }]);
    grid.cols[0].dest = { text: 'Delta', vias: [] };
    expect(changesWithoutStart(grid)).toEqual([]);
  });
  it('a change on the first served stop is the start, not a change', () => {
    grid.cols[0].dest = null; grid.cols[0].dests = grid.cols[0].dests.map(() => null);
    expect(changesWithoutStart(grid)).toEqual([]);
  });
});

describe('saving a trip with a change and no start', () => {
  it('is refused with a message that names the trip and the stop, and writes nothing', async () => {
    const before = await readRoute(fs, '31');
    middleOnly();
    expect(await saveRoute()).toBe(false);
    expect(msg()).toContain(grid.stops[1].name);
    expect(msg()).not.toContain('could not read this route back');
    expect(await readRoute(fs, '31')).toBe(before);
    expect(app.dirty).toBe(true);
  });
  it('saves once the trip has a start', async () => {
    middleOnly(); await saveRoute();
    grid.cols[0].dest = { text: 'Delta', vias: [] };
    expect(await saveRoute()).toBe(true);
  });
  it('a parked line with the same problem is not saved, and Save all names it', async () => {
    const rs = structuredClone(app.routeState), g = /** @type {any} */ (Object.values(rs.grids)[0]);
    g.cols[0].dest = null; g.cols[0].dests[1] = { text: 'Beta', vias: [] };
    app.drafts.set('31', rs);
    app.routeState = null; app.activeRoute = null; app.dirty = false;
    const ok = await saveRoutes(['31']);
    expect(ok).toBe(false);
    expect(msg()).toContain('31'); expect(msg()).toContain('Beta');
    expect(app.drafts.has('31')).toBe(true);
  });
});
