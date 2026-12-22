// A line that comes with a transport mode but no submode, or with a submode that is not one of its mode's, is red on Import:
// the user picks one (backlog 155). Nepos never guesses a submode.
import { describe, it, expect } from 'vitest';
import { readShared, readLine } from '../../../src/core/import/read.js';
import { draftLine } from '../../../src/core/import/lines.js';
import { lineIssues } from '../../../src/core/import/issues.js';
import { sharedXml, lineXml } from '../../fixtures/import/netex.js';

const shared = readShared([sharedXml({
  stops: [1, 2].map((n) => ({ id: `S:${n}`, name: `Stop ${n}`, quay: `NSR:Quay:${n}` })),
  dayTypes: [{ id: 'D:wd', days: 'Weekdays' }],
  periods: [{ id: 'P:all', from: '2026-01-05', to: '2026-02-01' }],
  dayAssignments: [{ dayType: 'D:wd', period: 'P:all' }],
})]);
/** The issues of a line with this mode and submode. @param {string} mode @param {string} [submode] */
function issuesOf(mode, submode) {
  const ld = readLine(shared, lineXml({ line: { id: 'L:1', name: 'Alfa – Beta', publicCode: '12', operator: 'O:1', mode, submode }, routes: [{ id: 'R:out', direction: 'outbound' }],
    patterns: [{ id: 'JP:out', route: 'R:out', points: ['S:1', 'S:2'] }], trips: [{ id: 'T:1', pattern: 'JP:out', dayTypes: ['D:wd'], times: ['07:00:00', '07:10:00'] }] }), 'l.xml');
  return lineIssues(draftLine(ld, { calendars: [], calendarMode: 'discard' }));
}

describe('the submode of an imported line', () => {
  it('a line with a mode that has submodes and none of its own is red, and the issue names the mode', () => {
    const i = issuesOf('bus', '').find((x) => x.code === 'no-submode');
    expect(i).toMatchObject({ level: 'red', mode: 'bus' });
    expect(issuesOf('rail', '').some((x) => x.code === 'no-submode')).toBe(true);
    expect(issuesOf('water', '').some((x) => x.code === 'no-submode')).toBe(true);
  });

  it('a submode of the mode is fine', () => {
    expect(issuesOf('bus', 'localBus').filter((x) => x.code === 'no-submode' || x.code === 'bad-submode')).toEqual([]);
    expect(issuesOf('rail', 'regionalRail').filter((x) => x.code === 'no-submode' || x.code === 'bad-submode')).toEqual([]);
  });

  it("a submode that is not one of the line's mode (another mode's, or one Nepos does not know) is red, and names it", () => {
    expect(issuesOf('bus', 'regionalRail').find((x) => x.code === 'bad-submode')).toMatchObject({ level: 'red', mode: 'bus', submode: 'regionalRail' });
    expect(issuesOf('bus', 'fantasyBus').find((x) => x.code === 'bad-submode')).toMatchObject({ level: 'red', mode: 'bus', submode: 'fantasyBus' });
    // not both at once
    expect(issuesOf('bus', 'fantasyBus').some((x) => x.code === 'no-submode')).toBe(false);
  });

  it('a mode that has no submodes needs none', () => {
    for (const mode of ['lift', 'trolleyBus', 'ferry', 'other']) expect(issuesOf(mode, '').filter((x) => x.code === 'no-submode' || x.code === 'bad-submode'), mode).toEqual([]);
  });

  it('the line is red: it cannot be imported until a submode is picked', async () => {
    const { statusOf } = await import('../../../src/core/import/issues.js');
    expect(statusOf(issuesOf('bus', ''))).toBe('red');
    expect(statusOf(issuesOf('bus', 'localBus'))).not.toBe('red');
  });
});
