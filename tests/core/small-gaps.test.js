// Review 81 (H-10): small gaps the reviewer's trial faults found. Each test passes on the code as it is and would fail
// if the fault named in the title were put back.
import { describe, it, expect } from 'vitest';
import { normalizeRanges } from '../../src/core/calendars.js';
import { isExportedTrip, journeyStops } from '../../src/core/netex/journeys.js';

describe('normalizeRanges', () => {
  it('a range inside another does not shorten it (D1)', () => {
    expect(normalizeRanges([['20260101', '20260131'], ['20260110', '20260115']])).toEqual([['20260101', '20260131']]);
    expect(normalizeRanges([['20260110', '20260115'], ['20260101', '20260131']])).toEqual([['20260101', '20260131']]);
  });
  it('joins ranges that touch or overlap, keeps a gap, and does not change what it was given', () => {
    const given = /** @type {[string, string][]} */ ([['20260105', '20260110'], ['20260111', '20260120'], ['20260201', '20260205']]);
    const copy = JSON.parse(JSON.stringify(given));
    expect(normalizeRanges(given)).toEqual([['20260105', '20260120'], ['20260201', '20260205']]);
    expect(given).toEqual(copy);
  });
});

describe('a trip with one stop (J1, X2)', () => {
  const grid = { stops: [{ name: 'A', stopId: 'NSR:Quay:1' }, { name: 'B', stopId: 'NSR:Quay:2' }] };
  const cell = (/** @type {string} */ time) => ({ time, dayOffset: 0 });
  it('is not an exported trip, and two stops are', () => {
    expect(isExportedTrip(grid, { cells: [cell('0700'), cell('')] })).toBe(false);
    expect(isExportedTrip(grid, { cells: [cell('0700'), cell('0710')] })).toBe(true);
  });
  it('a time on a row without a stop ID does not make a call', () => {
    const g = { stops: [{ name: 'A', stopId: 'NSR:Quay:1' }, { name: 'B', stopId: '' }] };
    expect(journeyStops(g, { cells: [cell('0700'), cell('0710')] })).toHaveLength(1);
  });
});
