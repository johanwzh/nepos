// The export check: four rules that nothing tested before (review 78, backlog 153). Each test holds a fault in place that the older
// tests let through when it was put into the code on purpose.
import { describe, it, expect } from 'vitest';
import { checkForExport } from '../../src/core/export-check.js';
import { miniErn, gridOf } from '../fixtures/mini-line.js';

const check = (/** @type {any} */ rs, status = 'ok', extra = {}) => checkForExport({ routes: [{ code: '1', rs, status }], orgs: [], register: null, orgMode: 'codespace', codespace: 'TST', orgsProblem: '', brandings: [],
  calendars: [{ id: 'h1', name: 'V', ranges: /** @type {[string, string][]} */ ([['20260101', '20260630']]) }], quayInfo: new Map(), ...extra });

describe('the export check, rules that were not tested', () => {
  it('one minute backwards is said', () => {
    expect(check(gridOf(miniErn({ times: [['0700', '0710', '0709']] })).rs).map((i) => i.code).join()).toMatch(/col-decreasing/);
  });
  it('a damaged line that still parses is stopped', () => {
    expect(check(gridOf(miniErn()).rs, 'damaged').some((i) => i.level === 'error' && /damaged/.test(i.code))).toBe(true);
  });
  it('two names on one network are said', () => {
    const nt = (n) => miniErn().replace('#SEK;TST:Auth', `#NTV;5f0c2e1a-2222-4aaa-8bbb-000000000001;${n};BB;TST:Authority:1;#2f6fb5\r\n#SEK;TST:Auth`);
    const a = gridOf(nt('Bybane')).rs, b = gridOf(nt('Bybuss')).rs;
    expect(a.network?.name).toBe('Bybane');
    const i = checkForExport({ routes: [{ code: '1', rs: a, status: 'ok' }, { code: '2', rs: b, status: 'ok' }], orgs: [], register: null, orgMode: 'codespace', codespace: 'TST', orgsProblem: '', brandings: [], calendars: [], quayInfo: new Map() });
    expect(i.map((x) => x.code)).toContain('network-copies-differ');
  });
  it('p on the departure of a waiting last stop is ignored (it was said: user 2026-12-23, review 39: a p on a trip\'s last stop says nothing)', () => {
    const { rs, grid } = gridOf(miniErn({ times: [['0700', '0710', '0720']] }));
    grid.stops[1] = { ...grid.stops[2], isDwellArr: true };
    const base = check(rs).map((i) => i.code); grid.cols[0].cells[2].suffix = 'p';
    const extra = check(rs).map((i) => i.code).filter((c) => !base.includes(c));
    expect(extra).toEqual([]);
  });
});
