// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { loadAppMarkup } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell } from '../../src/ui/shell.js';
import { loadCachedFareZones, refreshFareZones, neighbourMap, FARE_ZONES_KEY } from '../../src/ui/fare-zones.js';

const page = [{ id: 'A:FareZone:1', name: { value: 'Ett' }, transportOrganisationRef: { value: { ref: 'A:Authority:1' } }, neighbours: { fareZoneRef: [{ ref: 'A:FareZone:2' }] } }];
const ok = async () => ({ ok: true, status: 200, json: async () => page });
const down = async () => { throw new Error('offline'); };

beforeEach(() => {
  loadAppMarkup();
  initShell();
  localStorage.clear();
  Object.assign(app, { fareZones: null, fareZonesStatus: 'idle', settings: { ...app.settings, stopPlacesUrl: 'https://x.test/read', clientName: '' } });
});

describe('fare zones in the app', () => {
  it('fetches, caches and reloads the cache', async () => {
    expect(await refreshFareZones({ fetch: ok })).toBe(true);
    expect(app.fareZonesStatus).toBe('ok');
    expect(app.fareZones?.zones.map((z) => z.id)).toEqual(['A:FareZone:1']);
    expect(JSON.parse(/** @type {string} */ (localStorage.getItem(FARE_ZONES_KEY))).zones).toHaveLength(1);
    app.fareZones = null;
    loadCachedFareZones();
    expect(app.fareZones?.zones).toHaveLength(1);
    expect(neighbourMap().get('A:FareZone:1')).toEqual(['A:FareZone:2']);
  });
  it('keeps the old copy when a fetch fails', async () => {
    await refreshFareZones({ fetch: ok });
    expect(await refreshFareZones({ fetch: down })).toBe(false);
    expect(app.fareZonesStatus).toBe('failed');
    expect(app.fareZones?.zones).toHaveLength(1);
  });
  it('shows loading while it fetches', async () => {
    let seen = '';
    await refreshFareZones({ fetch: async () => { seen = app.fareZonesStatus; return { ok: true, status: 200, json: async () => [] }; } });
    expect(seen).toBe('loading');
  });
});
