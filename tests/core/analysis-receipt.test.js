// Analyse (spec 2026-10-31): the receipt adds the trip facts up — scope per mode, the routed network per routing
// profile, production split at today, per fuel, per day type. Missing data is an Ukjent row, never a warning.
import { describe, it, expect } from 'vitest';
import { receipt, inPeriod } from '../../src/core/analysis/receipt.js';

/** Consecutive dates from `from`, `n` of them (YYYYMMDD). */
function daysFrom(/** @type {string} */ from, /** @type {number} */ n) {
  const d = new Date(Date.UTC(+from.slice(0, 4), +from.slice(4, 6) - 1, +from.slice(6, 8)));
  return Array.from({ length: n }, (_, i) => { const x = new Date(d); x.setUTCDate(d.getUTCDate() + i); return x.toISOString().slice(0, 10).replace(/-/g, ''); });
}
/** @param {Partial<import('../../src/core/analysis/facts.js').TripFact>} o @returns {import('../../src/core/analysis/facts.js').TripFact} */
const fact = (o = {}) => ({ line: 'L1', mode: 'bus', profile: 'bus', days: daysFrom('20260105', 1), start: 420, end: 450, runMin: 30,
  calls: [], legs: [{ key: 'A|B|bus', km: 12 }], km: 12, stopPlaces: ['SP:A', 'SP:B'], fuel: 'diesel', seats: 50, lowFloor: false, booked: false, co2: { g: null, gPerKm: null, factor: '', missing: 'factor' }, ...o });
const ALL = { period: null, today: '20250101' };

describe('the receipt', () => {
  it('departures, hours and km add up; a trip with unknown km counts its departures and hours but no km', () => {
    const r = receipt([fact({ days: daysFrom('20260105', 10) }), fact({ days: daysFrom('20260105', 5), runMin: 60, end: 480, km: null, legs: [{ key: 'A|B|bus', km: null }] })], ALL);
    expect(r.production.planned).toEqual({ departures: 15, hours: 10, km: 120, unknownKmDepartures: 5 });
    expect(r.production.avgKmh).toBe(24);
    expect(r.scope.sum).toEqual({ lines: 1, trips: 2, departures: 15, stops: 2 });
  });

  it('a fact with no day in the period disappears from every block, Linjer included', () => {
    const r = receipt([fact({ days: daysFrom('20260105', 10) })], { period: { from: '20260201', to: '20260228' }, today: '20250101' });
    expect(r.scope.sum).toEqual({ lines: 0, trips: 0, departures: 0, stops: 0 });
    expect(r.scope.rows).toEqual([]);
    expect(r.dates.count).toBe(0);
    expect(r.fuel.rows).toEqual([]);
    expect(r.network.groups).toEqual([]);
    expect(r.production.avgKmh).toBeNull();
  });

  it('inPeriod keeps the days inside the period; null means everything', () => {
    const f = fact({ days: daysFrom('20260130', 4) });
    expect(inPeriod(f, { from: '20260201', to: '20260228' })).toEqual(['20260201', '20260202']);
    expect(inPeriod(f, null)).toHaveLength(4);
  });

  it('done and remaining split at today; today counts as remaining', () => {
    const r = receipt([fact({ days: daysFrom('20260110', 3) })], { period: null, today: '20260111' });
    expect(r.production.done.departures).toBe(1);
    expect(r.production.remaining.departures).toBe(2);
    expect(r.dates).toEqual({ first: '20260110', last: '20260112', count: 3 });
  });

  it('the same stop pair on two lines is one stretch, while each trip still counts its km', () => {
    const r = receipt([fact({ line: 'L1', km: 3, legs: [{ key: 'A|B|bus', km: 3 }], days: daysFrom('20260105', 2) }), fact({ line: 'L2', km: 3, legs: [{ key: 'A|B|bus', km: 3 }], days: daysFrom('20260105', 3) })], ALL);
    expect(r.network.sum).toEqual({ stretches: 1, km: 3 });
    expect(r.production.planned.km).toBe(15);
  });

  it('the network: a stretch is routed when any trip knows it; unrouted stretches are ukjent; no profile is its own group', () => {
    const r = receipt([fact({ legs: [{ key: 'A|B|bus', km: 3 }, { key: 'B|C|bus', km: null }], km: null }),
      fact({ mode: 'water', profile: 'ferry', legs: [{ key: 'X|Y|ferry', km: null }], km: null }), fact({ mode: '', profile: null, legs: [{ key: 'P|Q|none', km: null }], km: null })], ALL);
    expect(r.network.groups).toEqual([
      { profile: 'bus', routed: { stretches: 1, km: 3 }, unknown: 1 },
      { profile: 'ferry', routed: { stretches: 0, km: 0 }, unknown: 1 },
      { profile: '', routed: { stretches: 0, km: 0 }, unknown: 1 },
    ]);
    expect(r.network.sum).toEqual({ stretches: 1, km: 3 });
  });

  it('a stop place used by two modes counts under both and once in the sum', () => {
    const r = receipt([fact({ mode: 'bus', stopPlaces: ['SP:A', 'SP:B'] }), fact({ line: 'L2', mode: 'water', profile: 'ferry', stopPlaces: ['SP:B', 'SP:C'] })], ALL);
    expect(r.scope.rows.map((x) => [x.mode, x.stops])).toEqual([['bus', 2], ['water', 2]]);
    expect(r.scope.sum.stops).toBe(3);
  });

  it('scope rows by departures, the Ukjent mode last', () => {
    const r = receipt([fact({ mode: '', profile: null, days: daysFrom('20260105', 9) }), fact({ mode: 'bus', days: daysFrom('20260105', 2) }), fact({ line: 'L2', mode: 'water', days: daysFrom('20260105', 5) })], ALL);
    expect(r.scope.rows.map((x) => x.mode)).toEqual(['water', 'bus', '']);
  });

  it('every trip in exactly one fuel row; Ukjent last; seat-km unknown without seats', () => {
    const r = receipt([
      fact({ fuel: 'battery', seats: 40, days: daysFrom('20260105', 4) }),
      fact({ fuel: 'diesel', seats: null, days: daysFrom('20260105', 6) }),
      fact({ fuel: '', seats: null, days: daysFrom('20260105', 8) }),
      fact({ fuel: 'battery', seats: 40, km: null, legs: [{ key: 'A|B|bus', km: null }], days: daysFrom('20260105', 1), lowFloor: true, booked: true }),
    ], ALL);
    expect(r.fuel.rows.map((x) => x.fuel)).toEqual(['diesel', 'battery', '']);
    expect(r.fuel.rows.reduce((n, x) => n + x.departures, 0)).toBe(r.production.planned.departures);
    const battery = /** @type {any} */ (r.fuel.rows.find((x) => x.fuel === 'battery'));
    expect(battery).toEqual({ fuel: 'battery', departures: 5, hours: 2.5, km: 48, seatKm: 1920 });
    expect(r.fuel.rows.find((x) => x.fuel === 'diesel')?.seatKm).toBeNull();
    expect(r.fuel.rows.find((x) => x.fuel === '')?.seatKm).toBeNull();
    expect(r.fuel.sum).toEqual({ departures: 19, hours: 9.5, km: 216, seatKm: 1920 });
    expect(r.fuel.unknownKm).toEqual({ departures: 1, hours: 0.5 });
    expect(r.fuel).not.toHaveProperty('lowFloorShare');
  });

  it('Tilgjengelighet: low floor by known km (yes / no / unknown vehicle), booking by departures', () => {
    const r = receipt([
      fact({ lowFloor: true, days: daysFrom('20260105', 3) }), // 36 km
      fact({ lowFloor: false, days: daysFrom('20260105', 2), booked: true }), // 24 km, 2 booked departures
      fact({ lowFloor: null, days: daysFrom('20260105', 1) }), // 12 km, no vehicle
      fact({ lowFloor: true, km: null, legs: [{ key: 'A|B|bus', km: null }], days: daysFrom('20260105', 4), booked: true }), // unknown km: not in the km shares
    ], ALL);
    expect(r.access.lowFloor).toEqual({ yes: 36, no: 24, unknown: 12 });
    expect(r.access.booked).toEqual({ yes: 6, no: 4 });
  });

  it('day types: 1 January is a holiday, not a Thursday; per-date figures; a time past midnight stays above 1440', () => {
    // 1–4 January 2026: Thu (holiday), Fri, Sat, Sun
    const r = receipt([fact({ days: daysFrom('20260101', 4), start: 300, end: 1460, runMin: 1160 }), fact({ days: ['20260102'], start: 360, end: 390, runMin: 30 })], ALL);
    const by = Object.fromEntries(r.dayTypes.map((d) => [d.type, d]));
    expect(r.dayTypes.map((d) => d.type)).toEqual(['weekday', 'saturday', 'sunday', 'holiday']);
    expect(by.holiday).toMatchObject({ dates: 1, departures: 1, first: 300, last: 1460 });
    expect(by.weekday).toMatchObject({ dates: 1, departures: 2, first: 300, last: 1460 });
    expect(by.weekday.hours).toBeCloseTo((1160 + 30) / 60);
    expect(by.saturday).toMatchObject({ dates: 1, departures: 1 });
    const empty = receipt([fact({ days: ['20260105'] })], ALL).dayTypes.find((d) => d.type === 'sunday');
    expect(empty).toEqual({ type: 'sunday', dates: 0, departures: 0, hours: 0, first: null, last: null });
  });
});

describe('the receipt adds up the CO₂ (backlog 110)', () => {
  /** @param {number} g @param {string} [factor] @param {number} [gPerKm] */
  const calc = (g, factor = 'bus|diesel|standard', gPerKm = 1000) => ({ g, gPerKm, factor, missing: /** @type {null} */ (null) });
  const no = (/** @type {import('../../src/core/analysis/emissions.js').Co2Reason} */ missing) => ({ g: null, gPerKm: null, factor: '', missing });

  it('two calculated trips with the same factor are one row: departures, km, kg', () => {
    const r = receipt([fact({ days: daysFrom('20260105', 10), co2: calc(12000) }), fact({ line: 'L2', days: daysFrom('20260105', 5), km: 6, co2: calc(6000) })], ALL);
    expect(r.emissions.rows).toEqual([{ factor: 'bus|diesel|standard', mode: 'bus', fuel: 'diesel', size: 'standard', departures: 15, km: 150, gPerKm: 1000, kg: 150 }]);
    expect(r.emissions.sum).toEqual({ departures: 15, km: 150, kg: 150 });
    expect(r.emissions.missing).toEqual([]);
    expect(r.emissions.missingDepartures).toBe(0);
  });

  it('rows by kg, most first; a zero factor is a row without a mode', () => {
    const r = receipt([fact({ days: daysFrom('20260105', 2), co2: calc(12000) }), fact({ days: daysFrom('20260105', 9), fuel: 'battery', co2: calc(0, 'zero|battery', 0) }),
      fact({ days: daysFrom('20260105', 4), mode: 'taxi', fuel: 'petrol', co2: calc(2000, 'taxi|petrol', 160) })], ALL);
    expect(r.emissions.rows.map((x) => [x.factor, x.mode, x.fuel, x.size, x.kg])).toEqual([['bus|diesel|standard', 'bus', 'diesel', 'standard', 24], ['taxi|petrol', 'taxi', 'petrol', null, 8], ['zero|battery', '', 'battery', null, 0]]);
  });

  it('a trip that is not calculated counts only under its reason, never in the sum; the reasons come in a fixed order', () => {
    const r = receipt([fact({ days: daysFrom('20260105', 3), co2: calc(12000) }), fact({ days: daysFrom('20260105', 4), co2: no('seats') }),
      fact({ days: daysFrom('20260105', 2), co2: no('km'), km: null, legs: [{ key: 'A|B|bus', km: null }] }), fact({ days: daysFrom('20260105', 5), co2: no('seats') })], ALL);
    expect(r.emissions.sum).toEqual({ departures: 3, km: 36, kg: 36 });
    expect(r.emissions.missing).toEqual([{ reason: 'km', departures: 2 }, { reason: 'seats', departures: 9 }]);
    expect(r.emissions.missingDepartures).toBe(11);
  });

  it('a trip with no day in the period counts nowhere', () => {
    const r = receipt([fact({ days: daysFrom('20260105', 3), co2: calc(12000) }), fact({ line: 'L2', days: daysFrom('20260301', 3), co2: no('vehicle') })], { period: { from: '20260101', to: '20260131' }, today: '20250101' });
    expect(r.emissions.sum.departures).toBe(3);
    expect(r.emissions.missing).toEqual([]);
  });

  it('calculated plus not calculated departures are the scope\'s departures', () => {
    const r = receipt([fact({ days: daysFrom('20260105', 7), co2: calc(12000) }), fact({ days: daysFrom('20260105', 4), co2: no('factor') }), fact({ days: daysFrom('20260105', 1), co2: no('mode') })], ALL);
    expect(r.emissions.sum.departures + r.emissions.missingDepartures).toBe(r.scope.sum.departures);
    expect(r.scope.sum.departures).toBe(12);
  });

  it('a fact without a co2 (built by hand) is "factor", not a crash', () => {
    const f = fact({ days: daysFrom('20260105', 2) });
    delete (/** @type {any} */ (f)).co2;
    expect(receipt([f], ALL).emissions.missing).toEqual([{ reason: 'factor', departures: 2 }]);
  });
});
