// Which stops a column (one trip) calls at, and which DayType it runs on — exactly as the export
// writes it. Shared by collect.js, line.js and the export check so they can never disagree.
import { rangeDays, unionDays, tripDays, addDays } from '../calendars.js';
import { cellToMins } from '../interpolate.js';
import { uuid5 } from '../uuid5.js';
import { UUID_PATTERN } from '../ern/serialize.js';

/**
 * A column's ServiceJourney ID: its #UID when it has one, else the old position-based ID. Here so the Knutepunkt links
 * (another line's trips) get the very IDs the line files write.
 * @param {string} cs @param {string} routeCode @param {any} col @param {number} di the table set's index @param {any} per @param {number} ci
 */
export const sjIdFor = (cs, routeCode, col, di, per, ci) => (col?.uid && UUID_PATTERN.test(col.uid) ? `${cs}:ServiceJourney:${col.uid}` : `${cs}:ServiceJourney:${routeCode}-${di}-${per.id}-${ci}`);

/** A variant's ServiceJourney ID: the usual one keeps the column's, the others are derived from it. @param {string} cs @param {string} base @param {{ calls: any[], main: boolean }} v */
export const variantSjIdOf = (cs, base, v) => (v.main ? base : `${cs}:ServiceJourney:${uuid5(`${base}|calls:${v.calls.map((c) => c.ri).join(',')}`)}`);

/** The call of a variant at a grid row: the call on that row, or the one whose arrival time is on it (a waiting stop). @param {{ ri: number, arrCell?: any }[]} calls @param {number} ri */
export const callAt = (calls, ri) => calls.findIndex((c) => c.ri === ri || (c.arrCell && c.ri - 1 === ri));

/**
 * The journeys an interchange joins on the target side (review 28, B-5): each variant of the target trip that calls at the target row and
 * runs on the day the connection is made, not just the first that calls there. The connection is made the same day, or the next when the
 * target leaves earlier in the day than the feeder arrives (ceil of the difference in days: a night trip that began the day before counts too).
 * @param {{ calls: any[], days: string[] }} from the feeder's variant @param {number} k its call at the interchange
 * @param {{ calls: any[], days: string[] }[]} tgtVariants @param {number} targetR
 * @returns {{ variant: { calls: any[], days: string[], main: boolean }, k: number }[]}
 */
export function interchangeTargets(from, k, tgtVariants, targetR) {
  const arr = cellToMins(from.calls[k]?.arrCell) ?? cellToMins(from.calls[k]?.depCell);
  return tgtVariants.flatMap((variant) => {
    const tk = callAt(variant.calls, targetR);
    if (tk < 0) return [];
    const dep = cellToMins(variant.calls[tk].depCell) ?? cellToMins(variant.calls[tk].arrCell);
    const shift = arr != null && dep != null ? Math.ceil((arr - dep) / 1440) : 0;
    const there = new Set(variant.days);
    return from.days.some((d) => there.has(addDays(d, shift))) ? [{ variant: /** @type {any} */ (variant), k: tk }] : [];
  });
}

/** @param {any} cell */
const timed = (cell) => !!cell?.time && cell.time !== '|';

/**
 * The calls of one trip. A dwell arrival row (same stop as the row below) is folded into the
 * departure row's call where the departure row has a time in this column; otherwise it is an
 * ordinary call. Rows without a time or without a stop ID are not calls.
 * @param {{ stops: any[] }} grid
 * @param {{ cells: any[] }} col
 * @returns {{ ri: number, stopId: string, name: string, arrCell: any, depCell: any }[]}
 */
export function journeyStops(grid, col) {
  const calls = [];
  let pendingArrival = null;
  for (let ri = 0; ri < grid.stops.length; ri++) {
    const stop = grid.stops[ri];
    const cell = col.cells[ri];
    if (stop.isDwellArr && timed(col.cells[ri + 1])) {
      if (timed(cell)) pendingArrival = cell;
      continue;
    }
    if (!timed(cell)) { pendingArrival = null; continue; }
    const arrCell = pendingArrival;
    pendingArrival = null;
    if (stop.stopId == null || stop.stopId === '') continue;
    calls.push({ ri, stopId: String(stop.stopId), name: stop.name, arrCell, depCell: cell });
  }
  return calls;
}

/** A trip is exported when it calls at two or more stops. @param {{ stops: any[] }} grid @param {{ cells: any[] }} col */
export function isExportedTrip(grid, col) {
  return journeyStops(grid, col).length >= 2;
}

/**
 * Whether a route has at least one exported trip. With the project's calendars: one that runs on some day (a line where nothing runs
 * has nothing to export either, review 27).
 * @param {any} rs @param {import('../calendars.js').Calendar[]} [calendars]
 */
export function routeHasTrips(rs, calendars) {
  for (const per of rs?.periods ?? []) {
    const grid = rs.grids?.[`${per.id}:${per.setId}`];
    if (!grid) continue;
    const periodDays = calendars ? unionDays(calendars.filter((c) => (per.calendarIds ?? []).includes(c.id))) : null;
    if (grid.cols.some((/** @type {any} */ col) => isExportedTrip(grid, col) && (!periodDays || tripDays(periodDays, col).length))) return true;
  }
  return false;
}


/**
 * A trip split by the times switched off on some of its days (dates on a single time, "kjører ikke"):
 * the days with the same calls are one variant. The usual variant (all calls, else the one with the most
 * days) comes first and is marked main. "Kjører også" on a single time does nothing (the export check
 * warns). Without such dates: one variant with every call and every day.
 * @param {{ stops: any[] }} grid @param {{ cells: any[] }} col @param {string[]} days the trip's operating days
 * @returns {{ calls: ReturnType<typeof journeyStops>, days: string[], main: boolean }[]}
 */
export function tripVariants(grid, col, days) {
  const calls = journeyStops(grid, col);
  const offOf = calls.map((c) => {
    /** @type {Set<string>} */
    const off = new Set();
    for (const cell of [c.arrCell, c.depCell]) for (const r of cell?.dates ?? []) if (!r.on) for (const d of rangeDays(r)) off.add(d);
    return off;
  });
  if (!days.length || offOf.every((s) => !s.size)) return [{ calls, days, main: true }];
  /** @type {Map<string, { idx: number[], days: string[] }>} */
  const groups = new Map();
  for (const d of days) {
    const idx = calls.map((_, i) => i).filter((i) => !offOf[i].has(d));
    const key = idx.join(',');
    if (!groups.has(key)) groups.set(key, { idx, days: [] });
    /** @type {any} */ (groups.get(key)).days.push(d);
  }
  const full = calls.map((_, i) => i).join(',');
  const list = [...groups].map(([key, g]) => ({ key, calls: g.idx.map((i) => calls[i]), days: g.days }));
  const mainKey = groups.has(full) ? full : list.reduce((a, b) => (b.days.length > a.days.length ? b : a)).key;
  list.sort((a, b) => (a.key === mainKey ? -1 : b.key === mainKey ? 1 : 0));
  return list.map((v) => ({ calls: v.calls, days: v.days, main: v.key === mainKey }));
}
