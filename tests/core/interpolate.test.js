import { describe, it, expect } from 'vitest';
import { cellToMins, minsToCell, interpolateTime, extrapolateTime, speedUnit, toKmh, interpolateSpan , fixDayOffsets, missingPasses } from '../../src/core/interpolate.js';

const stop = (/** @type {string} */ id, extra = {}) => ({ name: id, stopId: id, bold: false, sep: false, isDwellArr: false, price: null, ...extra });
const cell = (/** @type {string} */ time, dayOffset = 0) => ({ time, dayOffset, suffix: '', interchange: null });
// Stops on a north-south line; 0.09° latitude ≈ 10 km.
const POS = { A: [10, 60], B: [10, 60.09], C: [10, 60.27], D: [10, 60.36] };
const posOf = (/** @type {any} */ s) => /** @type {any} */ (POS)[s.stopId] ?? null;

describe('time helpers', () => {
  it('converts cells to minutes and back, across midnight', () => {
    expect(cellToMins(cell('0130', 1))).toBe(1530);
    expect(cellToMins(cell('|'))).toBe(null);
    expect(minsToCell(1530)).toEqual(cell('0130', 1));
  });
});

describe('interpolateTime', () => {
  it('spreads the time by distance between the known times', () => {
    // A 0700, B ?, C ?, D 0730 — B is 10 km of 40 km, C is 30 km of 40 km
    const grid = { stops: [stop('A'), stop('B'), stop('C'), stop('D')], cols: [{ cells: [cell('0700'), null, null, cell('0730')] }] };
    expect(interpolateTime(grid, 0, 1, posOf)?.time).toBe('0708');
    expect(interpolateTime(grid, 0, 2, posOf)?.time).toBe('0723');
  });

  it('goes forwards across midnight', () => {
    const grid = { stops: [stop('A'), stop('B'), stop('C')], cols: [{ cells: [cell('2350'), null, cell('0020')] }] };
    // A→B is 10 km of A→C's 30 km: a third of the 30 minutes after 2350
    expect(interpolateTime(grid, 0, 1, posOf)).toEqual(cell('0000', 1));
    const later = { stops: [stop('A'), stop('B'), stop('C')], cols: [{ cells: [cell('2350'), null, cell('0110', 1)] }] };
    expect(cellToMins(/** @type {any} */ (interpolateTime(later, 0, 1, posOf)))).toBeGreaterThan(1430);
  });

  it('is not possible without positions or without times on both sides', () => {
    const noPos = { stops: [stop('A'), stop('X'), stop('C')], cols: [{ cells: [cell('0700'), null, cell('0730')] }] };
    expect(interpolateTime(noPos, 0, 1, posOf)).toBe(null);
    const oneSide = { stops: [stop('A'), stop('B'), stop('C')], cols: [{ cells: [cell('0700'), null, null] }] };
    expect(interpolateTime(oneSide, 0, 1, posOf)).toBe(null);
  });

  it('treats two times going backwards by more than 12 hours as a typing error, not midnight', () => {
    const grid = { stops: [stop('A'), stop('B'), stop('C')], cols: [{ cells: [cell('0730'), null, cell('0720')] }] };
    expect(interpolateTime(grid, 0, 1, posOf)).toBe(null);
  });

  it('never fills a dwell departure before its arrival', () => {
    // B arrives 0715; the departure row of B is empty
    const grid = {
      stops: [stop('A'), stop('B', { isDwellArr: true }), stop('B'), stop('C')],
      cols: [{ cells: [cell('0700'), cell('0715'), null, cell('0730')] }],
    };
    expect(interpolateTime(grid, 0, 2, posOf)?.time).toBe('0715');
  });

  it('treats a dwell pair as one place', () => {
    // B arrives and departs (two rows, same stop): the dwell arrival row is skipped
    const grid = {
      stops: [stop('A'), stop('B', { isDwellArr: true }), stop('B'), stop('C')],
      cols: [{ cells: [cell('0700'), cell('0710'), null, cell('0730')] }],
    };
    expect(interpolateTime(grid, 0, 2, posOf)?.time).toBe('0710');
  });
});

describe('extrapolateTime', () => {
  const grid = () => ({ stops: [stop('A'), stop('B'), stop('C')], cols: [{ cells: [null, cell('0700'), null] }] });

  it('adds the travel time at a speed forwards and backwards', () => {
    // B → C is 20 km; at 60 km/h that is 20 minutes
    expect(extrapolateTime(grid(), 0, 2, 'fwd', 60, posOf)?.time).toBe('0720');
    // A → B is 10 km; at 60 km/h that is 10 minutes before
    expect(extrapolateTime(grid(), 0, 0, 'bwd', 60, posOf)?.time).toBe('0650');
  });

  it('refuses to go back past midnight of the first day', () => {
    const early = { stops: [stop('A'), stop('B')], cols: [{ cells: [null, cell('0005')] }] };
    expect(extrapolateTime(early, 0, 0, 'bwd', 60, posOf)).toBe(null);
    const nextDay = { stops: [stop('A'), stop('B')], cols: [{ cells: [null, cell('0005', 1)] }] };
    expect(extrapolateTime(nextDay, 0, 0, 'bwd', 60, posOf)).toEqual(cell('2355'));
  });

  it('is not possible without an anchor, a position or a speed', () => {
    expect(extrapolateTime(grid(), 0, 0, 'fwd', 60, posOf)).toBe(null);
    expect(extrapolateTime(grid(), 0, 2, 'fwd', 0, posOf)).toBe(null);
    const noPos = { stops: [stop('A'), stop('B'), stop('X')], cols: [{ cells: [null, cell('0700'), null] }] };
    expect(extrapolateTime(noPos, 0, 2, 'fwd', 60, posOf)).toBe(null);
  });
});

describe('speed units', () => {
  it('uses knots for boats and km/h for everything else', () => {
    expect(speedUnit(5)).toBe('knots'); // express boat
    expect(speedUnit(6)).toBe('knots'); // ship
    expect(speedUnit(7)).toBe('knots'); // car ferry
    expect(speedUnit(1)).toBe('kmh');   // bus
    expect(speedUnit(3)).toBe('kmh');   // train
    expect(toKmh(10, 'knots')).toBeCloseTo(18.52);
    expect(toKmh(50, 'kmh')).toBe(50);
  });
});

describe('interpolateSpan (a column, or the part of it that is selected)', () => {
  const times = (/** @type {any[]} */ fills) => fills.map((x) => `${x.ri}:${x.cell.time}`);

  it('fills every empty cell between the times inside the span, by distance', () => {
    const grid = { stops: [stop('A'), stop('B'), stop('C'), stop('D')], cols: [{ cells: [cell('0700'), null, null, cell('0730')] }] };
    expect(times(interpolateSpan(grid, 0, 0, 3, posOf))).toEqual(['1:0708', '2:0723']);
  });

  it('only between times inside the span: nothing before the first or after the last one', () => {
    const grid = { stops: [stop('A'), stop('B'), stop('C'), stop('D')], cols: [{ cells: [null, cell('0710'), null, cell('0730')] }] };
    expect(times(interpolateSpan(grid, 0, 0, 2, posOf))).toEqual([]); // 0730 is outside the span
    expect(times(interpolateSpan(grid, 0, 0, 3, posOf))).toEqual(['2:0723']); // C is 20 of the 30 km from B to D
  });

  it('leaves | cells alone but counts their stops, and splits evenly where a position is missing', () => {
    const grid = { stops: [stop('A'), stop('X'), stop('Y'), stop('D')], cols: [{ cells: [cell('0700'), cell('|'), null, cell('0730')] }] };
    expect(times(interpolateSpan(grid, 0, 0, 3, posOf))).toEqual(['2:0720']);
  });

  it('crosses midnight, and never gives a time earlier than the one before', () => {
    const grid = { stops: [stop('A'), stop('B'), stop('C'), stop('D')], cols: [{ cells: [cell('2350'), null, null, cell('0020', 1)] }] };
    const fills = interpolateSpan(grid, 0, 0, 3, posOf);
    expect(fills.map((x) => [x.cell.time, x.cell.dayOffset])).toEqual([['2358', 0], ['0013', 1]]); // 7.5 and 22.5 of 30 minutes, rounded
  });
});

describe('review fixes', () => {
  it('a dwell stop gets one time on both rows, also when the stretch is split evenly', () => {
    const grid = { stops: [stop('A'), stop('X', { isDwellArr: true }), stop('X'), stop('D')], cols: [{ cells: [cell('0800'), null, null, cell('0830')] }] };
    const fills = interpolateSpan(grid, 0, 0, 3, posOf); // X has no position: even split, the dwell pair counts once
    expect(fills.map((x) => `${x.ri}:${x.cell.time}`)).toEqual(['1:0815', '2:0815']);
  });
});

describe('fixDayOffsets (user test: interpolating across midnight)', () => {
  it('gives the times after midnight their +1 when they were typed without it', () => {
    const cell = (/** @type {string} */ time, dayOffset = 0) => ({ time, dayOffset, suffix: '', interchange: null });
    const col = { cells: [cell('2350'), cell('0000', 1), cell('0010'), null, cell('0020'), { time: '|', dayOffset: 0, suffix: '', interchange: null }] };
    fixDayOffsets(col);
    expect(col.cells.map((x) => x && [x.time, x.dayOffset])).toEqual([['2350', 0], ['0000', 1], ['0010', 1], null, ['0020', 1], ['|', 0]]);
  });

  it('changes nothing in a trip that does not pass midnight', () => {
    const col = { cells: [{ time: '0700', dayOffset: 0, suffix: '', interchange: null }, { time: '0650', dayOffset: 0, suffix: '', interchange: null }] };
    fixDayOffsets(col);
    expect(col.cells.map((x) => x.dayOffset)).toEqual([0, 0]); // a small step back is a typing error, not midnight
  });
});

describe('missingPasses (backlog 169: complete the table with | wherever it is missing)', () => {
  const pipe = () => cell('|');
  const rows = (/** @type {number} */ n, /** @type {Record<number, any>} */ dwell = {}) => Array.from({ length: n }, (_, i) => stop('S' + i, dwell[i] ?? {}));
  const col = (/** @type {any[]} */ cells, extra = {}) => ({ cells, ...extra });

  it('every empty cell between a trip\'s first and last time, in every column of the whole table', () => {
    const grid = { stops: rows(5), cols: [col([cell('0700'), null, null, cell('0710'), null]), col([null, cell('0800'), null, cell('0810'), cell('0820')])] };
    expect(missingPasses(grid)).toEqual([{ ci: 0, ri: 1 }, { ci: 0, ri: 2 }, { ci: 1, ri: 2 }]);
  });

  it('never before the first or after the last time, never over a time, a | or any cell that holds something', () => {
    const grid = { stops: rows(6), cols: [col([null, cell('0700'), pipe(), null, cell('0720'), null])] };
    expect(missingPasses(grid)).toEqual([{ ci: 0, ri: 3 }]);
  });

  it('a column with no time or one time gets nothing; the first and last time are the trip\'s own ends, | does not count as one', () => {
    const grid = { stops: rows(4), cols: [col([null, null, null, null]), col([null, cell('0700'), null, null]), col([pipe(), null, cell('0700'), null])] };
    expect(missingPasses(grid)).toEqual([]);
  });

  it('leaves the generated trips of a block alone (only the parent holds times)', () => {
    const grid = { stops: rows(3), cols: [col([cell('0700'), null, cell('0710')], { block: true }), col([null, null, null], { virt: 'band', of: 'x' })] };
    expect(missingPasses(grid)).toEqual([{ ci: 0, ri: 1 }]);
  });

  it('a stop on two rows that the trip serves keeps its other row empty (the trip waits there, it does not pass)', () => {
    // row 1 is the arrival row of the stop, row 2 its departure row: only the departure has a time
    const grid = { stops: rows(5, { 1: { isDwellArr: true } }), cols: [col([cell('0700'), null, cell('0710'), null, cell('0720')])] };
    expect(missingPasses(grid)).toEqual([{ ci: 0, ri: 3 }]);
  });

  it('does not change the grid', () => {
    const grid = { stops: rows(3), cols: [col([cell('0700'), null, cell('0710')])] };
    const before = JSON.stringify(grid);
    missingPasses(grid);
    expect(JSON.stringify(grid)).toBe(before);
  });
});
