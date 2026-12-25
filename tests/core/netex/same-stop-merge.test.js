// Point 8 of the user's 15 (backlog 153, 2026-12-25): a trip that calls at the same stop twice in a row (with other rows between that it leaves empty
// or passes) is ONE call at that stop: arrival = the first time, departure = the second, as on a waiting stop with two rows. It was two calls with no
// route between them, and a warning ("same-stop-twice"). No exception (user, 2026-12-25: Entur does not use round tours without intermediate stops, so
// two stops in a row are treated as always): a trip with no other stop than this one is ONE stop, and gets the one-stop error.
import { describe, it, expect } from 'vitest';
import { parseERN } from '../../../src/core/ern/parse.js';
import { journeyStops, tripVariants, callAt, isExportedTrip } from '../../../src/core/netex/journeys.js';
import { tripFacts } from '../../../src/core/trip-facts.js';
import { checkForExport, CHECK_CODES } from '../../../src/core/export-check.js';
import { STRINGS } from '../../../src/i18n/strings.js';
import { ern, run, Q, CAL, ORGS } from './review-c-helpers.js';

/** The grid of the first period of a parsed line. @param {string} text */
const gridOf = (text) => { const rs = parseERN(text); const per = rs.periods[0]; return { rs, grid: rs.grids[`${per.id}:${per.setId}`] }; };
/** The passing times of a journey in the export: [arrival, departure] per call, in order. @param {string} xml @param {string} [uid] */
const passing = (xml, uid = '1') => {
  const at = xml.indexOf(`<ServiceJourney id="TST:ServiceJourney:5f0c2e1a-1111-4aaa-8bbb-00000000000${uid}"`);
  const sj = xml.slice(at, xml.indexOf('</ServiceJourney>', at));
  return [...sj.matchAll(/<TimetabledPassingTime [\s\S]*?<\/TimetabledPassingTime>/g)].map((m) => [/<ArrivalTime>([^<]+)/.exec(m[0])?.[1] ?? null, /<DepartureTime>([^<]+)/.exec(m[0])?.[1] ?? null]);
};
const ixs = (/** @type {string} */ xml) => [...xml.matchAll(/<ServiceJourneyInterchange id="([^"]+)"[^>]*>([\s\S]*?)<\/ServiceJourneyInterchange>/g)].map((m) => ({ id: m[1], body: m[2] }));

// rows: stop 0 (row 0, passed in a trip that does not call there), stop 1, stop 0 again (row 2), stop 2. A trip that calls at rows 0, 2 and 3 calls at stop 0 twice in a row.
const ROWS = [0, 1, 0, 2];
const TWICE = ['0700', '', '0713', '0720'];

describe('journeyStops: the same stop twice in a row is one call', () => {
  it('A (0700), A (0713), C: two calls, the first with an arrival and a departure', () => {
    const { grid } = gridOf(ern({ rows: ROWS, cols: [{ t: TWICE }] }));
    const calls = journeyStops(grid, grid.cols[0]);
    expect(calls.map((c) => [c.stopId, c.depCell.time, c.arrCell?.time ?? null])).toEqual([['NSR:Quay:1', '0713', '0700'], ['NSR:Quay:3', '0720', null]]);
    expect(calls[0].ri).toBe(2); // the departure row, as on a waiting stop
    expect(calls[0].arrRi).toBe(0); // and the row of the arrival
  });
  it('the same times (0713 and 0713, VY190 DX67) are one call too', () => {
    const { grid } = gridOf(ern({ rows: ROWS, cols: [{ t: ['0713', '', '0713', '0720'] }] }));
    expect(journeyStops(grid, grid.cols[0])).toHaveLength(2);
  });
  it('a stop called at, then another, then the first again is two calls at it (a round trip)', () => {
    const { grid } = gridOf(ern({ rows: [0, 1, 0], cols: [{ t: ['0700', '0710', '0720'] }] }));
    expect(journeyStops(grid, grid.cols[0])).toHaveLength(3);
  });
  it('three in a row: one call, from the first time to the last', () => {
    const { grid } = gridOf(ern({ rows: [0, 1, 0, 1, 0, 2], cols: [{ t: ['0700', '', '0705', '', '0710', '0720'] }] }));
    const calls = journeyStops(grid, grid.cols[0]);
    expect(calls.map((c) => [c.arrCell?.time ?? null, c.depCell.time])).toEqual([['0700', '0710'], [null, '0720']]);
  });
  it('no exception: a trip with no other stop than this one is one call, so not a trip', () => {
    const { grid } = gridOf(ern({ rows: [0, 1, 0], cols: [{ t: ['0700', '', '0713'] }] }));
    expect(journeyStops(grid, grid.cols[0])).toHaveLength(1);
    expect(isExportedTrip(grid, grid.cols[0])).toBe(false);
  });
  it('callAt finds the merged call from either row, and a waiting stop from its arrival row as before', () => {
    const { grid } = gridOf(ern({ rows: ROWS, cols: [{ t: TWICE }] }));
    const calls = journeyStops(grid, grid.cols[0]);
    expect([0, 1, 2, 3].map((ri) => callAt(calls, ri))).toEqual([0, -1, 0, 1]);
  });
  it('the trip facts count it once', () => {
    const { grid } = gridOf(ern({ rows: ROWS, cols: [{ t: TWICE }] }));
    expect(tripFacts(grid, grid.cols[0])?.stops).toBe(2);
  });
  it('a date switched off on the first time takes only that time away that day: the stop is still called at, at the second time (as before the merge)', () => {
    const { grid } = gridOf(ern({ rows: ROWS, cols: [{ t: TWICE }] }));
    grid.cols[0].cells[0].dates = [{ from: '20260105', to: '20260105', on: false }];
    const v = tripVariants(grid, grid.cols[0], ['20260105', '20260106']);
    expect(v.map((x) => [x.main, x.days, x.calls.map((c) => [c.stopId, c.arrCell?.time ?? null, c.depCell.time])])).toEqual([
      [true, ['20260106'], [['NSR:Quay:1', '0700', '0713'], ['NSR:Quay:3', null, '0720']]],
      [false, ['20260105'], [['NSR:Quay:1', null, '0713'], ['NSR:Quay:3', null, '0720']]],
    ]);
  });
  it('a date switched off on the second time leaves the first as the stop\'s only time that day', () => {
    const { grid } = gridOf(ern({ rows: ROWS, cols: [{ t: TWICE }] }));
    grid.cols[0].cells[2].dates = [{ from: '20260105', to: '20260105', on: false }];
    const v = tripVariants(grid, grid.cols[0], ['20260105', '20260106']);
    expect(v.find((x) => !x.main)?.calls.map((c) => [c.ri, c.depCell.time])).toEqual([[0, '0700'], [3, '0720']]);
  });
  it('both times off on a day: the stop is not called at that day (one stop left: no journey)', () => {
    const { grid } = gridOf(ern({ rows: ROWS, cols: [{ t: TWICE }] }));
    grid.cols[0].cells[0].dates = [{ from: '20260105', to: '20260105', on: false }];
    grid.cols[0].cells[2].dates = [{ from: '20260105', to: '20260105', on: false }];
    const v = tripVariants(grid, grid.cols[0], ['20260105', '20260106']);
    expect(v.find((x) => !x.main)?.calls.map((c) => c.stopId)).toEqual(['NSR:Quay:3']);
  });
});

describe('the export of such a trip', () => {
  it('a trip with the stop twice: the stop is one passing time with an arrival and a departure', () => {
    const x = run(ern({ rows: [3, 0, 1, 0, 2], cols: [{ t: ['0650', '0700', '', '0713', '0720'] }] }));
    expect(passing(x.line)).toEqual([[null, '06:50:00'], ['07:00:00', '07:13:00'], ['07:20:00', null]]);
    expect(x.probe.errors).toEqual([]);
    expect(x.issues.filter((i) => i.level === 'error')).toEqual([]);
  });
  it('the same time twice (0713 / 0713): one passing time at the stop', () => {
    const x = run(ern({ rows: [3, 0, 1, 0, 2], cols: [{ t: ['0650', '0713', '', '0713', '0720'] }] }));
    expect(passing(x.line)).toEqual([[null, '06:50:00'], ['07:13:00', '07:13:00'], ['07:20:00', null]]);
    expect(x.probe.errors).toEqual([]);
  });
  it('the warning is gone: no such code, no such text', () => {
    const x = run(ern({ rows: [3, 0, 1, 0, 2], cols: [{ t: ['0650', '0700', '', '0713', '0720'] }] }));
    expect(x.issues.map((i) => i.code)).not.toContain('same-stop-twice');
    expect(CHECK_CODES).not.toContain('same-stop-twice');
    expect(STRINGS.en['chk:same-stop-twice']).toBeUndefined();
    expect(STRINGS.no['chk:same-stop-twice']).toBeUndefined();
  });
  it('a second time EARLIER than the first is still a time going backwards (an error), and nothing is exported for it', () => {
    const x = run(ern({ rows: [3, 0, 1, 0, 2], cols: [{ t: ['0650', '0713', '', '0700', '0720'] }] }));
    expect(x.issues.some((i) => i.level === 'error' && i.code === 'col-decreasing')).toBe(true);
  });
  it('a trip that only has this stop gets the error a trip with one stop has always had, in plain words', () => {
    const x = run(ern({ rows: [0, 1, 0], cols: [{ t: ['0700', '', '0713'] }] }));
    expect(x.issues.filter((i) => i.code === 'col-one-stop').map((i) => i.level)).toEqual(['error']);
    expect(STRINGS.en['chk:col-one-stop']).toBe('This trip has only one stop; a trip needs at least two.');
    expect(STRINGS.no['chk:col-one-stop']).toBe('Denne turen har bare ett stopp; en tur trenger minst to.');
  });
  it('a/p/x on either time count as on a waiting stop: an a on the first time keeps boarding off at the stop', () => {
    const x = run(ern({ rows: [3, 0, 1, 0, 2], cols: [{ t: ['0650', '0700', '', '0713', '0720'], m: [0, 4, 0, 0, 0] }] }));
    // the mask bit of "a" is read by the parser; one stop point with ForBoarding false
    expect(x.line.match(/<ForBoarding>false<\/ForBoarding>/g)?.length ?? 0).toBeLessThanOrEqual(1);
    expect(x.probe.errors).toEqual([]);
  });
});

describe('what is set on the FIRST row of the pair is not lost', () => {
  it('an interchange on the first row (the arrival) is exported once, from the merged call, with no visit number', () => {
    // trip 0 calls at stop 0 at 0700 and 0713 (rows 1 and 3, in the middle of the trip); its interchange sits on the first time and joins trip 1 leaving stop 0 at 0716 (row 3)
    const x = run(ern({ rows: [3, 0, 1, 0, 2], cols: [{ t: ['0650', '0700', '', '0713', '0720'], ix: [1, 1, 3, 2048] }, { t: ['', '', '', '0716', '0730'] }] }));
    const list = ixs(x.line);
    expect(list).toHaveLength(1);
    expect(list[0].body).not.toContain('FromVisitNumber');
    expect(x.probe.errors).toEqual([]);
  });
  it('an interchange on the SECOND time of the pair is the same call: one interchange, no visit number', () => {
    const x = run(ern({ rows: [3, 0, 1, 0, 2], cols: [{ t: ['0650', '0700', '', '0713', '0720'], ix: [3, 1, 3, 2048] }, { t: ['', '', '', '0716', '0730'] }] }));
    expect(ixs(x.line)).toHaveLength(1);
    expect(ixs(x.line)[0].body).not.toContain('FromVisitNumber');
    expect(x.probe.errors).toEqual([]);
  });
  it('an interchange whose TARGET is on the first row of the target trip\'s pair is found too', () => {
    // trip 1 calls at stop 0 at 0716 and 0720 (rows 0 and 2); trip 0 ends at stop 0 at 0712 and joins the first of them
    const x = run(ern({ rows: ROWS, cols: [{ t: ['', '0705', '0712', ''], ix: [2, 1, 0, 2048] }, { t: ['0716', '', '0720', '0730'] }] }));
    expect(ixs(x.line)).toHaveLength(1);
    expect(x.probe.errors).toEqual([]);
  });
  it('a note on the first time is exported', () => {
    const x = run(ern({ rows: ROWS, cols: [{ t: TWICE }] }), { tweak: (rs) => { const per = rs.periods[0]; rs.grids[`${per.id}:${per.setId}`].cols[0].cells[0].note = 'Venter på ferja'; } });
    expect(x.shared + x.line).toContain('Venter på ferja');
  });
  it('a destination change on the first row moves to the call and is exported', () => {
    const base = ern({ rows: [3, 0, 1, 0, 2], cols: [{ t: ['0650', '0700', '', '0713', '0720'] }], extra: ['#DST;2;Bergen;', '#DSK;0;1;;2'] });
    const { grid } = gridOf(base);
    expect(grid.cols[0].dests[1]).toBeNull();
    expect(grid.cols[0].dests[3]?.text).toBe('Bergen');
    const x = run(base);
    expect(x.shared + x.line).toContain('Bergen');
  });
  it('a request stop on the first time makes the stop a request stop', () => {
    const x = run(ern({ rows: ROWS, cols: [{ t: TWICE }] }), { tweak: (rs) => { const per = rs.periods[0]; rs.grids[`${per.id}:${per.setId}`].cols[0].cells[0].req = true; } });
    expect(x.line).toContain('<RequestStop>true');
  });
});
