// Own-data vehicles, trains and compound trains in the NeTEx export (backlog 108 + 123, design 2026-11-09 §5).
import { describe, it, expect } from 'vitest';
import { parseERN } from '../../../src/core/ern/parse.js';
import { buildNeTExFiles } from '../../../src/core/netex/export.js';
import { normalizeVehicle, normalizeElement } from '../../../src/core/vehicles.js';

const POS = { 'NSR:Quay:1': [10.75, 59.91], 'NSR:Quay:2': [10.76, 59.912] };
const quayInfo = new Map(Object.entries(POS).map(([id, [lon, lat]]) => [id, { lon, lat }]));
const route = () => parseERN(['#LEV;T;TST', '#RUT;-1;r1;Linje r1;;1;', '#SEK;TST:Authority:1;F;1;0;0;0', '#SEK;TST:Operator:1;B;0;1;0;0', '#DST;1;C;',
  '#TRA;Fram', '#PER;;;;;;', '#KAL;h1', '#TAB;0;;;;', '#TUR;0;D;0;0;0;0',
  '#TRL;0;NSR:Quay:1;Stopp 1;0;-1;-1;-1;0;-1', '#TRC;0;0710;0;0;0;0;0', '#TRL;1;NSR:Quay:2;Stopp 2;0;-1;-1;-1;0;-1', '#TRC;0;0720;0;0;0;0;0', '#DSK;0;0;;1'].join('\r\n') + '\r\n');
/** Export with the trip using the vehicle `used`. @param {any[]} vehicles @param {string} used */
function build(vehicles, used) {
  const rs = route();
  const g = rs.grids[`${rs.periods[0].id}:${rs.periods[0].setId}`];
  g.cols[0].vehicle = used;
  const files = buildNeTExFiles({ codespace: 'TST', deliveryName: 'T', routes: [{ code: 'r1', rs }], orgs: [], brandings: [],
    calendars: [{ id: 'h1', name: 'V', ranges: [['20260101', '20260630']] }], timestamp: 'x', quayInfo, vehicles: vehicles.map((v, i) => ({ id: `v${i}`, colour: '#000', ...v })) });
  return { shared: files[0].xml, line: files[1].xml };
}
const el = (/** @type {any} */ o) => normalizeElement({ id: 'e1', ...o });

describe('vehicle types in the shared file (backlog 108)', () => {
  const bus = { name: 'Buss 7', shortCode: 'B7', transportMode: 'bus', fuelType: 'electricity', euroClass: 'EURO6', lowFloor: true, seats: 40, standing: 20,
    wheelchairPlaces: 2, length: 12.2, width: 2.55, height: 3.3, weight: 19.5, toilet: true, bistro: true, vehicleTypeId: 'TST:VehicleType:bus-1' };

  it('an own bus used by a trip: one VehicleType in the XSD order, Weight in kg, Catering before Sanitary; the trip refers to it', () => {
    const { shared, line } = build([bus], 'Buss 7');
    expect(shared).toContain('<VehicleType id="TST:VehicleType:bus-1" version="1">');
    expect(shared).toContain('<Weight>19500</Weight>');
    expect(shared).toContain('<TotalCapacity>60</TotalCapacity>');
    const order = ['<Name>', '<ShortName>', '<EuroClass>', '<FuelType>', '<TransportMode>', '<PassengerCapacity>', '<LowFloor>', '<HasLiftOrRamp>', '<Length>', '<Width>', '<Height>', '<Weight>', '<facilities>', '<CateringFacilityList>', '<SanitaryFacilityList>'];
    const at = order.map((t) => shared.indexOf(t, shared.indexOf('<vehicleTypes>')));
    expect(at.every((n) => n > 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(shared.indexOf('</organisations>')).toBeLessThan(shared.indexOf('<vehicleTypes>'));
    expect(line).toContain('<VehicleTypeRef ref="TST:VehicleType:bus-1"/>');
  });

  it('an unused own vehicle is not written; an NMR vehicle is only a reference', () => {
    expect(build([bus, { name: 'Annen', vehicleTypeId: 'TST:VehicleType:x' }], 'Buss 7').shared).not.toContain('Annen');
    const r = build([{ name: 'Ferge', source: 'nmr', vehicleTypeRef: 'NMR:VehicleType:123' }], 'Ferge');
    expect(r.shared).not.toContain('<vehicleTypes>');
    expect(r.line).toContain('<VehicleTypeRef ref="NMR:VehicleType:123"/>');
  });

  it('a boat\'s draught is a key value, first in the VehicleType', () => {
    const { shared } = build([{ name: 'Båt', transportMode: 'water', draught: 2.5, vehicleTypeId: 'TST:VehicleType:b' }], 'Båt');
    expect(shared).toMatch(/<VehicleType id="TST:VehicleType:b" version="1">\s*<keyList><KeyValue><Key>Draught<\/Key><Value>2.5<\/Value><\/KeyValue><\/keyList>\s*<Name>/);
  });
});

describe('trains and compound trains (backlog 123)', () => {
  const t73 = { name: 'Type 73', transportMode: 'rail', isTrain: true, vehicleTypeId: 'TST:VehicleType:t73', fuelType: 'electricContact', elements: [
    el({ id: 'e1', passengers: false, carNumber: '1', length: 20 }),
    el({ id: 'e2', carNumber: '2', seats: 60, toilet: true, length: 25 }),
    el({ id: 'e3', carNumber: '3', source: 'pen', penRef: 'PEN:TrainElement:X', orientation: 'backwards' })] };

  it('a train with an engine, a carriage and a PEN element', () => {
    const { shared, line } = build([t73], 'Type 73');
    expect(shared).toContain('<Train id="TST:Train:t73" version="1">');
    expect([...shared.matchAll(/<TrainComponent id="[^"]+" version="1" order="(\d)">/g)].map((m) => m[1])).toEqual(['1', '2', '3']);
    expect(shared).toContain('<Label>1</Label>');
    expect(shared).toMatch(/<TrainElementType>engine<\/TrainElementType>\s*<Length>20<\/Length>/);
    expect(shared).toContain('<TrainElementType>carriage</TrainElementType>');
    expect(shared).toContain('<TrainElementRef ref="PEN:TrainElement:X"/>');
    expect(shared).toContain('<OperationalOrientation>backwards</OperationalOrientation>');
    // not all own: no PassengerCapacity or Length on the train itself
    const trainHead = shared.slice(shared.indexOf('<Train '), shared.indexOf('<components>'));
    expect(trainHead).not.toContain('PassengerCapacity');
    expect(trainHead).not.toContain('<Length>');
    expect(line).toContain('<TrainRef ref="TST:Train:t73"/>');
  });

  it('a train with only own elements gets summed capacity and length', () => {
    const { shared } = build([{ ...t73, elements: [el({ id: 'a', seats: 10, length: 5 }), el({ id: 'b', seats: 20, standing: 5, length: 6 })] }], 'Type 73');
    const head = shared.slice(shared.indexOf('<Train '), shared.indexOf('<components>'));
    expect(head).toContain('<TotalCapacity>35</TotalCapacity>');
    expect(head).toContain('<Length>11</Length>');
  });

  it('a compound of an own train and an NMR train, the second reversed', () => {
    const nmr = { id: 'n1', name: 'Regiontog', source: 'nmr', isTrain: true, transportMode: 'rail', vehicleTypeRef: 'NMR:Train:T2' };
    const comp = { name: '73+73', vehicleKind: 'compoundTrain', vehicleTypeId: 'TST:VehicleType:c1', trains: [{ vehicleId: 'v0', reversed: false }, { vehicleId: 'n1', reversed: true }] };
    const { shared, line } = build([t73, { ...nmr, id: 'n1' }, comp].map((v, i) => ({ id: i === 1 ? 'n1' : `v${i}`, ...v })), '73+73');
    expect(shared).toContain('<CompoundTrain id="TST:CompoundTrain:c1" version="1">');
    expect(shared).toContain('<Train id="TST:Train:t73"');
    expect(shared).not.toContain('Regiontog');
    expect(shared).toContain('<TrainRef ref="TST:Train:t73" version="1"/>');
    expect(shared).toContain('<TrainRef ref="NMR:Train:T2"/>');
    expect([...shared.matchAll(/<ReversedOrientation>true<\/ReversedOrientation>/g)]).toHaveLength(1);
    expect(shared.indexOf('<Train ')).toBeLessThan(shared.indexOf('<CompoundTrain '));
    expect(line).toContain('<CompoundTrainRef ref="TST:CompoundTrain:c1"/>');
  });

  it('a train in a bus mode is exported as a VehicleType', () => {
    const { shared, line } = build([{ ...t73, transportMode: 'bus' }], 'Type 73');
    expect(shared).toContain('<VehicleType id="TST:VehicleType:t73"');
    expect(line).toContain('<VehicleTypeRef ref="TST:VehicleType:t73"/>');
    expect(normalizeVehicle({}).isTrain).toBe(false);
  });
});
