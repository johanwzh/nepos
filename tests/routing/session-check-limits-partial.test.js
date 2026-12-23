// One link that cannot be placed must not throw away the limits found for the others (review 70, F-18d).
import { describe, it, expect, vi } from 'vitest';
import { createRoutingSession } from '../../src/routing/session.js';
import { encodePolyline } from '../../src/routing/geometry.js';

const QUAYS = new Map([['NSR:Quay:1', { lon: 11.0, lat: 59.0 }], ['NSR:Quay:2', { lon: 11.01, lat: 59.0 }], ['NSR:Quay:3', { lon: 11.02, lat: 59.0 }]]);
const P12 = 'NSR:Quay:1|NSR:Quay:2|bus', P23 = 'NSR:Quay:2|NSR:Quay:3|bus';
const VEHICLES = [{ name: 'TB', height: 4, width: null, length: null, weight: null }];
const CAL = [{ id: 'c', name: 'Jan', ranges: /** @type {[string, string][]} */ ([['20260101', '20260131']]) }];
const MANIFEST = { format: '2', set: 'road', built: '2026-11-01T00:00:00Z', dataDate: '', tileLon: 0.25, tileLat: 0.125, tiles: {} };
const H37 = { height: { kind: 'height', value: 3.7, way: 77, road: 'Matrandvegen', at: [11.007, 59.0] } };
const seg = (/** @type {number} */ x0, /** @type {number} */ x1) => /** @type {[number, number][]} */ ([[x0, 59.0], [(x0 + x1) / 2, 59.0], [x1, 59.0]]);
const saved = (/** @type {[number, number][]} */ coords) => ({ polyline: encodePolyline(coords, 6), precision: 6, distanceM: 600, status: 'OK', from: coords[0], to: coords[2], seconds: 60 });

function line() {
  const stops = ['NSR:Quay:1', 'NSR:Quay:2', 'NSR:Quay:3'].map((stopId, i) => ({ name: `S${i}`, stopId, isDwellArr: false }));
  const cols = [{ uid: 't0', dayCode: 'D', vehicle: 'TB', cells: [{ time: '0700', dayOffset: 0 }, { time: '0710', dayOffset: 0 }, { time: '0720', dayOffset: 0 }] }];
  return { mode: 'bus', submode: 'localBus', tableSets: [{ id: 0, name: 'T' }], periods: [{ id: 0, setId: 0, calendarIds: ['c'] }], grids: { '0:0': { stops, cols } } };
}

describe('checkLimits with one link that fails', () => {
  it('records the limits of the other link', async () => {
    const place = vi.fn()
      .mockRejectedValueOnce(new Error('tile broken'))
      .mockResolvedValue({ limits: H37, matched: true });
    const router = { has: () => true, addTiles: vi.fn(async () => []), route: vi.fn(), place };
    const tiles = { open: vi.fn(async () => ({ manifest: MANIFEST, newer: false })), loadTile: vi.fn(async () => new ArrayBuffer(0)),
      stats: () => ({ downloaded: 0, bytes: 0, cached: 0 }), published: vi.fn(async () => MANIFEST), saved: async () => {} };
    const s = createRoutingSession({ code: 'L1', rs: line(), setId: 0, calendars: CAL, quayInfo: QUAYS, vehicles: VEHICLES,
      lineLinks: { version: 1, line: 'L1', links: { [P12]: saved(seg(11.0, 11.01)), [P23]: saved(seg(11.01, 11.02)) }, snaps: {} },
      router: /** @type {any} */ (router), tiles: /** @type {any} */ (tiles), now: () => new Date('2026-11-03T12:00:00Z') });
    const file = /** @type {any} */ (await s.checkLimits());
    expect(place).toHaveBeenCalledTimes(2);
    expect(file).not.toBeNull();
    const withLimits = [P12, P23].filter((k) => file.links[k].limits);
    expect(withLimits).toHaveLength(1);
  });
});
