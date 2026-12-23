// Cases found in review: each is a way the import could get a trip, a stop, a note or a link wrong.
import { describe, it, expect } from 'vitest';
import { readShared, readLine, lookup } from '../../../src/core/import/read.js';
import { draftLine, setGrid } from '../../../src/core/import/lines.js';
import { datedIndex, tripDays } from '../../../src/core/import/days.js';
import { journeyStops } from '../../../src/core/netex/journeys.js';
import { sharedXml, lineXml } from '../../fixtures/import/netex.js';

const CAL = [{ id: 'A', name: 'A', ranges: /** @type {[string, string][]} */ ([['20260105', '20260118']]) }];
const shared = readShared([sharedXml({
  stops: [1, 2, 3].map((n) => ({ id: `S:${n}`, name: `Stop ${n}`, quay: `NSR:Quay:${n}` })),
  notices: [{ id: 'N:1', text: 'Inside the trip' }],
  dayTypes: [{ id: 'D:wd', days: 'Weekdays' }],
  days: [{ id: 'OD:7', date: '2026-01-07' }],
  periods: [{ id: 'P:1', from: '2026-01-05', to: '2026-01-18' }],
  dayAssignments: [{ dayType: 'D:wd', period: 'P:1' }],
  links: [{ id: 'L:utm', from: 'S:1', to: 'S:2', coords: [[6650000, 260000], [6650100, 260100]] }],
})]);

describe('found in review', () => {
  it('a stop the trip passes, with a wait, stays passed and gets no arrival row', () => {
    const ld = readLine(shared, lineXml({ line: { id: 'L' }, routes: [{ id: 'R', direction: 'outbound' }],
      patterns: [{ id: 'JP', route: 'R', points: ['S:1', { ssp: 'S:2', alight: false, board: false }, 'S:3'] }],
      trips: [{ id: 'T', pattern: 'JP', dayTypes: ['D:wd'], times: ['07:00:00', ['07:10:00', '07:15:00'], ['07:20:00', null]] }] }), 'l');
    const draft = draftLine(ld, { calendars: CAL });
    const { grid } = setGrid(draft, draft.tree.sets[0], 'merge');
    expect(grid.stops).toHaveLength(3);
    expect(journeyStops(grid, grid.cols[0]).map((c) => c.stopId)).toEqual(['NSR:Quay:1', 'NSR:Quay:3']);
  });

  it('a cancelled dated trip takes its day away even when a DayType gives it', () => {
    const ld = readLine(shared, lineXml({ line: { id: 'L' }, routes: [{ id: 'R' }], patterns: [{ id: 'JP', route: 'R', points: ['S:1', 'S:3'] }],
      trips: [{ id: 'T', pattern: 'JP', dayTypes: ['D:wd'], times: ['07:00:00', '07:10:00'] }],
      dated: [{ id: 'DSJ', sj: 'T', day: 'OD:7', alteration: 'cancellation' }] }), 'l');
    expect(tripDays(ld, ld.trips[0], datedIndex(ld)).dates).not.toContain('20260107');
  });

  it('a stop point a line file defines keeps the quay the shared data assigns it', () => {
    const ld = readLine(shared, lineXml({ line: { id: 'L' }, routes: [], patterns: [], trips: [],
      extra: '' }).replace('<lines>', '<scheduledStopPoints><ScheduledStopPoint id="S:1" version="1"><Name>Local name</Name></ScheduledStopPoint></scheduledStopPoints><lines>'), 'l');
    expect(lookup(ld.scope, 'stopPoints', 'S:1')).toEqual({ id: 'S:1', name: 'Local name', quay: 'NSR:Quay:1' });
  });

  it('link geometry that is not in degrees is not taken', () => {
    expect(shared.links.get('L:utm')?.coords).toEqual([]);
  });

  it('reads notices assigned inside a ServiceJourney', () => {
    const ld = readLine(shared, lineXml({ line: { id: 'L' }, routes: [{ id: 'R' }], patterns: [{ id: 'JP', route: 'R', points: ['S:1', 'S:3'] }],
      trips: [{ id: 'T', pattern: 'JP', dayTypes: ['D:wd'], times: ['07:00:00', '07:10:00'] }] })
      .replace('<passingTimes>', '<noticeAssignments><NoticeAssignment id="NA" version="1" order="1"><NoticeRef ref="N:1"/></NoticeAssignment></noticeAssignments><passingTimes>'), 'l');
    expect(draftLine(ld, { calendars: CAL }).trips[0].note).toBe('Inside the trip');
  });

  it('drafts a line with many trips and many dates quickly', () => {
    const many = Array.from({ length: 3000 }, (_, i) => ({ id: `T${i}`, pattern: 'JP', dayTypes: ['D:wd'], times: [`0${5 + (i % 4)}:${String(i % 60).padStart(2, '0')}:00`, '09:30:00'] }));
    const ld = readLine(shared, lineXml({ line: { id: 'L' }, routes: [{ id: 'R' }], patterns: [{ id: 'JP', route: 'R', points: ['S:1', 'S:3'] }], trips: many }), 'l');
    const t0 = Date.now();
    const draft = draftLine(ld, { calendars: CAL });
    setGrid(draft, draft.tree.sets[0], 'merge');
    expect(Date.now() - t0).toBeLessThan(10_000); // it takes well under a second; the margin is for a busy machine (review 80)
  });
});
