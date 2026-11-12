import { describe, it, expect } from 'vitest';
import { readShared, readLine } from '../../../src/core/import/read.js';
import { draftLine, setGrid, setCalendars, dayMismatches, ownDates, weekdaysFromDates, columnCounts, cellTime, relabelSets, ENGLISH_LABELS } from '../../../src/core/import/lines.js';
import { isSettled } from '../../../src/core/import/tree.js';
import { tripDays, calendarDays } from '../../../src/core/calendars.js';
import { journeyStops } from '../../../src/core/netex/journeys.js';
import { sharedXml, lineXml } from '../../fixtures/import/netex.js';
import { BRANCHES_SHARED, BRANCHES_LINE } from '../../fixtures/import/branches.js';
import { stackBranches } from '../../../src/core/import/route-state.js';

/** @typedef {import('../../../src/core/calendars.js').Calendar} Calendar */
const WINTER = /** @type {Calendar} */ ({ id: 'W', name: 'Winter', ranges: [['20260105', '20260118']] });
const SPRING = /** @type {Calendar} */ ({ id: 'S', name: 'Spring', ranges: [['20260119', '20260201']] });

const stops = [1, 2, 3, 4].map((n) => ({ id: `S:${n}`, name: `Stop ${n}`, quay: n === 4 ? '' : `NSR:Quay:${n}` }));
const shared = readShared([sharedXml({
  stops,
  signs: [{ id: 'DD:sentrum', text: 'Sentrum' }, { id: 'DD:3', text: 'Stop 3', vias: ['DD:sentrum'] }, { id: 'DD:4', text: 'Stop 4' }],
  notices: [{ id: 'N:1', text: 'Schooldays only' }, { id: 'N:2', text: 'Waits for the ferry' }, { id: 'N:3', text: 'On the stop' }],
  assignments: [{ notice: 'N:3', object: 'S:2' }],
  dayTypes: [{ id: 'D:wd', days: 'Weekdays' }, { id: 'D:wdW', days: 'Weekdays' }, { id: 'D:sat', days: 'Saturday' }, { id: 'D:dates' }],
  periods: [{ id: 'P:all', from: '2026-01-05', to: '2026-02-01' }, { id: 'P:w', from: '2026-01-05', to: '2026-01-18' }],
  dayAssignments: [{ dayType: 'D:wd', period: 'P:all' }, { dayType: 'D:wd', date: '2026-01-07', available: false }, { dayType: 'D:wdW', period: 'P:w' },
    { dayType: 'D:sat', period: 'P:all' }, ...['2026-01-06', '2026-01-13', '2026-01-20', '2026-01-27', '2026-01-08'].map((date) => ({ dayType: 'D:dates', date }))],
})]);

/** @param {any} o */
const lineOf = (o) => readLine(shared, lineXml({ line: { id: 'L:1', operator: 'O:1', ...(o.line ?? {}) }, routes: o.routes ?? [{ id: 'R:out', direction: 'outbound' }, { id: 'R:in', direction: 'inbound' }],
  patterns: o.patterns ?? [{ id: 'JP:out', route: 'R:out', points: ['S:1', 'S:2', 'S:3'] }, { id: 'JP:in', route: 'R:in', points: ['S:3', 'S:2', 'S:1'] }], trips: o.trips, assignments: o.assignments }), 'l.xml');

/** Every column's days are its trips' dates (the import's promise). @param {any} draft @param {any} transform */
function expectExactDays(draft, transform = 'merge') {
  for (const set of draft.tree.sets) {
    const g = setGrid(draft, set, transform);
    expect(dayMismatches(g)).toEqual([]);
  }
}

describe('a line draft', () => {
  it('makes one table set per direction, shared by calendars where the line runs the same columns', () => {
    const ld = lineOf({ trips: [
      { id: 'T:1', pattern: 'JP:out', dayTypes: ['D:wd'], tripNo: '101', times: ['07:00:00', '07:10:00', '07:20:00'] },
      { id: 'T:2', pattern: 'JP:in', dayTypes: ['D:wd'], tripNo: '102', times: ['08:00:00', '08:10:00', '08:20:00'] },
    ] });
    const draft = draftLine(ld, { calendars: [WINTER, SPRING] });
    expect(draft.tree.sets.map((s) => [s.name, s.direction])).toEqual([['Outbound', 'outbound'], ['Inbound', 'inbound']]);
    expect(setCalendars(draft, draft.tree.sets[0]).map((c) => c.id)).toEqual(['W', 'S']);
    const g = setGrid(draft, draft.tree.sets[0], 'merge');
    expect(g.grid.cols).toHaveLength(1);
    expect(g.grid.cols[0].dayCode).toBe('DX67');
    expect(g.grid.cols[0].dates).toEqual([{ from: '20260107', to: '20260107', on: false }]);
    expect(g.grid.cols[0].tripNo).toBe('101');
    expect(g.grid.tripRow).toBe(true);
    expect(g.grid.stops.map((s) => s.stopId)).toEqual(['NSR:Quay:1', 'NSR:Quay:2', 'NSR:Quay:3']);
    expectExactDays(draft);
  });

  it('gives calendars where the columns differ table sets of their own, named after them', () => {
    const ld = lineOf({ trips: [
      { id: 'T:1', pattern: 'JP:out', dayTypes: ['D:wd'], times: ['07:00:00', '07:10:00', '07:20:00'] },
      { id: 'T:2', pattern: 'JP:out', dayTypes: ['D:wdW'], times: ['09:00:00', '09:10:00', '09:20:00'] },
    ] });
    const draft = draftLine(ld, { calendars: [WINTER, SPRING] });
    expect(draft.tree.sets.map((s) => s.name)).toEqual(['Outbound · Winter', 'Outbound · Spring']);
    // T:1 runs in both: once in each set
    expect([...draft.instances.keys()].sort()).toEqual(['T:1@0', 'T:1@1', 'T:2']);
    expect(setGrid(draft, draft.tree.sets[0], 'merge').grid.cols).toHaveLength(2);
    expect(setGrid(draft, draft.tree.sets[1], 'merge').grid.cols).toHaveLength(1);
    expectExactDays(draft);
  });

  it('gives each Route without a direction a set of its own', () => {
    const ld = lineOf({ routes: [{ id: 'R:a' }, { id: 'R:b' }], patterns: [{ id: 'JP:a', route: 'R:a', points: ['S:1', 'S:2'] }, { id: 'JP:b', route: 'R:b', points: ['S:2', 'S:1'] }],
      trips: [{ id: 'T:a', pattern: 'JP:a', dayTypes: ['D:wd'], times: ['07:00:00', '07:10:00'] }, { id: 'T:b', pattern: 'JP:b', dayTypes: ['D:wd'], times: ['08:00:00', '08:10:00'] }] });
    const draft = draftLine(ld, { calendars: [WINTER] });
    expect(draft.tree.sets.map((s) => [s.name, s.direction])).toEqual([['Route 1', ''], ['Route 2', '']]);
  });

  it('puts trips with another operator or submode in sets of their own; another mode is left out', () => {
    const ld = lineOf({ trips: [
      { id: 'T:1', pattern: 'JP:out', dayTypes: ['D:wd'], times: ['07:00:00', '07:10:00', '07:20:00'] },
      { id: 'T:2', pattern: 'JP:out', dayTypes: ['D:wd'], submode: 'schoolBus', times: ['07:30:00', '07:40:00', '07:50:00'] },
      { id: 'T:3', pattern: 'JP:out', dayTypes: ['D:wd'], operator: 'O:2', times: ['08:00:00', '08:10:00', '08:20:00'] },
      { id: 'T:4', pattern: 'JP:out', dayTypes: ['D:wd'], mode: 'water', submode: 'localPassengerFerry', times: ['09:00:00', '09:10:00', '09:20:00'] },
    ] });
    const draft = draftLine(ld, { calendars: [WINTER], orgName: (id) => (id === 'O:2' ? 'Other Bus' : id) });
    expect(draft.tree.sets.map((s) => [s.name, s.submode, s.operator])).toEqual([['Outbound', '', ''], ['Outbound · Other Bus', '', 'O:2'], ['Outbound · schoolBus', 'schoolBus', '']]);
    expect(draft.otherMode).toEqual(['T:4']);
  });

  it('reads waits, rules, request stops, signs, notes and trip numbers into the grid', () => {
    const ld = lineOf({
      patterns: [{ id: 'JP:out', route: 'R:out', points: [{ ssp: 'S:1', alight: false, sign: 'DD:3' }, { ssp: 'S:2', request: true }, { ssp: 'S:3', board: false, sign: 'DD:4' }, { ssp: 'S:4', alight: false, board: false }, { ssp: 'S:4', board: false }] }],
      trips: [
        { id: 'T:1', pattern: 'JP:out', dayTypes: ['D:wd'], tripNo: '7', times: ['07:00:00', ['07:10:00', '07:15:00'], ['07:20:00', '07:20:00'], '07:25:00', ['07:30:00', null]] },
        { id: 'T:2', pattern: 'JP:out', dayTypes: ['D:wd'], tripNo: '8', times: ['08:00:00', '08:10:00', '08:20:00', '08:25:00', ['08:30:00', null]] },
      ],
      assignments: [{ notice: 'N:1', object: 'T:2' }, { notice: 'N:2', object: 'T:1-2' }],
    });
    const draft = draftLine(ld, { calendars: [WINTER] });
    const set = draft.tree.sets[0];
    expect(isSettled(draft.tree, set)).toBe(true);
    const { grid } = setGrid(draft, set, 'merge', { stopName: (q) => (q === 'NSR:Quay:1' ? 'Alfa (NSR)' : undefined) });
    expect(grid.stops.map((s) => [s.name, s.stopId, s.isDwellArr])).toEqual([['Alfa (NSR)', 'NSR:Quay:1', false], ['Stop 2', 'NSR:Quay:2', true], ['Stop 2', 'NSR:Quay:2', false],
      ['Stop 3', 'NSR:Quay:3', false], ['Stop 4', null, false], ['Stop 4', null, false]]);
    const [c1, c2] = grid.cols;
    expect(c1.cells.map((/** @type {any} */ c) => c && `${c.time}${c.suffix}${c.req ? 'x' : ''}`)).toEqual(['0700', '0710', '0715x', '0720a', '|', '0730']);
    expect(c1.cells[2].note).toBe('Waits for the ferry');
    // T:2 does not wait at Stop 2 but goes on: the same time in both of its rows
    expect(c2.cells.map((/** @type {any} */ c) => c && `${c.time}${c.suffix}`)).toEqual(['0800', '0810', '0810', '0820a', '|', '0830']);
    expect(c2.note).toBe('Schooldays only');
    expect(c1.dest).toEqual({ text: 'Stop 3', vias: ['Sentrum'] });
    expect(c1.dests[3]).toEqual({ text: 'Stop 4', vias: [] });
    expect(journeyStops(grid, c1).map((c) => c.ri)).toEqual([0, 2, 3]);
    expect(draft.unplacedNotices.map((n) => n.text)).toEqual(['On the stop']);
  });

  it('puts a trip that ends at a stop with two rows in the arrival row, and one that starts there in the departure row', () => {
    const ld = lineOf({
      patterns: [{ id: 'JP:all', route: 'R:out', points: ['S:1', 'S:2', 'S:3'] }, { id: 'JP:end', route: 'R:out', points: ['S:1', 'S:2'] }, { id: 'JP:start', route: 'R:out', points: ['S:2', 'S:3'] }],
      trips: [
        { id: 'T:1', pattern: 'JP:all', dayTypes: ['D:wd'], times: ['07:00:00', ['07:10:00', '07:15:00'], '07:20:00'] },
        { id: 'T:2', pattern: 'JP:end', dayTypes: ['D:wd'], times: ['08:00:00', '08:10:00'] },
        { id: 'T:3', pattern: 'JP:start', dayTypes: ['D:wd'], times: ['09:10:00', '09:20:00'] },
      ],
    });
    const draft = draftLine(ld, { calendars: [WINTER] });
    const set = draft.tree.sets[0];
    expect(isSettled(draft.tree, set)).toBe(true);
    const { grid } = setGrid(draft, set, 'as-is');
    expect(grid.stops.map((s) => [s.stopId, s.isDwellArr])).toEqual([['NSR:Quay:1', false], ['NSR:Quay:2', true], ['NSR:Quay:2', false], ['NSR:Quay:3', false]]);
    const times = (/** @type {any} */ col) => col.cells.map((/** @type {any} */ c) => c && c.time);
    expect(grid.cols.map(times)).toEqual([['0700', '0710', '0715', '0720'], ['0800', '0810', null, null], [null, null, '0910', '0920']]);
  });

  it('takes a last stop\'s departure and a first stop\'s arrival for no wait', () => {
    const ld = lineOf({
      patterns: [{ id: 'JP:all', route: 'R:out', points: ['S:1', 'S:2', 'S:3'] }],
      trips: [{ id: 'T:1', pattern: 'JP:all', dayTypes: ['D:wd'], times: [['06:58:00', '07:00:00'], '07:10:00', ['08:13:00', '08:15:00']] }],
    });
    const draft = draftLine(ld, { calendars: [WINTER] });
    const { grid } = setGrid(draft, draft.tree.sets[0], 'as-is');
    expect(grid.stops.map((s) => s.isDwellArr)).toEqual([false, false, false]);
    expect(grid.cols[0].cells.map((/** @type {any} */ c) => c.time)).toEqual(['0700', '0710', '0813']);
  });

  it('merges columns that differ only in their days, or also in their day code', () => {
    const ld = lineOf({ trips: [
      { id: 'T:1', pattern: 'JP:out', dayTypes: ['D:wd'], times: ['07:00:00', '07:10:00', '07:20:00'] },
      { id: 'T:2', pattern: 'JP:out', dayTypes: ['D:wdW'], times: ['07:00:00', '07:10:00', '07:20:00'] },
      { id: 'T:3', pattern: 'JP:out', dayTypes: ['D:sat'], times: ['07:00:00', '07:10:00', '07:20:00'] },
    ] });
    const draft = draftLine(ld, { calendars: [{ id: 'A', name: 'All', ranges: [['20260105', '20260201']] }] });
    const set = draft.tree.sets[0];
    expect(columnCounts(draft, set)).toEqual({ 'as-is': 3, merge: 2, join: 1, numbers: 2 });
    expect(setGrid(draft, set, 'join').grid.cols[0].dayCode).toBe('DX7');
    for (const t of /** @type {const} */ (['as-is', 'merge', 'join'])) expectExactDays(draft, t);
  });

  it('picks a day code from the weekdays when the dataset gives only dates', () => {
    const ld = lineOf({ trips: [{ id: 'T:1', pattern: 'JP:out', dayTypes: ['D:dates'], times: ['07:00:00', '07:10:00', '07:20:00'] }] });
    const draft = draftLine(ld, { calendars: [{ id: 'A', name: 'All', ranges: [['20260105', '20260201']] }] });
    const g = setGrid(draft, draft.tree.sets[0], 'merge');
    expect(g.grid.cols[0].dayCode).toBe('2');
    expect(g.grid.cols[0].dates).toEqual([{ from: '20260108', to: '20260108', on: true }]);
    expectExactDays(draft);
  });

  it('lists trips without a date in the calendars, and dates outside them', () => {
    const ld = lineOf({ trips: [{ id: 'T:1', pattern: 'JP:out', dayTypes: ['D:wd'], times: ['07:00:00', '07:10:00', '07:20:00'] }, { id: 'T:2', pattern: 'JP:out', dayTypes: ['D:sat'], times: ['08:00:00', '08:10:00', '08:20:00'] }] });
    const draft = draftLine(ld, { calendars: [{ id: 'X', name: 'Weekdays only', ranges: [['20260105', '20260109']] }] });
    expect(draft.noCalendar).toEqual(['T:2']);
    expect(draft.noDays).toEqual([]);
    expect(draft.outside[0].trip).toBe('T:1');
    expect(draft.outside[0].dates[0]).toBe('20260112');
  });

  it('flags broken data: a pattern that does not exist, times that run backwards', () => {
    const ld = lineOf({ trips: [{ id: 'T:1', pattern: 'JP:none', dayTypes: ['D:wd'], times: [] }, { id: 'T:2', pattern: 'JP:out', dayTypes: ['D:wd'], times: ['07:00:00', '06:50:00', '07:20:00'] }] });
    const draft = draftLine(ld, { calendars: [WINTER] });
    expect(draft.trips[0].problems[0]).toEqual({ code: 'broken-ref', at: 'JP:none' });
    expect(draft.trips[1].problems[0]).toEqual({ code: 'times-backwards', at: 'S:2' });
  });
});

describe('days of a column', () => {
  const period = calendarDays({ id: 'x', name: 'x', ranges: [['20260105', '20260201']] });
  it('adds and takes away days so the day code gives exactly the dates', () => {
    const dates = period.filter((d) => d < '20260117' && !['20260110', '20260111'].includes(d)).concat(['20260124']);
    const code = 'DX67';
    const own = ownDates(dates, period, code);
    // The days taken away run over the weekend (never a day of this code) but not over the added Saturday
    expect(own).toEqual([{ from: '20260124', to: '20260124', on: true }, { from: '20260119', to: '20260123', on: false }, { from: '20260126', to: '20260130', on: false }]);
    expect(tripDays(period, { dayCode: code, dates: own })).toEqual(dates);
  });
  it('picks the weekdays a trip runs on more often than not', () => {
    expect(weekdaysFromDates(['20260105', '20260112', '20260119', '20260126', '20260110'], period)).toEqual([1]);
    expect(weekdaysFromDates(['20260110'], period)).toEqual([6]);
  });
  it('reads NeTEx times, noting dropped seconds', () => {
    expect(cellTime('07:05:30', 1)).toEqual({ t: '0705', off: 1, sec: true });
    expect(cellTime('07:05:00', 0)).toEqual({ t: '0705', off: 0, sec: false });
    expect(cellTime('', 0)).toBeNull();
  });
});

describe('a trip that runs on no day', () => {
  it('is noted, not counted as a trip without a calendar', () => {
    const ld = lineOf({ trips: [{ id: 'T:1', pattern: 'JP:out', dayTypes: ['D:none'], times: ['07:00:00', '07:10:00', '07:20:00'] }] });
    const draft = draftLine(ld, { calendars: [WINTER] });
    expect(draft.noCalendar).toEqual([]);
    expect(draft.noDays).toEqual(['T:1']);
  });
});

describe('table set names in another language', () => {
  it('swap the label at the start of each name, keeping a number and the rest', () => {
    const no = { outbound: 'Tur', inbound: 'Retur', clockwise: 'Med klokka', anticlockwise: 'Mot klokka', route: 'Rute', set: 'Tabellsett' };
    const tree = /** @type {any} */ ({ sets: ['Outbound', 'Outbound 2', 'Inbound · Winter + Spring', 'Route 3 · schoolBus', 'Something else'].map((name) => ({ name })) });
    relabelSets(tree, ENGLISH_LABELS, no);
    expect(tree.sets.map((/** @type {any} */ s) => s.name)).toEqual(['Tur', 'Tur 2', 'Retur · Winter + Spring', 'Rute 3 · schoolBus', 'Something else']);
  });
});

describe('column counts of a line with branches', () => {
  it('counts the columns of each Transform, and how many Merge identical would give without trip numbers', () => {
    const ld = readLine(readShared([BRANCHES_SHARED]), BRANCHES_LINE, 'l.xml');
    const draft = draftLine(ld, { calendars: [{ id: 'A', name: 'All', ranges: [['20260105', '20260201']] }] });
    expect(draft.tree.sets.map((s) => columnCounts(draft, s))).toEqual([null, null]); // forks: no columns yet
    for (const s of draft.tree.sets) expect(stackBranches(draft.tree, s)).toBe(true);
    expect(draft.tree.sets.map((s) => [s.name, columnCounts(draft, s)])).toEqual([
      ['Outbound', { 'as-is': 24, merge: 18, join: 12, numbers: 12 }],
      ['Inbound', { 'as-is': 8, merge: 8, join: 8, numbers: 4 }],
    ]);
  });
});
