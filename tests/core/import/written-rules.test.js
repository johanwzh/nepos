// Import rules that decide what comes in, with written-out expectations (review 78, backlog 153): the round-trip tests compare an import
// with a second import by the same reader, so a misreading made the same way both times is not seen there.
import { describe, it, expect } from 'vitest';
import { groupPeriods } from '../../../src/core/import/calendars.js';
import { readShared, readLine } from '../../../src/core/import/read.js';
import { draftLine, setGrid, setCalendars, dayMismatches } from '../../../src/core/import/lines.js';
import { sharedXml, lineXml } from '../../fixtures/import/netex.js';

/** @param {string} a @param {string} b @returns {[string, string]} */
const range = (a, b) => [a, b];
const shared = readShared([sharedXml({
  stops: [1, 2, 3].map((n) => ({ id: `S:${n}`, name: `Stop ${n}`, quay: `NSR:Quay:${n}` })),
  signs: [{ id: 'DD:a', text: 'Alfa' }, { id: 'DD:b', text: 'Beta' }, { id: 'DD:c', text: 'Gamma' }],
  notices: [{ id: 'N:1', text: 'Skoledager' }], dayTypes: [{ id: 'D:1', days: 'Monday' }, { id: 'D:2', days: 'Tuesday' }, { id: 'D:w', days: 'Weekdays' }],
  periods: [{ id: 'P', from: '2026-01-05', to: '2026-02-01' }], dayAssignments: ['D:1', 'D:2', 'D:w'].map((dayType) => ({ dayType, period: 'P' })) })]);
const lineOf = (o) => readLine(shared, lineXml({ line: { id: 'L:1', operator: 'O:1' }, routes: [{ id: 'R', direction: 'outbound' }], ...o }), 'l.xml');
const ALL = { id: 'A', name: 'All', ranges: [range('20260105', '20260201')] };
const T = ['07:00:00', '07:10:00', '07:20:00'];

describe('what an import keeps apart, keeps and writes', () => {
  it('two periods that share one day are one group', () => {
    expect(groupPeriods([['20260101', '20260131'], ['20260131', '20260228']])).toEqual([['20260101', '20260228']]);
  });
  it('trips with another sign from a stop on are not merged', () => {
    const ld = lineOf({ patterns: [{ id: 'JP:a', route: 'R', points: [{ ssp: 'S:1', sign: 'DD:a' }, { ssp: 'S:2', sign: 'DD:b' }, 'S:3'] }, { id: 'JP:b', route: 'R', points: [{ ssp: 'S:1', sign: 'DD:a' }, { ssp: 'S:2', sign: 'DD:c' }, 'S:3'] }],
      trips: [{ id: 'T:1', pattern: 'JP:a', dayTypes: ['D:1'], times: T }, { id: 'T:2', pattern: 'JP:b', dayTypes: ['D:2'], times: T }] });
    const d = draftLine(ld, { calendars: [ALL] });
    expect(d.tree.sets.flatMap((s) => setGrid(d, s, 'join').grid.cols)).toHaveLength(2);
  });
  it('a note that only one period\'s trips have is kept', () => {
    const ld = lineOf({ patterns: [{ id: 'JP', route: 'R', points: ['S:1', 'S:2', 'S:3'] }], assignments: [{ notice: 'N:1', object: 'T:2' }],
      trips: [{ id: 'T:1', pattern: 'JP', dayTypes: ['D:1'], times: T }, { id: 'T:2', pattern: 'JP', dayTypes: ['D:2'], times: T }] });
    const c1 = { id: 'A', name: 'A', ranges: [range('20260105', '20260105')] }, c2 = { id: 'B', name: 'B', ranges: [range('20260106', '20260106')] };
    const d = draftLine(ld, { calendars: [c1, c2] });
    const got = d.tree.sets.flatMap((s) => { const g = setGrid(d, s, 'merge'); expect(dayMismatches(g)).toEqual([]); return g.grid.cols.map((c) => `${setCalendars(d, s).map((x) => x.id)}:${c.note ?? ''}`); });
    expect(got.sort()).toEqual(['A:', 'B:Skoledager']);
  });
  it('a trip that passes a waiting stop has | in both its rows', () => {
    const ld = lineOf({ patterns: [{ id: 'JP:all', route: 'R', points: ['S:1', 'S:2', 'S:3'] }, { id: 'JP:pass', route: 'R', points: ['S:1', 'S:3'] }],
      trips: [{ id: 'T:1', pattern: 'JP:all', dayTypes: ['D:w'], times: ['07:00:00', ['07:10:00', '07:15:00'], '07:20:00'] }, { id: 'T:2', pattern: 'JP:pass', dayTypes: ['D:w'], times: ['08:00:00', '08:20:00'] }] });
    const d = draftLine(ld, { calendars: [ALL] });
    const cols = d.tree.sets.flatMap((s) => setGrid(d, s, 'as-is').grid.cols.map((c) => c.cells.map((x) => x && x.time)));
    const two = cols.find((c) => c[0] === '0800'); expect(two[1]).toBe(two[2]);
  });
});
