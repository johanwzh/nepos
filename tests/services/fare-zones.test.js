import { describe, it, expect } from 'vitest';
import { fetchFareZones } from '../../src/services/fare-zones.js';

const zone = (/** @type {number} */ n) => ({ id: `AKT:FareZone:${n}`, name: { value: `Sone ${n}` }, transportOrganisationRef: { value: { ref: 'AKT:Authority:AKT_ID' } },
  neighbours: { fareZoneRef: [{ ref: `AKT:FareZone:${n + 1}` }] }, polygon: { huge: true } });

describe('fetchFareZones', () => {
  it('reads page by page until a short page, names the client and keeps only the slim fields', async () => {
    const calls = /** @type {{ url: string, headers: any }[]} */ ([]);
    const all = Array.from({ length: 250 }, (_, i) => zone(i + 1));
    const fn = async (/** @type {string} */ url, /** @type {any} */ init) => {
      calls.push({ url, headers: init.headers });
      const u = new URL(url);
      const skip = Number(u.searchParams.get('skip')), count = Number(u.searchParams.get('count'));
      return { ok: true, status: 200, json: async () => all.slice(skip, skip + count) };
    };
    const zones = await fetchFareZones({ baseUrl: 'https://x.test/read/', clientName: 'test-nepos', fetch: fn });
    expect(zones).toHaveLength(250);
    expect(calls.map((c) => new URL(c.url).searchParams.get('skip'))).toEqual(['0', '200']);
    expect(calls[0].url.startsWith('https://x.test/read/fare-zones?')).toBe(true);
    expect(calls[0].headers['ET-Client-Name']).toBe('test-nepos');
    expect(zones[0]).toEqual({ id: 'AKT:FareZone:1', name: 'Sone 1', authority: 'AKT:Authority:AKT_ID', neighbours: ['AKT:FareZone:2'] });
  });
  it('stops when a server ignores skip and sends the same full page again (review 70, F-18e)', async () => {
    let calls = 0;
    const page = Array.from({ length: 200 }, (_, i) => zone(i + 1));
    const fn = async () => { calls++; if (calls > 20) throw new Error('never ends'); return { ok: true, status: 200, json: async () => page }; };
    const zones = await fetchFareZones({ baseUrl: 'https://x.test', clientName: 'c', fetch: fn });
    expect(zones).toHaveLength(200);
    expect(calls).toBe(2);
  });
  it('fails on an error answer', async () => {
    await expect(fetchFareZones({ baseUrl: 'https://x.test', clientName: 'c', fetch: async () => ({ ok: false, status: 500 }) })).rejects.toThrow('500');
  });
});
