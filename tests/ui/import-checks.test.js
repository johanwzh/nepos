// @vitest-environment jsdom
// Import checks are kept across redraws until something they read changes (a hundred lines must not be checked again on every click).
import { describe, it, expect, beforeEach, vi } from 'vitest';
const calls = vi.hoisted(() => ({ issues: 0, steps: 0 }));
vi.mock('../../src/core/import/issues.js', async (orig) => {
  const real = /** @type {any} */ (await orig());
  return { ...real, lineIssues: (/** @type {any[]} */ ...a) => { calls.issues++; return real.lineIssues(...a); }, calendarIssues: (/** @type {any[]} */ ...a) => { calls.steps++; return real.calendarIssues(...a); } };
});
import { loadAppMarkup, flush } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell, setPage, currentPage, refreshAll, beforeLeave } from '../../src/ui/shell.js';
import { initProjectUi, openFs, closeProject } from '../../src/ui/project-ui.js';
import { initRouteList } from '../../src/ui/route-list.js';
import { initGrid } from '../../src/ui/grid.js';
import { initRouteEditor } from '../../src/ui/route-editor.js';
import { initImportPage } from '../../src/ui/import-page.js';
import { imp, resetImport, startBatch, markArranged } from '../../src/ui/import-state.js';
import { resetListStates } from '../../src/ui/list-view.js';
import { setQuayLookup, clearQuays } from '../../src/ui/quays.js';
import { createMemoryFs, readText } from '../../src/project/fs.js';
import { createProject } from '../../src/project/create.js';
import { writeCalendars } from '../../src/project/calendars-store.js';
import { parseERN } from '../../src/core/ern/parse.js';
import { decodeWin1252 } from '../../src/core/ern/win1252.js';
import { buildZip } from '../../src/core/zip.js';
import { simpleZip } from '../fixtures/import/simple.js';
import { registerCompanies } from '../fixtures/orgs.js';

/** @type {any} */ let fs;
const body = () => /** @type {HTMLElement} */ (document.getElementById('import-body'));
const q = (/** @type {string} */ sel) => /** @type {HTMLElement} */ (body().querySelector(sel));
const all = (/** @type {string} */ sel) => /** @type {HTMLElement[]} */ ([...body().querySelectorAll(sel)]);
const text = (/** @type {string} */ sel) => q(sel)?.textContent ?? '';
const button = (/** @type {string} */ sel) => /** @type {HTMLButtonElement} */ (q(sel));
const settle = async () => { for (let i = 0; i < 6; i++) await flush(); };
const press = (/** @type {string} */ key, opts = {}) => document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...opts }));
const POS = /** @type {Record<string, [number, number]>} */ ({ 'NSR:Quay:1': [10.1, 59.1], 'NSR:Quay:2': [10.2, 59.2], 'NSR:Quay:3': [10.3, 59.3] });

/** Pick a file in the Import tab's file field. @param {Uint8Array} bytes @param {string} name */
async function pick(bytes, name = 'tst-netex.zip') {
  const input = /** @type {HTMLInputElement} */ (q('#imp-file'));
  Object.defineProperty(input, 'files', { value: [new File([/** @type {Uint8Array<ArrayBuffer>} */ (bytes)], name)], configurable: true });
  input.dispatchEvent(new Event('change'));
  await settle();
}

/** The ticked line → Start import → the batch (using the dataset's dates unless told otherwise: most tests are about that flow). @param {'discard' | 'saved' | 'dataset'} [mode] */
async function startWithLine(mode = 'dataset') {
  await pick(simpleZip());
  const box = /** @type {HTMLInputElement} */ (all('.lv-row').find((r) => r.textContent?.includes('Alfa – Gamma'))?.querySelector('.imp-tick'));
  box.checked = true;
  box.dispatchEvent(new Event('change', { bubbles: true }));
  button('#imp-start').click();
  await settle();
  if (mode !== 'discard' && imp.batch) { imp.batch.calendarMode = mode; refreshAll(); await settle(); }
}

/** Pick an organisation in a picker of the Organisations step. @param {number} row @param {string} name */
async function pickOrg(row, name) {
  /** @type {HTMLButtonElement} */ (all('.imp-org-row')[row].querySelector('.org-pick-btn')).click();
  const hit = /** @type {HTMLElement} */ ([...document.querySelectorAll('.org-pick-pop .org-pick-row')].find((r) => r.querySelector('b')?.textContent === name));
  hit.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  await settle();
}

beforeEach(async () => {
  resetListStates();
  resetImport();
  clearQuays();
  loadAppMarkup();
  initShell();
  initRouteList();
  initProjectUi();
  initGrid();
  initRouteEditor();
  initImportPage();
  window.confirm = vi.fn(() => true);
  setQuayLookup(async (ids) => new Map(ids.map((id) => [id, POS[id] ? { quayId: id, publicCode: '', stopPlaceId: 'NSR:StopPlace:1', stopPlaceName: `Plass ${id.slice(9)}`, mode: 'bus', lon: POS[id][0], lat: POS[id][1] } : null])));
  fs = createMemoryFs();
  await createProject(fs, { name: 'Test', codespace: 'TST' });
  await writeCalendars(fs, [{ id: 'cal-saved', name: 'Hele året', ranges: [['20260101', '20261231']] }]);
  await openFs(fs);
  /** @type {any} */ (document.getElementById('check-dlg'))?.close();
  app.orgRegister = { companies: registerCompanies(), fetchedAt: '2026-11-01T00:00:00Z' };
  await settle();
  setPage('import');
});

describe('Import checks across redraws', () => {
  it('are not redone when nothing they read has changed; the batch steps are worked out once per redraw', async () => {
    await startWithLine();
    refreshAll();
    calls.issues = 0; calls.steps = 0;
    refreshAll();
    refreshAll();
    expect(calls.issues).toBe(0);
    expect(calls.steps).toBeLessThanOrEqual(2); // once per redraw (was three times)
  });

  it('are redone for what changed: an organisation attached, or the line arranged', async () => {
    await startWithLine();
    refreshAll();
    calls.issues = 0;
    /** @type {HTMLElement} */ (q('[data-go="orgs"]')).click();
    await settle();
    await pickOrg(0, 'Eksempel fylkeskommune');
    expect(calls.issues).toBeGreaterThan(0);
    calls.issues = 0;
    refreshAll();
    expect(calls.issues).toBe(0);
    markArranged('TST:Line:1');
    refreshAll();
    expect(calls.issues).toBe(1);
  });

  it('lists issues in the navigation pane for red lines only, and shows amber lines as a count', async () => {
    await startWithLine();
    expect(text('#imp-nav')).toContain('Må utbedres (1)');
    expect(text('#imp-nav')).toContain('har ingen organisasjon i Nepos');
    /** @type {HTMLElement} */ (q('[data-go="orgs"]')).click();
    await settle();
    await pickOrg(0, 'Eksempel fylkeskommune');
    await pickOrg(1, 'Eksempel Buss AS');
    // the line is green now: no issue lines
    expect(all('#imp-nav .imp-nav-issue')).toHaveLength(0);
    // an amber line: only the count
    const b = /** @type {NonNullable<typeof imp.batch>} */ (imp.batch);
    b.via = false;
    refreshAll();
    expect(all('#imp-nav .imp-nav-issue').every((el) => el.classList.contains('imp-red'))).toBe(true);
  });

  it('does not rebuild the navigation pane when nothing in it changed', async () => {
    await startWithLine();
    const first = q('#imp-nav').firstElementChild;
    refreshAll();
    expect(q('#imp-nav').firstElementChild).toBe(first);
  });
});
