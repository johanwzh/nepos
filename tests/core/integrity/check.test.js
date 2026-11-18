import { describe, it, expect } from 'vitest';
import { sample } from '../../fixtures/sample-project.js';
import { parseERN } from '../../../src/core/ern/parse.js';
import { serializeERN } from '../../../src/core/ern/serialize.js';
import { checkRouteFile, summarizeIntegrity } from '../../../src/core/integrity/check.js';

const nepos2 = serializeERN(parseERN(sample.routes[0].text), '10', { delivery: sample.delivery, orgs: sample.orgs });
const codes = (text) => checkRouteFile(text).issues.map((i) => i.code);

describe('checkRouteFile', () => {
  it('passes a file written by Nepos 2', () => {
    expect(checkRouteFile(nepos2)).toEqual({ status: 'ok', issues: [] });
  });

  it('marks a 1.x file as outdated: personal data in #LEV and the vehicle field', () => {
    const result = checkRouteFile(sample.routes[0].text);
    expect(result.status).toBe('outdated');
    expect(result.issues[0]).toEqual({ code: 'personal-data-in-lev', severity: 'outdated', line: 1 });
    expect(codes(sample.routes[0].text)).toContain('vehicle-field');
  });

  it('marks a file without #LEV as outdated', () => {
    expect(codes(nepos2.replace(/^#LEV[^\r\n]*\r\n/, ''))).toEqual(['missing-lev']);
  });

  it('marks records Nepos would drop on save as damaged, with their line', () => {
    const text = nepos2.replace('#TRA;Bergen - Florø\r\n', '#TRA;Bergen - Florø\r\n#KOS;4;Byttes i Florø;0\r\n');
    const result = checkRouteFile(text);
    expect(result.status).toBe('damaged');
    expect(result.issues).toContainEqual({ code: 'unsupported-record', severity: 'damaged', line: 9, detail: '#KOS' });
  });

  it('marks a second #KOM as damaged (only the first is kept)', () => {
    expect(codes(nepos2.replace('#TAB;', '#KOM;Første\r\n#KOM;Andre\r\n#TAB;'))).toContain('extra-comment');
  });

  it('marks fields Nepos would drop as damaged', () => {
    expect(codes(nepos2.replace('#RUT;-1;10;Bergen - Florø;;6;', '#RUT;-1;10;Bergen - Florø;Kystruta;6;'))).toContain('unsupported-field');
    expect(codes(nepos2.replace('#TRC;0;0800;0;0;0;0;0', '#TRC;0;0800;0;2;0;0;0'))).toContain('unsupported-field');
  });

  it('marks invalid day codes, times and dates as damaged', () => {
    expect(codes(nepos2.replace('#TUR;1;DX67;', '#TUR;1;XX;'))).toContain('invalid-day-code');
    expect(codes(nepos2.replace('#TRC;0;0800;', '#TRC;0;0860;'))).toContain('invalid-time');
    // #PER dates are not used any more (structure spec §4); exception dates still are
    expect(codes(nepos2.replace('20260706', '20260732'))).toContain('invalid-date');
  });

  it('marks records in the wrong place as damaged', () => {
    const tabFirst = nepos2.replace('#PER;;;;;;', '#TAB;0;;;;\r\n#PER;;;;;;');
    expect(checkRouteFile(tabFirst).issues).toContainEqual({ code: 'out-of-order', severity: 'damaged', line: 10, detail: '#TAB' });
  });

  it('accepts #INS and marks a misplaced or invalid one as damaged', () => {
    const ins = '#INS;0;-1;20270518;20270519\r\n';
    expect(checkRouteFile(nepos2.replace('#FOT;2;-1;', ins + '#FOT;2;-1;')).status).toBe('ok');
    expect(codes(nepos2.replace('#PER;;;;;;', ins + '#PER;;;;;;'))).toContain('out-of-order');
    expect(codes(nepos2.replace('#FOT;2;-1;', '#INS;0;-1;20270532;20270533\r\n#FOT;2;-1;'))).toContain('invalid-date');
  });

  it('marks lines that are not records as damaged', () => {
    expect(codes(nepos2.replace('#TRA;Bergen - Florø', 'hello'))).toContain('unreadable-line');
  });

  it('marks a file with no #RUT as damaged', () => {
    expect(codes('#LEV;X;ABC\r\n')).toEqual(['missing-route-record']);
  });

  it('marks a file with old Mac line endings (CR only) as damaged', () => {
    expect(checkRouteFile(nepos2.replace(/\r\n/g, '\r')).status).toBe('damaged');
  });

  it('notes a route without periods but does not block it', () => {
    expect(checkRouteFile('#LEV;X;ABC\r\n#RUT;-1;30;Ny rute;;1;\r\n')).toEqual({
      status: 'ok',
      issues: [{ code: 'no-periods', severity: 'note' }],
    });
  });

  it('accepts LF-only line endings', () => {
    expect(checkRouteFile(nepos2.replace(/\r\n/g, '\n')).status).toBe('ok');
  });
});

describe('summarizeIntegrity', () => {
  it('counts each status', () => {
    expect(summarizeIntegrity([{ status: 'ok' }, { status: 'ok' }, { status: 'outdated' }, { status: 'damaged' }]))
      .toEqual({ ok: 2, outdated: 1, damaged: 1 });
  });
});

describe('destination records', () => {
  /** nepos2 with destinations on the first column (start and a change). */
  const withDests = () => {
    const rs = parseERN(nepos2);
    const grid = /** @type {any} */ (Object.values(rs.grids)[0]);
    grid.cols[0].dest = { text: 'Florø', vias: ['Førde'] };
    grid.cols[0].dests[1] = { text: 'Florø', vias: [] };
    return serializeERN(rs, '10', { delivery: sample.delivery, orgs: sample.orgs });
  };

  it('passes destinations written by Nepos', () => {
    const text = withDests();
    expect(text).toContain('#DSK');
    expect(checkRouteFile(text)).toEqual({ status: 'ok', issues: [] });
  });

  it('notes signs and other languages that Nepos does not keep, without calling the file damaged', () => {
    const text = withDests().replace('#DST;1;', '#DSS;1;FLORØ;;\r\n#DST;1;Floro;eng\r\n#DST;1;');
    const result = checkRouteFile(text);
    expect(result.status).toBe('ok');
    expect(result.issues.map((i) => [i.code, i.severity])).toEqual([['sign-not-kept', 'note'], ['destination-language-not-kept', 'note']]);
  });

  it('does not count other destination IDs as lost', () => {
    const text = withDests().replace(/#DST;1;/g, '#DST;71;').replace(/(#DST;\d+;[^;\r\n]*;;)1\b/g, '$171').replace(/(#DSK;\d+;\d+;;)1\b/g, '$171');
    expect(text).toContain('#DST;71;');
    expect(checkRouteFile(text).status).toBe('ok');
  });
});

describe('destination via loop (review)', () => {
  it('is a note, not damage: saving repairs it', () => {
    const rs = parseERN(nepos2);
    /** @type {any} */ (Object.values(rs.grids)[0]).cols[0].dest = { text: 'Florø', vias: ['Førde'] };
    const text = serializeERN(rs, '10', { delivery: sample.delivery, orgs: sample.orgs }).replace(/#DST;1;([^;\r\n]*);/, '#DST;1;$1;;9\r\n#DST;9;X;;1');
    const r = checkRouteFile(text);
    expect(r.issues).toContainEqual(expect.objectContaining({ code: 'destination-via-loop', severity: 'note' }));
    expect(r.issues.filter((i) => i.severity === 'damaged')).toEqual([]);
  });
});

describe('a destination on a waiting stop\'s arrival row (user 2026-10-18)', () => {
  // Rows A, B (arrival), B (departure), C; the change written on B's arrival row, as older Nepos did
  const file = [
    '#LEV;T;TST', '#RUT;-1;1;Linje;;6;', '#SEK;-1;;0;0;0;0', '#DST;1;C;', '#DST;2;X;', '#TRA;Fram', '#UID;5f0c2e1a-1111-4aaa-8bbb-0000000000a1', '#PER;;;;;;', '#TAB;0;;;;',
    '#TUR;0;D;0;0;0;0', '#UID;5f0c2e1a-1111-4aaa-8bbb-0000000000b1',
    '#TRL;0;NSR:Quay:1;A;0;-1;-1;-1;0;-1', '#TRC;0;0700;0;0;0;0;0', '#TRL;1;NSR:Quay:2;B;0;-1;-1;-1;0;-1', '#TRC;0;0710;0;0;0;0;0',
    '#TRL;2;NSR:Quay:2;B;0;-1;-1;-1;0;-1', '#TRC;0;0715;0;0;0;0;0', '#TRL;3;NSR:Quay:3;C;0;-1;-1;-1;0;-1', '#TRC;0;0720;0;0;0;0;0',
    '#DSK;0;0;;2', '#DSK;0;1;;1',
  ].join('\r\n') + '\r\n';

  it('is an update (moved to the departure row), not damage', () => {
    const r = checkRouteFile(file);
    expect(r.status).toBe('outdated');
    expect(r.issues.map((i) => i.code)).toContain('dest-on-arrival-row');
  });

  it('is fine once saved', () => {
    expect(checkRouteFile(serializeERN(parseERN(file), '1', { delivery: { name: 'T', codespace: 'TST' }, orgs: [] })).status).toBe('ok');
  });
});
