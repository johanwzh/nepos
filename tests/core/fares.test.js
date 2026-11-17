// Fare products and price matrices (backlog 125): the model, the matrix cells, the square mate, the status.
import { describe, it, expect } from 'vitest';
import { defaultCategories, newProduct, normalizeFares, matrixStops, signature, cellOf, squareMate, requiredCells, matrixStatus, setPrice, derivedPrice, unusedCategories, pairKey, stepPrice, zoneCount, zoneStatus } from '../../src/core/fares.js';

/** A route state with one period per set and the given stop rows. @param {Record<string, any[]>} sets set name → [stopId | { stopId, isDwellArr }] */
function rs(sets, directions = {}) {
  const out = { tableSets: [], periods: [], grids: {} };
  let n = 1;
  for (const [name, stops] of Object.entries(sets)) {
    const set = { id: n, name, uid: `uid-${name}`, direction: /** @type {any} */ (directions)[name] ?? '' };
    out.tableSets.push(set);
    out.periods.push({ id: 100 + n, setId: n, calendarIds: [] });
    out.grids[`${100 + n}:${n}`] = { stops: stops.map((s) => (typeof s === 'string' ? { stopId: s, name: s } : { name: s.stopId, ...s })) };
    n++;
  }
  return out;
}
const stopsOf = (/** @type {string[]} */ ids) => ids.map((stopId) => ({ stopId, name: stopId }));

describe('fares: normalizing', () => {
  it('fills in defaults, drops broken entries and keeps unknown fields', () => {
    const f = normalizeFares({ future: 1, categories: [{ id: 'c1', name: 'Voksen', userType: 'adult', extra: true }, { name: 'no id' }, { id: 'c2', userType: 'bogus' }],
      products: [{ id: 'p1', name: 'Enkel', prices: { 'a>b': 50, 'a>c': 'x' }, currency: 'XXX', discounts: [{ id: 'd1', categoryIds: ['c2'], percent: 150 }], later: 'kept' }, 'junk'] });
    expect(f).toMatchObject({ future: 1 });
    expect(f.categories).toEqual([expect.objectContaining({ id: 'c1', extra: true, minAge: null }), expect.objectContaining({ id: 'c2', userType: 'other' })]);
    expect(f.products).toHaveLength(1);
    expect(f.products[0]).toMatchObject({ later: 'kept', currency: 'NOK', basis: 'pointToPoint', coverage: 'single', purchase: 'either', prices: { 'a>b': 50 }, mirror: {}, confirmed: {} });
    expect(f.products[0].discounts[0].percent).toBe(100);
    expect(normalizeFares(null)).toEqual({ categories: [], products: [] });
  });

  it('starts with Adult, Child and Senior; a new product is based on Adult', () => {
    const cats = defaultCategories({ adult: 'Voksen', child: 'Barn', senior: 'Honnør' });
    expect(cats.map((c) => c.userType)).toEqual(['adult', 'child', 'senior']);
    expect(new Set(cats.map((c) => c.id)).size).toBe(3);
    const p = newProduct('Enkelt', cats);
    expect(p).toMatchObject({ name: 'Enkelt', baseCategoryId: cats[0].id, basis: 'pointToPoint', currency: 'NOK', discounts: [], prices: {} });
  });

  it('a category offered to a discount row is not the base nor in another row', () => {
    const cats = defaultCategories({ adult: 'V', child: 'B', senior: 'H' });
    const p = { ...newProduct('P', cats), discounts: [{ id: 'd1', categoryIds: [cats[1].id], percent: 50 }] };
    expect(unusedCategories(p, cats).map((c) => c.userType)).toEqual(['senior']);
    expect(unusedCategories(p, cats, 'd1').map((c) => c.userType)).toEqual(['child', 'senior']);
  });
});

describe('fares: the matrix', () => {
  it('lists the stop rows of the first period; a waiting stop is one row; rows without a stop are left out', () => {
    const r = rs({ T: ['a', { stopId: 'b', isDwellArr: true }, 'b', { stopId: null }, 'c'] });
    expect(matrixStops(r, r.tableSets[0]).map((s) => s.stopId)).toEqual(['a', 'b', 'c']);
    expect(signature(stopsOf(['a', 'b', 'c']))).toBe('a|b|c');
  });

  it('cell (r, c) is the price from c to r: diagonal, lower, upper, and a loop\'s same stop', () => {
    const s = stopsOf(['a', 'b', 'a']);
    expect(cellOf(s, 1, 1).kind).toBe('diag');
    expect(cellOf(s, 1, 0)).toEqual({ kind: 'lower', from: 'a', to: 'b' });
    expect(cellOf(s, 0, 1).kind).toBe('upper');
    expect(cellOf(s, 2, 0).kind).toBe('same');
  });

  it('requires every lower pair once: a staircase of four has six, a loop skips the round trip, a figure of eight counts a pair once', () => {
    expect(requiredCells(stopsOf(['a', 'b', 'c', 'd']), false)).toHaveLength(6);
    expect(requiredCells(stopsOf(['a', 'b', 'c', 'd']), true)).toHaveLength(12);
    expect(requiredCells(stopsOf(['a', 'b', 'a']), false).map((p) => pairKey(p.from, p.to))).toEqual(['a>b', 'b>a']);
    // a figure of eight: a b c b a c ... the pair b>c occurs twice
    const eight = requiredCells(stopsOf(['a', 'b', 'c', 'b', 'c']), false).map((p) => pairKey(p.from, p.to));
    expect(new Set(eight).size).toBe(eight.length);
  });

  it('a square matrix needs one outbound and one inbound set whose stops (by stop place) are reversed', () => {
    const place = (/** @type {{ stopId: string }} */ s) => s.stopId.replace(/-[12]$/, '');
    const ok = rs({ Ut: ['a-1', 'b-1', 'c-1'], Inn: ['c-2', 'b-2', 'a-2'] }, { Ut: 'outbound', Inn: 'inbound' });
    expect(squareMate(ok, ok.tableSets[0], place)).toBe(ok.tableSets[1]);
    expect(squareMate(ok, ok.tableSets[1], place)).toBe(ok.tableSets[0]);
    const notReversed = rs({ Ut: ['a-1', 'b-1', 'c-1'], Inn: ['a-2', 'b-2', 'c-2'] }, { Ut: 'outbound', Inn: 'inbound' });
    expect(squareMate(notReversed, notReversed.tableSets[0], place)).toBeNull();
    const twoOut = rs({ A: ['a', 'b'], B: ['b', 'a'] }, { A: 'outbound', B: 'outbound' });
    expect(squareMate(twoOut, twoOut.tableSets[0], place)).toBeNull();
    const none = rs({ A: ['a', 'b'], B: ['b', 'a'] });
    expect(squareMate(none, none.tableSets[0], place)).toBeNull();
  });
});

describe('fares: status, prices, discounts', () => {
  const cats = defaultCategories({ adult: 'V', child: 'B', senior: 'H' });
  const stops = stopsOf(['a', 'b', 'c']);

  it('a square matrix with different stop IDs each way needs the other direction pairs, and is complete when they are filled', () => {
    const out = stopsOf(['a1', 'b1', 'c1']), back = stopsOf(['c2', 'b2', 'a2']);
    const pairs = requiredCells(out, back).map((p) => pairKey(p.from, p.to)).sort();
    expect(pairs).toEqual(['a1>b1', 'a1>c1', 'b1>c1', 'b2>a2', 'c2>a2', 'c2>b2']);
    let p = newProduct('P', cats);
    for (const k of pairs) { const [f, t] = k.split('>'); p = setPrice(p, f, t, 5); }
    p = { ...p, confirmed: { 'L|u': signature(out) } };
    expect(matrixStatus(p, out, 'L|u', back)).toBe('ok');
  });

  it('red while a required price is missing, orange until accepted for these stops, then no colour', () => {
    let p = newProduct('P', cats);
    expect(matrixStatus(p, stops, 'L|u', false)).toBe('red');
    for (const [f, t] of [['a', 'b'], ['a', 'c'], ['b', 'c']]) p = setPrice(p, f, t, 10);
    expect(matrixStatus(p, stops, 'L|u', false)).toBe('orange');
    p = { ...p, confirmed: { 'L|u': signature(stops) } };
    expect(matrixStatus(p, stops, 'L|u', false)).toBe('ok');
    expect(matrixStatus(p, stopsOf(['a', 'b', 'c', 'd']), 'L|u', false)).toBe('red'); // a stop was added
    expect(matrixStatus(p, stops, 'L|u', true)).toBe('red'); // a square also needs the way back
  });

  it('sets a price to two decimals, mirrored if asked, and deletes an empty or invalid one', () => {
    const p = newProduct('P', cats);
    expect(setPrice(p, 'a', 'b', 12.345).prices).toEqual({ 'a>b': 12.35 });
    expect(setPrice(p, 'a', 'b', 20, { mirror: true }).prices).toEqual({ 'a>b': 20, 'b>a': 20 });
    const q = setPrice(p, 'a', 'b', 20, { mirror: true });
    expect(setPrice(q, 'a', 'b', null, { mirror: true }).prices).toEqual({});
    expect(setPrice(q, 'a', 'b', NaN).prices).toEqual({ 'b>a': 20 });
  });

  it('a discounted price is a whole number, half up', () => {
    expect(derivedPrice(25, 50)).toBe(13);
    expect(derivedPrice(50, 50)).toBe(25);
  });
});

describe('fares: zone products', () => {
  it('normalizes the zone fields: defaults, string zone ids with :FareZone:, finite step prices or null', () => {
    const f = normalizeFares({ categories: [], products: [
      { id: 'p1', name: 'A' },
      { id: 'p2', name: 'B', zoneAuthority: 'AKT:Authority:1', zones: [{ id: 'AKT:FareZone:1', name: 'Bykle' }, { id: 'AKT:TariffZone:2', name: 'x' }, { id: 5 }, 'junk'], zoneSteps: [45, null, 'x', -3, 70.5, NaN] }] });
    expect(f.products[0]).toMatchObject({ zoneAuthority: '', zones: [], zoneSteps: [] });
    expect(f.products[1].zoneAuthority).toBe('AKT:Authority:1');
    expect(f.products[1].zones).toEqual([{ id: 'AKT:FareZone:1', name: 'Bykle' }]);
    expect(f.products[1].zoneSteps).toEqual([45, null, null, null, 70.5, null]);
  });

  it('prices by the number of zones, the last step meaning "or more"', () => {
    const p = { ...newProduct('Z', []), zoneSteps: [45, 70, 95] };
    expect([1, 2, 3, 4, 9].map((n) => stepPrice(p, n))).toEqual([45, 70, 95, 95, 95]);
    expect(stepPrice(p, 0)).toBeNull();
    expect(stepPrice({ ...p, zoneSteps: [] }, 1)).toBeNull();
    expect(stepPrice({ ...p, zoneSteps: [45, null] }, 2)).toBeNull();
  });

  it('counts zones travelled as borders crossed + 1 over the neighbours, the best of all combinations', () => {
    const nb = new Map([['A', ['B']], ['B', ['A', 'C']], ['C', ['B']], ['D', []]]);
    expect(zoneCount(['A'], ['A'], nb)).toBe(1);
    expect(zoneCount(['A'], ['B'], nb)).toBe(2);
    expect(zoneCount(['A'], ['C'], nb)).toBe(3);
    expect(zoneCount(['A'], ['D'], nb)).toBeNull();
    expect(zoneCount(['A', 'C'], ['B'], nb)).toBe(2); // a stop in two zones: the shortest
    expect(zoneCount(['A'], ['C', 'A'], nb)).toBe(1);
    expect(zoneCount([], ['A'], nb)).toBeNull();
  });

  it('is red without zones, steps or with an empty step', () => {
    const ok = { ...newProduct('Z', []), basis: /** @type {const} */ ('zone'), zones: [{ id: 'A:FareZone:1', name: 'A' }], zoneSteps: [45, 70] };
    expect(zoneStatus(ok)).toBe('ok');
    expect(zoneStatus({ ...ok, zones: [] })).toBe('red');
    expect(zoneStatus({ ...ok, zoneSteps: [] })).toBe('red');
    expect(zoneStatus({ ...ok, zoneSteps: [45, null] })).toBe('red');
  });
});
