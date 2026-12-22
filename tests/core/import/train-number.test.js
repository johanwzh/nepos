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

/** A rail line whose trip has no PrivateCode but refers to a TrainNumber, as other tools write it. */
const xml = lineXml({
  line: { id: 'L:1', name: 'Alfa – Beta', publicCode: 'R1', mode: 'rail', submode: 'regionalRail' },
  routes: [{ id: 'R:out', direction: 'outbound' }],
  patterns: [{ id: 'JP:out', route: 'R:out', points: ['S:1', 'S:2'] }],
  trips: [{ id: 'T:1', pattern: 'JP:out', dayTypes: ['D:wd'], times: ['07:00:00', '07:10:00'] }],
  // The reader goes through the file in order: the TrainNumber has to come before the journey that refers to it (a frame of its own here)
  calendarFrame: '<TimetableFrame id="TST:TimetableFrame:tn" version="1"><trainNumbers><TrainNumber id="TST:TrainNumber:1" version="1"><ForAdvertisement>4401</ForAdvertisement></TrainNumber></trainNumbers></TimetableFrame>',
}).replace('<JourneyPatternRef', '<trainNumbers><TrainNumberRef ref="TST:TrainNumber:1" version="1"/></trainNumbers><JourneyPatternRef');

describe('TrainNumber in a dataset', () => {
  it('is the trip number when the trip has no PrivateCode', () => {
    expect(importTrips(readLine(shared, xml, 'l.xml')).trips.map((tr) => tr.tripNo)).toEqual(['4401']);
  });
  it('does not replace a PrivateCode the trip has', () => {
    const withCode = xml.replace('<ServiceJourney id="T:1" version="1">', '<ServiceJourney id="T:1" version="1"><PrivateCode>77</PrivateCode>');
    expect(importTrips(readLine(shared, withCode, 'l.xml')).trips.map((tr) => tr.tripNo)).toEqual(['77']);
  });
});
