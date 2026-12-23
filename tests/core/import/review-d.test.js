// Batch D of the full code review (backlog 153): the import's core. 19 (day codes worked out from dates are said), 24 (a
// period given by operating days keeps its day pattern; a file with two lines or a trip ID used twice stops with a message),
// 60 (a period that ends in the year 9999), 61 (the count of routes counts served stops only).
import { describe, it, expect } from 'vitest';
import { readShared, readLine } from '../../../src/core/import/read.js';
import { draftLine, setGrid, importTrips } from '../../../src/core/import/lines.js';
import { lineIssues } from '../../../src/core/import/issues.js';
import { lineFacts } from '../../../src/core/import/facts.js';
import { importedLinks } from '../../../src/core/import/route-state.js';
import { sharedXml, lineXml } from '../../fixtures/import/netex.js';

const stops = [1, 2, 3].map((n) => ({ id: `S:${n}`, name: `Stop ${n}`, quay: `NSR:Quay:${n}` }));
const T = ['07:00:00', '07:10:00', '07:20:00'];
const base = (more = {}) => ({ stops, dayTypes: [{ id: 'D:wd', days: 'Weekdays' }, { id: 'D:none' }, { id: 'D:one' }, { id: 'D:two' }, { id: 'D:three' }],
  periods: [{ id: 'P', from: '2026-01-05', to: '2026-02-01' }],
  dayAssignments: [{ dayType: 'D:wd', period: 'P' }, { dayType: 'D:one', date: '2026-12-24' },
    { dayType: 'D:two', date: '2026-12-24' }, { dayType: 'D:two', date: '2026-12-31' },
    ...['2026-01-06', '2026-01-13', '2026-01-20'].map((date) => ({ dayType: 'D:three', date })),
    { dayType: 'D:none', date: '2026-01-06' }, { dayType: 'D:none', date: '2026-01-06', available: false }], ...more });
const line = (o = {}) => lineXml({ line: { id: 'L:1', name: 'A - B', publicCode: '1', operator: 'O:1' }, routes: [{ id: 'R', direction: 'outbound' }],
  patterns: o.patterns ?? [{ id: 'JP', route: 'R', points: ['S:1', 'S:2', 'S:3'] }], trips: o.trips ?? [{ id: 'T:1', pattern: 'JP', dayTypes: ['D:wd'], tripNo: '1', times: T }], extra: o.extra });
const trip = (id, dayTypes) => ({ id, pattern: 'JP', dayTypes, tripNo: id, times: T });
/** @param {string} sharedText @param {string} lineText @param {'discard' | 'saved' | 'dataset'} [calendarMode] @param {any[]} [calendars] */
const draftOf = (sharedText, lineText, calendarMode = 'discard', calendars = []) => draftLine(readLine(readShared([sharedText]), lineText, 'l.xml'), { calendars, calendarMode, via: true });
const CAL = { id: 'c', name: 'c', ranges: /** @type {[string, string][]} */ ([['20260105', '20261231']]) };

describe('19: day codes worked out from dates are said', () => {
  const trips = [trip('T:wd', ['D:wd']), trip('T:one', ['D:one']), trip('T:two', ['D:two']), trip('T:three', ['D:three']), trip('T:none', ['D:none'])];
  const sh = sharedXml(base());

  it('without the dataset’s dates: a trip with no weekdays and one or two dates (or none) gets one amber issue naming it', () => {
    for (const mode of /** @type {const} */ (['discard', 'saved'])) {
      const issues = lineIssues(draftOf(sh, line({ trips }), mode, mode === 'saved' ? [CAL] : []));
      const i = issues.find((x) => x.code === 'days-guessed');
      expect(i?.level, mode).toBe('amber');
      // T:one (1 date) and T:two (2 dates); T:three has 3, T:wd has weekdays; T:none has one date that was taken away again
      expect([...i?.trips].sort(), mode).toEqual(['T:none', 'T:one', 'T:two']);
    }
  });

  it('a trip with no dates and no weekdays at all (every date cancelled) is named too, and still comes in as a daily trip', () => {
    const none = line({ trips: [trip('T:9', [])] });
    const draft = draftOf(sh, none);
    expect(lineIssues(draft).find((x) => x.code === 'days-guessed')?.trips).toEqual(['T:9']);
    expect(setGrid(draft, draft.tree.sets[0], 'merge').grid.cols[0].dayCode).toBe('D');
  });

  it('nothing is said when every trip has weekdays or three or more dates, nor with the dataset’s dates', () => {
    const fine = line({ trips: [trip('T:wd', ['D:wd']), trip('T:three', ['D:three'])] });
    expect(lineIssues(draftOf(sh, fine)).map((x) => x.code)).toEqual([]);
    expect(lineIssues(draftOf(sh, line({ trips }), 'dataset', [CAL])).some((x) => x.code === 'days-guessed')).toBe(false);
  });
});

describe('24: rare dataset shapes', () => {
  it('C-11: a period given by operating days keeps its ValidDayBits', () => {
    const uic = '<UicOperatingPeriod id="U" version="1"><FromOperatingDayRef ref="OD:1"/><ToOperatingDayRef ref="OD:2"/><ValidDayBits>1010000</ValidDayBits></UicOperatingPeriod>';
    const bySharedRefs = sharedXml(base({ days: [{ id: 'OD:1', date: '2026-01-05' }, { id: 'OD:2', date: '2026-01-11' }], dayAssignments: [{ dayType: 'D:none', period: 'U' }] })).replace('</operatingPeriods>', `${uic}</operatingPeriods>`);
    const byDates = sharedXml(base({ days: [], dayAssignments: [{ dayType: 'D:none', period: 'U' }] }))
      .replace('</operatingPeriods>', `${uic.replace('<FromOperatingDayRef ref="OD:1"/><ToOperatingDayRef ref="OD:2"/>', '<FromDate>2026-01-05T00:00:00</FromDate><ToDate>2026-01-11T00:00:00</ToDate>')}</operatingPeriods>`);
    const dates = (/** @type {string} */ s) => importTrips(readLine(readShared([s]), line({ trips: [trip('T:1', ['D:none'])] }), 'l')).trips[0].dates;
    expect(dates(byDates)).toEqual(['20260105', '20260107']); // already so
    expect(dates(bySharedRefs)).toEqual(['20260105', '20260107']);
  });

  it('C-6: a file that holds two lines is a red issue, not one line with all the trips', () => {
    const two = line().replace('</Line>', '</Line><Line id="L:2" version="1"><Name>Second</Name><TransportMode>bus</TransportMode><PublicCode>2</PublicCode></Line>');
    const issue = lineIssues(draftOf(sharedXml(base()), two)).find((x) => x.code === 'several-lines');
    expect(issue?.level).toBe('red');
    expect(issue?.lines).toEqual(['L:2']);
    expect(lineIssues(draftOf(sharedXml(base()), line())).some((x) => x.code === 'several-lines')).toBe(false);
  });

  it('C-10: two trips with one ID is a red issue naming it (the first used to be lost and the second doubled)', () => {
    const twice = line({ trips: [{ ...trip('T:1', ['D:wd']), tripNo: 'a' }, { ...trip('T:1', ['D:wd']), tripNo: 'b', times: ['09:00:00', '09:10:00', '09:20:00'] }, trip('T:2', ['D:wd'])] });
    const issue = lineIssues(draftOf(sharedXml(base()), twice)).find((x) => x.code === 'trip-id-twice');
    expect(issue?.level).toBe('red');
    expect(issue?.trips).toEqual(['T:1']);
    expect(lineIssues(draftOf(sharedXml(base()), line({ trips: [trip('T:1', ['D:wd']), trip('T:2', ['D:wd'])] }))).some((x) => x.code === 'trip-id-twice')).toBe(false);
  });
});

describe('60: a period that ends in the year 9999', () => {
  it('is read in a moment, with a bounded number of dates, and said (amber)', () => {
    const forever = sharedXml(base({ periods: [{ id: 'P', from: '2026-01-05', to: '9999-12-31' }] }));
    const t0 = Date.now();
    const draft = draftOf(forever, line());
    const dates = importTrips(draft.ld).trips[0].dates;
    expect(Date.now() - t0).toBeLessThan(3000);
    expect(dates.length).toBeGreaterThan(300);
    expect(dates.length).toBeLessThan(4000);
    expect(dates[0]).toBe('20260105');
    expect(lineIssues(draft).find((x) => x.code === 'period-clipped')?.level).toBe('amber');
  });

  it('also when the period is given by operating days', () => {
    const sh = sharedXml(base({ days: [{ id: 'OD:1', date: '2026-01-05' }, { id: 'OD:2', date: '9999-12-31' }], periods: [{ id: 'P', fromDay: 'OD:1', toDay: 'OD:2' }] }));
    const t0 = Date.now();
    const draft = draftOf(sh, line());
    expect(importTrips(draft.ld).trips[0].dates.length).toBeLessThan(4000);
    expect(Date.now() - t0).toBeLessThan(3000);
    expect(lineIssues(draft).some((x) => x.code === 'period-clipped')).toBe(true);
  });

  it('review: a cut period that a trip only takes days away with (isAvailable false) is not said', () => {
    const sh = sharedXml(base({ dayTypes: [{ id: 'D:x' }], periods: [{ id: 'P', from: '2026-01-05', to: '9999-12-31' }],
      dayAssignments: [{ dayType: 'D:x', date: '2026-01-06' }, { dayType: 'D:x', period: 'P', available: false }] }));
    const draft = draftOf(sh, line({ trips: [trip('T:1', ['D:x'])] }));
    expect(lineIssues(draft).some((x) => x.code === 'period-clipped')).toBe(false);
  });

  it('an ordinary period is not touched and not said', () => {
    const draft = draftOf(sharedXml(base()), line());
    expect(lineIssues(draft).some((x) => x.code === 'period-clipped')).toBe(false);
    expect(importTrips(draft.ld).trips[0].dates).toHaveLength(20);
  });
});

describe('61: the count of routes counts the stops the trip serves', () => {
  const L = (/** @type {string} */ id, /** @type {number} */ a, /** @type {number} */ b) => ({ id, from: `S:${a}`, to: `S:${b}`, distance: 1000, coords: [[10 + a / 10, 59], [10 + b / 10, 59]] });
  const through = (/** @type {any[]} */ links) => draftOf(sharedXml(base({ links })),
    line({ patterns: [{ id: 'JP', route: 'R', links: links.map((l) => l.id), points: ['S:1', { ssp: 'S:2', board: false, alight: false }, 'S:3'] }] }));
  const ctx = { quayPosition: (/** @type {string} */ q) => /** @type {[number, number]} */ ([10 + Number(q.slice(-1)) / 10, 59]) };

  it('a leg over a stop the trip only passes is one pair, and the check says it has no route (it said “2 of 2”)', () => {
    const draft = through([L('L12', 1, 2), L('L23', 2, 3)]);
    const { stats, links } = importedLinks(draft, ctx, new Set(['T:1']));
    expect(stats).toEqual({ pairs: 1, imported: 0, missing: 1 });
    expect(Object.keys(links)).toEqual([]); // 1|2 and 2|3 are no use: the export needs 1|3
    expect(lineFacts(draft).links).toEqual({ pairs: 1, imported: 0, missing: 1 });
  });

  it('when the file does have a link from the first served stop to the next, it is imported', () => {
    const draft = through([L('L13', 1, 3)]);
    const { stats, links } = importedLinks(draft, ctx, new Set(['T:1']));
    expect(stats).toEqual({ pairs: 1, imported: 1, missing: 0 });
    expect(Object.keys(links)).toEqual(['NSR:Quay:1|NSR:Quay:3|bus']);
  });

  it('review: a pattern whose links end at the passed stop does not hide a link the file holds from the first served stop to the next', () => {
    const links = [L('L12', 1, 2), L('L23', 2, 3), L('L13', 1, 3)];
    const draft = draftOf(sharedXml(base({ links })),
      line({ patterns: [{ id: 'JP', route: 'R', links: ['L12', 'L23'], points: ['S:1', { ssp: 'S:2', board: false, alight: false }, 'S:3'] }] }));
    const r = importedLinks(draft, ctx, new Set(['T:1']));
    expect(r.stats).toEqual({ pairs: 1, imported: 1, missing: 0 });
    expect(Object.keys(r.links)).toEqual(['NSR:Quay:1|NSR:Quay:3|bus']);
  });

  it('a trip with no passed stop counts as before', () => {
    const links = [L('L12', 1, 2), L('L23', 2, 3)];
    const draft = draftOf(sharedXml(base({ links })), line({ patterns: [{ id: 'JP', route: 'R', links: ['L12', 'L23'], points: ['S:1', 'S:2', 'S:3'] }] }));
    expect(importedLinks(draft, ctx, new Set(['T:1'])).stats).toEqual({ pairs: 2, imported: 2, missing: 0 });
  });
});
