// One clock for a trip's times (review 57, G-6): a time earlier than the one before is past midnight without a day offset only when it
// is more than twelve hours earlier; a small step back stays a step back. The status strip, the speed strip, Analysis and the visual
// timetable all read it the same way (before: four readings).
import { describe, it, expect } from 'vitest';
import { minuteClock, cellMinutes } from '../../src/core/call-minutes.js';
import { tripFacts } from '../../src/core/trip-facts.js';
import { speedProfile } from '../../src/core/speed-profile.js';
import { tripLines } from '../../src/core/marey.js';
import { lineFacts } from '../../src/core/analysis/facts.js';

const cell = (/** @type {string} */ time, dayOffset = 0) => ({ time, dayOffset, suffix: '', interchange: null, footnoteId: null });
const stop = (/** @type {string} */ name, extra = {}) => ({ name, stopId: name, bold: false, sep: false, isDwellArr: false, price: null, ...extra });
const hhmm = (/** @type {number} */ h, /** @type {number} */ m) => h * 60 + m;

describe('minuteClock', () => {
  it('reads a cell with its day offset', () => {
    expect(cellMinutes(cell('0610', 1))).toBe(1440 + 370);
  });
  it('a step back of less than 12 hours stays a step back; midnight without +1 goes on', () => {
    const at = minuteClock();
    expect([at(hhmm(10, 0)), at(hhmm(9, 50))]).toEqual([600, 590]);
    const night = minuteClock();
    expect([night(hhmm(23, 50)), night(hhmm(0, 10)), night(hhmm(0, 40))]).toEqual([1430, 1450, 1480]);
  });
});

describe('the four readers agree on a small step back and on midnight without +1', () => {
  const back = { stops: [stop('A'), stop('B')], cols: [{ cells: [cell('1000'), cell('0950')] }] };
  const night = { stops: [stop('A'), stop('B')], cols: [{ cells: [cell('2350'), cell('0010')] }] };
  const info = new Map([['A', { lat: 60, lon: 10 }], ['B', { lat: 60.01, lon: 10 }]]);

  it('the status strip gives no duration for a trip that ends before it starts (it said 1430 min)', () => {
    expect(tripFacts(back, back.cols[0])).toEqual({ stops: 2, minutes: null });
    expect(tripFacts(night, night.cols[0])).toEqual({ stops: 2, minutes: 20 });
  });
  it('the speed strip: -10 and 20', () => {
    expect(speedProfile(back, back.cols[0], /** @type {any} */ (info), 'bus').legs[0].minutes).toBe(-10);
    expect(speedProfile(night, night.cols[0], /** @type {any} */ (info), 'bus').legs[0].minutes).toBe(20);
  });
  it('the visual timetable draws the night trip forwards (it went back 1420 minutes)', () => {
    const g = { stops: [stop('A'), stop('B')], cols: [{ uid: 'u', dayCode: 'D', cells: night.cols[0].cells }] };
    const [line] = tripLines(/** @type {any} */ (g), ['20270104'], ['20270104'], [0, 1]);
    expect(line.stops.map((s) => s.m)).toEqual([1430, 1450]);
  });
  it('Analysis: -10 and 20', () => {
    const line = (/** @type {any} */ cols) => ({ mode: 'bus', submode: '', tableSets: [{ id: 0, name: 'T', operator: '' }], periods: [{ id: 0, setId: 0, calendarIds: ['c'] }],
      grids: { '0:0': { stops: [stop('A'), stop('B')], cols } } });
    const col = (/** @type {any} */ cells) => ({ dayCode: 'D', uid: '5f0c2e1a-1111-4aaa-8bbb-00000000000a', cells });
    const opts = { calendars: [{ id: 'c', name: 'c', ranges: /** @type {[string, string][]} */ ([['20260105', '20260105']]) }], quayInfo: new Map(), links: {}, vehicles: [] };
    const run = (/** @type {any} */ cells) => lineFacts('1', /** @type {any} */ (line([col(cells)])), /** @type {any} */ (opts))[0];
    expect(run(back.cols[0].cells)?.runMin).toBe(-10);
    expect(run(night.cols[0].cells)?.runMin).toBe(20);
  });
});
