// @vitest-environment jsdom
// Takster (backlog 125): the fare product editor, rider categories, drafts and the linked matrices.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadAppMarkup, flush } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell, setPage, refreshAll } from '../../src/ui/shell.js';
import { initFaresPage } from '../../src/ui/fares-page.js';
import { createMemoryFs, readText } from '../../src/project/fs.js';
import { parseERN } from '../../src/core/ern/parse.js';
import { newProduct, defaultCategories, setPrice, signature } from '../../src/core/fares.js';
import { writeRoute } from '../../src/project/routes.js';
import { miniErn } from '../fixtures/mini-line.js';
import { quayInfo } from '../../src/ui/quays.js';

/** @type {any} */ let fs;
const page = () => /** @type {HTMLElement} */ (document.getElementById('fares-body'));
const q = (/** @type {string} */ sel) => /** @type {HTMLElement} */ (page().querySelector(sel));
const qa = (/** @type {string} */ sel) => /** @type {HTMLElement[]} */ ([...page().querySelectorAll(sel)]);
const saved = async () => JSON.parse((await readText(fs, 'data/fares.json')) ?? 'null');
const typeIn = (/** @type {HTMLInputElement} */ i, /** @type {string} */ v) => { i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); };
const cats = defaultCategories({ adult: 'Voksen', child: 'Barn', senior: 'Honnør' });

beforeEach(() => {
  loadAppMarkup();
  initShell(); initFaresPage();
  fs = createMemoryFs();
  Object.assign(app, { fs, meta: { formatVersion: 1, name: 'X', codespace: 'TST' }, calendars: [{ id: 'h1', name: 'Vinter', ranges: [['20260101', '20260630']] }],
    fares: { categories: [], products: [] }, faresError: null, fareDrafts: new Map(), fareSelected: null, routes: [], drafts: new Map(), activeRoute: null, routeState: null });
  window.confirm = vi.fn(() => true);
  window.alert = vi.fn();
  setPage('fares');
});

describe('Takster: a redraw keeps the view (review 53, E-21)', () => {
  it('an edit that redraws the page keeps the scroll of the editor, and the same product is not sent to the top', () => {
    q('#fare-new').click();
    const main = () => q('.fr-main');
    main().scrollTop = 120;
    qa('.fr-seg-btn').find((b) => b.dataset.value === 'time')?.click(); // redraws the page
    expect(main().scrollTop).toBe(120);
  });
  it('another product starts at the top', () => {
    q('#fare-new').click();
    q('.fr-main').scrollTop = 120;
    app.fareSelected = `c:${cats[0].id}`;
    app.fareDrafts.set(`c:${cats[0].id}`, { kind: 'category', value: cats[0] });
    refreshAll();
    expect(q('.fr-main').scrollTop).toBe(0);
  });
});

describe('Takster: the page', () => {
  it('seeds Adult, Child and Senior as unsaved categories, and offers a first product', () => {
    expect(qa('.ce-item').map((e) => e.textContent)).toEqual(['Voksen ●', 'Barn ●', 'Honnør ●']);
    expect(q('.fr-empty')).not.toBeNull();
  });

  it('a new product with a name is saved with the categories to data/fares.json', async () => {
    q('#fare-new').click();
    typeIn(/** @type {HTMLInputElement} */ (q('.fr-name')), 'Enkeltbillett');
    q('.ce-save').click();
    await flush(); await flush();
    const f = await saved();
    expect(f.products.map((/** @type {any} */ p) => p.name)).toEqual(['Enkeltbillett']);
    expect(f.categories.map((/** @type {any} */ c) => c.name)).toEqual(['Voksen', 'Barn', 'Honnør']);
    expect(f.products[0]).toMatchObject({ basis: 'pointToPoint', currency: 'NOK', baseCategoryId: f.categories[0].id });
  });

  it('distance is disabled; time-based shows minutes', () => {
    q('#fare-new').click();
    expect(qa('.fr-seg-btn').filter((b) => /** @type {HTMLButtonElement} */ (b).disabled).map((b) => b.dataset.value)).toEqual(['distance']);
    expect(q('.fr-minutes')).toBeNull();
    qa('.fr-seg-btn').find((b) => b.dataset.value === 'time')?.click();
    expect(q('.fr-minutes')).not.toBeNull();
  });

  it('a discount row with Child and Senior at 50 % is saved', async () => {
    q('#fare-new').click();
    typeIn(/** @type {HTMLInputElement} */ (q('.fr-name')), 'Enkel');
    q('.fr-add-discount').click();
    for (const type of ['child', 'senior']) {
      const sel = /** @type {HTMLSelectElement} */ (q('.fr-disc .fr-pick'));
      const c = [...app.fareDrafts.values()].find((d) => d.kind === 'category' && d.value.userType === type);
      sel.value = c?.value.id; sel.dispatchEvent(new Event('change'));
    }
    q('.ce-save').click();
    await flush(); await flush();
    const p = (await saved()).products[0];
    expect(p.discounts).toHaveLength(1);
    expect(p.discounts[0]).toMatchObject({ percent: 50 });
    expect(p.discounts[0].categoryIds).toHaveLength(2);
  });

  it('Discard drops the drafts of a new product', () => {
    q('#fare-new').click();
    expect([...app.fareDrafts.keys()].some((k) => k.startsWith('p:'))).toBe(true);
    q('.ce-discard').click();
    expect([...app.fareDrafts.keys()].some((k) => k.startsWith('p:'))).toBe(false);
  });

  it('a category used by a product cannot be deleted; an unused one can', async () => {
    const p = newProduct('Enkel', cats);
    app.fares = { categories: cats, products: [p] };
    refreshAll();
    qa('.ce-item').find((e) => e.textContent?.startsWith('Voksen'))?.click();
    q('.fr-del').click();
    expect(window.alert).toHaveBeenCalled();
    expect(app.fares.categories).toHaveLength(3);
    qa('.ce-item').find((e) => e.textContent?.startsWith('Honnør'))?.click();
    q('.fr-del').click();
    await flush(); await flush();
    expect(app.fares.categories.map((c) => c.name)).toEqual(['Voksen', 'Barn']);
  });
});

describe('Takster: the linked matrices', () => {
  const stopIds = ['NSR:Quay:1', 'NSR:Quay:2', 'NSR:Quay:3'];
  /** A line whose only table set carries the product. @param {any} product */
  async function withLine(product) {
    const text = miniErn().replace('#TRA;Fram\r\n', '#TRA;Fram\r\n#UID;5f0c2e1a-1111-4aaa-8bbb-0000000000aa\r\n#TAK;' + product.id + '\r\n');
    await writeRoute(fs, '1', text);
    app.routes = /** @type {any} */ ([{ code: '1', status: 'ok', text, issues: [], rs: parseERN(text) }]);
    app.fares = { categories: cats, products: [product] };
    app.fareSelected = 'p:' + product.id;
    refreshAll();
  }

  it('a product linked from #TAK shows its matrix; typing prices is saved with Save; the red goes', async () => {
    const p = newProduct('Enkel', cats);
    await withLine(p);
    expect(qa('.fr-table')).toHaveLength(1);
    expect(qa('.fm-in')).toHaveLength(3);
    expect(q('.fr-status').classList.contains('fr-red')).toBe(true);
    for (const input of qa('.fm-in')) typeIn(/** @type {HTMLInputElement} */ (input), '20');
    q('.ce-save').click();
    await flush(); await flush();
    expect(Object.keys((await saved()).products[0].prices).sort()).toEqual([stopIds[0] + '>' + stopIds[1], stopIds[0] + '>' + stopIds[2], stopIds[1] + '>' + stopIds[2]].sort());
  });

  it('a complete matrix that was never accepted is orange; Accept clears it', async () => {
    let p = newProduct('Enkel', cats);
    for (const [a, b] of [[0, 1], [0, 2], [1, 2]]) p = setPrice(p, stopIds[a], stopIds[b], 10);
    await withLine(p);
    expect(q('.fr-status').classList.contains('fr-orange')).toBe(true);
    q('.fr-accept').click();
    expect(q('.fr-status').classList.contains('fr-orange')).toBe(false);
    expect(Object.values(app.fareDrafts.get('p:' + p.id)?.value.confirmed)).toEqual([signature(stopIds.map((s) => ({ stopId: s, name: s })))]);
  });

  it('holding the eye shows the discounted prices', async () => {
    let p = { ...newProduct('Enkel', cats), discounts: [{ id: 'd1', categoryIds: [cats[1].id], percent: 50 }] };
    p = setPrice(p, stopIds[0], stopIds[1], 25);
    await withLine(p);
    expect(/** @type {HTMLInputElement} */ (qa('.fm-in')[0]).value).toBe('25');
    q('.fare-eye').dispatchEvent(new Event('pointerdown'));
    expect(/** @type {HTMLInputElement} */ (qa('.fm-in')[0]).value).toBe('13');
    q('.fare-eye').dispatchEvent(new Event('pointerup'));
    expect(/** @type {HTMLInputElement} */ (qa('.fm-in')[0]).value).toBe('25');
  });
});

describe('Takster: zone products', () => {
  const zone = (/** @type {string} */ id, /** @type {string} */ name, /** @type {string} */ authority) => ({ id, name, authority, neighbours: [] });
  const ZONES = [zone('A:FareZone:1', 'Alfa', 'A:Authority:A'), zone('A:FareZone:2', 'Beta', 'A:Authority:A'), zone('B:FareZone:3', 'Gamma', 'B:Authority:B')];
  const pickZone = () => qa('.fr-seg-btn').find((b) => b.dataset.value === 'zone')?.click();
  const newZone = () => { q('#fare-new').click(); typeIn(/** @type {HTMLInputElement} */ (q('.fr-name')), 'Sone'); pickZone(); };
  const tick = (/** @type {string} */ id) => { const cb = /** @type {HTMLInputElement} */ (q(`.fr-zone-list input[value="${id}"]`)); cb.checked = !cb.checked; cb.dispatchEvent(new Event('change', { bubbles: true })); };

  beforeEach(() => {
    quayInfo.clear();
    app.fareZones = { zones: ZONES, fetchedAt: '2026-11-17T10:00:00Z' };
    app.fareZonesStatus = 'ok';
    app.fareDrafts = new Map();
    setPage('edit'); setPage('fares');
  });

  it('zone is enabled and picking it makes the product 90 minutes', () => {
    newZone();
    expect(qa('.fr-seg-btn').filter((b) => /** @type {HTMLButtonElement} */ (b).disabled).map((b) => b.dataset.value)).toEqual(['distance']);
    expect(/** @type {HTMLInputElement} */ (q('.fr-minutes')).value).toBe('90');
    expect(q('.fr-zone-list')).not.toBeNull();
    expect(q('.fr-matrix')).toBeNull();
  });

  it('starts with the authority whose zones hold most of the project quays', () => {
    quayInfo.set('NSR:Quay:1', /** @type {any} */ ({ fareZoneIds: ['B:FareZone:3'] }));
    quayInfo.set('NSR:Quay:2', /** @type {any} */ ({ fareZoneIds: ['B:FareZone:3'] }));
    quayInfo.set('NSR:Quay:3', /** @type {any} */ ({ fareZoneIds: ['A:FareZone:1'] }));
    newZone();
    expect(/** @type {HTMLSelectElement} */ (q('.fr-zone-authority')).value).toBe('B:Authority:B');
    expect(qa('.fr-zone-list input[value]').map((i) => /** @type {HTMLInputElement} */ (i).value)).toEqual(['B:FareZone:3']);
  });

  it('saves ticked zones and steps to data/fares.json', async () => {
    newZone();
    expect(/** @type {HTMLSelectElement} */ (q('.fr-zone-authority')).value).toBe('A:Authority:A');
    tick('A:FareZone:1'); tick('A:FareZone:2');
    q('.fr-zone-add').click();
    typeIn(/** @type {HTMLInputElement} */ (q('.fr-step-price[data-step="1"]')), '45');
    q('.fr-zone-add').click();
    typeIn(/** @type {HTMLInputElement} */ (q('.fr-step-price[data-step="2"]')), '70,5');
    q('.ce-save').click();
    await flush(); await flush();
    const p = (await saved()).products[0];
    expect(p).toMatchObject({ basis: 'zone', coverage: 'time', minutes: 90, zoneAuthority: 'A:Authority:A', zoneSteps: [45, 70.5] });
    expect(p.zones).toEqual([{ id: 'A:FareZone:1', name: 'Alfa' }, { id: 'A:FareZone:2', name: 'Beta' }]);
  });

  it('asks before changing the authority and then clears the zones', () => {
    newZone();
    tick('A:FareZone:1');
    const sel = /** @type {HTMLSelectElement} */ (q('.fr-zone-authority'));
    window.confirm = vi.fn(() => false);
    sel.value = 'B:Authority:B'; sel.dispatchEvent(new Event('change'));
    expect(window.confirm).toHaveBeenCalled();
    expect([...app.fareDrafts.values()].find((d) => d.kind === 'product')?.value.zones).toHaveLength(1);
    window.confirm = vi.fn(() => true);
    sel.value = 'B:Authority:B'; sel.dispatchEvent(new Event('change'));
    const draft = [...app.fareDrafts.values()].find((d) => d.kind === 'product');
    expect(draft?.value).toMatchObject({ zoneAuthority: 'B:Authority:B', zones: [] });
  });

  it('shows an empty step as missing and the navigator dot as red', () => {
    newZone();
    tick('A:FareZone:1');
    q('.fr-zone-add').click();
    expect(q('.fr-step-price').classList.contains('fm-missing')).toBe(true);
    expect(q('.ce-item.active .fr-red')).not.toBeNull();
    typeIn(/** @type {HTMLInputElement} */ (q('.fr-step-price')), '40');
    expect(q('.fr-step-price').classList.contains('fm-missing')).toBe(false);
  });

  it('a zone step price reads "1.200" as 1200, and text that is not a price keeps the old price and is marked (review of A)', () => {
    newZone();
    tick('A:FareZone:1');
    q('.fr-zone-add').click();
    const step = () => /** @type {HTMLInputElement} */ (q('.fr-step-price'));
    const steps = () => [...app.fareDrafts.values()].find((d) => d.kind === 'product')?.value.zoneSteps;
    typeIn(step(), '40');
    typeIn(step(), '1.200');
    expect(steps()).toEqual([1200]);
    typeIn(step(), 'gratis');
    expect(steps()).toEqual([1200]);
    expect(step().classList.contains('fm-bad')).toBe(true);
    typeIn(step(), '45 kr');
    expect(steps()).toEqual([45]);
    expect(step().classList.contains('fm-bad')).toBe(false);
    typeIn(step(), '');
    expect(steps()).toEqual([null]);
  });

  it('with no cache and a failing fetch, shows that the zones could not be fetched', async () => {
    app.fareZones = null; app.fareZonesStatus = 'idle';
    localStorage.clear();
    vi.stubGlobal('fetch', async () => { throw new Error('offline'); });
    newZone();
    await flush(); await flush(); await flush();
    expect(app.fareZonesStatus).toBe('failed');
    expect(q('.fr-zone-status').textContent).toContain('kunne ikke hentes');
    vi.unstubAllGlobals();
  });
});

describe('Takster: calendars and categories', () => {
  it('uses the timetable calendar list: it stays open while calendars are ticked, and closes on an outside click', () => {
    q('#fare-new').click();
    q('#fare-cal-select').click();
    const pop = () => document.getElementById('cal-pop');
    expect(pop()).not.toBeNull();
    const cb = /** @type {HTMLInputElement} */ (pop()?.querySelector('input'));
    cb.checked = true; cb.dispatchEvent(new Event('change', { bubbles: true }));
    expect(pop()).not.toBeNull();
    expect(qa('.cal-chip[data-cal]').map((c) => c.dataset.cal)).toEqual(['h1']);
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(pop()).toBeNull();
  });

  it('the base category has no select while it is set (remove it to change), and a discount group always ends in "+ Add category"', () => {
    q('#fare-new').click();
    expect(q('.fr-base .fr-pick')).toBeNull();
    q('.fr-add-discount').click();
    expect(q('.fr-disc .fr-pick option').textContent).toContain('Legg til kategori');
    q('.fr-base .cal-chip-x').click();
    expect(q('.fr-base .fr-pick')).not.toBeNull();
  });
});

describe('Takster: the eye on a zone product', () => {
  it('shows the discounted price in place of the base price while held, without adding a column', () => {
    app.fareZones = { zones: [{ id: 'A:FareZone:1', name: 'Alfa', authority: 'A:Authority:A', neighbours: [] }], fetchedAt: 'x' };
    app.fareZonesStatus = 'ok';
    q('#fare-new').click();
    typeIn(/** @type {HTMLInputElement} */ (q('.fr-name')), 'Sone');
    qa('.fr-seg-btn').find((b) => b.dataset.value === 'zone')?.click();
    q('.fr-zone-add').click();
    typeIn(/** @type {HTMLInputElement} */ (q('.fr-step-price')), '40');
    q('.fr-add-discount').click();
    const cols = () => q('.fr-zone-head').children.length;
    const before = cols();
    q('.fare-eye').dispatchEvent(new Event('pointerdown'));
    const input = /** @type {HTMLInputElement} */ (q('.fr-step-price'));
    expect(input.value).toBe('20'); // 50 % of 40
    expect(input.readOnly).toBe(true);
    expect(cols()).toBe(before);
    q('.fare-eye').dispatchEvent(new Event('pointerup'));
    expect(/** @type {HTMLInputElement} */ (q('.fr-step-price')).value).toBe('40');
  });
});
