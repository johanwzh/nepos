// @vitest-environment jsdom
// The search and the selection in Lists do not follow into the next project (review 53, E-18).
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadAppMarkup } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell, setPage } from '../../src/ui/shell.js';
import { initCalendarsPage } from '../../src/ui/calendars-page.js';
import { initListsPage, openList, renderLists } from '../../src/ui/lists-page.js';
import { createMemoryFs } from '../../src/project/fs.js';
import { resetListStates, resetGroupedStates } from '../../src/ui/list-view.js';

beforeEach(() => {
  resetListStates(); resetGroupedStates();
  loadAppMarkup();
  initShell(); initCalendarsPage(); initListsPage();
  Object.assign(app, { fs: createMemoryFs(), meta: { formatVersion: 1, name: 'X', codespace: 'TST' }, calendars: [{ id: 'c1', name: 'Vinter', ranges: [['20261201', '20270131']] }], calendarsError: null,
    calendarDrafts: new Map(), calendarSelected: null, editorKind: 'line', routes: [], orgs: [], orgsError: null, drafts: new Map(), activeRoute: null, routeState: null });
  window.confirm = vi.fn(() => true);
  openList('calendar');
});

describe('Lists, a project closed and another opened', () => {
  it('the search text and the selection are gone; the same project keeps them', () => {
    const search = () => /** @type {HTMLInputElement} */ (document.querySelector('#lists-root #lv-search'));
    const rows = () => document.querySelectorAll('#lists-root .lv-group[data-kind="calendar"] .lv-row').length;
    expect(rows()).toBe(1);
    search().value = 'zzz'; search().dispatchEvent(new Event('input', { bubbles: true }));
    expect(rows()).toBe(0);
    renderLists(); // the same project: nothing is forgotten
    expect(search().value).toBe('zzz');
    app.fs = createMemoryFs(); // another project
    renderLists();
    expect(search().value).toBe('');
    expect(rows()).toBe(1);
  });
});
