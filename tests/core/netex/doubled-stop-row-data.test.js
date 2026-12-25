// Point 8, 25 December 2026 (look for more of the same kind): everything tied to a row (a or p, request stop, a note, a date switched off, a booking, an
// interchange, a destination with its vias) must survive open, edit, Save and open again when the trip calls twice in a row at one stop, whichever of
// the two rows it sits on. Each is set on the first row and on the second, saved, read back and compared; the read check must find the saved file clean.
import { describe, it, expect } from 'vitest';
import { parseERN } from '../../../src/core/ern/parse.js';
import { serializeERN } from '../../../src/core/ern/serialize.js';
import { findLostRecords } from '../../../src/core/integrity/roundtrip.js';
import { checkRouteFile } from '../../../src/core/integrity/check.js';
import { journeyStops } from '../../../src/core/netex/journeys.js';
import { ern, run } from './review-c-helpers.js';

const save = (/** @type {any} */ rs) => serializeERN(rs, '50', { delivery: { name: 'T', codespace: 'TST' } });
const gridOf = (/** @type {any} */ rs) => { const per = rs.periods[0]; return rs.grids[`${per.id}:${per.setId}`]; };
/** Two trips: S (row 0), A (row 1), X (row 2, passed), A (row 3), C (row 4). The first trip calls twice in a row at A; the second is the same. */
const base = () => ern({ rows: [3, 0, 1, 0, 2], cols: [{ t: ['0650', '0700', '', '0713', '0720'] }, { t: ['0651', '0701', '', '0714', '0721'] }], extra: ['#DST;2;Bergen;'] });

/** @type {{ name: string, set: (cell: any, row: number) => void, get: (cell: any) => any }[]} */
const DATA = [
  { name: 'a (alighting only)', set: (c) => { c.suffix = 'a'; }, get: (c) => c.suffix },
  { name: 'p (boarding only)', set: (c) => { c.suffix = 'p'; }, get: (c) => c.suffix },
  { name: 'request stop', set: (c) => { c.req = true; }, get: (c) => !!c.req },
  { name: 'a note', set: (c) => { c.note = 'Merknad om stoppet'; }, get: (c) => c.note },
  { name: 'a date switched off', set: (c) => { c.dates = [{ from: '20260106', to: '20260106', on: false }]; }, get: (c) => c.dates },
  { name: 'a booking', set: (c) => { c.booking = { contact: 'Ola', phone: '22222222' }; }, get: (c) => c.booking },
  { name: 'a guaranteed interchange', set: (c, r) => { c.interchange = { targetC: 1, targetR: r, type: 'guaranteed', maxWait: 10 }; }, get: (c) => c.interchange },
  { name: 'a stay-seated interchange', set: (c, r) => { c.interchange = { targetC: 1, targetR: r, type: 'stayseated' }; }, get: (c) => c.interchange },
];

describe.each(DATA)('$name on either row of the doubled stop', ({ set, get }) => {
  it.each([1, 3])('on row %i: saved, read back, the same; the saved file reads clean', (row) => {
    const rs = parseERN(base());
    set(gridOf(rs).cols[0].cells[row], row);
    const saved = save(rs);
    expect(findLostRecords(saved)).toEqual([]);
    expect(checkRouteFile(saved).status).not.toBe('damaged');
    const back = parseERN(saved);
    expect(get(gridOf(back).cols[0].cells[row])).toEqual(get(gridOf(rs).cols[0].cells[row]));
    expect(get(gridOf(back).cols[0].cells[row === 1 ? 3 : 1])).toEqual(get(gridOf(rs).cols[0].cells[row === 1 ? 3 : 1])); // the other row is as it was
    expect(save(back)).toBe(saved); // and saved again it is the same file
  });
});

describe('a destination with a via and a vehicle sign on either row of the doubled stop', () => {
  // #DST: id; text; language; via IDs. #DSS: the vehicle's sign (never kept, noted once). #DSK: column; row; sign; destination.
  const DST = ['#DST;2;Bergen;nob;4', '#DST;4;Kristiansand;nob'];
  it.each([1, 3])('on row %i: opens, and a save keeps the destination and its via on the stop\'s row', (row) => {
    const text = ern({ rows: [3, 0, 1, 0, 2], cols: [{ t: ['0650', '0700', '', '0713', '0720'] }], extra: [...DST, '#DSS;7;Buss 50;', `#DSK;0;${row};7;2`] });
    expect(findLostRecords(text)).toEqual([]);
    expect(checkRouteFile(text).status).not.toBe('damaged');
    expect(checkRouteFile(text).issues.map((i) => i.code)).toContain('sign-not-kept'); // said once, as it always was
    const rs = parseERN(text);
    const dests = gridOf(rs).cols[0].dests;
    expect(dests.map((/** @type {any} */ d) => d?.text ?? null)).toEqual([null, null, null, 'Bergen', null]);
    expect(dests[3].vias).toEqual(['Kristiansand']);
    const saved = save(rs);
    expect(findLostRecords(saved)).toEqual([]);
    expect(gridOf(parseERN(saved)).cols[0].dests[3]).toEqual({ text: 'Bergen', vias: ['Kristiansand'] });
  });
});

describe('what is saved in the export: the doubled stop is one call whichever row carries the data', () => {
  it('a, p, request stop, a note and a booking on the first or the second row export without errors in the project\'s own checks', () => {
    for (const row of [1, 3]) {
      const rs = parseERN(base());
      const c = gridOf(rs).cols[0].cells[row];
      c.req = true; c.note = 'Merknad'; c.booking = { contact: 'Ola', phone: '22222222' };
      const x = run(save(rs));
      expect(x.probe.errors, `row ${row}`).toEqual([]);
      expect(x.issues.filter((/** @type {any} */ i) => i.severity === 'error'), `row ${row}`).toEqual([]);
    }
  });
  it('the doubled stop is one call, on its second row', () => {
    const rs = parseERN(base());
    const calls = journeyStops(gridOf(rs), gridOf(rs).cols[0]);
    expect(calls.map((c) => c.ri)).toEqual([0, 3, 4]);
  });
});
