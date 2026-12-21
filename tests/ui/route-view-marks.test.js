// @vitest-environment jsdom
// Turn marks and direction arrows on the Routing map (backlog 164): the view computes them from the selected pattern's legs
// and hands them to the map; they are recomputed only when the geometry changes; the Information box explains them.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { encodePolyline } from '../../src/routing/geometry.js';

/** What the view draws on the (mocked) map. */
const drawn = { links: /** @type {any[]} */ ([]), turns: /** @type {any[]} */ ([]), arrows: /** @type {any[]} */ ([]), turnCalls: 0, arrowCalls: 0 };
vi.mock('../../src/ui/map-view.js', () => ({
  createMapView: () => {
    const noop = () => {};
    const o = {
      setLinks: (/** @type {any[]} */ l) => { drawn.links = l; },
      setTurnMarks: (/** @type {any[]} */ m) => { drawn.turns = m; drawn.turnCalls++; },
      setArrows: (/** @type {any[]} */ a) => { drawn.arrows = a; drawn.arrowCalls++; },
      onLinkClick: noop,
      view: () => ({ lat: 0, lon: 0, zoom: 10, radiusKm: 1 }),
      getZoom: () => 10,
    };
    return new Proxy(o, { get: (t, k) => (k in t ? /** @type {any} */ (t)[k] : noop) });
  },
}));

const { loadAppMarkup, flush } = await import('./dom-setup.js');
const { app } = await import('../../src/ui/state.js');
const { initShell, refreshAll } = await import('../../src/ui/shell.js');
const { initNavigator } = await import('../../src/ui/navigator.js');
const { initProjectUi, openFs } = await import('../../src/ui/project-ui.js');
const { initGrid } = await import('../../src/ui/grid.js');
const { initFootnoteEditor } = await import('../../src/ui/footnote-editor.js');
const { initRouteEditor, selectRoute } = await import('../../src/ui/route-editor.js');
const { initPowerTools, activeTool, setTool } = await import('../../src/ui/power-tools.js');
const { initViewSwitch } = await import('../../src/ui/view-switch.js');
const { initTableSetTabs } = await import('../../src/ui/table-set-tabs.js');
const { initMapPanel } = await import('../../src/ui/map-panel.js');
const { initRouteView } = await import('../../src/ui/route-view.js');
const { setQuayLookup } = await import('../../src/ui/quays.js');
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
    newerMap: () => false,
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
  initRouteView({ createSession: (/** @type {any} */ ctx) => { sessionCtx = ctx; return /** @type {any} */ (session); } });
  setTool('');
  drawn.links = []; drawn.turns = []; drawn.arrows = []; drawn.turnCalls = 0; drawn.arrowCalls = 0;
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

/** Pattern A's second leg runs 170 m up a side road and back, then on to the last stop: the route turns back on itself. */
const SIDE_ROAD = [[10.01, 59], [10.01, 59.0015], [10.01, 59], [10.02, 59]];

describe('turn marks and arrows on the Routing map (backlog 164)', () => {
  beforeEach(() => {
    session.file().links[K1] = link(K1);
    session.file().links[K2] = link(K2, { polyline: encodePolyline(/** @type {any} */ (SIDE_ROAD), 6) });
  });

  it('nothing is drawn until a pattern is selected', async () => {
    await open();
    expect(drawn.turns).toEqual([]);
    expect(drawn.arrows).toEqual([]);
  });

  it('a route that goes up a side road and back has one red mark at its end; arrows come along the whole route', async () => {
    await open();
    thumbs()[0].click();
    await settle();
    expect(drawn.turns.map((m) => [m.kind, m.side])).toEqual([['uturn', expect.any(Number)]]);
    expect(Math.abs(drawn.turns[0].coords.length)).toBeGreaterThan(2);
    expect(drawn.arrows.length).toBeGreaterThan(0);
    for (const a of drawn.arrows) {
      expect(a.z).toBeGreaterThanOrEqual(10);
      expect(a.z).toBeLessThanOrEqual(18);
      expect(a.at).toHaveLength(2);
      expect(typeof a.bearing).toBe('number');
    }
  });

  it('a straight pattern has arrows and no marks; the other pattern does not draw the first one\'s', async () => {
    await open();
    thumbs()[1].click();
    await settle();
    expect(drawn.turns).toEqual([]);
    expect(drawn.arrows.length).toBeGreaterThan(0);
    // east-bound: B runs from stop 1 (10, 59) to stop 3 (10.02, 59)
    for (const a of drawn.arrows) expect(a.bearing).toBeCloseTo(90, 0);
  });

  it('a redraw with the same geometry hands the map the same arrays; other geometry gives new ones', async () => {
    await open();
    thumbs()[0].click();
    await settle();
    const turns = drawn.turns, arrows = drawn.arrows;
    const calls = drawn.turnCalls;
    sessionCtx.onProgress(1, 2); // any redraw
    await settle();
    expect(drawn.turnCalls).toBe(calls); // the same arrays are not handed to the map again
    expect(drawn.turns).toBe(turns);
    expect(drawn.arrows).toBe(arrows);
    thumbs()[1].click();
    await settle();
    expect(drawn.arrows).not.toBe(arrows);
  });

  it('a proposal that changes the route changes the marks', async () => {
    await open();
    thumbs()[0].click();
    await settle();
    expect(drawn.turns).toHaveLength(1);
    /** @type {HTMLButtonElement} */ (btn('.rv-route')).click(); // the fake session proposes straight legs
    await settle();
    expect(drawn.turns).toEqual([]);
  });

  it('Information explains the arrow and the two marks', async () => {
    await open();
    const text = q('.rv-legend')?.textContent ?? '';
    expect(text).toContain('Kjøreretning');
    expect(text).toContain('Går tilbake over seg selv (ofte feil stopp)');
    expect(text).toContain('Krapp sving');
    for (const cls of ['.rv-lg-arrow', '.rv-lg-back', '.rv-lg-sharp']) expect(q(cls), cls).not.toBeNull();
  });
});
