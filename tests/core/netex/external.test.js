// Reading, checking and upgrading an external dataset (backlog 163, spec §2 and §5).
import { describe, it, expect } from 'vitest';
import { scanIds, scanRefs, readExternal, upgradeTo116, deliveryVersion, EXTERNAL_CODES } from '../../../src/core/netex/external.js';
import { nplanDataset } from '../../fixtures/external/nplan.js';
import { NETEX_PROFILE } from '../../../src/core/netex/xml.js';
import { STRINGS } from '../../../src/i18n/strings.js';

/** @param {any} [o] @param {string} [cs] */
const read = (o, cs = 'TST', today = '2026-11-01') => { const d = nplanDataset(o); return readExternal(d.name, d.files, cs, today); };
const codes = (/** @type {any} */ d) => d.issues.map((/** @type {any} */ i) => i.code);

describe('scanning ids and refs', () => {
  it('finds ids whatever the attribute order and quote style, and skips gml:id and Codespace', () => {
    const xml = `<?xml version='1.0'?><A><B version="1" id="X:B:1"/><C id='X:C:2' version='1'><gml:Pos gml:id="X_g"/><Codespace id="x"/></C></A>`;
    expect(scanIds(xml)).toEqual([{ id: 'X:B:1', el: 'B' }, { id: 'X:C:2', el: 'C' }]);
  });
  it('finds refs and whether they carry a version, with a > inside a value', () => {
    expect(scanRefs(`<A><R version="1" ref="X:B:1"/><S ref='X:C:2'/><T note="a>b" ref="X:D:3"/></A>`))
      .toEqual([{ ref: 'X:B:1', el: 'R', versioned: true }, { ref: 'X:C:2', el: 'S', versioned: false }, { ref: 'X:D:3', el: 'T', versioned: false }]);
  });
  it('reads the delivery version past an XML declaration in single quotes', () => {
    expect(deliveryVersion(`<?xml version='1.0' encoding='UTF-8'?><PublicationDelivery xmlns="x" version="1.16:NO-NeTEx-networktimetable:1.6">`)).toBe('1.16:NO-NeTEx-networktimetable:1.6');
  });
});

describe('readExternal', () => {
  it('a clean 1.15 dataset has only the upgrade note; lines, period and files are read', () => {
    const d = read();
    expect(codes(d)).toEqual(['ext-upgraded']);
    expect(d.issues[0].level).toBe('warning');
    expect(d.issues[0].dataset).toBe('nplan.zip');
    expect(d.files.map((f) => [f.name, f.common])).toEqual([['_TST_flexible_shared_data.xml', true], ['TST_TST-Line-7_7_Ekstern.xml', false]]);
    expect(d.lines).toEqual([{ id: 'TST:Line:7', publicCode: '7', name: 'Sentrum - Flyplassen', file: 'TST_TST-Line-7_7_Ekstern.xml' }]);
    expect(d.period).toEqual({ from: '2026-11-02', to: '2026-11-15' });
    expect(d.version).toBe('1.15:NO-NeTEx-networktimetable:1.5');
    expect(d.ids.get('TST:Operator:1')?.el).toBe('Operator');
  });
  it('1.16 gives no issues', () => { expect(read({ version: NETEX_PROFILE }).issues).toEqual([]); });
  it('an older version, 2.0 or another profile is an error', () => {
    for (const v of ['1.14:NO-NeTEx-networktimetable:1.4', '2.0:NO-NeTEx-networktimetable:1.0', '1.16:EPIP:1.0']) expect(codes(read({ version: v }))).toContain('ext-version');
  });
  it('ids outside the project codespace are an error, NOG ids are fine, and several are grouped', () => {
    expect(codes(read({}, 'XYZ'))).toContain('ext-codespace');
    const bad = read({}, 'XYZ').issues.find((i) => i.code === 'ext-codespace');
    expect(bad?.detail).toMatch(/\(\+\d+\)$/);
    expect(codes(read({ authorityId: 'NOG:Authority:x' }))).not.toContain('ext-codespace');
  });
  it('a reference into the codespace that resolves nowhere is an error; one to another codespace is not checked', () => {
    expect(codes(read({ operatorId: 'TST:Operator:1', extraCommon: '' }))).not.toContain('ext-unresolved');
    const d = nplanDataset();
    d.files[1].text = d.files[1].text.replace('OperatorRef ref="TST:Operator:1"', 'OperatorRef ref="TST:Operator:9"');
    const r = readExternal('n.zip', d.files, 'TST', '2026-11-01');
    expect(r.issues.find((i) => i.code === 'ext-unresolved')?.detail).toContain('TST:Operator:9');
  });
  it('the same id twice is an error, but not an element Antu exempts in a line file', () => {
    const d = nplanDataset();
    d.files[1].text = d.files[1].text.replace('id="TST:Route:7"', 'id="TST:Line:7"');
    expect(readExternal('n.zip', d.files, 'TST', '2026-11-01').issues.map((i) => i.code)).toContain('ext-duplicate');
    const e = nplanDataset();
    e.files[0].text = e.files[0].text.replace('<destinationDisplays>', '<routePoints><RoutePoint version="1" id="TST:RoutePoint:2"/></routePoints><destinationDisplays>');
    expect(readExternal('n.zip', e.files, 'TST', '2026-11-01').issues.map((i) => i.code)).not.toContain('ext-duplicate');
    // the same exempt id twice in one file is still an error
    const f = nplanDataset();
    f.files[1].text = f.files[1].text.replace('<routePoints>', '<routePoints><RoutePoint version="1" id="TST:RoutePoint:1"/>');
    expect(readExternal('n.zip', f.files, 'TST', '2026-11-01').issues.map((i) => i.code)).toContain('ext-duplicate');
  });
  it('a dataset that ended before today is a warning', () => {
    const r = read({}, 'TST', '2027-01-01');
    expect(r.issues.find((i) => i.code === 'ext-expired')).toMatchObject({ level: 'warning', detail: '2026-11-15' });
  });
  it('another encoding is an error, by declaration or by bytes', () => {
    const d = nplanDataset();
    d.files[1].text = d.files[1].text.replace('encoding="UTF-8"', 'encoding="ISO-8859-1"');
    expect(readExternal('n.zip', d.files, 'TST', '2026-11-01').issues.map((i) => i.code)).toContain('ext-encoding');
    const e = nplanDataset();
    const bytes = new Uint8Array([0x3c, 0x61, 0xe6, 0x3e]); // <aæ> in latin-1
    expect(readExternal('n.zip', [{ name: 'x.xml', bytes }, ...e.files], 'TST', '2026-11-01').issues.map((i) => i.code)).toContain('ext-encoding');
  });
  it('a byte order mark is dropped; a non-NeTEx file, two files of one name and an empty zip are errors', () => {
    const d = nplanDataset();
    d.files[0].text = '\uFEFF' + d.files[0].text;
    expect(readExternal('n.zip', d.files, 'TST', '2026-11-01').files[0].text.startsWith('<?xml')).toBe(true);
    expect(codes(readExternal('n.zip', [{ name: 'a.xml', text: '<Foo/>' }], 'TST', '2026-11-01'))).toContain('ext-not-netex');
    expect(codes(readExternal('n.zip', [{ name: 'a/x.xml', text: '<Foo/>' }, { name: 'b/x.xml', text: '<Foo/>' }], 'TST', '2026-11-01'))).toContain('ext-duplicate-file');
    expect(codes(readExternal('n.zip', [{ name: 'readme.txt', text: 'hi' }], 'TST', '2026-11-01'))).toEqual(['ext-empty']);
  });
  it('has a text for every code in both languages', () => {
    for (const lang of ['en', 'no']) for (const c of EXTERNAL_CODES) expect(/** @type {any} */ (STRINGS)[lang][`chk:${c}`], `${lang} ${c}`).toBeDefined();
  });
});

describe('upgradeTo116', () => {
  const dsj = () => nplanDataset().files[1].text;
  it('puts the replaced journey in replacedJourneys before OperatingDayRef and leaves no DatedServiceJourneyRef', () => {
    const out = upgradeTo116(dsj());
    expect(out).not.toContain('<DatedServiceJourneyRef');
    expect(out).toContain(`version="${NETEX_PROFILE}"`);
    const second = out.slice(out.indexOf('id="TST:DatedServiceJourney:2"'));
    expect(second).toMatch(/<ServiceJourneyRef [^>]*\/>\s*<replacedJourneys>\s*<DatedVehicleJourneyRef ref="TST:DatedServiceJourney:1" version="0"\/>\s*<\/replacedJourneys>\s*<OperatingDayRef/);
  });
  it('keeps every id and changes nothing else; a second call and a 1.16 file are unchanged', () => {
    const before = dsj(), out = upgradeTo116(before);
    expect(scanIds(out)).toEqual(scanIds(before));
    expect(upgradeTo116(out)).toBe(out);
    const v16 = nplanDataset({ version: NETEX_PROFILE }).files[1].text;
    expect(upgradeTo116(v16)).toBe(v16);
    expect(out.replace(/<replacedJourneys>[\s\S]*?<\/replacedJourneys>\s*/, '').replace(NETEX_PROFILE, '1.15:NO-NeTEx-networktimetable:1.5').length).toBeLessThan(before.length);
  });
  it('works without a ServiceJourneyRef, with a close tag and with several refs', () => {
    const x = `<PublicationDelivery version="1.15:NO-NeTEx-networktimetable:1.5"><DatedServiceJourney id="A"><OperatingDayRef ref="D"/><DatedServiceJourneyRef ref="a"></DatedServiceJourneyRef><DatedServiceJourneyRef ref="b"/></DatedServiceJourney></PublicationDelivery>`;
    const out = upgradeTo116(x);
    expect(out).toContain('<replacedJourneys><DatedVehicleJourneyRef ref="a"/><DatedVehicleJourneyRef ref="b"/></replacedJourneys><OperatingDayRef ref="D"/>');
  });
});
