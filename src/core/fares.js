// Fare products and price matrices (backlog 125, design 2026-11-09): rider categories, fare products with a price per
// directed stop pair, and what a table set's matrix looks like (staircase or square) and whether it is complete.
// Pure logic; the page and the editor's view live in ui/. Exported by core/netex/fares.js.

/** @typedef {{ id: string, name: string, userType: string, minAge: number | null, maxAge: number | null }} RiderCategory */
/** @typedef {{ id: string, categoryIds: string[], percent: number }} DiscountRow */
/** @typedef {{ id: string, name: string, calendarIds: string[], basis: 'pointToPoint' | 'zone' | 'distance',
 *   coverage: 'single' | 'time', minutes: number | null, purchase: 'before' | 'onboard' | 'either',
 *   currency: string, baseCategoryId: string, discounts: DiscountRow[],
 *   prices: Record<string, number>, mirror: Record<string, boolean>, confirmed: Record<string, string>,
 *   zoneAuthority?: string, zones?: { id: string, name: string }[], zoneSteps?: (number | null)[] }} FareProduct
 *   A zone product (basis 'zone'): one authority's FareZones, and the base price for 1, 2, … zones (the last step is "N or more"). */
/** @typedef {{ categories: RiderCategory[], products: FareProduct[] }} Fares */
/** @typedef {{ stopId: string, name: string }} MatrixStop */
/** @typedef {'red' | 'orange' | 'ok'} MatrixStatus */

/** NeTEx UserTypeEnumeration values the UI offers. */
export const USER_TYPES = ['adult', 'child', 'infant', 'senior', 'student', 'youngPerson', 'schoolPupil', 'military', 'disabled', 'disabledCompanion', 'animal', 'anyone', 'other'];
export const CURRENCIES = ['NOK', 'SEK', 'DKK', 'EUR', 'GBP', 'USD'];
const BASES = ['pointToPoint', 'zone', 'distance'];
const PURCHASES = ['before', 'onboard', 'either'];

/** @param {any} v */
const str = (v) => (typeof v === 'string' ? v : '');
/** @param {any} v */
const age = (v) => (Number.isInteger(v) && v >= 0 ? v : null);
/** @param {any} v @returns {v is Record<string, any>} */
const isObj = (v) => v != null && typeof v === 'object' && !Array.isArray(v);

/** The three starting categories. @param {{ adult: string, child: string, senior: string }} names @returns {RiderCategory[]} */
export function defaultCategories(names) {
  return [['adult', names.adult], ['child', names.child], ['senior', names.senior]].map(([userType, name]) => ({ id: crypto.randomUUID(), name, userType, minAge: null, maxAge: null }));
}

/** A new product with the defaults. @param {string} name @param {RiderCategory[]} categories @returns {FareProduct} */
export function newProduct(name, categories) {
  const base = categories.find((c) => c.userType === 'adult') ?? categories[0];
  return { id: crypto.randomUUID(), name, calendarIds: [], basis: 'pointToPoint', coverage: 'single', minutes: null, purchase: 'either', currency: 'NOK',
    baseCategoryId: base?.id ?? '', discounts: [], prices: {}, mirror: {}, confirmed: {} };
}

/** @param {any} c @returns {RiderCategory | null} */
function normalizeCategory(c) {
  if (!isObj(c) || typeof c.id !== 'string' || !c.id) return null;
  return { ...c, id: c.id, name: str(c.name), userType: USER_TYPES.includes(c.userType) ? c.userType : 'other', minAge: age(c.minAge), maxAge: age(c.maxAge) };
}

/** @param {any} p @returns {FareProduct | null} */
function normalizeProduct(p) {
  if (!isObj(p) || typeof p.id !== 'string' || !p.id) return null;
  /** @type {Record<string, number>} */ const prices = {};
  if (isObj(p.prices)) for (const [k, v] of Object.entries(p.prices)) if (typeof v === 'number' && Number.isFinite(v) && v >= 0) prices[k] = v;
  /** @type {Record<string, boolean>} */ const mirror = {};
  if (isObj(p.mirror)) for (const [k, v] of Object.entries(p.mirror)) if (typeof v === 'boolean') mirror[k] = v;
  /** @type {Record<string, string>} */ const confirmed = {};
  if (isObj(p.confirmed)) for (const [k, v] of Object.entries(p.confirmed)) if (typeof v === 'string') confirmed[k] = v;
  const discounts = Array.isArray(p.discounts)
    ? p.discounts.filter((d) => isObj(d) && typeof d.id === 'string').map((d) => ({ ...d, id: d.id, categoryIds: Array.isArray(d.categoryIds) ? d.categoryIds.filter((/** @type {any} */ x) => typeof x === 'string') : [],
      percent: typeof d.percent === 'number' && Number.isFinite(d.percent) ? Math.min(100, Math.max(0, d.percent)) : 0 }))
    : [];
  return { ...p, id: p.id, name: str(p.name),
    calendarIds: Array.isArray(p.calendarIds) ? p.calendarIds.filter((/** @type {any} */ x) => typeof x === 'string') : [],
    basis: BASES.includes(p.basis) ? p.basis : 'pointToPoint', coverage: p.coverage === 'time' ? 'time' : 'single',
    minutes: Number.isInteger(p.minutes) && p.minutes > 0 ? p.minutes : null, purchase: PURCHASES.includes(p.purchase) ? p.purchase : 'either',
    currency: CURRENCIES.includes(p.currency) ? p.currency : 'NOK', baseCategoryId: str(p.baseCategoryId), discounts, prices, mirror, confirmed,
    zoneAuthority: str(p.zoneAuthority),
    zones: Array.isArray(p.zones) ? p.zones.filter((z) => isObj(z) && typeof z.id === 'string' && z.id.includes(':FareZone:')).map((z) => ({ ...z, id: z.id, name: str(z.name) })) : [],
    zoneSteps: Array.isArray(p.zoneSteps) ? p.zoneSteps.map((v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null)) : [] };
}

/** Fares as read from the file: missing fields filled in, broken entries dropped; a field this Nepos does not know is kept
 *  (a later version may add fields; backlog 29). @param {any} value @returns {Fares} */
export function normalizeFares(value) {
  const v = isObj(value) ? value : {};
  return { ...v,
    categories: (Array.isArray(v.categories) ? v.categories : []).map(normalizeCategory).filter(/** @returns {c is RiderCategory} */ (c) => c != null),
    products: (Array.isArray(v.products) ? v.products : []).map(normalizeProduct).filter(/** @returns {p is FareProduct} */ (p) => p != null) };
}

/** @param {string} from @param {string} to */
export const pairKey = (from, to) => `${from}>${to}`;

/**
 * The stops of a table set's matrix: the stop rows of its first period's grid, a waiting stop's arrival row merged with its
 * departure row, rows without a stop ID left out. @param {any} rs @param {any} set @returns {MatrixStop[]}
 */
export function matrixStops(rs, set) {
  const per = (rs.periods ?? []).find((/** @type {any} */ p) => p.setId === set.id);
  const grid = per ? rs.grids?.[`${per.id}:${per.setId}`] : null;
  return (grid?.stops ?? []).filter((/** @type {any} */ s) => !s.isDwellArr && s.stopId).map((/** @type {any} */ s) => ({ stopId: s.stopId, name: s.name ?? '' }));
}

/** The matrix's identity: its stop IDs in row order. @param {MatrixStop[]} stops */
export const signature = (stops) => stops.map((s) => s.stopId).join('|');

/**
 * What cell (r, c) is: the price from stops[c] to stops[r]. A diagonal, a same-stop cell (a loop; no round trip, never
 * required), the lower triangle (forward in the table's direction) or the upper one.
 * @param {MatrixStop[]} stops @param {number} r @param {number} c
 * @returns {{ kind: 'diag' | 'same' | 'lower' | 'upper', from: string, to: string }}
 */
export function cellOf(stops, r, c) {
  const from = stops[c].stopId, to = stops[r].stopId;
  const kind = r === c ? 'diag' : from === to ? 'same' : c < r ? 'lower' : 'upper';
  return { kind, from, to };
}

/**
 * The other table set a square matrix shares with this one, or null: the line has exactly one outbound and one inbound set,
 * this is one of them, and the inbound's stops (by stop place) are the outbound's in reverse. Whether both carry the product
 * is for the caller. @param {any} rs @param {any} set @param {(s: MatrixStop) => string} stopPlaceOf
 */
export function squareMate(rs, set, stopPlaceOf) {
  const sets = rs.tableSets ?? [];
  const out = sets.filter((/** @type {any} */ s) => s.direction === 'outbound'), inb = sets.filter((/** @type {any} */ s) => s.direction === 'inbound');
  if (out.length !== 1 || inb.length !== 1 || (set !== out[0] && set !== inb[0])) return null;
  const o = matrixStops(rs, out[0]).map(stopPlaceOf), i = matrixStops(rs, inb[0]).map(stopPlaceOf);
  if (!o.length || o.length !== i.length || !o.every((x, n) => x === i[o.length - 1 - n])) return null;
  return set === out[0] ? inb[0] : out[0];
}

/** Every directed pair that needs a price: the lower cells that are not 'same' (and, in a square, the upper ones, which are the
 *  mate's pairs: cell (r, c) is from mateStops[n-1-c] to mateStops[n-1-r]), once each. `true` stands for a mate with the same stop IDs reversed.
 *  @param {MatrixStop[]} stops @param {MatrixStop[] | boolean | null} [mate] @returns {{ from: string, to: string }[]} */
export function requiredCells(stops, mate = null) {
  const n = stops.length;
  const mateStops = mate === true ? [...stops].reverse() : Array.isArray(mate) && mate.length === n ? mate : null;
  /** @type {Map<string, { from: string, to: string }>} */
  const seen = new Map();
  for (let r = 0; r < stops.length; r++) for (let c = 0; c < stops.length; c++) {
    const cell = cellOf(stops, r, c);
    let { from, to } = cell;
    if (cell.kind === 'upper' && mateStops) { from = mateStops[n - 1 - c].stopId; to = mateStops[n - 1 - r].stopId; }
    else if (cell.kind !== 'lower') continue;
    if (from === to) continue;
    const k = pairKey(from, to);
    if (!seen.has(k)) seen.set(k, { from, to });
  }
  return [...seen.values()];
}

/** red: a required price is missing; orange: complete, but the stops changed since the matrix was last accepted (or never);
 *  else ok. @param {FareProduct} product @param {MatrixStop[]} stops @param {string} key `${lineCode}|${setUid}` @param {MatrixStop[] | boolean | null} [mate] the square mate's stops @returns {MatrixStatus} */
export function matrixStatus(product, stops, key, mate = null) {
  if (requiredCells(stops, mate).some((p) => product.prices[pairKey(p.from, p.to)] == null)) return 'red';
  return product.confirmed[key] !== signature(stops) ? 'orange' : 'ok';
}

/** The product with a price set (two decimals); with mirror also the way back. An empty or invalid value deletes it.
 *  @param {FareProduct} product @param {string} from @param {string} to @param {number | null | undefined} value @param {{ mirror?: boolean }} [o] @returns {FareProduct} */
export function setPrice(product, from, to, value, { mirror = false } = {}) {
  const prices = { ...product.prices };
  const v = typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value * 100) / 100 : null;
  for (const k of mirror ? [pairKey(from, to), pairKey(to, from)] : [pairKey(from, to)]) { if (v == null) delete prices[k]; else prices[k] = v; }
  return { ...product, prices };
}

/** A discounted price in whole currency units, rounded half up (for positive prices). @param {number} base @param {number} percent */
export const derivedPrice = (base, percent) => Math.round((base * percent) / 100);

/** Categories a row may still pick: not the base, not in another discount row. @param {FareProduct} product @param {RiderCategory[]} categories @param {string} [rowId] */
export function unusedCategories(product, categories, rowId = '') {
  const used = new Set([product.baseCategoryId, ...product.discounts.filter((d) => d.id !== rowId).flatMap((d) => d.categoryIds)]);
  return categories.filter((c) => !used.has(c.id));
}

/** The base price of n zones: n beyond the last step uses the last ("N or more"); null when that step has no price. @param {FareProduct} product @param {number} n @returns {number | null} */
export function stepPrice(product, n) {
  const steps = product.zoneSteps ?? [];
  if (!steps.length || n < 1) return null;
  return steps[Math.min(n, steps.length) - 1] ?? null;
}

/**
 * Zones travelled between two stops: the borders crossed + 1 (the same zone is 1), by the shortest path over the zones'
 * neighbours; the best of all from/to combinations (a stop may lie in several zones). Null when they are not connected.
 * @param {string[]} fromZones @param {string[]} toZones @param {Map<string, string[]>} neighbours @returns {number | null}
 */
export function zoneCount(fromZones, toZones, neighbours) {
  const targets = new Set(toZones);
  if (!fromZones.length || !targets.size) return null;
  const seen = new Set(fromZones);
  let frontier = [...seen], n = 1;
  while (frontier.length) {
    if (frontier.some((z) => targets.has(z))) return n;
    /** @type {string[]} */ const next = [];
    for (const z of frontier) for (const m of neighbours.get(z) ?? []) if (!seen.has(m)) { seen.add(m); next.push(m); }
    frontier = next; n++;
  }
  return null;
}

/** red: no zones, no steps or an empty step; else ok. @param {FareProduct} product @returns {'red' | 'ok'} */
export function zoneStatus(product) {
  const steps = product.zoneSteps ?? [];
  return !(product.zones ?? []).length || !steps.length || steps.some((v) => v == null) ? 'red' : 'ok';
}
