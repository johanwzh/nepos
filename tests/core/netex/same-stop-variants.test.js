// Point 8, the review's defects (2026-12-25): the same stop twice in a row is one call, and the variants of a trip (dates switched off on single times)
// must follow: their own journey IDs, their destinations, calls that become the same stop in a row when a stop between them is off, and a stop with
// three times in a row.
import { describe, it, expect } from 'vitest';
import { parseERN } from '../../../src/core/ern/parse.js';
import { journeyStops, tripVariants, variantSjIdOf, callAt } from '../../../src/core/netex/journeys.js';
import { uuid5 } from '../../../src/core/uuid5.js';
import { ern, run } from './review-c-helpers.js';

/** The first column of the first period of a parsed line. @param {any} rs */
const colOf = (rs) => { const per = rs.periods[0]; return rs.grids[`${per.id}:${per.setId}`].cols[0]; };
/** Switch a date range off on one time. @param {any} cell @param {string} from @param {string} to */
const off = (cell, from, to) => { cell.dates = [...(cell.dates ?? []), { from, to, on: false }]; };
const sjIds = (/** @type {string} */ xml) => [...xml.matchAll(/<ServiceJourney id="([^"]+)"/g)].map((m) => m[1]);
const count = (/** @type {string} */ xml, /** @type {RegExp} */ re) => (xml.match(re) ?? []).length;
const gridOf = (/** @type {string} */ text) => { const rs = parseERN(text); const per = rs.periods[0]; return { rs, grid: rs.grids[`${per.id}:${per.setId}`] }; };

describe('journey IDs of the variants of a trip with a merged call', () => {
  // A (0700), X passed, A (0713), C (0720), D (0730). First A time off on 6 Jan; C off on 5 and 6 Jan: 5 Jan = merged A, D; 6 Jan = the second A time only, D.
  const T = ['0700', '', '0713', '0720', '0730'];
  it('two variants whose calls sit on the same rows (the merged call and the second time only) get different IDs', () => {
    const x = run(ern({ rows: [0, 1, 0, 2, 3], cols: [{ t: T }] }), { tweak: (rs) => { const c = colOf(rs); off(c.cells[0], '20260106', '20260106'); off(c.cells[3], '20260105', '20260106'); } });
    const ids = sjIds(x.line);
    expect(ids.length).toBeGreaterThanOrEqual(3);
    expect(new Set(ids).size).toBe(ids.length); // (the probe reads the line from its text, which has no dates on single times: no probe check in these tests)
  });
  it('a variant without a merged call keeps the ID it always had', () => {
    const { rs, grid } = gridOf(ern({ rows: [0, 1, 2], cols: [{ t: ['0700', '0710', '0720'] }] }));
    off(colOf(rs).cells[1], '20260106', '20260106');
    const v = tripVariants(grid, grid.cols[0], ['20260105', '20260106']).find((y) => !y.main);
    expect(variantSjIdOf('TST', 'TST:ServiceJourney:base', /** @type {any} */ (v))).toBe(`TST:ServiceJourney:${uuid5('TST:ServiceJourney:base|calls:0,2')}`);
  });
  it('of three times in a row, dropping the first and dropping the middle are different variants with different IDs', () => {
    const { rs, grid } = gridOf(ern({ rows: [0, 1, 0, 1, 0, 2], cols: [{ t: ['0700', '', '0705', '', '0710', '0720'] }] }));
    const c = colOf(rs);
    off(c.cells[0], '20260106', '20260106');
    off(c.cells[2], '20260107', '20260107');
    const vs = tripVariants(grid, grid.cols[0], ['20260105', '20260106', '20260107']);
    const ids = vs.map((v) => variantSjIdOf('TST', 'TST:ServiceJourney:base', v));
    expect(vs).toHaveLength(3);
    expect(new Set(ids).size).toBe(3);
  });
});

describe('the destination of a variant that keeps only one of the two times of a merged call', () => {
  it('the start destination is still on the first stop (the pattern is the main one)', () => {
    const x = run(ern({ rows: [0, 1, 0, 2, 3], cols: [{ t: ['0700', '', '0713', '0720', '0730'] }] }), { tweak: (rs) => off(colOf(rs).cells[2], '20260105', '20260105') });
    expect(count(x.line, /<JourneyPattern id=/g)).toBe(1);
    expect(count(x.line, /<ServiceJourney id=/g)).toBeGreaterThanOrEqual(2);
  });
  it('a destination change on the first of the two rows stays when only the first time is kept', () => {
    const base = ern({ rows: [3, 0, 1, 0, 2], cols: [{ t: ['0650', '0700', '', '0713', '0720'] }], extra: ['#DST;2;Bergen;', '#DSK;0;1;;2'] });
    const x = run(base, { tweak: (rs) => off(colOf(rs).cells[3], '20260105', '20260105') });
    expect(count(x.line, /<JourneyPattern id=/g)).toBe(1);
  });
});

describe('a variant that makes two calls at one stop follow each other', () => {
  it('A, B, A, C all timed, B off on a day: that day the trip is A (arrives 0700, leaves 0710), C: one call at A, no stop to itself', () => {
    const { rs, grid } = gridOf(ern({ rows: [0, 1, 0, 2], cols: [{ t: ['0700', '0705', '0710', '0720'] }] }));
    off(colOf(rs).cells[1], '20260106', '20260106');
    const vs = tripVariants(grid, grid.cols[0], ['20260105', '20260106']);
    const v = /** @type {any} */ (vs.find((y) => !y.main));
    expect(v.calls.map((c) => [c.stopId, c.arrCell?.time ?? null, c.depCell.time])).toEqual([['NSR:Quay:1', '0700', '0710'], ['NSR:Quay:3', null, '0720']]);
    expect(vs.find((y) => y.main)?.calls).toHaveLength(4);
  });
  it('and the export of that day has the pattern with both its stops routed or none, never a link from a stop to itself', () => {
    const x = run(ern({ rows: [0, 1, 0, 2], cols: [{ t: ['0700', '0705', '0710', '0720'] }] }), { tweak: (rs) => off(colOf(rs).cells[1], '20260106', '20260106') });
    const patterns = [...x.line.matchAll(/<JourneyPattern id=[\s\S]*?<\/JourneyPattern>/g)].map((m) => count(m[0], /<StopPointInJourneyPattern /g)).sort();
    expect(patterns).toEqual([2, 4]);
  });
});

describe('three times at one stop in a row', () => {
  const T3 = ['0700', '', '0705', '', '0710', '0720'];
  it('callAt finds the call from every row of the three', () => {
    const { grid } = gridOf(ern({ rows: [0, 1, 0, 1, 0, 2], cols: [{ t: T3 }] }));
    const calls = journeyStops(grid, grid.cols[0]);
    expect([0, 2, 4, 5].map((ri) => callAt(calls, ri))).toEqual([0, 0, 0, 1]);
  });
  it('an interchange on the middle time is exported once, from the merged call', () => {
    const x = run(ern({ rows: [3, 0, 1, 0, 1, 0, 2], cols: [{ t: ['0650', '0700', '', '0705', '', '0713', '0720'], ix: [3, 1, 5, 2048] }, { t: ['', '', '', '', '', '0716', '0730'] }] }));
    expect(count(x.line, /<ServiceJourneyInterchange id=/g)).toBe(1);
    expect(x.probe.errors).toEqual([]);
  });
});
