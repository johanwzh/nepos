// @vitest-environment jsdom
// Import and letters the line file cannot hold (review 1 / C-2, backlog 153): stop names from Nepos's stop data (Čáhcesuolu) are asked
// about before anything is written; a letter in two parts is written as the one letter. The file format is not changed.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadAppMarkup, flush } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell, setPage } from '../../src/ui/shell.js';
import { initProjectUi, openFs } from '../../src/ui/project-ui.js';
import { initNavigator } from '../../src/ui/navigator.js';
import { initGrid } from '../../src/ui/grid.js';
import { initRouteEditor } from '../../src/ui/route-editor.js';
import { initImportPage } from '../../src/ui/import-page.js';
import { resetImport } from '../../src/ui/import-state.js';
import { resetListStates } from '../../src/ui/list-view.js';
import { setQuayLookup, clearQuays } from '../../src/ui/quays.js';
import { createMemoryFs } from '../../src/project/fs.js';
import { createProject } from '../../src/project/create.js';
import { writeCalendars } from '../../src/project/calendars-store.js';
import { decodeWin1252 } from '../../src/core/ern/win1252.js';
import { simpleZip } from '../fixtures/import/simple.js';
import { registerCompanies } from '../fixtures/orgs.js';

/** @type {any} */ let fs;
const body = () => /** @type {HTMLElement} */ (document.getElementById('import-body'));
const q = (/** @type {string} */ sel) => /** @type {HTMLElement} */ (body().querySelector(sel));
const all = (/** @type {string} */ sel) => /** @type {HTMLElement[]} */ ([...body().querySelectorAll(sel)]);
const settle = async () => { for (let i = 0; i < 6; i++) await flush(); };
const POS = /** @type {Record<string, [number, number]>} */ ({ 'NSR:Quay:1': [10.1, 59.1], 'NSR:Quay:2': [10.2, 59.2], 'NSR:Quay:3': [10.3, 59.3] });
/** @param {Record<string, string>} names */
const quaysNamed = (names) => setQuayLookup(async (ids) => new Map(ids.map((id) => [id, POS[id] ? { quayId: id, publicCode: '', stopPlaceId: 'NSR:StopPlace:1', stopPlaceName: names[id] ?? `Plass ${id.slice(9)}`, mode: 'bus', lon: POS[id][0], lat: POS[id][1] } : null])));

async function pick() {
  const input = /** @type {HTMLInputElement} */ (q('#imp-file'));
  Object.defineProperty(input, 'files', { value: [new File([/** @type {Uint8Array<ArrayBuffer>} */ (simpleZip())], 'tst-netex.zip')], configurable: true });
  input.dispatchEvent(new Event('change'));
  await settle();
}
async function pickOrg(/** @type {number} */ row, /** @type {string} */ name) {
  /** @type {HTMLButtonElement} */ (all('.imp-org-row')[row].querySelector('.org-pick-btn')).click();
  /** @type {HTMLElement} */ ([...document.querySelectorAll('.org-pick-pop .org-pick-row')].find((r) => r.querySelector('b')?.textContent === name)).dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  await settle();
}
/** The line ticked, started, its organisations picked: ready for Import. */
async function ready() {
  await pick();
  const box = /** @type {HTMLInputElement} */ (all('.lv-row').find((r) => r.textContent?.includes('Alfa – Gamma'))?.querySelector('.imp-tick'));
  box.checked = true; box.dispatchEvent(new Event('change', { bubbles: true }));
  /** @type {HTMLButtonElement} */ (q('#imp-start')).click(); await settle();
  /** @type {HTMLElement} */ (all('#imp-nav .imp-nav-issue').find((el) => el.textContent?.includes('TST:Operator:1'))).click(); await settle();
  await pickOrg(0, 'Eksempel fylkeskommune'); await pickOrg(1, 'Eksempel Buss AS');
}
const written = async () => { const f = await fs.list('data/routes'); return f.length ? decodeWin1252(await fs.readBytes(`data/routes/${f[0].name}`)) : null; };

beforeEach(async () => {
  resetListStates(); resetImport(); clearQuays(); loadAppMarkup(); initShell(); initNavigator(); initProjectUi(); initGrid(); initRouteEditor(); initImportPage();
  window.confirm = vi.fn(() => true);
  fs = createMemoryFs(); await createProject(fs, { name: 'Test', codespace: 'TST' });
  await writeCalendars(fs, [{ id: 'cal-saved', name: 'Hele året', ranges: [['20260101', '20261231']] }]);
  await openFs(fs); /** @type {any} */ (document.getElementById('check-dlg'))?.close();
  app.orgRegister = { companies: registerCompanies(), fetchedAt: '2026-11-01T00:00:00Z' };
  await settle(); setPage('import');
});

describe('Import with letters the file cannot hold', () => {
  it('asks before writing, naming the letter, the stop and the line; "no" writes nothing', async () => {
    quaysNamed({ 'NSR:Quay:1': 'Čáhcesuolu' });
    await ready();
    window.confirm = vi.fn(() => false);
    /** @type {HTMLButtonElement} */ (q('#imp-import')).click(); await settle();
    expect(window.confirm).toHaveBeenCalledTimes(1);
    const ask = String(/** @type {any} */ (window.confirm).mock.calls[0][0]);
    expect(ask).toContain('Č'); expect(ask).toContain('Čáhcesuolu'); expect(ask).toContain('Alfa – Gamma');
    expect(await written()).toBeNull();
  });
  it('"yes" imports as before', async () => {
    quaysNamed({ 'NSR:Quay:1': 'Čáhcesuolu' });
    await ready();
    /** @type {HTMLButtonElement} */ (q('#imp-import')).click(); await settle();
    expect(window.confirm).toHaveBeenCalledTimes(1);
    expect(await written()).toContain('?áhcesuolu');
  });
  it('a stop name with a letter in two parts is imported as the one letter, with no question', async () => {
    quaysNamed({ 'NSR:Quay:2': 'Ba\u030Asmo' });
    await ready();
    /** @type {HTMLButtonElement} */ (q('#imp-import')).click(); await settle();
    expect(window.confirm).not.toHaveBeenCalled();
    expect(await written()).toContain('Båsmo');
  });
});
