// Analyse (spec 2026-10-31): one fact per trip, read from a line exactly as the export reads it (eachTrip: expanded
// blocks, the day code and the trip's own dates, variants). The receipt only adds these up; nothing here is a warning.
// km is known only when every leg has a link the export would write (isExportable): no straight-line estimates.
import { eachTrip } from '../link-pairs.js';
import { cancelledDays } from '../calendars.js';
import { isExportable } from '../link-state.js';
import { linkForTrip } from '../vehicle-links.js';
import { cellMinutes, minuteClock } from '../call-minutes.js';
import { profileFor } from '../../routing/profiles.js';
import { tripCo2 } from './emissions.js';

/** @typedef {{ stopId: string, arr: number, dep: number }} FactCall minutes from the start date's midnight (may pass 1440) */
/** @typedef {{ key: string, link?: string | null, km: number | null }} FactLeg key `${from}|${to}|${profile ?? 'none'}`; link: the saved link's key the trip's vehicle group used (key when it is the plain one) */
/**
 * @typedef {{ line: string, mode: string, profile: import('../../routing/profiles.js').Profile | null, days: string[],
 *   start: number, end: number, runMin: number, calls: FactCall[], legs: FactLeg[], km: number | null,
 *   setOperator?: string, stopPlaces: string[], fuel: string, seats: number | null, lowFloor: boolean | null, booked: boolean,
 *   co2: import('./emissions.js').TripCo2 }} TripFact
 * lowFloor null: the trip has no vehicle, so it is not known. co2: the trip's tailpipe CO₂ in grams, or why there is none (backlog 110)
 */

/** A cell's clock: day offset, hours and minutes. @param {any} cell */
const clock = (cell) => cellMinutes(cell);

/**
 * @param {string} code @param {any} rs the line as it is now
 * @param {{ calendars: import('../calendars.js').Calendar[], quayInfo: Map<string, any>,
 *   links: Record<string, import('../link-state.js').SavedLink> | undefined, vehicles: { name: string, fuelType?: string, seats?: number | null, lowFloor?: boolean, transportMode?: string }[],
 *   co2Tables?: import('./emissions.js').Co2Tables }} ctx
 *   links: the line's routed links by key. co2Tables: the CO₂ factor tables (default: the shipped ones; tests pass their own)
 * @returns {TripFact[]}
 */
export function lineFacts(code, rs, { calendars, quayInfo, links, vehicles, co2Tables }) {
  /** The own operator of each table set (the export writes it on the set's trips): '' when it has none. @type {Map<number, string>} */
  const setOperators = new Map((rs?.tableSets ?? []).map((/** @type {any} */ s) => [s.id, s.operator && s.operator !== '-1' ? String(s.operator) : '']));
  const mode = rs?.mode || '';
  const profile = profileFor(rs?.mode ?? '', rs?.submode ?? '');
  /** @type {TripFact[]} */
  const out = [];
  eachTrip(rs, { calendars }, (stops, _uid, { col, days: planned, setId }) => {
    // a cancelled day counts as if it was never planned (user 2026-12-23): the export still writes it as a cancellation
    const gone = cancelledDays(col);
    const days = gone.size ? planned.filter((d) => !gone.has(d)) : planned;
    if (!days.length || stops.length < 2) return;
    // A time far earlier than the one before is past midnight without a day offset (one reading for every page, call-minutes.js)
    const at = minuteClock();
    /** @type {FactCall[]} */
    const calls = stops.map((c) => {
      const arr = at(clock(c.arrCell ?? c.depCell));
      const dep = c.arrCell ? at(clock(c.depCell)) : arr;
      return { stopId: c.stopId, arr, dep };
    });
    /** @type {FactLeg[]} */
    const legs = [];
    for (let i = 1; i < calls.length; i++) {
      const key = `${calls[i - 1].stopId}|${calls[i].stopId}|${profile ?? 'none'}`;
      // a trip that calls twice in a row at one stop (another row between the two) goes nowhere: 0 km, no link needed
      if (calls[i - 1].stopId === calls[i].stopId) { legs.push({ key, km: 0 }); continue; }
      // the trip's vehicle group picks the route (backlog 93)
      const { key: used, link: saved } = profile ? linkForTrip(key, String(col.vehicle ?? ''), links ?? {}, { vehicles, lineMode: mode }) : { key: null, link: null };
      const ok = !!used && !!saved && isExportable(used, saved, quayInfo);
      legs.push({ key, link: ok ? used : null, km: ok ? /** @type {any} */ (saved).distanceM / 1000 : null });
    }
    const known = legs.every((l) => l.km != null);
    const v = col.vehicle ? vehicles.find((x) => x.name === col.vehicle) : undefined;
    const start = calls[0].dep, end = calls[calls.length - 1].arr;
    const km = known ? legs.reduce((n, l) => n + /** @type {number} */ (l.km), 0) : null;
    out.push({ line: code, mode, profile, days, start, end, runMin: end - start, calls, legs, km, setOperator: setOperators.get(setId) ?? '',
      stopPlaces: [...new Set(calls.map((c) => quayInfo.get(c.stopId)?.stopPlaceId ?? c.stopId))],
      fuel: v?.fuelType ?? '', seats: v?.seats ?? null, lowFloor: v ? v.lowFloor === true : null,
      booked: !!(rs.booking || col.booking || stops.some((c) => c.depCell?.booking || c.arrCell?.booking)),
      co2: tripCo2({ km, hasVehicle: !!v, mode: v?.transportMode || mode, fuel: v?.fuelType ?? '', seats: v?.seats ?? null }, co2Tables) });
  });
  return out;
}
