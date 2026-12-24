// @vitest-environment jsdom
// The routing editor (2026-10-31): Ruting as a view of its own — patterns as thumbnails, the selected pattern's stops
// beside a map, layered info, and Route → Accept / Discard / Keep. Nothing is written without Accept or Keep.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { encodePolyline } from '../../src/routing/geometry.js';

/** What the view draws on the (mocked) map. */
const drawn = { destroys: 0, links: /** @type {any[]} */ ([]), markers: /** @type {any[]} */ ([]), labels: /** @type {any[]} */ ([]), linkClick: /** @type {Function[]} */ ([]) };
vi.mock('../../src/ui/map-view.js', () => ({
  createMapView: () => {
    const noop = () => {};
    const o = {
      setLinks: (/** @type {any[]} */ l) => { drawn.links = l; },
      setMarkers: (/** @type {any[]} */ m) => { drawn.markers = m; },
      setStopLabels: (/** @type {any[]} */ s) => { drawn.labels = s; },
      onLinkClick: (/** @type {Function} */ fn) => { drawn.linkClick.push(fn); },
      view: () => ({ lat: 0, lon: 0, zoom: 10, radiusKm: 1 }),
      getZoom: () => 10,
      destroy: () => { drawn.destroys++; },
    };
    return new Proxy(o, { get: (t, k) => (k in t ? /** @type {any} */ (t)[k] : noop) });
  },
}));

const { loadAppMarkup, flush } = await import('./dom-setup.js');
const { app } = await import('../../src/ui/state.js');
const { initShell, refreshAll } = await import('../../src/ui/shell.js');
const { initNavigator } = await import('../../src/ui/navigator.js');
const { initProjectUi, openFs } = await import('../../src/ui/project-ui.js');
const { closeProject, pickAndOpen, openRecent, openNewDialog, copyProject } = await import('../../src/ui/project-ui.js');
const { beforeLeave } = await import('../../src/ui/shell.js');
const { initGrid } = await import('../../src/ui/grid.js');
const { initFootnoteEditor } = await import('../../src/ui/footnote-editor.js');
const { initRouteEditor, selectRoute } = await import('../../src/ui/route-editor.js');
const { addTableSet } = await import('../../src/ui/route-state.js');
const { initPowerTools, activeTool, setTool } = await import('../../src/ui/power-tools.js');
const { initViewSwitch } = await import('../../src/ui/view-switch.js');
const { initTableSetTabs } = await import('../../src/ui/table-set-tabs.js');
const { initMapPanel } = await import('../../src/ui/map-panel.js');
const { initRouteView } = await import('../../src/ui/route-view.js');
const { setQuayLookup, loadQuays } = await import('../../src/ui/quays.js');
const { createMemoryFs, readText } = await import('../../src/project/fs.js');
const { createProject } = await import('../../src/project/create.js');
const { writeRoute, readRoute } = await import('../../src/project/routes.js');
const { writeCalendars } = await import('../../src/project/calendars-store.js');

const ROUTE = [
  '#LEV;Test;TST', '#RUT;-1;50;Jernbanetorget - Oslo bussterminal;;1;',
  '#SEK;NOG:Authority:aaaaaaaaaa1;Eksempel fylkeskommune;1;0;0;0', '#SEK;NOG:Operator:bbbbbbbbbb2;Eksempel Buss AS;0;1;0;0', '#DST;1;Oslo;', '#TRA;Tur',
  '#PER;;;;;;', '#KAL;cal-vinter', '#TAB;0;;;;', '#TUR;0;DX67;0;0;0;0',
  '#TRL;0;NSR:Quay:1;A;34;0;-1;-1;34;-1', '#TRC;0;0700;0;0;0;0;0',
  '#TRL;1;NSR:Quay:2;B;34;0;-1;-1;34;-1', '#TRC;0;0710;0;0;0;0;0',
  '#TRL;2;NSR:Quay:3;C;34;0;-1;-1;34;-1', '#TRC;0;0720;0;0;0;0;0', '#DSK;0;0;;1',
].join('\r\n') + '\r\n';
/** @type {Record<string, [number, number]>} */
const POS = { 'NSR:Quay:1': [10, 59], 'NSR:Quay:2': [10.01, 59], 'NSR:Quay:3': [10.02, 59] };
const K1 = 'NSR:Quay:1|NSR:Quay:2|bus', K2 = 'NSR:Quay:2|NSR:Quay:3|bus', K13 = 'NSR:Quay:1|NSR:Quay:3|bus';
const settle = async () => { for (let i = 0; i < 8; i++) await flush(); await new Promise((r) => setTimeout(r, 0)); await flush(); };
const press = (/** @type {string} */ key, opts = {}) => document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...opts }));
const toolBtn = () => /** @type {HTMLButtonElement} */ (document.querySelector('.vs-seg[data-tool="route"]'));
const rv = () => /** @type {HTMLElement} */ (document.getElementById('route-view'));
const q = (/** @type {string} */ sel) => /** @type {HTMLElement | null} */ (rv().querySelector(sel));
const btn = (/** @type {string} */ sel) => /** @type {HTMLButtonElement | null} */ (rv().querySelector(sel));
const thumbs = () => [...rv().querySelectorAll('.rv-thumb')].map((el) => /** @type {HTMLElement} */ (el));
const link = (/** @type {string} */ key, extra = {}) => ({ polyline: encodePolyline([POS[key.split('|')[0]], POS[key.split('|')[1]]], 6), precision: 6, distanceM: 1200, seconds: 120,
  ferryM: 0, roads: ['Storgata'], flags: [], via: [], status: 'OK', from: POS[key.split('|')[0]], to: POS[key.split('|')[1]], ...extra });

/**
 * A session the view drives: pattern A (1 2 3, not routed: red) and pattern B (1 3, routed but a stop has moved:
 * orange). Route proposes straight links; Accept moves them into the file; Keep marks B reviewed.
 */
function fakeSession() {
  const stop = (/** @type {string} */ id) => ({ stopId: id, quay: { quayId: id, lon: POS[id][0], lat: POS[id][1] }, name: `Stopp ${id.slice(9)}` });
  const A = { id: 'A', stops: ['NSR:Quay:1', 'NSR:Quay:2', 'NSR:Quay:3'].map(stop), keys: [K1, K2], trips: ['u1'], runs: 1 };
  const B = { id: 'B', stops: ['NSR:Quay:1', 'NSR:Quay:3'].map(stop), keys: [K13], trips: ['u2'], runs: 3 };
  /** @type {any} */
  let file = { version: 1, line: '50', links: { [K13]: link(K13) }, snaps: {} };
  let bReviewed = false;
  /** @type {Map<string, any>} */
  const proposals = new Map();
  const legState = (/** @type {string} */ k) => (!file.links[k] ? 'none' : file.links[k].status === 'imported' ? 'imported' : k === K13 && !bReviewed ? 'moved' : 'routed');
  const states = () => [A, B].map((p) => {
    const legs = p.keys.map((k) => ({ key: k, state: legState(k) }));
    const state = legs.some((l) => l.state === 'none') ? 'red' : legs.some((l) => l.state === 'moved' || l.state === 'imported') ? 'orange' : 'green';
    return { pattern: p, state, legs, saved: null, proposal: proposals.get(p.id) ?? null };
  });
  const s = {
    open: vi.fn(async () => {}),
    states,
    proposal: (/** @type {string} */ id) => proposals.get(id) ?? null,
    route: vi.fn(async (/** @type {string} */ id) => {
      const p = /** @type {any} */ ([A, B].find((x) => x.id === id));
      proposals.set(id, { legs: new Map(p.keys.map((/** @type {string} */ k) => [k, link(k, { distanceM: 1500 })])), via: new Map(), old: new Map() });
    }),
    setWaypoints: vi.fn(async (/** @type {string} */ id, /** @type {string} */ key, /** @type {any} */ via) => {
      const pr = proposals.get(id) ?? { legs: new Map(), via: new Map(), old: new Map() };
      pr.via.set(key, via);
      proposals.set(id, pr);
    }),
    accept: vi.fn(async (/** @type {string} */ id) => {
      const pr = proposals.get(id);
      file = { ...file, links: { ...file.links, ...Object.fromEntries(pr?.legs ?? []) } };
      proposals.delete(id);
      return file;
    }),
    keep: vi.fn(() => {
      bReviewed = true;
      if (file.links[K13]?.status === 'imported') file = { ...file, links: { ...file.links, [K13]: { ...file.links[K13], status: 'OK' } } };
      return file;
    }),
    discard: vi.fn((/** @type {string} */ id) => { proposals.delete(id); }),
    pending: () => [...proposals.keys()],
    updateAll: vi.fn(async () => file),
    checkLimits: vi.fn(async () => null),
    file: () => file,
    removeUnused: vi.fn(() => { const { [K13]: _, ...links } = file.links; file = { ...file, links }; return file; }),
    close: vi.fn(),
  };
  return s;
}

/** @type {ReturnType<typeof fakeSession>} */
let session;
/** What the view handed the session factory (its progress callback). @type {any} */
let sessionCtx;
/** How many sessions the view has made. */
let sessionsMade = 0;
/** @type {any} */
let fs;
let wired = false;

beforeEach(async () => {
  loadAppMarkup();
  /** @type {any} */ (globalThis).ResizeObserver = class { observe() {} };
  initShell();
  initNavigator();
  initProjectUi();
  initGrid();
  initPowerTools();
  initViewSwitch();
  initTableSetTabs();
  if (!wired) { initFootnoteEditor(); wired = true; }
  initRouteEditor();
  initMapPanel();
  session = fakeSession();
  sessionsMade = 0;
  initRouteView({ createSession: (/** @type {any} */ ctx) => { sessionCtx = ctx; sessionsMade++; return /** @type {any} */ (session); } });
  setTool('');
  drawn.links = []; drawn.markers = []; drawn.labels = [];
  window.confirm = vi.fn(() => true);
  setQuayLookup(async (ids) => new Map(ids.map((id) => [id, { quayId: id, publicCode: 'A', stopPlaceId: 'NSR:StopPlace:1', stopPlaceName: id, mode: 'bus',
    lon: POS[id]?.[0] ?? 0, lat: POS[id]?.[1] ?? 0 }])));
  fs = createMemoryFs();
  await createProject(fs, { name: 'Test', codespace: 'TST' });
  await writeCalendars(fs, [{ id: 'cal-vinter', name: 'Vinter', ranges: [['20260101', '20260630']] }]);
  await writeRoute(fs, '50', ROUTE);
  await openFs(fs);
  /** @type {any} */ (document.getElementById('check-dlg')).close();
  await settle();
  await selectRoute('50');
  await settle();
  app.settings.autoRoute = false;
});

/** Open the view and wait for it. */
async function open() {
  press('l', { altKey: true });
  await settle();
}

describe('the routing view', () => {
  it('Alt+L opens it in place of the timetable, for any line but air (routing for all modes)', async () => {
    expect(toolBtn().title).toBe('Alt+L');
    await open();
    expect(activeTool()).toBe('route');
    expect(document.body.classList.contains('route-on')).toBe(true);
    expect(session.open).toHaveBeenCalled();
    expect(rv().textContent).toContain('© OpenStreetMap');
    // the view switch stays in the routing view's top bar, with Timetable as the way back
    expect(rv().querySelector('.rv-top .vs-seg.on')?.getAttribute('data-view')).toBe('route');
    /** @type {HTMLElement} */ (rv().querySelector('.rv-top .vs-seg[data-view="timetable"]')).click();
    await settle();
    expect(activeTool()).toBe('');
    expect(document.body.classList.contains('route-on')).toBe(false);
    await open();
    press('Escape');
    await settle();
    expect(activeTool()).toBe('');
    expect(document.body.classList.contains('route-on')).toBe(false);
    expect(session.close).toHaveBeenCalled();
    app.routeState.mode = 'rail';
    refreshAll();
    expect(toolBtn().disabled).toBe(false);
    app.routeState.mode = 'air';
    refreshAll();
    expect(toolBtn().disabled).toBe(true);
    press('l', { altKey: true });
    expect(activeTool()).toBe('');
  });

  it('one thumbnail per pattern, framed by its state; with nothing selected the info sums up the table set', async () => {
    await open();
    expect(thumbs().map((el) => [el.dataset.id, el.classList.contains('rv-red'), el.classList.contains('rv-orange')])).toEqual([['A', true, false], ['B', false, true]]);
    expect(thumbs()[0].querySelector('svg path')?.getAttribute('d')).toMatch(/^M /);
    expect(q('.rv-info')?.textContent).toContain('2 mønstre: 0 rutet, 1 å sjekke, 1 ikke rutet');
    expect(q('.rv-stops')?.textContent).toContain('Velg et mønster');
  });

  it('selecting a pattern lists its stops, draws its legs with the stop names and the other pattern faint', async () => {
    await open();
    thumbs()[0].click();
    await settle();
    expect(thumbs()[0].classList.contains('on')).toBe(true);
    // each stop numbered as on the map (user 2026-10-31: a mark for the stops between the leg lines)
    expect([...rv().querySelectorAll('.rv-st')].map((el) => el.textContent)).toEqual(['1A', '2B', '3C']);
    expect([...rv().querySelectorAll('.rv-st .rv-n')].map((el) => el.textContent)).toEqual(['1', '2', '3']);
    expect(rv().querySelectorAll('.rv-pass')).toHaveLength(0);
    expect(drawn.links.filter((l) => l.state !== 'faint').map((l) => [l.key, l.state])).toEqual([[K1, 'failed'], [K2, 'failed']]);
    expect(drawn.links.filter((l) => l.state === 'faint').map((l) => l.key)).toEqual([K13]);
    expect(drawn.labels.map((s) => [s.n, s.name])).toEqual([[1, 'Stopp 1'], [2, 'Stopp 2'], [3, 'Stopp 3']]);
    expect(q('.rv-info')?.textContent).toContain('3 stopp');
    expect(q('.rv-info')?.textContent).toContain('Ikke rutet ennå');
  });

  it('a leg selected (stop list or map) adds its info below the pattern’s; Esc steps back leg → pattern → nothing → leave', async () => {
    await open();
    thumbs()[1].click();
    await settle();
    /** @type {HTMLElement} */ (q(`.rv-gap[data-key="${K13}"]`)).click();
    await settle();
    expect(drawn.links.find((l) => l.key === K13).state).toBe('selected');
    expect(q('.rv-info')?.textContent).toContain('2 stopp');
    expect(q('.rv-leg-info')?.textContent).toContain('Stopp 1 – Stopp 3');
    expect(q('.rv-leg-info')?.textContent).toContain('1,2 km');
    expect(q('.rv-leg-info')?.textContent).toContain('Et stopp er flyttet i NSR');
    // no snaps saved yet: no distance from the road is shown
    expect(q('.rv-leg-info')?.textContent).not.toContain('fra veien');
    press('Escape');
    await settle();
    expect(q('.rv-leg-info')).toBeNull();
    expect(thumbs()[1].classList.contains('on')).toBe(true);
    press('Escape');
    await settle();
    expect(thumbs().some((el) => el.classList.contains('on'))).toBe(false);
    expect(activeTool()).toBe('route');
    press('Escape');
    await settle();
    expect(activeTool()).toBe('');
  });

  it('Route proposes, Accept writes the links file and the thumbnail turns green', async () => {
    await open();
    thumbs()[0].click();
    await settle();
    expect(btn('.rv-accept')).toBeNull();
    /** @type {HTMLButtonElement} */ (btn('.rv-route')).click();
    await settle();
    expect(session.route).toHaveBeenCalledWith('A', undefined);
    expect(q('.rv-info')?.textContent).toContain('Ruten endres slik');
    expect(await readText(fs, 'data/links/50.json')).toBeNull();
    /** @type {HTMLButtonElement} */ (btn('.rv-accept')).click();
    await settle();
    expect(JSON.parse(await readText(fs, 'data/links/50.json')).links[K1].distanceM).toBe(1500);
    expect(app.lineLinks.get('50')?.links[K1].distanceM).toBe(1500);
    expect(thumbs()[0].classList.contains('rv-green')).toBe(true);
  });

  it('Reject drops the proposal and writes nothing', async () => {
    await open();
    thumbs()[0].click();
    await settle();
    /** @type {HTMLButtonElement} */ (btn('.rv-route')).click();
    await settle();
    /** @type {HTMLButtonElement} */ (btn('.rv-reject')).click();
    await settle();
    expect(session.discard).toHaveBeenCalledWith('A');
    expect(btn('.rv-accept')).toBeNull();
    expect(await readText(fs, 'data/links/50.json')).toBeNull();
  });

  it('Reject on an orange pattern writes nothing; it stays orange (the old Keep as it is has gone, 2026-12-21)', async () => {
    await open();
    thumbs()[1].click();
    await settle();
    expect(btn('.rv-keep')).toBeNull();
    /** @type {HTMLButtonElement} */ (btn('.rv-route')).click();
    await settle();
    /** @type {HTMLButtonElement} */ (btn('.rv-reject')).click();
    await settle();
    expect(session.keep).not.toHaveBeenCalled();
    expect(await readText(fs, 'data/links/50.json')).toBeNull();
    expect(thumbs()[1].classList.contains('rv-orange')).toBe(true);
  });

  it('an imported route is drawn as a leg to check and says so', async () => {
    session.file().links[K13] = link(K13, { status: 'imported' });
    await open();
    expect(thumbs()[1].classList.contains('rv-orange')).toBe(true);
    thumbs()[1].click();
    await settle();
    // orange on the map (stale), not red and straight like a leg without a route
    expect(drawn.links.find((l) => l.key === K13)?.state).toBe('stale');
    expect(q('.rv-check')?.textContent).toContain('Importert');
    expect(q('.rv-check')?.textContent).toContain('til du ruter den på nytt');
  });

  it('an imported route has no driving time: the leg, the pattern and the comparison show km without "0 min"', async () => {
    const imported = link(K13, { status: 'imported' });
    delete (/** @type {any} */ (imported)).seconds;
    session.file().links[K13] = imported;
    await open();
    thumbs()[1].click();
    await settle();
    const head = q('.rv-info')?.textContent ?? '';
    expect(head).toContain('1,2 km fra første til siste stopp');
    expect(head).not.toContain('min fra første');
    /** @type {HTMLElement} */ (q(`.rv-gap[data-key="${K13}"]`)).click();
    await settle();
    expect(q('.rv-leg-info')?.textContent).toContain('1,2 km');
    expect(q('.rv-leg-info')?.textContent).not.toContain('min');
    // a proposal for the pattern: the time is known after, not before
    /** @type {HTMLButtonElement} */ (btn('.rv-route')).click();
    await settle();
    const rows = /** @type {HTMLElement} */ (q('.rv-proposal'));
    expect(rows.querySelector('li')?.textContent).toBe('Stopp 1 – Stopp 3: 1,2 → 1,5 km, 2 min');
    expect(rows.textContent).toContain('1,2 → 1,5 km, 2 min fra første til siste stopp');
  });

  it('leaving or switching pattern with a proposal asks first; No stays, and leaving writes nothing (Review Focus 2)', async () => {
    await open();
    thumbs()[0].click();
    await settle();
    /** @type {HTMLButtonElement} */ (btn('.rv-route')).click();
    await settle();
    window.confirm = vi.fn(() => false);
    thumbs()[1].click();
    await settle();
    expect(window.confirm).toHaveBeenCalledWith('Bytte uten å beholde rutingen?');
    expect(thumbs()[0].classList.contains('on')).toBe(true);
    setTool('');
    await settle();
    expect(window.confirm).toHaveBeenLastCalledWith('Gå ut uten å beholde rutingen?');
    expect(activeTool()).toBe('route');
    window.confirm = vi.fn(() => true);
    setTool('');
    await settle();
    expect(activeTool()).toBe('');
    expect(await readText(fs, 'data/links/50.json')).toBeNull();
    expect(app.lineLinks.has('50')).toBe(false);
  });

  it('a click selects a leg on the map, a second adds a waypoint; Delete removes the selected waypoint', async () => {
    await open();
    thumbs()[0].click();
    await settle();
    drawn.linkClick.at(-1)?.(K1, [10.005, 59]);
    await settle();
    expect(drawn.links.find((l) => l.key === K1).state).toBe('selected');
    drawn.linkClick.at(-1)?.(K1, [10.005, 59.001]);
    await settle();
    expect(session.setWaypoints).toHaveBeenLastCalledWith('A', K1, [[10.005, 59.001]]);
    expect(q('.rv-leg-info')?.textContent).toContain('Trykk Finn rute');
    const wp = drawn.markers.find((m) => m.draggable);
    wp.onDragEnd([10.006, 59.002]);
    await settle();
    expect(session.setWaypoints).toHaveBeenLastCalledWith('A', K1, [[10.006, 59.002]]);
    drawn.markers.find((m) => m.draggable).onClick(new MouseEvent('click'));
    press('Delete');
    await settle();
    expect(session.setWaypoints).toHaveBeenLastCalledWith('A', K1, []);
  });

  it('final review 3: while it routes, picking another pattern does nothing (no hidden proposal left behind)', async () => {
    /** @type {(v?: any) => void} */
    let finish = () => {};
    await open();
    thumbs()[0].click();
    await settle();
    session.route = vi.fn(() => new Promise((r) => { finish = r; }));
    /** @type {HTMLButtonElement} */ (btn('.rv-route')).click();
    await settle();
    thumbs()[1].click();
    await settle();
    expect(window.confirm).not.toHaveBeenCalled();
    expect(thumbs()[0].classList.contains('on')).toBe(true);
    finish();
    await settle();
  });

  it('final review 3: leaving while the automatic update runs asks; its result is not written once the view has closed', async () => {
    /** @type {(v?: any) => void} */
    let finish = () => {};
    app.settings.autoRoute = true;
    session.updateAll = vi.fn(() => new Promise((r) => { finish = r; }));
    await open(); // the opening itself is busy: updateAll hangs
    setTool('');
    await settle();
    expect(window.confirm).toHaveBeenCalledWith('Gå ut uten å beholde rutingen?');
    expect(activeTool()).toBe('');
    finish({ ...session.file(), links: { ...session.file().links, [K1]: link(K1) } });
    await settle();
    expect(await readText(fs, 'data/links/50.json')).toBeNull();
  });

  it('the stop list shows every row of the table, a passed one with |; each thumbnail counts its trips (user 2026-10-31)', async () => {
    await open();
    expect(thumbs()[1].textContent).toContain('3 turer');
    expect(thumbs()[0].textContent).toContain('1 tur');
    thumbs()[1].click();
    await settle();
    expect([...rv().querySelectorAll('.rv-st')].map((el) => [el.textContent, el.classList.contains('rv-pass')])).toEqual([['1A', false], ['| B', true], ['2C', false]]);
  });

  it('says it is fetching map data, with progress, while Route waits for it (user 2026-10-31)', async () => {
    /** @type {(v?: any) => void} */
    let finish = () => {};
    await open();
    thumbs()[0].click();
    await settle();
    session.route = vi.fn(() => { sessionCtx.onProgress(1, 4); return new Promise((r) => { finish = r; }); });
    /** @type {HTMLButtonElement} */ (btn('.rv-route')).click();
    await settle();
    expect(q('.rv-busy')?.textContent).toContain('Henter kartdata (1 / 4)');
    sessionCtx.onProgress(4, 4);
    expect(q('.rv-busy')?.textContent).toContain('Ruter');
    finish();
    await settle();
    expect(q('.rv-busy')).toBeNull();
  });

  it('has a legend of the colours and dashes', async () => {
    await open();
    const text = q('.rv-legend')?.textContent ?? '';
    for (const w of ['Rutet', 'Via punkter', 'Må sjekkes', 'Ingen rute', 'Gammel rute']) expect(text).toContain(w);
  });

  it('the action bar replaces Forkast / Bruk / Lukk: Route, then Keep writes the file and the view stays open', async () => {
    await open();
    for (const sel of ['.rv-apply', '.rv-discard', '.rv-close', '.rv-keep', '.rv-all']) expect(btn(sel), sel).toBeNull();
    thumbs()[0].click();
    await settle();
    /** @type {HTMLButtonElement} */ (btn('.rv-route')).click();
    await settle();
    /** @type {HTMLButtonElement} */ (btn('.rv-accept')).click();
    await settle();
    expect(session.accept).toHaveBeenCalledWith('A');
    expect(JSON.parse(await readText(fs, 'data/links/50.json')).links[K1].distanceM).toBe(1500);
    expect(activeTool()).toBe('route');
  });

  it('a link no trip uses is kept and counted; it goes only when the user removes it (user 2026-10-31)', async () => {
    await open();
    expect(q('.rv-info')?.textContent).toContain('1 ubrukt strekning beholdt');
    window.confirm = vi.fn(() => false);
    /** @type {HTMLButtonElement} */ (btn('.rv-unused')).click();
    await settle();
    expect(session.removeUnused).not.toHaveBeenCalled();
    window.confirm = vi.fn(() => true);
    /** @type {HTMLButtonElement} */ (btn('.rv-unused')).click();
    await settle();
    expect(session.removeUnused).toHaveBeenCalled();
    expect(Object.keys(JSON.parse(await readText(fs, 'data/links/50.json')).links)).not.toContain(K13);
  });

  it('while open, Ctrl+S saves nothing', async () => {
    const before = await readRoute(fs, '50');
    app.dirty = true;
    await open();
    press('s', { ctrlKey: true });
    await settle();
    expect(await readRoute(fs, '50')).toBe(before);
  });
});

describe('the Routing page after the new workflow (backlog 165)', () => {
  it('has no right panel: the info and the stops are in a left panel, Information at its bottom', async () => {
    await open();
    for (const sel of ['.rv-side', '.rv-actions', '.rv-foot']) expect(q(sel), sel).toBeNull();
    const left = /** @type {HTMLElement} */ (q('.rv-left'));
    expect([...left.children].map((c) => c.className.split(' ')[0])).toEqual(['rv-info', 'rv-stops', 'rv-legend']);
    expect(q('.rv-body')?.firstElementChild).toBe(left);
    expect(left.querySelector('.rv-legend summary')?.textContent).toBe('Informasjon');
    // the tip text moved into Information, ahead of the legend rows
    const legend = /** @type {HTMLElement} */ (q('.rv-legend'));
    expect(legend.querySelector('.rv-hint')?.textContent).toContain('Klikk en strekning');
    expect(legend.querySelector('.rv-hint')?.nextElementSibling?.tagName).toBe('UL');
    expect(q('.rv-info')?.querySelector('.rv-hint')).toBeNull();
    expect(q('.rv-mapwrap')?.querySelector('.rv-go')).not.toBeNull();
  });

  it('Information is built once: open or closed as the user left it, also after a redraw', async () => {
    await open();
    /** @type {HTMLDetailsElement} */ (q('.rv-legend')).open = true;
    thumbs()[0].click();
    await settle();
    expect(/** @type {HTMLDetailsElement} */ (q('.rv-legend')).open).toBe(true);
  });
});

describe('the action bar on the map (backlog 165)', () => {
  const go = () => /** @type {HTMLElement} */ (q('.rv-go'));
  const names = () => [...go().querySelectorAll('button')].map((b) => [b.className.replace('pop-btn ', ''), b.textContent]);

  it('is empty with no pattern selected', async () => {
    await open();
    expect(go().innerHTML.trim()).toBe('');
  });

  it('Route is always in the primary (blue) colour: red, orange and green patterns alike (user 2026-12-22)', async () => {
    await open();
    thumbs()[1].click();
    await settle();
    expect(go().querySelector('.rv-route')?.classList.contains('primary')).toBe(true); // orange
    thumbs()[0].click();
    await settle();
    expect(go().querySelector('.rv-route')?.classList.contains('primary')).toBe(true); // red
    /** @type {HTMLButtonElement} */ (btn('.rv-route')).click();
    await settle();
    /** @type {HTMLButtonElement} */ (btn('.rv-accept')).click();
    await settle();
    expect(thumbs()[0].classList.contains('rv-green')).toBe(true);
    expect(go().querySelector('.rv-route')?.classList.contains('primary')).toBe(true); // green now: still blue
  });

  it('with a proposal: Keep (primary) and Reject, no Route; Keep writes and Route is back', async () => {
    await open();
    thumbs()[0].click();
    await settle();
    /** @type {HTMLButtonElement} */ (btn('.rv-route')).click();
    await settle();
    expect(names()).toEqual([['primary rv-accept', 'Behold'], ['rv-reject', 'Forkast']]);
    expect(go().querySelector('.rv-route')).toBeNull();
    /** @type {HTMLButtonElement} */ (btn('.rv-accept')).click();
    await settle();
    expect(JSON.parse(/** @type {string} */ (await readText(fs, 'data/links/50.json'))).links[K1].distanceM).toBe(1500);
    expect(go().querySelector('.rv-route')).not.toBeNull();
    expect(go().querySelector('.rv-accept')).toBeNull();
  });

  it('Reject drops the proposal and writes nothing, on a red and on an orange pattern; keep() is never called', async () => {
    await open();
    for (const [n, id] of [[0, 'A'], [1, 'B']]) {
      thumbs()[n].click();
      await settle();
      /** @type {HTMLButtonElement} */ (btn('.rv-route')).click();
      await settle();
      /** @type {HTMLButtonElement} */ (btn('.rv-reject')).click();
      await settle();
      expect(session.discard).toHaveBeenLastCalledWith(id);
      expect(go().querySelector('.rv-route')).not.toBeNull();
    }
    expect(session.keep).not.toHaveBeenCalled();
    expect(await readText(fs, 'data/links/50.json')).toBeNull();
    expect(thumbs()[1].classList.contains('rv-orange')).toBe(true);
  });

  it('while it routes the bar shows the progress and no button', async () => {
    /** @type {(v?: any) => void} */
    let finish = () => {};
    await open();
    thumbs()[0].click();
    await settle();
    session.route = vi.fn(() => { sessionCtx.onProgress(1, 4); return new Promise((r) => { finish = r; }); });
    /** @type {HTMLButtonElement} */ (btn('.rv-route')).click();
    await settle();
    expect(go().querySelector('.rv-busy')?.textContent).toContain('Henter kartdata (1 / 4)');
    expect(go().querySelectorAll('button')).toHaveLength(0);
    expect(q('.rv-info .rv-busy')).toBeNull();
    finish();
    await settle();
    expect(go().querySelector('.rv-busy')).toBeNull();
  });
});

describe('automatic routing (backlog 165)', () => {
  const go = () => /** @type {HTMLElement} */ (q('.rv-go'));
  const changed = () => { const f = session.file(); return { ...f, links: { ...f.links, [K1]: link(K1), [K2]: link(K2) } }; };

  it('opening with it on updates all and writes what it changed', async () => {
    app.settings.autoRoute = true;
    session.updateAll = vi.fn(async () => changed());
    await open();
    expect(session.updateAll).toHaveBeenCalledTimes(1);
    expect(JSON.parse(/** @type {string} */ (await readText(fs, 'data/links/50.json'))).links[K1]).toBeTruthy();
  });

  it('when nothing had to be routed the same file comes back and nothing is written', async () => {
    app.settings.autoRoute = true;
    await open();
    expect(session.updateAll).toHaveBeenCalledTimes(1);
    expect(await readText(fs, 'data/links/50.json')).toBeNull();
  });

  it('with it off, opening does not update all', async () => {
    await open();
    expect(session.updateAll).not.toHaveBeenCalled();
  });

  it('the bar has only Manual routing, also with a pattern selected; it turns the setting off and brings Route back', async () => {
    app.settings.autoRoute = true;
    await open();
    expect([...go().querySelectorAll('button')].map((b) => [b.className, b.textContent, b.title])).toEqual([['pop-btn rv-manual', 'Manuell ruting', 'Slå av automatisk ruting']]);
    thumbs()[0].click();
    await settle();
    expect(go().querySelectorAll('button')).toHaveLength(1);
    expect(go().querySelector('.rv-route')).toBeNull();
    /** @type {HTMLButtonElement} */ (btn('.rv-manual')).click();
    await settle();
    expect(app.settings.autoRoute).toBe(false);
    expect(go().querySelector('.rv-manual')).toBeNull();
    expect(go().querySelector('.rv-route')).not.toBeNull();
  });

  it('a waypoint changed in automatic mode is routed and kept at once', async () => {
    app.settings.autoRoute = true;
    await open();
    thumbs()[0].click();
    await settle();
    drawn.linkClick.at(-1)?.(K1, [10.005, 59]);
    await settle();
    drawn.linkClick.at(-1)?.(K1, [10.005, 59.001]);
    await settle();
    expect(session.setWaypoints).toHaveBeenLastCalledWith('A', K1, [[10.005, 59.001]]);
    expect(session.route).toHaveBeenCalledWith('A', K1);
    expect(session.accept).toHaveBeenCalledWith('A');
    expect(await readText(fs, 'data/links/50.json')).not.toBeNull();
    expect(session.pending()).toEqual([]);
  });

  it('every pattern with legs to route has the automation badge while it is on, none after Manual routing', async () => {
    app.settings.autoRoute = true;
    await open();
    expect(thumbs().map((el) => el.querySelector('.rv-auto')?.getAttribute('title'))).toEqual(['Rutes automatisk', 'Rutes automatisk']);
    expect(thumbs()[0].querySelector('.rv-auto svg')).not.toBeNull();
    /** @type {HTMLButtonElement} */ (btn('.rv-manual')).click();
    await settle();
    expect(rv().querySelectorAll('.rv-auto')).toHaveLength(0);
  });
});

describe('review fixes for the new workflow (2026-12-21)', () => {
  const go = () => /** @type {HTMLElement} */ (q('.rv-go'));
  const names = () => [...go().querySelectorAll('button')].map((b) => b.className.replace('pop-btn ', ''));
  /** Select leg K1 of pattern A on the map, then add a waypoint to it. */
  async function addWaypoint() {
    thumbs()[0].click();
    await settle();
    drawn.linkClick.at(-1)?.(K1, [10.005, 59]);
    await settle();
    drawn.linkClick.at(-1)?.(K1, [10.005, 59.001]);
    await settle();
  }

  it('a failed automatic update still writes what it had kept before it failed, and says why', async () => {
    app.settings.autoRoute = true;
    session.updateAll = vi.fn(async () => { await session.route('A'); await session.accept('A'); throw new Error('boom'); });
    await open();
    expect(JSON.parse(/** @type {string} */ (await readText(fs, 'data/links/50.json'))).links[K1]).toBeTruthy();
    expect(q('.rv-error')?.textContent).toContain('boom');
  });

  it('an automatic update that only stamped a new accept time writes nothing', async () => {
    const f = /** @type {any} */ (session.file());
    f.patterns = { A: { stops: ['s'], keys: [K1], trips: [], acceptedAt: '2026-01-01T00:00:00.000Z' } };
    app.settings.autoRoute = true;
    session.updateAll = vi.fn(async () => ({ ...f, patterns: { A: { ...f.patterns.A, acceptedAt: '2026-12-21T10:00:00.000Z' } } }));
    await open();
    expect(session.updateAll).toHaveBeenCalled();
    expect(await readText(fs, 'data/links/50.json')).toBeNull();
  });

  it('automatic mode: a waypoint on a leg with no route is not kept; the proposal is dropped and the page says why', async () => {
    app.settings.autoRoute = true;
    /** @type {any} */ (session).route = vi.fn(async (/** @type {string} */ id, /** @type {string} */ key) => { /** @type {any} */ (session.proposal(id)).legs.set(key, { status: 'No route' }); });
    await open();
    await addWaypoint();
    expect(session.accept).not.toHaveBeenCalled();
    expect(session.discard).toHaveBeenCalledWith('A');
    expect(session.pending()).toEqual([]);
    expect(q('.rv-error')?.textContent).toContain('Ingen rute');
    expect(await readText(fs, 'data/links/50.json')).toBeNull();
  });

  it('automatic mode: routing the waypoint throws; nothing is left pending and the page says why', async () => {
    app.settings.autoRoute = true;
    session.route = vi.fn(async () => { throw new Error('routing-offline'); });
    await open();
    await addWaypoint();
    expect(session.discard).toHaveBeenCalledWith('A');
    expect(session.pending()).toEqual([]);
    expect(q('.rv-error')).not.toBeNull();
    expect(go().querySelector('.rv-manual')).not.toBeNull();
    expect(await readText(fs, 'data/links/50.json')).toBeNull();
  });

  // New map data is published now and then, and Routing keeps the map data of the build it opened on (review 58, 2027-01-02). The two errors that
  // a new build can give must say what to do, since trying again does not help: close Routing and open it again.
  for (const [code, name] of [['routing-bad-tile', 'a tile that is damaged or has changed'], ['routing-offline', 'a tile that is not there any more'], ['routing-new-map', 'new map data published while it was open']]) {
    it(`automatic mode: ${name} (${code}) tells the user to close Routing and open it again`, async () => {
      app.settings.autoRoute = true;
      session.route = vi.fn(async () => { throw new Error(code); });
      await open();
      await addWaypoint();
      expect(q('.rv-error')?.textContent).toContain('åpne den på nytt');
    });
  }

  it('review 58 F-11: a crashed routing worker says so and what to do (it said "Working …" for ever)', async () => {
    app.settings.autoRoute = true;
    session.route = vi.fn(async () => { throw new Error('routing-crashed'); });
    await open();
    await addWaypoint();
    expect(q('.rv-error')?.textContent).toContain('Last siden på nytt');
  });

  it('waypoints placed before Route (a proposal with no legs yet): the bar offers Route and Reject, and Reject drops them', async () => {
    await open();
    await addWaypoint();
    expect(session.pending()).toEqual(['A']);
    expect(names()).toEqual(['primary rv-route', 'rv-reject']);
    /** @type {HTMLButtonElement} */ (btn('.rv-reject')).click();
    await settle();
    expect(session.discard).toHaveBeenCalledWith('A');
    expect(session.pending()).toEqual([]);
    expect(names()).toEqual(['primary rv-route']);
    expect(await readText(fs, 'data/links/50.json')).toBeNull();
  });

  it('two changes queued behind each other keep the page busy until the last one is done', async () => {
    await open();
    await addWaypoint();
    /** @type {(() => void)[]} */
    const gates = [];
    session.setWaypoints = vi.fn(() => new Promise((r) => { gates.push(() => r(undefined)); }));
    const wp = drawn.markers.find((m) => m.draggable);
    wp.onDragEnd([10.006, 59.002]);
    wp.onDragEnd([10.007, 59.002]);
    await settle();
    expect(go().querySelector('.rv-busy')).not.toBeNull();
    gates[0]();
    await settle();
    expect(gates).toHaveLength(2); // the second change is running now
    expect(go().querySelector('.rv-busy')).not.toBeNull();
    expect(go().querySelectorAll('button')).toHaveLength(0);
    gates[1]();
    await settle();
    expect(go().querySelector('.rv-busy')).toBeNull();
  });

  it('the old header close button is gone too', async () => {
    await open();
    expect(btn('.rv-x')).toBeNull();
  });
});

describe('a routing that could not be saved (review F-16, backlog 153)', () => {
  /** The links file refuses to be written while `state.failing` is true. */
  const failWrites = () => {
    const state = { failing: true };
    const write = fs.writeBytes;
    fs.writeBytes = async (/** @type {string} */ p, /** @type {Uint8Array} */ b) => { if (state.failing && p.includes('data/links/')) throw new Error('disk full'); return write(p, b); };
    return state;
  };
  /** Route pattern A and keep it. */
  const keepA = async () => {
    thumbs()[0].click(); await settle();
    /** @type {HTMLButtonElement} */ (btn('.rv-route')).click(); await settle();
    /** @type {HTMLButtonElement} */ (btn('.rv-accept')).click(); await settle();
  };

  it('says so, asks before leaving, and Save again writes it', async () => {
    const w = failWrites();
    await open(); await keepA();
    expect(q('.rv-unsaved')?.textContent).toContain('ikke lagret');
    window.confirm = vi.fn(() => false);
    setTool(''); await settle();
    expect(window.confirm).toHaveBeenLastCalledWith('Rutingen ble ikke lagret. Gå ut uten å lagre den?');
    expect(activeTool()).toBe('route');
    w.failing = false;
    /** @type {HTMLButtonElement} */ (btn('.rv-resave')).click(); await settle();
    expect(q('.rv-unsaved')).toBeNull();
    expect(JSON.parse(await readText(fs, 'data/links/50.json')).links[K1].distanceM).toBe(1500);
    window.confirm = vi.fn(() => true);
    setTool(''); await settle();
    expect(window.confirm).not.toHaveBeenCalled();
  });
  it('a saved routing is not marked, and leaving asks nothing', async () => {
    await open(); await keepA();
    expect(q('.rv-unsaved')).toBeNull();
    setTool(''); await settle();
    expect(window.confirm).not.toHaveBeenCalled();
  });
  it('"yes" to leaving anyway leaves, and the next opening starts clean', async () => {
    failWrites();
    await open(); await keepA();
    setTool(''); await settle();
    expect(activeTool()).toBe('');
    await open();
    expect(q('.rv-unsaved')).toBeNull();
  });
});

describe('a stop far from its route (review 34, backlog 153)', () => {
  /** A saved link whose line starts `m` metres north of Quay 1. @param {number} m */
  const farLink = (m) => link(K13, { polyline: encodePolyline([[POS['NSR:Quay:1'][0], POS['NSR:Quay:1'][1] + m / 111195], POS['NSR:Quay:3']], 6) });

  it('20 to 100 m: a ring on the stop on the map, and the metres in the stop list', async () => {
    session.file().links[K13] = farLink(50);
    await open();
    thumbs()[1].click();
    await settle();
    expect(drawn.labels.map((s) => [s.n, s.far])).toEqual([[1, 'Stoppet ligger 50 m fra veien'], [2, undefined]]);
    const first = /** @type {HTMLElement} */ (rv().querySelector('.rv-st'));
    expect(first.classList.contains('rv-farstop')).toBe(true);
    expect(first.textContent).toContain('50 m');
    expect(rv().querySelectorAll('.rv-farstop')).toHaveLength(1);
  });

  it('under 20 m there is no ring', async () => {
    session.file().links[K13] = farLink(15);
    await open();
    thumbs()[1].click();
    await settle();
    expect(drawn.labels.every((s) => s.far === undefined)).toBe(true);
    expect(rv().querySelectorAll('.rv-farstop')).toHaveLength(0);
  });

  it('over 100 m the leg is not routed: the info says which stop and how far', async () => {
    session.file().links[K13] = farLink(150);
    const base = session.states;
    session.states = () => base().map((x) => (x.pattern.id === 'B' ? { ...x, state: 'red', legs: [{ key: K13, state: 'far', gap: 150 }] } : x));
    await open();
    thumbs()[1].click();
    await settle();
    expect(drawn.links.find((l) => l.key === K13)?.state).toBe('failed');
    expect(q('.rv-info')?.textContent).toContain('Stopp 1 ligger 150 m fra nærmeste vei');
    expect(q('.rv-check .rv-failed')).not.toBeNull();
  });
});

describe('a stop far from its route names what the line runs on (point 15 A, user 2026-12-25)', () => {
  const farLink = (/** @type {number} */ m) => link(K13, { polyline: encodePolyline([[POS['NSR:Quay:1'][0], POS['NSR:Quay:1'][1] + m / 111195], POS['NSR:Quay:3']], 6) });
  it('a boat line says farled, and the short text farleden', async () => {
    app.routeState.mode = 'water'; app.routeState.submode = 'localCarFerry';
    session.file().links[K13] = farLink(50);
    await open();
    thumbs()[1].click();
    await settle();
    expect(drawn.labels.map((s) => s.far)).toContain('Stoppet ligger 50 m fra farleden');
  });
  it('a train line says spor', async () => {
    app.routeState.mode = 'rail'; app.routeState.submode = 'regionalRail';
    session.file().links[K13] = farLink(150);
    const base = session.states;
    session.states = () => base().map((x) => (x.pattern.id === 'B' ? { ...x, state: 'red', legs: [{ key: K13, state: 'far', gap: 150 }] } : x));
    await open();
    thumbs()[1].click();
    await settle();
    expect(q('.rv-info')?.textContent).toContain('Stopp 1 ligger 150 m fra nærmeste spor, så det lages ingen rute. Entur avviser over 100 m. Feilen kan være i NSR (stoppets posisjon) eller i OpenStreetMap (sporet).');
  });
});

describe('leaving, and NSR answering late (review 58 F-9 F-15, review 35)', () => {
  it('F-9: closing the view takes its map down (each opening used to leave one behind)', async () => {
    drawn.destroys = 0;
    await open();
    press('Escape');
    await settle();
    expect(activeTool()).toBe('');
    expect(drawn.destroys).toBe(1);
  });

  it('F-15: reloading the page asks while a proposal is open, and not otherwise', async () => {
    await open();
    const ask = () => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; };
    expect(ask()).toBe(false);
    thumbs()[0].click(); await settle();
    /** @type {HTMLButtonElement} */ (btn('.rv-route')).click(); await settle();
    expect(session.pending()).toEqual(['A']);
    expect(ask()).toBe(true);
    /** @type {HTMLButtonElement} */ (btn('.rv-accept')).click(); await settle();
    expect(ask()).toBe(false);
  });

  it('35: patterns that waited for NSR are made again when its answers arrive, and only then', async () => {
    const baseStates = session.states;
    /** @type {any} */ (session).states = () => baseStates().map((st) => ({ ...st, state: 'red', legs: st.legs.map(() => ({ key: null, pair: null, state: 'unroutable' })) }));
    await open();
    await settle(); // (the project's own first answers may come in just after opening: a start again, as meant)
    const made = sessionsMade;
    // an answer arrives
    setQuayLookup(async (ids) => new Map(ids.map((id) => [id, { quayId: id, publicCode: 'A', stopPlaceId: 'NSR:StopPlace:1', stopPlaceName: id, mode: 'bus', lon: 10, lat: 59 }])));
    await loadQuays(['NSR:Quay:1'], { refresh: true });
    await settle();
    expect(sessionsMade).toBe(made + 1);
    // nothing waits for NSR now (the new session knows every stop): another answer does not start it again
    /** @type {any} */ (session).states = baseStates;
    await loadQuays(['NSR:Quay:2'], { refresh: true });
    await settle();
    expect(sessionsMade).toBe(made + 1);
  });

  it('35: a proposal in front of the user is not thrown away by an answer from NSR', async () => {
    const baseStates = session.states;
    /** @type {any} */ (session).states = () => baseStates().map((st) => ({ ...st, state: 'red', legs: st.legs.map(() => ({ key: null, pair: null, state: 'unroutable' })) }));
    await open();
    await settle();
    const made = sessionsMade;
    /** @type {any} */ (session).pending = () => ['A'];
    await loadQuays(['NSR:Quay:1'], { refresh: true });
    await settle();
    expect(sessionsMade).toBe(made);
  });
});

describe('closing or replacing the project with Routing open (click test 117, backlog 153)', () => {
  /** The links file refuses to be written while `state.failing` is true. */
  const failWrites = () => {
    const state = { failing: true };
    const write = fs.writeBytes;
    fs.writeBytes = async (/** @type {string} */ p, /** @type {Uint8Array} */ b) => { if (state.failing && p.includes('data/links/')) throw new Error('disk full'); return write(p, b); };
    return state;
  };
  const keepA = async () => {
    thumbs()[0].click(); await settle();
    /** @type {HTMLButtonElement} */ (btn('.rv-route')).click(); await settle();
    /** @type {HTMLButtonElement} */ (btn('.rv-accept')).click(); await settle();
  };
  /** Pattern A routed and not kept yet: Keep / Reject is showing. */
  const proposeA = async () => {
    thumbs()[0].click(); await settle();
    /** @type {HTMLButtonElement} */ (btn('.rv-route')).click(); await settle();
  };
  /** Nothing of the Routing view is left. */
  const gone = () => {
    expect(activeTool()).toBe('');
    expect(document.body.classList.contains('route-on')).toBe(false);
    expect(rv().children.length).toBe(0);
  };
  const QUESTION_UNSAVED = 'Rutingen ble ikke lagret. Gå ut uten å lagre den?';

  it('Close project with a routing that could not be saved asks as leaving Routing does; Cancel keeps it all and Save again still works', async () => {
    const w = failWrites();
    await open(); await keepA();
    window.confirm = vi.fn(() => false);
    await closeProject(); await settle();
    expect(window.confirm).toHaveBeenCalledTimes(1);
    expect(window.confirm).toHaveBeenLastCalledWith(QUESTION_UNSAVED);
    expect(app.meta).not.toBeNull(); expect(activeTool()).toBe('route'); expect(q('.rv-unsaved')).not.toBeNull();
    w.failing = false;
    /** @type {HTMLButtonElement} */ (btn('.rv-resave')).click(); await settle();
    expect(JSON.parse(await readText(fs, 'data/links/50.json')).links[K1].distanceM).toBe(1500);
  });
  it('yes closes the project, asks once, and no Routing is left on screen', async () => {
    failWrites();
    await open(); await keepA();
    await closeProject(); await settle();
    expect(window.confirm).toHaveBeenCalledTimes(1);
    expect(window.confirm).toHaveBeenLastCalledWith(QUESTION_UNSAVED);
    expect(app.meta).toBeNull(); gone();
    expect(session.close).toHaveBeenCalled();
  });
  it('an unsettled Keep / Reject asks too', async () => {
    await open(); await proposeA();
    expect(q('.rv-accept')).not.toBeNull();
    window.confirm = vi.fn(() => false);
    await closeProject(); await settle();
    expect(window.confirm).toHaveBeenLastCalledWith('Gå ut uten å beholde rutingen?');
    expect(app.meta).not.toBeNull(); expect(activeTool()).toBe('route'); expect(q('.rv-accept')).not.toBeNull();
    window.confirm = vi.fn(() => true);
    await closeProject(); await settle();
    expect(app.meta).toBeNull(); gone();
  });
  it('Routing with nothing to lose closes with the project and asks nothing', async () => {
    await open(); await keepA();
    window.confirm = vi.fn(() => { throw new Error('no question expected'); });
    await closeProject(); await settle();
    expect(app.meta).toBeNull(); gone();
  });
  it('Open project, a recent project, New project and Copy project ask too, and do nothing when refused', async () => {
    await open(); await proposeA();
    window.confirm = vi.fn(() => false);
    const picker = vi.fn(async () => { throw new DOMException('no', 'AbortError'); });
    /** @type {any} */ (window).showDirectoryPicker = picker;
    const handle = { name: 'Other', queryPermission: vi.fn(async () => 'granted'), requestPermission: vi.fn(), values: vi.fn() };
    try {
      await pickAndOpen(); await openRecent(handle); await openNewDialog(); await copyProject();
    } finally { delete /** @type {any} */ (window).showDirectoryPicker; }
    expect(window.confirm).toHaveBeenCalledTimes(4);
    expect(picker).not.toHaveBeenCalled(); expect(handle.queryPermission).not.toHaveBeenCalled();
    expect(/** @type {HTMLDialogElement} */ (document.getElementById('new-dlg')).open).toBe(false);
    expect(app.meta).not.toBeNull(); expect(activeTool()).toBe('route'); expect(q('.rv-accept')).not.toBeNull();
  });
  it('a project opened over the open one takes its Routing away (nothing of it stays on screen, its session is closed, nothing was written into the new project)', async () => {
    failWrites();
    await open(); await keepA();
    expect(q('.rv-unsaved')).not.toBeNull();
    const other = createMemoryFs();
    await createProject(other, { name: 'Other', codespace: 'OTH' });
    await openFs(other); /** @type {any} */ (document.getElementById('check-dlg')).close(); await settle();
    gone(); expect(session.close).toHaveBeenCalled();
    expect(app.fs).toBe(other);
    expect([...(await other.list('data/links'))]).toEqual([]);
  });
  it('Open project asks once, before the picker, not again after the folder is picked', async () => {
    await open(); await proposeA();
    window.confirm = vi.fn(() => true);
    const handle = { name: 'Other', queryPermission: vi.fn(async () => 'granted'), requestPermission: vi.fn(), values: vi.fn(() => ({ next: async () => ({ done: true }) })) };
    const picker = vi.fn(async () => handle);
    /** @type {any} */ (window).showDirectoryPicker = picker;
    try { await pickAndOpen(); await settle(); } finally { delete /** @type {any} */ (window).showDirectoryPicker; }
    expect(picker).toHaveBeenCalledTimes(1);
    expect(handle.queryPermission).toHaveBeenCalled(); // the folder was tried
    expect(window.confirm).toHaveBeenCalledTimes(1); // one question, asked before the picker
    expect(window.confirm).toHaveBeenLastCalledWith('Gå ut uten å beholde rutingen?');
  });
  it('an export does not ask about Routing (it leaves nothing, and what is not saved is not exported)', async () => {
    await open(); await proposeA();
    window.confirm = vi.fn(() => false);
    expect(await beforeLeave('export')).toBe(true);
    expect(window.confirm).not.toHaveBeenCalled();
  });
});

describe('Routing opened and closed again handles each click once (backlog 153, after the click tests of 36d0b48)', () => {
  /** The view opened and closed three times: its click listener is on the lasting #route-view element, so it must not pile up. */
  const reopened = async () => {
    for (let i = 0; i < 3; i++) { await open(); setTool(''); await settle(); }
    await open();
  };
  /** The links file refuses to be written while `state.failing` is true; `writes` counts the files that were written. */
  const countWrites = () => {
    const state = { failing: false, writes: 0 };
    const write = fs.writeBytes;
    fs.writeBytes = async (/** @type {string} */ p, /** @type {Uint8Array} */ b) => {
      if (p.includes('data/links/')) { if (state.failing) throw new Error('disk full'); state.writes++; }
      return write(p, b);
    };
    return state;
  };
  const click = async (/** @type {string} */ sel) => { /** @type {HTMLButtonElement} */ (btn(sel)).click(); await settle(); };

  it('Route and Keep each act once', async () => {
    await reopened();
    thumbs()[0].click(); await settle();
    await click('.rv-route');
    expect(session.route).toHaveBeenCalledTimes(1);
    const w = countWrites();
    await click('.rv-accept');
    expect(session.accept).toHaveBeenCalledTimes(1);
    expect(w.writes).toBe(1);
  });
  it('Reject acts once', async () => {
    await reopened();
    thumbs()[0].click(); await settle();
    await click('.rv-route');
    await click('.rv-reject');
    expect(session.discard).toHaveBeenCalledTimes(1);
  });
  it('Save again writes once', async () => {
    const w = countWrites();
    await reopened();
    thumbs()[0].click(); await settle();
    await click('.rv-route');
    w.failing = true;
    await click('.rv-accept');
    expect(q('.rv-unsaved')).not.toBeNull();
    w.failing = false; w.writes = 0;
    await click('.rv-resave');
    expect(w.writes).toBe(1);
  });
  it('Remove unused asks once and removes once', async () => {
    await reopened();
    window.confirm = vi.fn(() => true);
    await click('.rv-unused');
    expect(window.confirm).toHaveBeenCalledTimes(1);
    expect(session.removeUnused).toHaveBeenCalledTimes(1);
  });
  it('a table set button switches once and asks at most once', async () => {
    addTableSet(app.routeState, 'Retur', { reversed: false }); // a second table set on the open line
    await reopened();
    expect(rv().querySelectorAll('.rv-set').length).toBe(2);
    thumbs()[0].click(); await settle();
    await click('.rv-route'); // a proposal waits: leaving the table set asks
    const made = sessionsMade;
    window.confirm = vi.fn(() => true);
    /** @type {HTMLButtonElement} */ (rv().querySelector('.rv-set:not(.on)')).click(); await settle(); // the other table set
    expect(window.confirm).toHaveBeenCalledTimes(1);
    expect(session.close).toHaveBeenCalled();
    expect(sessionsMade).toBe(made + 1);
  });
});
