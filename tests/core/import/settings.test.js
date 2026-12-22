// The import settings (calendar mode, ignore trip numbers, via rewrite) and the `|` on passed stops.
import { describe, it, expect } from 'vitest';
import { readShared, readLine } from '../../../src/core/import/read.js';
import { draftLine, setGrid, setCalendars, dayMismatches, columnCounts, importTrips } from '../../../src/core/import/lines.js';
import { rewriteVia } from '../../../src/core/import/via.js';
import { lineFacts } from '../../../src/core/import/facts.js';
import { lineIssues } from '../../../src/core/import/issues.js';
import { stackBranches } from '../../../src/core/import/route-state.js';
import { planImport } from '../../../src/core/import/plan.js';
import { sharedXml, lineXml } from '../../fixtures/import/netex.js';

const stops = [1, 2, 3, 4].map((n) => ({ id: `S:${n}`, name: `Stop ${n}`, quay: `NSR:Quay:${n}` }));
const shared = readShared([sharedXml({
  stops,
  signs: [{ id: 'DD:sentrum', text: 'Sentrum' }, { id: 'DD:via', text: 'Stop 3 via Sentrum og Torget' }, { id: 'DD:viavia', text: 'Stop 3', vias: ['DD:sentrum'] }],
  dayTypes: [{ id: 'D:wd', days: 'Weekdays' }, { id: 'D:sat', days: 'Saturday' }, { id: 'D:dates' }],
  periods: [{ id: 'P:all', from: '2026-01-05', to: '2026-02-01' }],
  dayAssignments: [{ dayType: 'D:wd', period: 'P:all' }, { dayType: 'D:sat', period: 'P:all' },
    ...['2026-01-06', '2026-01-13', '2026-01-20', '2026-01-27', '2026-01-08'].map((date) => ({ dayType: 'D:dates', date }))],
})]);

/** @param {any} o */
const lineOf = (o) => readLine(shared, lineXml({ line: { id: 'L:1', operator: 'O:1' }, routes: o.routes ?? [{ id: 'R:out', direction: 'outbound' }],
  patterns: o.patterns ?? [{ id: 'JP:out', route: 'R:out', points: ['S:1', 'S:2', 'S:3'] }], trips: o.trips }), 'l.xml');
const T = ['07:00:00', '07:10:00', '07:20:00'];
const WINTER = { id: 'W', name: 'Winter', ranges: /** @type {[string, string][]} */ ([['20260105', '20260118']]) };
const SPRING = { id: 'S', name: 'Spring', ranges: /** @type {[string, string][]} */ ([['20260119', '20260201']]) };

describe('calendar modes', () => {
  const ld = lineOf({ trips: [
    { id: 'T:1', pattern: 'JP:out', dayTypes: ['D:wd'], tripNo: '1', times: T },
    { id: 'T:2', pattern: 'JP:out', dayTypes: ['D:sat'], tripNo: '2', times: T },
    { id: 'T:3', pattern: 'JP:out', dayTypes: ['D:dates'], tripNo: '3', times: T },
  ] });

  it('discard: one table set, no calendar, no own dates, every trip in, weekday day codes', () => {
    const draft = draftLine(ld, { calendars: [], calendarMode: 'discard' });
    expect(draft.tree.sets).toHaveLength(1);
    expect(setCalendars(draft, draft.tree.sets[0])).toEqual([]);
    expect([draft.noCalendar, draft.outside, draft.noDays]).toEqual([[], [], []]);
    const g = setGrid(draft, draft.tree.sets[0], 'as-is');
    expect(g.grid.cols.every((c) => c.dates.length === 0)).toBe(true);
    expect(g.grid.cols.map((c) => c.dayCode).sort()).toEqual(['2', '6', 'DX67'].sort());
    expect(dayMismatches(g)).toEqual([]);
  });

  it('discard: the line is not split by calendars and has no calendar issues', () => {
    const draft = draftLine(ld, { calendars: [], calendarMode: 'discard' });
    expect(lineIssues(draft).map((i) => i.code)).toEqual([]);
    expect(draft.tree.sets[0].name).toBe('Outbound');
  });

  it('saved: every set gets the chosen calendars, no own dates', () => {
    const draft = draftLine(ld, { calendars: [WINTER, SPRING], calendarMode: 'saved' });
    expect(draft.tree.sets).toHaveLength(1);
    expect(setCalendars(draft, draft.tree.sets[0]).map((c) => c.id)).toEqual(['W', 'S']);
    const g = setGrid(draft, draft.tree.sets[0], 'merge');
    expect(g.grid.cols.every((c) => c.dates.length === 0)).toBe(true);
    expect(draft.noCalendar).toEqual([]);
  });

  it('dataset (the default): calendars split the sets and own dates come as before', () => {
    const draft = draftLine(ld, { calendars: [WINTER, SPRING] });
    expect(draft.calendarMode).toBe('dataset');
    const g = setGrid(draft, draft.tree.sets[0], 'merge');
    expect(dayMismatches(g)).toEqual([]);
  });

  it('a trip with no weekdays and no dates runs every day', () => {
    const none = lineOf({ trips: [{ id: 'T:9', pattern: 'JP:out', dayTypes: [], times: T }] });
    const draft = draftLine(none, { calendars: [], calendarMode: 'discard' });
    expect(setGrid(draft, draft.tree.sets[0], 'merge').grid.cols[0].dayCode).toBe('D');
  });

  it('discard and saved import into the plan without own calendars', () => {
    const draft = draftLine(ld, { calendars: [], calendarMode: 'discard' });
    const plan = planImport({ drafts: [draft], newCalendars: [], calendars: [], companies: [], attach: [], networks: [], brandings: [], delivery: { name: 'x', codespace: 'TST' }, uuid: () => 'u' });
    expect(plan.calendars).toBeNull();
    expect(plan.lines[0].text.length).toBeGreaterThan(100);
  });
});

describe('Ignore trip numbers', () => {
  const ld = lineOf({ trips: [
    { id: 'T:1', pattern: 'JP:out', dayTypes: ['D:wd'], tripNo: '1', times: T },
    { id: 'T:2', pattern: 'JP:out', dayTypes: ['D:wd'], tripNo: '2', times: T },
  ] });
  const draft = draftLine(ld, { calendars: [], calendarMode: 'discard' });
  const set = draft.tree.sets[0];

  it('merges columns that differ only in trip number, and writes no trip numbers', () => {
    expect(setGrid(draft, set, 'merge').grid.cols).toHaveLength(2);
    const g = setGrid(draft, set, 'merge', { ignoreTripNo: true });
    expect(g.grid.cols).toHaveLength(1);
    expect(g.grid.cols[0].tripNo).toBe('');
    expect(g.grid.tripRow).toBe(false);
    const asIs = setGrid(draft, set, 'as-is', { ignoreTripNo: true });
    expect(asIs.grid.cols.map((c) => c.tripNo)).toEqual(['', '']);
  });

  it('counts with the option', () => {
    expect(columnCounts(draft, set)).toMatchObject({ 'as-is': 2, merge: 2, numbers: 1 });
    expect(columnCounts(draft, set, { ignoreTripNo: true })).toMatchObject({ 'as-is': 2, merge: 1, join: 1 });
  });
});

describe('via in signs', () => {
  it('rewrites "Xxxx via Yyyy" into a text and via stops', () => {
    expect(rewriteVia({ text: 'Stop 3 via Sentrum', vias: [] })).toEqual({ text: 'Stop 3', vias: ['Sentrum'] });
    expect(rewriteVia({ text: 'Lillestrøm VIA Skedsmo, Strømmen og Kjeller', vias: [] })).toEqual({ text: 'Lillestrøm', vias: ['Skedsmo', 'Strømmen', 'Kjeller'] });
    expect(rewriteVia({ text: 'A via B and C', vias: [] })).toEqual({ text: 'A', vias: ['B', 'C'] });
  });
  it('leaves other signs alone', () => {
    const s = { text: 'Stop 3 via Sentrum', vias: ['Torget'] };
    expect(rewriteVia(s)).toBe(s);
    const plain = { text: 'Sentrum', vias: [] };
    expect(rewriteVia(plain)).toBe(plain);
    for (const text of ['Viaduct', 'via Sentrum', 'Sentrum via', 'Pavia stasjon']) expect(rewriteVia({ text, vias: [] }).text).toBe(text);
  });

  const ld = lineOf({
    patterns: [{ id: 'JP:out', route: 'R:out', points: [{ ssp: 'S:1', sign: 'DD:via' }, { ssp: 'S:2' }, { ssp: 'S:3' }] }],
    trips: [{ id: 'T:1', pattern: 'JP:out', dayTypes: ['D:wd'], times: T }],
  });
  it('is applied to the trips when asked, and shown in the facts; else it stays a warning', () => {
    const on = draftLine(ld, { calendars: [], calendarMode: 'discard', via: true });
    expect(on.trips[0].calls[0].sign).toEqual({ text: 'Stop 3', vias: ['Sentrum', 'Torget'] });
    expect(lineFacts(on).signs[0]).toMatchObject({ text: 'Stop 3', vias: ['Sentrum', 'Torget'], rewrittenFrom: 'Stop 3 via Sentrum og Torget' });
    expect(lineIssues(on).map((i) => i.code)).not.toContain('via-in-sign');
    const off = draftLine(ld, { calendars: [], calendarMode: 'discard', via: false });
    expect(off.trips[0].calls[0].sign?.text).toBe('Stop 3 via Sentrum og Torget');
    expect(lineIssues(off).map((i) => i.code)).toContain('via-in-sign');
    expect(importTrips(ld).trips[0].calls[0].sign?.vias).toEqual([]);
  });
});

describe('| on passed stops', () => {
  /** @param {any[]} patterns @param {any[]} trips */
  const build = (patterns, trips) => {
    const draft = draftLine(lineOf({ patterns, trips }), { calendars: [], calendarMode: 'discard' });
    const set = draft.tree.sets[0];
    stackBranches(draft.tree, set);
    return { draft, set };
  };
  /** @param {any} g */
  const cellsOf = (g) => g.grid.cols.map((/** @type {any} */ c) => c.cells.map((/** @type {any} */ x) => x?.time ?? null));

  it('marks a stop an express trip runs past, between two stops it serves', () => {
    const { draft, set } = build(
      [{ id: 'JP:loc', route: 'R:out', points: ['S:1', 'S:2', 'S:3', 'S:4'] }, { id: 'JP:exp', route: 'R:out', points: ['S:1', 'S:3', 'S:4'] }],
      [{ id: 'T:l', pattern: 'JP:loc', dayTypes: ['D:wd'], times: ['07:00:00', '07:05:00', '07:10:00', '07:15:00'] },
        { id: 'T:e', pattern: 'JP:exp', dayTypes: ['D:wd'], times: ['08:00:00', '08:08:00', '08:12:00'] }]);
    expect(cellsOf(setGrid(draft, set, 'as-is'))).toEqual([['0700', '0705', '0710', '0715'], ['0800', '|', '0808', '0812']]);
  });

  it('leaves the rows of a branch the trip does not take empty', () => {
    const { draft, set } = build(
      [{ id: 'JP:a', route: 'R:out', points: ['S:1', 'S:2', 'S:4'] }, { id: 'JP:b', route: 'R:out', points: ['S:1', 'S:3', 'S:4'] }],
      [{ id: 'T:a', pattern: 'JP:a', dayTypes: ['D:wd'], times: ['07:00:00', '07:05:00', '07:10:00'] },
        { id: 'T:b', pattern: 'JP:b', dayTypes: ['D:wd'], times: ['08:00:00', '08:05:00', '08:10:00'] }]);
    const rows = cellsOf(setGrid(draft, set, 'as-is'));
    for (const col of rows) expect(col.includes('|')).toBe(false);
    expect(rows.flat().filter((x) => x === null)).toHaveLength(2);
  });

  // 168 (2026-12-22, the user's MOR data): a `|` is written only where another trip's stops prove the trip passes the stop.
  // Where nothing proves it (another trip starts or ends inside the gap) the cells stay empty: the order of the rows alone
  // cannot tell a stop on the same road from a branch, and a guessed `|` would be wrong on a leg the bus does not drive.
  it('leaves empty the stops of a trip that starts inside the gap (nothing proves they are passed)', () => {
    const { draft, set } = build(
      [{ id: 'JP:long', route: 'R:out', points: ['S:1', 'S:4'] }, { id: 'JP:short', route: 'R:out', points: ['S:2', 'S:3', 'S:4'] }],
      [{ id: 'T:l', pattern: 'JP:long', dayTypes: ['D:wd'], times: ['07:00:00', '07:20:00'] },
        { id: 'T:s', pattern: 'JP:short', dayTypes: ['D:wd'], times: ['08:00:00', '08:05:00', '08:10:00'] }]);
    const rows = cellsOf(setGrid(draft, set, 'as-is'));
    expect(rows.flat().includes('|')).toBe(false);
    expect(rows.map((/** @type {any[]} */ c) => c.filter((x) => x !== null).length).sort()).toEqual([2, 3]);
  });

  it('leaves empty the stops of a trip that ends inside the gap', () => {
    const { draft, set } = build(
      [{ id: 'JP:long', route: 'R:out', points: ['S:1', 'S:4'] }, { id: 'JP:short', route: 'R:out', points: ['S:1', 'S:2', 'S:3'] }],
      [{ id: 'T:l', pattern: 'JP:long', dayTypes: ['D:wd'], times: ['07:00:00', '07:20:00'] },
        { id: 'T:s', pattern: 'JP:short', dayTypes: ['D:wd'], times: ['08:00:00', '08:05:00', '08:10:00'] }]);
    const rows = cellsOf(setGrid(draft, set, 'as-is'));
    expect(rows.flat().includes('|')).toBe(false);
  });

  it('writes no `|` before a trip\'s first stop or after its last, even where it passes stops in between', () => {
    const { draft, set } = build(
      [{ id: 'JP:loc', route: 'R:out', points: ['S:1', 'S:2', 'S:3', 'S:4'] }, { id: 'JP:exp', route: 'R:out', points: ['S:2', 'S:4'] }],
      [{ id: 'T:l', pattern: 'JP:loc', dayTypes: ['D:wd'], times: ['07:00:00', '07:05:00', '07:10:00', '07:15:00'] },
        { id: 'T:e', pattern: 'JP:exp', dayTypes: ['D:wd'], times: ['08:00:00', '08:08:00'] }]);
    expect(cellsOf(setGrid(draft, set, 'as-is'))).toEqual([['0700', '0705', '0710', '0715'], [null, '0800', '|', '0808']]);
  });

  it('a `|` and an empty cell give the same exported trip (a pipe is only for the table)', async () => {
    const { journeyStops } = await import('../../../src/core/netex/journeys.js');
    const { draft, set } = build(
      [{ id: 'JP:loc', route: 'R:out', points: ['S:1', 'S:2', 'S:3', 'S:4'] }, { id: 'JP:exp', route: 'R:out', points: ['S:1', 'S:3', 'S:4'] }],
      [{ id: 'T:l', pattern: 'JP:loc', dayTypes: ['D:wd'], times: ['07:00:00', '07:05:00', '07:10:00', '07:15:00'] },
        { id: 'T:e', pattern: 'JP:exp', dayTypes: ['D:wd'], times: ['08:00:00', '08:08:00', '08:12:00'] }]);
    const { grid } = setGrid(draft, set, 'as-is');
    const withPipe = grid.cols.find((/** @type {any} */ c) => c.cells.some((/** @type {any} */ x) => x?.time === '|'));
    expect(withPipe).toBeTruthy();
    const blank = { ...withPipe, cells: withPipe.cells.map((/** @type {any} */ x) => (x?.time === '|' ? null : x)) };
    expect(journeyStops(grid, blank)).toEqual(journeyStops(grid, withPipe));
    expect(journeyStops(grid, withPipe).map((/** @type {any} */ c) => c.stopId)).toEqual(['NSR:Quay:1', 'NSR:Quay:3', 'NSR:Quay:4']);
  });
});

describe('a holiday-aware day code (dataset mode)', () => {
  const easter = readShared([sharedXml({
    stops,
    dayTypes: [{ id: 'D:wd', days: 'Weekdays' }],
    periods: [{ id: 'P:e', from: '2026-03-30', to: '2026-04-12' }],
    dayAssignments: [{ dayType: 'D:wd', period: 'P:e' }, ...['2026-04-02', '2026-04-03', '2026-04-06'].map((date) => ({ dayType: 'D:wd', date, available: false }))],
  })]);
  const ld = readLine(easter, lineXml({ line: { id: 'L:1', operator: 'O:1' }, routes: [{ id: 'R:out', direction: 'outbound' }],
    patterns: [{ id: 'JP:out', route: 'R:out', points: ['S:1', 'S:2', 'S:3'] }], trips: [{ id: 'T:1', pattern: 'JP:out', dayTypes: ['D:wd'], times: T }] }), 'l.xml');

  it('uses DX…H when it needs fewer own dates, and the days stay exact', () => {
    const draft = draftLine(ld, { calendars: [{ id: 'E', name: 'Easter', ranges: [['20260330', '20260412']] }] });
    const g = setGrid(draft, draft.tree.sets[0], 'merge');
    expect(g.grid.cols[0].dayCode).toBe('DX67H');
    expect(g.grid.cols[0].dates).toEqual([]);
    expect(dayMismatches(g)).toEqual([]);
  });
});
