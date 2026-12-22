// Merging an organisation that Nepos and a dataset both have (backlog 163 part 2, spec §4): the delivery is blocked until the user
// has merged it, the merge fills in what only one side has, and a clash waits for a pick. Everything else in the merge is part 1's.
import { describe, it, expect } from 'vitest';
import { buildDelivery, buildNeTExFiles } from '../../../src/core/netex/export.js';
import { MERGEABLE } from '../../../src/core/netex/external-merge.js';
import { EXTERNAL_CODES, readExternal, scanIds, scanRefs } from '../../../src/core/netex/external.js';
import { nplanDataset } from '../../fixtures/external/nplan.js';
import { goldenInputs } from '../../fixtures/export-inputs.js';

const AUTH = 'TST:Authority:aaaaaaaaaa1';
const OPER = 'TST:Operator:bbbbbbbbbb2';
/** Nepos's project: the two companies of the fixture, written in codespace mode (CompanyNumber, LegalName, ContactDetails …). */
const input = () => goldenInputs().codespaceOrgs;
const count = (/** @type {string} */ s, /** @type {RegExp} */ re) => (s.match(re) ?? []).length;
const codes = (/** @type {{ issues: any[] }} */ r) => r.issues.map((i) => i.code);
const sharedOf = (/** @type {{ files: { xml: string }[] }} */ r) => r.files[0].xml;
const record = (/** @type {string} */ tag, /** @type {string} */ id, /** @type {string} */ inner, version = '1') => `<${tag} version="${version}" id="${id}">${inner}</${tag}>`;

/**
 * An external dataset whose Authority and Operator are the same companies as Nepos's, with the records given.
 * @param {{ authority?: string, operator?: string, authorityVersion?: string, merge?: Record<string, Record<string, string>>, name?: string, extra?: any, common?: (t: string) => string, second?: boolean }} [o]
 */
function orgDs(o = {}) {
  const d = nplanDataset({ authorityId: AUTH, operatorId: OPER, ...o.extra });
  const auth = o.authority ?? '<PrivateCode>100</PrivateCode><Name>Eksempel fylkeskommune</Name><OrganisationType>authority</OrganisationType>';
  const oper = o.operator ?? '<Name>Eksempel Buss AS</Name><ShortName>EB</ShortName><OrganisationType>operator</OrganisationType>';
  let text = d.files[0].text
    .replace(/<Authority [\s\S]*?<\/Authority>/, record('Authority', AUTH, auth, o.authorityVersion))
    .replace(/<Operator [\s\S]*?<\/Operator>/, record('Operator', OPER, oper));
  if (o.authorityVersion) text = text.replace(`<AuthorityRef ref="${AUTH}" version="1"/>`, `<AuthorityRef ref="${AUTH}" version="${o.authorityVersion}"/>`);
  d.files[0].text = o.common ? o.common(text) : text;
  if (o.second) d.files[1].text = d.files[1].text.replace(/TST:(ServiceJourney|JourneyPattern|Route|DatedServiceJourney|TimetabledPassingTime|StopPointInJourneyPattern|PointOnRoute|TimetableFrame|ServiceFrame|CompositeFrame|AvailabilityCondition):(\d)/g, 'TST:$1:b$2');
  const e = readExternal(o.name ?? 'nplan.zip', d.files, 'TST', '2026-11-01');
  return o.merge ? { ...e, merge: o.merge } : e;
}
const build = (/** @type {any[]} */ datasets, /** @type {any} */ extra = {}) => buildDelivery({ ...input(), ...extra }, datasets, { today: '2026-11-01' });
const withMerge = (/** @type {any} */ o = {}) => orgDs({ ...o, merge: { [AUTH]: {}, [OPER]: {}, ...o.merge } });

describe('the organisations both sides have', () => {
  it('nothing merged yet: one ext-merge per organisation, no files, and the rows say what the merge would do', () => {
    const r = /** @type {any} */ (build([orgDs()]));
    expect(r.files).toEqual([]);
    // waiting for the merge is the only thing it says: no second error for the same two records (found with the UI test)
    expect(codes(r).filter((c) => c !== 'ext-upgraded')).toEqual(['ext-merge', 'ext-merge']);
    expect(r.issues.filter((i) => i.code === 'ext-merge').map((i) => i.detail)).toEqual([`Eksempel fylkeskommune (${AUTH})`, `Eksempel Buss AS (${OPER})`]);
    expect(r.issues.find((i) => i.code === 'ext-merge')).toMatchObject({ level: 'error', dataset: 'nplan.zip' });
    expect(r.inBoth.map((/** @type {any} */ x) => [x.dataset, x.id, x.el, x.name, x.merged])).toEqual([['nplan.zip', AUTH, 'Authority', 'Eksempel fylkeskommune', false], ['nplan.zip', OPER, 'Operator', 'Eksempel Buss AS', false]]);
    const auth = r.inBoth[0].rows;
    expect(auth.map((/** @type {any} */ x) => [x.field, x.kind])).toEqual([['PrivateCode', 'filled'], ['CompanyNumber', 'filled'], ['LegalName', 'filled'], ['ContactDetails / Url', 'filled']]);
    expect(auth[0]).toMatchObject({ nepos: null, dataset: '100', result: '100' });
    expect(auth[1]).toMatchObject({ nepos: '991609407', dataset: null });
  });

  it('with ext-merge a known code of the checks', () => {
    expect(EXTERNAL_CODES).toContain('ext-merge');
    expect([...MERGEABLE]).toEqual(['Authority', 'Operator']);
  });

  it('merged without a clash: one record per organisation with both sides\' fields, in the XSD order, Nepos\'s start tag', () => {
    const r = /** @type {any} */ (build([withMerge()]));
    expect(codes(r).filter((c) => c !== 'ext-upgraded')).toEqual([]);
    const shared = sharedOf(r);
    expect(count(shared, new RegExp(`id="${AUTH}"`, 'g'))).toBe(1);
    expect(count(shared, new RegExp(`id="${OPER}"`, 'g'))).toBe(1);
    const auth = new RegExp(`<Authority id="${AUTH}" version="1">[\\s\\S]*?</Authority>`).exec(shared)?.[0] ?? '';
    expect(auth).toBe(`<Authority id="${AUTH}" version="1">
        <PrivateCode>100</PrivateCode>
        <CompanyNumber>991609407</CompanyNumber>
        <Name>Eksempel fylkeskommune</Name>
        <LegalName>EKSEMPEL FYLKESKOMMUNE</LegalName>
        <ContactDetails>
          <Url>https://fylke.example</Url>
        </ContactDetails>
        <OrganisationType>authority</OrganisationType>
      </Authority>`);
    expect(shared).toMatch(new RegExp(`<Operator id="${OPER}" version="1">\\s*<CompanyNumber>938358907</CompanyNumber>\\s*<Name>Eksempel Buss AS</Name>\\s*<ShortName>EB</ShortName>\\s*<LegalName>`));
    expect(r.inBoth.map((/** @type {any} */ x) => x.merged)).toEqual([true, true]);
    const ids = scanIds(shared).map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    // the record sits where Nepos's was: inside the organisations of the ResourceFrame, nothing else of Nepos's moved
    expect(shared).toMatch(/<organisations>\s*<Authority[\s\S]*<\/Authority>\s*<Operator[\s\S]*<\/Operator>\s*<\/organisations>/);
  });

  it('the dataset\'s Network refers to the merged Authority: without its version when the versions differ, with it when equal', () => {
    const equal = sharedOf(build([withMerge()]));
    expect(equal).toContain(`<AuthorityRef ref="${AUTH}" version="1"/>`);
    const differ = sharedOf(build([withMerge({ authorityVersion: '3' })]));
    expect(differ).toMatch(new RegExp(`<Network version="1" id="TST:Network:1">\\s*<Name>Ekstern nett</Name>\\s*<AuthorityRef ref="${AUTH}"/>`));
    // Nepos's own references are as before
    expect(scanRefs(differ).filter((x) => x.ref === AUTH && x.versioned).length).toBeGreaterThan(0);
    expect(differ).toContain(`<Authority id="${AUTH}" version="1">`);
  });

  it('a clash waits for a pick: none → ext-merge, nepos → Nepos\'s value, dataset → the dataset\'s', () => {
    const clash = '<Name>Eksempel fylkeskommune</Name><LegalName>Fylkeskommunen</LegalName><OrganisationType>authority</OrganisationType>';
    const none = /** @type {any} */ (build([withMerge({ authority: clash })]));
    expect(none.files).toEqual([]);
    expect(none.issues.filter((i) => i.code === 'ext-merge').map((i) => i.detail)).toEqual([`Eksempel fylkeskommune (${AUTH})`]);
    const row = none.inBoth[0].rows.find((/** @type {any} */ x) => x.kind === 'clash');
    expect(row).toMatchObject({ field: 'LegalName', nepos: 'EKSEMPEL FYLKESKOMMUNE', dataset: 'Fylkeskommunen', result: null, pick: null });
    expect(none.inBoth[0].merged).toBe(false);
    const nepos = sharedOf(build([withMerge({ authority: clash, merge: { [AUTH]: { LegalName: 'nepos' } } })]));
    expect(nepos).toContain('<LegalName>EKSEMPEL FYLKESKOMMUNE</LegalName>');
    expect(nepos).not.toContain('Fylkeskommunen');
    const dataset = /** @type {any} */ (build([withMerge({ authority: clash, merge: { [AUTH]: { LegalName: 'dataset' } } })]));
    expect(sharedOf(dataset)).toContain('<LegalName>Fylkeskommunen</LegalName>');
    expect(sharedOf(dataset)).not.toContain('EKSEMPEL FYLKESKOMMUNE');
    expect(dataset.inBoth[0].rows.find((/** @type {any} */ x) => x.field === 'LegalName')).toMatchObject({ pick: 'dataset', result: 'Fylkeskommunen' });
  });

  it('the Operator is merged separately: one merged and the other not is still blocked', () => {
    const r = /** @type {any} */ (build([orgDs({ merge: { [AUTH]: {} } })]));
    expect(r.files).toEqual([]);
    expect(r.issues.filter((i) => i.code === 'ext-merge').map((i) => i.detail)).toEqual([`Eksempel Buss AS (${OPER})`]);
    expect(r.inBoth.map((/** @type {any} */ x) => [x.id, x.merged])).toEqual([[AUTH, true], [OPER, false]]);
    const other = /** @type {any} */ (build([orgDs({ merge: { [OPER]: {} } })]));
    expect(other.issues.filter((i) => i.code === 'ext-merge').map((i) => i.detail)).toEqual([`Eksempel fylkeskommune (${AUTH})`]);
  });

  it('an organisation with the same data is not a merge: part 1\'s path, no ext-merge, no row', () => {
    const same = '<CompanyNumber>991609407</CompanyNumber><Name>Eksempel fylkeskommune</Name><LegalName>EKSEMPEL FYLKESKOMMUNE</LegalName><ContactDetails><Url>https://fylke.example</Url></ContactDetails><OrganisationType>authority</OrganisationType>';
    const r = /** @type {any} */ (build([orgDs({ authority: same, merge: { [OPER]: {} } })]));
    expect(codes(r)).not.toContain('ext-merge');
    expect(r.inBoth.map((/** @type {any} */ x) => x.id)).toEqual([OPER]);
    expect(count(sharedOf(r), new RegExp(`id="${AUTH}"`, 'g'))).toBe(1);
  });

  it('a field the merge cannot judge is an ext-conflict naming it, also with an entry under merge', () => {
    const r = /** @type {any} */ (build([withMerge({ authority: '<Name>Eksempel fylkeskommune</Name><Zebra>1</Zebra><OrganisationType>authority</OrganisationType>' })]));
    expect(r.files).toEqual([]);
    const c = r.issues.find((/** @type {any} */ i) => i.code === 'ext-conflict');
    expect(c?.detail).toContain('Zebra');
    expect(c?.detail).toContain(AUTH);
    expect(codes(r)).not.toContain('ext-merge');
    expect(codes(r).filter((x) => x === 'ext-conflict')).toEqual(['ext-conflict']);
  });

  it('other elements are never merged: an OperatingDay with another date stays an ext-conflict, and the text names the field', () => {
    const d = orgDs({ merge: { [AUTH]: {}, [OPER]: {}, 'TST:OperatingDay:2026-11-02': {} }, common: (t) => t.replace('<CalendarDate>2026-11-02</CalendarDate>', '<CalendarDate>2026-11-09</CalendarDate>') });
    const r = /** @type {any} */ (build([d]));
    expect(r.files).toEqual([]);
    const c = r.issues.find((/** @type {any} */ i) => i.code === 'ext-conflict');
    expect(c?.detail).toContain('TST:OperatingDay:2026-11-02');
    expect(c?.detail).toContain('CalendarDate');
  });

  it('an entry for an id only one side has, a pick for a field that does not clash and an unknown pick value are ignored', () => {
    const r = /** @type {any} */ (build([withMerge({ merge: { 'TST:Authority:nobody': { Name: 'dataset' }, [AUTH]: { Name: 'dataset', PrivateCode: 'both' } } })]));
    expect(codes(r).filter((c) => c !== 'ext-upgraded')).toEqual([]);
    expect(sharedOf(r)).toContain('<PrivateCode>100</PrivateCode>');
    expect(r.inBoth.map((/** @type {any} */ x) => x.id)).toEqual([AUTH, OPER]);
  });

  it('two datasets with the same Authority, each with a field of its own, give one record with all of them', () => {
    const a = withMerge({ name: 'a.zip' });
    const b = withMerge({ name: 'b.zip', second: true, extra: { lineId: 'TST:Line:8', publicCode: '8' },
      authority: '<ShortName>EF</ShortName><Name>Eksempel fylkeskommune</Name><OrganisationType>authority</OrganisationType>' });
    const r = /** @type {any} */ (build([a, b]));
    expect(codes(r).filter((c) => c !== 'ext-upgraded')).toEqual([]);
    const shared = sharedOf(r);
    expect(count(shared, new RegExp(`id="${AUTH}"`, 'g'))).toBe(1);
    const auth = new RegExp(`<Authority id="${AUTH}" version="1">[\\s\\S]*?</Authority>`).exec(shared)?.[0] ?? '';
    expect(auth).toMatch(/<PrivateCode>100<\/PrivateCode>[\s\S]*<CompanyNumber>[\s\S]*<Name>[\s\S]*<ShortName>EF<\/ShortName>/);
    expect(r.inBoth.map((/** @type {any} */ x) => [x.dataset, x.id, x.merged])).toEqual([['a.zip', AUTH, true], ['a.zip', OPER, true], ['b.zip', AUTH, true], ['b.zip', OPER, true]]);
  });

  it('a second dataset that only repeats what the merged record has adds nothing', () => {
    const r = /** @type {any} */ (build([withMerge({ name: 'a.zip' }), withMerge({ name: 'b.zip', second: true, extra: { lineId: 'TST:Line:8', publicCode: '8' } })]));
    expect(codes(r)).not.toContain('ext-conflict');
    expect(count(sharedOf(r), new RegExp(`id="${AUTH}"`, 'g'))).toBe(1);
  });

  it('the dataset\'s line files are byte for byte what part 1 writes, the project\'s organisations are not touched', () => {
    const inp = input();
    const before = JSON.stringify(inp.orgs);
    const d = withMerge();
    const r = /** @type {any} */ (buildDelivery(inp, [d], { today: '2026-11-01' }));
    expect(JSON.stringify(inp.orgs)).toBe(before);
    const line = r.files.find((/** @type {any} */ f) => f.name.startsWith('TST_TST-Line-7'));
    expect(line).toBeTruthy();
    expect(line.xml).toContain(`<OperatorRef ref="${OPER}"/>`);
    // Nepos's own line file is as before
    expect(r.files[1]).toEqual(buildNeTExFiles(input())[1]);
  });

  it('with datasets but nothing in both: inBoth is empty, and without datasets the result is exactly as before', () => {
    const plain = /** @type {any} */ (buildDelivery({ ...goldenInputs().probe }, [readExternal('nplan.zip', nplanDataset().files, 'TST', '2026-11-01')], { today: '2026-11-01' }));
    expect(plain.inBoth).toEqual([]);
    expect(buildDelivery(input(), [])).toEqual({ files: buildNeTExFiles(input()), issues: [] });
  });
});

describe('a merge entry that is not a set of picks (review of 163 part 2)', () => {
  it('a hand-edited "merge": { id: true } is no merge: the organisation still waits for the user', () => {
    const r = /** @type {any} */ (build([orgDs({ merge: /** @type {any} */ ({ [AUTH]: true, [OPER]: {} }) })]));
    expect(r.files).toEqual([]);
    expect(codes(r).filter((c) => c === 'ext-merge')).toEqual(['ext-merge']);
    expect(r.inBoth.find((/** @type {any} */ x) => x.id === AUTH).merged).toBe(false);
  });
  it('a list is no merge either', () => {
    const r = /** @type {any} */ (build([orgDs({ merge: /** @type {any} */ ({ [AUTH]: [], [OPER]: {} }) })]));
    expect(r.files).toEqual([]);
  });
});

describe('the Entur fields of a transport organisation, end to end (review of 163 part 2)', () => {
  it('a dataset Operator with CustomerServiceContactDetails and OperatorActivities merges, and the shared file is in XSD order', () => {
    const oper = '<Name>Eksempel Buss AS</Name><OrganisationType>operator</OrganisationType><OperatorActivities>passenger</OperatorActivities><CustomerServiceContactDetails><Email>kundeservice@example.org</Email></CustomerServiceContactDetails>';
    const r = /** @type {any} */ (build([withMerge({ operator: oper })]));
    expect(codes(r)).not.toContain('ext-conflict');
    expect(r.files.length).toBeGreaterThan(0);
    const shared = sharedOf(r);
    const op = /** @type {string} */ (new RegExp(`<Operator id="${OPER}"[\\s\\S]*?</Operator>`).exec(shared)?.[0]);
    expect(op).toContain('<OperatorActivities>passenger</OperatorActivities>');
    expect(op).toContain('<CustomerServiceContactDetails>');
    expect(op.indexOf('<OrganisationType>')).toBeLessThan(op.indexOf('<OperatorActivities>'));
    expect(op.indexOf('<OperatorActivities>')).toBeLessThan(op.indexOf('<CustomerServiceContactDetails>'));
  });
});
