// The router makes no route to a stop more than 100 m from the road, for any mode (review 34, backlog 153: Entur rejects the import
// otherwise). 20 to 100 m is flagged.
import { describe, it, expect } from 'vitest';
import { createRouter } from '../../src/routing/router-core.js';
import { rulesFor } from '../../src/routing/rules.js';
import { legFlags } from '../../src/routing/flags.js';
import { tileOf, M_LAT, M_LON } from './helpers/graph.js';

const LAT = 59.91, LON = 10.75;
/** @returns {[number, number]} */
const P = (x, y) => [LON + x * M_LON, LAT + y * M_LAT];
const stop = (x, y) => ({ lon: P(x, y)[0], lat: P(x, y)[1] });
const road = () => tileOf({ nodes: [P(0, 0), P(3000, 0)], edges: [{ from: 0, to: 1, way: 1 }], names: [''] });
const ferry = () => tileOf({ nodes: [P(0, 0), P(3000, 0)], attrs: [{ cls: 4, ferry: true }], edges: [{ from: 0, to: 1 }] });

describe('the same two limits for every mode', () => {
  it('flags from 20 m, in every profile', () => {
    for (const p of ['bus', 'rail', 'tram', 'metro', 'ferry', 'cable']) expect(rulesFor(/** @type {any} */ (p)).farSnap, p).toBe(20);
  });
  it('legFlags: 20 m is fine, 21 m is flagged', () => {
    const leg = { metres: 1000, ferryMetres: 0, seconds: 0, coords: [], roads: [] };
    const a = { lon: LON, lat: LAT }, b = { lon: P(1000, 0)[0], lat: LAT };
    expect(legFlags(leg, a, b, { off: 20 })).toEqual([]);
    expect(legFlags(leg, a, b, { off: 21 })).toEqual(['far-snap']);
  });
});

describe('no route to a stop over 100 m from the road', () => {
  /** @param {'bus' | 'ferry'} profile @param {number} off */
  const routeWith = (profile, off) => {
    const router = createRouter(profile);
    router.addTiles([{ key: 't', buf: profile === 'ferry' ? ferry() : road() }]);
    return router.route([stop(500, -off), stop(2500, -5)]);
  };
  it('99 m: a route, flagged', () => {
    const r = routeWith('bus', 99);
    expect(r.ok).toBe(true);
    expect(r.ok && r.flags?.[0]).toContain('far-snap');
  });
  it('101 m: no route, naming the stop and the metres', () => {
    const r = routeWith('bus', 101);
    expect(r).toMatchObject({ ok: false, error: 'far-snap', point: 0 });
    expect(r.ok === false && /** @type {any} */ (r).metres).toBeGreaterThan(100);
  });
  it('the last stop too', () => {
    const router = createRouter('bus');
    router.addTiles([{ key: 't', buf: road() }]);
    expect(router.route([stop(500, -5), stop(2500, -150)])).toMatchObject({ ok: false, error: 'far-snap', point: 1 });
  });
  it('a ferry quay 120 m from the line gets none either', () => {
    expect(routeWith('ferry', 99).ok).toBe(true);
    expect(routeWith('ferry', 120)).toMatchObject({ ok: false, error: 'far-snap' });
  });
});
