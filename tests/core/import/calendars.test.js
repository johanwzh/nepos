import { describe, it, expect } from 'vitest';
import { bigPeriods, partitionPeriods, calendarCoverage, suggestCalendars } from '../../../src/core/import/calendars.js';
import { readShared, readLine } from '../../../src/core/import/read.js';
import { sharedXml, lineXml } from '../../fixtures/import/netex.js';

describe('suggested calendars', () => {
  it('takes the periods more than a quarter of the lines use', () => {
    const use = new Map([['20260101|20260131', 8], ['20260201|20260228', 3], ['20260105|20260110', 1], ['20260301|20260302', 2]]);
    expect(bigPeriods(use, 9)).toEqual([['20260101', '20260131'], ['20260201', '20260228']]);
  });

  it('splits overlapping periods where they part, so no date is in two calendars', () => {
    expect(partitionPeriods([['20260101', '20260630'], ['20260301', '20260630']])).toEqual([['20260101', '20260228'], ['20260301', '20260630']]);
    expect(partitionPeriods([['20261104', '20261213'], ['20261214', '20261223'], ['20270101', '20270321']]))
      .toEqual([['20261104', '20261213'], ['20261214', '20261223'], ['20270101', '20270321']]);
    expect(partitionPeriods([])).toEqual([]);
  });

  it('suggests one calendar per big group of the lines\' periods, named by its dates', () => {
    const shared = readShared([sharedXml({
      dayTypes: [{ id: 'D:a', days: 'Weekdays' }, { id: 'D:b', days: 'Saturday' }, { id: 'D:c' }],
      periods: [{ id: 'P:a', from: '2026-01-01', to: '2026-03-31' }, { id: 'P:b', from: '2026-04-01', to: '2026-06-30' }, { id: 'P:c', from: '2026-02-01', to: '2026-02-10' }],
      dayAssignments: [{ dayType: 'D:a', period: 'P:a' }, { dayType: 'D:b', period: 'P:b' }, { dayType: 'D:c', period: 'P:c' }, { dayType: 'D:c', date: '2026-12-24' }],
    })]);
    const line = (/** @type {string} */ id, /** @type {string[]} */ dts) => readLine(shared, lineXml({ line: { id }, routes: [{ id: 'R' }], patterns: [{ id: 'JP', route: 'R', points: ['S1', 'S2'] }],
      trips: [{ id: `${id}-1`, pattern: 'JP', dayTypes: dts, times: ['07:00:00', '07:10:00'] }] }), id);
    const cals = suggestCalendars([line('L:1', ['D:a', 'D:b']), line('L:2', ['D:a']), line('L:3', ['D:b']), line('L:4', ['D:c'])]);
    expect(cals.map((c) => [c.name, c.ranges])).toEqual([['01.01.2026–31.03.2026', [['20260101', '20260331']]], ['01.04.2026–30.06.2026', [['20260401', '20260630']]]]);
    expect(cals[0].id).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe('how the trips\' dates fall in the calendars', () => {
  const cals = [{ id: 'A', name: 'A', ranges: /** @type {[string, string][]} */ ([['20260101', '20260110']]) }, { id: 'B', name: 'B', ranges: /** @type {[string, string][]} */ ([['20260110', '20260120']]) }];
  it('lists dates in two calendars, dates in none, and trips with no date in any', () => {
    const cov = calendarCoverage([{ key: 't1', dates: ['20260105', '20260115'] }, { key: 't2', dates: ['20260110', '20260125'] }, { key: 't3', dates: ['20260201'] }], cals);
    expect(cov.twice).toEqual([{ date: '20260110', calendars: ['A', 'B'], trips: 1 }]);
    expect(cov.outside).toEqual([{ date: '20260125', trips: 1 }, { date: '20260201', trips: 1 }]);
    expect(cov.none).toEqual(['t3']);
    expect(cov.partial).toEqual(['t2']);
    expect(cov.perTrip.get('t1')).toEqual(['A', 'B']);
    expect(cov.perTrip.get('t2')).toEqual(['A', 'B']);
    expect(cov.perTrip.get('t3')).toEqual([]);
  });
});
