// @vitest-environment jsdom
// Going back to the open line after another editor (review 52, E-12): a calendar renamed in the calendar editor shows by its new name on
// the line's calendar chips at once, not first after a page change.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadAppMarkup, flush } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell, setPage } from '../../src/ui/shell.js';
import { initNavigator } from '../../src/ui/navigator.js';
import { initProjectUi, openFs } from '../../src/ui/project-ui.js';
import { initGrid } from '../../src/ui/grid.js';
import { initFootnoteEditor } from '../../src/ui/footnote-editor.js';
import { initRouteEditor, selectRoute } from '../../src/ui/route-editor.js';
import { initCalendarsPage } from '../../src/ui/calendars-page.js';
import { showInEditor } from '../../src/ui/editor-host.js';
import { createMemoryFs } from '../../src/project/fs.js';
import { createProject } from '../../src/project/create.js';
import { writeRoute } from '../../src/project/routes.js';
import { writeCalendars } from '../../src/project/calendars-store.js';
import { miniErn } from '../fixtures/mini-line.js';

const settle = async () => { for (let i = 0; i < 8; i++) await flush(); };
let wired = false;
beforeEach(async () => {
  loadAppMarkup(); initShell(); setPage('edit'); initNavigator(); await initProjectUi({ restoreLast: false });
  if (!wired) { initGrid(); initFootnoteEditor(); wired = true; }
  initRouteEditor(); initCalendarsPage();
  window.confirm = vi.fn(() => true);
  const fs = createMemoryFs(); await createProject(fs, { name: 'Test', codespace: 'TST' });
  await writeCalendars(fs, [{ id: 'h1', name: 'Vår', ranges: [['20270101', '20270630']] }]);
  await writeRoute(fs, '31', miniErn());
  await openFs(fs); await settle();
  /** @type {HTMLDialogElement} */ (document.getElementById('check-dlg')).close();
});

describe('the line shows the calendar names as they are now when the Editor comes back to it', () => {
  it('a calendar renamed while another editor was shown', async () => {
    await selectRoute('31');
    const bar = () => document.getElementById('cal-bar')?.textContent ?? '';
    expect(bar()).toContain('Vår');
    showInEditor('calendar', 'h1');
    app.calendars = app.calendars.map((c) => ({ ...c, name: 'Ny vår' }));
    await selectRoute('31'); // as the navigator does: the line is opened again
    await settle();
    expect(bar()).toContain('Ny vår');
    expect(bar()).not.toContain('Vår ');
  });
});
