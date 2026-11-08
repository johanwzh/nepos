// A table set's own submode and operator: #TRA fields 8 and 9 (optional; empty = the line's). Read, written back,
// kept by the integrity round trip, and written only when set.
import { describe, it, expect } from 'vitest';
import { parseERN } from '../../../src/core/ern/parse.js';
import { serializeERN } from '../../../src/core/ern/serialize.js';
import { checkRouteFile } from '../../../src/core/integrity/check.js';
import { findLostRecords } from '../../../src/core/integrity/roundtrip.js';

const OPTS = { delivery: { name: 'T', codespace: 'TST' }, orgs: [] };
const OP = 'NOG:Operator:ccccccccc3';

/** A line with a table set `tra` (the whole #TRA record) and one trip. @param {string} tra */
const file = (tra) => [
  '#LEV;T;TST', '#RUT;-1;1;Linje;;1;', '#SEK;NOG:Authority:aaaaaaaaaa1;F;1;0;0;0', '#SEK;NOG:Operator:bbbbbbbbbb2;B;0;1;0;0', '#TRM;bus;localBus', '#DST;1;B;',
  tra, '#UID;5f0c2e1a-1111-4aaa-8bbb-0000000000a1', '#PER;;;;;;', '#KAL;h1', '#TAB;0;;;;', '#TUR;0;D;0;0;0;0', '#UID;5f0c2e1a-1111-4aaa-8bbb-0000000000b1',
  '#TRL;0;NSR:Quay:1;A;0;-1;-1;-1;0;-1', '#TRC;0;0700;0;0;0;0;0', '#TRL;1;NSR:Quay:2;B;0;-1;-1;-1;0;-1', '#TRC;0;0710;0;0;0;0;0', '#DSK;0;0;;1',
].join('\r\n') + '\r\n';

describe("a table set's own submode and operator (#TRA fields 8 and 9)", () => {
  it('reads both fields', () => {
    const set = parseERN(file(`#TRA;Skole;;;;;;;;schoolBus;${OP}`)).tableSets[0];
    expect(set.submode).toBe('schoolBus');
    expect(set.operator).toBe(OP);
  });

  it('has neither when the fields are missing or empty, and writes nothing new for such a set', () => {
    for (const tra of ['#TRA;Fram', '#TRA;Fram;;;;;;;;;']) {
      const rs = parseERN(file(tra));
      expect(rs.tableSets[0].submode).toBe('');
      expect(rs.tableSets[0].operator).toBe('');
      expect(serializeERN(rs, 'r', OPTS)).toContain('#TRA;Fram\r\n');
    }
  });

  it('trims what it reads', () => {
    const set = parseERN(file(`#TRA;Skole;;;;;;;; schoolBus ; ${OP} `)).tableSets[0];
    expect(set.submode).toBe('schoolBus');
    expect(set.operator).toBe(OP);
  });

  it('writes the fields back after the (empty) direction and trip-number fields', () => {
    const both = serializeERN(parseERN(file(`#TRA;Skole;;;;;;;;schoolBus;${OP}`)), 'r', OPTS);
    expect(both).toContain(`#TRA;Skole;;;;;;;;schoolBus;${OP}\r\n`);
    expect(serializeERN(parseERN(file('#TRA;Skole;;;;;;;;schoolBus')), 'r', OPTS)).toContain('#TRA;Skole;;;;;;;;schoolBus\r\n');
    expect(serializeERN(parseERN(file(`#TRA;Skole;;;;;;;;;${OP}`)), 'r', OPTS)).toContain(`#TRA;Skole;;;;;;;;;${OP}\r\n`);
  });

  it('sits beside the direction and the trip-number template without disturbing them', () => {
    const rs = parseERN(file(`#TRA;Skole;inbound;B;1;3;even;1;1;schoolBus;${OP}`));
    const set = rs.tableSets[0];
    expect(set.direction).toBe('inbound');
    expect(set.numbering).toMatchObject({ prefix: 'B', real: 1, gen: 3, parity: 'even', uniqueSet: true, uniqueLine: true });
    expect([set.submode, set.operator]).toEqual(['schoolBus', OP]);
    expect(serializeERN(rs, 'r', OPTS)).toContain(`#TRA;Skole;inbound;B;1;3;even;1;1;schoolBus;${OP}\r\n`);
  });

  it('a file with the fields round-trips: no record lost, the file check says ok', () => {
    const original = file(`#TRA;Skole;;;;;;;;schoolBus;${OP}`);
    expect(findLostRecords(original)).toEqual([]);
    expect(checkRouteFile(original).status).toBe('ok');
    expect(checkRouteFile(serializeERN(parseERN(original), '1', OPTS)).status).toBe('ok');
  });

  it('a new value survives a save and a second read', () => {
    const rs = parseERN(file('#TRA;Skole'));
    rs.tableSets[0].submode = 'schoolBus';
    rs.tableSets[0].operator = OP;
    const back = parseERN(serializeERN(rs, 'r', OPTS)).tableSets[0];
    expect([back.submode, back.operator]).toEqual(['schoolBus', OP]);
  });
});
