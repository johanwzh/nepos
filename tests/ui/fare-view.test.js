// @vitest-environment jsdom
// The fares view of the timetable editor and the Kr column (backlog 125).
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadAppMarkup, flush } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell } from '../../src/ui/shell.js';
import { initGrid, loadGrid, render } from '../../src/ui/grid.js';
import { initFootnoteEditor } from '../../src/ui/footnote-editor.js';
import { newRouteState } from '../../src/ui/route-state.js';
import { initFareView, toggleFareView, fareViewOn } from '../../src/ui/fare-view.js';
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
