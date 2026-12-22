// Nepos no longer writes TrainNumber (user 2026-12-22), but the import still reads it from other datasets: a trip without a
// PrivateCode gets its trip number from the TrainNumber it refers to. An external dataset is never changed.
import { describe, it, expect } from 'vitest';
import { readShared, readLine } from '../../../src/core/import/read.js';
import { importTrips } from '../../../src/core/import/lines.js';
import { sharedXml, lineXml } from '../../fixtures/import/netex.js';

const shared = readShared([sharedXml({
  stops: [1, 2].map((n) => ({ id: `S:${n}`, name: `Stop ${n}`, quay: `NSR:Quay:${n}` })),
  dayTypes: [{ id: 'D:wd', days: 'Weekdays' }],
  periods: [{ id: 'P:all', from: '2026-01-05', to: '2026-02-01' }],
  dayAssignments: [{ dayType: 'D:wd', period: 'P:all' }],
})]);

/** A rail line whose trip has no PrivateCode but refers to a TrainNumber, as other tools write it. @param {{ calendarFrame?: string, extra?: string }} where */
const lineWith = (where) => lineXml({
  line: { id: 'L:1', name: 'Alfa – Beta', publicCode: 'R1', mode: 'rail', submode: 'regionalRail' },
  routes: [{ id: 'R:out', direction: 'outbound' }],
  patterns: [{ id: 'JP:out', route: 'R:out', points: ['S:1', 'S:2'] }],
  trips: [{ id: 'T:1', pattern: 'JP:out', dayTypes: ['D:wd'], times: ['07:00:00', '07:10:00'] }],
  ...where,
}).replace('<JourneyPatternRef', '<trainNumbers><TrainNumberRef ref="TST:TrainNumber:1" version="1"/></trainNumbers><JourneyPatternRef');

const TN = '<trainNumbers><TrainNumber id="TST:TrainNumber:1" version="1"><ForAdvertisement>4401</ForAdvertisement></TrainNumber></trainNumbers>';
/** The TrainNumber after the journeys in the TimetableFrame, where the NeTEx schema puts it. */
const xml = lineWith({ extra: TN });
/** The TrainNumber in a frame of its own before the journeys. */
const xmlBefore = lineWith({ calendarFrame: `<TimetableFrame id="TST:TimetableFrame:tn" version="1">${TN}</TimetableFrame>` });

describe('TrainNumber in a dataset', () => {
  it('is the trip number when the trip has no PrivateCode: after the journeys in the TimetableFrame, where the schema puts it', () => {
    expect(importTrips(readLine(shared, xml, 'l.xml')).trips.map((tr) => tr.tripNo)).toEqual(['4401']);
  });
  it('and in a frame before the journeys', () => {
    expect(importTrips(readLine(shared, xmlBefore, 'l.xml')).trips.map((tr) => tr.tripNo)).toEqual(['4401']);
  });
  it('a reference to a TrainNumber the file does not have leaves the trip without a number', () => {
    expect(importTrips(readLine(shared, xml.replace('TST:TrainNumber:1" version="1"/>', 'TST:TrainNumber:9" version="1"/>'), 'l.xml')).trips.map((tr) => tr.tripNo)).toEqual(['']);
  });
  it('is read from the shared file too', () => {
    const lone = lineWith({}); // no TrainNumber in the line file itself
    const withShared = readShared([sharedXml({ stops: [1, 2].map((n) => ({ id: `S:${n}`, name: `Stop ${n}`, quay: `NSR:Quay:${n}` })), dayTypes: [{ id: 'D:wd', days: 'Weekdays' }],
      periods: [{ id: 'P:all', from: '2026-01-05', to: '2026-02-01' }], dayAssignments: [{ dayType: 'D:wd', period: 'P:all' }], extra: TN })]);
    expect(importTrips(readLine(withShared, lone, 'l.xml')).trips.map((tr) => tr.tripNo)).toEqual(['4401']);
  });
  it('does not replace a PrivateCode the trip has', () => {
    const withCode = xml.replace('<ServiceJourney id="T:1" version="1">', '<ServiceJourney id="T:1" version="1"><PrivateCode>77</PrivateCode>');
    expect(importTrips(readLine(shared, withCode, 'l.xml')).trips.map((tr) => tr.tripNo)).toEqual(['77']);
  });
});
