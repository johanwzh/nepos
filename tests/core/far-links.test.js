// A stop more than 100 m from its route (review 34, backlog 153; Antu's UnexpectedDistanceInServiceLinkValidator: over 20 m a warning, over 100 m an
// error): the leg counts as not routed, whoever made it, and the pattern goes out without ServiceLinks. 20 to 100 m only gets a ring in Routing.
import { describe, it, expect } from 'vitest';
import { endGaps, tooFar, isExportable, FAR_WARN_M, FAR_MAX_M } from '../../src/core/link-state.js';
import { linkStatus } from '../../src/core/link-status.js';
import { encodePolyline } from '../../src/routing/geometry.js';
import { parseERN } from '../../src/core/ern/parse.js';
import { buildNeTExFiles } from '../../src/core/netex/export.js';
import { checkForExport } from '../../src/core/export-check.js';
import { registerCompanies } from '../fixtures/orgs.js';

const KEY = 'NSR:Quay:1|NSR:Quay:2|bus';
const M_LAT = 1 / 111195; // degrees of latitude in a metre
/** Quay 1 and 2 as NSR has them. */
const POS = { 'NSR:Quay:1': [10.75, 59.91], 'NSR:Quay:2': [10.76, 59.912] };
const quayInfo = new Map(Object.entries(POS).map(([id, [lon, lat]]) => [id, { lon, lat }]));
/** A link whose line starts `a` metres north of Quay 1 and ends `b` metres north of Quay 2. @param {number} a @param {number} b @param {any} [more] */
const link = (a, b, more = {}) => {
  const [l1, t1] = POS['NSR:Quay:1'], [l2, t2] = POS['NSR:Quay:2'];
  const pts = /** @type {[number, number][]} */ ([[l1, t1 + a * M_LAT], [(l1 + l2) / 2, t1 + 0.001], [l2, t2 + b * M_LAT]]);
  return { polyline: encodePolyline(pts, 6), precision: 6, distanceM: 800, status: 'OK', from: /** @type {[number, number]} */ ([l1, t1]), to: /** @type {[number, number]} */ ([l2, t2]), ...more };
};

describe('how far a route ends from its stops', () => {
  it('the limits are 20 m and 100 m, for every mode', () => {
    expect([FAR_WARN_M, FAR_MAX_M]).toEqual([20, 100]);
  });
  it('is measured from the first and last point of the line to the Quay (NSR)', () => {
    const g = endGaps(KEY, link(19, 99), quayInfo);
    expect(g?.from).toBeCloseTo(19, 0);
    expect(g?.to).toBeCloseTo(99, 0);
  });
  it('uses the position the link was saved with when NSR gives none (imported routes have no flags to go by)', () => {
    const g = endGaps(KEY, link(30, 5), new Map());
    expect(g?.from).toBeCloseTo(30, 0);
    expect(g?.to).toBeCloseTo(5, 0);
  });
  it('is nothing for a link with no line', () => {
    expect(endGaps(KEY, link(0, 0, { polyline: '' }), quayInfo)).toBeNull();
    expect(tooFar(KEY, link(0, 0, { polyline: '' }), quayInfo)).toBe(false);
  });
  it('over 100 m at either end is too far: 99 is not, 101 is', () => {
    expect(tooFar(KEY, link(99, 5), quayInfo)).toBe(false);
    expect(tooFar(KEY, link(5, 99), quayInfo)).toBe(false);
    expect(tooFar(KEY, link(101, 5), quayInfo)).toBe(true);
    expect(tooFar(KEY, link(5, 101), quayInfo)).toBe(true);
  });
});

describe('a leg with a stop over 100 m away counts as not routed', () => {
  it('whether Nepos made it or it came with a dataset', () => {
    for (const status of ['OK', 'imported']) {
      expect(linkStatus(KEY, /** @type {any} */ (link(150, 5, { status })), quayInfo), status).toBe('not-routed');
      expect(isExportable(KEY, /** @type {any} */ (link(150, 5, { status })), quayInfo), status).toBe(false);
    }
  });
  it('one 99 m away still does, and an imported one stays imported', () => {
    expect(linkStatus(KEY, /** @type {any} */ (link(99, 5)), quayInfo)).toBe('routed');
    expect(linkStatus(KEY, /** @type {any} */ (link(99, 5, { status: 'imported' })), quayInfo)).toBe('imported');
  });
});

describe('the export', () => {
  const rs = () => parseERN(['#LEV;T;TST', '#RUT;-1;50;Linje 50;;1;', '#SEK;NOG:Authority:aaaaaaaaaa1;F;1;0;0;0', '#SEK;NOG:Operator:bbbbbbbbbb2;B;0;1;0;0', '#DST;1;B;',
    '#TRA;Fram', '#PER;;;;;;', '#KAL;h1', '#TAB;0;;;;', '#TUR;0;D;0;0;0;0',
    '#TRL;0;NSR:Quay:1;A;0;-1;-1;-1;0;-1', '#TRC;0;0710;0;0;0;0;0', '#TRL;1;NSR:Quay:2;B;0;-1;-1;-1;0;-1', '#TRC;0;0720;0;0;0;0;0', '#DSK;0;0;;1'].join('\r\n') + '\r\n');
  const calendars = [{ id: 'h1', name: 'Uke', ranges: /** @type {[string, string][]} */ ([['20260105', '20260118']]) }];
  const run = (/** @type {number} */ off) => {
    const links = new Map([['50', { version: 1, line: '50', links: { [KEY]: link(off, 5) }, snaps: {} }]]);
    const files = buildNeTExFiles({ codespace: 'TST', deliveryName: 'T', routes: [{ code: '50', rs: rs() }], orgs: [], calendars, links: /** @type {any} */ (links), quayInfo, timestamp: '2026-01-01T00:00:00' });
    const issues = checkForExport({ routes: [{ code: '50', rs: rs(), status: 'ok' }], orgs: [], register: registerCompanies(), orgMode: 'codespace', codespace: 'TST', brandings: [], calendars, orgsProblem: '', quayInfo: /** @type {any} */ (quayInfo), links: /** @type {any} */ (links) });
    return { xml: files.map((f) => f.xml).join('\n'), issues };
  };
  it('a link 99 m from its stop is written as a ServiceLink', () => {
    expect(run(99).xml).toContain('<ServiceLink ');
  });
  it('a link 101 m from its stop is not: the pattern has no ServiceLinks, and the check names the leg (a warning, not a stop)', () => {
    const x = run(101);
    expect(x.xml).not.toContain('<ServiceLink ');
    expect(x.xml).not.toContain('<linksInSequence>');
    const issue = x.issues.find((i) => i.code === 'link-missing');
    expect(issue).toMatchObject({ level: 'warning' });
  });
});

describe('a saved link with no line is written as a line between its two Quays, never as an empty posList (review 33)', () => {
  const rs = () => parseERN(['#LEV;T;TST', '#RUT;-1;50;Linje 50;;1;', '#SEK;NOG:Authority:aaaaaaaaaa1;F;1;0;0;0', '#SEK;NOG:Operator:bbbbbbbbbb2;B;0;1;0;0', '#DST;1;B;',
    '#TRA;Fram', '#PER;;;;;;', '#KAL;h1', '#TAB;0;;;;', '#TUR;0;D;0;0;0;0',
    '#TRL;0;NSR:Quay:1;A;0;-1;-1;-1;0;-1', '#TRC;0;0710;0;0;0;0;0', '#TRL;1;NSR:Quay:2;B;0;-1;-1;-1;0;-1', '#TRC;0;0720;0;0;0;0;0', '#DSK;0;0;;1'].join('\r\n') + '\r\n');
  const calendars = [{ id: 'h1', name: 'Uke', ranges: /** @type {[string, string][]} */ ([['20260105', '20260118']]) }];
  it('the posList holds the two positions, count 2', () => {
    const links = new Map([['50', { version: 1, line: '50', links: { [KEY]: link(0, 0, { polyline: '' }) }, snaps: {} }]]);
    const xml = buildNeTExFiles({ codespace: 'TST', deliveryName: 'T', routes: [{ code: '50', rs: rs() }], orgs: [], calendars, links: /** @type {any} */ (links), quayInfo, timestamp: '2026-01-01T00:00:00' }).map((f) => f.xml).join('\n');
    expect(xml).not.toContain('count="0"');
    expect(xml).toContain('<gml:posList srsDimension="2" count="2">59.910000 10.750000 59.912000 10.760000</gml:posList>');
  });
});
