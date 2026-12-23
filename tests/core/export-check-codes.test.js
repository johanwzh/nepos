// The list of check codes is complete (review 69, G-13): every code the check's source can give is in CHECK_CODES, and each
// has a text 'chk:<code>' in both languages. The earlier test only went through the list, so a code missing from the list
// and from the texts passed.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { CHECK_CODES } from '../../src/core/export-check.js';
import { STRINGS } from '../../src/i18n/strings.js';

const read = (/** @type {string} */ f) => readFileSync(new URL(`../../src/core/${f}`, import.meta.url), 'utf8');
const check = read('export-check.js'), booking = read('booking.js');
const emitted = new Set([
  ...[...check.matchAll(/\b(?:add|addIssue|once)\('(?:error|warning)',\s*'([a-z0-9-]+)'/g)].map((m) => m[1]),
  ...[...booking.matchAll(/out\.push\('(booking-[a-z-]+)'\)/g)].map((m) => m[1]),
]);

describe('CHECK_CODES holds every code the check can give', () => {
  it('finds the codes in the source (so the test itself is not empty)', () => {
    expect(emitted.size).toBeGreaterThan(60);
    for (const c of ['trip-duplicate', 'booking-no-contact', 'block-empty', 'stop-no-use', 'booking-latest']) expect(emitted.has(c), c).toBe(true);
  });
  it('every emitted code is in the list', () => {
    expect([...emitted].filter((c) => !CHECK_CODES.includes(c))).toEqual([]);
  });
  it('and has a text in both languages', () => {
    for (const lang of /** @type {const} */ (['en', 'no'])) {
      const S = /** @type {Record<string, any>} */ (STRINGS[lang]);
      expect([...emitted].filter((c) => S[`chk:${c}`] === undefined)).toEqual([]);
    }
  });
  it('the list has no code twice', () => {
    expect(CHECK_CODES.filter((c, i) => CHECK_CODES.indexOf(c) !== i)).toEqual([]);
  });
});
