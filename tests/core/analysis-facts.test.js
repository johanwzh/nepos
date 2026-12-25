// Analyse (spec 2026-10-31): one fact per trip as the export writes it — its days, times, legs and known km, its
// stops, and what its vehicle and bookings say. The receipt is built from these.
import { describe, it, expect } from 'vitest';
import { lineFacts } from '../../src/core/analysis/facts.js';

const stop = (/** @type {string} */ name, /** @type {string | null} */ stopId, extra = {}) => ({ name, stopId, bold: false, sep: false, isDwellArr: false, price: null, ...extra });
const cell = (/** @type {string} */ time, extra = {}) => ({ time, dayOffset: 0, suffix: '', interchange: null, ...extra });
const CAL = [{ id: 'c', name: 'Jan', ranges: /** @type {[string, string][]} */ ([['20260101', '20260131']]) }];
const Q = (/** @type {number} */ i) => `NSR:Quay:${i}`;
const QUAYS = new Map([1, 2, 3].map((i) => [Q(i), { lat: 59.9 + i * 0.01, lon: 10.7, stopPlaceId: `NSR:StopPlace:${i}` }]));
const STOPS = [stop('A', Q(1)), stop('B', Q(2)), stop('C', Q(3))];
const line = (/** @type {any[]} */ cols, extra = {}) => ({ mode: 'bus', submode: 'localBus', tableSets: [{ id: 0, name: 'T' }],
  periods: [{ id: 0, setId: 0, calendarIds: ['c'] }], grids: { '0:0': { stops: STOPS, cols } }, ...extra });
const trip = (/** @type {string[]} */ t, extra = {}) => ({ dayCode: 'D', uid: '5f0c2e1a-1111-4aaa-8bbb-00000000000a', cells: t.map((x) => cell(x)), ...extra });
const link = (/** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ m, extra = {}) => [`${Q(a)}|${Q(b)}|bus`,
  { distanceM: m, seconds: 60, status: 'OK', from: [10.7, 59.9 + a * 0.01], to: [10.7, 59.9 + b * 0.01], ...extra }];
const facts = (/** @type {any} */ rs, { links = {}, vehicles = /** @type {any[]} */ ([]) } = {}) => lineFacts('L1', rs, { calendars: CAL, quayInfo: QUAYS, links, vehicles });

describe('the table sets own operator (review 57, G-4)', () => {
  const two = (/** @type {string} */ op) => line([trip(['0700', '0710', '0720'])], { tableSets: [{ id: 0, name: 'T', operator: '' }, { id: 1, name: 'U', operator: op }],
    periods: [{ id: 0, setId: 0, calendarIds: ['c'] }, { id: 1, setId: 1, calendarIds: ['c'] }], grids: { '0:0': { stops: STOPS, cols: [trip(['0700', '0710', '0720'])] }, '1:1': { stops: STOPS, cols: [trip(['0800', '0810', '0820'])] } } });
  it('each trip says whose it is: its table set own operator, or none (then the line itself)', () => {
    const fs = facts(two('O:Operator:2'));
    expect(fs.map((f) => [f.start, f.setOperator])).toEqual([[420, ''], [480, 'O:Operator:2']]);
  });
});

describe('the same stop twice in a row (review 57, F-13; point 8, 2026-12-25: one call)', () => {
  it('is one call, so there is no leg from the stop to itself and the trip has its km', () => {
    const rs = line([{ dayCode: 'D', uid: '5f0c2e1a-1111-4aaa-8bbb-00000000000b', cells: ['0700', '0710', '|', '0715', '0725'].map((x) => cell(x)) }],
      { grids: { '0:0': { stops: [stop('A', Q(1)), stop('B', Q(2)), stop('X', Q(3)), stop('B', Q(2)), stop('C', Q(3))], cols: [{ dayCode: 'D', uid: '5f0c2e1a-1111-4aaa-8bbb-00000000000b', cells: ['0700', '0710', '|', '0715', '0725'].map((x) => cell(x)) }] } } });
    const [f] = facts(rs, { links: Object.fromEntries([link(1, 2, 1000), link(2, 3, 2500)]) });
    expect(f.calls.map((c) => c.stopId)).toEqual([Q(1), Q(2), Q(3)]);
    expect(f.calls[1]).toMatchObject({ arr: 430, dep: 435 }); // 0710 in, 0715 out: the wait is in the call
    expect(f.legs.map((l) => l.km)).toEqual([1, 2.5]);
    expect(f.km).toBe(3.5);
  });
  it('the exception (open): a trip with no other stop than this one keeps its two calls and a 0 km leg', () => {
    const same = [stop('A', Q(1)), stop('X', Q(2)), stop('A', Q(1))];
    const rs = line([], { grids: { '0:0': { stops: same, cols: [{ dayCode: 'D', uid: '5f0c2e1a-1111-4aaa-8bbb-00000000000b', cells: ['0700', '|', '0710'].map((x) => cell(x)) }] } } });
    const [f] = facts(rs);
    expect(f.calls.map((c) => c.stopId)).toEqual([Q(1), Q(1)]);
    expect(f.legs.map((l) => l.km)).toEqual([0]);
  });
});

describe('cancelled days (review 56)', () => {
  const cancelled = (/** @type {string} */ from, /** @type {string} */ to) => ({ cancelled: [{ from, to }] });
  it('a cancelled day counts as never planned: it is not among the trip\'s days', () => {
    const [f] = facts(line([trip(['0700', '0710', '0720'], cancelled('20260105', '20260107'))]));
    expect(f.days).toHaveLength(28);
    expect(f.days).not.toContain('20260106');
  });
  it('a trip with every day cancelled gives no fact', () => {
    expect(facts(line([trip(['0700', '0710', '0720'], cancelled('20260101', '20260131'))]))).toEqual([]);
  });
  it('days cancelled outside the period change nothing', () => {
    expect(facts(line([trip(['0700', '0710', '0720'], cancelled('20270101', '20270105'))]))[0].days).toHaveLength(31);
  });
});

describe('trip facts', () => {
  it('one trip A–B–C on 31 days: times, running minutes, stop places', () => {
    const [f] = facts(line([trip(['0700', '0710', '0720'])]));
    expect(f).toMatchObject({ line: 'L1', mode: 'bus', profile: 'bus', start: 420, end: 440, runMin: 20 });
    expect(f.days).toHaveLength(31);
    expect(f.calls.map((c) => c.stopId)).toEqual([Q(1), Q(2), Q(3)]);
    expect(f.stopPlaces).toHaveLength(3);
  });

  it('km is known only when every leg is routed and not moved', () => {
    const rs = line([trip(['0700', '0710', '0720'])]);
    expect(facts(rs, { links: Object.fromEntries([link(1, 2, 1000), link(2, 3, 2500)]) })[0].km).toBe(3.5);
    const half = facts(rs, { links: Object.fromEntries([link(1, 2, 1000)]) })[0];
    expect(half.km).toBeNull();
    expect(half.legs[0].km).toBe(1);
    const failed = facts(rs, { links: Object.fromEntries([link(1, 2, 1000), link(2, 3, 2500, { status: 'FAILED' })]) })[0];
    expect(failed.km).toBeNull();
    expect(failed.legs[1].km).toBeNull();
  });

  it('a clock wrapping past midnight without a day offset still runs forwards', () => {
    const [f] = facts(line([trip(['2350', '0000', '0010'])]));
    expect(f.runMin).toBe(20);
    expect(f.end).toBe(1450);
  });

  it('a "doesn\'t run" date splits the trip into variants, each with its own days', () => {
    const t = trip(['0700', '0710', '0720']);
    t.cells[1] = cell('0710', { dates: [{ from: '20260105', to: '20260105', on: false }] });
    const fs = facts(line([t]));
    expect(fs.map((f) => [f.days.length, f.calls.length])).toEqual([[30, 3], [1, 2]]);
    expect(fs[1].days).toEqual(['20260105']);
  });

  it('vehicle, fuel, seats, low floor and booking come from the column', () => {
    const vehicles = [{ id: 'v', name: 'E1', colour: '', shortCode: '', transportMode: 'bus', fuelType: 'battery', lowFloor: true, seats: 40, length: null, width: null, height: null }];
    expect(facts(line([trip(['0700', '0710', '0720'], { vehicle: 'E1' })]), { vehicles })[0]).toMatchObject({ fuel: 'battery', seats: 40, lowFloor: true, booked: false });
    expect(facts(line([trip(['0700', '0710', '0720'], { vehicle: 'X9' })]), { vehicles })[0]).toMatchObject({ fuel: '', seats: null, lowFloor: null }); // no vehicle: low floor unknown
    expect(facts(line([trip(['0700', '0710', '0720'], { vehicle: 'E1' })]), { vehicles: [{ ...vehicles[0], lowFloor: false }] })[0].lowFloor).toBe(false);
    expect(facts(line([trip(['0700', '0710', '0720'], { booking: { phone: '1' } })]))[0].booked).toBe(true);
    const onStop = trip(['0700', '0710', '0720']);
    onStop.cells[1] = cell('0710', { booking: { phone: '1' } });
    expect(facts(line([onStop]))[0].booked).toBe(true);
    expect(facts(line([trip(['0700', '0710', '0720'])], { booking: { phone: '1' } }))[0].booked).toBe(true);
  });

  it('a block-generated trip is counted with its parent\'s vehicle', () => {
    const vehicles = [{ id: 'v', name: 'E1', colour: '', shortCode: '', transportMode: 'bus', fuelType: 'battery', lowFloor: false, seats: 40, length: null, width: null, height: null }];
    const fs = facts(line([trip(['0605', '0615', '0625'], { vehicle: 'E1', block: { every: 60, span: 120 } })]), { vehicles });
    expect(fs).toHaveLength(3);
    expect(fs.every((f) => f.fuel === 'battery')).toBe(true);
    expect(fs.map((f) => f.start)).toEqual([365, 425, 485]);
  });

  it('a line with no transport mode: mode "" and no profile, every leg unknown', () => {
    const [f] = facts(line([trip(['0700', '0710', '0720'])], { mode: '', submode: '', transportMode: 0 }), { links: Object.fromEntries([link(1, 2, 1000), link(2, 3, 2500)]) });
    expect(f.mode).toBe('');
    expect(f.profile).toBeNull();
    expect(f.legs.every((l) => l.km === null)).toBe(true);
    expect(f.km).toBeNull();
  });

  it('a waiting stop is one call, arriving before it leaves', () => {
    const stops = [stop('A', Q(1)), stop('B', Q(2), { isDwellArr: true }), stop('B', Q(2)), stop('C', Q(3))];
    const rs = { ...line([]), grids: { '0:0': { stops, cols: [trip(['0700', '0708', '0712', '0720'])] } } };
    const [f] = facts(rs);
    expect(f.calls).toEqual([{ stopId: Q(1), arr: 420, dep: 420 }, { stopId: Q(2), arr: 428, dep: 432 }, { stopId: Q(3), arr: 440, dep: 440 }]);
  });

  it('a trip with no days gives no fact', () => {
    expect(facts(line([trip(['0700', '0710', '0720'], { dayCode: '' })]))).toEqual([]);
  });
});

describe('km per trip by its vehicle group (backlog 93)', () => {
  it('a trip whose vehicle has its own route counts that route\'s km', () => {
    const rs = line([trip(['0700', '0710', '0720'], { vehicle: 'TB' }), trip(['0800', '0810', '0820'], { uid: '5f0c2e1a-1111-4aaa-8bbb-00000000000b' })]);
    const own = /** @type {[string, any]} */ (link(1, 2, 3000, { limits: {}, uturn: 12 }));
    const links = Object.fromEntries([link(1, 2, 1000, { limits: { height: { kind: 'height', value: 3.7, way: 1, road: '', at: [0, 0] } } }), [`${own[0]}|h4`, own[1]], link(2, 3, 2500, { limits: {} })]);
    const [tb, plain] = facts(rs, { links, vehicles: /** @type {any} */ ([{ name: 'TB', height: 4 }]) });
    expect(tb.km).toBe(5.5);
    expect(plain.km).toBe(3.5);
  });
});

describe('CO₂ per trip (backlog 110)', () => {
  const src = { source: 'S', url: 'https://example.test', year: 2024, retrieved: '2026-12-21' };
  /** A small filled table, not the shipped one: 40 l/100 km × 2.5 kg/l = 1000 g/km for a standard bus. */
  const co2Tables = {
    fuel: [{ fuel: 'diesel', unit: /** @type {const} */ ('l'), kgCo2PerUnit: 2.5, ...src }],
    consumption: [{ mode: 'bus', fuel: 'diesel', size: /** @type {const} */ ('standard'), per100km: 40, unit: /** @type {const} */ ('l'), ...src }],
  };
  const veh = (/** @type {any} */ o = {}) => ({ id: 'v', name: 'D1', colour: '', shortCode: '', transportMode: 'bus', fuelType: 'diesel', lowFloor: true, seats: 50, length: null, width: null, height: null, ...o });
  const withCo2 = (/** @type {any} */ rs, /** @type {any} */ vehicles, /** @type {any} */ tables = co2Tables) => lineFacts('L1', rs, { calendars: CAL, quayInfo: QUAYS, links: Object.fromEntries([link(1, 2, 1000), link(2, 3, 2500)]), vehicles, co2Tables: tables });
  const run = () => line([trip(['0700', '0710', '0720'], { vehicle: 'D1' })]);

  it('a routed bus trip with a diesel vehicle of 50 seats: the standard bus factor, km × g/km', () => {
    const [f] = withCo2(run(), [veh()]);
    expect(f.co2).toEqual({ g: 3500, gPerKm: 1000, factor: 'bus|diesel|standard', missing: null });
  });
  it('no vehicle on the trip is "vehicle"; an unrouted trip is "km" (and km wins)', () => {
    expect(withCo2(line([trip(['0700', '0710', '0720'])]), [veh()])[0].co2).toMatchObject({ g: null, missing: 'vehicle' });
    expect(withCo2(run(), [])[0].co2.missing).toBe('vehicle'); // the column names a vehicle that is not in the list
    const unrouted = lineFacts('L1', run(), { calendars: CAL, quayInfo: QUAYS, links: {}, vehicles: [veh()], co2Tables });
    expect(unrouted[0].co2.missing).toBe('km');
    expect(lineFacts('L1', line([trip(['0700', '0710', '0720'])]), { calendars: CAL, quayInfo: QUAYS, links: {}, vehicles: [], co2Tables })[0].co2.missing).toBe('km');
  });
  it('a vehicle without a mode on a bus line uses the line\'s mode; a vehicle without fuel or seats says so', () => {
    expect(withCo2(run(), [veh({ transportMode: '' })])[0].co2.factor).toBe('bus|diesel|standard');
    expect(withCo2(run(), [veh({ fuelType: '' })])[0].co2.missing).toBe('fuel');
    expect(withCo2(run(), [veh({ seats: null })])[0].co2.missing).toBe('seats');
  });
  it('a battery vehicle is 0 g, whatever the tables hold', () => {
    expect(withCo2(run(), [veh({ fuelType: 'battery', seats: null })], { fuel: [], consumption: [] })[0].co2).toEqual({ g: 0, gPerKm: 0, factor: 'zero|battery', missing: null });
  });
  // premise changed 2026-12-22 (consumption numbers filled): "factor" now needs a table without the row, the shipped ones calculate
  it('with no consumption row a diesel bus trip is "factor"', () => {
    const [f] = withCo2(run(), [veh()], { fuel: co2Tables.fuel, consumption: [] });
    expect(f.co2).toEqual({ g: null, gPerKm: null, factor: '', missing: 'factor' });
  });
  it('with the shipped tables a diesel bus trip is calculated: 38 l/100 km × 2.66 kg/l = 1010.8 g/km', () => {
    const [f] = lineFacts('L1', run(), { calendars: CAL, quayInfo: QUAYS, links: Object.fromEntries([link(1, 2, 1000), link(2, 3, 2500)]), vehicles: [veh()] });
    expect(f.co2.factor).toBe('bus|diesel|standard');
    expect(f.co2.gPerKm).toBeCloseTo(1010.8, 6);
    expect(f.co2.missing).toBeNull();
  });
});
