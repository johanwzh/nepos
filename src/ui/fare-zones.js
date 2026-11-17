// Entur's fare zones in the running app: a copy kept in this browser, fetched when a zone product first needs it or when the
// user asks (not at start). Same shape as the organisation register (org-register.js).
import { app } from './state.js';
import { refreshAll } from './shell.js';
import { fetchFareZones } from '../services/fare-zones.js';

export const FARE_ZONES_KEY = 'nepos.fareZones';
let loading = false;

export function loadCachedFareZones() {
  try {
    const value = JSON.parse(localStorage.getItem(FARE_ZONES_KEY) ?? 'null');
    if (value && typeof value.fetchedAt === 'string' && Array.isArray(value.zones)) { app.fareZones = value; app.fareZonesStatus = 'ok'; }
  } catch { /* no cache: fine */ }
}

/** Download the zones. One at a time; a failure keeps the previous copy. @param {{ fetch?: (url: string, init?: any) => Promise<any> }} [opts] */
export async function refreshFareZones({ fetch: doFetch } = {}) {
  if (loading) return false;
  loading = true;
  app.fareZonesStatus = 'loading';
  refreshAll();
  try {
    const zones = await fetchFareZones({ baseUrl: app.settings.stopPlacesUrl, clientName: app.settings.clientName || 'nepos-online', ...(doFetch ? { fetch: doFetch } : {}) });
    app.fareZones = { zones, fetchedAt: new Date().toISOString() };
    try { localStorage.setItem(FARE_ZONES_KEY, JSON.stringify(app.fareZones)); } catch { /* storage full or blocked */ }
    app.fareZonesStatus = 'ok';
    return true;
  } catch {
    app.fareZonesStatus = 'failed';
    return false;
  } finally {
    loading = false;
    refreshAll();
  }
}

/** Load the cache, and fetch when there is none (the first time a zone product is opened). */
export function ensureFareZones() {
  if (!app.fareZones) loadCachedFareZones();
  if (!app.fareZones && app.fareZonesStatus !== 'loading') void refreshFareZones();
}

/** The neighbours of each zone, for zoneCount. @returns {Map<string, string[]>} */
export function neighbourMap() {
  return new Map((app.fareZones?.zones ?? []).map((z) => [z.id, z.neighbours]));
}
