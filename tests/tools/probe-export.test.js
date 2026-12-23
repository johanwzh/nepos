// The export probe (tools/probe-export): clean on Nepos's own export, and it catches what a broken export would get wrong.
import { describe, it, expect } from 'vitest';
import { probeExport } from '../../tools/probe-export/checks.js';
import { unzip } from '../../tools/probe-export/unzip.js';
import { buildNeTExFiles } from '../../src/core/netex/export.js';
import { buildZipCompressed } from '../../src/core/zip.js';
import { parseERN } from '../../src/core/ern/parse.js';
import { encodePolyline } from '../../src/routing/geometry.js';

// A trip from 23:00 that passes midnight, every hour for three hours (an interval block), a note, and an interchange
const text = [
  '#LEV;Test;TST', '#RUT;-1;50;A - C;;1;', '#SEK;NOG:Authority:aaaaaaaaaa1;F;1;0;0;0', '#SEK;NOG:Operator:bbbbbbbbbb2;B;0;1;0;0',
  '#DST;1;C;', '#TRA;A - C', '#PER;;;;;;', '#KAL;cal-1', '#TAB;0;;;;', '#TUR;0;D;0;0;0;0', '#INT;0;60;180', '#TUR;1;6;0;0;0;0',
  '#TRL;0;NSR:Quay:1;A;34;0;-1;-1;34;-1', '#TRC;0;2300;0;0;0;0;0', '#TRC;1;0700;0;0;0;0;0',
  '#TRL;1;NSR:Quay:2;B;34;0;-1;-1;34;-1', '#TRC;0;2340;0;0;1;0;1024', '#TRC;1;0710;0;0;0;0;0',
  '#TRL;2;NSR:Quay:3;C;34;0;-1;-1;34;-1', '#TRC;0;0010;1;0;0;0;0', '#TRC;1;0720;0;0;0;0;0',
  '#FOT;0;1;Stops on signal;nob', '#DSK;0;0;;1',
].join('\r\n') + '\r\n';
/** @type {import('../../src/core/calendars.js').Calendar[]} */
const calendars = [{ id: 'cal-1', name: 'November', ranges: [['20261102', '20261115']] }];
const project = { codespace: 'TST', routes: [{ code: '50', text }], calendars };
const exported = () => new Map(buildNeTExFiles({ codespace: 'TST', deliveryName: 'Test', routes: [{ code: '50', rs: parseERN(text) }], orgs: [], calendars }).map((f) => [f.name, f.xml]));
/** The export with one replacement in the line file. @param {RegExp | string} a @param {string} b */
const broken = (a, b) => {
  const files = exported();
  const name = /** @type {string} */ ([...files.keys()].find((n) => n.includes('-Line-')));
  const xml = /** @type {string} */ (files.get(name));
  const out = xml.replace(a, b);
  expect(out).not.toBe(xml);
  files.set(name, out);
  return files;
};

describe('the export probe', () => {
  it("finds nothing wrong in Nepos's own export, generated trips past midnight included", () => {
    const { errors, stats } = probeExport({ files: exported(), project });
    expect(errors).toEqual([]);
    expect(stats.journeys).toBe(5); // the parent, its three generated trips, the 07:00
    expect(stats.expected).toBe(5);
    expect(stats.startAfterMidnight).toBe(3); // 00:00, 01:00 and 02:00, on +1
    expect(stats.maxDayOffset).toBe(1);
    expect(stats.interchanges).toBe(1);
  });

  it('a line not exported (#EKS;0) is left out of what it expects (PRT VY190, 2026-11-01)', () => {
    const off = text.replace('#RUT;-1;50;A - C;;1;', '#RUT;-1;51;A - C;;1;\r\n#EKS;0');
    const { errors, stats } = probeExport({ files: exported(), project: { ...project, routes: [{ code: '50', text }, { code: '51', text: off }] } });
    expect(errors).toEqual([]);
    expect(stats.expected).toBe(5);
  });

  it('catches a wrong day offset', () => {
    const { errors } = probeExport({ files: broken('<DepartureDayOffset>1</DepartureDayOffset>', '<DepartureDayOffset>2</DepartureDayOffset>'), project });
    expect(errors.some((e) => /departs .*\+2 in the export/.test(e))).toBe(true);
  });

  it('catches a trip missing a day', () => {
    const { errors } = probeExport({ files: broken(/<DatedServiceJourney [\s\S]*?<\/DatedServiceJourney>/, ''), project });
    expect(errors.some((e) => e.includes('operating days differ — 1 missing'))).toBe(true);
  });

  it('catches a reference to nothing', () => {
    const { errors } = probeExport({ files: broken(/<JourneyPatternRef ref="TST:JourneyPattern:/, '<JourneyPatternRef ref="TST:JourneyPattern:x'), project });
    expect(errors.some((e) => e.startsWith('reference to nothing: TST:JourneyPattern:x'))).toBe(true);
  });

  it('catches a lost note and a lost interchange', () => {
    const { errors } = probeExport({ files: broken(/<NoticeAssignment [\s\S]*?<\/NoticeAssignment>/, ''), project });
    expect(errors.some((e) => e.includes('notes "" in the export, "Stops on signal" in the timetable'))).toBe(true);
    const lost = probeExport({ files: broken(/<ServiceJourneyInterchange [\s\S]*?<\/ServiceJourneyInterchange>/, ''), project });
    expect(lost.errors).toContain('0 interchanges in the export, 1 in the timetables');
  });

  it('reads the zip the app writes', async () => {
    const files = exported();
    const zip = await buildZipCompressed([...files].map(([name, xml]) => ({ name, data: new TextEncoder().encode(xml) })));
    const back = unzip(zip);
    expect([...back.keys()]).toEqual([...files.keys()]);
    expect(new TextDecoder().decode(back.get([...files.keys()][1]))).toBe([...files.values()][1]);
  });
});

describe('the export probe on routed links (2.6)', () => {
  const POS = { 'NSR:Quay:1': [10.75, 59.91], 'NSR:Quay:2': [10.76, 59.912], 'NSR:Quay:3': [10.77, 59.915] };
  const quayInfo = new Map(Object.entries(POS).map(([id, [lon, lat]]) => [id, { lon, lat }]));
  /** @param {string} a @param {string} b */
  const link = (a, b) => {
    const from = POS[/** @type {keyof typeof POS} */ (`NSR:Quay:${a}`)], to = POS[/** @type {keyof typeof POS} */ (`NSR:Quay:${b}`)];
    return [`NSR:Quay:${a}|NSR:Quay:${b}|bus`, { polyline: encodePolyline(/** @type {any} */ ([from, [(from[0] + to[0]) / 2, from[1] + 0.001], to]), 6), precision: 6, distanceM: 812.4, status: 'OK', from, to }];
  };
  const links = new Map([['50', { version: 1, line: '50', links: Object.fromEntries([link('1', '2'), link('2', '3')]), snaps: {} }]]);
  const withLinks = { ...project, links };
  const routed = () => new Map(buildNeTExFiles({ codespace: 'TST', deliveryName: 'Test', routes: [{ code: '50', rs: parseERN(text) }], orgs: [], calendars, links: /** @type {any} */ (links), quayInfo }).map((f) => [f.name, f.xml]));
  /** One replacement in the file whose name matches. @param {RegExp} file @param {RegExp | string} a @param {string} b */
  const edit = (file, a, b) => {
    const files = routed();
    const name = /** @type {string} */ ([...files.keys()].find((n) => file.test(n)));
    const xml = /** @type {string} */ (files.get(name)), out = xml.replace(a, b);
    expect(out).not.toBe(xml);
    files.set(name, out);
    return files;
  };

  it('a routed export is clean, with the links counted', () => {
    const { errors, stats } = probeExport({ files: routed(), project: withLinks });
    expect(errors).toEqual([]);
    expect(stats.links).toBe(2);
    expect(stats.linkKm).toBeCloseTo(1.6, 1);
  });

  it('an export with imported links is clean too: the probe checks the saved shape and Distance whatever the link\'s status', () => {
    const imported = new Map([['50', { version: 1, line: '50', snaps: {}, links: Object.fromEntries([link('1', '2'), link('2', '3')].map(([key, l]) => [key, { .../** @type {any} */ (l), status: 'imported' }])) }]]);
    const files = new Map(buildNeTExFiles({ codespace: 'TST', deliveryName: 'Test', routes: [{ code: '50', rs: parseERN(text) }], orgs: [], calendars, links: /** @type {any} */ (imported), quayInfo }).map((f) => [f.name, f.xml]));
    const { errors, stats } = probeExport({ files, project: { ...project, links: imported } });
    expect(errors).toEqual([]);
    expect(stats.links).toBe(2);
    expect(stats.linkKm).toBeCloseTo(1.6, 1);
  });

  it('catches a link that does not start at its stop', () => {
    const { errors } = probeExport({ files: edit(/-shared\.xml$/, /count="3">59\.910000 10\.750000/, 'count="3">59.920000 10.750000'), project: withLinks });
    expect(errors.some((e) => /starts \d+ m from its stop/.test(e))).toBe(true);
  });

  it('catches a Distance that is not the saved one', () => {
    const { errors } = probeExport({ files: edit(/-shared\.xml$/, '<Distance>812</Distance>', '<Distance>900</Distance>'), project: withLinks });
    expect(errors.some((e) => e.includes('Distance 900, saved 812'))).toBe(true);
  });

  it('catches a journey pattern with a gap in its links', () => {
    const { errors } = probeExport({ files: edit(/-Line-/, /<ServiceLinkInJourneyPattern [\s\S]*?<\/ServiceLinkInJourneyPattern>/, ''), project: withLinks });
    expect(errors.some((e) => e.includes('links do not follow its stops'))).toBe(true);
  });

  it('final I6: a far stop (up to 300 m from the road, spec §5) is no error', () => {
    const { errors } = probeExport({ files: edit(/-shared\.xml$/, /count="3">59\.910000 10\.750000/, 'count="3">59.911500 10.750000'), project: withLinks });
    expect(errors.filter((e) => / m from its stop/.test(e))).toEqual([]);
  });
});

// Knutepunkt (2.6): the probe works out the approved links' interchanges itself and finds each in the export
describe('the export probe on Knutepunkt links', () => {
  const OUR_TRIP = '5f0c2e1a-1111-4aaa-8bbb-00000000000a', FEED_TRIP = '5f0c2e1a-1111-4aaa-8bbb-00000000000f';
  const cal = [{ id: 'h1', name: 'Vår', ranges: /** @type {[string, string][]} */ ([['20260105', '20260111']]) }];
  const ours = ['#LEV;Test;TST', '#RUT;-1;1;Hub - C;;6;', '#SEK;NOG:Authority:aaaaaaaaaa1;F;1;0;0;0', '#SEK;NOG:Operator:bbbbbbbbbb2;B;0;1;0;0', '#TRA;Fram', '#PER;;;;;;', '#KAL;h1', '#TAB;0;;;;',
    '#TUR;0;D;0;0;0;0', `#UID;${OUR_TRIP}`,
    '#TRL;0;NSR:Quay:2;Hub;0;-1;-1;-1;0;-1', '#TRC;0;1000;0;0;0;0;0',
    '#TRL;1;NSR:Quay:3;C;0;-1;-1;-1;0;-1', '#TRC;0;1030;0;0;0;0;0',
    '#KNP;0;NSR:Quay:2;NSR:StopPlace:2;;2;15;5;0;;;;;;', `#KNL;0;0;F;${FEED_TRIP};NSR:Quay:2;592;2026-10-31T20:00:00.000Z`].join('\r\n') + '\r\n';
  const feeder = ['#LEV;Test;TST', '#RUT;-1;2;A - Hub;;6;', '#SEK;NOG:Authority:aaaaaaaaaa1;F;1;0;0;0', '#SEK;NOG:Operator:bbbbbbbbbb2;B;0;1;0;0', '#TRA;Fram', '#PER;;;;;;', '#KAL;h1', '#TAB;0;;;;',
    '#TUR;0;D;0;0;0;0', `#UID;${FEED_TRIP}`,
    '#TRL;0;NSR:Quay:1;A;0;-1;-1;-1;0;-1', '#TRC;0;0900;0;0;0;0;0',
    '#TRL;1;NSR:Quay:2;Hub;0;-1;-1;-1;0;-1', '#TRC;0;0952;0;0;0;0;0',
    '#TRL;2;NSR:Quay:4;D;0;-1;-1;-1;0;-1', '#TRC;0;1010;0;0;0;0;0'].join('\r\n') + '\r\n';
  const hubProject = { codespace: 'TST', routes: [{ code: 'OUR', text: ours }, { code: 'F', text: feeder }], calendars: cal };
  const files = () => new Map(buildNeTExFiles({ codespace: 'TST', deliveryName: 'T', routes: [{ code: 'OUR', rs: parseERN(ours) }, { code: 'F', rs: parseERN(feeder) }], orgs: [], calendars: cal })
    .map((f) => [f.name, f.xml]));

  it('an export with its Knutepunkt interchange is clean', () => {
    const { errors, stats } = probeExport({ files: files(), project: hubProject });
    expect(errors).toEqual([]);
    expect(stats.interchanges).toBe(1);
  });

  it('a feeder calling at the hub twice: clean with FromVisitNumber, caught without it (alighting at its first call is not allowed)', () => {
    const loop = ['#LEV;Test;TST', '#RUT;-1;2;Hub - Hub;;6;', '#SEK;NOG:Authority:aaaaaaaaaa1;F;1;0;0;0', '#SEK;NOG:Operator:bbbbbbbbbb2;B;0;1;0;0', '#TRA;Fram', '#PER;;;;;;', '#KAL;h1', '#TAB;0;;;;',
      '#TUR;0;D;0;0;0;0', `#UID;${FEED_TRIP}`,
      '#TRL;0;NSR:Quay:2;Hub;0;-1;-1;-1;0;-1', '#TRC;0;0850;0;0;0;0;0',
      '#TRL;1;NSR:Quay:1;A;0;-1;-1;-1;0;-1', '#TRC;0;0900;0;0;0;0;0',
      '#TRL;2;NSR:Quay:2;Hub;0;-1;-1;-1;0;-1', '#TRC;0;0952;0;0;0;0;0',
      '#TRL;3;NSR:Quay:4;D;0;-1;-1;-1;0;-1', '#TRC;0;1010;0;0;0;0;0'].join('\r\n') + '\r\n';
    const proj = { ...hubProject, routes: [{ code: 'OUR', text: ours }, { code: 'F', text: loop }] };
    const f = new Map(buildNeTExFiles({ codespace: 'TST', deliveryName: 'T', routes: [{ code: 'OUR', rs: parseERN(ours) }, { code: 'F', rs: parseERN(loop) }], orgs: [], calendars: cal })
      .map((x) => [x.name, x.xml]));
    expect(probeExport({ files: f, project: proj }).errors).toEqual([]);
    const name = /** @type {string} */ ([...f.keys()].find((n) => n.includes('-Line-OUR')));
    f.set(name, /** @type {string} */ (f.get(name)).replace(/\s*<FromVisitNumber>2<\/FromVisitNumber>/, ''));
    expect(probeExport({ files: f, project: proj }).errors.some((e) => e.includes('cannot get off'))).toBe(true);
  });

  it('catches a Knutepunkt interchange missing from the export', () => {
    const f = files();
    const name = /** @type {string} */ ([...f.keys()].find((n) => n.includes('-Line-OUR')));
    f.set(name, /** @type {string} */ (f.get(name)).replace(/<ServiceJourneyInterchange [\s\S]*?<\/ServiceJourneyInterchange>/, ''));
    const { errors } = probeExport({ files: f, project: hubProject });
    expect(errors.some((e) => e.includes('Knutepunkt') && e.includes(OUR_TRIP))).toBe(true);
  });
});

describe('the export probe on references across files', () => {
  it('a file that declares an old NeTEx version is flagged', () => {
    const { errors } = probeExport({ files: broken('1.16:NO-NeTEx', '1.15:NO-NeTEx'), project });
    const hits = errors.filter((e) => e.includes('1.15:NO-NeTEx-networktimetable:1.6'));
    expect(hits).toHaveLength(1);
    expect(errors).toHaveLength(1);
  });

  it('a reference with a version must point into its own file, as the XSD keyrefs demand (Antu, user 2026-11-01)', () => {
    const files = new Map([
      ['_TST-shared.xml', '<PublicationDelivery><ServiceJourney id="TST:ServiceJourney:1" version="1"/></PublicationDelivery>'],
      ['TST-Line-A.xml', '<PublicationDelivery><X><FromJourneyRef ref="TST:ServiceJourney:1" version="1"/><ToJourneyRef ref="TST:ServiceJourney:1"/></X></PublicationDelivery>'],
    ]);
    const { errors } = probeExport({ files });
    expect(errors.filter((e) => e.includes('version'))).toEqual(['TST-Line-A.xml: FromJourneyRef TST:ServiceJourney:1 has a version but is in another file (the XSD keyref fails)']);
  });
});

describe('the export probe on vehicle references (backlog 108 + 123)', () => {
  const line = (/** @type {string} */ ref) => /** @type {[string, string]} */ (['TST-Line-A.xml', `<PublicationDelivery><ServiceJourney id="TST:ServiceJourney:1" version="1"><${ref}/></ServiceJourney></PublicationDelivery>`]);
  it('a TrainRef in the project\'s codespace must have its Train in the export; register references are not checked', () => {
    const bare = new Map([['_TST-shared.xml', '<PublicationDelivery/>'], line('TrainRef ref="TST:Train:x"')]);
    expect(probeExport({ files: bare }).errors.some((e) => e.includes('TST:Train:x'))).toBe(true);
    const ok = new Map([['_TST-shared.xml', '<PublicationDelivery><Train id="TST:Train:x" version="1"/></PublicationDelivery>'], line('TrainRef ref="TST:Train:x"')]);
    expect(probeExport({ files: ok }).errors.some((e) => e.includes('TST:Train:x'))).toBe(false);
    const nmr = new Map([['_TST-shared.xml', '<PublicationDelivery/>'], line('TrainRef ref="NMR:Train:x"')]);
    expect(probeExport({ files: nmr }).errors.some((e) => e.includes('NMR:Train:x'))).toBe(false);
  });
});

describe('the export probe: the fares file', () => {
  const CATS = [{ id: 'adult', name: 'Voksen', userType: 'adult', minAge: null, maxAge: null }];
  const fareText = text.replace('#TRA;A - C', '#TRA;A - C\r\n#UID;5f0c2e1a-1111-4aaa-8bbb-000000000001\r\n#TAK;p1');
  const product = { id: 'p1', name: 'Enkel', calendarIds: [], basis: 'pointToPoint', coverage: 'single', minutes: null, purchase: 'either', currency: 'NOK',
    baseCategoryId: 'adult', discounts: [], prices: { 'NSR:Quay:1>NSR:Quay:2': 30, 'NSR:Quay:1>NSR:Quay:3': 40, 'NSR:Quay:2>NSR:Quay:3': 20 }, mirror: {}, confirmed: {} };
  const fares = { categories: CATS, products: [product] };
  const withFares = (/** @type {any} */ f = fares) => new Map(buildNeTExFiles({ codespace: 'TST', deliveryName: 'Test', routes: [{ code: '50', rs: parseERN(fareText) }], orgs: [], calendars, fares: f }).map((x) => [x.name, x.xml]));
  const proj = { codespace: 'TST', routes: [{ code: '50', text: fareText }], calendars, fares };

  it('is clean on a delivery with fares', () => {
    const files = withFares();
    expect(files.has('_fares.xml')).toBe(true);
    expect(probeExport({ files, project: proj }).errors).toEqual([]);
    expect(probeExport({ files }).errors).toEqual([]);
  });
  it('catches a price without an amount', () => {
    const files = withFares();
    files.set('_fares.xml', /** @type {string} */ (files.get('_fares.xml')).replace(/<Amount>30<\/Amount>/, ''));
    expect(probeExport({ files, project: proj }).errors.join('\n')).toContain('has no valid price');
  });
  it('catches a stop point that is not in the shared file', () => {
    const files = withFares();
    files.set('_fares.xml', /** @type {string} */ (files.get('_fares.xml')).replace(/<StartStopPointRef ref="TST:ScheduledStopPoint:NSR-Quay-1"/, '<StartStopPointRef ref="TST:ScheduledStopPoint:Nowhere"'));
    expect(probeExport({ files, project: proj }).errors.join('\n')).toContain('is not a stop point of the shared file');
  });
  it('catches a product the project exports that the file lacks', () => {
    const files = withFares({ categories: CATS, products: [product, { ...product, id: 'p2', name: 'Tur' }] });
    const extra = { ...proj, fares: { categories: CATS, products: [product, { ...product, id: 'p2', name: 'Annen' }] }, routes: [{ code: '50', text: fareText.replace('#TAK;p1', '#TAK;p1\r\n#TAK;p2') }] };
    expect(probeExport({ files, project: extra }).errors.join('\n')).toContain('the product "Annen" is not in _fares.xml');
  });
});
