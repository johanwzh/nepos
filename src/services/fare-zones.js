// Entur's fare zones, from the stop register's read API: GET {baseUrl}/fare-zones, page by page (count, skip). Only what Nepos
// uses is kept: the polygons are dropped (the browser's storage is small, and nothing is drawn).

import { timedFetch } from './http.js';

const PAGE = 200;

/** @typedef {{ id: string, name: string, authority: string, neighbours: string[] }} FareZone */

/**
 * @param {{ baseUrl: string, clientName: string, fetch?: (url: string, init?: any) => Promise<any> }} opts
 * @returns {Promise<FareZone[]>}
 */
export async function fetchFareZones({ baseUrl, clientName, fetch: doFetch = timedFetch(60_000) }) {
  const base = baseUrl.replace(/\/$/, '');
  /** @type {FareZone[]} */
  const out = [];
  const seen = new Set();
  for (let skip = 0; ; skip += PAGE) {
    const res = await doFetch(`${base}/fare-zones?count=${PAGE}&skip=${skip}`, { headers: { 'ET-Client-Name': clientName, Accept: 'application/json' } });
    if (!res.ok) throw new Error(`Entur answered ${res.status}`);
    const page = await res.json();
    if (!Array.isArray(page)) throw new Error('Not a list of fare zones');
    let fresh = 0;
    for (const z of page) {
      if (typeof z?.id !== 'string') continue;
      if (seen.has(z.id)) continue;
      seen.add(z.id); fresh++;
      out.push({ id: z.id, name: z.name?.value ?? '', authority: z.transportOrganisationRef?.value?.ref ?? '',
        neighbours: (z.neighbours?.fareZoneRef ?? []).map((/** @type {any} */ r) => String(r.ref ?? '')).filter(Boolean) });
    }
    if (page.length < PAGE || fresh === 0) return out; // a page with nothing new: the server ignores skip
  }
}
