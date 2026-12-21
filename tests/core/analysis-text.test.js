// Analyse's Tekst export (spec 2026-10-31): the receipt as plain text with aligned columns, for an e-mail.
import { describe, it, expect } from 'vitest';
import { receiptText } from '../../src/core/analysis/text.js';
import { receipt } from '../../src/core/analysis/receipt.js';

/** @param {Partial<import('../../src/core/analysis/facts.js').TripFact>} o @returns {import('../../src/core/analysis/facts.js').TripFact} */
const fact = (o = {}) => ({ line: 'L1', mode: 'bus', profile: 'bus', days: ['20260105', '20260106'], start: 420, end: 450, runMin: 30,
  calls: [], legs: [{ key: 'A|B|bus', km: 12 }], km: 12, stopPlaces: ['A', 'B'], fuel: 'diesel', seats: 50, lowFloor: false, booked: false, co2: { g: null, gPerKm: null, factor: '', missing: 'factor' }, ...o });
const labels = { t: (/** @type {string} */ k) => k, mode: (/** @type {string} */ m) => m || 'Ukjent', fuel: (/** @type {string} */ f) => f || 'Ukjent', profile: (/** @type {string} */ p) => p || 'Ukjent' };

describe('receiptText', () => {
  it('aligns numbers right in fixed columns and writes Ukjent rows like any other', () => {
    const r = receipt([fact(), fact({ line: 'L2', mode: '', profile: null, days: Array.from({ length: 1200 }, () => '20260105'), km: null, legs: [{ key: 'X|Y|none', km: null }] })], { period: null, today: '20250101' });
    const text = receiptText(r, { title: 'Hele prosjektet', periodText: '5.–6. jan. 2026', labels, children: [{ name: 'Vy Buss AS', departures: 2, km: 24, hours: 1 }] });
    const lines = text.split('\n');
    expect(lines[0]).toBe('Hele prosjektet');
    expect(lines[1]).toBe('5.–6. jan. 2026');
    const head = lines.findIndex((l) => l.startsWith('anScopeHead'));
    expect(head).toBeGreaterThan(1);
    const bus = /** @type {string} */ (lines.find((l) => l.startsWith('bus ')));
    const unk = /** @type {string} */ (lines.find((l) => l.startsWith('Ukjent ')));
    const sum = /** @type {string} */ (lines.slice(head).find((l) => l.startsWith('anSum')));
    // Columns line up: every row of the table has the same width, numbers flush right with thousands spaced
    expect(bus.length).toBe(unk.length);
    expect(sum.length).toBe(bus.length);
    expect(unk.trimEnd().endsWith('2')).toBe(true);
    expect(sum).toContain('1 202');
    expect(text).toContain('Vy Buss AS');
    expect(text.endsWith('\n')).toBe(true);
    // Tilgjengelighet is its own block, after Per drivstoff
    const access = lines.findIndex((l) => l === 'anAccessHead');
    expect(access).toBeGreaterThan(lines.findIndex((l) => l === 'anFuelHead'));
    expect(lines.slice(access + 2, access + 4).map((l) => l.split(/\s{2,}/)[0])).toEqual(['anLowFloor', 'anBooking']);
  });
});

describe('receiptText with the CO₂ block (backlog 110)', () => {
  const days = (/** @type {number} */ n) => Array.from({ length: n }, (_, i) => `202601${String(i + 1).padStart(2, '0')}`);
  const no = (/** @type {import('../../src/core/analysis/emissions.js').Co2Reason} */ missing) => ({ g: null, gPerKm: null, factor: '', missing });
  // 31 days of a 100 km trip at 1000 g/km: 3 100 kg = 3,1 t; 2 departures without seats, 1 without a vehicle
  const r = receipt([fact({ days: days(31), km: 100, co2: { g: 100000, gPerKm: 1000, factor: 'bus|diesel|standard', missing: null } }),
    fact({ line: 'L2', days: days(2), co2: no('seats') }), fact({ line: 'L3', days: days(1), co2: no('vehicle') })], { period: null, today: '20250101' });
  const L = { ...labels, co2Row: (/** @type {{ factor: string }} */ row) => `row ${row.factor}` };
  const children = [{ name: 'Vy', departures: 34, km: 3100, hours: 17, kg: 3100 }];
  const text = (/** @type {boolean | undefined} */ co2) => receiptText(r, { title: 'T', periodText: 'P', labels: L, children, co2 });
  const lines = (/** @type {string} */ s) => s.split('\n');
  const cells = (/** @type {string} */ l) => l.trim().split(/\s{2,}/);

  it('with the flag: a block after Per fuel with the rows, the sum, the reasons, the legend and the source', () => {
    const l = lines(text(true));
    const head = l.indexOf('anCo2Head (anCo2Note)');
    expect(head).toBeGreaterThan(l.indexOf('anFuelHead'));
    expect(head).toBeLessThan(l.indexOf('anAccessHead'));
    const block = l.slice(head, l.indexOf('anAccessHead'));
    expect(cells(block[1])).toEqual(['anKm', 'anCo2GPerKm', 'anCo2Tonnes']);
    expect(cells(block[2])).toEqual(['row bus|diesel|standard', '3 100', '1 000', '3,1']);
    expect(cells(block[3])).toEqual(['anCo2Calculated', '3 100', '3,1']);
    const rest = block.join('\n');
    expect(rest).toMatch(/anCo2NotCalc +anDepartures/);
    expect(rest).toMatch(/ {2}anCo2Why_seats +2\n/);
    expect(rest).toMatch(/ {2}anCo2Why_vehicle +1\n/);
    expect(block.indexOf('anCo2Legend')).toBeGreaterThan(block.findIndex((x) => x.includes('anCo2Why_vehicle')));
    expect(block[block.indexOf('anCo2Legend') + 1]).toBe('anCo2Source');
  });

  it('the other sources the page names are one more line after the source line', () => {
    const l = lines(receiptText(r, { title: 'T', periodText: 'P', labels: L, co2: true, co2Sources: 'Andre kilder: Studie (2023)' }));
    const at = l.indexOf('anCo2Source');
    expect(l[at + 1]).toBe('Andre kilder: Studie (2023)');
  });

  it('the children table gets a t CO₂ column with the flag, tonnes with one decimal', () => {
    const l = lines(text(true));
    const head = l.findIndex((x) => x.startsWith('anChildrenHead'));
    expect(cells(l[head + 1])).toEqual(['anDepartures', 'anKm', 'anHours', 'anCo2Tonnes']);
    expect(cells(l[head + 2])).toEqual(['Vy', '34', '3 100', '17', '3,1']);
  });

  it('without the flag, or with nothing to calculate or leave out, the text is today\'s: no block, no column', () => {
    expect(text(false)).not.toContain('anCo2');
    expect(text(undefined)).not.toContain('anCo2');
    expect(text(false)).toBe(text(undefined));
    const none = receipt([], { period: null, today: '20250101' });
    expect(receiptText(none, { title: 'T', periodText: 'P', labels: L, co2: true })).not.toContain('anCo2');
  });
});
