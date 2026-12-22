// Analyse (backlog 110, spec 2026-12-21): a rough tailpipe CO₂ estimate per trip — km × g/km, the g/km from two public
// figures (consumption per 100 km, kg CO₂ per unit of fuel). A trip with any missing input gets no value and a reason.
import { describe, it, expect, afterEach } from 'vitest';
import { sizeClass, factorFor, tripCo2, emissionsReady, factorSources, setCo2TablesForTest, FUEL_CO2, CONSUMPTION, ZERO_FUELS, BASE_FUEL, SIZED_MODES } from '../../src/core/analysis/emissions.js';

const src = { source: 'Test source', url: 'https://example.test', year: 2024, retrieved: '2026-12-21' };
/** A small filled table, not the shipped one. @type {{ fuel: import('../../src/core/analysis/emissions.js').FuelRow[], consumption: import('../../src/core/analysis/emissions.js').ConsumptionRow[] }} */
const T = {
  fuel: [{ fuel: 'diesel', unit: 'l', kgCo2PerUnit: 2.5, ...src }, { fuel: 'petrol', unit: 'l', kgCo2PerUnit: 2, ...src }],
  consumption: [
    { mode: 'bus', fuel: 'diesel', size: 'standard', per100km: 40, unit: 'l', ...src },
    { mode: 'bus', fuel: 'dieselBatteryHybrid', size: 'standard', per100km: 30, unit: 'l', ...src },
    { mode: 'taxi', fuel: 'petrol', size: null, per100km: 8, unit: 'l', ...src },
  ],
};
const trip = (/** @type {any} */ o = {}) => tripCo2({ km: 12, hasVehicle: true, mode: 'bus', fuel: 'diesel', seats: 40, ...o }, T);

afterEach(() => setCo2TablesForTest(null));

describe('size classes of a bus or coach', () => {
  it('under 25 seats is small, 25 to 55 standard, over 55 large, unknown stays unknown', () => {
    expect([24, 25, 55, 56, null].map(sizeClass)).toEqual(['small', 'standard', 'standard', 'large', null]);
  });
});

describe('the factor of a mode, fuel and size', () => {
  it('zero-emission fuels give 0 g/km for any mode, sized ones too, with no seats needed', () => {
    for (const fuel of ZERO_FUELS) for (const mode of ['bus', 'coach', 'taxi', 'water', 'rail']) {
      expect(factorFor({ mode, fuel, seats: null }, T)).toEqual({ gPerKm: 0, factor: `zero|${fuel}` });
    }
  });
  it('a bus or coach needs seats; a taxi does not', () => {
    expect(factorFor({ mode: 'bus', fuel: 'diesel', seats: null }, T)).toEqual({ missing: 'seats' });
    expect(factorFor({ mode: 'coach', fuel: 'diesel', seats: null }, T)).toEqual({ missing: 'seats' });
    expect(factorFor({ mode: 'taxi', fuel: 'petrol', seats: null }, T)).toEqual({ gPerKm: 160, factor: 'taxi|petrol' });
    expect(SIZED_MODES).toEqual(['bus', 'coach']);
  });
  it('arithmetic: 40 l/100 km × 2.5 kg/l = 1000 g/km, the factor id names mode, fuel and size', () => {
    expect(factorFor({ mode: 'bus', fuel: 'diesel', seats: 50 }, T)).toEqual({ gPerKm: 1000, factor: 'bus|diesel|standard' });
  });
  it('a hybrid takes its base fuel\'s kg per litre and its own consumption', () => {
    expect(BASE_FUEL).toEqual({ dieselBatteryHybrid: 'diesel', petrolBatteryHybrid: 'petrol' });
    expect(factorFor({ mode: 'bus', fuel: 'dieselBatteryHybrid', seats: 50 }, T)).toEqual({ gPerKm: 750, factor: 'bus|dieselBatteryHybrid|standard' });
  });
  it('no row for the pair or size is "factor"; so is a null number in either table', () => {
    expect(factorFor({ mode: 'bus', fuel: 'diesel', seats: 10 }, T)).toEqual({ missing: 'factor' }); // no small row
    expect(factorFor({ mode: 'water', fuel: 'diesel', seats: null }, T)).toEqual({ missing: 'factor' });
    expect(factorFor({ mode: 'bus', fuel: 'tpg', seats: 40 }, T)).toEqual({ missing: 'factor' });
    const nullConsumption = { ...T, consumption: T.consumption.map((r) => ({ ...r, per100km: null })) };
    expect(factorFor({ mode: 'bus', fuel: 'diesel', seats: 40 }, nullConsumption)).toEqual({ missing: 'factor' });
    const nullFuel = { ...T, fuel: T.fuel.map((r) => ({ ...r, kgCo2PerUnit: null })) };
    expect(factorFor({ mode: 'bus', fuel: 'diesel', seats: 40 }, nullFuel)).toEqual({ missing: 'factor' });
  });
});

describe('a trip', () => {
  it('km × g/km: 12 km at 1000 g/km is 12 000 g', () => {
    expect(trip()).toEqual({ g: 12000, gPerKm: 1000, factor: 'bus|diesel|standard', missing: null });
  });
  it('each missing input gives its reason', () => {
    expect(trip({ km: null }).missing).toBe('km');
    expect(trip({ hasVehicle: false, mode: '', fuel: '', seats: null }).missing).toBe('vehicle');
    expect(trip({ mode: '' }).missing).toBe('mode');
    expect(trip({ fuel: '' }).missing).toBe('fuel');
    expect(trip({ seats: null }).missing).toBe('seats');
    expect(trip({ fuel: 'tpg' }).missing).toBe('factor');
    expect(trip({ km: null })).toEqual({ g: null, gPerKm: null, factor: '', missing: 'km' });
  });
  it('the first missing input in the order km, vehicle, mode, fuel, seats, factor wins', () => {
    expect(trip({ km: null, hasVehicle: false, mode: '', fuel: '', seats: null }).missing).toBe('km');
    expect(trip({ hasVehicle: false, mode: '', fuel: '', seats: null }).missing).toBe('vehicle');
    expect(trip({ mode: '', fuel: '', seats: null }).missing).toBe('mode');
    expect(trip({ fuel: '', seats: null }).missing).toBe('fuel');
    expect(trip({ fuel: 'tpg', seats: null }).missing).toBe('seats');
  });
  it('a taxi without seats is calculated; a battery bus without seats is 0', () => {
    expect(trip({ mode: 'taxi', fuel: 'petrol', seats: null })).toEqual({ g: 1920, gPerKm: 160, factor: 'taxi|petrol', missing: null });
    expect(trip({ fuel: 'battery', seats: null })).toEqual({ g: 0, gPerKm: 0, factor: 'zero|battery', missing: null });
  });
  it('without a tables argument it uses the active tables, which a test can swap and restore', () => {
    // premise changed 2026-12-22 (consumption numbers filled): the shipped tables now calculate a standard diesel bus
    const bus = () => tripCo2({ km: 1, hasVehicle: true, mode: 'bus', fuel: 'diesel', seats: 40 });
    expect(bus().g).toBeCloseTo(1010.8, 6); // shipped
    setCo2TablesForTest({ fuel: FUEL_CO2, consumption: [] });
    expect(bus().missing).toBe('factor');
    setCo2TablesForTest(T);
    expect(bus().g).toBe(1000);
    setCo2TablesForTest(null);
    expect(bus().g).toBeCloseTo(1010.8, 6);
  });
});

describe('when the estimate is switched on', () => {
  it('only with a combustion row that has both numbers: zero fuels and null rows alone do not', () => {
    expect(emissionsReady({ fuel: T.fuel, consumption: [] })).toBe(false);
    expect(emissionsReady({ fuel: T.fuel, consumption: T.consumption.map((r) => ({ ...r, per100km: null })) })).toBe(false);
    expect(emissionsReady({ fuel: T.fuel.map((r) => ({ ...r, kgCo2PerUnit: null })), consumption: T.consumption })).toBe(false);
    expect(emissionsReady(T)).toBe(true);
    expect(emissionsReady({ fuel: T.fuel, consumption: [T.consumption[0]] })).toBe(true);
  });
  it('the shipped tables are ready (consumption figures filled 2026-12-22); with no consumption rows they are not', () => {
    expect(emissionsReady()).toBe(true);
    setCo2TablesForTest({ fuel: FUEL_CO2, consumption: [] });
    expect(emissionsReady()).toBe(false);
  });
});

describe('the sources behind a factor', () => {
  it('the fuel row and the consumption row, none for a zero factor', () => {
    const rows = factorSources('bus|diesel|standard', T);
    expect(rows.map((r) => r.source)).toEqual(['Test source', 'Test source']);
    expect(factorSources('bus|dieselBatteryHybrid|standard', T)).toHaveLength(2);
    expect(factorSources('zero|battery', T)).toEqual([]);
    expect(factorSources('nothing|here', T)).toEqual([]);
  });
});

describe('the shipped tables', () => {
  it('every row with a number names its source, URL and the date it was read', () => {
    for (const r of [...FUEL_CO2, ...CONSUMPTION]) {
      const has = 'kgCo2PerUnit' in r ? r.kgCo2PerUnit != null : r.per100km != null;
      if (has) for (const k of /** @type {const} */ (['source', 'url', 'retrieved'])) expect(r[k], `${JSON.stringify(r)}`).toBeTruthy();
    }
  });
  it('the CO₂ per unit of fuel is Miljødirektoratet\'s: diesel 2.66 and petrol 2.32 kg per litre, nine rows', () => {
    expect(FUEL_CO2).toHaveLength(9);
    expect(FUEL_CO2.find((r) => r.fuel === 'diesel')).toMatchObject({ kgCo2PerUnit: 2.66, unit: 'l' });
    expect(FUEL_CO2.find((r) => r.fuel === 'petrol')).toMatchObject({ kgCo2PerUnit: 2.32, unit: 'l' });
    expect(FUEL_CO2.find((r) => r.fuel === 'naturalGas')).toMatchObject({ kgCo2PerUnit: 1.991, unit: 'Sm3' });
    expect(FUEL_CO2.find((r) => r.fuel === 'methane')).toMatchObject({ kgCo2PerUnit: 2.75, unit: 'kg' });
    expect(FUEL_CO2.every((r) => r.kgCo2PerUnit != null && r.source.includes('Miljødirektoratet') && r.retrieved === '2026-12-21')).toBe(true);
  });
  it('14 consumption rows: 13 filled with their source, URL and the date read; water|diesel is left unfilled on purpose', () => {
    expect(CONSUMPTION).toHaveLength(14);
    const open = CONSUMPTION.filter((r) => r.per100km === null);
    expect(open.map((r) => `${r.mode}|${r.fuel}`)).toEqual(['water|diesel']);
    for (const r of CONSUMPTION.filter((x) => x.per100km !== null)) {
      expect(r.source && r.url.startsWith('http') && r.retrieved === '2026-12-22', JSON.stringify(r)).toBeTruthy();
    }
  });
  it('the shipped figures (spec table B): per 100 km and the unit of each row', () => {
    const got = Object.fromEntries(CONSUMPTION.map((r) => [`${r.mode}|${r.fuel}|${r.size ?? '-'}`, [r.per100km, r.unit]]));
    expect(got).toEqual({
      'bus|diesel|small': [13, 'l'], 'bus|diesel|standard': [38, 'l'], 'bus|diesel|large': [55, 'l'],
      'bus|dieselBatteryHybrid|standard': [26, 'l'], 'bus|naturalGas|standard': [40, 'Sm3'], 'bus|methane|standard': [29, 'kg'],
      'coach|diesel|small': [13, 'l'], 'coach|diesel|standard': [28, 'l'], 'coach|diesel|large': [35, 'l'],
      'taxi|petrol|-': [7.7, 'l'], 'taxi|diesel|-': [7.0, 'l'], 'taxi|petrolBatteryHybrid|-': [6.0, 'l'],
      'water|diesel|-': [null, 'l'], 'rail|diesel|-': [180, 'l'],
    });
  });
  it('shipped: a standard diesel bus is 38 × 2.66 × 10 = 1010.8 g/km; water is still "factor"; a methane bus with 40 seats is calculated', () => {
    const bus = factorFor({ mode: 'bus', fuel: 'diesel', seats: 40 });
    expect(bus).toMatchObject({ factor: 'bus|diesel|standard' });
    expect('gPerKm' in bus && bus.gPerKm).toBeCloseTo(1010.8, 6);
    expect(factorFor({ mode: 'water', fuel: 'diesel', seats: null })).toEqual({ missing: 'factor' });
    const gas = factorFor({ mode: 'bus', fuel: 'methane', seats: 40 });
    expect(gas).toMatchObject({ factor: 'bus|methane|standard' });
    expect('gPerKm' in gas && gas.gPerKm).toBeCloseTo(797.5, 6); // 29 kg × 2.75
    const hybrid = factorFor({ mode: 'bus', fuel: 'dieselBatteryHybrid', seats: 40 });
    expect('gPerKm' in hybrid && hybrid.gPerKm).toBeCloseTo(691.6, 6); // 26 l × 2.66
    const rail = factorFor({ mode: 'rail', fuel: 'diesel', seats: null });
    expect('gPerKm' in rail && rail.gPerKm).toBeCloseTo(4788, 6);
  });
  it('no two consumption rows share mode, fuel and size; sized modes have a size, the others none', () => {
    const keys = CONSUMPTION.map((r) => `${r.mode}|${r.fuel}|${r.size}`);
    expect(new Set(keys).size).toBe(keys.length);
    for (const r of CONSUMPTION) expect(SIZED_MODES.includes(r.mode) ? r.size !== null : r.size === null, JSON.stringify(r)).toBe(true);
  });
  it('every consumption fuel has a CO₂ row (after the base fuel) with the same unit', () => {
    for (const r of CONSUMPTION) {
      const f = FUEL_CO2.find((x) => x.fuel === (/** @type {Record<string, string>} */ (BASE_FUEL)[r.fuel] ?? r.fuel));
      expect(f, JSON.stringify(r)).toBeTruthy();
      expect(f?.unit).toBe(r.unit);
    }
  });
});
