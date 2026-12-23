// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadAppMarkup, flush } from './dom-setup.js';
import { initShell, setPage, panelOpen, refreshAll, mapPinned } from '../../src/ui/shell.js';
import { initNavigator } from '../../src/ui/navigator.js';
import { initProjectUi, openFs } from '../../src/ui/project-ui.js';
import { initGrid, grid, clearGrid } from '../../src/ui/grid.js';
import { initFootnoteEditor } from '../../src/ui/footnote-editor.js';
import { initRouteEditor, selectRoute, newRoute } from '../../src/ui/route-editor.js';
import { setQuayLookup, quayInfo } from '../../src/ui/quays.js';
import { initStopPicker, setPickerServices, setPickerMap, pickerState } from '../../src/ui/stop-picker.js';
import { initStopCard, setStopCardServices } from '../../src/ui/stop-card.js';
import { createMemoryFs } from '../../src/project/fs.js';
import { initPowerTools, setTool, activeTool } from '../../src/ui/power-tools.js';
import { createProject } from '../../src/project/create.js';
import { writeRoute } from '../../src/project/routes.js';

// Row 0 Jernbanetorget; rows 1 and 2 one dwell stop (arrival, departure); row 3 without an ID.
const ROUTE = [
  '#LEV;Test;TST', '#RUT;-1;60;Dwell;;1;', '#SEK;-1;;0;0;0;0', '#CUR;neposcoin;1', '#TRA;60',
  '#PER;;;;;;', '#TAB;0;;;;', '#TUR;0;D;0;0;0;0',
  '#TRL;0;NSR:Quay:7203;Jernbanetorget;34;0;-1;-1;34;-1', '#TRC;0;0700;0;0;0;0;0',
  '#TRL;1;NSR:Quay:11972;Oslo bussterminal;34;0;-1;-1;34;-1', '#TRC;0;0710;0;0;0;0;0',
  '#TRL;2;NSR:Quay:11972;Oslo bussterminal;34;0;-1;-1;34;-1', '#TRC;0;0715;0;0;0;0;0',
  '#TRL;3;-1;Uten ID;34;0;-1;-1;34;-1', '#TRC;0;0730;0;0;0;0;0',
].join('\r\n') + '\r\n';

const JBT = { quayId: 'NSR:Quay:7203', publicCode: 'A', stopPlaceId: 'NSR:StopPlace:4000', stopPlaceName: 'Jernbanetorget', mode: 'bus', lat: 59.91, lon: 10.75 };
const SKOYEN_PLACE = { id: 'NSR:StopPlace:5', name: 'Skøyen', description: '', mode: 'bus', quays: [{ quayId: 'NSR:Quay:55', publicCode: 'B', description: '', lat: 59.92, lon: 10.68 }] };
const BIG_PLACE = { id: 'NSR:StopPlace:6', name: 'Storsenter', description: '', mode: 'bus', quays: [
  { quayId: 'NSR:Quay:61', publicCode: 'A', description: '', lat: 59.93, lon: 10.7 }, { quayId: 'NSR:Quay:62', publicCode: 'B', description: '', lat: 59.93, lon: 10.71 }] };
/** @type {import('../../src/services/nsr.js').StopPlace} */
const JBT_PLACE = { id: 'NSR:StopPlace:4000', name: 'Jernbanetorget', description: '', mode: 'bus', type: 'ONSTREET_BUS', waitingRoom: null,
  quays: [{ quayId: 'NSR:Quay:7203', publicCode: 'A', description: '', lat: 59.91, lon: 10.75, bearing: 90, shelter: 'enclosed', sign: true, wheelchair: 'yes', stepFree: 'yes' }] };
const RAIL_PLACE = { id: 'NSR:StopPlace:9', name: 'Skøyen stasjon', description: '', mode: 'rail', quays: [{ quayId: 'NSR:Quay:99', publicCode: '1', description: '', lat: 59.92, lon: 10.68 }] };
const hit = (/** @type {any} */ p) => ({ id: p.id, name: p.name, context: 'Oslo', description: '', modes: ['bus'], lat: 59.9, lon: 10.7 });

/** @type {((v: any) => void)[]} */
let pending = [];
let holdSearch = false;
let lastModel = /** @type {any} */ (null);

const settle = async () => { for (let i = 0; i < 6; i++) await flush(); };
const nameCell = (/** @type {number} */ ri) => /** @type {HTMLElement} */ (document.querySelector(`.g-td-name[data-ri="${ri}"]`));
const pickRow = (/** @type {number} */ ri) => nameCell(ri).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
const press = (/** @type {string} */ key, target = /** @type {EventTarget} */ (document)) => target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));

let wired = false;
beforeEach(async () => {
  loadAppMarkup();
  initShell();
  setPage('edit');
  initNavigator();
  await initProjectUi({ restoreLast: false });
  if (!wired) { initGrid(); initFootnoteEditor(); wired = true; }
  initRouteEditor();
  initStopPicker();
  initStopCard();
  initPowerTools();
  setTool('');
  setStopCardServices({ getStopPlace: async (id) => (id === JBT.stopPlaceId ? JBT_PLACE : null) });
  pending = [];
  holdSearch = false;
  setPickerMap({ show: (m) => { lastModel = m; }, onPick: () => {}, view: () => null, onViewChange: () => {}, zoomTo: () => {} });
  setPickerServices({
    search: async (text) => (holdSearch ? new Promise((r) => pending.push(r)) : text.startsWith('Sk') ? [hit(SKOYEN_PLACE)] : [hit(BIG_PLACE)]),
    getStopPlace: async (id) => (id === SKOYEN_PLACE.id ? SKOYEN_PLACE : id === BIG_PLACE.id ? BIG_PLACE : null),
    lookupQuays: async (ids) => new Map(ids.map((id) => [id, id === JBT.quayId ? JBT : null])),
  });
  setQuayLookup(async (ids) => new Map(ids.map((id) => [id, id === JBT.quayId ? JBT : null])));
  const fs = createMemoryFs();
  await createProject(fs, { name: 'Test', codespace: 'TST' });
  await writeRoute(fs, '60', ROUTE);
  await openFs(fs);
  /** @type {any} */ (document.getElementById('check-dlg')).close();
  await selectRoute('60');
  await settle();
});

describe('stop picking on the map (stop picking 2: click = pick)', () => {
  /** @type {(kind: 'place' | 'quay', id: string, action?: any) => void} */ let pick = () => {};
  /** The map has Storsenter's Quays on it (a stop place marker was clicked). */
  async function openStorsenter() {
    setPickerMap({ show: (m) => { lastModel = m; }, onPick: (fn) => { pick = fn; }, view: () => null, onViewChange: () => {}, zoomTo: () => {} });
    pick('place', BIG_PLACE.id);
    await settle();
  }

  const timeCell = () => {
    const time = /** @type {HTMLElement} */ (document.querySelector('[data-r="0"][data-c="0"]'));
    time.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  };
  const altM = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'm', altKey: true, bubbles: true, cancelable: true }));

  it('the map opens in the stop column and hides outside it, unless pinned (user 2026-10-30)', () => {
    expect(panelOpen('map')).toBe(false);
    pickRow(0);
    expect(panelOpen('map')).toBe(true);
    expect(mapPinned()).toBe(false);
    timeCell();
    expect(panelOpen('map')).toBe(false);
  });

  it('Alt+M opens and pins the map; Alt+M again unpins and hides it', () => {
    altM();
    expect(panelOpen('map')).toBe(true);
    expect(mapPinned()).toBe(true);
    pickRow(0); timeCell(); // pinned: it stays
    expect(panelOpen('map')).toBe(true);
    altM();
    expect(panelOpen('map')).toBe(false);
    expect(mapPinned()).toBe(false);
  });

  it('the pin in the map\'s header pins it; ✕ closes and unpins', () => {
    pickRow(0);
    /** @type {HTMLElement} */ (document.getElementById('pin-map')).click();
    expect(mapPinned()).toBe(true);
    timeCell();
    expect(panelOpen('map')).toBe(true);
    /** @type {HTMLElement} */ (document.getElementById('close-map')).click();
    expect(panelOpen('map')).toBe(false);
    expect(mapPinned()).toBe(false);
  });

  it('a click on a Quay puts it on the selected stop row at once, and the cell flashes', async () => {
    pickRow(3);
    await openStorsenter();
    pick('quay', 'NSR:Quay:61');
    expect(grid.stops[3].stopId).toBe('NSR:Quay:61');
    expect(grid.stops[3].name).toBe('Storsenter');
    expect(quayInfo.get('NSR:Quay:61')?.stopPlaceName).toBe('Storsenter');
    expect(nameCell(3).classList.contains('g-flash-pick')).toBe(true);
  });

  it('a click on a row that already has a stop replaces it', async () => {
    pickRow(0);
    await openStorsenter();
    pick('quay', 'NSR:Quay:62');
    expect(grid.stops[0].stopId).toBe('NSR:Quay:62');
  });

  it('Shift+click adds a row below with the Quay; Alt+Shift+click above', async () => {
    pickRow(3);
    await openStorsenter();
    pick('quay', 'NSR:Quay:61');
    pick('quay', 'NSR:Quay:62', 'below');
    expect(grid.stops.map((s) => s.stopId)).toEqual(['NSR:Quay:7203', 'NSR:Quay:11972', 'NSR:Quay:11972', 'NSR:Quay:61', 'NSR:Quay:62']);
    // the new row is now the selected one: "above" goes above it
    pick('quay', 'NSR:Quay:61', 'above');
    expect(grid.stops.map((s) => s.stopId)).toEqual(['NSR:Quay:7203', 'NSR:Quay:11972', 'NSR:Quay:11972', 'NSR:Quay:61', 'NSR:Quay:61', 'NSR:Quay:62']);
  });

  it('a pick on the map keeps the map where it is (user 2026-10-30: Shift+click jumped back to the first stop place)', async () => {
    pickRow(3);
    await openStorsenter();
    /** @type {boolean[]} */ const stays = [];
    setPickerMap({ show: (m) => { stays.push(!!m.stay); }, onPick: (fn) => { pick = fn; }, view: () => null, onViewChange: () => {}, zoomTo: () => {} });
    pick('quay', 'NSR:Quay:62', 'below');
    expect(stays.length).toBeGreaterThan(0);
    expect(stays.every(Boolean)).toBe(true);
    stays.length = 0;
    pickRow(0); // a row chosen in the grid: the map may move to it
    expect(stays.some(Boolean)).toBe(false);
  });

  it('with a time cell selected, a Quay click does nothing', async () => {
    pickRow(3);
    await openStorsenter();
    const time = /** @type {HTMLElement} */ (document.querySelector('[data-r="3"][data-c="0"]'));
    time.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    pick('quay', 'NSR:Quay:61', 'below');
    pick('quay', 'NSR:Quay:61');
    expect(grid.stops.map((s) => s.stopId)).toEqual(['NSR:Quay:7203', 'NSR:Quay:11972', 'NSR:Quay:11972', null]);
  });

  it('gives only the picked row of a dwell stop the Quay (backlog 150)', async () => {
    pickRow(1);
    await openStorsenter();
    pick('quay', 'NSR:Quay:62');
    expect(grid.stops[1].stopId).toBe('NSR:Quay:62');
    expect(grid.stops[2].stopId).toBe('NSR:Quay:11972');
    expect(grid.stops[1].isDwellArr).toBe(false);
  });

  it('never picks a Quay of another mode than the line', async () => {
    pickRow(3);
    setPickerMap({ show: (m) => { lastModel = m; }, onPick: (fn) => { pick = fn; }, view: () => null, onViewChange: () => {}, zoomTo: () => {} });
    setPickerServices({ getStopPlace: async () => RAIL_PLACE });
    pick('place', RAIL_PLACE.id);
    await settle();
    pick('quay', 'NSR:Quay:99');
    expect(grid.stops[3].stopId).toBe(null);
  });

  it('removes the stop but keeps the name as a label', () => {
    pickRow(0);
    document.getElementById('sp-clear').click();
    expect(grid.stops[0].stopId).toBe(null);
    expect(grid.stops[0].name).toBe('Jernbanetorget');
  });

  it('has no stop items in the right-click menu, and no search box or Bruk buttons in the pane', () => {
    expect(document.getElementById('gc-stopid')).toBeNull();
    expect(document.getElementById('gc-findstop')).toBeNull();
    expect(document.getElementById('ws-dlg')).toBeNull();
    expect(document.getElementById('sp-q')).toBeNull();
    expect(document.getElementById('map-use')).toBeNull();
  });

  it('gives the map the current row', () => {
    pickRow(3);
    expect(lastModel.row).toBe(3);
  });
});

describe('browsing the map', () => {
  it('asks for the stop places in view once per settled view, from street level, and caches them', async () => {
    vi.useFakeTimers();
    try {
      /** @type {any} */
      let view = { lat: 59.91, lon: 10.75, radiusKm: 0.5, zoom: 16 };
      /** @type {() => void} */
      let changed = () => {};
      /** @type {any[]} */
      const asked = [];
      setPickerServices({ nearby: async (at) => { asked.push(at); return [hit(SKOYEN_PLACE)]; }, getStopPlaces: async () => [] });
      setPickerMap({ show: (m) => { lastModel = m; }, onPick: () => {}, view: () => view, onViewChange: (fn) => { changed = fn; }, zoomTo: () => {} });
      pickRow(3);
      changed(); changed(); changed();            // a fast pan: many move events
      await vi.advanceTimersByTimeAsync(600);
      expect(asked).toHaveLength(1);
      expect(lastModel.browse.map((/** @type {any} */ b) => b.id)).toEqual([SKOYEN_PLACE.id]);
      changed();                                  // the same view again: cached
      await vi.advanceTimersByTimeAsync(600);
      expect(asked).toHaveLength(1);
      view = { ...view, zoom: 13 };               // zoomed out: no browsing
      changed();
      await vi.advanceTimersByTimeAsync(600);
      expect(asked).toHaveLength(1);
      expect(lastModel.browse).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('fetches the Quays of the stop places in view from zoom 16', async () => {
    vi.useFakeTimers();
    try {
      /** @type {() => void} */
      let changed = () => {};
      /** @type {string[][]} */
      const asked = [];
      setPickerServices({ nearby: async () => [hit(BIG_PLACE)], getStopPlaces: async (ids) => { asked.push(ids); return [BIG_PLACE]; } });
      let zoom = 15; // one step further out than before 2.5: Quays from 16
      setPickerMap({ show: (m) => { lastModel = m; }, onPick: () => {}, view: () => ({ lat: 59.93, lon: 10.7, radiusKm: 0.1, zoom }), onViewChange: (fn) => { changed = fn; }, zoomTo: () => {} });
      pickRow(3);
      changed();
      await vi.advanceTimersByTimeAsync(600);
      expect(asked).toEqual([]);
      zoom = 16;
      changed();
      await vi.advanceTimersByTimeAsync(600);
      expect(asked).toEqual([[BIG_PLACE.id]]);
      expect(lastModel.browseQuays.map((/** @type {any} */ p) => p.id)).toEqual([BIG_PLACE.id]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('the stop at the selected row, at the top of the map pane', () => {
  const card = () => /** @type {HTMLElement} */ (document.getElementById('map-stop'));

  it('says so when no line is open (with a line open, the grid always has a selected row)', () => {
    expect(card().textContent).toContain('Jernbanetorget'); // row 1 is selected when a line opens
    clearGrid();
    refreshAll(); // as the app does after closing a line
    expect(card().textContent).toContain('Ingen stopp valgt');
  });

  it('shows the stop as a sign: mode, name, platform, ID with a copy button, a link to NSR, and what NSR knows', async () => {
    const wrote = /** @type {string[]} */ ([]);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (/** @type {string} */ s) => { wrote.push(s); } }, configurable: true });
    pickRow(0);
    await settle();
    expect(card().querySelector('.sc-post .sc-plate svg')).not.toBeNull();
    expect(card().querySelector('.sc-name')?.textContent).toBe('Jernbanetorget');
    expect(card().querySelector('.sc-quay')?.textContent).toContain('A');
    expect(card().querySelector('.sc-id code')?.textContent).toBe('NSR:Quay:7203');
    const nsr = /** @type {HTMLAnchorElement} */ (card().querySelector('a.sc-nsr'));
    expect(nsr.href).toBe('https://stoppested.entur.org/stop_place/NSR:StopPlace:4000');
    expect(nsr.textContent).toBe('NSR ↗');
    // Street View at the stop's position, beside NSR; the label is English in both languages (user 2026-10-30)
    const sv = /** @type {HTMLAnchorElement} */ (card().querySelector('a.sc-sv'));
    expect(sv.textContent).toBe('StreetView ↗');
    expect(sv.href).toContain('viewpoint=59.91,10.75');
    expect(card().textContent).not.toContain('Retning');
    expect(card().querySelector('.sc-facts')?.textContent).toContain('Lukket leskur');
    // a symbol and a short word for each fact; no hover text (2.5)
    const facts = [...card().querySelectorAll('.sc-facts .sc-fact')];
    expect(facts.map((f) => f.textContent?.trim())).toEqual(['Lukket leskur', 'Stoppskilt', 'Rullestol']);
    expect(facts.every((f) => f.querySelector('svg'))).toBe(true);
    expect(card().querySelector('.sc-facts')?.hasAttribute('title')).toBe(false);
    /** @type {HTMLElement} */ (card().querySelector('.sc-copy')).click();
    await settle();
    expect(wrote).toEqual(['NSR:Quay:7203']);
  });

  it('always has the same slots in the same places, filled or blank, so its height never changes', () => {
    const slots = () => ['.sc-row', '.sc-post', '.sc-name', '.sc-quay', '.sc-facts', '.sc-id'].map((sel) => !!card().querySelector(sel));
    expect(slots()).toEqual([true, true, true, true, true, true]); // a linked stop
    pickRow(3);
    expect(slots()).toEqual([true, true, true, true, true, true]); // no stop on the row
    clearGrid();
    refreshAll();
    expect(slots()).toEqual([true, true, true, true, true, true]); // no line
    expect(card().querySelector('.sc-heading')).toBeNull(); // the heading is not shown (too flimsy in NSR)
  });

  it('follows the row in any column, and says when a row has no stop', () => {
    pickRow(3);
    expect(card().textContent).toContain('Uten ID');
    expect(card().textContent).toContain('ikke koblet til et stopp');
  });

  it('keeps Tøm stopp at the bottom of the pane', () => {
    const tools = /** @type {HTMLElement} */ (document.querySelector('#panel-map .map-tools'));
    expect(document.getElementById('map-rec')).toBeNull();
    expect(tools.querySelector('#sp-clear')).not.toBeNull();
    expect(/** @type {HTMLElement} */ (document.getElementById('map-inner')).compareDocumentPosition(tools) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('stop picking review fixes', () => {
  it('points unlinked stops at the map pane, not the removed menu item', () => {
    expect(nameCell(3).title).not.toContain('Finn stopp');
    expect(nameCell(3).title).toContain('Alt+M'); // review 54: F6 never had a handler; the map pane is Alt+M
  });
});

describe('what a stop service says is not markup (review 59, F-3)', () => {
  it('a position given as text does not reach the stop card as markup', async () => {
    const card = () => /** @type {HTMLElement} */ (document.getElementById('map-stop'));
    quayInfo.set('NSR:Quay:7203', { ...JBT, lat: /** @type {any} */ ('59"><img src=x onerror="window.__ran = 1">'), lon: /** @type {any} */ ('10') });
    pickRow(0);
    await settle();
    expect(card().querySelector('img')).toBeNull();
    expect(card().querySelector('.sc-sv')).toBeNull(); // no Street View link for a position that is not a number
    quayInfo.set('NSR:Quay:7203', JBT);
  });
});

describe('when NSR fails (review 36)', () => {
  it('F-1: the stop card does not ask again at once for as long as the lookup fails; it asks again later, or for another row', async () => {
    vi.useFakeTimers();
    try {
      let calls = 0;
      setStopCardServices({ getStopPlace: async () => { calls++; throw new Error('NSR answered 503'); } });
      pickRow(0);
      await vi.advanceTimersByTimeAsync(300);
      expect(calls).toBe(1);
      await vi.advanceTimersByTimeAsync(30_000);
      expect(calls).toBe(1); // not before a minute has passed
      await vi.advanceTimersByTimeAsync(40_000);
      pickRow(3);
      pickRow(0); // a new selection after the pause asks once more
      await vi.advanceTimersByTimeAsync(300);
      expect(calls).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('F-8: one failed answer for the Quays in view is asked again at the next move, not remembered as "no platforms"', async () => {
    vi.useFakeTimers();
    try {
      /** @type {() => void} */
      let changed = () => {};
      let calls = 0;
      let zoom = 16;
      // a stop place no other test has fetched: the picker's Quay cache lives as long as the page
      const OWN_PLACE = { ...BIG_PLACE, id: 'NSR:StopPlace:77' };
      setPickerServices({ nearby: async () => [hit(OWN_PLACE)], getStopPlaces: async () => { if (++calls === 1) throw new Error('NSR down'); return [OWN_PLACE]; } });
      let lat = 59.95; // a view no other test cached (the picker keeps its answers per view)
      setPickerMap({ show: (m) => { lastModel = m; }, onPick: () => {}, view: () => ({ lat, lon: 10.7, radiusKm: 0.1, zoom }), onViewChange: (fn) => { changed = fn; }, zoomTo: () => {} });
      pickRow(3);
      changed();
      await vi.advanceTimersByTimeAsync(600);
      expect(calls).toBe(1);
      expect(lastModel.browseQuays).toEqual([]);
      lat = 59.951; // the next move
      changed();
      await vi.advanceTimersByTimeAsync(600);
      expect(calls).toBe(2);
      expect(lastModel.browseQuays.map((/** @type {any} */ p) => p.id)).toEqual([OWN_PLACE.id]);
    } finally {
      vi.useRealTimers();
    }
  });
});
