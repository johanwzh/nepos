import { describe, it, expect } from 'vitest';
import { checkDataset, formatReport } from '../../tools/check-import/report.js';
import { openZip } from '../../src/core/import/zip.js';
import { buildZipCompressed } from '../../src/core/zip.js';
import { sharedXml, lineXml } from '../fixtures/import/netex.js';

const enc = (/** @type {string} */ s) => new TextEncoder().encode(s);

async function dataset() {
  const shared = sharedXml({
    stops: [1, 2, 3].map((n) => ({ id: `TST:ScheduledStopPoint:${n}`, name: `Stop ${n}`, quay: n === 3 ? '' : `NSR:Quay:${n}` })),
    signs: [{ id: 'TST:DestinationDisplay:1', text: 'Stop 3 via Stop 2' }],
    dayTypes: [{ id: 'TST:DayType:wd', days: 'Weekdays' }, { id: 'TST:DayType:x' }],
    periods: [{ id: 'TST:OperatingPeriod:1', from: '2026-01-05', to: '2026-02-01' }],
    dayAssignments: [{ dayType: 'TST:DayType:wd', period: 'TST:OperatingPeriod:1' }, { dayType: 'TST:DayType:x', date: '2026-03-01' }],
    operators: [{ id: 'TST:Operator:1', name: 'Buss' }],
    extra: '<Wibble id="w"/>',
  });
  const line = (/** @type {string} */ id, /** @type {any[]} */ trips) => lineXml({ line: { id: `TST:Line:${id}`, operator: 'TST:Operator:1' }, routes: [{ id: `R${id}`, direction: 'outbound' }],
    patterns: [{ id: `JP${id}`, route: `R${id}`, points: [{ ssp: 'TST:ScheduledStopPoint:1', sign: 'TST:DestinationDisplay:1' }, 'TST:ScheduledStopPoint:2', 'TST:ScheduledStopPoint:3'] }], trips });
  const t = (/** @type {string} */ id, /** @type {string} */ dt, /** @type {string} */ at) => ({ id, pattern: id.split('-')[0], dayTypes: [dt], times: [at, '07:10:00', '07:20:00'] });
  return openZip(await buildZipCompressed([
    { name: '_TST_shared_data.xml', data: enc(shared) },
    { name: 'TST_Line_1.xml', data: enc(line('1', [t('JP1-a', 'TST:DayType:wd', '07:00:00'), t('JP1-b', 'TST:DayType:wd', '07:00:00')])) },
    { name: 'TST_Line_2.xml', data: enc(line('2', [t('JP2-a', 'TST:DayType:x', '06:00:00')])) },
  ]));
}

describe('the import checker', () => {
  it('runs the import over every line and counts what imports and what snags', async () => {
    const r = await checkDataset(await dataset(), { name: 'test', calendars: 'dataset', via: false });
    expect(r.codespace).toBe('TST');
    expect(r.lines).toEqual({ total: 2, flexible: 0, checked: 2 });
    expect(r.trips).toBe(3);
    expect(r.calendars.map((c) => c.ranges)).toEqual([[['20260105', '20260201']]]);
    expect(r.leftOver).toEqual([{ date: '20260301', trips: 1 }]);
    expect(r.noCalendar).toBe(1);
    expect(r.status).toEqual({ green: 0, amber: 1, red: 1 });
    expect(r.redLines).toEqual([{ line: 'TST:Line:2', name: 'TST:Line:2', codes: ['trip-no-calendar'] }]);
    expect(r.stopPoints).toEqual({ used: 3, noQuay: 1, notNsr: 0 });
    expect(r.signs.via).toEqual(['Stop 3 via Stop 2']);
    expect(r.columns).toEqual({ asIs: 2, merge: 1, join: 1, mergeNoNo: 1, joinNoNo: 1 });
    expect(r.dayMismatches).toBe(0);
    expect(r.dayTypes).toEqual({ 'period + weekdays': 1, dates: 1 });
    expect(r.skipped['ServiceFrame/Wibble']).toBe(1);
    const text = formatReport(r);
    expect(text).toContain('== test (TST)');
    expect(text).toContain('Lines: 0 green, 1 amber, 1 red');
    expect(text).toContain('every column exact');
  });

  it('discards calendars by default: every trip comes in, via signs are rewritten, columns count without trip numbers too', async () => {
    const r = await checkDataset(await dataset(), { name: 'test' });
    expect(r.calendarMode).toBe('discard');
    expect(r.trips).toBe(3);
    expect(r.noCalendar).toBe(0);
    expect(r.leftOver).toEqual([]);
    expect(r.status.red).toBe(0); // amber only for the stop without a quay
    expect(Object.keys(r.issues).filter((k) => /calendar|dates/.test(k))).toEqual([]);
    expect(r.signs).toMatchObject({ via: [], rewritten: 1, withVias: 1 });
    expect(r.columns.asIs).toBe(3);
    expect(formatReport(r)).toContain('Calendars: discarded');
    expect(formatReport(r)).toContain('without trip numbers');
  });

  it('says when a file is not a NeTEx dataset', async () => {
    const r = await checkDataset({ names: ['a.txt'], read: async () => enc('x') }, { name: 'x' });
    expect(r.problem).toBe('not-netex');
    expect(formatReport(r)).toContain('Not importable: not-netex');
  });
});
