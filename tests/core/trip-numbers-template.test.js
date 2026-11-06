// Trip-number templates per table set (backlog 83): the effective number, block numbering, ERN fields, the
// export and the checks.
import { describe, it, expect } from 'vitest';
import { effectiveTripNo, blockTripNo, typedTripNo, tripNoInput, readNumbering, numberingFields, tripNumberProblems } from '../../src/core/trip-numbers.js';
import { parseERN } from '../../src/core/ern/parse.js';
import { serializeERN } from '../../src/core/ern/serialize.js';
import { checkRouteFile } from '../../src/core/integrity/check.js';
import { checkForExport } from '../../src/core/export-check.js';
import { miniErn, gridOf, buildLine } from '../fixtures/mini-line.js';
import { registerCompanies } from '../fixtures/orgs.js';

const N = (/** @type {any} */ o = {}) => ({ prefix: '', real: 0, gen: 0, parity: '', uniqueSet: false, uniqueLine: false, ...o });
const OPTS = { delivery: { name: 'T', codespace: 'TST' }, orgs: [] };

describe('effective trip numbers', () => {
  it('without a template the number is as typed', () => {
    expect(effectiveTripNo('12', null)).toBe('12');
    expect(effectiveTripNo(' x7 ', N())).toBe('x7');
  });
  it('pads to the digits and adds the prefix', () => {
    expect(effectiveTripNo('123', N({ real: 4 }))).toBe('0123');
    expect(effectiveTripNo('123', N({ prefix: 'B', real: 3 }))).toBe('B123');
    expect(effectiveTripNo('B7', N({ prefix: 'B', real: 3 }))).toBe('B007');
  });
  it('adds the block digits to a real trip; the full number typed is accepted', () => {
    const n = N({ real: 1, gen: 3 });
    expect(effectiveTripNo('2', n)).toBe('2000');
    expect(effectiveTripNo('2000', n)).toBe('2000');
    expect(effectiveTripNo('2001', n)).toBe('2001'); // does not fit: kept, and the check flags it
  });
  it('odd with block digits starts at 1', () => {
    expect(effectiveTripNo('2', N({ real: 1, gen: 3, parity: 'odd' }))).toBe('2001');
  });
});

describe('a block\'s trip numbers', () => {
  it('counts on from the real trip', () => {
    const n = N({ real: 1, gen: 3 });
    expect([1, 2, 999].map((k) => blockTripNo('2', n, k))).toEqual(['2001', '2002', '2999']);
  });
  it('steps by two with even/odd', () => {
    expect([1, 2].map((k) => blockTripNo('2', N({ real: 1, gen: 3, parity: 'even' }), k))).toEqual(['2002', '2004']);
    expect([1, 2].map((k) => blockTripNo('2', N({ real: 1, gen: 3, parity: 'odd' }), k))).toEqual(['2003', '2005']);
  });
  it('wraps round when the range is full', () => {
    const n = N({ real: 1, gen: 1 });
    expect([1, 8, 9, 10, 11].map((k) => blockTripNo('1', n, k))).toEqual(['11', '18', '19', '10', '11']);
  });
  it('has none without a template, block digits or a number', () => {
    expect(blockTripNo('2', null, 1)).toBe('');
    expect(blockTripNo('2', N({ real: 1 }), 1)).toBe('');
    expect(blockTripNo('', N({ real: 1, gen: 3 }), 1)).toBe('');
    expect(blockTripNo('x', N({ real: 1, gen: 3 }), 1)).toBe('');
  });
});

describe('#TRA fields', () => {
  it('reads and writes the numbering; none writes nothing new', () => {
    const base = miniErn();
    expect(parseERN(base).tableSets[0].numbering).toBeNull();
    expect(serializeERN(parseERN(base), 'r', OPTS)).toContain('#TRA;Fram\r\n');
    const rs = parseERN(base.replace('#TRA;Fram', '#TRA;Fram;outbound;B;1;3;even;1;1'));
    expect(rs.tableSets[0].numbering).toEqual(N({ prefix: 'B', real: 1, gen: 3, parity: 'even', uniqueSet: true, uniqueLine: true }));
    const text = serializeERN(rs, 'r', OPTS);
    expect(text).toContain('#TRA;Fram;outbound;B;1;3;even;1;1\r\n');
    expect(checkRouteFile(text).status).toBe('ok');
  });
  it('writes the direction slot empty when only the numbering is set', () => {
    const rs = parseERN(miniErn().replace('#TRA;Fram', '#TRA;Fram;;;4'));
    expect(serializeERN(rs, 'r', OPTS)).toContain('#TRA;Fram;;;4\r\n');
    expect(numberingFields(readNumbering(['', '4']))).toEqual(['', '4', '', '', '', '']);
  });
});

/** A line with a numbering, trip numbers and a block on the first column. */
function line(numbering, tripNos = ['2', '3', ''], block = null) {
  const { rs, grid } = gridOf(miniErn());
  rs.tableSets[0].numbering = numbering;
  tripNos.forEach((t, i) => { grid.cols[i].tripNo = t; });
  if (block) grid.cols[0].block = block;
  return { rs, grid };
}

describe('the export', () => {
  it('writes the effective numbers, for real and generated trips', () => {
    const { rs } = line(N({ real: 1, gen: 3 }), ['2', '3', ''], { every: 30, span: 120 });
    const xml = buildLine(rs).line;
    for (const n of ['2000', '2001', '2002', '2003', '2004', '3000']) expect(xml).toContain(`<PrivateCode>${n}</PrivateCode>`);
    expect(xml.match(/<PrivateCode>/g)).toHaveLength(6);
  });
  it('writes the numbers as before without a numbering (generated ones have none)', () => {
    const { rs } = line(null, ['2', '3', ''], { every: 30, span: 120 });
    expect(buildLine(rs).line.match(/<PrivateCode>/g)).toHaveLength(2);
  });
});

describe('the checks', () => {
  it('flags a number that does not fit, the wrong parity and a block outgrowing its range', () => {
    expect(tripNumberProblems(line(N({ real: 2 }), ['123', '5', '']).rs).map((p) => [p.code, p.column])).toEqual([['tripno-overflow', 1]]);
    expect(tripNumberProblems(line(N({ real: 2, parity: 'even' }), ['12', '13', '']).rs).map((p) => [p.code, p.column])).toEqual([['tripno-parity', 2]]);
    expect(tripNumberProblems(line(N({ real: 1, gen: 1 }), ['1', '', ''], { every: 30, span: 600 }).rs).map((p) => p.code)).toContain('tripno-overflow');
  });
  it('flags duplicates only when asked, in the set or the line', () => {
    expect(tripNumberProblems(line(N({ real: 2 }), ['7', '07', '']).rs)).toEqual([]);
    const p = tripNumberProblems(line(N({ real: 2, uniqueSet: true }), ['7', '07', '']).rs);
    expect(p.map((x) => [x.code, x.column, x.detail])).toEqual([['tripno-duplicate', 2, '07']]);
  });
  it('shows a wrapped block as duplicates on the parent', () => {
    const p = tripNumberProblems(line(N({ real: 1, gen: 1, uniqueSet: true }), ['1', '', ''], { every: 30, span: 720 }).rs);
    expect(p.filter((x) => x.code === 'tripno-duplicate')).toHaveLength(1);
    expect(p.find((x) => x.code === 'tripno-duplicate')?.column).toBe(1);
  });
  it('reaches the export check: a duplicate is an error, the rest warnings', () => {
    const { rs } = line(N({ real: 2, uniqueSet: true }), ['7', '07', '']);
    const issues = checkForExport({ routes: [{ code: '50', rs, status: 'ok' }], orgs: [], register: registerCompanies(), orgMode: 'codespace', codespace: 'TST', brandings: [], calendars: [{ id: 'h1', name: 'Vår', ranges: [['20260101', '20260630']] }], orgsProblem: '', quayInfo: new Map() });
    const dup = issues.find((i) => i.code === 'tripno-duplicate');
    expect(dup?.level).toBe('error'); // enforced: blocks the export
    expect(dup?.where?.column).toBe(2);
  });
});

describe('review fixes', () => {
  it('the line-wide check does not depend on the order of the table sets', () => {
    const mk = (flagFirst) => {
      const { rs, grid } = line(N({ real: 3, uniqueLine: flagFirst }), ['101', '', '']);
      const second = { ...rs.tableSets[0], id: 99, numbering: N({ real: 3, uniqueLine: !flagFirst }) };
      rs.tableSets.push(second);
      rs.periods.push({ ...rs.periods[0], id: 98, setId: 99 });
      rs.grids['98:99'] = { ...grid, cols: [{ ...grid.cols[0], tripNo: '101' }] };
      return tripNumberProblems(rs);
    };
    expect(mk(true).map((p) => p.code)).toEqual(['tripno-duplicate']);
    expect(mk(false).map((p) => p.code)).toEqual(['tripno-duplicate']);
  });
});

describe('typing a trip number', () => {
  const n = N({ prefix: 'B', real: 2, gen: 2 });
  it('takes digits only, padded to the typed digits', () => {
    expect(tripNoInput('7', n)).toEqual({ value: '07' });
    expect(tripNoInput('12', n)).toEqual({ value: '12' });
  });
  it('rejects too large, zero and non-digits when there is a template', () => {
    expect(tripNoInput('101', n)).toEqual({ error: 'large' });
    expect(tripNoInput('00', n)).toEqual({ error: 'zero' });
    expect(tripNoInput('1a', n)).toEqual({ error: 'digits' });
  });
  it('is free text without a template; empty clears', () => {
    expect(tripNoInput(' x7 ', null)).toEqual({ value: 'x7' });
    expect(tripNoInput('', n)).toEqual({ value: '' });
  });
  it('shows what was typed (without prefix) when editing again', () => {
    expect(typedTripNo('B07', n)).toBe('07');
    expect(typedTripNo('07', n)).toBe('07');
    expect(typedTripNo('7', null)).toBe('7');
  });
});
