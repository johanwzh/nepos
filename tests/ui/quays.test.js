// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadAppMarkup, flush } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell } from '../../src/ui/shell.js';
import { initNavigator } from '../../src/ui/navigator.js';
import { initProjectUi, openFs } from '../../src/ui/project-ui.js';
import { initGrid, grid, setStopOnRow, clearStopOnRow } from '../../src/ui/grid.js';
import { initFootnoteEditor } from '../../src/ui/footnote-editor.js';
import { initRouteEditor, selectRoute } from '../../src/ui/route-editor.js';
import { setQuayLookup, quayInfo } from '../../src/ui/quays.js';
import { createMemoryFs } from '../../src/project/fs.js';
import { createProject } from '../../src/project/create.js';
import { writeRoute } from '../../src/project/routes.js';

// A bus route whose stops are: a bus Quay, a rail Quay, a Quay NSR does not know, an old 1.x ID
// and a row without an ID.
const ROUTE = [
  '#LEV;Test;TST', '#RUT;-1;50;Jernbanetorget - Ny holdeplass;;1;', '#SEK;-1;;0;0;0;0', '#CUR;neposcoin;1', '#TRA;50',
  '#PER;;;;;;', '#TAB;0;;;;', '#TUR;0;D;0;0;0;0',
  '#TRL;0;NSR:Quay:7203;Jernbanetorget;34;0;-1;-1;34;-1', '#TRC;0;0700;0;0;0;0;0',
  '#TRL;1;NSR:Quay:563;Oslo S;34;0;-1;-1;34;-1', '#TRC;0;0705;0;0;0;0;0',
  '#TRL;2;NSR:Quay:999999999;Ny holdeplass;34;0;-1;-1;34;-1', '#TRC;0;0710;0;0;0;0;0',
  '#TRL;3;104;Gammel holdeplass;34;0;-1;-1;34;-1', '#TRC;0;0715;0;0;0;0;0',
  '#TRL;4;-1;Uten ID;34;0;-1;-1;34;-1', '#TRC;0;0720;0;0;0;0;0',
].join('\r\n') + '\r\n';

const KNOWN = {
  'NSR:Quay:7203': { quayId: 'NSR:Quay:7203', publicCode: 'A', stopPlaceId: 'NSR:StopPlace:4000', stopPlaceName: 'Jernbanetorget', mode: 'bus', lat: 59.911425, lon: 10.749736 },
  'NSR:Quay:563': { quayId: 'NSR:Quay:563', publicCode: '15', stopPlaceId: 'NSR:StopPlace:337', stopPlaceName: 'Oslo S', mode: 'rail', lat: 59.910123, lon: 10.754734 },
  'NSR:Quay:11972': { quayId: 'NSR:Quay:11972', publicCode: 'A2', stopPlaceId: 'NSR:StopPlace:6505', stopPlaceName: 'Oslo bussterminal', mode: 'bus', lat: 59.911848, lon: 10.759214 },
};
const answer = (/** @type {string[]} */ ids) => new Map(ids.map((id) => [id, /** @type {any} */ (KNOWN)[id] ?? null]));
const fakeLookup = async (/** @type {string[]} */ ids) => answer(ids);
/** A lookup that waits until release() is called. */
function deferredLookup() {
  /** @type {{ release: () => void, fn: (ids: string[]) => Promise<any> }} */
  const d = { release: () => {}, fn: async () => new Map() };
  d.fn = (ids) => new Promise((resolve) => { d.release = () => resolve(answer(ids)); });
  return d;
}
const nameCell = (/** @type {number} */ ri) => /** @type {HTMLElement} */ (document.querySelector(`.g-td-name[data-ri="${ri}"]`));
const press = (/** @type {string} */ key) => document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));

let wired = false;

/** @param {(ids: string[]) => Promise<any>} lookup */
async function openProjectWith(lookup) {
  setQuayLookup(lookup);
  const fs = createMemoryFs();
  await createProject(fs, { name: 'Test', codespace: 'TST' });
  await writeRoute(fs, '50', ROUTE);
  await openFs(fs);
  /** @type {any} */ (document.getElementById('check-dlg')).close();
}

beforeEach(async () => {
  loadAppMarkup();
  initShell();
  initNavigator();
  await initProjectUi({ restoreLast: false });
  initGrid(); // wires the context menu of the freshly loaded markup
  if (!wired) { initFootnoteEditor(); wired = true; }
  initRouteEditor();
  window.confirm = vi.fn(() => true);
  window.prompt = vi.fn(() => null);
});

describe('stop marks', () => {
  it('marks each stop by what NSR says', async () => {
    await openProjectWith(fakeLookup);
    await flush();
    await selectRoute('50');
    expect(nameCell(0).title).toContain('Jernbanetorget');
    expect(nameCell(0).className).not.toMatch(/stop-unlinked|stop-broken|n2-quay-notseen|n2-quay-unknown/);
    expect(nameCell(1).classList.contains('stop-broken')).toBe(true); // Oslo S is a rail station; the line is a bus
    expect(nameCell(2).classList.contains('n2-quay-notseen')).toBe(true);
    expect(nameCell(3).classList.contains('stop-unlinked')).toBe(true); // old 1.x ID
    expect(nameCell(4).classList.contains('stop-unlinked')).toBe(true); // no ID
  });

  it('never makes a stop look confirmed when NSR cannot be reached', async () => {
    await openProjectWith(async () => { throw new Error('offline'); });
    await flush();
    await selectRoute('50');
    expect(app.routeState).not.toBe(null); // the route opens anyway
    expect(nameCell(0).title).toContain('ikke sjekket');
    expect(nameCell(0).classList.contains('n2-quay-unknown')).toBe(true); // visibly different from confirmed
    expect(nameCell(1).classList.contains('stop-broken')).toBe(false);
    expect(nameCell(2).classList.contains('n2-quay-notseen')).toBe(false);
  });

  it('updates the marks in place when the lookup finishes late', async () => {
    const d = deferredLookup();
    await openProjectWith(d.fn);
    await selectRoute('50');
    const cell = nameCell(1);
    expect(cell.classList.contains('stop-broken')).toBe(false);
    d.release();
    await flush();
    expect(nameCell(1)).toBe(cell);
    expect(cell.classList.contains('stop-broken')).toBe(true);
  });

  it('keeps a stop name being typed when the lookup finishes', async () => {
    const d = deferredLookup();
    await openProjectWith(d.fn);
    await selectRoute('50');
    press('ArrowLeft'); // from the first time into the stop-name column
    press('X');         // starts editing the name
    const input = document.querySelector('.g-stop-input');
    expect(input).not.toBe(null);
    expect(document.activeElement).toBe(input);
    d.release();
    await flush();
    expect(document.querySelector('.g-stop-input')).toBe(input);
    expect(document.activeElement).toBe(input);
  });

  it('ignores a lookup from a project that was closed', async () => {
    const d = deferredLookup();
    await openProjectWith(d.fn); // project 1: lookup still running
    await openProjectWith(async (ids) => new Map(ids.map((id) => [id, null]))); // project 2: NSR knows nothing
    await flush();
    d.release(); // project 1's answer arrives late
    await flush();
    expect(quayInfo.get('NSR:Quay:7203')).toBe(null);
  });
});

describe('typing a stop ID', () => {
  /** Set a Quay ID on a row as the map pane does (stop picking spec), or remove it. @param {number} ri @param {string | null} answer */
  async function setStopId(ri, answer) {
    if (answer) setStopOnRow(ri, { quayId: answer });
    else clearStopOnRow(ri);
    await flush();
  }

  it('sets an NSR Quay ID on a row', async () => {
    await openProjectWith(fakeLookup);
    await flush();
    await selectRoute('50');
    await setStopId(4, 'NSR:Quay:7203');
    expect(grid.stops[4].stopId).toBe('NSR:Quay:7203');
    expect(app.dirty).toBe(true);
    expect(nameCell(4).classList.contains('stop-unlinked')).toBe(false);
  });

  it('removes the stop ID when the answer is empty', async () => {
    await openProjectWith(fakeLookup);
    await flush();
    await selectRoute('50');
    await setStopId(0, '');
    expect(grid.stops[0].stopId).toBe(null);
  });

  it('fills an empty stop name from NSR', async () => {
    await openProjectWith(fakeLookup);
    await flush();
    await selectRoute('50');
    grid.stops[4].name = '';
    await setStopId(4, 'NSR:Quay:563');
    expect(grid.stops[4].name).toBe('Oslo S');
  });

  it('keeps a stop name being typed when the lookup for a typed ID finishes', async () => {
    await openProjectWith(fakeLookup);
    await flush();
    await selectRoute('50');
    const d = deferredLookup();
    setQuayLookup(d.fn);
    grid.stops[4].name = '';
    await setStopId(4, 'NSR:Quay:11972'); // not looked up yet: the answer is still on its way
    nameCell(4).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 })); // select the stop cell
    press('Enter');                       // the stop column is selected: start typing its name
    const input = document.querySelector('.g-stop-input');
    expect(document.activeElement).toBe(input);
    d.release();
    await flush();
    expect(document.querySelector('.g-stop-input')).toBe(input);
    expect(document.activeElement).toBe(input);
  });
});

describe('dwell stops', () => {
  // Row 1 and 2 are one stop with an arrival and a departure time (a dwell pair).
  const DWELL = [
    '#LEV;Test;TST', '#RUT;-1;60;Dwell;;1;', '#SEK;-1;;0;0;0;0', '#CUR;neposcoin;1', '#TRA;60',
    '#PER;;;;;;', '#TAB;0;;;;', '#TUR;0;D;0;0;0;0',
    '#TRL;0;NSR:Quay:7203;Jernbanetorget;34;0;-1;-1;34;-1', '#TRC;0;0700;0;0;0;0;0',
    '#TRL;1;NSR:Quay:11972;Oslo bussterminal;34;0;-1;-1;34;-1', '#TRC;0;0710;0;0;0;0;0',
    '#TRL;2;NSR:Quay:11972;Oslo bussterminal;34;0;-1;-1;34;-1', '#TRC;0;0715;0;0;0;0;0',
    '#TRL;3;NSR:Quay:563;Oslo S;34;0;-1;-1;34;-1', '#TRC;0;0730;0;0;0;0;0',
  ].join('\r\n') + '\r\n';

  /** Set a Quay ID on a row as the map pane does (stop picking spec), or remove it. @param {number} ri @param {string} answer */
  async function setStopId(ri, answer) {
    if (answer) setStopOnRow(ri, { quayId: answer });
    else clearStopOnRow(ri);
    await flush();
  }

  it('changes only the row that was edited, and the two rows stop being one waiting stop (backlog 150)', async () => {
    setQuayLookup(fakeLookup);
    const fs = createMemoryFs();
    await createProject(fs, { name: 'Test', codespace: 'TST' });
    await writeRoute(fs, '50', ROUTE);
    await writeRoute(fs, '60', DWELL);
    await openFs(fs);
    /** @type {any} */ (document.getElementById('check-dlg')).close();
    await selectRoute('60');
    expect(grid.stops[1].isDwellArr).toBe(true);
    await setStopId(2, 'NSR:Quay:11963');
    expect(grid.stops[1].stopId).toBe('NSR:Quay:11972');
    expect(grid.stops[2].stopId).toBe('NSR:Quay:11963');
    expect(grid.stops[1].isDwellArr).toBe(false);
    document.getElementById('ef-save').click();
    await flush();
    await selectRoute('50');
    await selectRoute('60');
    expect(grid.stops.map((s) => s.stopId)).toEqual(['NSR:Quay:7203', 'NSR:Quay:11972', 'NSR:Quay:11963', 'NSR:Quay:563']);
    expect(grid.stops[1].isDwellArr).toBe(false);
  });

  it('keeps a waiting stop when the edited row gets the same stop as its partner', async () => {
    setQuayLookup(fakeLookup);
    const fs = createMemoryFs();
    await createProject(fs, { name: 'Test', codespace: 'TST' });
    await writeRoute(fs, '60', DWELL);
    await openFs(fs);
    /** @type {any} */ (document.getElementById('check-dlg')).close();
    await selectRoute('60');
    await setStopId(2, 'NSR:Quay:11972');
    expect(grid.stops[1].isDwellArr).toBe(true);
  });

  it('turns the arrival row into an ordinary row when the dwell stop loses its ID', async () => {
    setQuayLookup(fakeLookup);
    const fs = createMemoryFs();
    await createProject(fs, { name: 'Test', codespace: 'TST' });
    await writeRoute(fs, '60', DWELL);
    await openFs(fs);
    /** @type {any} */ (document.getElementById('check-dlg')).close();
    await selectRoute('60');
    await setStopId(2, '');
    expect(grid.stops[1].stopId).toBe(null);
    expect(grid.stops[1].isDwellArr).toBe(false);
  });
});

describe('when NSR fails (review 35)', () => {
  const IDS = ['NSR:Quay:7203', 'NSR:Quay:563'];

  it('a batch that failed keeps the ones answered before it (no "everything forgotten")', async () => {
    const { loadQuays, clearQuays } = await import('../../src/ui/quays.js');
    clearQuays();
    setQuayLookup(async () => { throw Object.assign(new Error('NSR answered 503'), { partial: answer(['NSR:Quay:7203']) }); });
    await loadQuays(IDS);
    expect(quayInfo.get('NSR:Quay:7203')?.stopPlaceName).toBe('Jernbanetorget');
    expect(quayInfo.has('NSR:Quay:563')).toBe(false); // not answered: still "not looked up", so it is asked for again
    setQuayLookup(fakeLookup);
    await loadQuays(IDS);
    expect(quayInfo.get('NSR:Quay:563')?.mode).toBe('rail');
  });

  it('opening the Export page while NSR is down keeps what NSR said before, and a later refresh replaces it', async () => {
    const { refreshProjectQuays, clearQuays } = await import('../../src/ui/quays.js');
    clearQuays();
    app.routes = /** @type {any} */ ([{ code: '50', text: ROUTE }]);
    setQuayLookup(fakeLookup);
    await refreshProjectQuays();
    expect(quayInfo.size).toBeGreaterThan(0);
    const before = quayInfo.get('NSR:Quay:7203');
    setQuayLookup(async () => { throw new Error('NSR answered 503'); });
    await refreshProjectQuays();
    expect(quayInfo.get('NSR:Quay:7203')).toBe(before);
    // NSR is back with a moved Quay: the refresh asks for it although the store has an answer
    setQuayLookup(async (ids) => new Map(ids.map((id) => [id, id === 'NSR:Quay:7203' ? { ...KNOWN['NSR:Quay:7203'], lat: 59.99 } : /** @type {any} */ (KNOWN)[id] ?? null])));
    await refreshProjectQuays();
    expect(quayInfo.get('NSR:Quay:7203')?.lat).toBe(59.99);
  });

  it('opening another project still empties the store', async () => {
    const { loadProjectQuays } = await import('../../src/ui/quays.js');
    app.routes = /** @type {any} */ ([{ code: '50', text: ROUTE }]);
    setQuayLookup(fakeLookup);
    await loadProjectQuays();
    expect(quayInfo.has('NSR:Quay:7203')).toBe(true);
    app.routes = /** @type {any} */ ([]);
    setQuayLookup(async () => { throw new Error('down'); });
    await loadProjectQuays();
    expect(quayInfo.size).toBe(0);
  });
});
