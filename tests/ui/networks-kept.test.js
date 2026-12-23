// @vitest-environment jsdom
// A network that no line uses is kept in the project (review 17, backlog 153): made in the editor, taken off its last line, or left
// by a deleted line, it is still there after the project is opened again, and the export does not change.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadAppMarkup, flush } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell, setPage } from '../../src/ui/shell.js';
import { initNavigator } from '../../src/ui/navigator.js';
import { initProjectUi, openFs } from '../../src/ui/project-ui.js';
import { initGrid } from '../../src/ui/grid.js';
import { initRouteEditor, selectRoute } from '../../src/ui/route-editor.js';
import { initListsPage } from '../../src/ui/lists-page.js';
import { resetListStates, resetGroupedStates } from '../../src/ui/list-view.js';
import { saveNetwork, deleteNetwork, applyNetwork, allNetworks } from '../../src/ui/networks.js';
import { deleteLines } from '../../src/ui/line-batch.js';
import { saveAllRoutes } from '../../src/ui/route-editor.js';
import { createMemoryFs, readText } from '../../src/project/fs.js';
import { createProject } from '../../src/project/create.js';
import { writeRoute } from '../../src/project/routes.js';
import { writeNetworks, readNetworks } from '../../src/project/networks-store.js';
import { parseERN } from '../../src/core/ern/parse.js';
import { serializeERN } from '../../src/core/ern/serialize.js';
import { sample } from '../fixtures/sample-project.js';

const settle = async () => { for (let i = 0; i < 8; i++) await flush(); };
const N1 = { id: 'n1', name: 'Bybane', code: 'B2', authorityId: 'TST:Authority:1', colour: '#336699' };
/** @type {any} */ let fs;
const onDisk = async () => (await readNetworks(fs)).networks.map((n) => n.id);

beforeEach(async () => {
  resetListStates(); resetGroupedStates(); loadAppMarkup(); initShell(); setPage('edit'); initNavigator(); await initProjectUi({ restoreLast: false }); initGrid(); initRouteEditor(); initListsPage();
  window.confirm = vi.fn(() => true); window.alert = vi.fn();
  fs = createMemoryFs(); await createProject(fs, { name: 'Test', codespace: 'TST' });
});
/** A project with one line that carries network N1 (its authority is the network's). */
async function withLine(extra = {}) {
  const rs = parseERN(sample.routes[1].text);
  const authority = rs.sek.find((/** @type {any} */ s) => s.authority)?.orgId ?? 'TST:Authority:1';
  rs.network = { ...N1, authorityId: authority };
  await writeRoute(fs, '20', serializeERN(rs, '20', { delivery: { name: 'Test', codespace: 'TST' }, orgs: [] }));
  await openFs(fs, extra); /** @type {HTMLDialogElement} */ (document.getElementById('check-dlg')).close();
}

describe('networks that no line uses', () => {
  it('a network made in the editor is written to data/networks.json at once, and is back after reopening', async () => {
    await openFs(fs); /** @type {HTMLDialogElement} */ (document.getElementById('check-dlg'))?.close();
    saveNetwork(N1); await settle();
    expect(await onDisk()).toEqual(['n1']);
    await openFs(fs);
    expect([...allNetworks().keys()]).toEqual(['n1']);
  });
  it('deleting it takes it out of the file too', async () => {
    await openFs(fs); /** @type {HTMLDialogElement} */ (document.getElementById('check-dlg'))?.close();
    saveNetwork(N1); await settle();
    deleteNetwork('n1'); await settle();
    expect(await onDisk()).toEqual([]);
  });
  it('taking it off its last line keeps it', async () => {
    await withLine();
    expect([...allNetworks().keys()]).toEqual(['n1']);
    applyNetwork(['20'], null); await settle();
    expect([...allNetworks().keys()]).toEqual(['n1']);
    expect(await onDisk()).toEqual(['n1']);
    await saveAllRoutes(); await openFs(fs);
    expect([...allNetworks().keys()]).toEqual(['n1']);
  });
  it('deleting the last line that uses it keeps it', async () => {
    await withLine();
    await deleteLines(['20']); await settle();
    expect(await onDisk()).toEqual(['n1']);
    await openFs(fs);
    expect([...allNetworks().keys()]).toEqual(['n1']);
  });
  it('a network a line still uses is not changed by the file; the line wins', async () => {
    await withLine();
    await writeNetworks(fs, [{ ...N1, name: 'Old name in the file' }]);
    await openFs(fs);
    expect(allNetworks().get('n1')?.name).toBe('Bybane');
  });
  it('the Lists row and the editor say it is kept and not exported', async () => {
    await openFs(fs); /** @type {HTMLDialogElement} */ (document.getElementById('check-dlg'))?.close();
    saveNetwork(N1); await settle();
    setPage('lists'); await settle();
    const row = [...document.querySelectorAll('.lv-group[data-kind="network"] .lv-row')].find((r) => r.textContent?.includes('Bybane'));
    expect(row?.textContent).toContain('Ikke i bruk');
    /** @type {HTMLElement} */ (row).dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); await settle();
    expect(document.getElementById('editor-host')?.textContent ?? document.body.textContent).toContain('eksporteres ikke');
  });
  it('an unreadable networks.json is not overwritten', async () => {
    await fs.writeBytes('data/networks.json', new TextEncoder().encode('garbage'));
    await openFs(fs); /** @type {HTMLDialogElement} */ (document.getElementById('check-dlg'))?.close();
    expect(app.networksError).toBe('unreadable');
    saveNetwork(N1); await settle();
    expect(await readText(fs, 'data/networks.json')).toBe('garbage');
    expect(document.getElementById('msg-text')?.textContent).toContain('networks.json'); // and it says so, once (review of A)
    /** @type {HTMLDialogElement} */ (document.getElementById('msg-dlg')).close(); document.getElementById('msg-text').textContent = '';
    saveNetwork({ ...N1, name: 'Bybane 2' }); await settle();
    expect(document.getElementById('msg-text')?.textContent).toBe('');
  });
});
