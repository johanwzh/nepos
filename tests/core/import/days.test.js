import { describe, it, expect } from 'vitest';
import { readShared, readLine } from '../../../src/core/import/read.js';
import { dayTypeDates, tripDays, datedIndex } from '../../../src/core/import/days.js';
import { sharedXml, lineXml } from '../../fixtures/import/netex.js';

const shared = readShared([sharedXml({
  dayTypes: [{ id: 'D:wd', days: 'Weekdays' }, { id: 'D:all' }, { id: 'D:extra' }, { id: 'D:sat', days: 'Saturday' }, { id: 'D:uic' }],
  days: [{ id: 'OD:5', date: '2026-01-05' }, { id: 'OD:7', date: '2026-01-07' }, { id: 'OD:10', date: '2026-01-10' }],
  periods: [{ id: 'P:1', from: '2026-01-01', to: '2026-01-11' }, { id: 'P:2', fromDay: 'OD:5', toDay: 'OD:7' }],
  dayAssignments: [
    { dayType: 'D:wd', period: 'P:1' }, { dayType: 'D:wd', date: '2026-01-06', available: false },
    { dayType: 'D:all', period: 'P:2' },
    { dayType: 'D:extra', date: '2026-01-10' }, { dayType: 'D:extra', day: 'OD:5' },
    { dayType: 'D:sat', period: 'P:1' }, { dayType: 'D:sat', date: '2026-01-07' },
  ],
  extra: '',
}).replace('</operatingPeriods>', '<UicOperatingPeriod id="P:uic" version="1"><FromDate>2026-01-01T00:00:00</FromDate><ToDate>2026-01-05T00:00:00</ToDate><ValidDayBits>10101</ValidDayBits></UicOperatingPeriod></operatingPeriods>')
  .replace('</dayTypeAssignments>', '<DayTypeAssignment id="x" version="1" order="9"><OperatingPeriodRef ref="P:uic"/><DayTypeRef ref="D:uic"/></DayTypeAssignment></dayTypeAssignments>')]);

describe('the days of a DayType', () => {
  it('takes a period\'s days on its weekdays, and takes away the dates that are not available', () => {
    expect(dayTypeDates(shared, 'D:wd')).toEqual(['20260101', '20260102', '20260105', '20260107', '20260108', '20260109']);
  });
  it('takes every day of a period when the DayType has no weekdays; a period may be given by OperatingDays', () => {
    expect(dayTypeDates(shared, 'D:all')).toEqual(['20260105', '20260106', '20260107']);
  });
  it('adds single dates and OperatingDays whatever the weekdays say', () => {
    expect(dayTypeDates(shared, 'D:extra')).toEqual(['20260105', '20260110']);
    expect(dayTypeDates(shared, 'D:sat')).toEqual(['20260103', '20260107', '20260110']);
  });
  it('reads a UicOperatingPeriod\'s day bits from its first day', () => {
    expect(dayTypeDates(shared, 'D:uic')).toEqual(['20260101', '20260103', '20260105']);
  });
  it('gives nothing for an unknown DayType', () => {
    expect(dayTypeDates(shared, 'D:none')).toEqual([]);
  });
});

describe('the days of a trip', () => {
  const ld = readLine(shared, lineXml({
    line: { id: 'L:1' }, routes: [{ id: 'R:1' }], patterns: [{ id: 'JP:1', route: 'R:1', points: ['S:1', 'S:2'] }],
    trips: [
      { id: 'SJ:1', pattern: 'JP:1', dayTypes: ['D:sat', 'D:extra'], times: ['07:00:00', '07:10:00'] },
      { id: 'SJ:2', pattern: 'JP:1', times: ['08:00:00', '08:10:00'] },
    ],
    dated: [
      { id: 'DSJ:a', sj: 'SJ:2', day: 'OD:5' }, { id: 'DSJ:b', sj: 'SJ:2', day: 'OD:7', alteration: 'cancellation' },
      { id: 'DSJ:c', sj: 'SJ:2', day: 'OD:10', alteration: 'replaced' }, { id: 'DSJ:d', sj: 'SJ:1', day: 'OD:7', replaces: ['DSJ:old'] },
    ],
  }), 'l.xml');
  const dated = datedIndex(ld);

  it('is the union of its DayTypes, with the weekdays its DayTypes name', () => {
    expect(tripDays(ld, ld.trips[0], dated)).toEqual({ dates: ['20260103', '20260105', '20260107', '20260110'], weekdays: [6], cancelled: 0, replaced: 0 });
  });
  it('adds its dated trips, but not a cancelled or replaced one (a replacement runs)', () => {
    expect(tripDays(ld, ld.trips[1], dated)).toEqual({ dates: ['20260105'], weekdays: null, cancelled: 1, replaced: 1 });
  });
});
