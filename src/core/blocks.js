// Virtual intervals (power tools spec 2026-10-24): a block is a parent column (a real trip) with
// `block = { every, span }`: an interval that divides 60 and the last departure, in minutes after the parent's first
// departure. Every trip in it is the parent shifted by n × every, up to and including span. Only the parent is stored;
// the grid shows band columns (minutes past the hour) and an end column (the last trip), and the export writes every
// trip. Everything is inherited from the parent; generated trips have no trip number (deprioritised, user).
import { uuid5 } from './uuid5.js';
import { effectiveTripNo, blockTripNo, isNumbering } from './trip-numbers.js';

export const INTERVALS = [60, 30, 20, 15, 12, 10, 6, 5, 4, 3, 2, 1];
/** The intervals a drag reaches: 1–6 band columns. */
export const DRAG_INTERVALS = [60, 30, 20, 15, 12, 10];
/** A new block's length: parent + 2 h. */
export const MIN_SPAN = 120;
/**
 * The shortest block (user 2026-10-24): an hour, or two intervals when that is longer — an hourly block needs 2 h
 * (06:05 | 05 | 08:05), every 5 min can end an hour after the first trip. @param {number} every
 */
export const minSpan = (every) => Math.max(60, 2 * every);
export const MAX_SPAN = 1439;

/** @param {any} c */
const timed = (c) => !!c?.time && c.time !== '|';
/** @param {any} c */
const abs = (c) => (c.dayOffset || 0) * 1440 + Number(c.time.slice(0, 2)) * 60 + Number(c.time.slice(2, 4));
/** @param {number} m */
const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}${String(m % 60).padStart(2, '0')}`;

/** Minutes (with day offset) of the earliest time in the column, or null. @param {{ cells: any[] }} col */
export function firstDeparture(col) {
  let best = null;
  for (const c of col.cells ?? []) if (timed(c)) { const m = abs(c); if (best === null || m < best) best = m; }
  return best;
}

/** Whether a block is one Nepos can hold. @param {any} block */
export const validBlock = (block) => !!block && INTERVALS.includes(block.every) && Number.isInteger(block.span)
  && block.span >= minSpan(block.every) && block.span <= MAX_SPAN && block.span % block.every === 0;

/**
 * A copy of the column with every time moved by `offset` minutes (day offsets follow); no block, no trip number.
 * @param {any} col @param {number} offset
 */
function shifted(col, offset, base = baseMinutes(col)) {
  const { block: _block, tripNo: _tripNo, cells, ...rest } = col;
  const copy = plainCopy(rest);
  copy.cells = (cells ?? []).map((/** @type {any} */ c, /** @type {number} */ i) => {
    if (base[i] === null) return plainCopy(c);
    const v = /** @type {number} */ (base[i]) + offset;
    const d = Math.floor(v / 1440);
    return { ...plainCopy(c), time: hhmm(v - d * 1440), dayOffset: d, interchange: null, hubLink: null };
  });
  return copy;
}

/** Each cell's time in minutes (with day offset), null where it has none: worked out once per block. @param {any} col */
const baseMinutes = (col) => (col.cells ?? []).map((/** @type {any} */ c) => (timed(c) ? abs(c) : null));

/**
 * A deep copy of plain data, as JSON would make it (undefined fields left out, null kept) but without the text round
 * trip: a block of 1 321 trips was copied through JSON on every check (backlog 96). @param {any} v @returns {any}
 */
function plainCopy(v) {
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map((x) => (x === undefined ? null : plainCopy(x)));
  /** @type {Record<string, any>} */
  const out = {};
  for (const k in v) if (v[k] !== undefined && typeof v[k] !== 'function') out[k] = plainCopy(v[k]);
  return out;
}

/** A generated trip's uid: stable per parent and offset, a real UUID (NeTEx ids). @param {any} col @param {number} offset */
const tripUid = (col, offset) => uuid5(`${col.uid}|+${offset}`);

/**
 * A uid not in `used` (then added): a generated trip whose id a real column already has (one kept from an earlier
 * Unpack) gets another derived id, so the export never writes the same ServiceJourney id twice.
 * @param {string} uid @param {Set<string>} used
 */
export function freeUid(uid, used) {
  let id = uid;
  for (let n = 2; used.has(id); n++) id = uuid5(`${uid}|${n}`);
  used.add(id);
  return id;
}

/** The generated trips (not the parent), the end last. @param {any} col @returns {any[]} */
export function blockTrips(col) {
  if (!validBlock(col.block)) return [];
  const out = [];
  const base = baseMinutes(col);
  for (let off = col.block.every; off <= col.block.span; off += col.block.every) {
    const trip = shifted(col, off, base);
    trip.uid = tripUid(col, off);
    out.push(trip);
  }
  return out;
}

/**
 * The band columns: one per departure in the hour (the trip `every`, 2·every … 60 minutes on), showing the minutes
 * past the hour; under 10 minutes one collapsed column. @param {any} col @returns {any[]}
 */
export function bandColumns(col) {
  if (!validBlock(col.block)) return [];
  const { every } = col.block;
  const first = firstDeparture(col) ?? 0;
  if (every < 10) return [{ ...shifted(col, every), uid: uuid5(`${col.uid}|band`), virt: 'band', of: col.uid, every }];
  const out = [];
  for (let off = every; off <= 60; off += every) out.push({ ...shifted(col, off), uid: uuid5(`${col.uid}|band|${off}`), virt: 'band', of: col.uid, minute: (first + off) % 60, k: off / every });
  return out;
}

/** The end column: the last trip, shown in full. @param {any} col */
export function endColumn(col) {
  return { ...shifted(col, col.block.span), uid: tripUid(col, col.block.span), virt: 'end', of: col.uid, k: col.block.span / col.block.every };
}

/**
 * Remap every interchange target through `map` (old index → new index; undefined drops the interchange).
 * @param {any[]} cols @param {(i: number) => number | undefined} map
 */
function remapTargets(cols, map) {
  for (const col of cols) for (const cell of col.cells ?? []) {
    if (!cell?.interchange) continue;
    const to = map(cell.interchange.targetC);
    if (to === undefined) cell.interchange = null; else cell.interchange.targetC = to;
  }
}

/** The grid's working copy: each block's band and end columns right after its parent. @param {any[]} cols */
export function withBlocks(cols) {
  /** @type {any[]} */
  const out = [];
  /** @type {number[]} */
  const at = [];
  for (const col of cols) {
    at.push(out.length);
    out.push(col);
    if (validBlock(col.block)) out.push(...bandColumns(col), endColumn(col));
  }
  remapTargets(out.filter((c) => !c.virt), (i) => at[i]);
  return out;
}

/** The stored columns: the virtual ones taken away. @param {any[]} cols */
export function withoutBlocks(cols) {
  /** @type {(number | undefined)[]} */
  const to = [];
  let n = 0;
  for (const col of cols) to.push(col.virt ? undefined : n++);
  const out = cols.filter((c) => !c.virt);
  remapTargets(out, (i) => to[i]);
  return out;
}

/** Clamp to the limits and round up to the band (down when that passes the maximum). @param {number} every @param {number} span */
export function snapSpan(every, span) {
  const s = Math.min(MAX_SPAN, Math.max(minSpan(every), span));
  const up = Math.ceil(s / every) * every;
  return up <= MAX_SPAN ? up : Math.floor(MAX_SPAN / every) * every;
}

/** Interchanges stay out of blocks this round: not from the column, not to it. @param {any[]} cols @param {number} ci */
export function canBeBlock(cols, ci) {
  if ((cols[ci]?.cells ?? []).some((/** @type {any} */ c) => c?.interchange)) return false;
  return !cols.some((col) => (col.cells ?? []).some((/** @type {any} */ c) => c?.interchange?.targetC === ci));
}

/**
 * What a drag of `steps` column widths means: 1 the dialog, 2–7 a band of 1–6 columns, more asks how often.
 * @param {number} steps
 * @returns {{ kind: 'none' } | { kind: 'dialog' } | { kind: 'band', every: number } | { kind: 'ask' }}
 */
export function dragResult(steps) {
  if (steps <= 0) return { kind: 'none' };
  if (steps === 1) return { kind: 'dialog' };
  if (steps - 2 < DRAG_INTERVALS.length) return { kind: 'band', every: DRAG_INTERVALS[steps - 2] };
  return { kind: 'ask' };
}

/**
 * Every trip of a table in order: the real columns, then each block's generated trips (with `parentCi`, the parent's
 * index). Appended after the real columns, so stored interchange indices stay valid. @param {{ cols: any[] }} grid
 * @param {import('./trip-numbers.js').Numbering | null} [numbering] the table set's trip-number template
 */
export function tripCols(grid, numbering = null) {
  const num = isNumbering(numbering) && /** @type {any} */ (numbering).real > 0 ? numbering : null;
  // with a numbering (backlog 83) a real trip carries its effective number and a block's trips are numbered from it
  const real = grid.cols.filter((c) => !c.virt).map((c) => (num && c.tripNo ? { ...c, tripNo: effectiveTripNo(c.tripNo, num) } : c));
  const used = new Set(real.map((c) => c.uid));
  /** @type {any[]} */
  const gen = [];
  grid.cols.filter((c) => !c.virt).forEach((col, ci) => {
    blockTrips(col).forEach((trip, k) => {
      const tripNo = num ? blockTripNo(col.tripNo ?? '', num, k + 1) : '';
      gen.push({ ...trip, uid: freeUid(trip.uid, used), parentCi: ci, ...(tripNo ? { tripNo } : {}) });
    });
  });
  return gen.length ? [...real, ...gen] : real;
}

/**
 * A line's size as the export writes it, counted without expanding (backlog 96): its trips and their passing times
 * (timed cells), a block counting all its trips. What a line weighs in Nepos: the check works per trip and stop.
 * @param {any} rs @returns {{ trips: number, times: number }}
 */
export function lineSize(rs) {
  let trips = 0, times = 0;
  for (const g of Object.values(rs?.grids ?? {})) for (const col of /** @type {any} */ (g).cols ?? []) {
    if (col.virt) continue;
    const n = (col.cells ?? []).filter(timed).length;
    if (!n) continue;
    const k = validBlock(col.block) ? 1 + col.block.span / col.block.every : 1;
    trips += k;
    times += k * n;
  }
  return { trips, times };
}

/** Routes expandRoute made: expanding one again gives it back (one check passes its expansion on, backlog 96). */
const expanded = new WeakSet();

/** The route with every table's blocks expanded (tripCols); the route itself is not changed. @param {any} rs */
export function expandRoute(rs) {
  if (!rs?.grids || expanded.has(rs)) return rs;
  let any = false;
  /** @type {Record<string, any>} */
  const grids = {};
  for (const [k, g] of Object.entries(rs.grids)) {
    const setId = Number(k.split(':')[1]);
    const numbering = (rs.tableSets ?? []).find((/** @type {any} */ s) => s.id === setId)?.numbering ?? null;
    const cols = tripCols(/** @type {any} */ (g), numbering);
    if (cols.length !== /** @type {any} */ (g).cols.length || cols.some((c, i) => c !== /** @type {any} */ (g).cols[i])) any = true;
    grids[k] = { .../** @type {any} */ (g), cols };
  }
  if (!any) return rs; // nothing to expand: not marked, a block may be added to it later
  const out = { ...rs, grids };
  expanded.add(out);
  return out;
}
