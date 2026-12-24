// Point 11 of the user's 15 (backlog 153, 2026-12-24): the amber "day codes are a guess" counts columns after the trips are merged, not trips before
// (FLT: 7536 trips but about 48 of 620 columns), and says which trips there are and what they become.
import { describe, it, expect } from 'vitest';
import { readShared, readLine } from '../../../src/core/import/read.js';
import { draftLine } from '../../../src/core/import/lines.js';
import { lineIssues } from '../../../src/core/import/issues.js';
import { sharedXml, lineXml } from '../../fixtures/import/netex.js';

const stops = [1, 2, 3].map((n) => ({ id: `S:${n}`, name: `Stop ${n}`, quay: `NSR:Quay:${n}` }));
const T = ['07:00:00', '07:10:00', '07:20:00'];
// one-day day types, December 2026: Thursdays 24th (a), 31st (d) and 17th (g); Fridays 25th (b) and 18th (f); Saturday 26th (c)
const dates = { a: '2026-12-24', b: '2026-12-25', c: '2026-12-26', d: '2026-12-31', f: '2026-12-18', g: '2026-12-17' };
const shared = sharedXml({ stops, dayTypes: [...Object.keys(dates).map((k) => ({ id: `D:${k}` })), { id: 'D:wd', days: 'Weekdays' }],
  periods: [{ id: 'P', from: '2026-01-05', to: '2026-02-01' }],
  dayAssignments: [...Object.entries(dates).map(([k, date]) => ({ dayType: `D:${k}`, date })), { dayType: 'D:wd', period: 'P' }] });
const trip = (/** @type {string} */ id, /** @type {string} */ day, tripNo = '7', times = T) => ({ id, pattern: 'JP', dayTypes: [day], tripNo, times });
const line = (/** @type {any[]} */ trips) => lineXml({ line: { id: 'L:1', name: 'A - B', publicCode: '1', operator: 'O:1' }, routes: [{ id: 'R', direction: 'outbound' }],
  patterns: [{ id: 'JP', route: 'R', points: ['S:1', 'S:2', 'S:3'] }], trips });
const draftOf = (/** @type {any[]} */ trips) => draftLine(readLine(readShared([shared]), line(trips), 'l.xml'), { calendars: [], calendarMode: 'discard', via: true });
const guessed = (/** @type {any[]} */ trips, ctx = {}) => lineIssues(draftOf(trips), ctx).find((i) => i.code === 'days-guessed');

describe('the amber day-code guess counts columns after merging', () => {
  const three = [trip('T:1', 'D:a'), trip('T:2', 'D:d'), trip('T:3', 'D:g')]; // three Thursdays
  it('three trips with the same times, number and weekday on one date each are one column with three dates: not a guess', () => {
    expect(guessed(three)).toBeUndefined();
  });
  it('without merging each trip is its own column, and each is a guess', () => {
    expect(guessed(three, { transform: 'as-is' })?.columns).toHaveLength(3);
  });
  it('Merge identical keeps different day codes apart: a Thursday and a Friday are two columns, both guesses', () => {
    expect(guessed([trip('T:1', 'D:a'), trip('T:2', 'D:b')])?.columns).toHaveLength(2);
  });
  it('two dates together are still a guess: one column, with both dates', () => {
    const i = guessed([trip('T:1', 'D:a'), trip('T:4', 'D:d')]);
    expect(i?.columns).toHaveLength(1);
    expect(i?.columns[0].dates).toEqual(['20261224', '20261231']);
    expect(i?.trips).toEqual(['T:1', 'T:4']);
  });
  it('says which trip and what it becomes: trip number, first time, the dataset dates, the day code and weekdays', () => {
    const i = guessed([trip('T:1', 'D:f', '1101', ['11:10:00', '11:20:00', '11:30:00']), trip('T:9', 'D:wd', '5')]);
    expect(i?.level).toBe('amber');
    expect(i?.columns).toEqual([{ trips: ['T:1'], tripNo: '1101', dep: '1110', dates: ['20261218'], dayCode: '5', weekdays: [5] }]);
  });
  it('a trip that is joined with one that has weekdays of its own is not a guess', () => {
    expect(guessed([trip('T:1', 'D:a', '5'), trip('T:9', 'D:wd', '5')], { transform: 'join' })).toBeUndefined();
    expect(guessed([trip('T:1', 'D:a', '5'), trip('T:9', 'D:wd', '5')])?.columns).toHaveLength(1); // merged by day code they stay apart
  });
  it('trips with different numbers stay apart, unless the numbers are ignored', () => {
    const nos = [trip('T:1', 'D:a', '1'), trip('T:2', 'D:d', '2'), trip('T:3', 'D:g', '3')];
    expect(guessed(nos)?.columns).toHaveLength(3);
    expect(guessed(nos, { ignoreTripNo: true })).toBeUndefined(); // three dates in one column
  });
  it('Join day codes puts trips on different weekdays in one column', () => {
    const i = guessed([trip('T:1', 'D:a'), trip('T:2', 'D:b')], { transform: 'join' });
    expect(i?.columns).toHaveLength(1);
    expect(i?.columns[0].dayCode).toBe('45');
  });
  it('a trip with no dates at all is a guess too, and becomes a daily trip', () => {
    const i = guessed([{ id: 'T:0', pattern: 'JP', dayTypes: [], tripNo: '3', times: T }]);
    expect(i?.columns[0]).toMatchObject({ tripNo: '3', dates: [], dayCode: 'D' });
  });
  it('nothing is said with the dataset dates (calendar mode dataset), as before', () => {
    const d = draftLine(readLine(readShared([shared]), line(three), 'l.xml'), { calendars: [{ id: 'c', name: 'c', ranges: [['20261201', '20261231']] }], calendarMode: 'dataset', via: true });
    expect(lineIssues(d).some((i) => i.code === 'days-guessed')).toBe(false);
  });
});
