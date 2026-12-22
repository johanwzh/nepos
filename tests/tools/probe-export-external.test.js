// The export probe on a delivery with external datasets (backlog 163, spec §7).
import { describe, it, expect } from 'vitest';
import { probeExport } from '../../tools/probe-export/checks.js';
import { buildNeTExFiles, buildDelivery } from '../../src/core/netex/export.js';
import { readExternal } from '../../src/core/netex/external.js';
import { nplanDataset } from '../fixtures/external/nplan.js';
import { probeInput, probeErn, probeCalendars, goldenInputs } from '../fixtures/export-inputs.js';

const raw = (/** @type {any} */ o) => nplanDataset(o);
const read = (/** @type {any} */ d, name = 'nplan.zip') => readExternal(name, d.files, 'TST', '2026-11-01');
/** @param {any} [o] @param {{ exported?: boolean }} [ext] */
function setup(o, ext = {}) {
  const d = raw(o);
  const r = buildDelivery(probeInput(), [read(d)], { today: '2026-11-01' });
  expect(r.files.length).toBeGreaterThan(0);
  const files = new Map(r.files.map((f) => [f.name, f.xml]));
  const external = [{ name: 'nplan.zip', exported: ext.exported ?? true, files: new Map(d.files.map((f) => [f.name, f.text])) }];
  const project = { codespace: 'TST', routes: [{ code: '50', text: probeErn }], calendars: probeCalendars, external };
  return { files, project, d };
}

describe('the probe with an external dataset', () => {
  it('a merged delivery probes clean, and counts what it carries', () => {
    const { files, project } = setup();
    const { errors, stats } = probeExport({ files, project });
    expect(errors).toEqual([]);
    expect(stats.external).toHaveLength(1);
    expect(stats.external[0]).toMatchObject({ name: 'nplan.zip', lineFiles: 1, lines: 1 });
    expect(stats.external[0].merged).toBeGreaterThan(10);
    expect(stats.journeys).toBe(5); // Nepos's own trips only; the dataset's are not checked trip by trip
    expect(stats.expected).toBe(5);
  });

  it('a changed byte in a dataset line file is an error', () => {
    const { files, project } = setup();
    const name = /** @type {string} */ ([...files.keys()].find((n) => n.includes('Ekstern')));
    files.set(name, /** @type {string} */ (files.get(name)).replace('<DepartureTime>08:00:00', '<DepartureTime>08:01:00'));
    expect(probeExport({ files, project }).errors.some((e) => e.includes('its line file') && e.includes('Ekstern'))).toBe(true);
  });

  it("a dataset item missing from the shared file is an error", () => {
    const { files, project } = setup();
    const sh = /** @type {string} */ (files.get('_TST-shared.xml'));
    files.set('_TST-shared.xml', sh.replace(/<DestinationDisplay version="1" id="TST:DestinationDisplay:1">[\s\S]*?<\/DestinationDisplay>/, ''));
    expect(probeExport({ files, project }).errors.some((e) => e.includes('TST:DestinationDisplay:1') && e.includes('not in the shared file'))).toBe(true);
  });

  it('a dataset item changed in the shared file is an error', () => {
    const { files, project } = setup();
    const sh = /** @type {string} */ (files.get('_TST-shared.xml'));
    files.set('_TST-shared.xml', sh.replace('<FrontText>Sentrum</FrontText>', '<FrontText>Annet</FrontText>'));
    expect(probeExport({ files, project }).errors.some((e) => e.includes('TST:DestinationDisplay:1') && e.includes('differs'))).toBe(true);
  });

  it('a dataset common file left in the delivery is an error', () => {
    const { files, project, d } = setup();
    files.set(d.files[0].name, d.files[0].text);
    expect(probeExport({ files, project }).errors.some((e) => e.includes('is in the export as a file'))).toBe(true);
  });

  it('a Network outside additionalNetworks is an error', () => {
    const { files, project } = setup();
    const sh = /** @type {string} */ (files.get('_TST-shared.xml'));
    const net = /<Network version="1" id="TST:Network:1">[\s\S]*?<\/Network>/.exec(sh)?.[0] ?? '';
    files.set('_TST-shared.xml', sh.replace(`<additionalNetworks>\n    ${net}`, `<additionalNetworks>`).replace(net, '').replace('</additionalNetworks>', `${net}</additionalNetworks>`));
    // moved within additionalNetworks: still fine; now take it out of additionalNetworks into a destinationDisplays-free place
    const moved = /** @type {string} */ (files.get('_TST-shared.xml')).replace(net, '').replace('<destinationDisplays>', `<routes>${net}</routes><destinationDisplays>`);
    files.set('_TST-shared.xml', moved);
    expect(probeExport({ files, project }).errors.some((e) => e.includes('TST:Network:1'))).toBe(true);
  });

  it('containers of the merged shared file out of XSD order are an error (review of 163)', () => {
    const { files, project } = setup();
    expect(probeExport({ files, project }).errors).toEqual([]);
    const sh = /** @type {string} */ (files.get('_TST-shared.xml'));
    const block = /<additionalNetworks>[\s\S]*?<\/additionalNetworks>/.exec(sh)?.[0] ?? '';
    expect(block).not.toBe('');
    files.set('_TST-shared.xml', sh.replace(block, '').replace('</stopAssignments>', `</stopAssignments>${block}`));
    expect(probeExport({ files, project }).errors.some((e) => e.includes('XSD order') && e.includes('ServiceFrame'))).toBe(true);
  });

  it('a DatedServiceJourneyRef left in a line file is an error', () => {
    const { files, project } = setup();
    const name = /** @type {string} */ ([...files.keys()].find((n) => n.includes('Ekstern')));
    files.set(name, /** @type {string} */ (files.get(name)).replace('</DatedServiceJourney>', '<DatedServiceJourneyRef ref="TST:DatedServiceJourney:1" version="1"/></DatedServiceJourney>'));
    expect(probeExport({ files, project }).errors.some((e) => e.includes('DatedServiceJourneyRef'))).toBe(true);
  });

  it('a dataset switched to Not exported is not checked', () => {
    const { files, project } = setup({}, { exported: false });
    // its files are in the export but the project says the dataset is not exported: its trips then count as unknown ones
    const { stats } = probeExport({ files, project });
    expect(stats.external).toEqual([]);
  });

  it('a Nepos export without datasets probes exactly as before', () => {
    const files = new Map(buildNeTExFiles(probeInput()).map((f) => [f.name, f.xml]));
    const project = { codespace: 'TST', routes: [{ code: '50', text: probeErn }], calendars: probeCalendars };
    const a = probeExport({ files, project });
    const b = probeExport({ files, project: { ...project, external: [] } });
    expect(a.errors).toEqual([]);
    expect(b).toEqual({ ...a, stats: { ...a.stats } });
    expect(a.stats.external).toEqual([]);
  });
});

describe('the probe and version="any" (review of 163)', () => {
  it('a merged delivery with a version="any" reference probes clean', () => {
    const { files, project } = setup({});
    const sh = /** @type {string} */ (files.get('_TST-shared.xml'));
    files.set('_TST-shared.xml', sh.replace('<AuthorityRef ref="TST:Authority:1" version="1"/>', '<AuthorityRef ref="TST:Authority:1" version="any"/>'));
    expect(probeExport({ files, project }).errors.filter((e) => e.includes('is version'))).toEqual([]);
  });
});

describe('the probe and a merged organisation (part 2)', () => {
  const AUTH = 'TST:Authority:aaaaaaaaaa1';
  const OPER = 'TST:Operator:bbbbbbbbbb2';
  const nogErn = probeErn.replace('#SEK;NOG:Authority:aaaaaaaaaa1;F;1;0;0;0', '#SEK;NOG:Authority:aaaaaaaaaa1;Eksempel fylkeskommune;1;0;0;0').replace('#SEK;NOG:Operator:bbbbbbbbbb2;B;0;1;0;0', '#SEK;NOG:Operator:bbbbbbbbbb2;Eksempel Buss AS;0;1;0;0');
  /** @param {{ authority?: string, merge?: Record<string, Record<string, string>> }} [o] */
  function orgSetup(o = {}) {
    const d = raw({ authorityId: AUTH, operatorId: OPER });
    d.files[0].text = d.files[0].text
      .replace(/<Authority [\s\S]*?<\/Authority>/, `<Authority version="1" id="${AUTH}">${o.authority ?? '<PrivateCode>100</PrivateCode><Name>Eksempel fylkeskommune</Name><OrganisationType>authority</OrganisationType>'}</Authority>`)
      .replace(/<Operator [\s\S]*?<\/Operator>/, `<Operator version="1" id="${OPER}"><Name>Eksempel Buss AS</Name><OrganisationType>operator</OrganisationType></Operator>`);
    const merge = o.merge ?? { [AUTH]: {}, [OPER]: {} };
    const input = goldenInputs().codespaceOrgs;
    const r = buildDelivery(input, [{ ...read(d), merge }], { today: '2026-11-01' });
    expect(r.files.length, JSON.stringify(r.issues)).toBeGreaterThan(0);
    const files = new Map(r.files.map((f) => [f.name, f.xml]));
    const external = [{ name: 'nplan.zip', exported: true, files: new Map(d.files.map((f) => [f.name, f.text])), merge }];
    const project = { codespace: 'TST', routes: [{ code: '50', text: nogErn }], calendars: probeCalendars, orgs: input.orgs, orgMode: /** @type {'codespace'} */ ('codespace'), external };
    return { files, project };
  }
  const errorsOf = (/** @type {ReturnType<typeof orgSetup>} */ s) => probeExport({ files: s.files, project: s.project }).errors;

  it('a merged export probes clean: one record per organisation, with what the dataset has', () => {
    expect(errorsOf(orgSetup())).toEqual([]);
  });

  it('a clash resolved either way probes clean', () => {
    const clash = '<Name>Eksempel fylkeskommune</Name><LegalName>Fylkeskommunen</LegalName><OrganisationType>authority</OrganisationType>';
    expect(errorsOf(orgSetup({ authority: clash, merge: { [AUTH]: { LegalName: 'dataset' }, [OPER]: {} } }))).toEqual([]);
    expect(errorsOf(orgSetup({ authority: clash, merge: { [AUTH]: { LegalName: 'nepos' }, [OPER]: {} } }))).toEqual([]);
  });

  it('a record that differs from the dataset with no merge entry for it is an error', () => {
    const s = orgSetup();
    s.project.external[0].merge = { [OPER]: {} };
    expect(errorsOf(s).some((e) => e.includes(AUTH) && e.includes('differs') && e.includes('merge'))).toBe(true);
  });

  it("a field of the dataset that the merged record lost is an error", () => {
    const s = orgSetup();
    const sh = /** @type {string} */ (s.files.get('_TST-shared.xml'));
    s.files.set('_TST-shared.xml', sh.replace('<PrivateCode>100</PrivateCode>', ''));
    expect(errorsOf(s).some((e) => e.includes(AUTH) && e.includes('PrivateCode') && e.includes('missing'))).toBe(true);
  });

  it("another value than the dataset's is an error unless the pick is Nepos's", () => {
    const clash = '<Name>Eksempel fylkeskommune</Name><LegalName>Fylkeskommunen</LegalName><OrganisationType>authority</OrganisationType>';
    const s = orgSetup({ authority: clash, merge: { [AUTH]: { LegalName: 'nepos' }, [OPER]: {} } });
    expect(errorsOf(s)).toEqual([]);
    s.project.external[0].merge = { [AUTH]: {}, [OPER]: {} };
    expect(errorsOf(s).some((e) => e.includes(AUTH) && e.includes('LegalName'))).toBe(true);
  });

  it('a record that is not in the shared file, or in it twice, is an error', () => {
    const s = orgSetup();
    const sh = /** @type {string} */ (s.files.get('_TST-shared.xml'));
    const op = new RegExp(`<Operator id="${OPER}"[\\s\\S]*?</Operator>`).exec(sh)?.[0] ?? '';
    expect(op).not.toBe('');
    s.files.set('_TST-shared.xml', sh.replace(op, ''));
    expect(errorsOf(s).some((e) => e.includes(OPER) && e.includes('not in the shared file'))).toBe(true);
    s.files.set('_TST-shared.xml', sh.replace(op, `${op}\n${op}`));
    expect(errorsOf(s).some((e) => e.includes(OPER))).toBe(true);
  });
});

describe('the probe with two datasets that hold one organisation (review of 163 part 2)', () => {
  const AUTH = 'TST:Authority:aaaaaaaaaa1';
  const OPER = 'TST:Operator:bbbbbbbbbb2';
  const nogErn = probeErn.replace('#SEK;NOG:Authority:aaaaaaaaaa1;F;1;0;0;0', '#SEK;NOG:Authority:aaaaaaaaaa1;Eksempel fylkeskommune;1;0;0;0').replace('#SEK;NOG:Operator:bbbbbbbbbb2;B;0;1;0;0', '#SEK;NOG:Operator:bbbbbbbbbb2;Eksempel Buss AS;0;1;0;0');
  /** @param {string} short */
  const dataset = (short) => {
    const d = raw({ authorityId: AUTH, operatorId: OPER });
    d.files[0].text = d.files[0].text
      .replace(/<Authority [\s\S]*?<\/Authority>/, `<Authority version="1" id="${AUTH}"><Name>Eksempel fylkeskommune</Name><ShortName>${short}</ShortName><OrganisationType>authority</OrganisationType></Authority>`)
      .replace(/<Operator [\s\S]*?<\/Operator>/, `<Operator version="1" id="${OPER}"><Name>Eksempel Buss AS</Name><OrganisationType>operator</OrganisationType></Operator>`);
    return d;
  };
  function setup2() {
    const a = dataset('A'), b = dataset('B');
    // b.zip is another dataset: all its ids are its own, but the two organisations (an id in the dataset's lines carries the codespace's number)
    for (const f of b.files) f.text = f.text.replace(/(TST:(?!Authority:|Operator:)\w+:)(?=[\w-])/g, '$1b');
    const mergeA = { [AUTH]: {}, [OPER]: {} };
    const mergeB = { [AUTH]: { ShortName: 'dataset' }, [OPER]: {} };
    const input = goldenInputs().codespaceOrgs;
    const r = buildDelivery(input, [{ ...read(a, 'a.zip'), merge: mergeA }, { ...read(b, 'b.zip'), merge: mergeB }], { today: '2026-11-01' });
    expect(r.files.length, JSON.stringify(r.issues)).toBeGreaterThan(0);
    const files = new Map(r.files.map((f) => [f.name, f.xml]));
    const external = [
      { name: 'a.zip', exported: true, files: new Map(a.files.map((f) => [f.name, f.text])), merge: mergeA },
      { name: 'b.zip', exported: true, files: new Map(b.files.map((f) => [f.name, f.text])), merge: mergeB },
    ];
    const project = { codespace: 'TST', routes: [{ code: '50', text: nogErn }], calendars: probeCalendars, orgs: input.orgs, orgMode: /** @type {'codespace'} */ ('codespace'), external };
    return { files, project };
  }

  it("the later dataset's pick is the shared value: not an error for the earlier dataset, which has another value there", () => {
    const { files, project } = setup2();
    expect(/** @type {string} */ (files.get('_TST-shared.xml'))).toContain('<ShortName>B</ShortName>');
    expect(probeExport({ files, project }).errors).toEqual([]);
  });

  it('a value that is none of the datasets\' and not Nepos\'s pick is still an error', () => {
    const { files, project } = setup2();
    files.set('_TST-shared.xml', /** @type {string} */ (files.get('_TST-shared.xml')).replace('<ShortName>B</ShortName>', '<ShortName>C</ShortName>'));
    expect(probeExport({ files, project }).errors.some((e) => e.includes(AUTH) && e.includes('ShortName'))).toBe(true);
  });
});
