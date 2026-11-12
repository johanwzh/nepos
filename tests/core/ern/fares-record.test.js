// #TAK: a table set's fare products (backlog 125) round-trip through the ERN text, are checked, and follow a duplicated set.
import { describe, it, expect } from 'vitest';
import { parseERN } from '../../../src/core/ern/parse.js';
import { serializeERN } from '../../../src/core/ern/serialize.js';
import { checkRouteFile } from '../../../src/core/integrity/check.js';
import { findLostRecords } from '../../../src/core/integrity/roundtrip.js';
import { duplicateTableSet } from '../../../src/ui/route-state.js';
import { miniErn } from '../../fixtures/mini-line.js';

const ctx = { delivery: { name: 'Test', codespace: 'TST' }, orgs: [] };
const withTak = (/** @type {string[]} */ ids) => miniErn().replace('#TRA;Fram\r\n', `#TRA;Fram\r\n#UID;5f0c2e1a-1111-4aaa-8bbb-0000000000aa\r\n${ids.map((i) => `#TAK;${i}\r\n`).join('')}`);
const save = (/** @type {any} */ rs) => serializeERN(rs, '1', /** @type {any} */ (ctx));

describe('#TAK (backlog 125)', () => {
  it('parses and writes the fare products on the right table set, after #UID', () => {
    const rs = parseERN(withTak(['f1', 'f2']));
    expect(rs.tableSets[0].fareIds).toEqual(['f1', 'f2']);
    const out = save(rs);
    expect(out).toMatch(/#TRA;Fram\r\n#UID;[0-9a-f-]+\r\n#TAK;f1\r\n#TAK;f2\r\n#PER/);
    expect(parseERN(out).tableSets[0].fareIds).toEqual(['f1', 'f2']);
  });

  it('a set without fare products writes none', () => {
    expect(save(parseERN(miniErn()))).not.toContain('#TAK');
  });

  it('a duplicated table set gets its own copy of the list', () => {
    const rs = parseERN(withTak(['f1']));
    const set = duplicateTableSet(rs, rs.activeSet, 'Kopi');
    const copy = rs.tableSets.find((/** @type {any} */ s) => s.name === 'Kopi');
    expect(copy.fareIds).toEqual(['f1']);
    copy.fareIds.push('f2');
    expect(rs.tableSets[0].fareIds).toEqual(['f1']);
    expect(set).toBeDefined();
  });

  it('the project check: fine after #UID, damaged out of order, and nothing is lost on save', () => {
    const ok = save(parseERN(withTak(['f1'])));
    expect(checkRouteFile(ok)).toEqual({ status: 'ok', issues: [] });
    expect(findLostRecords(ok)).toEqual([]);
    const bad = ok.replace('#TAK;f1\r\n', '').replace('#TAB;0;;;;\r\n', '#TAB;0;;;;\r\n#TAK;f1\r\n');
    expect(checkRouteFile(bad).issues.map((i) => i.code)).toContain('out-of-order');
  });
});
