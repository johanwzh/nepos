// The status strip's first context → info pair (2.8): a trip column's served stops and duration.
import { describe, it, expect } from 'vitest';
import { tripFacts } from '../../src/core/trip-facts.js';

const stop = (/** @type {string} */ name, extra = {}) => ({ name, stopId: `NSR:Quay:${name}`, bold: false, sep: false, isDwellArr: false, price: null, ...extra });
const cell = (/** @type {string} */ time, dayOffset = 0) => ({ time, dayOffset, suffix: '', interchange: null });
const grid = (/** @type {any[]} */ stops) => ({ stops });

describe('tripFacts', () => {
  it('counts the timed stops and the minutes from first to last time', () => {
    const g = grid([stop('A'), stop('B'), stop('C')]);
    expect(tripFacts(g, { cells: [cell('0800'), cell('0830'), cell('0925')] })).toEqual({ stops: 3, minutes: 85 });
  });

  it('does not count a passed stop (|) or an empty one', () => {
    const g = grid([stop('A'), stop('B'), stop('C'), stop('D')]);
    expect(tripFacts(g, { cells: [cell('0800'), cell('|'), undefined, cell('0840')] })).toEqual({ stops: 2, minutes: 40 });
  });

  it('counts a waiting stop (arrival + departure rows) once', () => {
    const g = grid([stop('A'), stop('B', { isDwellArr: true }), stop('B'), stop('C')]);
    const cols = { cells: [cell('0800'), cell('0810'), cell('0815'), cell('0830')] };
    expect(tripFacts(g, cols)).toEqual({ stops: 3, minutes: 30 });
  });

  it('counts an arrival row alone when the departure row has no time', () => {
    const g = grid([stop('A'), stop('B', { isDwellArr: true }), stop('B')]);
    expect(tripFacts(g, { cells: [cell('0800'), cell('0810'), undefined] })).toEqual({ stops: 2, minutes: 10 });
  });

  it('is right over midnight, by day offset or by the clock wrapping round', () => {
    const g = grid([stop('A'), stop('B'), stop('C')]);
    expect(tripFacts(g, { cells: [cell('2330'), cell('0010', 1), cell('0050', 1)] })).toEqual({ stops: 3, minutes: 80 });
    expect(tripFacts(g, { cells: [cell('2330'), cell('0010'), cell('0050')] })).toEqual({ stops: 3, minutes: 80 });
  });

  it('gives 0 minutes for a single time', () => {
    const g = grid([stop('A'), stop('B')]);
    expect(tripFacts(g, { cells: [cell('0800'), undefined] })).toEqual({ stops: 1, minutes: 0 });
  });

  it('gives null for an empty column', () => {
    const g = grid([stop('A'), stop('B')]);
    expect(tripFacts(g, { cells: [undefined, cell('|')] })).toBeNull();
    expect(tripFacts(g, { cells: [] })).toBeNull();
  });
});
