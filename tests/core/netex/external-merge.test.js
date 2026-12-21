// Merging external datasets into the delivery (backlog 163, spec §3 and §4).
import { describe, it, expect } from 'vitest';
import { buildNeTExFiles, buildDelivery } from '../../../src/core/netex/export.js';
import { mergeShared, planFiles, lineFileNames, CONTAINER_ORDER } from '../../../src/core/netex/external-merge.js';
import { readExternal, scanIds, scanRefs } from '../../../src/core/netex/external.js';
import { findFrames, children } from '../../../src/core/netex/xml-slice.js';
import { nplanDataset } from '../../fixtures/external/nplan.js';
import { probeInput } from '../../fixtures/export-inputs.js';
import { projectCopy } from '../../fixtures/orgs.js';

/** @param {any} [o] @param {string} [name] */
const ds = (o, name = 'nplan.zip') => { const d = nplanDataset(o); return readExternal(name, d.files, 'TST', '2026-11-01'); };
const build = (/** @type {any[]} */ datasets, /** @type {any} */ extra = {}) => buildDelivery({ ...probeInput(), ...extra }, datasets, { today: '2026-11-01' });
const sharedOf = (/** @type {{ files: { name: string, xml: string }[] }} */ r) => r.files[0].xml;
const count = (/** @type {string} */ s, /** @type {RegExp} */ re) => (s.match(re) ?? []).length;
const codes = (/** @type {{ issues: any[] }} */ r) => r.issues.map((i) => i.code);

describe('buildDelivery', () => {
  it('without datasets is buildNeTExFiles, untouched', () => {
    const r = buildDelivery(probeInput(), []);
    expect(r.issues).toEqual([]);
    expect(r.files).toEqual(buildNeTExFiles(probeInput()));
  });

  it("merges the dataset's shared data into Nepos's shared file and adds its line file, upgraded", () => {
    const r = build([ds()]);
    expect(codes(r).filter((c) => c !== 'ext-upgraded')).toEqual([]);
    const shared = sharedOf(r);
    // One copy of each OperatingDay the two share (the dataset's, version 0); Nepos's other days stay
    expect(count(shared, /id="TST:OperatingDay:2026-11-02"/g)).toBe(1);
    expect(shared).toMatch(/<OperatingDay version="0" id="TST:OperatingDay:2026-11-02">/);
    expect(shared).toMatch(/<OperatingDay version="0" id="TST:OperatingDay:2026-11-03">/);
    expect(count(shared, /<OperatingDay /g) + count(shared, /<OperatingDay\r?\n/g)).toBe(14);
    expect(shared).toContain('id="TST:OperatingDay:2026-11-15"');
    // The Network sits in additionalNetworks; organisations in the ResourceFrame
    expect(shared).toMatch(/<additionalNetworks>[\s\S]*<Network version="1" id="TST:Network:1">[\s\S]*<\/additionalNetworks>/);
    expect(shared).toMatch(/<organisations>[\s\S]*TST:Authority:1[\s\S]*TST:Operator:1[\s\S]*<\/organisations>/);
    const ids = scanIds(shared).map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    // The dataset's common file is not a file of the delivery; its line file is, upgraded
    expect(r.files.map((f) => f.name)).toEqual(['_TST-shared.xml', 'TST-Line-50.xml', 'TST_TST-Line-7_7_Ekstern.xml']);
    const line = r.files[2].xml;
    expect(line).toContain('NO-NeTEx-networktimetable:1.6');
    expect(line).toContain('replacedJourneys');
    expect(line).not.toContain('<DatedServiceJourneyRef');
    // Nepos's own line file is exactly as before
    expect(r.files[1]).toEqual(buildNeTExFiles(probeInput())[1]);
    expect(r.files[0].xml).not.toBe(buildNeTExFiles(probeInput())[0].xml);
  });

  it("the dataset's items are placed as they are, and the shared file stays well placed (order lists)", () => {
    const d = ds();
    const shared = sharedOf(build([d]));
    for (const el of ['<DestinationDisplay version="1" id="TST:DestinationDisplay:1">', '<PassengerStopAssignment order="1" version="1" id="TST:PassengerStopAssignment:1">']) expect(shared).toContain(el);
    // every container is in the XSD order within its frame
    const fr = findFrames(shared);
    for (const f of fr.frames) {
      const order = CONTAINER_ORDER[f.local];
      const names = children(shared, f.innerStart, f.innerEnd).map((c) => c.local);
      const idx = names.map((n) => order.indexOf(n));
      expect(idx.every((v) => v >= 0), `${f.local}: ${names}`).toBe(true);
      expect([...idx].sort((a, b) => a - b), `${f.local}: ${names}`).toEqual(idx);
    }
  });

  it('several new containers in one frame come out in XSD order, whether they go before or after a container Nepos has (review of 163)', () => {
    const d = ds({
      serviceExtra: `
          <routePoints>
            <RoutePoint version="1" id="TST:RoutePoint:90">
              <projections>
                <PointProjection version="1" id="TST:PointProjection:90">
                  <ProjectedPointRef ref="TST:ScheduledStopPoint:1"/>
                </PointProjection>
              </projections>
            </RoutePoint>
          </routePoints>
          <lines>
            <Line version="1" id="TST:Line:90">
              <Name>Felles</Name>
              <TransportMode>bus</TransportMode>
            </Line>
          </lines>`,
      calendarExtra: `
          <dayTypes>
            <DayType version="1" id="TST:DayType:90"/>
          </dayTypes>
          <operatingPeriods>
            <UicOperatingPeriod version="1" id="TST:UicOperatingPeriod:90">
              <FromOperatingDayRef ref="TST:OperatingDay:2026-11-02"/>
              <ToOperatingDayRef ref="TST:OperatingDay:2026-11-03"/>
              <ValidDayBits>11</ValidDayBits>
            </UicOperatingPeriod>
          </operatingPeriods>
          <dayTypeAssignments>
            <DayTypeAssignment order="1" version="1" id="TST:DayTypeAssignment:90">
              <OperatingDayRef ref="TST:OperatingDay:2026-11-02"/>
              <DayTypeRef ref="TST:DayType:90"/>
            </DayTypeAssignment>
          </dayTypeAssignments>`,
    });
    expect(d.issues.filter((i) => i.level === 'error')).toEqual([]);
    const r = build([d]);
    expect(codes(r).filter((c) => c !== 'ext-upgraded')).toEqual([]);
    const shared = sharedOf(r);
    /** @type {Record<string, string[]>} */
    const got = {};
    for (const f of findFrames(shared).frames) {
      const order = CONTAINER_ORDER[f.local];
      const names = children(shared, f.innerStart, f.innerEnd).map((c) => c.local);
      got[f.local] = names;
      const idx = names.map((n) => order.indexOf(n));
      expect(idx.every((v) => v >= 0), `${f.local}: ${names}`).toBe(true);
      expect([...idx].sort((a, b) => a - b), `${f.local}: ${names}`).toEqual(idx);
    }
    expect(got.ServiceFrame).toEqual(expect.arrayContaining(['additionalNetworks', 'routePoints', 'lines']));
    expect(got.ServiceCalendarFrame).toEqual(['dayTypes', 'operatingDays', 'operatingPeriods', 'dayTypeAssignments']);
    // and nothing was lost on the way
    for (const id of ['TST:RoutePoint:90', 'TST:Line:90', 'TST:DayType:90', 'TST:UicOperatingPeriod:90', 'TST:DayTypeAssignment:90']) expect(shared).toContain(`id="${id}"`);
  });

  it("an item using a namespace prefix Nepos's file does not declare is ext-unsupported, one that declares it itself or uses gml is fine (review of 163)", () => {
    const withPrefix = (/** @type {string} */ item, /** @type {string} */ root) => {
      const d = nplanDataset();
      d.files[0].text = d.files[0].text.replace('<PublicationDelivery ', `<PublicationDelivery ${root} `).replace('<FrontText>Sentrum</FrontText>', item);
      return readExternal('p.zip', d.files, 'TST', '2026-11-01');
    };
    const bad = build([withPrefix('<FrontText xsi:type="x">Sentrum</FrontText>', 'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"')]);
    expect(codes(bad)).toContain('ext-unsupported');
    expect(bad.issues.find((i) => i.code === 'ext-unsupported')?.detail).toContain('xsi');
    expect(bad.files).toEqual([]);
    const el = build([withPrefix('<FrontText>Sentrum<siri:Extra/></FrontText>', 'xmlns:siri="http://www.siri.org.uk/siri"')]);
    expect(el.issues.find((i) => i.code === 'ext-unsupported')?.detail).toContain('siri');
    const own = build([withPrefix('<FrontText xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:type="x">Sentrum</FrontText>', '')]);
    expect(codes(own)).not.toContain('ext-unsupported');
    const gml = build([withPrefix('<FrontText gml:id="g1">Sentrum</FrontText>', '')]);
    expect(codes(gml)).not.toContain('ext-unsupported');
    const none = build([withPrefix('<FrontText>Sentrum: nord</FrontText>', '')]);
    expect(codes(none)).not.toContain('ext-unsupported');
  });

  it('a reference with version="any" is not a version conflict (review of 163)', () => {
    const d = nplanDataset();
    d.files[0].text = d.files[0].text.replace('<AuthorityRef ref="TST:Authority:1" version="1"/>', '<AuthorityRef ref="TST:Authority:1" version="any"/>');
    const r = build([readExternal('any.zip', d.files, 'TST', '2026-11-01')]);
    expect(codes(r)).not.toContain('ext-conflict');
    expect(sharedOf(r)).toContain('<AuthorityRef ref="TST:Authority:1" version="any"/>');
  });

  it('the same Authority with the same data is one copy and Nepos keeps its reference', () => {
    // Nepos writes NOG:Authority:aaaaaaaaaa1 only with orgs of its own; make the dataset carry the same (name and type equal)
    const input = { ...probeInput() };
    const base = buildNeTExFiles(input)[0].xml;
    const nepos = /<Authority id="NOG:Authority:aaaaaaaaaa1" version="1">[\s\S]*?<\/Authority>/.exec(base)?.[0] ?? '';
    expect(nepos).not.toBe('');
    const same = nplanDataset({ authorityId: 'NOG:Authority:aaaaaaaaaa1', extraCommon: '' });
    same.files[0].text = same.files[0].text.replace(/<Authority [\s\S]*?<\/Authority>/, `<Authority version="7" id="NOG:Authority:aaaaaaaaaa1"><Name>F</Name><OrganisationType>authority</OrganisationType></Authority>`).replace('<AuthorityRef ref="NOG:Authority:aaaaaaaaaa1" version="1"/>', '<AuthorityRef ref="NOG:Authority:aaaaaaaaaa1" version="7"/>');
    const r = build([readExternal('nplan.zip', same.files, 'TST', '2026-11-01')]);
    expect(codes(r)).not.toContain('ext-conflict');
    const shared = sharedOf(r);
    expect(count(shared, /id="NOG:Authority:aaaaaaaaaa1"/g)).toBe(1);
    expect(shared).toContain('version="7" id="NOG:Authority:aaaaaaaaaa1"');
    // Nepos's versioned references to it lose the version (it is 7 now)
    expect(shared).toMatch(/id="TST:Network:authority-NOG-Authority-aaaaaaaaaa1" version="1">\s*<Name>F<\/Name>\s*<AuthorityRef ref="NOG:Authority:aaaaaaaaaa1"\/>/);
    expect(scanRefs(shared).filter((x) => x.ref === 'NOG:Authority:aaaaaaaaaa1').map((x) => x.versioned).sort()).toEqual([false, true]);
  });

  it('the same id with different data is a conflict and no files are written', () => {
    const r = build([ds({ operatingDayDate: '2026-11-02' })].map((d) => {
      d.files[0].text = d.files[0].text.replace('<CalendarDate>2026-11-02</CalendarDate>', '<CalendarDate>2026-11-09</CalendarDate>');
      return d;
    }));
    expect(codes(r)).toContain('ext-conflict');
    expect(r.files).toEqual([]);
  });

  it("a dataset assignment giving one of Nepos's stop points another Quay is a conflict", () => {
    const d = nplanDataset();
    // the dataset holds the same stop point as Nepos (same data: one copy), but assigns it another Quay
    d.files[0].text = d.files[0].text.replace('</scheduledStopPoints>', `<ScheduledStopPoint version="1" id="TST:ScheduledStopPoint:NSR-Quay-1"><Name>A</Name></ScheduledStopPoint></scheduledStopPoints>`)
      .replace('</stopAssignments>', `<PassengerStopAssignment order="9" version="1" id="TST:PassengerStopAssignment:9"><ScheduledStopPointRef ref="TST:ScheduledStopPoint:NSR-Quay-1" version="1"/><QuayRef ref="NSR:Quay:99"/></PassengerStopAssignment></stopAssignments>`);
    const r = build([readExternal('n.zip', d.files, 'TST', '2026-11-01')]);
    expect(codes(r)).toContain('ext-conflict');
    expect(r.issues.find((i) => i.code === 'ext-conflict')?.detail).toContain('NSR:Quay:99');
  });

  it('a frame child it cannot place is ext-unsupported', () => {
    const r = build([ds({ frameExtra: '\n          <Name>Eksterne</Name>' })]);
    expect(codes(r)).toContain('ext-unsupported');
    expect(r.files).toEqual([]);
  });

  it('FrameDefaults: Nordic defaults alone give nothing, other values a warning', () => {
    const nordic = '\n      <FrameDefaults><DefaultLocale><TimeZone>Europe/Oslo</TimeZone></DefaultLocale><DefaultLocationSystem>4326</DefaultLocationSystem></FrameDefaults>';
    expect(codes(build([ds({ frameDefaults: nordic })]))).not.toContain('ext-defaults');
    const sv = '\n      <FrameDefaults><DefaultLocale><TimeZone>Europe/Oslo</TimeZone><DefaultLanguage>sv</DefaultLanguage></DefaultLocale></FrameDefaults>';
    const r = build([ds({ frameDefaults: sv })]);
    expect(r.issues.find((i) => i.code === 'ext-defaults')).toMatchObject({ level: 'warning', detail: 'DefaultLanguage sv' });
    expect(r.files.length).toBe(3);
  });

  it('a SiteFrame goes in whole, after Nepos frames', () => {
    const shared = sharedOf(build([ds({ siteFrame: true })]));
    expect(shared).toContain('<SiteFrame version="1" id="TST:SiteFrame:1">');
    expect(shared).toContain('<FlexibleStopPlace version="1" id="TST:FlexibleStopPlace:1">');
    expect(shared.indexOf('<SiteFrame')).toBeGreaterThan(shared.indexOf('<ServiceCalendarFrame'));
  });

  it('a SiteFrame with the last container of the XSD order (siteFacilitySets) is known (review of 163)', () => {
    const d = ds({ siteFrame: true, siteExtra: '\n          <siteFacilitySets>\n            <SiteFacilitySet version="1" id="TST:SiteFacilitySet:1"/>\n          </siteFacilitySets>' });
    expect(d.issues.filter((i) => i.level === 'error')).toEqual([]);
    const r = build([d]);
    expect(codes(r)).not.toContain('ext-unsupported');
    expect(sharedOf(r)).toContain('id="TST:SiteFacilitySet:1"');
  });

  it("the CompositeFrame gets the dataset's codespaces and a widened validity", () => {
    const d = nplanDataset({ codespace: 'TST' });
    d.files[0].text = d.files[0].text.replace('</codespaces>', '<Codespace id="xyz"><Xmlns>XYZ</Xmlns><XmlnsUrl>http://x</XmlnsUrl></Codespace></codespaces>').replace('2026-11-15T23:59:59', '2026-12-31T23:59:59');
    const shared = sharedOf(build([readExternal('n.zip', d.files, 'TST', '2026-11-01')]));
    expect(shared).toContain('<Xmlns>XYZ</Xmlns>');
    expect(count(shared, /<Xmlns>NSR<\/Xmlns>/g)).toBe(1);
    expect(shared).toMatch(/<ToDate>2026-12-31T00:00:00<\/ToDate>/);
  });

  it('two datasets with the same shared items give one copy each; a dataset line file named like a Nepos file is renamed', () => {
    const a = ds({}, 'a.zip');
    const nb = nplanDataset({ lineId: 'TST:Line:8', publicCode: '8' });
    nb.files[1].text = nb.files[1].text.replace(/TST:(ServiceJourney|JourneyPattern|Route|DatedServiceJourney|TimetabledPassingTime|StopPointInJourneyPattern|PointOnRoute|TimetableFrame|ServiceFrame|CompositeFrame|AvailabilityCondition):(\d)/g, 'TST:$1:b$2');
    const b = readExternal('b.zip', nb.files, 'TST', '2026-11-01');
    // b's line file is named after a's: renamed -2; the items they share merge
    const r = build([a, b]);
    expect(codes(r)).not.toContain('ext-conflict');
    const ids = scanIds(sharedOf(r)).map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(r.files.map((f) => f.name).slice(2)).toEqual(['TST_TST-Line-7_7_Ekstern.xml', 'TST_TST-Line-7_7_Ekstern-2.xml']);
  });
});

describe('planFiles', () => {
  const own = () => buildNeTExFiles(probeInput());
  const plan = (/** @type {any[]} */ datasets, /** @type {any} */ extra = {}) => planFiles({ own: own(), datasets, codespace: 'TST', ...extra });
  it('a dataset line with the id of a Nepos line is an error', () => {
    expect(plan([ds({ lineId: 'TST:Line:50' })]).issues.map((i) => i.code)).toContain('ext-line-clash');
  });
  it('the same public code is a warning only', () => {
    const r = plan([ds({ publicCode: '50' })]);
    expect(r.issues.find((i) => i.code === 'ext-public-code')?.level).toBe('warning');
    expect(r.issues.some((i) => i.level === 'error')).toBe(false);
  });
  it('an id in a Nepos line file and in the dataset is a clash, an exempt element is not', () => {
    const d = nplanDataset();
    d.files[1].text = d.files[1].text.replace('id="TST:JourneyPattern:7"', 'id="TST:ServiceJourney:50-0-2-0"');
    expect(plan([readExternal('n.zip', d.files, 'TST', '2026-11-01')]).issues.map((i) => i.code)).toContain('ext-clash');
    const e = nplanDataset();
    e.files[1].text = e.files[1].text.replace('id="TST:RoutePoint:1"', 'id="TST:RoutePoint:NSR-Quay-1"');
    expect(plan([readExternal('n.zip', e.files, 'TST', '2026-11-01')]).issues.map((i) => i.code)).not.toContain('ext-clash');
  });
  it('two datasets with the same line-file id clash', () => {
    const a = ds({}, 'a.zip'), b = ds({}, 'b.zip');
    // b's ServiceJourney id is a's too (line files of both)
    expect(plan([a, b]).issues.map((i) => i.code)).toContain('ext-clash-datasets');
  });
  it("a dataset Operator that is a company's incoming id while Nepos exports it under another id warns", () => {
    const orgs = projectCopy().map((c) => c.operator ? { ...c, operator: { ...c.operator, incoming: ['TST:Operator:1'] } } : c);
    const r = plan([ds()], { orgs, orgMode: 'nog' });
    expect(r.issues.find((i) => i.code === 'ext-same-org')).toMatchObject({ level: 'warning', dataset: 'nplan.zip' });
    expect(r.issues.find((i) => i.code === 'ext-same-org')?.detail).toContain('TST:Operator:1');
  });
});

describe('lineFileNames', () => {
  it('keeps free names and numbers taken ones', () => {
    expect(lineFileNames(['_TST-shared.xml', 'TST-Line-50.xml'], [{ name: 'a', lineFiles: ['TST-Line-50.xml', 'x.xml'] }, { name: 'b', lineFiles: ['x.xml'] }]).map((n) => n.name))
      .toEqual(['TST-Line-50-2.xml', 'x.xml', 'x-2.xml']);
  });
});

describe('mergeShared', () => {
  it('with an unreadable common file gives no text', () => {
    const r = mergeShared({ shared: buildNeTExFiles(probeInput())[0].xml, datasets: [{ name: 'n', commons: [{ name: '_x.xml', text: '<Foo/>' }] }] });
    expect(r.text).toBeNull();
    expect(r.issues[0].code).toBe('ext-not-netex');
  });
});
