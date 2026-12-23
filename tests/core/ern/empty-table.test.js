// A table with no trips can still hold a line note and the trip-number, label and vehicle rows, and be saved (review 38b, backlog 153).
// Before, the integrity check called the note and the rows "out of order" (no trip before them) and the save was refused.
import { describe, it, expect } from 'vitest';
import { parseERN } from '../../../src/core/ern/parse.js';
import { serializeERN } from '../../../src/core/ern/serialize.js';
import { checkRouteFile } from '../../../src/core/integrity/check.js';
import { miniErn } from '../../fixtures/mini-line.js';

const at = { delivery: { name: 'T', codespace: 'TST' } };
/** The line with every trip taken out, written and read back. @param {string[]} extra */
const emptied = (extra) => {
  const rs = parseERN(miniErn({ extra }));
  const g = /** @type {any} */ (Object.values(rs.grids)[0]); g.cols = [];
  const text = serializeERN(rs, '1', at);
  return { text, back: parseERN(text), grid: /** @type {any} */ (Object.values(parseERN(text).grids)[0]) };
};

describe('a table with every trip deleted', () => {
  it('keeps the line note and is not called damaged', () => {
    const { text, back } = emptied(['#FOT;-1;-1;En merknad;nob']);
    expect(checkRouteFile(text).status).not.toBe('damaged');
    expect(back.kom).toBe('En merknad');
  });
  it.each([
    ['the trip-number row', '#TTL;-1;0;;10;Turnummer;0', 'tripRow'],
    ['the label row', '#TTL;-1;0;;10;Etikett;1', 'labelRow'],
    ['the vehicle row', '#TTL;-1;0;;10;Kjøretøy;2', 'vehicleRow'],
  ])('keeps %s and is not called damaged', (_name, rec, flag) => {
    const { text, grid } = emptied([rec]);
    expect(checkRouteFile(text).status).not.toBe('damaged');
    expect(grid[flag]).toBe(true);
  });
  it('still keeps the stops', () => {
    const { grid } = emptied(['#FOT;-1;-1;En merknad;nob']);
    expect(grid.stops).toHaveLength(3);
  });
  it('a trip-number cell without a trip is still out of order', () => {
    const text = miniErn().replace('#TAB;0;;;;', '#TAB;0;;;;\r\n#TTC;0;;10;101;128');
    expect(checkRouteFile(text).status).toBe('damaged');
  });
  it('a note after the first trip is as before', () => {
    expect(checkRouteFile(miniErn({ extra: ['#FOT;-1;-1;En merknad;nob'] })).status).not.toBe('damaged');
  });
});
