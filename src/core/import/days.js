// Each imported trip's operating dates (import design §2.4: days are exact): its DayTypes' dates and its dated trips.
// A DayType's dates: the days of its periods on its weekdays (every day when it names none), plus single dates and
// OperatingDays, minus every assignment that says it is not available. A dated trip that is cancelled or replaced does
// not run that day; its replacement does. Pure.
import { lookup, dayAssignmentsOf } from './read.js';
import { addDays, weekdayOf } from '../calendars.js';

/** @type {WeakMap<import('./read.js').Scope, Map<string, string[]>>} */
const memo = new WeakMap();

/**
 * @param {import('./read.js').Scope} scope @param {string} id a DayType ID
 * @returns {string[]} sorted YYYYMMDD
 */
export function dayTypeDates(scope, id) {
  let known = memo.get(scope);
  if (!known) memo.set(scope, (known = new Map()));
  const hit = known.get(id);
  if (hit) return hit;
  const dt = lookup(scope, 'dayTypes', id);
  const weekdays = dt?.weekdays ? new Set(dt.weekdays) : null;
  /** @type {Set<string>} */ const on = new Set();
  /** @type {Set<string>} */ const off = new Set();
  for (const a of dayAssignmentsOf(scope, id)) {
    const into = a.available ? on : off;
    if (a.date) into.add(a.date);
    else if (a.day) { const d = lookup(scope, 'operatingDays', a.day); if (d) into.add(d); }
    else if (a.period) {
      const p = lookup(scope, 'periods', a.period);
      if (!p?.from) continue;
      let i = 0;
      for (let d = p.from; d <= p.to; d = addDays(d, 1), i++) {
        if (p.bits && p.bits[i] !== '1') continue;
        if (!weekdays || weekdays.has(weekdayOf(d))) into.add(d);
      }
    }
  }
  const out = [...on].filter((d) => !off.has(d)).sort();
  known.set(id, out);
  return out;
}

/**
 * The periods cut short (a period that runs to the year 9999) that one of the line's trips runs on, by ID.
 * @param {import('./read.js').LineData} ld
 */
export function clippedPeriodsUsed(ld) {
  /** @type {Set<string>} */
  const clipped = new Set();
  for (let s = /** @type {import('./read.js').Scope | null} */ (ld.scope); s; s = s.parent) for (const p of s.clipped) clipped.add(p);
  if (!clipped.size) return [];
  /** @type {Set<string>} */
  const used = new Set();
  for (const t of ld.trips) for (const dt of t.dayTypes) for (const a of dayAssignmentsOf(ld.scope, dt)) if (a.available && a.period && clipped.has(a.period)) used.add(a.period);
  return [...used].sort();
}

/** The dated trips of a line file, by ServiceJourney. @param {import('./read.js').LineData} ld */
export function datedIndex(ld) {
  /** @type {Map<string, import('./read.js').DatedTrip[]>} */
  const map = new Map();
  for (const d of ld.dated) { const list = map.get(d.sj); if (list) list.push(d); else map.set(d.sj, [d]); }
  return map;
}

/**
 * @param {import('./read.js').LineData} ld @param {import('./read.js').Trip} trip @param {ReturnType<typeof datedIndex>} dated
 * @returns {{ dates: string[], weekdays: number[] | null, cancelled: number, replaced: number }} weekdays: the union of its DayTypes'
 *   DaysOfWeek, null when none names any; cancelled, replaced: dated trips skipped
 */
export function tripDays(ld, trip, dated) {
  /** @type {Set<string>} */ const dates = new Set();
  /** @type {Set<number> | null} */ let weekdays = null;
  for (const id of trip.dayTypes) {
    for (const d of dayTypeDates(ld.scope, id)) dates.add(d);
    const w = lookup(ld.scope, 'dayTypes', id)?.weekdays;
    if (w) { weekdays ??= new Set(); for (const x of w) weekdays.add(x); }
  }
  let cancelled = 0, replaced = 0;
  /** @type {string[]} */ const off = [];
  for (const d of dated.get(trip.id) ?? []) {
    const date = lookup(ld.scope, 'operatingDays', d.day);
    // A cancelled or replaced dated trip does not run that day, whatever its DayTypes say
    if (d.alteration === 'cancellation' || d.alteration === 'replaced') {
      if (d.alteration === 'cancellation') cancelled++; else replaced++;
      if (date) off.push(date);
      continue;
    }
    if (date) dates.add(date);
  }
  for (const d of off) dates.delete(d);
  return { dates: [...dates].sort(), weekdays: weekdays ? [...weekdays].sort((a, b) => a - b) : null, cancelled, replaced };
}
