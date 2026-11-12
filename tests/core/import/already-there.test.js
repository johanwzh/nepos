// A line whose line number and name are already in the project is amber: importing it adds a second copy.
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
const ld = readLine(shared, lineXml({ line: { id: 'L:1', name: 'Alfa – Beta', publicCode: '12', privateCode: 'X12', operator: 'O:1' }, routes: [{ id: 'R:out', direction: 'outbound' }],
  patterns: [{ id: 'JP:out', route: 'R:out', points: ['S:1', 'S:2'] }], trips: [{ id: 'T:1', pattern: 'JP:out', dayTypes: ['D:wd'], times: ['07:00:00', '07:10:00'] }] }), 'l.xml');
const draft = draftLine(ld, { calendars: [], calendarMode: 'discard' });
const codes = (/** @type {any[]} */ lines) => lineIssues(draft, { codes: lines }).map((i) => i.code);

describe('a line already in the project', () => {
  it('is amber when a project line has the same line number and name', () => {
    const issues = lineIssues(draft, { codes: [{ publicCode: '12', privateCode: '', name: 'Alfa – Beta', line: 'abc', project: true }] });
    expect(issues.find((i) => i.code === 'already-in-project')).toMatchObject({ level: 'amber', lines: ['abc'] });
    // the same number is not reported a second time as a shared code
    expect(issues.map((i) => i.code)).not.toContain('code-shared');
  });
  it('is not flagged for the same number with another name (that is only a shared code), nor for a batch line', () => {
    expect(codes([{ publicCode: '12', privateCode: '', name: 'Another', line: 'abc', project: true }])).toEqual(['code-shared']);
    expect(codes([{ publicCode: '12', privateCode: '', name: 'Alfa – Beta', line: 'other-in-batch' }])).toEqual(['code-shared']);
    expect(codes([])).toEqual([]);
  });
  it('compares the name without regard to case and surrounding spaces', () => {
    expect(codes([{ publicCode: '12', privateCode: '', name: ' alfa – beta ', line: 'abc', project: true }])).toEqual(['already-in-project']);
  });
});
