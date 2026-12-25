// The fares view of the timetable editor (backlog 125, design §6): the "Fares" button next to the table-set tabs swaps the
// table for the fare products of the open table set (a chip bar) and the selected product's price matrix; the Kr column in the
// grid shows the same prices from the first stop. Matrix edits are held here until Apply, which writes them into the product,
// accepts the matrix for these stops and saves data/fares.json (the line itself stays as it is, saved with the line).
import { app } from './state.js';
import { watchPopup, forgetPopup } from './popup.js';
import { t } from '../i18n/strings.js';
import { FARES } from './features.js';
import { onGridRender, setPriceColumn, render as renderGrid } from './grid.js';
import { lineState } from './line-info.js';
import { markDirty, setPage } from './shell.js';
import { isRouteReadOnly } from './route-editor.js';
import { mareyOn, toggleMarey } from './marey-view.js';
import { renderMatrix, fillEmpty, parsePrice } from './fare-matrix.js';
import { currentFares, currentProduct, setProductDraft, saveFaresNow, stopPlaceOf } from './fare-drafts.js';
import { matrixStops, squareMate, matrixStatus, signature, requiredCells, setPrice, pairKey } from '../core/fares.js';
import { quayInfo } from './quays.js';

/** @typedef {import('../core/fares.js').FareProduct} FareProduct */

const state = { on: false, chip: /** @type {string | null} */ (null), edits: /** @type {FareProduct | null} */ (null), all: false, fill: '', pop: false, fs: /** @type {unknown} */ (null) };
let wired = false;
/** Which product and table the held edits belong to (`${product id}|${table key}`), so they never reach another table. */
let editsKey = '';

/** @param {string} tag @param {string} cls @param {string} [text] */
const el = (tag, cls, text = '') => { const e = document.createElement(tag); e.className = cls; if (text) e.textContent = text; return e; };

export const fareViewOn = () => state.on;

/** Edits typed in another project (a project closed and another opened) are not these: they go. */
function forgetOtherProject() {
  if (state.edits && state.fs !== app.fs) state.edits = null;
}

/** Whether the view holds matrix edits that were not applied: they count as unsaved (review 14). */
export function fareViewDirty() {
  forgetOtherProject();
  return state.edits != null;
}

/** Put the typed prices (and the mirror choice) into the product as an unsaved edit, without accepting the matrix (that is Apply). */
export function applyFareViewEdits() {
  forgetOtherProject();
  const held = state.edits;
  state.edits = null;
  if (!held) return;
  const base = currentProduct(held.id);
  if (base) setProductDraft({ ...base, prices: held.prices, mirror: held.mirror });
}

/** Throw away the typed prices (Discard all). */
export function discardFareViewEdits() {
  state.edits = null;
  if (state.on) draw();
}

/**
 * The price pairs this table shows. Not the way back of each: with a square mate the mirrored pair is one of the required cells already, and without
 * one the way back is not shown, so it is another table's (review of point 5: it let Discard on one table delete the prices of a table over the same stops the other way).
 * @param {NonNullable<ReturnType<typeof matrixFor>>} m
 */
const cellKeys = (m) => requiredCells(m.stops, m.mateStops).map((c) => pairKey(c.from, c.to));

/** The product as last saved (without the drafts), or null for one that was never saved. @param {string} id */
const savedProduct = (id) => app.fares.products.find((p) => p.id === id) ?? null;

/**
 * Whether this table's prices (or its mirror choice) differ from what was last applied and saved: typed here and kept as an unsaved edit of the
 * product when the table was left. It keeps Discard on between the tables (point 5, user 2026-12-24).
 * @param {string} productId @param {NonNullable<ReturnType<typeof matrixFor>>} m
 */
function unappliedHere(productId, m) {
  const now = currentProduct(productId), saved = savedProduct(productId);
  if (!now) return false;
  if (cellKeys(m).some((k) => now.prices[k] !== saved?.prices[k])) return true;
  return (now.mirror[m.code] ?? true) !== (saved?.mirror[m.code] ?? true);
}

/**
 * Take back this table's unapplied prices and mirror choice, and only those: the other tables' stay as edits of the product. With nothing
 * left to apply the product's draft goes too. @param {string} productId @param {NonNullable<ReturnType<typeof matrixFor>>} m
 */
function discardHere(productId, m) {
  state.edits = null;
  const now = currentProduct(productId), saved = savedProduct(productId);
  if (now) {
    const prices = { ...now.prices };
    for (const k of cellKeys(m)) { if (saved && saved.prices[k] != null) prices[k] = saved.prices[k]; else delete prices[k]; }
    const mirror = { ...now.mirror };
    if (saved && m.code in saved.mirror) mirror[m.code] = saved.mirror[m.code]; else delete mirror[m.code];
    // the matrix's accepted mark goes back too (an Apply that was not written kept it in the draft)
    const confirmed = { ...now.confirmed };
    if (saved && m.key in saved.confirmed) confirmed[m.key] = saved.confirmed[m.key]; else delete confirmed[m.key];
    const next = { ...now, prices, mirror, confirmed };
    if (saved && canon(next) === canon(saved)) app.fareDrafts.delete(`p:${productId}`); // nothing left to apply
    else setProductDraft(next); // another table's prices, or an edit made on the Fares page, stay
  }
  draw();
}
/** A value as text with its keys in order, to compare two products. @param {unknown} v */
const canon = (v) => JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([p], [q]) => (p < q ? -1 : 1))) : x));

/** Hold the edited product, and where it belongs. @param {FareProduct} n @param {string} key */
function hold(n, key) {
  state.edits = n;
  state.fs = app.fs;
  editsKey = key;
  const discard = /** @type {HTMLButtonElement | null} */ (document.querySelector('#fare-view .fv-discard'));
  if (discard) discard.disabled = false;
}

/** Show or hide the view; leaving with unapplied matrix edits asks first. */
export function toggleFareView() {
  forgetOtherProject();
  if (state.on && state.edits && !confirm(t('fareLeaveUnapplied'))) return;
  state.on = !state.on;
  state.edits = null;
  state.pop = false;
  document.body.classList.toggle('fare-on', state.on);
  if (state.on && mareyOn()) toggleMarey();
  document.dispatchEvent(new Event('nepos-view'));
  if (state.on) draw();
}

/** Open the view on a product's matrix (the fare page's "Open in timetable"). @param {string} [productId] */
export function showFareView(productId) {
  if (!state.on) toggleFareView();
  if (productId) state.chip = productId;
  state.edits = null;
  draw();
}

/** The open line's state (an unsaved stop edit counts), its active table set and the key of a matrix. */
function open() {
  const code = app.activeRoute;
  const rs = code ? lineState(code) : null;
  const set = rs?.tableSets?.find((/** @type {any} */ s) => s.id === rs.activeSet) ?? null;
  return { code, rs, set };
}

/** The matrix facts of a product on the open table set. @param {string} productId */
function matrixFor(productId) {
  const { code, rs, set } = open();
  if (!code || !rs || !set) return null;
  const stops = matrixStops(rs, set);
  const m = squareMate(rs, set, stopPlaceOf);
  const mate = m && (m.fareIds ?? []).includes(productId) ? m : null;
  return { code, rs, set, stops, mate, key: `${code}|${set.uid}`, mateStops: mate ? matrixStops(rs, mate) : null };
}

/** @param {HTMLElement} host */
function chipBar(host, /** @type {any} */ set, /** @type {boolean} */ ro) {
  const bar = el('div', 'fv-bar');
  bar.appendChild(el('span', 'cal-bar-label', t('faresLabel')));
  const f = currentFares();
  /** @type {HTMLElement} */
  let list;
  if (!ro) {
    const sel = el('button', 'cal-add fv-select', t('fareSelect'));
    sel.addEventListener('click', () => { state.pop = !state.pop; draw(); });
    bar.appendChild(sel);
  }
  for (const id of set.fareIds ?? []) {
    const p = f.products.find((x) => x.id === id);
    const m = p ? matrixFor(id) : null;
    const status = p && m ? matrixStatus(p, m.stops, m.key, m.mateStops) : 'ok';
    const chip = el('span', `cal-chip fv-chip${p ? '' : ' n2-missing'}${status === 'red' ? ' fr-red' : status === 'orange' ? ' fr-orange' : ''}${state.chip === id ? ' on' : ''}`, p?.name ?? `⚠ ${id}`);
    chip.dataset.fare = id;
    chip.addEventListener('click', () => { if (state.chip === id) return; if (state.edits && !confirm(t('fareLeaveUnapplied'))) return; state.edits = null; state.chip = id; draw(); });
    if (!ro) {
      const x = el('button', 'cal-chip-x', '×');
      x.addEventListener('click', (e) => { e.stopPropagation(); unlink(set, id, false); });
      chip.appendChild(x);
    }
    bar.appendChild(chip);
  }
  if (!(set.fareIds ?? []).length) bar.appendChild(el('span', 'cal-bar-none', t('fareNoProductsHere')));
  host.appendChild(bar);
  if (state.pop && !ro) {
    list = el('div', 'fv-pop');
    const allBox = el('label', 'fr-check fv-all');
    const all = /** @type {HTMLInputElement} */ (el('input', ''));
    all.type = 'checkbox'; all.checked = state.all; all.id = 'fare-all-sets';
    all.addEventListener('change', () => { state.all = all.checked; });
    allBox.append(all, document.createTextNode(` ${t('fareAllSets')}`));
    list.appendChild(allBox);
    if (!f.products.length) list.appendChild(el('div', 'fr-note', t('fareNoProducts')));
    for (const p of [...f.products].sort((a, b) => a.name.localeCompare(b.name, 'nb'))) {
      const lab = el('label', 'fr-check');
      const cb = /** @type {HTMLInputElement} */ (el('input', ''));
      cb.type = 'checkbox'; cb.value = p.id; cb.checked = (set.fareIds ?? []).includes(p.id);
      cb.addEventListener('change', () => { if (cb.checked) link(set, p.id, state.all); else unlink(set, p.id, state.all); });
      lab.append(cb, document.createTextNode(` ${p.name}`));
      list.appendChild(lab);
    }
    host.appendChild(list);
    // closes on a press outside (not on Select), and on Escape (review 53, E-20); the draw below replaces it
    watchPopup('fare-pop', { el: list, anchor: () => bar.querySelector('.fv-select'), onClose: () => { state.pop = false; draw(); } });
  } else forgetPopup('fare-pop');
}

/** The table sets a change reaches: this one, or every set of the line. @param {any} set @param {boolean} all */
function targets(set, all) { return all ? (open().rs?.tableSets ?? []) : [set]; }

/** @param {any} set @param {string} id @param {boolean} all */
function link(set, id, all) {
  for (const s of targets(set, all)) if (!(s.fareIds ??= []).includes(id)) s.fareIds.push(id);
  if (!state.chip) state.chip = id;
  markDirty();
  renderGrid();
  draw();
}

/** @param {any} set @param {string} id @param {boolean} all */
function unlink(set, id, all) {
  for (const s of targets(set, all)) s.fareIds = (s.fareIds ?? []).filter((/** @type {string} */ x) => x !== id);
  if (state.chip === id) { state.chip = null; state.edits = null; }
  markDirty();
  renderGrid();
  draw();
}

function draw() {
  const host = document.getElementById('fare-view');
  if (!host || !state.on) return;
  host.innerHTML = '';
  forgetOtherProject();
  const { rs, set } = open();
  if (!rs || !set) return;
  if (!set.uid) { host.appendChild(el('p', 'fr-note', t('fareSaveLineFirst'))); return; }
  const ro = isRouteReadOnly();
  chipBar(host, set, ro);
  const ids = /** @type {string[]} */ (set.fareIds ?? []);
  if (!state.chip || !ids.includes(state.chip)) state.chip = ids[0] ?? null;
  const m = state.chip && currentProduct(state.chip) ? matrixFor(state.chip) : null;
  if (!m || !state.chip) return;
  const chipId = state.chip;
  if (state.edits && editsKey !== `${chipId}|${m.key}`) applyFareViewEdits(); // another table: the typed prices stay as an unsaved edit of the product
  const saved = currentProduct(chipId); // read after that: it holds those prices, so what is typed here is added to them
  if (!saved) return;
  if (saved.basis === 'zone') {
    // A zone product has no matrix: its prices are on the Fares tab
    const note = el('div', 'fv-zone-note');
    note.appendChild(el('p', 'fr-note', t('fareZoneNoMatrix')));
    const go = el('button', 'fr-link fv-zone-open', t('fareZoneOpen'));
    go.addEventListener('click', () => { app.fareSelected = `p:${saved.id}`; setPage('fares'); });
    note.appendChild(go);
    host.appendChild(note);
    return;
  }
  const product = state.edits ?? saved;
  const mirror = product.mirror[m.code] ?? true;
  const wrap = el('div', 'fv-matrix');
  const mhost = el('div', 'fr-matrix');
  wrap.appendChild(mhost);
  renderMatrix(mhost, { product, stops: m.stops, mateStops: m.mateStops, mirror, editable: !ro, onPrice: (from, to, value, mp) => {
    let n = setPrice(state.edits ?? saved, from, to, value);
    if (mp) n = setPrice(n, mp.from, mp.to, value);
    hold(n, `${chipId}|${m.key}`);
    return n;
  } });
  host.appendChild(wrap);
  if (ro) return;
  const tools = el('div', 'fv-tools');
  if (m.mateStops) {
    const lab = el('label', 'fr-check');
    const cb = /** @type {HTMLInputElement} */ (el('input', ''));
    cb.type = 'checkbox'; cb.checked = mirror; cb.id = 'fare-mirror';
    cb.addEventListener('change', () => { hold({ ...(state.edits ?? saved), mirror: { ...(state.edits ?? saved).mirror, [m.code]: cb.checked } }, `${chipId}|${m.key}`); draw(); });
    lab.append(cb, document.createTextNode(` ${t('fareMirror')}`));
    tools.appendChild(lab);
  }
  const fill = /** @type {HTMLInputElement} */ (el('input', 'fv-fill'));
  fill.type = 'text'; fill.inputMode = 'decimal'; fill.value = state.fill; fill.id = 'fare-fill';
  fill.addEventListener('keydown', (e) => e.stopPropagation());
  fill.addEventListener('input', () => { state.fill = fill.value; });
  const fillBtn = el('button', 'fv-fill-btn', t('fareFill'));
  fillBtn.addEventListener('click', () => {
    const r = parsePrice(state.fill);
    fill.classList.toggle('fm-bad', !r.ok); fill.title = r.ok ? '' : t('fareBadPrice');
    if (!r.ok || r.value == null) return;
    hold(fillEmpty(state.edits ?? saved, requiredCells(m.stops, m.mateStops), r.value), `${chipId}|${m.key}`);
    draw();
  });
  tools.append(el('span', 'fr-label', t('fareFillEmpty')), fill, fillBtn);
  const apply = /** @type {HTMLButtonElement} */ (el('button', 'fv-apply ef-save-btn dirty', t('fareApply')));
  apply.addEventListener('click', () => { void applyEdits(chipId, m); });
  const discard = /** @type {HTMLButtonElement} */ (el('button', 'fv-discard ef-discard', t('fareDiscard')));
  discard.disabled = !state.edits && !unappliedHere(chipId, m);
  discard.addEventListener('click', () => discardHere(chipId, m));
  tools.append(el('span', 'ef-spacer'), discard, apply);
  host.appendChild(tools);
}

/** Write the held edits into the product, accept the matrix for these stops and save the fares. @param {string} productId @param {NonNullable<ReturnType<typeof matrixFor>>} m */
async function applyEdits(productId, m) {
  const current = currentProduct(productId);
  if (!current) return;
  // only the typed prices and the mirror choice go into the product: it may have been changed on the Fares page meanwhile
  const base = state.edits ? { ...current, prices: state.edits.prices, mirror: state.edits.mirror } : current;
  const confirmed = { ...base.confirmed, [m.key]: signature(m.stops) };
  if (m.mate) confirmed[`${m.code}|${m.mate.uid}`] = signature(matrixStops(m.rs, m.mate));
  setProductDraft({ ...base, confirmed });
  state.edits = null;
  await saveFaresNow();
  renderGrid();
  draw();
}

/** The Kr column of the open table set: the first chip's (or the chosen chip's) price from the first stop to each row. */
function priceColumn(/** @type {any[]} */ stops) {
  // cheap test first: this runs on every redraw of the table
  const live = app.routeState;
  if (!live || !app.activeRoute || !(live.tableSets?.find((/** @type {any} */ x) => x.id === live.activeSet)?.fareIds ?? []).length) return null;
  const { code, rs, set } = open();
  if (!code || !rs || !set || !(set.fareIds ?? []).length) return null;
  const f = currentFares();
  const ids = /** @type {string[]} */ (set.fareIds);
  const id = state.chip && ids.includes(state.chip) ? state.chip : ids[0];
  const product = f.products.find((p) => p.id === id) ?? f.products.find((p) => ids.includes(p.id));
  if (!product) return null;
  const rows = stops.filter((s) => !s.isDwellArr && s.stopId);
  if (!rows.length) return null;
  const first = rows[0].stopId;
  if (product.basis === 'zone') return zoneColumn(product, stops);
  const stopsForMatrix = rows.map((s) => ({ stopId: s.stopId, name: s.name }));
  const m = matrixFor(product.id);
  const cells = stops.map((s, i) => {
    if (s.isDwellArr || !s.stopId) return null;
    if (s === rows[0]) return { text: '0', red: false };
    if (s.stopId === first) return { text: '×', red: false };
    const v = product.prices[`${first}>${s.stopId}`];
    return v == null ? { text: '', red: true } : { text: Number.isInteger(v) ? String(v) : v.toFixed(2), red: false };
  });
  const status = m ? matrixStatus(product, stopsForMatrix, m.key, m.mateStops) : 'ok';
  return { title: `${product.name}${status === 'red' ? ` · ${t('fareStatusRed')}` : status === 'orange' ? ` · ${t('fareStatusOrange')}` : ''}`,
    head: product.currency === 'NOK' ? t('farePriceCol') : product.currency, orange: status === 'orange', cells, open: () => showFareView(product.id) };
}

/**
 * A zone product's column: the zone of each stop among the product's (name; the id in the tooltip), in the place of Kr. Red when
 * the stop is in none of the product's zones; "…" until the stop's zones are known. It needs only the product's own zones, not Entur's list (which is not loaded after a reload). A waiting stop's
 * arrival row shows what its departure row does. @param {FareProduct} product @param {any[]} stops
 */
function zoneColumn(product, stops) {
  const mine = new Map((product.zones ?? []).map((z) => [z.id, z.name]));
  /** @param {string} id @returns {string[] | null} */
  const zonesOf = (id) => { const info = quayInfo.get(id); return info ? (info.fareZoneIds ?? []).filter((z) => mine.has(z)) : null; };
  const cells = stops.map((s, i) => {
    const sid = s.isDwellArr ? stops[i + 1]?.stopId : s.stopId;
    if (!sid) return null;
    const to = zonesOf(sid);
    if (!to) return { text: '…', red: false };
    if (!to.length) return { text: '', red: true };
    return { text: to.map((z) => mine.get(z) || z.split(':').pop()).join(' / '), red: false, title: to.join(', ') };
  });
  return { title: `${product.name} · ${t('fareZoneColHint')}`, head: t('fareZoneCol'), orange: false, wide: true, cells, open: () => showFareView(product.id) };
}

/** Wire the view once: redraw with the table, and give the grid its Kr column. */
export function initFareView() {
  if (wired || !FARES) return;
  wired = true;
  setPriceColumn(priceColumn);
  onGridRender(() => { if (state.on) draw(); });
}
