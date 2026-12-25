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
export const variantSjIdOf = (cs, base, v) => (v.main ? base : `${cs}:ServiceJourney:${uuid5(`${base}|calls:${v.calls.map(callKey).join(',')}`)}`);

/** A call in a variant ID: its row, and for a call made of the same stop twice or more in a row also where its arrival is (the second time alone has the row too). @param {{ ri: number, arrRi?: number, parts?: any[] }} c */
export const callKey = (c) => (c.parts ? `${c.ri}m${c.arrRi}` : String(c.ri));

/**
 * The call of a variant at a grid row: the call on that row, or the one whose arrival time is on it (a waiting stop, or the same stop twice in a row:
 * `arrRi` is the row of the arrival, next to the departure row or not).
 * @param {{ ri: number, arrRi?: number, parts?: { ri: number, arrRi?: number }[] }[]} calls @param {number} ri
 */
export const callAt = (calls, ri) => calls.findIndex((c) => c.ri === ri || c.arrRi === ri || !!c.parts?.some((p) => p.ri === ri || p.arrRi === ri));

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

/** @typedef {{ ri: number, arrRi?: number, destRi?: number, stopId: string, name: string, arrCell: any, depCell: any, parts?: Call[] }} Call */

/**
 * The calls of one trip. A dwell arrival row (same stop as the row below) is folded into the
 * departure row's call where the departure row has a time in this column; otherwise it is an
 * ordinary call. Rows without a time or without a stop ID are not calls. The same stop twice in a row (rows between them
 * passed or empty) is one call, see mergeSameStop.
 * @param {{ stops: any[] }} grid
 * @param {{ cells: any[] }} col
 * @returns {Call[]}
 */
export function journeyStops(grid, col) {
  /** @type {Call[]} */
  const calls = [];
  let pendingArrival = null, pendingRi = -1;
  for (let ri = 0; ri < grid.stops.length; ri++) {
    const stop = grid.stops[ri];
    const cell = col.cells[ri];
    if (stop.isDwellArr && timed(col.cells[ri + 1])) {
      if (timed(cell)) { pendingArrival = cell; pendingRi = ri; }
      continue;
    }
    if (!timed(cell)) { pendingArrival = null; continue; }
    const arrCell = pendingArrival, arrRi = pendingRi;
    pendingArrival = null;
    if (stop.stopId == null || stop.stopId === '') continue;
    calls.push({ ri, stopId: String(stop.stopId), name: stop.name, arrCell, depCell: cell, ...(arrCell ? { arrRi } : {}) });
  }
  return mergeSameStop(calls);
}

/**
 * The same stop twice in a row is one call (user 2026-12-25): two calls at one stop with no route between them make no sense, so they are the arrival
 * (the first time) and the departure (the second) of one stop, as on a waiting stop with two rows. The call sits on the second row (as a waiting
 * stop sits on its departure row) and says where its arrival is (`arrRi`: interchanges and destinations on that row belong to it). `parts` are the
 * calls it was made of: a date switched off on one of the times takes only that time away (tripVariants). No exception (user
 * 2026-12-25: Entur does not use round tours without intermediate stops): a trip with no other stop than this one is one stop, so no trip
 * (the one-stop error of the export check).
 * @param {Call[]} calls @returns {Call[]}
 */
function mergeSameStop(calls) {
  if (calls.length < 2) return calls;
  /** @type {Call[][]} */
  const runs = [];
  for (const c of calls) {
    const run = runs[runs.length - 1];
    if (run && run[0].stopId === c.stopId) run.push(c); else runs.push([c]);
  }
  return runs.map(mergeCalls);
}

/** One call from calls at the same stop in a row: the first time is its arrival, the last its departure. @param {Call[]} list @returns {Call} */
function mergeCalls(list) {
  if (list.length === 1) return list[0];
  const first = list[0], last = list[list.length - 1];
  return { ri: last.ri, arrRi: first.arrCell ? first.arrRi : first.ri, stopId: first.stopId, name: last.name, arrCell: first.arrCell ?? first.depCell, depCell: last.depCell,
    parts: list.flatMap((c) => c.parts ?? [c]), ...(last.destRi != null ? { destRi: last.destRi } : {}) };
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
  /** The days a call's own times are switched off. @param {Call} c */
  const offOfCall = (c) => {
    /** @type {Set<string>} */
    const off = new Set();
    for (const cell of [c.arrCell, c.depCell]) for (const r of cell?.dates ?? []) if (!r.on) for (const d of rangeDays(r)) off.add(d);
    return off;
  };
  // a call made of the same stop twice in a row (mergeSameStop) loses only the time that is off on a day, not the whole stop
  const offOf = calls.map((c) => (c.parts ? c.parts.map(offOfCall) : [offOfCall(c)]));
  if (!days.length || offOf.every((parts) => parts.every((s) => !s.size))) return [{ calls, days, main: true }];
  /** @type {Map<string, { picks: { i: number, js: number[] | null }[], days: string[] }>} */
  const groups = new Map();
  for (const d of days) {
    /** @type {{ i: number, js: number[] | null }[]} */
    const picks = [];
    calls.forEach((c, i) => {
      const parts = offOf[i];
      const js = parts.map((s, j) => (s.has(d) ? -1 : j)).filter((j) => j >= 0);
      if (js.length === parts.length) picks.push({ i, js: null }); else if (js.length) picks.push({ i, js });
    });
    const key = picks.map((p) => (p.js ? `${p.i}.${p.js.join('.')}` : String(p.i))).join(',');
    if (!groups.has(key)) groups.set(key, { picks, days: [] });
    /** @type {any} */ (groups.get(key)).days.push(d);
  }
  const full = calls.map((_, i) => i).join(',');
  // A call that keeps only some of its times keeps the row its destination was moved to (destRi); calls that become the same stop in a row
  // because a stop between them is off that day are one call (as in the main trip)
  const list = [...groups].map(([key, g]) => ({ key, days: g.days, calls: mergeSameStop(g.picks.map((p) => (p.js ? { ...mergeCalls(p.js.map((j) => /** @type {Call[]} */ (calls[p.i].parts)[j])), destRi: calls[p.i].ri } : calls[p.i]))) }));
  const mainKey = groups.has(full) ? full : list.reduce((a, b) => (b.days.length > a.days.length ? b : a)).key;
  list.sort((a, b) => (a.key === mainKey ? -1 : b.key === mainKey ? 1 : 0));
  return list.map((v) => ({ calls: v.calls, days: v.days, main: v.key === mainKey }));
}
