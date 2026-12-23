// Import: a ServiceLink that runs the other way is not used, and a line that is not public stays not public (review 78, backlog 153).
import { it, expect } from 'vitest';
import { readShared, readLine } from '../../../src/core/import/read.js';
import { draftLine } from '../../../src/core/import/lines.js';
import { toRouteState, stackBranches } from '../../../src/core/import/route-state.js';
import { sharedXml, lineXml } from '../../fixtures/import/netex.js';
/** @param {string} a @param {string} b @returns {[string, string]} */
const range = (a, b) => [a, b];
const CAL = [{ id: 'A', name: 'A', ranges: [range('20260105', '20260201')] }];
const shared = readShared([sharedXml({ stops: [1, 2, 3].map((n) => ({ id: `S:${n}`, name: `S${n}`, quay: `NSR:Quay:${n}` })), dayTypes: [{ id: 'D', days: 'Weekdays' }], periods: [{ id: 'P', from: '2026-01-05', to: '2026-02-01' }],
  dayAssignments: [{ dayType: 'D', period: 'P' }], links: [{ id: 'L:21', from: 'S:2', to: 'S:1', distance: 900, coords: [[10.2, 59.2], [10.1, 59.1]] }] })]);
const xml = lineXml({ line: { id: 'L:1', operator: 'O:1' }, routes: [{ id: 'R', direction: 'outbound' }], patterns: [{ id: 'JP', route: 'R', points: ['S:1', 'S:2', 'S:3'], links: ['L:21'] }], trips: [{ id: 'T', pattern: 'JP', dayTypes: ['D'], times: ['07:00:00', '07:10:00', '07:20:00'] }] });
const rsOf = (x) => { const d = draftLine(readLine(shared, x, 'l.xml'), { calendars: CAL }); for (const s of d.tree.sets) stackBranches(d.tree, s); return toRouteState(d, {}); };
it('a ServiceLink that runs the other way is not taken', () => { const r = rsOf(xml); expect(Object.keys(r.links)).toEqual([]); expect(r.linkStats.missing).toBe(2); });
it('a line that is not public comes in as not public', () => { expect(rsOf(xml).rs.isPublic).toBe(true); expect(rsOf(xml.replace('<Line id="L:1" version="1"', '<Line id="L:1" version="1" publication="restricted"')).rs.isPublic).toBe(false); });
