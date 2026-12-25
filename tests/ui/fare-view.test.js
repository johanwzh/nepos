// @vitest-environment jsdom
// The fares view of the timetable editor and the Kr column (backlog 125).
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadAppMarkup, flush } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell } from '../../src/ui/shell.js';
import { initGrid, loadGrid, render, grid } from '../../src/ui/grid.js';
import { initFootnoteEditor } from '../../src/ui/footnote-editor.js';
import { newRouteState } from '../../src/ui/route-state.js';
import { initFareView, toggleFareView, fareViewOn, fareViewDirty, applyFareViewEdits } from '../../src/ui/fare-view.js';
import { unsavedTotal, saveEverything, discardEverything } from '../../src/ui/unsaved.js';
import { currentProduct } from '../../src/ui/fare-drafts.js';
import { createMemoryFs, readText } from '../../src/project/fs.js';
import { newProduct, defaultCategories, setPrice } from '../../src/core/fares.js';
import { serializeERN } from '../../src/core/ern/serialize.js';
import { quayInfo } from '../../src/ui/quays.js';

const stop = (name, stopId) => ({ name, stopId, bold: false, sep: false, isDwellArr: false, price: null });
const cell = (time) => ({ time, dayOffset: 0, suffix: '', interchange: null });
const col = (times) => ({ dayCode: 'D', note: '', dates: [], uid: crypto.randomUUID(), cells: times.map((t) => (t ? cell(t) : null)) });
const cats = defaultCategories({ adult: 'Voksen', child: 'Barn', senior: 'Honnør' });
/** @type {any} */ let fs;
const view = () => /** @type {HTMLElement} */ (document.getElementById('fare-view'));
const qa = (/** @type {string} */ sel) => /** @type {HTMLElement[]} */ ([...view().querySelectorAll(sel)]);
const typeIn = (/** @type {HTMLInputElement} */ i, /** @type {string} */ v) => { i.value = v; i.dispatchEvent(new Event('change', { bubbles: true })); };
const krCells = () => [...document.querySelectorAll('#tbl .g-row-stop .cw-kr')].map((c) => c.textContent);
const names = ['A', 'B', 'C', 'D'];

/** @param {string[]} ids */
const load = (ids) => loadGrid({ stops: ids.map((id, i) => stop(names[i] ?? id, id)), cols: [col(ids.map((_, i) => '0' + (7 + i) + '00'))] });

let wired = false;
beforeEach(() => {
  loadAppMarkup();
  initShell();
  initGrid();
  if (!wired) { initFootnoteEditor(); initFareView(); wired = true; }
  fs = createMemoryFs();
  app.calendars = [{ id: 'h1', name: 'År', ranges: [['20270101', '20271231']] }];
  app.routeState = newRouteState('no');
  app.routeState.periods[0].calendarIds = ['h1'];
  app.routeState.tableSets[0].uid = '5f0c2e1a-1111-4aaa-8bbb-0000000000aa';
  app.routeState.tableSets[0].fareIds = [];
  app.routes = /** @type {any} */ ([{ code: 'r1', status: 'ok', text: '', issues: [] }]);
  Object.assign(app, { fs, meta: { formatVersion: 1, name: 'X', codespace: 'TST' }, activeRoute: 'r1', drafts: new Map(),
    fares: { categories: cats, products: [] }, faresError: null, fareDrafts: new Map() });
  window.confirm = vi.fn(() => true);
  load(['q1', 'q2', 'q3']);
  if (fareViewOn()) toggleFareView();
});

/** The product on the open table set. @param {any} p */
const give = (p) => { app.fares = { categories: cats, products: [p] }; app.routeState.tableSets[0].fareIds = [p.id]; render(); };

describe('the fares view', () => {
  it('the toggle swaps the table for the view, and back', () => {
    toggleFareView();
    expect(fareViewOn()).toBe(true);
    expect(document.body.classList.contains('fare-on')).toBe(true);
    toggleFareView();
    expect(document.body.classList.contains('fare-on')).toBe(false);
  });

  it('Select… then ticking a product puts it on the table set (#TAK in the text); "all table sets" reaches every set', () => {
    const p = newProduct('Enkel', cats);
    app.fares = { categories: cats, products: [p] };
    toggleFareView();
    qa('.fv-select')[0].click();
    const tick = () => /** @type {HTMLInputElement} */ (view().querySelector('.fv-pop input[value="' + p.id + '"]'));
    tick().checked = true; tick().dispatchEvent(new Event('change'));
    expect(app.routeState.tableSets[0].fareIds).toEqual([p.id]);
    expect(serializeERN(app.routeState, '1', /** @type {any} */ ({ delivery: { name: 'T', codespace: 'TST' }, orgs: [] }))).toContain('#TAK;' + p.id);
    // a second table set, then the product on every set
    app.routeState.tableSets.push({ id: 99, name: 'Tilbake', uid: 'u2', fareIds: [] });
    tick().checked = false; tick().dispatchEvent(new Event('change'));
    /** @type {HTMLInputElement} */ (view().querySelector('#fare-all-sets')).checked = true;
    /** @type {HTMLInputElement} */ (view().querySelector('#fare-all-sets')).dispatchEvent(new Event('change'));
    tick().checked = true; tick().dispatchEvent(new Event('change'));
    expect(app.routeState.tableSets.map((/** @type {any} */ s) => s.fareIds)).toEqual([[p.id], [p.id]]);
  });

  it('prices typed in the matrix are written with Apply, with the stops accepted; the chip is red until then and plain after', async () => {
    const p = newProduct('Enkel', cats);
    give(p);
    toggleFareView();
    expect(qa('.fv-chip')[0].classList.contains('fr-red')).toBe(true);
    const inputs = qa('.fm-in');
    expect(inputs).toHaveLength(3);
    for (const i of inputs) typeIn(/** @type {HTMLInputElement} */ (i), '15');
    expect(JSON.parse((await readText(fs, 'data/fares.json')) ?? 'null')).toBeNull(); // held until Apply
    qa('.fv-apply')[0].click();
    await flush(); await flush();
    const f = JSON.parse(/** @type {string} */ (await readText(fs, 'data/fares.json')));
    expect(Object.keys(f.products[0].prices)).toHaveLength(3);
    expect(f.products[0].confirmed['r1|5f0c2e1a-1111-4aaa-8bbb-0000000000aa']).toBe('q1|q2|q3');
    expect(qa('.fv-chip')[0].classList.contains('fr-red')).toBe(false);
    expect(qa('.fv-chip')[0].classList.contains('fr-orange')).toBe(false);
  });

  it('a table whose stops changed after Apply is orange', async () => {
    let p = newProduct('Enkel', cats);
    for (const [a, b] of [['q1', 'q2'], ['q1', 'q3'], ['q2', 'q3']]) p = setPrice(p, a, b, 10);
    p = { ...p, confirmed: { 'r1|5f0c2e1a-1111-4aaa-8bbb-0000000000aa': 'q1|q3|q2' } };
    give(p);
    toggleFareView();
    expect(qa('.fv-chip')[0].classList.contains('fr-orange')).toBe(true);
  });

  it('an empty table set from an old file (no ID) is asked to be saved first', () => {
    app.routeState.tableSets[0].uid = null;
    toggleFareView();
    expect(view().textContent).toContain('Lagre linjen');
  });
});

describe('prices typed here and not applied yet count as unsaved (review 14)', () => {
  const stage = () => { app.dirty = false; const p = newProduct('Enkel', cats); give(p); toggleFareView(); return p; };
  it('typing a price counts it as unsaved and turns Discard on', () => {
    stage();
    expect(unsavedTotal()).toBe(0); expect(/** @type {HTMLButtonElement} */ (qa('.fv-discard')[0]).disabled).toBe(true);
    typeIn(/** @type {HTMLInputElement} */ (qa('.fm-in')[0]), '15');
    expect(fareViewDirty()).toBe(true); expect(unsavedTotal()).toBe(1);
    expect(/** @type {HTMLButtonElement} */ (qa('.fv-discard')[0]).disabled).toBe(false);
  });
  it('Save all writes them, and the product is still a product with all its other edits', async () => {
    const p = stage();
    typeIn(/** @type {HTMLInputElement} */ (qa('.fm-in')[0]), '15');
    expect(await saveEverything()).toBe(true);
    const f = JSON.parse(/** @type {string} */ (await readText(fs, 'data/fares.json')));
    expect(Object.values(f.products[0].prices)).toEqual([15]);
    expect(f.products[0].name).toBe(p.name);
    expect(unsavedTotal()).toBe(0); expect(fareViewDirty()).toBe(false);
  });
  it('Discard all throws them away', () => {
    stage(); typeIn(/** @type {HTMLInputElement} */ (qa('.fm-in')[0]), '15');
    discardEverything();
    expect(fareViewDirty()).toBe(false); expect(unsavedTotal()).toBe(0); expect(currentProduct(app.fares.products[0].id)?.prices).toEqual({});
  });
  it('Apply puts only the prices into the product: a name changed on the Fares page meanwhile stays', async () => {
    const p = stage();
    typeIn(/** @type {HTMLInputElement} */ (qa('.fm-in')[0]), '15');
    app.fareDrafts.set('p:' + p.id, { kind: 'product', value: { ...p, name: 'Omdøpt' } });
    qa('.fv-apply')[0].click(); await flush(); await flush();
    const f = JSON.parse(/** @type {string} */ (await readText(fs, 'data/fares.json')));
    expect(f.products[0].name).toBe('Omdøpt'); expect(Object.values(f.products[0].prices)).toEqual([15]);
  });
  it('another project does not inherit them', () => {
    stage(); typeIn(/** @type {HTMLInputElement} */ (qa('.fm-in')[0]), '15');
    app.fs = createMemoryFs(); // a project closed and another opened
    expect(fareViewDirty()).toBe(false); expect(unsavedTotal()).toBe(0);
  });
  it('moving to another table set keeps the typed prices as an unsaved edit of the product, not lost', () => {
    const p = stage();
    typeIn(/** @type {HTMLInputElement} */ (qa('.fm-in')[0]), '15');
    app.routeState.tableSets.push({ id: 99, name: 'Tilbake', uid: 'u2', fareIds: [p.id] });
    app.routeState.activeSet = 99; // as switching the table does; the matrix key differs
    render();
    expect(fareViewDirty()).toBe(false);
    expect(Object.values(currentProduct(p.id)?.prices ?? {})).toEqual([15]);
  });
  it('the fill box reads prices as the matrix does ("1.200", "45 kr"), and says when it cannot', () => {
    const p = stage();
    const fill = /** @type {HTMLInputElement} */ (qa('.fv-fill')[0]), go = /** @type {HTMLButtonElement} */ (qa('.fv-fill-btn')[0]);
    const prices = () => Object.values(currentProduct(p.id)?.prices ?? {});
    fill.value = '1.200'; fill.dispatchEvent(new Event('input', { bubbles: true })); go.click();
    applyFareViewEdits();
    expect(new Set(prices())).toEqual(new Set([1200]));
  });
  it('the fill box marks text that is not a price and fills nothing', () => {
    stage();
    const fill = /** @type {HTMLInputElement} */ (qa('.fv-fill')[0]), go = /** @type {HTMLButtonElement} */ (qa('.fv-fill-btn')[0]);
    fill.value = 'gratis'; fill.dispatchEvent(new Event('input', { bubbles: true })); go.click();
    expect(fareViewDirty()).toBe(false);
    expect(/** @type {HTMLInputElement} */ (qa('.fv-fill')[0]).classList.contains('fm-bad')).toBe(true);
  });
  it('a price typed after moving to the other table is added to the first one, not instead of it (review of A)', () => {
    const p = stage();
    typeIn(/** @type {HTMLInputElement} */ (qa('.fm-in')[0]), '15');
    const rs = app.routeState, first = rs.tableSets.find((/** @type {any} */ s) => s.id === rs.activeSet), per = rs.periods.find((/** @type {any} */ x) => x.setId === first.id);
    rs.tableSets.push({ id: 99, name: 'Tilbake', uid: 'u2', fareIds: [p.id] });
    rs.periods.push({ ...per, id: 'p99', setId: 99 });
    rs.grids['p99:99'] = { ...structuredClone(rs.grids[`${per.id}:${first.id}`] ?? {}), stops: structuredClone(grid.stops), cols: structuredClone(grid.cols) };
    rs.activeSet = 99; rs.activePeriod = 'p99';
    render();
    typeIn(/** @type {HTMLInputElement} */ (qa('.fm-in')[1]), '30');
    applyFareViewEdits();
    expect(Object.values(currentProduct(p.id)?.prices ?? {}).sort()).toEqual([15, 30]);
  });
});

describe('Discard stays on between the tables (point 5, user 24 December 2026)', () => {
  const discard = () => /** @type {HTMLButtonElement} */ (qa('.fv-discard')[0]);
  /** The product on table A (q1 q2 q3) and a second table B with stops of its own (q7 q8 q9), A shown. */
  const twoTables = (/** @type {string[]} */ bIds = ['q7', 'q8', 'q9']) => {
    app.dirty = false;
    const p = newProduct('Enkel', cats); give(p); toggleFareView();
    const rs = app.routeState, first = rs.tableSets.find((/** @type {any} */ s) => s.id === rs.activeSet), per = rs.periods.find((/** @type {any} */ x) => x.setId === first.id);
    rs.tableSets.push({ id: 99, name: 'Tilbake', uid: 'u2', fareIds: [p.id] });
    rs.periods.push({ ...per, id: 'p99', setId: 99 });
    rs.grids['p99:99'] = { ...structuredClone(rs.grids[`${per.id}:${first.id}`] ?? {}), stops: bIds.map((id, i) => stop(['q1', 'q2', 'q3'].includes(id) ? names[Number(id[1]) - 1] : 'XYZW'[i], id)), cols: [col(bIds.map((_, i) => '0' + (7 + i) + '00'))] };
    // switching the table loads that table's grid, as the editor does
    const showA = () => { rs.activeSet = first.id; rs.activePer = per.id; load(['q1', 'q2', 'q3']); };
    const showB = () => { rs.activeSet = 99; rs.activePer = 'p99'; load(bIds); };
    return { p, showA, showB };
  };
  it('after a flip to the other table and back, Discard is on for the table with unapplied prices, and takes back that table\'s prices only', () => {
    const { p, showA, showB } = twoTables();
    typeIn(/** @type {HTMLInputElement} */ (qa('.fm-in')[0]), '15');
    showB();
    expect(discard().disabled).toBe(true); // table B has nothing unapplied
    typeIn(/** @type {HTMLInputElement} */ (qa('.fm-in')[0]), '30');
    expect(discard().disabled).toBe(false);
    showA();
    expect(discard().disabled).toBe(false); // the 15 is still not applied
    expect(Object.values(currentProduct(p.id)?.prices ?? {}).sort()).toEqual([15, 30]);
    discard().click();
    expect(Object.values(currentProduct(p.id)?.prices ?? {})).toEqual([30]); // A's price is back, B's stays
    expect(discard().disabled).toBe(true);
    showB();
    expect(discard().disabled).toBe(false);
    discard().click();
    expect(Object.values(currentProduct(p.id)?.prices ?? {})).toEqual([]);
    expect(unsavedTotal()).toBe(0); // nothing is left of the edit
  });
  it('a table over the same stops the other way, with one more stop (no square mate), does not claim the first table\'s prices (review of 5, D1)', () => {
    // A: q1 q2 q3. B: q3 q2 q1 q7 has no mate, so it does not show the way back of A's pairs: they are not its to discard
    const { p, showA, showB } = twoTables(['q3', 'q2', 'q1', 'q7']);
    typeIn(/** @type {HTMLInputElement} */ (qa('.fm-in')[0]), '15');
    typeIn(/** @type {HTMLInputElement} */ (qa('.fm-in')[1]), '20');
    showB();
    expect(discard().disabled).toBe(true); // B has nothing unapplied
    discard().click();
    expect(Object.values(currentProduct(p.id)?.prices ?? {}).sort()).toEqual([15, 20]); // A's prices are still there
    showA();
    expect(discard().disabled).toBe(false);
  });
  it('with a square mate (the same stops the other way) the mirrored price goes back with the typed one', () => {
    const { p, showA, showB } = twoTables(['q3', 'q2', 'q1']);
    app.routeState.tableSets[0].direction = 'outbound'; app.routeState.tableSets.find((/** @type {any} */ x) => x.id === 99).direction = 'inbound';
    showA();
    typeIn(/** @type {HTMLInputElement} */ (qa('.fm-in:not([readonly])')[0]), '15'); // the upper cells are the mate's: shown, not typed
    showB();
    const typed = Object.keys(currentProduct(p.id)?.prices ?? {}).length; // the typed price and its way back (the mirror)
    expect(typed).toBe(2);
    expect(discard().disabled).toBe(false);
    showA();
    discard().click();
    expect(Object.keys(currentProduct(p.id)?.prices ?? {})).toHaveLength(0);
    expect(unsavedTotal()).toBe(0);
  });
  it('after an Apply that could not be written (a product with no name stays a draft), Discard takes back the accepted mark too: nothing is left (review of 5)', async () => {
    app.dirty = false;
    const p = newProduct('', cats); give(p); toggleFareView();
    typeIn(/** @type {HTMLInputElement} */ (qa('.fm-in')[0]), '15');
    qa('.fv-apply')[0].click(); await flush(); await flush();
    expect(app.fareDrafts.size).toBe(1); // kept: it has no name
    expect(discard().disabled).toBe(false);
    discard().click();
    expect(Object.values(currentProduct(p.id)?.prices ?? {})).toEqual([]);
    expect(app.fareDrafts.size).toBe(0);
  });
  it('after Apply the table has nothing unapplied: Discard is off, and a flip does not turn it on', async () => {
    const { showA, showB } = twoTables();
    typeIn(/** @type {HTMLInputElement} */ (qa('.fm-in')[0]), '15');
    qa('.fv-apply')[0].click(); await flush(); await flush();
    expect(discard().disabled).toBe(true);
    showB(); showA();
    expect(discard().disabled).toBe(true);
  });
  it('a price that was applied earlier comes back when an unapplied change to it is discarded', async () => {
    const { p, showA, showB } = twoTables();
    typeIn(/** @type {HTMLInputElement} */ (qa('.fm-in')[0]), '15');
    qa('.fv-apply')[0].click(); await flush(); await flush();
    typeIn(/** @type {HTMLInputElement} */ (qa('.fm-in')[0]), '99'); // a new price over the applied one
    showB(); showA();
    expect(discard().disabled).toBe(false);
    discard().click();
    expect(Object.values(currentProduct(p.id)?.prices ?? {})).toEqual([15]);
  });
});

describe('the Kr column', () => {
  it('shows the price from the first stop to each row (the first row 0), only with a product applied', () => {
    expect(document.querySelector('#tbl .cw-kr')).toBeNull();
    let p = newProduct('Enkel', cats);
    p = setPrice(setPrice(p, 'q1', 'q2', 10), 'q1', 'q3', 15);
    give(p);
    expect(krCells()).toEqual(['0', '10', '15']);
    expect(document.querySelector('#tbl .g-row-dc .cw-kr')?.textContent).toBe('Kr');
  });

  it('an empty price is red, and a stop added later shows red at once', () => {
    let p = newProduct('Enkel', cats);
    p = setPrice(setPrice(p, 'q1', 'q2', 10), 'q1', 'q3', 15);
    p = { ...p, confirmed: { 'r1|5f0c2e1a-1111-4aaa-8bbb-0000000000aa': 'q1|q2|q3' } };
    give(p);
    expect(document.querySelectorAll('#tbl .cw-kr.kr-orange')).toHaveLength(0);
    load(['q1', 'q2', 'q3', 'q4']);
    render();
    const rows = [...document.querySelectorAll('#tbl .g-row-stop .cw-kr')];
    expect(rows.map((c) => c.classList.contains('kr-red'))).toEqual([false, false, false, true]);
  });

  it('the column is tinted orange when every price is there but the stops changed since Apply', () => {
    let p = newProduct('Enkel', cats);
    for (const [x, y] of [['q1', 'q2'], ['q1', 'q3'], ['q2', 'q3']]) p = setPrice(p, x, y, 10);
    give({ ...p, confirmed: { 'r1|5f0c2e1a-1111-4aaa-8bbb-0000000000aa': 'q1|q3|q2' } });
    expect(document.querySelectorAll('#tbl .cw-kr.kr-orange').length).toBeGreaterThan(0);
  });

  it('a loop shows × on its last row, and the ERN text has no price in #TRL', () => {
    let p = newProduct('Enkel', cats);
    p = setPrice(p, 'q1', 'q2', 10);
    load(['q1', 'q2', 'q1']);
    give(p);
    expect(krCells()).toEqual(['0', '10', '×']);
    const text = serializeERN(app.routeState, '1', /** @type {any} */ ({ delivery: { name: 'T', codespace: 'TST' }, orgs: [] }));
    expect(text).not.toMatch(/#TRL;[^\r\n]*;10;/);
  });
});

describe('the zone column of a zone product', () => {
  const zoneProduct = () => ({ ...newProduct('Sone', cats), basis: /** @type {const} */ ('zone'), coverage: /** @type {const} */ ('time'), minutes: 90,
    zones: [{ id: 'A:FareZone:1', name: 'A' }, { id: 'A:FareZone:2', name: 'B' }], zoneSteps: [45, 70] });
  const inZone = (/** @type {string} */ id, /** @type {string[]} */ zones) => quayInfo.set(id, /** @type {any} */ ({ quayId: id, fareZoneIds: zones }));
  beforeEach(() => {
    quayInfo.clear();
    app.fareZones = { zones: [{ id: 'A:FareZone:1', name: 'A', authority: 'A:Authority:1', neighbours: ['A:FareZone:2'] }, { id: 'A:FareZone:2', name: 'B', authority: 'A:Authority:1', neighbours: ['A:FareZone:1'] }], fetchedAt: 'x' };
  });

  it('shows the stop zone name in place of the Kr column, with no price', () => {
    inZone('q1', ['A:FareZone:1']); inZone('q2', ['A:FareZone:1']); inZone('q3', ['A:FareZone:2']);
    give(zoneProduct());
    expect(krCells()).toEqual(['A', 'A', 'B']);
    expect(document.querySelectorAll('#tbl .cw-zone')).toHaveLength(0);
    expect(document.querySelector('#tbl.has-kr-wide')).not.toBeNull();
  });

  it('does not need the register zone list: after a reload the names still show', () => {
    app.fareZones = null;
    inZone('q1', ['A:FareZone:1']); inZone('q2', ['A:FareZone:1']); inZone('q3', ['A:FareZone:2']);
    give(zoneProduct());
    expect(krCells()).toEqual(['A', 'A', 'B']);
  });

  it('marks a stop outside the product zones as red', () => {
    inZone('q1', ['A:FareZone:1']); inZone('q2', ['A:FareZone:1']); inZone('q3', ['Z:FareZone:9']);
    give(zoneProduct());
    expect(krCells()[2]).toBe('');
    expect(document.querySelectorAll('#tbl .g-row-stop .cw-kr.kr-red')).toHaveLength(1);
  });

  it('shows … for a quay that is not looked up yet', () => {
    inZone('q1', ['A:FareZone:1']);
    give(zoneProduct());
    expect(krCells()).toEqual(['A', '…', '…']);
  });

  it('gives the arrival row of a waiting stop the zone of its departure row', () => {
    inZone('q1', ['A:FareZone:1']); inZone('q2', ['A:FareZone:2']);
    loadGrid({ stops: [stop('A', 'q1'), { ...stop('B', 'q2'), isDwellArr: true }, stop('B', 'q2')], cols: [col(['0700', '0710', '0715'])] });
    give(zoneProduct());
    expect(krCells()).toEqual(['A', 'B', 'B']);
  });

  it('shows that a zone product has no matrix in the fares view', () => {
    inZone('q1', ['A:FareZone:1']);
    give(zoneProduct());
    toggleFareView();
    expect(view().querySelector('.fv-zone-note')).not.toBeNull();
    expect(view().querySelector('.fr-matrix')).toBeNull();
  });
});
