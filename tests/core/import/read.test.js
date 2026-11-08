import { describe, it, expect } from 'vitest';
import { readShared, readLine, lookup } from '../../../src/core/import/read.js';
import { sharedXml, lineXml } from '../../fixtures/import/netex.js';

const shared = sharedXml({
  stops: [{ id: 'TST:ScheduledStopPoint:1', name: 'Alfa', quay: 'NSR:Quay:11' }, { id: 'TST:ScheduledStopPoint:2', name: 'Beta' }],
  signs: [{ id: 'TST:DestinationDisplay:v', text: 'Sentrum' }, { id: 'TST:DestinationDisplay:1', text: 'Beta', vias: ['TST:DestinationDisplay:v'] }],
  notices: [{ id: 'TST:Notice:1', text: 'Kun skoledager' }],
  assignments: [{ notice: 'TST:Notice:1', object: 'TST:ScheduledStopPoint:2' }],
  dayTypes: [{ id: 'TST:DayType:wd', days: 'Weekdays' }, { id: 'TST:DayType:x', days: 'Monday Friday Sunday' }, { id: 'TST:DayType:dates' }],
  days: [{ id: 'TST:OperatingDay:a', date: '2026-01-05' }, { id: 'TST:OperatingDay:b', date: '2026-01-09' }],
  periods: [{ id: 'TST:OperatingPeriod:1', from: '2026-01-01', to: '2026-01-31' }, { id: 'TST:OperatingPeriod:2', fromDay: 'TST:OperatingDay:a', toDay: 'TST:OperatingDay:b' }],
  dayAssignments: [{ dayType: 'TST:DayType:wd', period: 'TST:OperatingPeriod:1' }, { dayType: 'TST:DayType:dates', date: '2026-01-03', available: false }],
  operators: [{ id: 'TST:Operator:1', name: 'Buss' }], authorities: [{ id: 'TST:Authority:1', name: 'Fylket' }],
  networks: [{ id: 'TST:Network:1', name: 'Nett', authority: 'TST:Authority:1', groups: [{ id: 'TST:GroupOfLines:1', name: 'Gruppe' }] }, { id: 'TST:Network:2', name: 'Annet', authority: 'TST:Authority:1' }],
  links: [{ id: 'TST:ServiceLink:1', from: 'TST:ScheduledStopPoint:1', to: 'TST:ScheduledStopPoint:2', distance: 812.5, coords: [[10.1, 59.1], [10.2, 59.2]] }],
  extra: '<Wibble id="w"/>',
});

describe('reading shared data', () => {
  it('reads stop points with their quays, signs, notices, calendars, organisations, networks and links', () => {
    const ds = readShared([shared]);
    expect(ds.stopPoints.get('TST:ScheduledStopPoint:1')).toEqual({ id: 'TST:ScheduledStopPoint:1', name: 'Alfa', quay: 'NSR:Quay:11' });
    expect(ds.stopPoints.get('TST:ScheduledStopPoint:2')?.quay).toBe('');
    expect(ds.signs.get('TST:DestinationDisplay:1')).toEqual({ id: 'TST:DestinationDisplay:1', text: 'Beta', vias: ['TST:DestinationDisplay:v'] });
    expect(ds.notices.get('TST:Notice:1')?.text).toBe('Kun skoledager');
    expect(ds.noticeAssignments).toEqual([{ notice: 'TST:Notice:1', object: 'TST:ScheduledStopPoint:2' }]);
    expect(ds.dayTypes.get('TST:DayType:wd')?.weekdays).toEqual([1, 2, 3, 4, 5]);
    expect(ds.dayTypes.get('TST:DayType:x')?.weekdays).toEqual([1, 5, 7]);
    expect(ds.dayTypes.get('TST:DayType:dates')?.weekdays).toBeNull();
    expect(ds.periods.get('TST:OperatingPeriod:1')).toEqual({ id: 'TST:OperatingPeriod:1', from: '20260101', to: '20260131', bits: '' });
    expect(ds.periods.get('TST:OperatingPeriod:2')).toEqual({ id: 'TST:OperatingPeriod:2', from: '20260105', to: '20260109', bits: '' });
    expect(ds.dayAssignments.get('TST:DayType:dates')).toEqual([{ period: '', date: '20260103', day: '', available: false }]);
    expect(ds.orgs.get('TST:Operator:1')).toEqual({ id: 'TST:Operator:1', role: 'operator', name: 'Buss', legalName: 'Buss AS', companyNumber: '' });
    expect(ds.orgs.get('TST:Authority:1')?.role).toBe('authority');
    expect(ds.networks.get('TST:Network:2')).toEqual({ id: 'TST:Network:2', name: 'Annet', authority: 'TST:Authority:1' });
    expect(ds.groups.get('TST:GroupOfLines:1')).toEqual({ id: 'TST:GroupOfLines:1', name: 'Gruppe', network: 'TST:Network:1' });
    expect(ds.links.get('TST:ServiceLink:1')).toEqual({ id: 'TST:ServiceLink:1', from: 'TST:ScheduledStopPoint:1', to: 'TST:ScheduledStopPoint:2', distance: 812.5, coords: [[10.1, 59.1], [10.2, 59.2]] });
  });

  it('counts what it does not read, per frame', () => {
    const ds = readShared([shared]);
    expect(ds.skipped.get('ServiceFrame/Wibble')).toBe(1);
  });
});

describe('reading a line file', () => {
  const text = lineXml({
    line: { id: 'TST:Line:1', name: 'Alfa–Beta', publicCode: '1', privateCode: '9001', operator: 'TST:Operator:1', network: 'TST:GroupOfLines:1' },
    routes: [{ id: 'TST:Route:1', direction: 'outbound' }, { id: 'TST:Route:2' }],
    patterns: [{ id: 'TST:JourneyPattern:1', route: 'TST:Route:1', links: ['TST:ServiceLink:1'],
      points: [{ ssp: 'TST:ScheduledStopPoint:1', alight: false, sign: 'TST:DestinationDisplay:1' }, { ssp: 'TST:ScheduledStopPoint:2', board: false, request: true }] }],
    trips: [{ id: 'TST:ServiceJourney:1', pattern: 'TST:JourneyPattern:1', tripNo: '101', dayTypes: ['TST:DayType:wd'], operator: 'TST:Operator:2', submode: 'schoolBus',
      times: [{ dep: '23:50:00' }, { arr: '00:05:30', arrOff: 1 }] }],
    dated: [{ id: 'TST:DatedServiceJourney:1', sj: 'TST:ServiceJourney:1', day: 'TST:OperatingDay:a', alteration: 'cancellation' }],
    assignments: [{ notice: 'TST:Notice:1', object: 'TST:ServiceJourney:1' }],
  });

  it('reads the line, its routes, patterns, trips and dated trips', () => {
    const ds = readShared([shared]);
    const ld = readLine(ds, text, 'line.xml');
    expect(ld.line).toEqual({ id: 'TST:Line:1', name: 'Alfa–Beta', publicCode: '1', privateCode: '9001', mode: 'bus', submode: 'localBus',
      operator: 'TST:Operator:1', network: 'TST:GroupOfLines:1', branding: '', restricted: false, flexible: false, file: 'line.xml' });
    expect([...ld.routes.values()]).toEqual([{ id: 'TST:Route:1', direction: 'outbound' }, { id: 'TST:Route:2', direction: '' }]);
    const jp = ld.patterns.get('TST:JourneyPattern:1');
    expect(jp?.route).toBe('TST:Route:1');
    expect(jp?.links).toEqual(['TST:ServiceLink:1']);
    expect(jp?.points).toEqual([
      { id: 'TST:StopPointInJourneyPattern:1-1', ssp: 'TST:ScheduledStopPoint:1', alight: false, board: true, request: false, sign: 'TST:DestinationDisplay:1' },
      { id: 'TST:StopPointInJourneyPattern:1-2', ssp: 'TST:ScheduledStopPoint:2', alight: true, board: false, request: true, sign: '' },
    ]);
    expect(ld.trips).toHaveLength(1);
    const t = ld.trips[0];
    expect(t).toMatchObject({ id: 'TST:ServiceJourney:1', tripNo: '101', operator: 'TST:Operator:2', mode: 'bus', submode: 'schoolBus', pattern: 'TST:JourneyPattern:1', dayTypes: ['TST:DayType:wd'] });
    expect(t.times.get('TST:StopPointInJourneyPattern:1-1')).toEqual({ id: 'TST:ServiceJourney:1-1', arr: '', arrOff: 0, dep: '23:50:00', depOff: 0 });
    expect(t.times.get('TST:StopPointInJourneyPattern:1-2')).toEqual({ id: 'TST:ServiceJourney:1-2', arr: '00:05:30', arrOff: 1, dep: '', depOff: 0 });
    expect(ld.dated).toEqual([{ id: 'TST:DatedServiceJourney:1', sj: 'TST:ServiceJourney:1', day: 'TST:OperatingDay:a', alteration: 'cancellation', replaces: [] }]);
    expect(ld.noticeAssignments).toEqual([{ notice: 'TST:Notice:1', object: 'TST:ServiceJourney:1' }]);
  });

  it('looks definitions up in the line file first, then in the shared data', () => {
    const ds = readShared([shared]);
    const own = lineXml({ line: { id: 'TST:Line:2' }, routes: [], patterns: [], trips: [],
      calendarFrame: '<ServiceCalendarFrame id="c" version="1"><dayTypes><DayType id="TST:DayType:own" version="1"/></dayTypes></ServiceCalendarFrame>' });
    const ld = readLine(ds, own, 'own.xml');
    expect(lookup(ld.scope, 'dayTypes', 'TST:DayType:own')).toBeTruthy();
    expect(lookup(ld.scope, 'dayTypes', 'TST:DayType:wd')).toBeTruthy();
    expect(ds.dayTypes.has('TST:DayType:own')).toBe(false);
  });
});
