import { describe, it, expect } from 'vitest';
import { readShared, readLine } from '../../../src/core/import/read.js';
import { draftLine } from '../../../src/core/import/lines.js';
import { suggestCalendars } from '../../../src/core/import/calendars.js';
import { planImport, resolveOrg } from '../../../src/core/import/plan.js';
import { parseERN } from '../../../src/core/ern/parse.js';
import { SIMPLE_SHARED, SIMPLE_LINE } from '../../fixtures/import/simple.js';
import { BRANCHES_SHARED, BRANCHES_LINE } from '../../fixtures/import/branches.js';
import { stackBranches } from '../../../src/core/import/route-state.js';
import { registerCompanies } from '../../fixtures/orgs.js';

const register = registerCompanies();
const AUTH = register[0], BUS = register[1];

function batch() {
  const ld = readLine(readShared([SIMPLE_SHARED]), SIMPLE_LINE, 'line.xml');
  const newCalendars = suggestCalendars([ld]).map((c) => ({ ...c, id: 'cal-new', name: 'Vinter' }));
  return { ld, newCalendars };
}

/** @param {Partial<Parameters<typeof planImport>[0]>} over */
function plan(over = {}) {
  const { ld, newCalendars } = batch();
  const calendars = over.newCalendars ?? newCalendars;
  let n = 0;
  return planImport({
    drafts: [draftLine(ld, { calendars: [...calendars, ...(over.calendars ?? [])] })], newCalendars: calendars, calendars: [],
    companies: [], attach: [{ incomingId: 'TST:Authority:1', role: 'authority', company: AUTH }, { incomingId: 'TST:Operator:1', role: 'operator', company: BUS }],
    networks: [], brandings: [], delivery: { name: 'Test', codespace: 'TST' }, uuid: () => `uuid-${++n}`, ...over,
  });
}

describe('what Import writes', () => {
  it('a line file under a new UUID, with the attached organisations, the batch calendar and a new network', () => {
    const out = plan();
    expect(out.lines).toHaveLength(1);
    const [l] = out.lines;
    expect(l).toMatchObject({ id: 'TST:Line:1', unsettled: [] });
    expect(l.code).toMatch(/^uuid-\d$/);
    const rs = parseERN(l.text);
    expect(rs).toMatchObject({ routeName: 'Alfa – Gamma', publicCode: '1', privateCode: '9001', mode: 'bus' });
    expect(rs.sek.map((/** @type {any} */ s) => [s.orgId, s.isAuthority, s.isOperator])).toEqual([[AUTH.authority?.id, true, false], [BUS.operator?.id, false, true]]);
    expect(rs.tableSets.map((/** @type {any} */ s) => s.direction)).toEqual(['outbound', 'inbound']);
    expect(rs.periods.map((/** @type {any} */ p) => p.calendarIds)).toEqual([['cal-new'], ['cal-new']]);
    // the network: new, with the incoming name, the ID's last part as its code and the line's authority
    expect(out.networks).toEqual([{ id: expect.stringMatching(/^uuid-/), name: 'Eksempelnettet', code: '1', authorityId: AUTH.authority?.id, colour: '' }]);
    expect(rs.network).toEqual(out.networks[0]);
    // the calendar the line uses goes into calendars.json
    expect(out.calendars).toEqual([{ id: 'cal-new', name: 'Vinter', ranges: expect.any(Array) }]);
    // the organisations: added to the project with the incoming IDs
    expect(out.companies?.map((c) => [c.name, c.authority?.incoming, c.operator?.incoming])).toEqual([
      ['Eksempel Buss AS', undefined, ['TST:Operator:1']], ['Eksempel fylkeskommune', ['TST:Authority:1'], undefined]]);
    // the links: from the service links, imported
    expect(l.links?.line).toBe(l.code);
    expect(Object.keys(l.links?.links ?? {}).sort()).toEqual(['NSR:Quay:1|NSR:Quay:2|bus', 'NSR:Quay:2|NSR:Quay:1|bus', 'NSR:Quay:2|NSR:Quay:3|bus', 'NSR:Quay:3|NSR:Quay:2|bus']);
    expect(Object.values(l.links?.links ?? {}).every((x) => x.status === 'imported')).toBe(true);
  });

  it('a saved calendar and an organisation the project already knows write nothing new', () => {
    const saved = { id: 'cal-saved', name: 'Høst', ranges: /** @type {[string, string][]} */ ([['20260101', '20260301']]) };
    const companies = [{ ...BUS, operator: { ...(/** @type {any} */ (BUS.operator)), alias: '', incoming: ['TST:Operator:1'] } },
      { ...AUTH, authority: { ...(/** @type {any} */ (AUTH.authority)), alias: '', incoming: ['TST:Authority:1'] } }];
    const out = plan({ newCalendars: [], calendars: [saved], companies, attach: [] });
    expect(parseERN(out.lines[0].text).periods.map((/** @type {any} */ p) => p.calendarIds)).toEqual([['cal-saved'], ['cal-saved']]);
    expect(out.calendars).toBeNull();
    expect(out.companies).toBeNull();
  });

  it('a project network with the same name and authority is used; one of another authority is not', () => {
    const mine = { id: 'net-1', name: 'eksempelnettet', code: 'EN', authorityId: /** @type {string} */ (AUTH.authority?.id), colour: '#123456' };
    const other = { ...mine, id: 'net-2', authorityId: 'NOG:Authority:other' };
    expect(parseERN(plan({ networks: [other, mine] }).lines[0].text).network).toEqual(mine);
    const out = plan({ networks: [other] });
    expect(out.networks).toHaveLength(1);
    expect(out.networks[0].id).not.toBe('net-2');
  });

  it('a new network gets no code from an ID that is a UUID; lines sharing an incoming network share the new one', () => {
    const { ld, newCalendars } = batch();
    const uuidNet = { ...ld.scope.parent?.networks.get('TST:Network:1'), id: 'TST:Network:5bd2a6c0-0d3e-4a3e-9e43-111111111111' };
    const ld2 = readLine(readShared([SIMPLE_SHARED]), SIMPLE_LINE, 'line2.xml');
    for (const x of [ld, ld2]) { x.line.network = uuidNet.id; /** @type {any} */ (x.scope.parent).networks.set(uuidNet.id, uuidNet); }
    let n = 0;
    const out = planImport({ drafts: [draftLine(ld, { calendars: newCalendars }), draftLine(ld2, { calendars: newCalendars })], newCalendars, calendars: [],
      companies: [], attach: [{ incomingId: 'TST:Authority:1', role: 'authority', company: AUTH }], networks: [], brandings: [],
      delivery: { name: 'Test', codespace: 'TST' }, uuid: () => `uuid-${++n}` });
    expect(out.networks).toHaveLength(1);
    expect(out.networks[0].code).toBe('');
    expect(out.lines.map((l) => parseERN(l.text).network?.id)).toEqual([out.networks[0].id, out.networks[0].id]);
    expect(new Set(out.lines.map((l) => l.code)).size).toBe(2);
  });

  it('a table set of trips with their own operator is named after the Nepos organisation, also when it was found after the draft', () => {
    const shared = SIMPLE_SHARED.replace('<Operator id="TST:Operator:1"', '<Operator id="TST:Operator:2" version="1"><Name>Annen Buss</Name></Operator><Operator id="TST:Operator:1"');
    const line = SIMPLE_LINE.replace(/(<ServiceJourney id="TST:ServiceJourney:3"[^]*?<JourneyPatternRef ref="TST:JourneyPattern:2"\/>)/, '$1<OperatorRef ref="TST:Operator:2"/>');
    const ld = readLine(readShared([shared]), line, 'line.xml');
    const { newCalendars } = batch();
    // drafted while the operator is unknown: the set is named with its incoming ID
    const draft = draftLine(ld, { calendars: newCalendars });
    expect(draft.tree.sets.map((s) => s.name)).toEqual(['Outbound', 'Inbound · TST:Operator:2']);
    const fjord = register[2];
    const out = planImport({ drafts: [draft], newCalendars, calendars: [], companies: [], networks: [], brandings: [],
      attach: [{ incomingId: 'TST:Authority:1', role: 'authority', company: AUTH }, { incomingId: 'TST:Operator:1', role: 'operator', company: BUS },
        { incomingId: 'TST:Operator:2', role: 'operator', company: fjord }],
      delivery: { name: 'Test', codespace: 'TST' }, uuid: () => 'uuid-1' });
    const rs = parseERN(out.lines[0].text);
    expect(rs.tableSets.map((/** @type {any} */ s) => [s.name, s.operator])).toEqual([['Outbound', ''], ['Inbound · Fjord AS', fjord.operator?.id]]);
  });

  it('writes each line with its own Transform', () => {
    const cal = { id: 'cal-all', name: 'Januar', ranges: /** @type {[string, string][]} */ ([['20260105', '20260201']]) };
    const branches = draftLine(readLine(readShared([BRANCHES_SHARED]), BRANCHES_LINE, 'b.xml'), { calendars: [cal] });
    for (const s of branches.tree.sets) stackBranches(branches.tree, s);
    const simple = draftLine(batch().ld, { calendars: [cal] });
    // the line whose choice shows comes second: a plan that asked once, for the first line, would give it 'merge' (18)
    const columns = (/** @type {any} */ transform) => planImport({ drafts: [simple, branches], transform, newCalendars: [cal], calendars: [], companies: [],
      attach: [], networks: [], brandings: [], delivery: { name: 'Test', codespace: 'TST' }, uuid: () => 'uuid-1' })
      .lines.map((l) => { const rs = parseERN(l.text); return rs.periods.map((/** @type {any} */ p) => rs.grids[`${p.id}:${p.setId}`].cols.length); });
    expect(columns('as-is')).toEqual([[2, 1], [24, 8]]);
    expect(columns('merge')).toEqual([[2, 1], [18, 8]]);
    expect(columns((/** @type {any} */ d) => (d === branches ? 'join' : 'merge'))).toEqual([[2, 1], [12, 8]]);
  });

  it('finds the Nepos organisation of an incoming one: the batch\'s choice first, then what the project knows', () => {
    const companies = [{ ...BUS, operator: { ...(/** @type {any} */ (BUS.operator)), alias: '', incoming: ['TST:Operator:1'] } }];
    expect(resolveOrg(companies, [], 'TST:Operator:1')).toEqual({ roleId: BUS.operator?.id, name: 'Eksempel Buss AS', role: 'operator', attached: false });
    const fjord = register[2];
    expect(resolveOrg(companies, [{ incomingId: 'TST:Operator:1', role: 'operator', company: fjord }], 'TST:Operator:1'))
      .toEqual({ roleId: fjord.operator?.id, name: 'Fjord AS', role: 'operator', attached: true });
    expect(resolveOrg(companies, [], 'TST:Operator:2')).toBeNull();
  });
});
