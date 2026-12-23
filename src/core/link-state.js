// Whether a saved link (a routed stop-to-stop leg) may be exported as a ServiceLink: routed, and its Quays still
// where they were when it was routed. Kept from 2.3 (2026-10-30) for the OSM graph-tile routing to come. Pure.
import { haversineM, decodePolyline } from '../routing/geometry.js';

/**
 * A routed link, by key fromQuay|toQuay|profile. polyline: Google's polyline coding (lat first) at 10^precision;
 * distanceM: along the network (ferry included); from, to: the Quays' positions [lon, lat] when it was routed.
 * 2.6 adds: ferryM, seconds (driving time by the router's cost), via (the user's waypoints [lon, lat]), roads (names
 * along it), flags ('detour', 'far-snap'), routedAt (ISO) and the tile build it was routed on. reviewed (routing editor,
 * 2026-10-31): Keep — the user checked the saved route against this road build and these Quay positions. 2.6.1 (design
 * 2026-11-03 §7): limits, the lowest along it (absent: routed before 2.6.1); uturn, the U-turn length it was routed with
 * (absent: the line's default); uturns, its U-turns; around (a variant), what made it go round; kept, the vehicle groups
 * the user accepted or kept it for.
 * @typedef {{ polyline: string, precision?: number, distanceM: number, status: string, from: [number, number], to: [number, number],
 *   ferryM?: number, seconds?: number, via?: [number, number][], roads?: string[], flags?: string[], routedAt?: string,
 *   tiles?: { set: string, built: string, dataDate: string, hashes: Record<string, string> },
 *   reviewed?: { built?: string, from?: [number, number], to?: [number, number] },
 *   limits?: import('./vehicle-limits.js').Limits, uturn?: number, uturns?: import('../routing/search.js').UTurn[],
 *   around?: import('./vehicle-limits.js').LimitAt[], kept?: string[] }} SavedLink
 */

/**
 * status 'OK': routed by Nepos's router (or imported and then kept). 'imported': a route that came with a NeTEx dataset
 * (its ServiceLink): drawn and exported as it is, but not made by the router, so shown as a warning until the user
 * keeps it (it becomes 'OK' without routing) or routes it again (the new route replaces it).
 */
export const IMPORTED = 'imported';

/** Has a saved route to draw and export: routed here or imported. @param {{ status?: string } | null | undefined} s */
export const hasRoute = (s) => s?.status === 'OK' || s?.status === IMPORTED;

/** A Quay moved further than this (NSR) makes the link out of date. */
export const MOVED_M = 5;

/**
 * Has NSR moved either Quay more than MOVED_M since the link was made? Unknown positions: no.
 * @param {string} key @param {SavedLink} s @param {Map<string, { lat: number | null, lon: number | null } | null | undefined>} quays
 */
export function quayMoved(key, s, quays) {
  const [fromId, toId] = key.split('|');
  for (const [id, saved] of /** @type {[string, [number, number]][]} */ ([[fromId, s.from], [toId, s.to]])) {
    const q = quays.get(id);
    if (q?.lat == null || q.lon == null) continue;
    if (haversineM([q.lon, q.lat], saved) > MOVED_M) return true;
  }
  return false;
}

/**
 * Out of date: a Quay moved since the link was routed, or since the user kept it there (Keep, routing editor
 * 2026-10-31: reviewed holds the positions it was checked at). @param {string} key @param {SavedLink} s @param {Map<string, any>} quays
 */
export function linkMoved(key, s, quays) {
  const r = s.reviewed;
  return quayMoved(key, r?.from || r?.to ? { ...s, from: r.from ?? s.from, to: r.to ?? s.to } : s, quays);
}

/** Antu's UnexpectedDistanceInServiceLinkValidator, the same for every mode: a stop over 20 m from its route is a warning, over 100 m an error. */
export const FAR_WARN_M = 20, FAR_MAX_M = 100;

/** @type {WeakMap<object, [[number, number], [number, number]] | null>} the first and last point of a saved line, once per link */
const ends = new WeakMap();
/** @param {SavedLink} s */
function lineEnds(s) {
  if (ends.has(s)) return ends.get(s) ?? null;
  const pts = s.polyline ? decodePolyline(s.polyline, s.precision ?? 6) : [];
  const e = pts.length ? /** @type {[[number, number], [number, number]]} */ ([pts[0], pts[pts.length - 1]]) : null;
  ends.set(s, e);
  return e;
}

/**
 * How far the saved line starts from its first stop and ends from its last, in metres: from the line's own geometry against the
 * Quay's NSR position, else the position the link was saved with (review 34: never the stored far-snap flag, imported routes have none and older ones were
 * flagged by older limits). Null for a link with no line. @param {string} key fromQuay|toQuay|profile @param {SavedLink} s @param {Map<string, any>} quays
 * @returns {{ from: number, to: number } | null}
 */
export function endGaps(key, s, quays) {
  const e = lineEnds(s);
  if (!e) return null;
  const [fromId, toId] = key.split('|');
  /** @param {string} id @param {[number, number] | undefined} saved @returns {[number, number] | null} */
  const at = (id, saved) => { const q = quays.get(id); return q?.lat != null && q.lon != null ? [q.lon, q.lat] : saved ?? null; };
  const a = at(fromId, s.from), b = at(toId, s.to);
  return { from: a ? haversineM(e[0], a) : 0, to: b ? haversineM(e[1], b) : 0 };
}

/** A route with a stop more than 100 m from it counts as not routed, whoever made it. @param {string} key @param {SavedLink} s @param {Map<string, any>} quays */
export function tooFar(key, s, quays) {
  const g = endGaps(key, s, quays);
  return !!g && Math.max(g.from, g.to) > FAR_MAX_M;
}

/** Exported as a ServiceLink: routed (OK) or imported, its Quays where they were, and its stops within 100 m of it. @param {string} key @param {SavedLink} s @param {Map<string, any>} quays */
export function isExportable(key, s, quays) {
  return hasRoute(s) && !linkMoved(key, s, quays) && !tooFar(key, s, quays);
}
