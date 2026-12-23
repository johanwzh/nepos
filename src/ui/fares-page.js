// Takster (backlog 125, design 2026-11-09 §5): fare products and rider categories. The page is the editor with a navigator on
// the right (no list). A product: name, calendars, fare model, coverage, purchase timing, currency, categories (the base and
// discount rows) and one price matrix for each table set that has the product (#TAK in the line file). Edits live in
// app.fareDrafts until Save (fare-drafts.js). Fare products go into the export when Include fares is ticked (export/fares-export).
import { app } from './state.js';
import { onRefresh, currentPage, setPage, refreshAll } from './shell.js';
import { t } from '../i18n/strings.js';
import { FARES } from './features.js';
import { lineState, lineLabel } from './line-info.js';
import { selectRoute, switchTableSet, commitFocusedField } from './route-editor.js';
import { renderMatrix } from './fare-matrix.js';
import { showFareView } from './fare-view.js';
import { renderZoneSection } from './fare-zone-section.js';
import { toggleCalendarPop, closeCalendarPop } from './calendar-pop.js';
import { keepView } from './keep-view.js';
import { ensureFareZones, loadCachedFareZones } from './fare-zones.js';
import {
  currentFares, currentProduct, currentCategory, setProductDraft, setCategoryDraft, saveFaresNow, discardAllFares, stopPlaceOf, writeFaresNow,
} from './fare-drafts.js';
import {
  USER_TYPES, CURRENCIES, defaultCategories, newProduct, matrixStops, squareMate, matrixStatus, signature, setPrice, unusedCategories, zoneStatus,
} from '../core/fares.js';

/** @typedef {import('../core/fares.js').FareProduct} FareProduct */
/** @typedef {import('../core/fares.js').RiderCategory} RiderCategory */

/** @param {string} tag @param {string} cls @param {string} [text] */
const el = (tag, cls, text = '') => { const e = document.createElement(tag); e.className = cls; if (text) e.textContent = text; return e; };
const STATUS_RANK = { ok: 0, orange: 1, red: 2 };

/** The discount row whose prices are shown in the matrices while its eye is held. @type {string | null} */
let peekRow = null;

/** @typedef {{ code: string, lineName: string, set: any, rs: any, stops: any[], mate: any, status: 'red' | 'orange' | 'ok', key: string }} Linked */

/** The table sets that have this product, in line order (a square pair once, as its outbound set). @param {string} productId @returns {Linked[]} */
export function linkedTables(productId) {
  const product = currentProduct(productId);
  /** @type {Linked[]} */
  const out = [];
  if (!product) return out;
  for (const r of app.routes) {
    const rs = lineState(r.code);
    if (!rs) continue;
    for (const set of rs.tableSets ?? []) {
      if (!(set.fareIds ?? []).includes(productId)) continue;
      const stops = matrixStops(rs, set);
      const m = squareMate(rs, set, stopPlaceOf);
      const mate = m && (m.fareIds ?? []).includes(productId) ? m : null;
      if (mate && set.direction === 'inbound') continue;
      const key = `${r.code}|${set.uid}`;
      out.push({ code: r.code, lineName: lineLabel(r.code), set, rs, stops, mate, key, status: matrixStatus(product, stops, key, mate ? matrixStops(rs, mate) : null) });
    }
  }
  return out;
}

/** The worst status of a product's matrices, or 'ok'. @param {string} productId @returns {'red' | 'orange' | 'ok'} */
function worstStatus(productId) {
  const product = currentProduct(productId);
  if (product?.basis === 'zone') return zoneStatus(product);
  return linkedTables(productId).reduce((w, l) => (STATUS_RANK[l.status] > STATUS_RANK[w] ? l.status : w), /** @type {'red' | 'orange' | 'ok'} */ ('ok'));
}

// ─── Opening, creating, deleting ─────────────────────────────────────────────
/** @param {string | null} key p:<id> or c:<id> */
function open(key) { app.fareSelected = key; closeCalendarPop(); renderFaresPage(); }

function newProductDraft() {
  const f = currentFares();
  const p = newProduct(t('fareNewName'), f.categories);
  setProductDraft(p);
  open(`p:${p.id}`);
  /** @type {HTMLInputElement | null} */ (document.querySelector('#fares-body .fr-name'))?.select();
}

function newCategoryDraft() {
  const c = { id: crypto.randomUUID(), name: '', userType: 'other', minAge: null, maxAge: null };
  setCategoryDraft(c);
  open(`c:${c.id}`);
  /** @type {HTMLInputElement | null} */ (document.querySelector('#fares-body .fr-name'))?.focus();
}

/** @param {FareProduct} p */
async function deleteProduct(p) {
  const n = app.routes.reduce((sum, r) => sum + (lineState(r.code)?.tableSets ?? []).filter((/** @type {any} */ s) => (s.fareIds ?? []).includes(p.id)).length, 0);
  if (!confirm(t('fareDeleteConfirm', p.name, n))) return;
  const next = { ...app.fares, products: app.fares.products.filter((x) => x.id !== p.id) };
  app.fareDrafts.delete(`p:${p.id}`);
  if (app.fares.products.some((x) => x.id === p.id)) await writeFaresNow(next);
  app.fareSelected = null;
  refreshAll();
}

/** @param {RiderCategory} c */
async function deleteCategory(c) {
  const f = currentFares();
  const users = f.products.filter((p) => p.baseCategoryId === c.id || p.discounts.some((d) => d.categoryIds.includes(c.id)));
  if (users.length) { alert(t('fareCatInUse', users.map((p) => p.name).join(', '))); return; }
  if (!confirm(t('deleteUnusedAsk', c.name || t('tableSetUnnamed'), 1))) return;
  app.fareDrafts.delete(`c:${c.id}`);
  if (app.fares.categories.some((x) => x.id === c.id)) await writeFaresNow({ ...app.fares, categories: app.fares.categories.filter((x) => x.id !== c.id) });
  app.fareSelected = null;
  refreshAll();
}

// ─── The footer: Discard · Save ──────────────────────────────────────────────
/** @param {string} key */
function footer(key) {
  const dirty = app.fareDrafts.has(key);
  const foot = el('div', 'ce-foot');
  const state = el('span', 'ce-state ef-state', dirty ? `● ${t('unsavedChanges')}` : '');
  const discard = /** @type {HTMLButtonElement} */ (el('button', 'ce-discard ef-discard', t('discardLine')));
  discard.disabled = !dirty;
  discard.addEventListener('click', () => {
    app.fareDrafts.delete(key);
    const saved = key.startsWith('p:') ? app.fares.products.some((p) => `p:${p.id}` === key) : app.fares.categories.some((c) => `c:${c.id}` === key);
    if (!saved) app.fareSelected = null;
    refreshAll();
  });
  const save = /** @type {HTMLButtonElement} */ (el('button', `ce-save ef-save-btn${dirty ? ' dirty' : ''}`, t(dirty ? 'save' : 'savedBtn')));
  save.disabled = !dirty || !hasName(key); // an item without a name cannot be saved
  save.addEventListener('click', () => { void saveOpen(); });
  foot.append(el('span', 'ef-spacer'), state, discard, save);
  return foot;
}

/** Whether the product or category has a name (without one it is not saved). @param {string} key */
const hasName = (key) => !!(key.startsWith('p:') ? currentProduct(key.slice(2)) : currentCategory(key.slice(2)))?.name.trim();

/** Save (the button and Ctrl+S): every fare edit. */
async function saveOpen() {
  await saveFaresNow();
}

/** Mark the open editor as having unsaved edits without redrawing it (a field is being typed in). @param {HTMLElement} main */
function touched(main) {
  main.querySelector('.ce-state')?.replaceChildren(document.createTextNode(`● ${t('unsavedChanges')}`));
  const s = /** @type {HTMLButtonElement | null} */ (main.querySelector('.ce-save'));
  if (s) { s.disabled = !(app.fareSelected && hasName(app.fareSelected)); s.textContent = t('save'); s.classList.add('dirty'); }
  const d = /** @type {HTMLButtonElement | null} */ (main.querySelector('.ce-discard'));
  if (d) d.disabled = false;
}

// ─── The navigator ───────────────────────────────────────────────────────────
function navigator() {
  const side = el('div', 'ce-switch');
  const f = currentFares();
  /** @param {string} label @param {string} key @param {string} [dot] */
  const item = (label, key, dot = '') => {
    const it = el('div', `ce-item${app.fareSelected === key ? ' active' : ''}`);
    it.dataset.fare = key;
    it.append(document.createTextNode(`${label || t('tableSetUnnamed')}${app.fareDrafts.has(key) ? ' ●' : ''}`));
    if (dot) it.appendChild(el('span', `fr-dot fr-${dot}`));
    it.addEventListener('click', () => { if (app.fareSelected !== key) open(key); });
    return it;
  };
  side.appendChild(el('div', 'fr-group', t('fareProducts')));
  for (const p of [...f.products].sort((a, b) => a.name.localeCompare(b.name, 'nb'))) {
    const s = worstStatus(p.id);
    side.appendChild(item(p.name, `p:${p.id}`, s === 'ok' ? '' : s));
  }
  const addP = el('button', 'ce-add', `+ ${t('fareNew')}`);
  addP.id = 'fare-new';
  addP.addEventListener('click', newProductDraft);
  side.appendChild(addP);
  side.appendChild(el('div', 'fr-group', t('fareCategories')));
  for (const c of f.categories) side.appendChild(item(c.name, `c:${c.id}`));
  const addC = el('button', 'ce-add', `+ ${t('fareCatNew')}`);
  addC.id = 'fare-cat-new';
  addC.addEventListener('click', newCategoryDraft);
  side.appendChild(addC);
  return side;
}

// ─── The product editor ──────────────────────────────────────────────────────
/**
 * Change a product's draft. A field being typed in passes `redraw = false` so it keeps the cursor.
 * @param {string} id @param {(p: FareProduct) => FareProduct} fn @param {boolean} [redraw]
 */
function edit(id, fn, redraw = true) {
  const p = currentProduct(id);
  if (!p) return;
  setProductDraft(fn(p));
  if (redraw) renderFaresPage(); else touched(/** @type {HTMLElement} */ (document.querySelector('#fares-body .ce-main')));
}

/** A row of mutually exclusive buttons. @param {[string, string, boolean?][]} options value, label, disabled @param {string} current @param {(v: string) => void} on */
function segmented(options, current, on) {
  const box = el('span', 'fr-seg');
  for (const [value, label, disabled] of options) {
    const b = /** @type {HTMLButtonElement} */ (el('button', `fr-seg-btn${value === current ? ' on' : ''}`, label));
    b.dataset.value = value;
    b.type = 'button';
    if (disabled) { b.disabled = true; b.title = t('fareLater'); }
    b.addEventListener('click', () => { if (value !== current) on(value); });
    box.appendChild(b);
  }
  return box;
}

/** @param {HTMLElement} main @param {string} label @param {HTMLElement[]} nodes */
function line(main, label, ...nodes) {
  const row = el('div', 'fr-row');
  row.appendChild(el('span', 'fr-label', label));
  const cell = el('span', 'fr-cell');
  cell.append(...nodes);
  row.appendChild(cell);
  main.appendChild(row);
  return row;
}

/** Category chips with an optional ×, plus a picker of the ones still free. @param {FareProduct} p @param {string[]} ids @param {{ rowId?: string, single?: boolean, onRemove?: (id: string) => void, onAdd: (id: string) => void }} o
 *  A `single` picker (the base category) shows its chip with × and no select until it is removed; a group always ends in "+ Add category". */
function chipPicker(p, ids, { rowId = '', onRemove, onAdd, single = false }) {
  const f = currentFares();
  const box = el('span', 'fr-chips');
  for (const id of ids) {
    const c = f.categories.find((x) => x.id === id);
    const chip = el('span', `cal-chip${c ? '' : ' n2-missing'}`, c?.name || `⚠ ${id}`);
    chip.dataset.cat = id;
    if (onRemove) { const x = el('button', 'cal-chip-x', '×'); x.addEventListener('click', () => onRemove(id)); chip.appendChild(x); }
    box.appendChild(chip);
  }
  const free = unusedCategories(p, f.categories, rowId).filter((c) => !ids.includes(c.id));
  if (free.length && !(single && ids.length)) {
    const sel = /** @type {HTMLSelectElement} */ (el('select', 'fr-pick'));
    sel.appendChild(Object.assign(document.createElement('option'), { value: '', textContent: single ? t('fareChooseCategory') : `+ ${t('fareAddCategory')}` }));
    for (const c of free) sel.appendChild(Object.assign(document.createElement('option'), { value: c.id, textContent: c.name }));
    sel.addEventListener('change', () => { if (sel.value) onAdd(sel.value); });
    box.appendChild(sel);
  }
  return box;
}

/** @param {HTMLElement} main @param {FareProduct} p */
function productEditor(main, p) {
  const id = p.id;
  main.appendChild(el('div', 'fr-note', t('faresExportHint')));
  // Name · Delete
  const head = el('div', 'ce-head');
  const name = /** @type {HTMLInputElement} */ (el('input', 'ce-name fr-name'));
  name.value = p.name;
  name.classList.toggle('invalid', !p.name.trim());
  name.addEventListener('keydown', (e) => e.stopPropagation());
  name.addEventListener('input', () => { name.classList.toggle('invalid', !name.value.trim()); edit(id, (x) => ({ ...x, name: name.value }), false); });
  const del = el('button', 'ce-del fr-del', t('fareDelete'));
  del.addEventListener('click', () => { void deleteProduct(p); });
  head.append(name, del);
  main.appendChild(head);

  // Calendars
  const calBox = el('span', 'fr-chips');
  for (const cid of p.calendarIds) {
    const cal = app.calendars.find((c) => c.id === cid);
    const chip = el('span', `cal-chip${cal ? '' : ' n2-missing'}`, cal?.name ?? `⚠ ${cid}`);
    chip.dataset.cal = cid;
    const x = el('button', 'cal-chip-x', '×');
    x.addEventListener('click', () => edit(id, (q) => ({ ...q, calendarIds: q.calendarIds.filter((c) => c !== cid) })));
    chip.appendChild(x);
    calBox.appendChild(chip);
  }
  // The same button and list as the timetable's calendar bar (calendar-pop.js)
  const pickCal = el('button', 'cal-add', t('addCalendar'));
  pickCal.id = 'fare-cal-select';
  pickCal.addEventListener('click', () => toggleCalendarPop('fare-cal-select', currentProduct(id)?.calendarIds ?? [],
    (cid, on) => edit(id, (q) => ({ ...q, calendarIds: on ? [...q.calendarIds.filter((c) => c !== cid), cid] : q.calendarIds.filter((c) => c !== cid) }))));
  line(main, t('fareCalendars'), pickCal, calBox);

  // Model, coverage, purchase, currency
  line(main, t('fareModel'), segmented([['zone', t('fareZones')], ['pointToPoint', t('fareStopToStop')], ['distance', t('fareDistance'), true]], p.basis, (v) => {
    // A zone ticket is time-based (90 minutes from activation) unless it already has a duration; the zones load on first use
    if (v === 'zone') ensureFareZones();
    edit(id, (q) => ({ ...q, basis: /** @type {any} */ (v), ...(v === 'zone' && q.minutes == null ? { coverage: /** @type {const} */ ('time'), minutes: 90 } : {}) }));
  }));
  const coverage = [segmented([['single', t('fareSingle')], ['time', t('fareTimeBased')]], p.coverage, (v) => edit(id, (q) => ({ ...q, coverage: /** @type {any} */ (v), minutes: v === 'time' ? q.minutes ?? 60 : null })))];
  if (p.coverage === 'time') {
    const mins = /** @type {HTMLInputElement} */ (el('input', 'fr-minutes'));
    mins.type = 'number'; mins.min = '1'; mins.value = p.minutes == null ? '' : String(p.minutes); mins.title = t('fareMinutes');
    mins.addEventListener('keydown', (e) => e.stopPropagation());
    mins.addEventListener('input', () => edit(id, (q) => ({ ...q, minutes: Number(mins.value) > 0 ? Math.floor(Number(mins.value)) : null }), false));
    coverage.push(mins, el('span', 'fr-hint', t('fareMinutes')));
  }
  line(main, t('fareCoverage'), ...coverage);
  line(main, t('farePurchase'), segmented([['before', t('fareBefore')], ['onboard', t('fareOnboard')], ['either', t('fareEither')]], p.purchase, (v) => edit(id, (q) => ({ ...q, purchase: /** @type {any} */ (v) }))));
  const cur = /** @type {HTMLSelectElement} */ (el('select', 'fr-currency'));
  for (const c of CURRENCIES) cur.appendChild(Object.assign(document.createElement('option'), { value: c, textContent: c }));
  cur.value = p.currency;
  cur.addEventListener('change', () => edit(id, (q) => ({ ...q, currency: cur.value })));
  line(main, t('fareCurrency'), cur);

  // Categories: the base row, then the discount rows
  main.appendChild(el('div', 'fr-sub', t('fareCategoriesLabel')));
  const baseRow = el('div', 'fr-catrow fr-base');
  baseRow.append(el('span', 'fr-row-label', t('fareBaseLabel')), chipPicker(p, p.baseCategoryId ? [p.baseCategoryId] : [], { single: true, onAdd: (cid) => edit(id, (q) => ({ ...q, baseCategoryId: cid })), onRemove: (cid) => edit(id, (q) => ({ ...q, baseCategoryId: q.baseCategoryId === cid ? '' : q.baseCategoryId })) }),
    el('span', 'fr-hint-text', `100 % · ${t('fareBaseHint')}`));
  main.appendChild(baseRow);
  for (const d of p.discounts) {
    const row = el('div', 'fr-catrow fr-disc');
    row.dataset.row = d.id;
    const setRow = (/** @type {(d: any) => any} */ fn, redraw = true) => edit(id, (q) => ({ ...q, discounts: q.discounts.map((x) => (x.id === d.id ? fn(x) : x)) }), redraw);
    const pct = /** @type {HTMLInputElement} */ (el('input', 'fr-percent'));
    pct.type = 'number'; pct.min = '0'; pct.max = '100'; pct.value = String(d.percent);
    pct.addEventListener('keydown', (e) => e.stopPropagation());
    pct.addEventListener('input', () => setRow((x) => ({ ...x, percent: Math.min(100, Math.max(0, Number(pct.value) || 0)) }), false));
    const eye = el('button', 'fare-eye', '👁');
    eye.title = t('fareHoldToSee');
    const hold = (/** @type {string | null} */ v) => { if (peekRow === v) return; peekRow = v; renderMatrices(main.parentElement ?? main, id); };
    eye.addEventListener('pointerdown', () => hold(d.id));
    for (const ev of ['pointerup', 'pointerleave', 'blur']) eye.addEventListener(ev, () => hold(null));
    const rm = el('button', 'cal-chip-x fr-rm', '×');
    rm.title = t('fareRemoveRow');
    rm.addEventListener('click', () => edit(id, (q) => ({ ...q, discounts: q.discounts.filter((x) => x.id !== d.id) })));
    row.append(el('span', 'fr-row-label', t('fareDiscountLabel')), chipPicker(p, d.categoryIds, { rowId: d.id, onRemove: (cid) => setRow((x) => ({ ...x, categoryIds: x.categoryIds.filter((c) => c !== cid) })), onAdd: (cid) => setRow((x) => ({ ...x, categoryIds: [...x.categoryIds, cid] })) }),
      pct, el('span', 'fr-hint-text', '%'), eye, rm);
    main.appendChild(row);
  }
  const addRow = el('button', 'pop-btn fr-add-discount', `+ ${t('fareAddDiscount')}`);
  addRow.addEventListener('click', () => edit(id, (q) => ({ ...q, discounts: [...q.discounts, { id: crypto.randomUUID(), categoryIds: [], percent: 50 }] })));
  main.appendChild(addRow);

  // The linked matrices
  const mats = el('div', 'fr-matrices');
  mats.dataset.product = id;
  main.appendChild(mats);
  renderMatrices(main, id);
}

/** The matrices of a product (redrawn alone while an eye is held). @param {HTMLElement} scope @param {string} productId */
function renderMatrices(scope, productId) {
  const host = scope.querySelector('.fr-matrices') ?? scope;
  host.innerHTML = '';
  const zoneProduct = currentProduct(productId);
  if (zoneProduct?.basis === 'zone') {
    if (!app.fareZones) loadCachedFareZones(); // the cache only: a fetch starts when Zones is picked or Refresh is pressed
    const peek = peekRow ? zoneProduct.discounts.find((d) => d.id === peekRow)?.percent ?? null : null;
    renderZoneSection(/** @type {HTMLElement} */ (host), zoneProduct, { edit: (fn, redraw) => edit(productId, fn, redraw), peekPercent: peek, tables: linkedTables(productId) });
    return;
  }
  const tables = linkedTables(productId);
  if (!tables.length) { host.appendChild(el('p', 'fr-note', t('fareNoTables'))); return; }
  const product = currentProduct(productId);
  if (!product) return;
  const percent = peekRow ? product.discounts.find((d) => d.id === peekRow)?.percent ?? null : null;
  for (const l of tables) {
    const block = el('div', 'fr-table');
    const head = el('div', 'fr-table-head');
    head.appendChild(el('b', '', t('fareTableHead', l.lineName, l.set.name || t('tableSetUnnamed'))));
    head.appendChild(el('span', `fr-status fr-${l.status}`, l.status === 'red' ? t('fareStatusRed') : l.status === 'orange' ? t('fareStatusOrange') : ''));
    if (l.status === 'orange') {
      const acc = el('button', 'fr-accept', t('fareAccept'));
      acc.addEventListener('click', () => edit(productId, (q) => ({ ...q, confirmed: { ...q.confirmed, [l.key]: signature(l.stops), ...(l.mate ? { [`${l.code}|${l.mate.uid}`]: signature(matrixStops(l.rs, l.mate)) } : {}) } })));
      head.appendChild(acc);
    }
    const openIn = el('button', 'fr-link fr-open', t('fareOpenInTimetable'));
    openIn.addEventListener('click', () => { void openInTimetable(l, productId); });
    head.appendChild(openIn);
    block.appendChild(head);
    const mhost = el('div', 'fr-matrix');
    block.appendChild(mhost);
    const mirror = product.mirror[l.code] ?? true;
    renderMatrix(mhost, { product, stops: l.stops, mateStops: l.mate ? matrixStops(l.rs, l.mate) : null, mirror, editable: true, peekPercent: percent,
      onPrice: (from, to, value, mp) => {
        edit(productId, (q) => { let n = setPrice(q, from, to, value); if (mp) n = setPrice(n, mp.from, mp.to, value); return n; }, false);
        return currentProduct(productId) ?? undefined;
      } });
    host.appendChild(block);
  }
}

/** @param {Linked} l @param {string} productId */
async function openInTimetable(l, productId) {
  await selectRoute(l.code);
  if (app.routeState && l.set.id !== app.routeState.activeSet) switchTableSet(l.set.id);
  setPage('edit');
  showFareView(productId);
}

// ─── The rider category editor ───────────────────────────────────────────────
/** @param {HTMLElement} main @param {RiderCategory} c */
function categoryEditor(main, c) {
  const upd = (/** @type {(c: RiderCategory) => RiderCategory} */ fn) => { const cur = currentCategory(c.id); if (cur) { setCategoryDraft(fn(cur)); touched(main); } };
  const head = el('div', 'ce-head');
  const name = /** @type {HTMLInputElement} */ (el('input', 'ce-name fr-name'));
  name.value = c.name; name.placeholder = t('fareCatName');
  name.classList.toggle('invalid', !c.name.trim());
  name.addEventListener('keydown', (e) => e.stopPropagation());
  name.addEventListener('input', () => { name.classList.toggle('invalid', !name.value.trim()); upd((x) => ({ ...x, name: name.value })); });
  const del = el('button', 'ce-del fr-del', t('fareCatDelete'));
  del.addEventListener('click', () => { void deleteCategory(c); });
  head.append(name, del);
  main.appendChild(head);
  const type = /** @type {HTMLSelectElement} */ (el('select', 'fr-usertype'));
  for (const u of USER_TYPES) type.appendChild(Object.assign(document.createElement('option'), { value: u, textContent: t(`userType_${u}`) }));
  type.value = c.userType;
  type.addEventListener('change', () => upd((x) => ({ ...x, userType: type.value })));
  line(main, t('fareCatType'), type);
  const age = (/** @type {'minAge' | 'maxAge'} */ key) => {
    const i = /** @type {HTMLInputElement} */ (el('input', 'fr-age'));
    i.type = 'number'; i.min = '0'; i.value = c[key] == null ? '' : String(c[key]); i.dataset.age = key;
    i.addEventListener('keydown', (e) => e.stopPropagation());
    i.addEventListener('input', () => upd((x) => ({ ...x, [key]: i.value === '' ? null : Math.max(0, Math.floor(Number(i.value))) })));
    return i;
  };
  line(main, t('fareCatAges'), age('minAge'), el('span', 'fr-hint-text', '–'), age('maxAge'));
}

// ─── The page ────────────────────────────────────────────────────────────────
export function renderFaresPage() {
  if (currentPage() !== 'fares') { closeCalendarPop(); return; }
  const body = document.getElementById('fares-body');
  if (!body) return;
  // the scroll and the focus stay when the same item is drawn again (review 53, E-21)
  const was = drawnKey;
  keepView(body, ['.fr-main', '.fr-zone-list'], () => drawFaresPage(body), { keepIf: () => app.fareSelected === was });
  drawnKey = app.fareSelected;
}

/** The product or category the page was drawn for last time. @type {string | null} */
let drawnKey = null;

/** @param {HTMLElement} body */
function drawFaresPage(body) {
  body.innerHTML = '';
  if (!app.meta) { body.appendChild(el('p', 'assets-coming', t('noProjectOpen'))); return; }
  if (app.faresError) { body.appendChild(el('p', 'assets-status bad', t('faresUnreadable'))); return; }
  // A project's first visit: the three starting categories, as unsaved entries the first Save writes
  if (!app.fares.categories.length && ![...app.fareDrafts.values()].some((d) => d.kind === 'category')) {
    for (const c of defaultCategories({ adult: t('fareCatAdult'), child: t('fareCatChild'), senior: t('fareCatSenior') })) app.fareDrafts.set(`c:${c.id}`, { kind: 'category', value: c, seed: true });
  }
  const f = currentFares();
  const sel = app.fareSelected;
  const valid = sel && (sel.startsWith('p:') ? f.products.some((p) => `p:${p.id}` === sel) : f.categories.some((c) => `c:${c.id}` === sel));
  if (!valid) app.fareSelected = f.products[0] ? `p:${f.products[0].id}` : null;
  const wrap = el('div', 'cl-editor fr-page');
  const main = el('div', 'ce-main fr-main');
  const key = app.fareSelected;
  if (key?.startsWith('p:')) { const p = currentProduct(key.slice(2)); if (p) { productEditor(main, p); main.appendChild(footer(key)); } }
  else if (key?.startsWith('c:')) { const c = currentCategory(key.slice(2)); if (c) { categoryEditor(main, c); main.appendChild(footer(key)); } }
  else {
    main.appendChild(el('p', 'fr-note', t('faresExportHint')));
    main.appendChild(el('p', 'fr-empty', t('fareNoProducts')));
    const add = el('button', 'fr-link', `+ ${t('fareNew')}`);
    add.id = 'fare-new-empty';
    add.addEventListener('click', newProductDraft);
    main.appendChild(add);
  }
  wrap.append(main, navigator());
  body.appendChild(wrap);
}

let keysWired = false;
export function initFaresPage() {
  const tab = /** @type {HTMLElement | null} */ (document.querySelector('#tabbar .tab[data-page="fares"]'));
  if (tab) tab.hidden = !FARES;
  onRefresh(renderFaresPage);
  if (keysWired) return;
  keysWired = true;
  document.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.key.toLowerCase() !== 's' || currentPage() !== 'fares' || document.querySelector('dialog[open]')) return;
    e.preventDefault();
    commitFocusedField(); // a price still being typed goes in first
    if (app.fareDrafts.size) void saveOpen();
  }, true);
}

export { discardAllFares };
