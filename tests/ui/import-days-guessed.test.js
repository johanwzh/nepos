// @vitest-environment jsdom
// Point 11 of the user's 15 (backlog 153, 2026-12-24): the amber about day codes worked out from dates, in the Import tab: counted after Merge identical,
// named by trip, and worked out again when the line's Transform or "ignore trip numbers" is changed.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadAppMarkup, flush } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell, setPage, refreshAll } from '../../src/ui/shell.js';
import { initProjectUi, openFs } from '../../src/ui/project-ui.js';
import { initNavigator } from '../../src/ui/navigator.js';
import { initGrid } from '../../src/ui/grid.js';
import { initRouteEditor } from '../../src/ui/route-editor.js';
import { initImportPage, issueText } from '../../src/ui/import-page.js';
import { imp, resetImport, lineCheck, setTransform, setIgnore } from '../../src/ui/import-state.js';
import { setLang } from '../../src/i18n/strings.js';
import { resetListStates } from '../../src/ui/list-view.js';
import { setQuayLookup, clearQuays } from '../../src/ui/quays.js';
import { createMemoryFs } from '../../src/project/fs.js';
import { createProject } from '../../src/project/create.js';
import { buildZip } from '../../src/core/zip.js';
import { sharedXml, lineXml } from '../fixtures/import/netex.js';

const body = () => /** @type {HTMLElement} */ (document.getElementById('import-body'));
const q = (/** @type {string} */ sel) => /** @type {HTMLElement} */ (body().querySelector(sel));
const all = (/** @type {string} */ sel) => /** @type {HTMLElement[]} */ ([...body().querySelectorAll(sel)]);
const settle = async () => { for (let i = 0; i < 6; i++) await flush(); };

const stops = [1, 2, 3].map((n) => ({ id: `TST:ScheduledStopPoint:${n}`, name: `Stopp ${n}`, quay: `NSR:Quay:${n}` }));
const SHARED = sharedXml({ stops, dayTypes: ['a', 'd', 'g', 'f'].map((k) => ({ id: `D:${k}` })), periods: [],
  dayAssignments: [['a', '2026-12-24'], ['d', '2026-12-31'], ['g', '2026-12-17'], ['f', '2026-12-18']].map(([k, date]) => ({ dayType: `D:${k}`, date })) });
// three Thursdays with the same times and number (one column after Merge identical), and Friday 18 December, trip 1101, 11:10
const trip = (/** @type {string} */ id, /** @type {string} */ day, /** @type {string} */ no, /** @type {string[]} */ times) => ({ id: `TST:ServiceJourney:${id}`, pattern: 'JP', dayTypes: [`D:${day}`], tripNo: no, times });
const LINE = lineXml({ line: { id: 'TST:Line:1', name: 'Alfa – Gamma', publicCode: '1', operator: 'TST:Operator:1' }, routes: [{ id: 'R', direction: 'outbound' }],
  patterns: [{ id: 'JP', route: 'R', points: stops.map((s) => s.id) }],
  trips: [trip('1', 'a', '7', ['07:00:00', '07:10:00', '07:20:00']), trip('2', 'd', '7', ['07:00:00', '07:10:00', '07:20:00']), trip('3', 'g', '7', ['07:00:00', '07:10:00', '07:20:00']),
    trip('4', 'f', '1101', ['11:10:00', '11:20:00', '11:30:00'])] });
const zip = () => buildZip([{ name: '_TST_shared_data.xml', data: new TextEncoder().encode(SHARED) }, { name: 'TST_TST-Line-1_Alfa-Gamma.xml', data: new TextEncoder().encode(LINE) }]);
const POS = /** @type {Record<string, [number, number]>} */ ({ 'NSR:Quay:1': [10.1, 59.1], 'NSR:Quay:2': [10.2, 59.2], 'NSR:Quay:3': [10.3, 59.3] });

beforeEach(async () => {
  setLang('no');
  resetListStates(); resetImport(); clearQuays(); loadAppMarkup();
  initShell(); initNavigator(); initProjectUi(); initGrid(); initRouteEditor(); initImportPage();
  window.confirm = vi.fn(() => true);
  setQuayLookup(async (ids) => new Map(ids.map((id) => [id, POS[id] ? { quayId: id, publicCode: '', stopPlaceId: 'NSR:StopPlace:1', stopPlaceName: id, mode: 'bus', lon: POS[id][0], lat: POS[id][1] } : null])));
  const fs = createMemoryFs();
  await createProject(fs, { name: 'Test', codespace: 'TST' });
  await openFs(fs);
  /** @type {any} */ (document.getElementById('check-dlg'))?.close();
  await settle();
  setPage('import');
  const input = /** @type {HTMLInputElement} */ (q('#imp-file'));
  Object.defineProperty(input, 'files', { value: [new File([/** @type {Uint8Array<ArrayBuffer>} */ (zip())], 'tst.zip')], configurable: true });
  input.dispatchEvent(new Event('change'));
  await settle();
  const box = /** @type {HTMLInputElement} */ (all('.lv-row')[0].querySelector('.imp-tick'));
  box.checked = true; box.dispatchEvent(new Event('change', { bubbles: true }));
  /** @type {HTMLButtonElement} */ (q('#imp-start')).click();
  await settle();
  if (imp.batch) { imp.batch.calendarMode = 'discard'; refreshAll(); await settle(); }
});

const guess = () => /** @type {any} */ (lineCheck('TST:Line:1')?.issues.find((i) => i.code === 'days-guessed'));

describe('the day-code guess in the Import tab', () => {
  it('is counted after the trips are merged: three Thursdays are one column, so only trip 1101 is named', () => {
    expect(guess().columns.map((/** @type {any} */ c) => c.tripNo)).toEqual(['1101']);
    expect(issueText(guess())).toBe('Tur 1101 (1110) går bare 18.12.2026 i datasettet, men får dagkode 5 og går da hver fredag. Sjekk den i Editor.');
  });
  it('is worked out again when the line is not merged: every trip is a column and a guess', () => {
    setTransform('TST:Line:1', 'as-is');
    expect(guess().columns).toHaveLength(4);
    expect(issueText(guess())).toMatch(/^4 turer går bare én eller to dager i datasettet, men får en dagkode som gjelder hver uke\. Sjekk dem i Editor: /);
    setTransform('TST:Line:1', 'merge');
    expect(guess().columns).toHaveLength(1);
  });
  it('is worked out again when the trip numbers are ignored: Thursdays and Friday still differ in day code', () => {
    setIgnore('TST:Line:1', true);
    expect(guess().columns.map((/** @type {any} */ c) => c.tripNo)).toEqual(['']);
    expect(issueText(guess())).toContain('Tur 1110 går bare 18.12.2026');
  });
  it('is worded in English too', () => {
    setLang('en');
    expect(issueText(guess())).toBe('Trip 1101 (1110) runs only on 18.12.2026 in the dataset, but gets day code 5 and so runs every Friday. Check it in the Editor.');
  });
});
