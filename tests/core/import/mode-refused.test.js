// Import says what Entur will refuse (review 30, with C-12 and C-13 of the probes, backlog 153): an unknown transport mode is red (it
// opened read-only after import), a line without one is amber, a submode Antu does not list is amber and can be changed in Import, and a
// table set's own submode that does not fit the line's mode is amber.
import { describe, it, expect } from 'vitest';
import { readShared, readLine } from '../../../src/core/import/read.js';
import { draftLine } from '../../../src/core/import/lines.js';
import { lineIssues, statusOf } from '../../../src/core/import/issues.js';
import { STRINGS } from '../../../src/i18n/strings.js';
import { sharedXml, lineXml } from '../../fixtures/import/netex.js';

const shared = readShared([sharedXml({
  stops: [1, 2].map((n) => ({ id: `S:${n}`, name: `Stop ${n}`, quay: `NSR:Quay:${n}` })),
  dayTypes: [{ id: 'D:wd', days: 'Weekdays' }],
  periods: [{ id: 'P:all', from: '2026-01-05', to: '2026-02-01' }],
  dayAssignments: [{ dayType: 'D:wd', period: 'P:all' }],
})]);
/** The issues of a line with this mode and submode, and a trip's own submode. @param {string} mode @param {string} [submode] @param {string} [own] */
function issuesOf(mode, submode, own) {
  const ld = readLine(shared, lineXml({ line: { id: 'L:1', name: 'Alfa – Beta', publicCode: '12', operator: 'O:1', mode, submode }, routes: [{ id: 'R:out', direction: 'outbound' }],
    patterns: [{ id: 'JP:out', route: 'R:out', points: ['S:1', 'S:2'] }],
    trips: [{ id: 'T:1', pattern: 'JP:out', dayTypes: ['D:wd'], times: ['07:00:00', '07:10:00'] }, ...(own ? [{ id: 'T:2', pattern: 'JP:out', dayTypes: ['D:wd'], times: ['08:00:00', '08:10:00'], submode: own }] : [])] }), 'l.xml');
  return lineIssues(draftLine(ld, { calendars: [], calendarMode: 'discard' }));
}
const find = (/** @type {any[]} */ list, /** @type {string} */ code) => list.find((x) => x.code === code);

describe('the mode of an imported line', () => {
  it('an unknown mode is red and names it', () => {
    for (const mode of ['selfDrive', 'all', 'blah', 'unknown']) expect(find(issuesOf(mode, ''), 'bad-mode'), mode).toMatchObject({ level: 'red', mode });
    expect(statusOf(issuesOf('blah', ''))).toBe('red');
  });
  it('no mode at all is amber: the user sets it in the Editor, and the export check stops the line until then', () => {
    expect(find(issuesOf('', ''), 'no-mode')).toMatchObject({ level: 'amber' });
    expect(find(issuesOf('', ''), 'bad-mode')).toBeUndefined();
    expect(statusOf(issuesOf('', ''))).not.toBe('red');
  });
  it('a mode Nepos knows but Entur refuses (lift, trolleyBus, ferry) is amber: the export would stop on it (review 30)', () => {
    for (const mode of ['lift', 'trolleyBus', 'ferry']) expect(find(issuesOf(mode, ''), 'mode-refused'), mode).toMatchObject({ level: 'amber', mode });
    for (const mode of ['bus', 'rail', 'metro', 'water', 'tram']) expect(find(issuesOf(mode, mode === 'water' ? 'localCarFerry' : mode === 'tram' ? 'localTram' : mode === 'rail' ? 'local' : mode === 'metro' ? 'metro' : 'localBus'), 'mode-refused'), mode).toBeUndefined();
  });
  it('a mode Nepos knows has no such issue', () => {
    for (const mode of ['bus', 'rail', 'metro', 'water', 'lift', 'ferry']) expect(find(issuesOf(mode, 'localBus'), 'bad-mode'), mode).toBeUndefined();
  });
});

describe('a submode Entur does not list', () => {
  it('is amber, with the mode and the submode, and does not stop the import', () => {
    expect(find(issuesOf('metro', 'urbanRailway'), 'submode-refused')).toMatchObject({ level: 'amber', mode: 'metro', submode: 'urbanRailway' });
    expect(find(issuesOf('bus', 'postBus'), 'submode-refused')).toMatchObject({ level: 'amber', mode: 'bus', submode: 'postBus' });
    expect(statusOf(issuesOf('metro', 'urbanRailway'))).not.toBe('red');
  });
  it('a listed one is fine, and a submode of another mode stays the old red issue', () => {
    expect(find(issuesOf('metro', 'metro'), 'submode-refused')).toBeUndefined();
    expect(find(issuesOf('bus', 'regionalRail'), 'bad-submode')).toMatchObject({ level: 'red' });
    expect(find(issuesOf('bus', 'regionalRail'), 'submode-refused')).toBeUndefined();
  });
});

describe("a table set's own submode", () => {
  it('one that does not fit the line\'s mode is amber', () => {
    expect(find(issuesOf('bus', 'localBus', 'regionalRail'), 'set-submode')).toMatchObject({ level: 'amber', submode: 'regionalRail' });
    expect(find(issuesOf('bus', 'localBus', 'fantasyBus'), 'set-submode')).toMatchObject({ level: 'amber', submode: 'fantasyBus' });
  });
  it('one that fits is fine', () => {
    expect(find(issuesOf('bus', 'localBus', 'expressBus'), 'set-submode')).toBeUndefined();
  });
});

describe('the words', () => {
  it('every new issue has a text in both languages', () => {
    for (const lang of ['en', 'no']) for (const code of ['bad-mode', 'no-mode', 'mode-refused', 'submode-refused', 'set-submode']) expect(/** @type {any} */ (STRINGS)[lang][`impIss_${code}`], `${lang} ${code}`).toBeTruthy();
  });
});
