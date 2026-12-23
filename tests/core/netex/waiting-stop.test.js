// Export: what is set on the arrival row of a waiting stop, and some rules about which trips and patterns are written (review 78, backlog 153).
// None of the inputs of the byte-for-byte export test has a waiting stop with these fields set. Each test holds a fault in place that the
// older tests let through when it was put into the code on purpose.
import { describe, it, expect } from 'vitest';
import { parseERN } from '../../../src/core/ern/parse.js';
import { serializeERN } from '../../../src/core/ern/serialize.js';
import { isExportedTrip, tripVariants } from '../../../src/core/netex/journeys.js';
import { miniErn, gridOf, buildLine, U } from '../../fixtures/mini-line.js';

const opts = { delivery: { name: 'T', codespace: 'TST' }, orgs: [] };
const ser = (/** @type {any} */ rs) => serializeERN(rs, '1', opts);
const sjOf = (/** @type {string} */ x, /** @type {string} */ u) => { const s = x.slice(x.indexOf(`<ServiceJourney id="TST:ServiceJourney:${u}"`)); return s.slice(0, s.indexOf('</ServiceJourney>')); };
const jpOf = (/** @type {string} */ x, /** @type {string} */ u) => /<JourneyPatternRef ref="([^"]+)"/.exec(sjOf(x, u))?.[1];
/** The mini line with Beta as a waiting stop: arrival on row 1, departure on row 2 */
const dwell = () => {
  const { rs, grid } = gridOf(miniErn());
  grid.stops.splice(1, 0, { ...grid.stops[1], isDwellArr: true });
  for (const c of grid.cols) { const d = c.cells[1]; c.cells.splice(1, 0, { ...d }); c.cells[2] = { ...d, time: d.time.slice(0, 2) + '15' }; c.dests?.splice(1, 0, null); }
  return { rs, grid };
};

describe('what is set on the arrival time of a waiting stop is exported', () => {
  it('a date switched off on the arrival time of a waiting stop leaves the stop out that day', () => {
    const { grid } = dwell(); grid.cols[0].cells[1].dates = [{ from: '20260105', to: '20260105', on: false }];
    expect(tripVariants(grid, grid.cols[0], ['20260105', '20260106'])).toHaveLength(2);
  });
  it('an interchange set on the arrival time of a waiting stop is exported', () => {
    const { rs, grid } = dwell(); grid.cols[0].cells[1].interchange = { targetC: 1, dy: 0, dx: 1, guaranteed: true, wait: 0 };
    const via = parseERN(ser(rs)); // the shape the parser gives
    expect(buildLine(via).line).toContain('<ServiceJourneyInterchange ');
  });
  it('request stop on the arrival time of a waiting stop is exported', () => {
    const { rs, grid } = dwell(); grid.cols[0].cells[1].req = true;
    expect(buildLine(rs).line).toContain('<RequestStop>true');
  });
  it('booking on the arrival time of a waiting stop is exported', () => {
    const { rs, grid } = dwell(); grid.cols[0].cells[1].booking = { phone: '99', bookWhen: 'dayOfTravelOnly' };
    expect(buildLine(rs).line).toContain('<Phone>99</Phone>');
  });
  it('a note on the arrival time of a waiting stop is exported', () => {
    const { rs, grid } = dwell(); grid.cols[0].cells[1].note = 'Venter på ferja';
    const b = buildLine(rs); expect(b.shared + b.line).toContain('Venter på ferja');
  });
});

describe('which trips and patterns are written', () => {
  it('a trip with one stop is not exported', () => {
    const { grid } = gridOf(miniErn({ times: [['0700', '', '']] }));
    expect(isExportedTrip(grid, grid.cols[0])).toBe(false);
  });
  it('with no day that has every call, the variant with the most days is the main one', () => {
    const { grid } = gridOf(miniErn());
    grid.cols[0].cells[1].dates = [{ from: '20260105', to: '20260107', on: false }];
    grid.cols[0].cells[2].dates = [{ from: '20260108', to: '20260108', on: false }];
    const v = tripVariants(grid, grid.cols[0], ['20260105', '20260106', '20260107', '20260108']);
    expect(v.find((x) => x.main).days).toHaveLength(3);
  });
  it('the same stops outbound and inbound are two journey patterns', () => {
    const one = miniErn().replace('#TRA;Fram', '#TRA;Fram;outbound'), at = one.indexOf('#TRA;');
    const rs = parseERN(one + one.slice(at).replace('#TRA;Fram;outbound', '#TRA;Tilbake;inbound').replace(/8bbb/g, '9bbb'));
    const x = buildLine(rs).line;
    expect(jpOf(x, U[0])).toBeTruthy(); expect(jpOf(x, U[0].replace('8bbb', '9bbb'))).toBeTruthy();
    expect(jpOf(x, U[0])).not.toBe(jpOf(x, U[0].replace('8bbb', '9bbb')));
  });
  it('the Route has the last stop of every pattern', () => {
    const { rs } = gridOf(miniErn({ times: [['0700', '0710', ''], ['0800', '', '0820']] }));
    const x = buildLine(rs).line; const r = x.slice(x.indexOf('<Route '), x.indexOf('</Route>'));
    expect(r.match(/<PointOnRoute /g)).toHaveLength(3);
  });
  it('a stop only a one-stop trip calls at is not in the shared file', () => {
    const { rs } = gridOf(miniErn({ times: [['0700', '0710', ''], ['', '', '0820']] }));
    const b = buildLine(rs); expect(b.shared + b.line).not.toContain('NSR:Quay:3');
  });

  it('the dated trips of a line that is not public are restricted', () => {
    const { rs } = gridOf(miniErn()); rs.isPublic = false; rs.dsj = true;
    const all = buildLine(rs).line.match(/<DatedServiceJourney [^>]*>/g) ?? [];
    expect(all.length).toBeGreaterThan(0);
    expect(all.every((s) => s.includes('publication="restricted"'))).toBe(true);
  });
});
