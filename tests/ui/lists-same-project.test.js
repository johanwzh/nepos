// @vitest-environment jsdom
// Opening the same project folder again keeps the search in Lists (and the selection); another folder empties them, also when it
// has the same name (click test 88, review 53 E-18, backlog 153). The folder is told apart by `isSameEntry`, not by its name.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadAppMarkup } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell, setPage } from '../../src/ui/shell.js';
import { initNavigator } from '../../src/ui/navigator.js';
import { initCalendarsPage } from '../../src/ui/calendars-page.js';
import { initListsPage } from '../../src/ui/lists-page.js';
import { initProjectUi, openFs, closeProject } from '../../src/ui/project-ui.js';
import { setRecentStore } from '../../src/ui/recent-folders.js';
import { resetListStates, resetGroupedStates } from '../../src/ui/list-view.js';
import { createMemoryFs } from '../../src/project/fs.js';
import { createProject } from '../../src/project/create.js';

/** A folder handle: the same folder when the ids are the same, whatever the object or the name. @param {string} id @param {string} [name] */
const folder = (id, name = 'Rutedata') => ({ kind: 'directory', name, id, isSameEntry: async (/** @type {any} */ o) => o?.id === id });
/** Open a project folder the way "Open project" does, and close the project check. @param {any} handle */
const open = async (handle) => {
  const fs = createMemoryFs();
  await createProject(fs, { name: 'X', codespace: 'TST' });
  await openFs(fs, { handle });
  /** @type {HTMLDialogElement} */ (document.getElementById('check-dlg')).close();
};
const search = () => /** @type {HTMLInputElement} */ (document.querySelector('#lists-root #lv-search'));
const type = (/** @type {string} */ v) => { search().value = v; search().dispatchEvent(new Event('input', { bubbles: true })); };

beforeEach(async () => {
  resetListStates(); resetGroupedStates();
  loadAppMarkup(); initShell(); initNavigator(); initCalendarsPage(); initListsPage();
  setRecentStore({ get: async () => null, put: async () => {} });
  await initProjectUi({ restoreLast: false });
  window.confirm = vi.fn(() => true);
  // a clean slate: whatever the last test left open
  if (app.meta) await closeProject();
});

describe('Lists, the project folder opened again', () => {
  it('the same folder (another handle object for it) keeps the search; another folder with the same name empties it', async () => {
    await open(folder('A')); setPage('lists');
    type('zzz'); expect(search().value).toBe('zzz');
    await open(folder('A')); // Project menu, Open project, the same folder
    expect(search().value).toBe('zzz');
    await open(folder('B')); // another folder that is also called "Rutedata"
    expect(search().value).toBe('');
  });
  it('a folder opened after another keeps nothing of the first one, and coming back to the first is "another" again', async () => {
    await open(folder('A')); setPage('lists');
    type('abc');
    await open(folder('B'));
    expect(search().value).toBe('');
    type('def');
    await open(folder('A'));
    expect(search().value).toBe('');
  });
  it('without handles (a sample project) each opening is its own project', async () => {
    await open(null); setPage('lists');
    type('zzz');
    await open(null);
    expect(search().value).toBe('');
  });
});
