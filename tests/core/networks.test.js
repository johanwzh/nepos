// Networks (a property of the line: ERN #NTV) and GroupOfLines (a project file), backlog 132.
import { describe, it, expect } from 'vitest';
import { parseERN } from '../../src/core/ern/parse.js';
import { serializeERN } from '../../src/core/ern/serialize.js';
import { buildNeTExFiles } from '../../src/core/netex/export.js';
import { checkRouteFile } from '../../src/core/integrity/check.js';
import { routeSummary } from '../../src/ui/route-summary.js';
import { camelPog, networkIsValid, duplicateCodes, networksFromLines } from '../../src/core/networks.js';
import { checkForExport } from '../../src/core/export-check.js';

const NET = '9a1b2c3d-0000-4000-8000-000000000001';
const ERN = (/** @type {string[]} */ extra = [], auth = 'TST:Authority:1') => [
  '#LEV;Test;TST', '#RUT;-1;X1;A - B;;1;', '#TRM;bus;', '#EKS;1', '#OFF;1', `#SEK;${auth};Ruter;1;0;0;0`, '#SEK;TST:Operator:1;Buss AS;0;1;0;0', ...extra,
  '#TRA;A - B', '#PER;;;;;;', '#KAL;h1', '#TAB;0;;;;', '#TUR;0;D;0;0;0;0', '#UID;5f0c2e1a-1111-4aaa-8bbb-000000000001',
  '#TRL;0;NSR:Quay:1;A;34;0;-1;-1;34;-1', '#TRC;0;0700;0;0;0;0;0',
  '#TRL;1;NSR:Quay:2;B;34;0;-1;-1;34;-1', '#TRC;0;0715;0;0;0;0;0',
].join('\r\n') + '\r\n';
const NTV = `#NTV;${NET};Bybane;BB;TST:Authority:1;#2f6fb5`;
const OPTS = { delivery: { name: 'T', codespace: 'TST' }, orgs: [] };

describe('#NTV in the line file', () => {
  it('is read and written back as it was', () => {
    const rs = parseERN(ERN([NTV]));
    expect(rs.network).toEqual({ id: NET, name: 'Bybane', code: 'BB', authorityId: 'TST:Authority:1', colour: '#2f6fb5' });
    const text = serializeERN(rs, 'x', OPTS);
    expect(text).toContain(NTV);
    expect(text.indexOf('#NTV')).toBeGreaterThan(text.lastIndexOf('#SEK'));
    expect(parseERN(text).network).toEqual(rs.network);
  });
  it('is absent on a line without a network', () => {
    const rs = parseERN(ERN());
    expect(rs.network).toBeNull();
    expect(serializeERN(rs, 'x', OPTS)).not.toContain('#NTV');
  });
  it('is a known record in the project check', () => {
    const r = checkRouteFile(ERN([NTV])); expect(r.issues.filter((i) => String(i.detail ?? '').includes('#NTV') || i.code.includes('unknown')), JSON.stringify(r.issues)).toEqual([]);
  });
  it('a file saved with the dropped sixth field (emoji) is not reported as losing data on save', () => {
    const r = checkRouteFile(ERN([`${NTV};🚋`]));
    expect(r.issues.filter((i) => String(i.detail ?? '').includes('#NTV')), JSON.stringify(r.issues)).toEqual([]);
  });
  it('is read by the line list summary', () => {
    expect(routeSummary(ERN([NTV])).network).toMatchObject({ id: NET, code: 'BB' });
    expect(routeSummary(ERN()).network).toBeNull();
  });
});

describe('network helpers', () => {
  it('camel-cases a purpose of grouping, best effort', () => {
    expect(camelPog('Night lines')).toBe('nightLines');
    expect(camelPog('  rush-hour  express ')).toBe('rushHourExpress');
    expect(camelPog('')).toBe('');
    expect(camelPog('Skoleruter (øst)')).toBe('skoleruterOst');
  });
  it('a network is valid only for a line of its own authority', () => {
    const n = { id: NET, name: '', code: 'BB', authorityId: 'TST:Authority:1', colour: '' };
    expect(networkIsValid(n, 'TST:Authority:1')).toBe(true);
    expect(networkIsValid(n, 'TST:Authority:2')).toBe(false);
    expect(networkIsValid(n, '')).toBe(false);
  });
  it('finds duplicated short codes, both kinds together', () => {
    expect(duplicateCodes([{ code: 'A' }, { code: 'a ' }, { code: 'B' }])).toEqual(new Set(['a']));
  });
  it('collects the networks of the lines, the first copy of an id wins', () => {
    const m = networksFromLines(/** @type {any} */ ([{ network: { id: NET, code: 'X' } }, { network: { id: NET, code: 'Y' } }, { network: null }]));
    expect([...m.keys()]).toEqual([NET]);
    expect(m.get(NET)?.code).toBe('X');
  });
});

/** @param {{ name: string, xml: string }[]} files @param {string} part */
const file = (files, part) => /** @type {{ name: string, xml: string }} */ (/** @type {any} */ (files).find((/** @type {any} */ f) => f.name.includes(part)));
const build = (/** @type {{ ern?: string[], auth?: string }} */ o = {}, groups = /** @type {any[]} */ ([])) => {
  const rs = parseERN(ERN(o.ern ?? [NTV], o.auth));
  return buildNeTExFiles({ codespace: 'TST', deliveryName: 'T', routes: [{ code: 'L1', rs }], orgs: [], groups });
};

describe('NeTEx output', () => {
  it('writes a custom network with its authority and points the line at it', () => {
    const files = build();
    const shared = file(files, 'shared').xml, line = file(files, 'Line-L1').xml;
    expect(shared).toContain(`<Network id="TST:Network:${NET}" version="1">`);
    expect(shared).toMatch(new RegExp(`<Network id="TST:Network:${NET}"[^]*?<Name>Bybane</Name>\\s*<ShortName>BB</ShortName>\\s*<AuthorityRef ref="TST:Authority:1" version="1"/>`));
    expect(line).toContain(`<RepresentedByGroupRef ref="TST:Network:${NET}"/>`);
  });
  it('does not write a network no exported line uses, and keeps the default one', () => {
    const files = build({ ern: [] });
    const shared = file(files, 'shared').xml;
    expect(shared).not.toContain(NET);
    expect(file(files, 'Line-L1').xml).toContain('RepresentedByGroupRef ref="TST:Network:authority-TST-Authority-1"');
  });
  it('falls back to the authority network when the line changed authority (the check blocks it)', () => {
    const files = build({ auth: 'TST:Authority:2' });
    expect(file(files, 'Line-L1').xml).toContain('authority-TST-Authority-2');
  });
  it('writes groups of lines inside the first network, with the purpose of grouping', () => {
    const groups = [{ id: 'g1', name: 'Natt', code: 'N', pog: 'nightLines', colour: '', lines: ['L1', 'gone'] }];
    const shared = file(build({}, groups), 'shared').xml;
    expect(shared).toContain('<groupsOfLines>');
    expect(shared).toContain('<GroupOfLines id="TST:GroupOfLines:g1" version="1">');
    expect(shared).toContain('<PurposeOfGroupingRef ref="TST:PurposeOfGrouping:nightLines" version="1"/>');
    expect(shared).toContain('<PurposeOfGrouping id="TST:PurposeOfGrouping:nightLines" version="1">');
    expect(shared).toContain('<LineRef ref="TST:Line:L1"/>');
    expect(shared).not.toContain('TST:Line:gone');
  });
  it('writes no group without members', () => {
    const shared = file(build({}, [{ id: 'g1', name: 'Natt', code: 'N', pog: 'x', colour: '', lines: ['gone'] }]), 'shared').xml;
    expect(shared).not.toContain('GroupOfLines');
  });
});

describe('export check', () => {
  const run = (/** @type {string} */ auth, /** @type {string[]} */ ern = [NTV]) => checkForExport({
    routes: [{ code: 'L1', status: 'ok', rs: parseERN(ERN(ern, auth)) }], orgs: [], register: null, orgMode: 'codespace', codespace: 'TST', orgsProblem: '', brandings: [], calendars: [], quayInfo: new Map(),
  });
  it('blocks a line whose authority differs from its network', () => {
    const issues = run('TST:Authority:2');
    expect(issues.find((i) => i.code === 'network-authority-mismatch')?.level).toBe('error');
  });
  it('lets a matching network through', () => {
    expect(run('TST:Authority:1').some((i) => i.code === 'network-authority-mismatch')).toBe(false);
  });
  it('blocks one Network that differs between its lines', () => {
    const other = `#NTV;${NET};Bybane;BB;TST:Authority:2;#2f6fb5`;
    const issues = checkForExport({ routes: [{ code: 'L1', status: 'ok', rs: parseERN(ERN([NTV])) }, { code: 'L2', status: 'ok', rs: parseERN(ERN([other])) }], orgs: [], register: null, orgMode: 'codespace', codespace: 'TST', orgsProblem: '', brandings: [], calendars: [], quayInfo: new Map() });
    expect(issues.find((i) => i.code === 'network-copies-differ')?.level).toBe('error');
  });
  it('warns about a short code two networks share', () => {
    const other = `#NTV;9a1b2c3d-0000-4000-8000-000000000002;Annen;BB;TST:Authority:1;`;
    const rsA = parseERN(ERN([NTV])), rsB = parseERN(ERN([other]));
    const issues = checkForExport({ routes: [{ code: 'L1', status: 'ok', rs: rsA }, { code: 'L2', status: 'ok', rs: rsB }], orgs: [], register: null, orgMode: 'codespace', codespace: 'TST', orgsProblem: '', brandings: [], calendars: [], quayInfo: new Map() });
    expect(issues.some((i) => i.code === 'network-code-duplicate' && i.level === 'warning')).toBe(true);
  });
});
