// A vehicle's own data (user 2026-10-20), named as in NeTEx's VehicleType: mode, fuel, low floor, seats, size, the
// vehicle type ID Nepos makes and a VehicleTypeRef under the fixed NMR:VehicleType: prefix.
import { describe, it, expect } from 'vitest';
import { FUEL_TYPES, normalizeVehicle, normalizeElement, vehicleProblems, elementProblems, vehicleShown, vehicleFitsLine,
  trainTotals, withDerived, vehicleExportId, tripVehicleRef } from '../../src/core/vehicles.js';

const base = { id: 'v1', name: 'Buss 7', colour: '#2f6fb5' };

describe('vehicle data', () => {
  it('offers NeTEx\'s fuel types (FuelTypeEnumeration)', () => {
    expect(FUEL_TYPES).toEqual(['battery', 'biodiesel', 'diesel', 'dieselBatteryHybrid', 'electricContact', 'electricity', 'ethanol',
      'hydrogen', 'liquidGas', 'tpg', 'methane', 'naturalGas', 'petrol', 'petrolBatteryHybrid', 'petrolLeaded', 'petrolUnleaded', 'none', 'other']);
  });

  it('fills in what an older vehicle lacks, and drops what is not valid', () => {
    expect(normalizeVehicle(base)).toEqual({ ...base, shortCode: '', transportMode: '', fuelType: '', lowFloor: false, seats: null,
      length: null, width: null, height: null, weight: null, vehicleTypeId: '', vehicleTypeRef: '', source: 'project', vehicleKind: 'vehicle',
      isTrain: false, standing: null, wheelchairPlaces: null, boardingHeight: null, draught: null, hasLiftOrRamp: false, toilet: false,
      bistro: false, euroClass: '', elements: [], trains: [] });
    expect(normalizeVehicle({ ...base, fuelType: 'coal', lowFloor: 'yes', seats: 'many', length: -2 })).toMatchObject({ fuelType: '', lowFloor: false, seats: null, length: null });
  });

  it('keeps a field it does not know (a newer Nepos wrote it; backlog 29), and still cleans the ones it knows', () => {
    const v = normalizeVehicle({ ...base, seats: 'many', depot: 'Nord', axles: 3 });
    expect(v).toMatchObject({ depot: 'Nord', axles: 3, seats: null });
    expect(Object.keys(v)).toEqual(expect.arrayContaining(['id', 'name', 'colour', 'depot', 'axles']));
  });

  it('keeps a permitted total weight in tonnes, and empties one that is not a positive number (backlog 93)', () => {
    expect(normalizeVehicle({ ...base, weight: 19.5 }).weight).toBe(19.5);
    for (const weight of [0, -1, 'x', undefined]) expect(normalizeVehicle({ ...base, weight }).weight).toBeNull();
    expect(vehicleProblems({ ...normalizeVehicle(base), weight: -2 }).weight).toBe(true);
    expect(vehicleProblems({ ...normalizeVehicle(base), weight: 18 })).toEqual({});
  });

  it('accepts a full vehicle', () => {
    const v = normalizeVehicle({ ...base, shortCode: 'B7', transportMode: 'bus', fuelType: 'electricity', lowFloor: true, seats: 45,
      length: 12.2, width: 2.55, height: 3.3, vehicleTypeId: 'TST:VehicleType:x', vehicleTypeRef: 'NMR:VehicleType:ABC-12' });
    expect(vehicleProblems(v)).toEqual({});
  });

  it('says what is wrong, field by field', () => {
    const v = { ...normalizeVehicle(base), shortCode: 'TOOLONGCODE', seats: 4.5, width: 0, source: 'nmr', vehicleTypeRef: 'NMR:VehicleType:a b' };
    expect(Object.keys(vehicleProblems(v)).sort()).toEqual(['seats', 'shortCode', 'vehicleTypeRef', 'width']);
    expect(Object.keys(vehicleProblems({ ...normalizeVehicle(base), shortCode: 'A;B' }))).toEqual(['shortCode']);
  });

  it('shows the short code in the timetable when there is one', () => {
    expect(vehicleShown({ ...normalizeVehicle(base), shortCode: 'B7' })).toBe('B7');
    expect(vehicleShown(normalizeVehicle(base))).toBe('Buss 7');
  });
});

describe('vehicle and line modes that go together (backlog 70, user 2026-11-03)', () => {
  it('a road vehicle (bus, coach, taxi) may run any road line', () => {
    for (const v of ['bus', 'coach', 'taxi']) for (const line of ['bus', 'coach', 'taxi']) expect(vehicleFitsLine(v, line), `${v} on ${line}`).toBe(true);
  });

  it('a ferry (the old mode) and a boat go together', () => {
    expect(vehicleFitsLine('water', 'water')).toBe(true);
    expect(vehicleFitsLine('ferry', 'water')).toBe(true);
    expect(vehicleFitsLine('water', 'ferry')).toBe(true);
    expect(vehicleFitsLine('ferry', 'ferry')).toBe(true);
  });

  it('a snowcoach may run any road line (user 2026-11-03), but a road vehicle may not run a snowAndIce line', () => {
    for (const line of ['bus', 'coach', 'taxi']) expect(vehicleFitsLine('snowAndIce', line), `snowAndIce on ${line}`).toBe(true);
    for (const v of ['bus', 'coach', 'taxi']) expect(vehicleFitsLine(v, 'snowAndIce'), `${v} on snowAndIce`).toBe(false);
    expect(vehicleFitsLine('snowAndIce', 'snowAndIce')).toBe(true);
  });

  it('every other mode must match exactly', () => {
    expect(vehicleFitsLine('tram', 'tram')).toBe(true);
    for (const [v, line] of [['tram', 'bus'], ['bus', 'tram'], ['water', 'bus'], ['bus', 'water'], ['rail', 'metro'], ['snowAndIce', 'water'], ['snowAndIce', 'rail'], ['ferry', 'bus']]) {
      expect(vehicleFitsLine(v, line), `${v} on ${line}`).toBe(false);
    }
  });

  it('a vehicle or a line without a mode fits anything (nothing to compare)', () => {
    expect(vehicleFitsLine('', 'bus')).toBe(true);
    expect(vehicleFitsLine('water', '')).toBe(true);
    expect(vehicleFitsLine('', '')).toBe(true);
  });

  it('a vehicle saved with the old mode "ferry" is read as "water"', () => {
    expect(normalizeVehicle({ ...base, transportMode: 'ferry' }).transportMode).toBe('water');
    expect(normalizeVehicle({ ...base, transportMode: 'water' }).transportMode).toBe('water');
    expect(normalizeVehicle({ ...base, transportMode: 'bus' }).transportMode).toBe('bus');
  });
});

const own = (o = {}) => normalizeElement({ id: 'e', ...o });
const train = (o = {}) => normalizeVehicle({ ...base, transportMode: 'rail', isTrain: true, ...o });

describe('vehicle sources, trains and compound trains (backlog 108 + 123)', () => {
  it('derives the source of an old vehicle from its reference', () => {
    expect(normalizeVehicle(base).source).toBe('project');
    expect(normalizeVehicle({ ...base, vehicleTypeRef: 'NMR:VehicleType:1' }).source).toBe('nmr');
    expect(normalizeVehicle({ ...base, vehicleTypeRef: 'CVT:VehicleType:1' }).source).toBe('cvt');
    expect(normalizeVehicle({ ...base, source: 'cvt', vehicleTypeRef: '' }).source).toBe('cvt');
  });

  it('fills in an element: a passenger element going forwards, and keeps unknown fields', () => {
    expect(normalizeElement({ id: 'x', depot: 1 })).toMatchObject({ id: 'x', source: 'own', passengers: true, orientation: 'forwards', seats: null, depot: 1 });
    expect(normalizeElement({ source: 'pen', passengers: false, orientation: 'backwards' })).toMatchObject({ source: 'pen', passengers: false, orientation: 'backwards' });
    expect(normalizeElement({}).id).toBeTruthy();
  });

  it('keeps trains of a compound and drops broken entries', () => {
    expect(normalizeVehicle({ ...base, trains: [{ vehicleId: 'a', reversed: true }, { vehicleId: 'b' }, null, { reversed: true }] }).trains)
      .toEqual([{ vehicleId: 'a', reversed: true }, { vehicleId: 'b', reversed: false }]);
  });

  it('says what is wrong with the new fields', () => {
    const v = { ...normalizeVehicle(base), standing: -1, wheelchairPlaces: 1.5, boardingHeight: 0, draught: -2 };
    expect(Object.keys(vehicleProblems(v)).sort()).toEqual(['boardingHeight', 'draught', 'standing', 'wheelchairPlaces']);
  });

  it('checks a register reference against the prefix of its source and kind', () => {
    expect(vehicleProblems(normalizeVehicle({ ...base, source: 'nmr', vehicleTypeRef: 'NMR:VehicleType:1' }))).toEqual({});
    expect(vehicleProblems(normalizeVehicle({ ...base, source: 'cvt', vehicleTypeRef: 'NMR:VehicleType:1' })).vehicleTypeRef).toBe(true);
    expect(vehicleProblems(train({ source: 'nmr', vehicleTypeRef: 'NMR:VehicleType:1' })).vehicleTypeRef).toBe(true);
    expect(vehicleProblems(train({ source: 'nmr', vehicleTypeRef: 'NMR:Train:T-1' }))).toEqual({});
    expect(vehicleProblems(normalizeVehicle({ ...base, source: 'nmr', vehicleTypeRef: '' }))).toEqual({});
  });

  it('flags bad elements: a PEN id, a car number with ;, a bad count, too many', () => {
    expect(elementProblems(own({ source: 'pen', penRef: 'PEN:TrainElement:X1' }))).toEqual({});
    expect(elementProblems(own({ source: 'pen', penRef: 'X1' }))).toEqual({ penRef: true });
    expect(elementProblems({ carNumber: 'a;b', seats: 1.5, length: 0 })).toEqual({ carNumber: true, seats: true, length: true });
    expect(vehicleProblems(train({ elements: [{ source: 'pen', penRef: 'bad' }] })).elements).toBe(true);
    expect(vehicleProblems(train({ elements: Array.from({ length: 21 }, () => ({})) })).elements).toBe(true);
    expect(vehicleProblems(train({ elements: [{ seats: 5 }] }))).toEqual({});
    expect(vehicleProblems(normalizeVehicle({ ...base, trains: Array.from({ length: 11 }, () => ({ vehicleId: 'a' })) })).trains).toBe(true);
  });

  it('sums a train: an engine counts nothing; a PEN element makes the length and the kind unknown', () => {
    const t = train({ elements: [{ passengers: false, length: 20 }, { seats: 60, standing: 30, wheelchairPlaces: 2, length: 25 }, { seats: 40, length: 25 }] });
    expect(trainTotals(t)).toEqual({ seats: 100, standing: 30, wheelchairPlaces: 2, total: 130, length: 70, allOwn: true });
    const p = train({ elements: [{ seats: 60, length: 25 }, { source: 'pen', penRef: 'PEN:TrainElement:X' }] });
    expect(trainTotals(p)).toMatchObject({ seats: 60, length: null, allOwn: false });
    expect(trainTotals(train({ elements: [{}] }))).toMatchObject({ seats: null, total: null, length: null });
  });

  it('derives what saving writes: a train from its elements, a compound from its first train', () => {
    const t = { ...train({ id: 't1', elements: [{ seats: 10, length: 5 }] }), seats: 99 };
    expect(withDerived(t, [t])).toMatchObject({ seats: 10, length: 5 });
    const c = normalizeVehicle({ ...base, id: 'c', vehicleKind: 'compoundTrain', trains: [{ vehicleId: 't1' }] });
    expect(withDerived(c, [t, c]).transportMode).toBe('rail');
    expect(withDerived(c, []).transportMode).toBe('');
    const fresh = train({ seats: 45, length: 12.2 }); // just turned into a train: nothing to derive from yet
    expect(withDerived(fresh, [fresh])).toMatchObject({ seats: 45, length: 12.2 });
    const reg = train({ source: 'nmr', seats: 7 });
    expect(withDerived(reg, [reg]).seats).toBe(7);
  });

  it('names the exported object after the uuid of the vehicle type id, or a stable one', () => {
    expect(vehicleExportId(normalizeVehicle({ ...base, vehicleTypeId: 'TST:VehicleType:abc' }), 'TST')).toBe('TST:VehicleType:abc');
    expect(vehicleExportId(train({ vehicleTypeId: 'TST:VehicleType:abc' }), 'TST')).toBe('TST:Train:abc');
    expect(vehicleExportId(normalizeVehicle({ ...base, vehicleKind: 'compoundTrain', vehicleTypeId: 'TST:VehicleType:abc' }), 'TST')).toBe('TST:CompoundTrain:abc');
    const a = vehicleExportId(normalizeVehicle(base), 'TST');
    expect(a).toMatch(/^TST:VehicleType:[0-9a-f-]{36}$/);
    expect(vehicleExportId(normalizeVehicle(base), 'TST')).toBe(a);
  });

  it('refers to a vehicle from a trip as the design says', () => {
    const own1 = normalizeVehicle({ ...base, vehicleTypeId: 'TST:VehicleType:u' });
    expect(tripVehicleRef(own1, 'TST')).toEqual({ el: 'VehicleTypeRef', ref: 'TST:VehicleType:u' });
    expect(tripVehicleRef(train({ vehicleTypeId: 'TST:VehicleType:u' }), 'TST')).toEqual({ el: 'TrainRef', ref: 'TST:Train:u' });
    expect(tripVehicleRef(normalizeVehicle({ ...base, vehicleKind: 'compoundTrain', vehicleTypeId: 'TST:VehicleType:u' }), 'TST')).toEqual({ el: 'CompoundTrainRef', ref: 'TST:CompoundTrain:u' });
    expect(tripVehicleRef(normalizeVehicle({ ...base, vehicleTypeRef: ' NMR:VehicleType:1 ' }), 'TST')).toEqual({ el: 'VehicleTypeRef', ref: 'NMR:VehicleType:1' });
    expect(tripVehicleRef(train({ source: 'cvt', vehicleTypeRef: 'CVT:Train:5' }), 'TST')).toEqual({ el: 'TrainRef', ref: 'CVT:Train:5' });
    expect(tripVehicleRef(normalizeVehicle({ ...base, source: 'nmr' }), 'TST')).toBeNull();
    expect(tripVehicleRef(train({ transportMode: 'bus', vehicleTypeId: 'TST:VehicleType:u' }), 'TST')).toEqual({ el: 'VehicleTypeRef', ref: 'TST:VehicleType:u' });
  });
});
