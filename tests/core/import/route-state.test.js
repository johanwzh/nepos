import { describe, it, expect } from 'vitest';
import { readShared, readLine } from '../../../src/core/import/read.js';
import { draftLine } from '../../../src/core/import/lines.js';
import { toRouteState, stackBranches } from '../../../src/core/import/route-state.js';
import { lineIssues, calendarIssues, statusOf } from '../../../src/core/import/issues.js';
import { calendarCoverage } from '../../../src/core/import/calendars.js';
import { isSettled } from '../../../src/core/import/tree.js';
import { serializeERN } from '../../../src/core/ern/serialize.js';
import { parseERN } from '../../../src/core/ern/parse.js';
import { buildNeTExFiles } from '../../../src/core/netex/export.js';
import { decodePolyline } from '../../../src/routing/geometry.js';
import { sharedXml, lineXml, sourceOf } from '../../fixtures/import/netex.js';
import { tripFacts, readAll } from '../../fixtures/import/roundtrip.js';

/** @type {import('../../../src/core/calendars.js').Calendar[]} */
const CALS = [{ id: 'W', name: 'Winter', ranges: [['20260105', '20260118']] }, { id: 'S', name: 'Spring', ranges: [['20260119', '20260201']] }];

const shared = sharedXml({
  stops: [1, 2, 3, 4, 5].map((n) => ({ id: `TST:ScheduledStopPoint:${n}`, name: `Stop ${n}`, quay: n === 5 ? '' : `NSR:Quay:${n}` })),
  signs: [{ id: 'TST:DestinationDisplay:v', text: 'Sentrum' }, { id: 'TST:DestinationDisplay:3', text: 'Stop 3', vias: ['TST:DestinationDisplay:v'] }, { id: 'TST:DestinationDisplay:x', text: 'Stop 4 via Stop 3' }],
  notices: [{ id: 'TST:Notice:1', text: 'Schooldays only' }, { id: 'TST:Notice:2', text: 'Waits' }],
  dayTypes: [{ id: 'TST:DayType:wd', days: 'Weekdays' }, { id: 'TST:DayType:sat', days: 'Saturday' }, { id: 'TST:DayType:w', days: 'Weekdays' }],
  periods: [{ id: 'TST:OperatingPeriod:1', from: '2026-01-05', to: '2026-02-01' }, { id: 'TST:OperatingPeriod:2', from: '2026-01-05', to: '2026-01-18' }],
  dayAssignments: [{ dayType: 'TST:DayType:wd', period: 'TST:OperatingPeriod:1' }, { dayType: 'TST:DayType:wd', date: '2026-01-07', available: false },
    { dayType: 'TST:DayType:sat', period: 'TST:OperatingPeriod:1' }, { dayType: 'TST:DayType:w', period: 'TST:OperatingPeriod:2' }],
  operators: [{ id: 'TST:Operator:1', name: 'Buss' }], authorities: [{ id: 'TST:Authority:1', name: 'Fylket' }],
  networks: [{ id: 'TST:Network:1', name: 'Nett', authority: 'TST:Authority:1' }],
  links: [{ id: 'TST:ServiceLink:12', from: 'TST:ScheduledStopPoint:1', to: 'TST:ScheduledStopPoint:2', distance: 1000, coords: [[10.1, 59.1], [10.15, 59.12], [10.2, 59.2]] },
    { id: 'TST:ServiceLink:23', from: 'TST:ScheduledStopPoint:2', to: 'TST:ScheduledStopPoint:3', coords: [[10.2, 59.2], [10.3, 59.3]] }],
});
const line = lineXml({
  line: { id: 'TST:Line:1', name: 'Alfa – Delta', publicCode: '1', privateCode: '9001', operator: 'TST:Operator:1', network: 'TST:Network:1' },
  routes: [{ id: 'TST:Route:1', direction: 'outbound' }, { id: 'TST:Route:2', direction: 'inbound' }],
  patterns: [
    { id: 'TST:JourneyPattern:1', route: 'TST:Route:1', links: ['TST:ServiceLink:12', 'TST:ServiceLink:23'], points: [{ ssp: 'TST:ScheduledStopPoint:1', sign: 'TST:DestinationDisplay:3' }, { ssp: 'TST:ScheduledStopPoint:2', request: true }, { ssp: 'TST:ScheduledStopPoint:3', board: false }] },
    { id: 'TST:JourneyPattern:2', route: 'TST:Route:1', points: [{ ssp: 'TST:ScheduledStopPoint:1', sign: 'TST:DestinationDisplay:x' }, 'TST:ScheduledStopPoint:4', 'TST:ScheduledStopPoint:3'] },
    { id: 'TST:JourneyPattern:3', route: 'TST:Route:2', points: ['TST:ScheduledStopPoint:3', 'TST:ScheduledStopPoint:5', 'TST:ScheduledStopPoint:1'] },
  ],
  trips: [
    { id: 'TST:ServiceJourney:1', pattern: 'TST:JourneyPattern:1', tripNo: '101', dayTypes: ['TST:DayType:wd'], times: ['07:00:00', ['07:10:00', '07:12:00'], ['07:20:00', null]] },
    { id: 'TST:ServiceJourney:2', pattern: 'TST:JourneyPattern:1', tripNo: '103', dayTypes: ['TST:DayType:sat', 'TST:DayType:w'], times: ['09:00:00', '09:10:00', ['09:20:00', null]] },
    { id: 'TST:ServiceJourney:3', pattern: 'TST:JourneyPattern:2', tripNo: '105', dayTypes: ['TST:DayType:wd'], times: ['23:50:00', '23:59:00', [{ arr: '00:05:00', arrOff: 1 }][0]] },
    { id: 'TST:ServiceJourney:4', pattern: 'TST:JourneyPattern:3', tripNo: '102', dayTypes: ['TST:DayType:wd'], times: ['08:00:00', '08:10:00', ['08:20:00', null]] },
  ],
  assignments: [{ notice: 'TST:Notice:1', object: 'TST:ServiceJourney:3' }, { notice: 'TST:Notice:2', object: 'TST:ServiceJourney:1-2' }],
});

function draftOf() {
  const ld = readLine(readShared([shared]), line, 'line.xml');
  return draftLine(ld, { calendars: CALS });
}

describe('a settled line as a Nepos route state', () => {
  it('waits for the branches to be stacked', () => {
    const draft = draftOf();
    const out = draft.tree.sets.find((s) => s.direction === 'outbound');
    expect(isSettled(draft.tree, /** @type {any} */ (out))).toBe(false);
    expect(toRouteState(draft).unsettled).toEqual([/** @type {any} */ (out).id]);
    expect(lineIssues(draft).map((i) => i.code)).toContain('fork');
  });

  it('writes the line, its organisations, network and table sets, and reads back the same through ERN', () => {
    const draft = draftOf();
    for (const s of draft.tree.sets) expect(stackBranches(draft.tree, s)).toBe(true);
    const network = { id: 'net-1', name: 'Nett', code: 'N', authorityId: 'NOG:Authority:1', colour: '' };
    const { rs, links, unsettled, linkStats } = toRouteState(draft, { orgId: (id) => ({ 'TST:Operator:1': 'NOG:Operator:1', 'TST:Authority:1': 'NOG:Authority:1' })[id] ?? '', network });
    expect(unsettled).toEqual([]);
    expect(rs).toMatchObject({ routeName: 'Alfa – Delta', publicCode: '1', privateCode: '9001', mode: 'bus', submode: 'localBus', network, isPublic: true,
      sek: [{ orgId: 'NOG:Authority:1', isAuthority: true, isOperator: false, name: 'Fylket' }, { orgId: 'NOG:Operator:1', isAuthority: false, isOperator: true, name: 'Buss' }] });
    expect(rs.tableSets.map((/** @type {any} */ s) => [s.name, s.direction])).toEqual([['Outbound', 'outbound'], ['Inbound', 'inbound']]);
    expect(rs.periods.map((/** @type {any} */ p) => p.calendarIds)).toEqual([['W', 'S'], ['W', 'S']]);
    // links: the pattern's ServiceLinks, one per quay pair
    expect(Object.keys(links)).toEqual(['NSR:Quay:1|NSR:Quay:2|bus', 'NSR:Quay:2|NSR:Quay:3|bus']);
    expect(links['NSR:Quay:1|NSR:Quay:2|bus']).toMatchObject({ status: 'imported', distanceM: 1000, from: [10.1, 59.1], to: [10.2, 59.2] });
    expect(decodePolyline(links['NSR:Quay:1|NSR:Quay:2|bus'].polyline, 6)).toEqual([[10.1, 59.1], [10.15, 59.12], [10.2, 59.2]]);
    expect(links['NSR:Quay:2|NSR:Quay:3|bus'].distanceM).toBeGreaterThan(10000);
    expect(linkStats).toEqual({ pairs: 4, imported: 2, missing: 2 }); // the stop without a quay has no pair
    const text = serializeERN(rs, 'code-1');
    const back = parseERN(text);
    expect(serializeERN(back, 'code-1')).toBe(text);
  });

  it('gives back the same trips when its NeTEx export is imported again', async () => {
    const draft = draftOf();
    for (const s of draft.tree.sets) stackBranches(draft.tree, s);
    const { rs } = toRouteState(draft, { orgId: (id) => ({ 'TST:Operator:1': 'TST:Operator:1', 'TST:Authority:1': 'TST:Authority:1' })[id] ?? '' });
    const files = buildNeTExFiles({ codespace: 'TST', deliveryName: 'T', routes: [{ code: 'c1', rs: parseERN(serializeERN(rs, 'c1')) }], orgs: [], calendars: CALS, timestamp: '2026-01-01T00:00:00' });
    const { lines } = await readAll(sourceOf(Object.fromEntries(files.map((f) => [f.name, f.xml]))));
    const again = draftLine(lines[0], { calendars: CALS });
    // The stop without a quay is not exported (Nepos exports only rows with a stop): leave it out of the comparison
    const known = (/** @type {any[]} */ trips) => trips.map((t) => ({ ...t, calls: t.calls.filter((/** @type {any} */ c) => c.quay) }));
    expect(tripFacts(known(again.trips))).toEqual(tripFacts(known(draft.trips)));
  });
});

describe('issues', () => {
  it('lists what a line brings that needs a look, and what stops it', () => {
    const draft = draftOf();
    const issues = lineIssues(draft, { orgMatched: (id) => id !== 'TST:Authority:1', authority: 'TST:Authority:1', knownQuay: (q) => q !== 'NSR:Quay:4',
      codes: [{ line: 'other', publicCode: '1', privateCode: 'x' }] });
    expect(issues.map((i) => `${i.level}:${i.code}`)).toEqual(['red:fork', 'red:org-unmapped', 'amber:stop-unplaced', 'amber:via-in-sign', 'amber:code-shared']);
    expect(issues.find((i) => i.code === 'stop-unplaced')?.stops.map((/** @type {any} */ s) => s.ssp)).toEqual(['TST:ScheduledStopPoint:4', 'TST:ScheduledStopPoint:5']);
    expect(issues.find((i) => i.code === 'via-in-sign')?.signs).toEqual(['Stop 4 via Stop 3']);
    expect(statusOf(issues)).toBe('red');
    expect(statusOf([])).toBe('green');
  });

  it('checks the batch\'s calendars', () => {
    const cov = calendarCoverage([{ key: 'a', dates: ['20260110', '20260301'] }, { key: 'b', dates: ['20260401'] }],
      [{ id: 'A', name: 'A', ranges: [['20260101', '20260110']] }, { id: 'B', name: 'B', ranges: [['20260110', '20260120']] }]);
    expect(calendarIssues(cov).map((i) => `${i.level}:${i.code}`)).toEqual(['red:date-two-calendars', 'red:trip-no-calendar', 'amber:dates-outside']);
  });
});
