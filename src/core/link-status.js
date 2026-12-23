// A link's status, computed live and cheaply, without routing (spec §6): routed, not routed, imported (a route that came
// with a dataset: exported as it is, a warning until kept or routed again), or out of date (a Quay has moved more than
// 5 m since it was routed or imported). Newer map data is only a notice in the session, never a status. Pure.
import { linkMoved, hasRoute, tooFar, IMPORTED } from './link-state.js';
import { eachTrip, quayRef } from './link-pairs.js';
import { isRoutedLine, profileFor } from '../routing/profiles.js';
import { groupOf, groupKey } from './vehicle-limits.js';
import { linkFor } from './vehicle-links.js';

/** @typedef {'routed' | 'not-routed' | 'out-of-date' | 'imported'} LinkStatus */

/**
 * @param {string} key fromQuay|toQuay|profile @param {import('./link-state.js').SavedLink | undefined} link
 * @param {Map<string, any>} quayInfo @returns {LinkStatus}
 */
export function linkStatus(key, link, quayInfo) {
  if (!link || !hasRoute(link) || tooFar(key, link, quayInfo)) return 'not-routed'; // a stop over 100 m from it: Entur refuses it (review 34)
  if (linkMoved(key, link, quayInfo)) return 'out-of-date';
  return link.status === IMPORTED ? 'imported' : 'routed';
}

/**
 * The pairs a line needs, by status, once per vehicle group through the link the group uses (design 2026-11-03 §7);
 * none for a line that is not routed.
 * @param {any} rs @param {import('../project/links-store.js').LineLinks | undefined} lineLinks
 * @param {{ calendars: import('./calendars.js').Calendar[], quayInfo: Map<string, any>, vehicles?: any[] }} ctx
 */
export function lineLinkSummary(rs, lineLinks, { calendars, quayInfo, vehicles = [] }) {
  const sum = { pairs: 0, routed: 0, notRouted: 0, outOfDate: 0, imported: 0 };
  if (!isRoutedLine(rs)) return sum;
  const profile = /** @type {import('../routing/profiles.js').Profile} */ (profileFor(rs?.mode ?? '', rs?.submode ?? ''));
  /** @type {Set<string>} */
  const seen = new Set();
  eachTrip(rs, { calendars }, (calls, _uid, trip) => {
    const g = profile === 'bus' ? groupOf(String(trip.col?.vehicle ?? ''), vehicles) : {};
    for (let i = 1; i < calls.length; i++) {
      if (calls[i - 1].stopId === calls[i].stopId) continue;
      const from = quayRef(calls[i - 1].stopId, quayInfo), to = quayRef(calls[i].stopId, quayInfo);
      if (!from || !to) continue;
      const pair = `${from.quayId}|${to.quayId}|${profile}`, id = `${pair}#${groupKey(g)}`;
      if (seen.has(id)) continue;
      seen.add(id);
      sum.pairs++;
      const { key, link } = linkFor(pair, g, lineLinks?.links ?? {}, { lineMode: String(rs?.mode ?? '') });
      const s = key ? linkStatus(key, link ?? undefined, quayInfo) : 'not-routed';
      if (s === 'routed') sum.routed++;
      else if (s === 'out-of-date') sum.outOfDate++;
      else if (s === 'imported') sum.imported++;
      else sum.notRouted++;
    }
  });
  return sum;
}
