import { describe, it, expect } from 'vitest';
import { calendarState } from '../../src/core/calendars.js';

const cal = (/** @type {[string, string][]} */ ranges) => ({ id: 'c', name: 'C', ranges });

describe('calendarState', () => {
  const today = '20260615';
  it('is expired when the last valid day is before today', () => {
    expect(calendarState(cal([['20260101', '20260614']]), today)).toBe('expired');
  });
  it('is future when the first valid day is after today', () => {
    expect(calendarState(cal([['20260616', '20261231']]), today)).toBe('future');
  });
  it('is current when today is inside the span (gaps between ranges count as inside)', () => {
    expect(calendarState(cal([['20260101', '20260630']]), today)).toBe('current');
    expect(calendarState(cal([['20260101', '20260301'], ['20260901', '20261231']]), today)).toBe('current');
  });
  it('is current on the first and last day', () => {
    expect(calendarState(cal([['20260615', '20260620']]), today)).toBe('current');
    expect(calendarState(cal([['20260601', '20260615']]), today)).toBe('current');
  });
  it('one day that is today is current', () => {
    expect(calendarState(cal([['20260615', '20260615']]), today)).toBe('current');
  });
  it('a calendar without days is expired', () => {
    expect(calendarState(cal([]), today)).toBe('expired');
    expect(calendarState(cal([['bad', 'worse']]), today)).toBe('expired');
  });
});
