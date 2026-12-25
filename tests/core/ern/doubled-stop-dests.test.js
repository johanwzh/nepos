// The same stop twice in a row is one call (point 8, 25 December 2026). Released 2.8.3 had two calls there and writes a destination on the first of the
// two rows (#DSK;0;1 below: written by 2.8.3's own serializer from a grid with the change on that row). Such a file must open for editing, the
// destination must go to the stop's row, and nothing may disappear: where the stop's row cannot take it, it stays where it is, as a change on a row the
// trip does not serve (the export check warns about it), and the project check says so.
import { describe, it, expect } from 'vitest';
import { parseERN } from '../../../src/core/ern/parse.js';
import { serializeERN } from '../../../src/core/ern/serialize.js';
import { findLostRecords } from '../../../src/core/integrity/roundtrip.js';
import { checkRouteFile } from '../../../src/core/integrity/check.js';
import { normalizeDests, destRowMap } from '../../../src/core/destinations.js';
import { journeyStops } from '../../../src/core/netex/journeys.js';
import { ern, run } from '../netex/review-c-helpers.js';

const DST = ['#DST;2;Bergen;', '#DST;3;Stavanger;'];
/** Stops: S3 (row 0), A (row 1), X (row 2, passed), A (row 3), C (row 4). A trip that calls at rows 0, 1, 3, 4 calls twice in a row at A. */
const MID = { rows: [3, 0, 1, 0, 2], t: ['0650', '0700', '', '0713', '0720'] };
const file = (/** @type {{ rows: number[], t: string[] }} */ s, /** @type {string[]} */ dsk) => ern({ rows: s.rows, cols: [{ t: s.t }], extra: [...DST, ...dsk] });
const gridOf = (/** @type {string} */ text) => { const rs = parseERN(text); const per = rs.periods[0]; return { rs, grid: rs.grids[`${per.id}:${per.setId}`] }; };
const texts = (/** @type {any[]} */ d) => d.map((x) => x?.text ?? null);
const save = (/** @type {any} */ rs) => serializeERN(rs, '50', { delivery: { name: 'T', codespace: 'TST' } });
const codes = (/** @type {string} */ text) => checkRouteFile(text).issues.map((i) => `${i.severity}:${i.code}`);
const dsk = (/** @type {string} */ text) => text.split(/\r?\n/).filter((l) => l.startsWith('#DSK'));

describe('a change on the first of two rows at one stop (as 2.8.3 writes it)', () => {
  const text = file(MID, ['#DSK;0;1;;2']); // Oslo starts at row 0; Bergen on row 1, the first A
  it('opens for editing: not damaged, nothing is lost on save', () => {
    expect(checkRouteFile(text).status).not.toBe('damaged');
    expect(findLostRecords(text)).toEqual([]);
  });
  it('the change is on the stop\'s row (the second A) and the first A has none', () => {
    const { grid } = gridOf(text);
    expect(texts(grid.cols[0].dests)).toEqual([null, null, null, 'Bergen', null]);
    expect(grid.cols[0].dest?.text).toBe('Oslo');
  });
  it('the project check says the file is changed on save, as for a waiting stop', () => {
    expect(codes(text)).toContain('outdated:dest-on-first-time');
  });
  it('saving writes it on the stop\'s row, and that file is clean', () => {
    const saved = save(gridOf(text).rs);
    expect(dsk(saved)).toEqual(['#DSK;0;0;;1', '#DSK;0;3;;2']);
    expect(checkRouteFile(saved).issues.filter((i) => /^dest-/.test(i.code))).toEqual([]);
    expect(findLostRecords(saved)).toEqual([]);
  });
});

describe('a change on both rows', () => {
  const text = file(MID, ['#DSK;0;1;;2', '#DSK;0;3;;3']); // Bergen on the first A, Stavanger on the second
  it('opens for editing and nothing is lost', () => {
    expect(checkRouteFile(text).status).not.toBe('damaged');
    expect(findLostRecords(text)).toEqual([]);
  });
  it('both are kept: the stop\'s row keeps its own, the first A keeps the other as a change on a row the trip does not serve', () => {
    const { rs, grid } = gridOf(text);
    expect(texts(grid.cols[0].dests)).toEqual([null, 'Bergen', null, 'Stavanger', null]);
    expect(dsk(save(rs))).toEqual(['#DSK;0;0;;1', '#DSK;0;1;;2', '#DSK;0;3;;3']);
  });
  it('the project check says what happens, as a note', () => {
    expect(codes(text)).toContain('note:dest-on-first-time-kept');
  });
  it('the same text on both rows is two destinations too: nothing is dropped', () => {
    const same = file(MID, ['#DSK;0;1;;2', '#DSK;0;3;;2']);
    expect(findLostRecords(same)).toEqual([]);
    expect(texts(gridOf(same).grid.cols[0].dests)).toEqual([null, 'Bergen', null, 'Bergen', null]);
  });
});

describe('a doubled stop at the start of the trip (2.8.3 wrote the start on the first row, a change on the second)', () => {
  const FIRST = { rows: [0, 1, 0, 2], t: ['0700', '', '0713', '0720'] };
  it('a start on the first row only: it is the start, written on the stop\'s row, nothing lost', () => {
    const text = file(FIRST, []);
    expect(dsk(text)).toEqual(['#DSK;0;0;;1']);
    expect(findLostRecords(text)).toEqual([]);
    const { rs, grid } = gridOf(text);
    expect(grid.cols[0].dest?.text).toBe('Oslo');
    expect(dsk(save(rs))).toEqual(['#DSK;0;2;;1']);
    expect(findLostRecords(save(rs))).toEqual([]);
  });
  it('a start on the first row and a change on the second (2.8.3 wrote both): the later one is the start, the earlier stays as a change the trip does not serve, nothing is lost', () => {
    const text = file(FIRST, ['#DSK;0;2;;2']);
    expect(checkRouteFile(text).status).not.toBe('damaged');
    expect(findLostRecords(text)).toEqual([]);
    const { rs, grid } = gridOf(text);
    expect(grid.cols[0].dest?.text).toBe('Bergen');
    expect(texts(grid.cols[0].dests)).toEqual(['Oslo', null, null, null]);
    expect(codes(text)).toContain('note:dest-on-first-time-kept');
    expect(findLostRecords(save(rs))).toEqual([]);
  });
});

describe('a doubled stop at the end of the trip', () => {
  const LAST = { rows: [3, 0, 1, 0], t: ['0650', '0700', '', '0713'] };
  it('a change on its first row (2.8.3 wrote it) opens, stays where it is and is kept: the last stop takes no destination', () => {
    const text = file(LAST, ['#DSK;0;1;;2']);
    expect(checkRouteFile(text).status).not.toBe('damaged');
    expect(findLostRecords(text)).toEqual([]);
    const { rs, grid } = gridOf(text);
    expect(texts(grid.cols[0].dests)).toEqual([null, 'Bergen', null, null]);
    expect(dsk(save(rs))).toContain('#DSK;0;1;;2');
    expect(codes(text)).toContain('note:dest-on-first-time-kept');
  });
});

describe('the Validation says it right when a destination stays on an unused row of a stop the trip calls at', () => {
  it('a different change on both rows: a text about the stop\'s other row, not "where this trip does not stop"', () => {
    const x = run(file(MID, ['#DSK;0;1;;2', '#DSK;0;3;;3']));
    const codes = x.issues.map((i) => i.code);
    expect(codes).toContain('dest-unserved-same-stop');
    expect(codes).not.toContain('dest-unserved');
  });
  it('a change on a stop the trip does not call at keeps the old text', () => {
    const x = run(file(MID, ['#DSK;0;2;;2']));
    expect(x.issues.map((i) => i.code)).toContain('dest-unserved');
  });
});

describe('what would really be lost still makes the line read-only', () => {
  it('a destination on the trip\'s last stop (nothing follows it)', () => {
    const text = file(MID, ['#DSK;0;4;;2']);
    expect(checkRouteFile(text).status).toBe('damaged');
    expect(findLostRecords(text).map((x) => x.record)).toEqual(['#DSK']);
  });
  it('a destination on the stop\'s row that is not the stop of any call (another stop: no move, no loss)', () => {
    const text = file(MID, ['#DSK;0;2;;2']); // row 2 is X, a passed row
    expect(findLostRecords(text)).toEqual([]);
    expect(codes(text).filter((c) => /dest-on-first/.test(c))).toEqual([]);
  });
  it('a destination whose #DST is missing', () => {
    const text = file(MID, ['#DSK;0;1;;9']);
    expect(checkRouteFile(text).status).not.toBe('ok');
  });
});

describe('normalizeDests: a change follows the stop when its row stops being the call', () => {
  const noDests = () => { const g = gridOf(file(MID, [])); return g; };
  const d = (/** @type {string} */ text) => ({ text, vias: [] });
  it('two times typed into one stop: the change on the earlier row moves to the call (a middle stop)', () => {
    const { grid } = noDests();
    grid.cols[0].dests[1] = d('Bergen');
    normalizeDests(grid);
    expect(texts(grid.cols[0].dests)).toEqual([null, null, null, 'Bergen', null]);
  });
  it('the second time cleared: the change on that row goes back to the stop\'s row (the first time)', () => {
    const { grid } = noDests();
    grid.cols[0].cells[3] = null;
    grid.cols[0].dests[3] = d('Bergen');
    normalizeDests(grid);
    expect(texts(grid.cols[0].dests)).toEqual([null, 'Bergen', null, null, null]);
  });
  it('the first time cleared: the change on that row goes to the stop\'s row (the second time)', () => {
    const { grid } = noDests();
    grid.cols[0].cells[1] = null;
    grid.cols[0].dests[1] = d('Bergen');
    normalizeDests(grid);
    expect(texts(grid.cols[0].dests)).toEqual([null, null, null, 'Bergen', null]);
  });
  it('a stop\'s row that has a change of its own keeps it; the other stays flagged, nothing is dropped', () => {
    const { grid } = noDests();
    grid.cols[0].dests[1] = d('Bergen'); grid.cols[0].dests[3] = d('Stavanger');
    normalizeDests(grid);
    expect(texts(grid.cols[0].dests)).toEqual([null, 'Bergen', null, 'Stavanger', null]);
  });
  it('a change on a row of another stop that the trip does not serve is left alone (it is flagged, as before)', () => {
    const { grid } = noDests();
    grid.cols[0].dests[2] = d('Bergen');
    normalizeDests(grid);
    expect(texts(grid.cols[0].dests)).toEqual([null, null, 'Bergen', null, null]);
  });
  it('an untimed row of the stop after the last call is not part of any call: nothing moves, no note (as before)', () => {
    const { grid } = noDests();
    grid.cols[0].cells[3] = null; grid.cols[0].cells[4] = null; // the trip now ends at the first A (row 1); row 3 is the same stop, untimed
    grid.cols[0].dests[3] = d('Bergen');
    normalizeDests(grid);
    expect(texts(grid.cols[0].dests)).toEqual([null, null, null, 'Bergen', null]);
    expect([...destRowMap(grid, grid.cols[0])]).toEqual([]);
  });
  it('of several rows of the call, the nearest one moves (above and below the call alike)', () => {
    const g = gridOf(ern({ rows: [3, 0, 1, 0, 2, 0, 1], cols: [{ t: ['0650', '0700', '', '0713', '', '0720', '0730'] }], extra: DST }));
    g.grid.cols[0].dests[1] = d('Bergen'); g.grid.cols[0].dests[3] = d('Stavanger');
    normalizeDests(g.grid); // three times in a row at A, the call is on row 5
    expect(texts(g.grid.cols[0].dests)).toEqual([null, 'Bergen', null, null, null, 'Stavanger', null]);
    const h = gridOf(ern({ rows: [3, 0, 1, 0, 0, 2], cols: [{ t: ['0650', '0700', '', '', '', '0730'] }], extra: DST }));
    h.grid.stops[3].stopId = h.grid.stops[1].stopId; h.grid.stops[4].stopId = h.grid.stops[1].stopId; // rows 3 and 4 are untimed rows of the stop the trip calls at on row 1
    h.grid.cols[0].dests[3] = d('Stavanger'); h.grid.cols[0].dests[4] = d('Bergen');
    normalizeDests(h.grid);
    expect(texts(h.grid.cols[0].dests)).toEqual([null, 'Stavanger', null, null, 'Bergen', null]); // the nearer row (3) moved, the farther stays
  });
  it('destRowMap: the earlier row of a doubled stop and a cleared sibling row both point to the call', () => {
    const { grid } = noDests();
    expect([...destRowMap(grid, grid.cols[0])]).toEqual([[1, 3]]);
    grid.cols[0].cells[3] = null;
    expect(journeyStops(grid, grid.cols[0]).map((c) => c.ri)).toEqual([0, 1, 4]);
    expect([...destRowMap(grid, grid.cols[0])]).toEqual([[3, 1]]);
  });
});
