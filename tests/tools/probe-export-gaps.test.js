// The export probe sees what a good export holds (review 63, backlog 153): take a good export with every feature in it, remove
// or break one thing at a time, and the probe must say so. Before, it said "no errors" for cancelled days, boarding rules,
// request stops, destinations, booking, trip numbers, interchange wait, a missing closing tag and times like 24:10.
import { describe, it, expect } from 'vitest';
import { probeExport } from '../../tools/probe-export/checks.js';
import { buildNeTExFiles } from '../../src/core/netex/export.js';
import { parseERN } from '../../src/core/ern/parse.js';
import { serializeERN } from '../../src/core/ern/serialize.js';

const base = [
  '#LEV;Test;TST', '#RUT;-1;50;A - C;;1;', '#SEK;NOG:Authority:aaaaaaaaaa1;F;1;0;0;0', '#SEK;NOG:Operator:bbbbbbbbbb2;B;0;1;0;0',
  '#DST;1;C;', '#TRA;A - C;outbound', '#UID;5f0c2e1a-1111-4aaa-8bbb-0000000000aa', '#PER;;;;;;', '#KAL;cal-1', '#TAB;0;;;;',
  '#TUR;0;D;0;0;0;0', '#UID;5f0c2e1a-1111-4aaa-8bbb-000000000001', '#TUR;1;D;0;0;0;0', '#UID;5f0c2e1a-1111-4aaa-8bbb-000000000002',
  '#TRL;0;NSR:Quay:1;A;0;-1;-1;-1;0;-1', '#TRC;0;0700;0;0;0;0;0', '#TRC;1;0800;0;0;0;0;0',
  '#TRL;1;NSR:Quay:2;B;0;-1;-1;-1;0;-1', '#TRC;0;0710;0;0;0;0;257', '#TRC;1;0810;0;0;0;0;0',
  '#TRL;2;NSR:Quay:3;C;0;-1;-1;-1;0;-1', '#TRC;0;0720;0;0;1;-2;1024', '#TRC;1;0820;0;0;0;0;0',
  '#DSK;0;0;;1', '#DSK;1;0;;1', '#MVT;0;2;5',
].join('\r\n') + '\r\n';
/** @type {import('../../src/core/calendars.js').Calendar[]} */
const calendars = [{ id: 'cal-1', name: 'November', ranges: [['20261102', '20261115']] }];
// a trip number, a booking and a cancelled day on the first trip
const rs0 = parseERN(base);
const grid0 = /** @type {any} */ (Object.values(rs0.grids)[0]);
grid0.tripRow = true;
const col0 = grid0.cols[0];
col0.tripNo = '77'; col0.booking = { phone: '12345678', methods: ['callOffice'], minAhead: 'PT1H' }; col0.cancelled = [{ from: '20261103', to: '20261103', on: true }];
const text = serializeERN(rs0, '50', { delivery: { name: 'Test', codespace: 'TST' }, orgs: [] });
const project = { codespace: 'TST', routes: [{ code: '50', text }], calendars };
const exported = () => new Map(buildNeTExFiles({ codespace: 'TST', deliveryName: 'Test', routes: [{ code: '50', rs: parseERN(text) }], orgs: [], calendars }).map((f) => [f.name, f.xml]));
/** The export with every match of a pattern changed, in the line file. @param {RegExp} a @param {string} b */
const broken = (a, b = '') => {
  const files = exported();
  const name = /** @type {string} */ ([...files.keys()].find((n) => n.includes('-Line-')));
  const xml = /** @type {string} */ (files.get(name));
  const out = xml.replace(a, b);
  expect(out, `${a} is in the export`).not.toBe(xml);
  files.set(name, out);
  return files;
};
const errorsOf = (/** @type {Map<string, string>} */ files) => probeExport({ files, project }).errors;

describe('the export probe sees what a good export holds (63)', () => {
  it('finds nothing wrong in an export that has every feature', () => {
    const xml = [...exported().values()].join('\n');
    for (const part of ['ServiceAlteration>cancellation', '<ForBoarding>false', '<RequestStop>true', '<DestinationDisplayRef', 'FlexibleServiceProperties', '<PrivateCode>77', '<Guaranteed>true', '<MaximumWaitTime>']) expect(xml, part).toContain(part);
    expect(errorsOf(exported())).toEqual([]);
  });

  /** @type {[string, RegExp, RegExp][]} what is removed, from the export, and what the probe says */
  const removals = [
    ['a cancelled day', /\s*<ServiceAlteration>cancellation<\/ServiceAlteration>/, /cancel/i],
    ['a stop where nobody may get on', /\s*<ForBoarding>false<\/ForBoarding>(?=\s*<RequestStop>)/, /boarding/i],
    ['a request stop', /\s*<RequestStop>true<\/RequestStop>/, /request stop/i],
    ['a destination', /\s*<DestinationDisplayRef [^>]*\/>/, /destination/i],
    ['the booking', /\s*<FlexibleServiceProperties[\s\S]*?<\/FlexibleServiceProperties>/, /booking/i],
    ['the trip number', /\s*<PrivateCode>77<\/PrivateCode>/, /trip number/i],
    ['a guaranteed interchange', /\s*<Guaranteed>true<\/Guaranteed>/, /guaranteed/i],
    ['the longest wait of an interchange', /\s*<MaximumWaitTime>[^<]*<\/MaximumWaitTime>/, /wait/i],
  ];
  for (const [what, re, says] of removals) {
    it(`catches ${what} gone`, () => { expect(errorsOf(broken(re)).some((e) => says.test(e))).toBe(true); });
  }

  it('catches a closing tag that is missing (not XML at all)', () => {
    expect(errorsOf(broken(/<\/TimetableFrame>/)).some((e) => /not well-formed/.test(e))).toBe(true);
  });
  it('catches a time like 24:10 and a day with 60 minutes', () => {
    expect(errorsOf(broken(/<DepartureTime>07:10:00/, '<DepartureTime>24:10:00')).some((e) => /24:10:00 is not a time/.test(e))).toBe(true);
    expect(errorsOf(broken(/<ArrivalTime>08:20:00/, '<ArrivalTime>08:60:00')).some((e) => /08:60:00 is not a time/.test(e))).toBe(true);
  });
  it('catches a container with nothing in it', () => {
    expect(errorsOf(broken(/<passingTimes>[\s\S]*?<\/passingTimes>/, '<passingTimes>\n        </passingTimes>')).some((e) => /nothing in it/.test(e))).toBe(true);
  });
  it('catches a control character that cannot be in XML', () => {
    expect(errorsOf(broken(/<Name>A - C-1<\/Name>/, '<Name>A \u000b C-1</Name>')).some((e) => /control character/.test(e))).toBe(true);
  });
  it('catches the wrong kind of interchange: stay seated written where the timetable says guaranteed', () => {
    expect(errorsOf(broken(/<Guaranteed>true<\/Guaranteed>/, '<StaySeated>true</StaySeated>')).some((e) => /guaranteed|stay seated/i.test(e))).toBe(true);
  });
  it('says so when the project has fares to export and the export has no _fares.xml (a warning; an error when told fares are included)', () => {
    const fares = { categories: [{ id: 'adult', name: 'Voksen', userType: 'adult', minAge: null, maxAge: null }], products: [{ id: 'p1', name: 'Enkelt', basis: 'pointToPoint', baseCategoryId: 'adult', calendarIds: [], prices: { 'NSR:Quay:1|NSR:Quay:2': { adult: 50 } } }] };
    const withFares = { ...project, routes: [{ code: '50', text: text.replace(/(#TRA;[^\r\n]*\r\n)/, '$1#TAK;p1\r\n') }], fares };
    const quiet = probeExport({ files: exported(), project: withFares });
    expect(quiet.errors).toEqual([]);
    const told = probeExport({ files: exported(), project: { ...withFares, exportFares: true } });
    expect(told.errors.some((e) => /_fares\.xml/.test(e))).toBe(true);
  });
});
