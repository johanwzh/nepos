// A small made-up NeTEx dataset for the Import screen and its plan: one line with a pattern per direction (no forks),
// weekday trips over one planning period, a network with an authority, an operator, service links with geometry, and a
// FlexibleLine that can't be imported yet.
import { sharedXml, lineXml } from './netex.js';
import { buildZip } from '../../../src/core/zip.js';

const SSP = (/** @type {number} */ n) => `TST:ScheduledStopPoint:${n}`;

export const SIMPLE_SHARED = sharedXml({
  stops: [1, 2, 3].map((n) => ({ id: SSP(n), name: `Stopp ${n}`, quay: `NSR:Quay:${n}` })),
  signs: [{ id: 'TST:DestinationDisplay:3', text: 'Stopp 3' }, { id: 'TST:DestinationDisplay:1', text: 'Stopp 1' }],
  dayTypes: [{ id: 'TST:DayType:wd', days: 'Weekdays' }],
  periods: [{ id: 'TST:OperatingPeriod:1', from: '2026-01-05', to: '2026-02-01' }],
  dayAssignments: [{ dayType: 'TST:DayType:wd', period: 'TST:OperatingPeriod:1' }],
  operators: [{ id: 'TST:Operator:1', name: 'Eksempel Buss' }], authorities: [{ id: 'TST:Authority:1', name: 'Eksempel fylke' }],
  networks: [{ id: 'TST:Network:1', name: 'Eksempelnettet', authority: 'TST:Authority:1' }],
  links: [
    { id: 'TST:ServiceLink:12', from: SSP(1), to: SSP(2), distance: 1000, coords: [[10.1, 59.1], [10.15, 59.12], [10.2, 59.2]] },
    { id: 'TST:ServiceLink:23', from: SSP(2), to: SSP(3), distance: 1500, coords: [[10.2, 59.2], [10.3, 59.3]] },
    { id: 'TST:ServiceLink:32', from: SSP(3), to: SSP(2), distance: 1500, coords: [[10.3, 59.3], [10.2, 59.2]] },
    { id: 'TST:ServiceLink:21', from: SSP(2), to: SSP(1), distance: 1000, coords: [[10.2, 59.2], [10.1, 59.1]] },
  ],
});

export const SIMPLE_LINE = lineXml({
  line: { id: 'TST:Line:1', name: 'Alfa – Gamma', publicCode: '1', privateCode: '9001', operator: 'TST:Operator:1', network: 'TST:Network:1' },
  routes: [{ id: 'TST:Route:1', direction: 'outbound' }, { id: 'TST:Route:2', direction: 'inbound' }],
  patterns: [
    { id: 'TST:JourneyPattern:1', route: 'TST:Route:1', links: ['TST:ServiceLink:12', 'TST:ServiceLink:23'], points: [{ ssp: SSP(1), sign: 'TST:DestinationDisplay:3' }, SSP(2), SSP(3)] },
    { id: 'TST:JourneyPattern:2', route: 'TST:Route:2', links: ['TST:ServiceLink:32', 'TST:ServiceLink:21'], points: [{ ssp: SSP(3), sign: 'TST:DestinationDisplay:1' }, SSP(2), SSP(1)] },
  ],
  trips: [
    { id: 'TST:ServiceJourney:1', pattern: 'TST:JourneyPattern:1', tripNo: '101', dayTypes: ['TST:DayType:wd'], times: ['07:00:00', '07:10:00', ['07:20:00', null]] },
    { id: 'TST:ServiceJourney:2', pattern: 'TST:JourneyPattern:1', tripNo: '103', dayTypes: ['TST:DayType:wd'], times: ['09:00:00', '09:10:00', ['09:20:00', null]] },
    { id: 'TST:ServiceJourney:3', pattern: 'TST:JourneyPattern:2', tripNo: '102', dayTypes: ['TST:DayType:wd'], times: ['08:00:00', '08:10:00', ['08:20:00', null]] },
  ],
});

/** A FlexibleLine: listed, greyed out, not imported. */
export const SIMPLE_FLEX = lineXml({
  line: { id: 'TST:FlexibleLine:9', name: 'Bestillingstur', publicCode: '9', operator: 'TST:Operator:1', network: 'TST:Network:1', flexible: true },
  routes: [{ id: 'TST:Route:9', direction: 'outbound' }],
  patterns: [{ id: 'TST:JourneyPattern:9', route: 'TST:Route:9', points: [SSP(1), SSP(3)] }],
  trips: [{ id: 'TST:ServiceJourney:9', pattern: 'TST:JourneyPattern:9', dayTypes: ['TST:DayType:wd'], times: ['10:00:00', ['10:30:00', null]] }],
});

/** The dataset's files, name → text. */
export const SIMPLE_FILES = {
  '_TST_shared_data.xml': SIMPLE_SHARED,
  'TST_TST-Line-1_Alfa-Gamma.xml': SIMPLE_LINE,
  'TST_TST-FlexibleLine-9_Bestillingstur.xml': SIMPLE_FLEX,
};

/** The dataset as a zip (stored, not deflated). */
export function simpleZip() {
  const enc = new TextEncoder();
  return buildZip(Object.entries(SIMPLE_FILES).map(([name, text]) => ({ name, data: enc.encode(text) })));
}
