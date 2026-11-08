import { describe, it, expect } from 'vitest';
import { listLines } from '../../../src/core/import/dataset.js';
import { sharedXml, lineXml, sourceOf } from '../../fixtures/import/netex.js';

const line = (/** @type {string} */ id, /** @type {any} */ extra = {}) => lineXml({
  line: { id: `TST:Line:${id}`, name: `Line ${id}`, publicCode: id, privateCode: `P${id}`, operator: 'TST:Operator:1', network: 'TST:Network:1', ...extra },
  routes: [{ id: `TST:Route:${id}`, direction: 'outbound' }],
  patterns: [{ id: `TST:JourneyPattern:${id}`, route: `TST:Route:${id}`, points: ['TST:ScheduledStopPoint:1', 'TST:ScheduledStopPoint:2'] }],
  trips: [1, 2, 3].map((n) => ({ id: `TST:ServiceJourney:${id}-${n}`, pattern: `TST:JourneyPattern:${id}`, times: ['07:00:00', [`07:1${n}:00`, null]] })),
});

describe('the line list of a dataset', () => {
  it('reads each line file\'s Line and counts its trips; files starting with _ are shared data', async () => {
    const src = sourceOf({
      '_TST_shared_data.xml': sharedXml({}),
      '_TST_flexible_shared_data.xml': sharedXml({}),
      'TST_TST-Line-2_B.xml': line('2', { mode: 'water', submode: 'localPassengerFerry' }),
      'TST_TST-Line-1_A.xml': line('1'),
      'TST_TST-FlexibleLine-9.xml': line('9', { flexible: true }),
      'readme.txt': 'hello',
    });
    const ds = await listLines(src);
    expect(ds.problem).toBeNull();
    expect(ds.codespace).toBe('TST');
    expect(ds.shared).toEqual(['_TST_flexible_shared_data.xml', '_TST_shared_data.xml']);
    expect(ds.lines.map((l) => l.id)).toEqual(['TST:Line:1', 'TST:Line:2', 'TST:Line:9']);
    expect(ds.lines[0]).toEqual({ file: 'TST_TST-Line-1_A.xml', id: 'TST:Line:1', name: 'Line 1', publicCode: '1', privateCode: 'P1', mode: 'bus', submode: 'localBus',
      operator: 'TST:Operator:1', network: 'TST:Network:1', trips: 3, flexible: false });
    expect(ds.lines[1]).toMatchObject({ mode: 'water', submode: 'localPassengerFerry' });
    expect(ds.lines[2].flexible).toBe(true);
  });

  it('finds a Line far into its file, and says how far it has come, file by file', async () => {
    const after = (/** @type {string} */ id, /** @type {number} */ n) => line(id).replace('<ServiceFrame', `<!-- ${'x'.repeat(n)} --><ServiceFrame`);
    const src = sourceOf({ '_TST_shared_data.xml': sharedXml({}), 'TST_TST-Line-1_A.xml': line('1'), 'TST_TST-Line-7_G.xml': after('7', 1_200_000),
      'TST_TST-Line-8_H.xml': after('8', 100_000) });
    /** @type {[number, number][]} */
    const seen = [];
    const ds = await listLines(src, { onFile: (done, total) => seen.push([done, total]) });
    expect(ds.lines.map((l) => [l.id, l.name, l.trips])).toEqual([['TST:Line:1', 'Line 1', 3], ['TST:Line:7', 'Line 7', 3], ['TST:Line:8', 'Line 8', 3]]);
    expect(seen).toEqual([[1, 3], [2, 3], [3, 3]]);
  });

  it('calls a set without NeTEx files, or without line files, what it is', async () => {
    expect((await listLines(sourceOf({ 'a.txt': 'x' }))).problem).toBe('not-netex');
    expect((await listLines(sourceOf({ '_TST_shared_data.xml': sharedXml({}) }))).problem).toBe('no-lines');
    expect((await listLines(sourceOf({ 'x.xml': '<a/>' }))).problem).toBe('no-lines');
  });
});
