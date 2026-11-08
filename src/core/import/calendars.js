// Calendars for an import batch (import design §6): suggestions from the dataset's planning periods, and how the trips'
// dates fall in the chosen calendars. A calendar is Nepos's own ({ id, name, ranges }). Pure.
import { lookup, dayAssignmentsOf } from './read.js';
import { addDays, calendarDays } from '../calendars.js';

/** A period is "big" when more than this share of the lines that use periods use it. */
export const BIG_SHARE = 0.25;

/**
 * The periods used by more than a quarter of the lines.
 * @param {Map<string, number>} use 'from|to' → how many lines use it
 * @param {number} lines how many lines use any period
 * @returns {[string, string][]}
 */
export function bigPeriods(use, lines) {
  return [...use].filter(([, n]) => n >= 1 && n > lines * BIG_SHARE).map(([k]) => /** @type {[string, string]} */ (k.split('|'))).sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
}

/**
 * Overlapping periods split where they part: each piece is the days covered by the same periods, so no date is in two.
 * @param {[string, string][]} periods inclusive YYYYMMDD
 * @returns {[string, string][]}
 */
export function partitionPeriods(periods) {
  const cuts = [...new Set(periods.flatMap(([a, b]) => [a, addDays(b, 1)]))].sort();
  /** @type {{ from: string, to: string, cover: string }[]} */
  const pieces = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const from = cuts[i], to = addDays(cuts[i + 1], -1);
    const cover = periods.map(([a, b], j) => (a <= from && to <= b ? j : -1)).filter((j) => j >= 0).join(',');
    if (!cover) continue;
    const last = pieces[pieces.length - 1];
    if (last && last.cover === cover && addDays(last.to, 1) === from) last.to = to;
    else pieces.push({ from, to, cover });
  }
  return pieces.map((p) => [p.from, p.to]);
}

/** dd.mm.yyyy @param {string} d */
const dmy = (d) => `${d.slice(6, 8)}.${d.slice(4, 6)}.${d.slice(0, 4)}`;

/** The 'from|to' of every period a line's trips use (available assignments). @param {import('./read.js').LineData} ld */
export function linePeriods(ld) {
  /** @type {Set<string>} */ const out = new Set();
  /** @type {Set<string>} */ const seen = new Set();
  for (const t of ld.trips) for (const dt of t.dayTypes) {
    if (seen.has(dt)) continue;
    seen.add(dt);
    for (const a of dayAssignmentsOf(ld.scope, dt)) {
      if (!a.available || !a.period) continue;
      const p = lookup(ld.scope, 'periods', a.period);
      if (p?.from) out.add(`${p.from}|${p.to}`);
    }
  }
  return out;
}

/**
 * Suggested calendars: one per big group of the lines' planning periods. Lines with only dates suggest nothing.
 * @param {import('./read.js').LineData[]} lines
 * @returns {import('../calendars.js').Calendar[]}
 */
export function suggestCalendars(lines) {
  /** @type {Map<string, number>} */ const use = new Map();
  let users = 0;
  for (const ld of lines) {
    const ps = linePeriods(ld);
    if (ps.size) users++;
    for (const k of ps) use.set(k, (use.get(k) ?? 0) + 1);
  }
  return partitionPeriods(bigPeriods(use, users)).map(([a, b]) => ({ id: crypto.randomUUID(), name: `${dmy(a)}–${dmy(b)}`, ranges: [[a, b]] }));
}

/**
 * Where the trips' dates fall in the chosen calendars (the batch step's rules).
 * @param {{ key: string, dates: string[] }[]} trips
 * @param {import('../calendars.js').Calendar[]} calendars
 */
export function calendarCoverage(trips, calendars) {
  /** @type {Map<string, string[]>} date → the calendars it is in */
  const of = new Map();
  for (const c of calendars) for (const d of calendarDays(c)) of.set(d, [...(of.get(d) ?? []), c.id]);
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
