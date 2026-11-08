// Calendars for an import batch (import design §6): suggestions from the dataset's planning periods, and how the trips'
// dates fall in the chosen calendars. A calendar is Nepos's own ({ id, name, ranges }). Pure.
import { lookup, dayAssignmentsOf } from './read.js';
import { calendarDays } from '../calendars.js';

/** A period is "big" when more than this share of the lines that use periods use it… */
export const BIG_SHARE = 0.25;
/** …or more than this share of their trips (a holiday timetable only the big lines run). */
export const BIG_TRIP_SHARE = 0.1;

/**
 * The big periods.
 * @param {Map<string, { lines: number, trips: number }>} use 'from|to' → how many lines and trips use it
 * @param {number} lines how many lines use any period @param {number} trips how many trips of those lines use any period
 * @returns {[string, string][]}
 */
export function bigPeriods(use, lines, trips) {
  return [...use].filter(([, n]) => n.lines >= 1 && (n.lines > lines * BIG_SHARE || n.trips > trips * BIG_TRIP_SHARE))
    .map(([k]) => /** @type {[string, string]} */ (k.split('|'))).sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
}

/**
 * Groups of periods: periods that overlap (share a day) are one group, its days from the first to the last; periods that
 * only follow each other stay apart. So no date is in two groups, and a period inside another is covered by it.
 * @param {[string, string][]} periods inclusive YYYYMMDD
 * @returns {[string, string][]}
 */
export function groupPeriods(periods) {
  /** @type {[string, string][]} */
  const out = [];
  for (const [a, b] of [...periods].sort((x, y) => x[0].localeCompare(y[0]))) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) { if (b > last[1]) last[1] = b; } else out.push([a, b]);
  }
  return out;
}

/** dd.mm.yyyy @param {string} d */
const dmy = (d) => `${d.slice(6, 8)}.${d.slice(4, 6)}.${d.slice(0, 4)}`;

/**
 * The periods a line's trips use (available assignments): 'from|to' → how many of its trips use it; trips: how many use any.
 * @param {import('./read.js').LineData} ld @returns {{ use: Map<string, number>, trips: number }}
 */
export function linePeriods(ld) {
  /** @type {Map<string, string[]>} DayType → its periods */
  const of = new Map();
  /** @type {Map<string, number>} */ const use = new Map();
  let trips = 0;
  for (const t of ld.trips) {
    /** @type {Set<string>} */ const mine = new Set();
    for (const dt of t.dayTypes) {
      if (!of.has(dt)) {
        /** @type {string[]} */ const ps = [];
        for (const a of dayAssignmentsOf(ld.scope, dt)) {
          if (!a.available || !a.period) continue;
          const p = lookup(ld.scope, 'periods', a.period);
          if (p?.from) ps.push(`${p.from}|${p.to}`);
        }
        of.set(dt, ps);
      }
      for (const k of /** @type {string[]} */ (of.get(dt))) mine.add(k);
    }
    if (mine.size) trips++;
    for (const k of mine) use.set(k, (use.get(k) ?? 0) + 1);
  }
  return { use, trips };
}

/**
 * Suggested calendars: one per big group of the lines' planning periods. Lines with only dates suggest nothing.
 * @param {import('./read.js').LineData[]} lines
 * @returns {import('../calendars.js').Calendar[]}
 */
export function suggestCalendars(lines) {
  return suggestFromPeriods(lines.map(linePeriods));
}

/**
 * The same, from each line's periods (linePeriods), so a large dataset need not be held in memory at once.
 * @param {{ use: Map<string, number>, trips: number }[]} perLine
 * @returns {import('../calendars.js').Calendar[]}
 */
export function suggestFromPeriods(perLine) {
  /** @type {Map<string, { lines: number, trips: number }>} */ const use = new Map();
  let lines = 0, trips = 0;
  for (const p of perLine) {
    if (p.use.size) lines++;
    trips += p.trips;
    for (const [k, n] of p.use) { const u = use.get(k) ?? { lines: 0, trips: 0 }; u.lines++; u.trips += n; use.set(k, u); }
  }
  return groupPeriods(bigPeriods(use, lines, trips)).map(([a, b]) => ({ id: crypto.randomUUID(), name: `${dmy(a)}–${dmy(b)}`, ranges: [[a, b]] }));
}

/**
 * Where the trips' dates fall in the chosen calendars (the batch step's rules).
 * @param {{ key: string, dates: string[] }[]} trips
 * @param {import('../calendars.js').Calendar[]} calendars
 */
export function calendarCoverage(trips, calendars) {
  /** @type {Map<string, string[]>} date → the calendars it is in */
  const of = new Map();
  for (const c of calendars) for (const d of calendarDays(c)) { const list = of.get(d); if (list) list.push(c.id); else of.set(d, [c.id]); }
  /** @type {Map<string, number>} */ const twice = new Map(), outside = new Map();
  /** @type {string[]} */ const none = [], partial = [];
  /** @type {Map<string, string[]>} trip → its calendars, in the order given */
  const perTrip = new Map();
  for (const t of trips) {
    /** @type {Set<string>} */ const mine = new Set();
    let out = 0;
    for (const d of t.dates) {
      const cs = of.get(d);
      if (!cs) { out++; outside.set(d, (outside.get(d) ?? 0) + 1); continue; }
      if (cs.length > 1) twice.set(d, (twice.get(d) ?? 0) + 1);
      for (const c of cs) mine.add(c);
    }
    if (!mine.size) none.push(t.key);
    else if (out) partial.push(t.key);
    perTrip.set(t.key, calendars.map((c) => c.id).filter((id) => mine.has(id)));
  }
  return {
    calendarOf: of,
    twice: [...twice].sort().map(([date, n]) => ({ date, calendars: /** @type {string[]} */ (of.get(date)), trips: n })),
    outside: [...outside].sort().map(([date, n]) => ({ date, trips: n })),
    none, partial, perTrip,
  };
}
