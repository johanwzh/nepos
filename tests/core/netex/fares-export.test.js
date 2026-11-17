// The fares file (_fares.xml) of a delivery: stop-to-stop and zone products, prices per rider category, opt-in.
import { describe, it, expect } from 'vitest';
import { parseERN } from '../../../src/core/ern/parse.js';
import { buildNeTExFiles } from '../../../src/core/netex/export.js';
import { genFaresXml, exportableProducts, productPairs, categoryPrices } from '../../../src/core/netex/fares.js';
import { newProduct, setPrice } from '../../../src/core/fares.js';

const CATS = [
  { id: 'adult', name: 'Voksen', userType: 'adult', minAge: null, maxAge: null },
  { id: 'child', name: 'Barn', userType: 'child', minAge: 6, maxAge: 17 },
  { id: 'senior', name: 'Honnør', userType: 'senior', minAge: 67, maxAge: null },
];
const uid = (/** @type {number} */ n) => `5f0c2e1a-1111-4aaa-8bbb-${String(n).padStart(12, '0')}`;

/** A ferry line with an outbound set A→B and an inbound set B→A (a square pair), each carrying `fareIds`. */
function ern(fareIds = ['p1'], stops = ['NSR:Quay:1', 'NSR:Quay:2']) {
  const out = ['#LEV;T;TST', '#RUT;-1;1;Linje;;1;', '#SEK;NOG:Authority:aaaaaaaaaa1;F;1;0;0;0', '#SEK;NOG:Operator:bbbbbbbbbb2;B;0;1;0;0', '#TRM;water;localCarFerry', '#DST;1;B;'];
  [['Fram', 'outbound', stops], ['Tilbake', 'inbound', [...stops].reverse()]].forEach(([name, dir, list], i) => {
    out.push(`#TRA;${name};${dir}`, ...fareIds.map((id) => `#TAK;${id}`), `#UID;${uid(i + 1)}`, '#PER;;;;;;', '#KAL;h1', '#TAB;0;;;;', '#TUR;0;D;0;0;0;0', `#UID;${uid(10 + i)}`);
    /** @type {string[]} */ (list).forEach((s, k) => out.push(`#TRL;${k};${s};${s.slice(-1) === '1' ? 'Oanes' : s.slice(-1) === '2' ? 'Lauvvik' : 'Mellom'};0;-1;-1;-1;0;-1`, `#TRC;0;0${7 + k}00;0;0;0;0;0`));
    out.push('#DSK;0;0;;1');
  });
  return out.join('\r\n') + '\r\n';
}

/** @param {any} p @param {string[]} [fareIds] @param {string[]} [stops] */
function build(p, fareIds = ['p1'], stops, opts = {}) {
  const rs = parseERN(ern(fareIds, stops));
  const fares = { categories: CATS, products: Array.isArray(p) ? p : [p] };
  const files = buildNeTExFiles({ codespace: 'TST', deliveryName: 'T', routes: [{ code: 'r1', rs }], orgs: [], brandings: [],
    calendars: [{ id: 'h1', name: 'Vinter', ranges: [['20261201', '20270331']] }], timestamp: 'x', fares, ...opts });
  return files;
}
const fares = (/** @type {any[]} */ files) => files.find((f) => f.name === '_fares.xml')?.xml ?? '';
const count = (/** @type {string} */ s, /** @type {RegExp} */ re) => (s.match(re) ?? []).length;

/** The boat product: 50 NOK, children and seniors 50 %, both directions the same price. */
function boat() {
  let p = { ...newProduct('Enkeltbillett', CATS), id: 'p1', baseCategoryId: 'adult', discounts: [{ id: 'd1', categoryIds: ['child', 'senior'], percent: 50 }], calendarIds: ['h1'] };
  p = setPrice(p, 'NSR:Quay:1', 'NSR:Quay:2', 50, { mirror: true });
  return p;
}

describe('fares export: stop to stop', () => {
  it('writes one element with the inverse allowed for equal prices both ways, and a cell per category', () => {
    const x = fares(build(boat()));
    expect(count(x, /<DistanceMatrixElement id=/g)).toBe(1);
    expect(x).toContain('<InverseAllowed>true</InverseAllowed>');
    expect(count(x, /<Cell /g)).toBe(3);
    expect([...x.matchAll(/<Amount>(\d+)<\/Amount>/g)].map((m) => m[1])).toEqual(['50', '25', '25']);
    expect(x).toContain('<ChargingMomentType>anyTime</ChargingMomentType>');
    expect(x).toContain('<ProductType>singleTrip</ProductType>');
    expect(x).toContain('<DefaultCurrency>NOK</DefaultCurrency>');
  });

  it('refers to stop points and lines in other files without a version, and to its own objects with one', () => {
    const x = fares(build(boat()));
    expect(x).toMatch(/<StartStopPointRef ref="TST:ScheduledStopPoint:NSR-Quay-\d"\/>/);
    expect(x).toContain('<LineRef ref="TST:Line:r1"/>');
    expect(x).toContain('<OperatorRef ref="');
    expect(x).toMatch(/<UserProfileRef ref="TST:UserProfile:adult" version="1"\/>/);
    expect(x).not.toMatch(/ScheduledStopPointRef[^>]*version/);
  });

  it('is the last file of the delivery', () => {
    const files = build(boat());
    expect(files[files.length - 1].name).toBe('_fares.xml');
  });

  it('writes a directed element per pair on a staircase without a mirror', () => {
    const stops = ['NSR:Quay:1', 'NSR:Quay:3', 'NSR:Quay:2'];
    let p = boat();
    p = { ...p, prices: {} };
    // one set (no inbound carries it): only the lower triangle
    const rs = parseERN(ern([], stops));
    rs.tableSets[0].fareIds = ['p1'];
    for (const [a, b, v] of [['NSR:Quay:1', 'NSR:Quay:3', 10], ['NSR:Quay:1', 'NSR:Quay:2', 20], ['NSR:Quay:3', 'NSR:Quay:2', 30]]) p = setPrice(p, /** @type {string} */ (a), /** @type {string} */ (b), /** @type {number} */ (v));
    const files = buildNeTExFiles({ codespace: 'TST', deliveryName: 'T', routes: [{ code: 'r1', rs }], orgs: [], calendars: [{ id: 'h1', name: 'V', ranges: [['20261201', '20270331']] }], timestamp: 'x', fares: { categories: CATS, products: [p] } });
    const x = fares(files);
    expect(count(x, /<DistanceMatrixElement id=/g)).toBe(3);
    expect(count(x, /<InverseAllowed>false<\/InverseAllowed>/g)).toBe(3);
  });

  it('writes two elements when the two directions have different prices', () => {
    let p = boat();
    p = setPrice(p, 'NSR:Quay:2', 'NSR:Quay:1', 60);
    const x = fares(build(p));
    expect(count(x, /<DistanceMatrixElement id=/g)).toBe(2);
    expect(count(x, /<InverseAllowed>false<\/InverseAllowed>/g)).toBe(2);
  });

  it('skips a pair whose stop has no calls in the delivery', () => {
    let p = boat();
    p = setPrice(p, 'NSR:Quay:1', 'NSR:Quay:2', 50, { mirror: true });
    const rs = parseERN(ern(['p1']));
    // the stop-place lookup makes the sets a square pair; the price list also names a stop the line never calls at
    const data = { cs: 'TST', routes: [{ code: 'r1', rs }], usedStops: new Map([['NSR:Quay:1', { id: 'NSR:Quay:1', name: 'Oanes' }]]) };
    expect(productPairs(p, data)).toEqual([]);
    expect(exportableProducts({ categories: CATS, products: [p] }, data)).toEqual([]);
  });

  it('writes a time product as timeLimitedSingleTrip from activation, with its duration', () => {
    const x = fares(build({ ...boat(), coverage: 'time', minutes: 90, purchase: 'before' }));
    expect(x).toContain('<ProductType>timeLimitedSingleTrip</ProductType>');
    expect(x).toContain('<UsageTrigger>activation</UsageTrigger>');
    expect(x).toContain('<StandardDuration>PT90M</StandardDuration>');
    expect(x).not.toContain('<ActivationMeans>');
    expect(x).toContain('<ChargingMomentType>beforeTravel</ChargingMomentType>');
  });

  it('writes a single-trip product with its usage and no duration', () => {
    const x = fares(build({ ...boat(), purchase: 'onboard' }));
    expect(x).toContain('<UsageTrigger>startOutboundRide</UsageTrigger>');
    expect(x).toContain('<ActivationMeans>noneRequired</ActivationMeans>');
    expect(x).toContain('<ChargingMomentType>onStartOfTravel</ChargingMomentType>');
  });

  it('gives the product the first and last day of its calendars, and none without calendars', () => {
    expect(fares(build(boat()))).toMatch(/<FromDate>2026-12-01T00:00:00<\/FromDate>\s*<ToDate>2027-03-31T23:59:59<\/ToDate>/);
    expect(fares(build({ ...boat(), calendarIds: [] }))).not.toContain('<validityConditions>');
  });

  it('with mixed currencies writes no default and a currency on each price', () => {
    let q = { ...boat(), id: 'p2', name: 'Svensk', currency: 'SEK' };
    q = setPrice(q, 'NSR:Quay:1', 'NSR:Quay:2', 50, { mirror: true });
    const x = fares(build([boat(), q], ['p1', 'p2']));
    expect(x).not.toContain('<DefaultCurrency>');
    expect(x).toContain('<Currency>SEK</Currency>');
    expect(x).toContain('<Currency>NOK</Currency>');
  });

  it('writes nothing when no product is exportable', () => {
    expect(fares(build(boat(), []))).toBe('');
    expect(genFaresXml({ fares: { categories: CATS, products: [] }, data: { cs: 'TST', routes: [], usedStops: new Map() } })).toBeNull();
  });

  it('writes nothing when the option is off', () => {
    expect(fares(build(boat(), ['p1'], undefined, { fares: null }))).toBe('');
  });

  it('keeps its ids between two runs', () => {
    expect(fares(build(boat()))).toBe(fares(build(boat())));
  });

  it('prices the base category and the discounted ones, and leaves a category in neither unpriced', () => {
    const p = { ...boat(), discounts: [{ id: 'd1', categoryIds: ['child'], percent: 50 }] };
    expect(categoryPrices(p, CATS, 51).map((o) => [o.category.id, o.amount])).toEqual([['adult', 51], ['child', 26]]);
  });
});

describe('fares export: zones', () => {
  const zoneProduct = () => ({ ...newProduct('Enkeltbillett sone', CATS), id: 'z1', baseCategoryId: 'adult', basis: /** @type {'zone'} */ ('zone'), coverage: /** @type {'time'} */ ('time'), minutes: 90, purchase: /** @type {'before'} */ ('before'),
    discounts: [{ id: 'd1', categoryIds: ['child', 'senior'], percent: 50 }],
    zoneAuthority: 'AKT:Authority:AKT_ID', zones: [{ id: 'AKT:FareZone:1', name: 'Bykle' }, { id: 'AKT:FareZone:2', name: 'Valle' }], zoneSteps: [45, 70, 95] });

  it('writes intervals 1, 2 and 3 or more, zone references without a version and a cell per category and step', () => {
    const x = fares(build(zoneProduct(), []));
    expect(x).toContain('<TariffBasis>zone</TariffBasis>');
    expect(count(x, /<GeographicalInterval id=/g)).toBe(3);
    expect(count(x, /<EndGeographicalValue>/g)).toBe(2);
    expect(x).toMatch(/<StartGeographicalValue>3<\/StartGeographicalValue>\s*<IntervalType>/);
    expect(x).toContain('<FareZoneRef ref="AKT:FareZone:1"/>');
    expect(x).toContain('<ValidityParameterGroupingType>OR</ValidityParameterGroupingType>');
    expect(count(x, /<GeographicalIntervalPrice /g)).toBe(9);
    expect(count(x, /<DistanceMatrixElement /g)).toBe(0);
    expect(x).toContain('<StandardDuration>PT90M</StandardDuration>');
  });

  it('does not write a zone product without zones or without a price', () => {
    expect(fares(build({ ...zoneProduct(), zones: [] }, []))).toBe('');
    expect(fares(build({ ...zoneProduct(), zoneSteps: [null] }, []))).toBe('');
  });

  it('writes both kinds side by side', () => {
    const x = fares(build([boat(), zoneProduct()]));
    expect(count(x, /<PreassignedFareProduct /g)).toBe(2);
    expect(count(x, /<UserProfile /g)).toBe(3);
  });
});
