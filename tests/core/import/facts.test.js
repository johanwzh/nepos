import { describe, it, expect } from 'vitest';
import { readShared, readLine } from '../../../src/core/import/read.js';
import { draftLine } from '../../../src/core/import/lines.js';
import { lineFacts } from '../../../src/core/import/facts.js';
import { sharedXml, lineXml } from '../../fixtures/import/netex.js';

const shared = readShared([sharedXml({
  stops: [1, 2, 3].map((n) => ({ id: `S:${n}`, name: `Stop ${n}`, quay: `NSR:Quay:${n}` })),
  signs: [{ id: 'DD:sentrum', text: 'Sentrum' }, { id: 'DD:via', text: 'Havna via Torget' }, { id: 'DD:real', text: 'Havna', vias: ['DD:sentrum'] }],
  notices: [{ id: 'N:1', text: 'Bestill dagen før' }, { id: 'N:2', text: 'Venter på ferja' }, { id: 'N:3', text: 'På holdeplassen' }],
  assignments: [{ notice: 'N:1', object: 'T:1' }, { notice: 'N:2', object: 'JP:out-2' }, { notice: 'N:3', object: 'S:2' }],
  dayTypes: [{ id: 'D:wd', days: 'Weekdays' }],
  periods: [{ id: 'P:all', from: '2026-01-05', to: '2026-02-01' }],
  dayAssignments: [{ dayType: 'D:wd', period: 'P:all' }],
  links: [{ id: 'L:12', from: 'S:1', to: 'S:2', distance: 800, coords: [[10.1, 59.1], [10.2, 59.2]] }],
})]);

const ld = readLine(shared, lineXml({
  line: { id: 'L:1', operator: 'O:1' },
  routes: [{ id: 'R:out', direction: 'outbound' }, { id: 'R:in', direction: 'inbound' }],
  patterns: [
    { id: 'JP:out', route: 'R:out', points: [{ ssp: 'S:1', sign: 'DD:via' }, 'S:2', 'S:3'], links: ['L:12'] },
    { id: 'JP:in', route: 'R:in', points: [{ ssp: 'S:3', sign: 'DD:real' }, 'S:2', 'S:1'] },
  ],
  trips: [
    { id: 'T:1', pattern: 'JP:out', tripNo: '12', dayTypes: ['D:wd'], times: ['07:00:00', '07:10:00', ['07:20:00', null]] },
    { id: 'T:2', pattern: 'JP:out', tripNo: '3', dayTypes: ['D:wd'], times: ['08:00:00', '08:10:00', ['08:20:00', null]] },
    { id: 'T:3', pattern: 'JP:in', dayTypes: ['D:wd'], times: ['09:00:00', '09:10:00', ['09:20:00', null]] },
  ],
}), 'l.xml');

describe('the facts of a line, as they will land', () => {
  const facts = lineFacts(draftLine(ld, { calendars: [{ id: 'A', name: 'All', ranges: [['20260105', '20260201']] }] }));

  it('lists the destination signs with their trips, marking "via" in a text without via stops', () => {
    expect(facts.signs).toEqual([
      { text: 'Havna via Torget', vias: [], trips: 2, viaWord: true, rewrittenFrom: '' },
      { text: 'Havna', vias: ['Sentrum'], trips: 1, viaWord: false, rewrittenFrom: '' },
    ]);
  });

  it('lists the notices on trips and on stops, and those Nepos cannot place', () => {
    expect(facts.notices).toEqual([{ text: 'Venter på ferja', trips: 0, stops: 2 }, { text: 'Bestill dagen før', trips: 1, stops: 0 }]);
    expect(facts.unplaced.map((n) => n.text)).toEqual(['På holdeplassen']);
  });

  it('counts the trip numbers', () => {
    expect(facts.numbers).toEqual({ trips: 3, numbered: 2, distinct: 2, first: '3', last: '12' });
  });

  it('counts the stop pairs with a drawn route from the dataset, and those without', () => {
    expect(facts.links).toEqual({ pairs: 4, imported: 1, missing: 3 });
  });
});
