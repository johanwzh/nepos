// Interchanges on round trips and on trips split by dates (review 28, backlog 153; appendix B-4 and B-5): the visit number of a stop called at twice,
// and one interchange per target journey that runs on the same days as the source (not the first one found).
import { describe, it, expect } from 'vitest';
import { ern, run, CAL, ORGS } from './review-c-helpers.js';
import { probeExport } from '../../../tools/probe-export/checks.js';

const ixs = (/** @type {string} */ xml) => [...xml.matchAll(/<ServiceJourneyInterchange id="([^"]+)"[^>]*>([\s\S]*?)<\/ServiceJourneyInterchange>/g)].map((m) => ({ id: m[1], body: m[2] }));
const refOf = (/** @type {string} */ body, /** @type {string} */ el) => new RegExp(`<${el} ref="([^"]+)"`).exec(body)?.[1] ?? '';
// January 2026: Monday 5 to Sunday 18; the weekends are 10, 11, 17 and 18
// the last stop (row 3) of trip 1, or of trip 0, is switched off on the weekends: those days make a journey of their own without it
const WEEKENDS = ['#UNT;1;3;20260110;16384;20260111;16384;0;0;', '#UNT;1;3;20260117;16384;20260118;16384;0;0;'];
const WEEKENDS_SRC = ['#UNT;0;3;20260110;16384;20260111;16384;0;0;', '#UNT;0;3;20260117;16384;20260118;16384;0;0;'];

describe('visit numbers (review 28, B-4)', () => {
  // rows: A, B, A. Trip 0 goes A-B-A; trip 1 leaves from A
  const rows = [0, 1, 0];
  it('an interchange at the second visit to a stop says so: FromVisitNumber 2, and no ToVisitNumber for the first', () => {
    const x = run(ern({ rows, cols: [{ t: ['0700', '0710', '0720'], ix: [2, 1, 0, 2048] }, { t: ['0722', '0740', ''] }] }));
    const [ix] = ixs(x.line);
    expect(ixs(x.line)).toHaveLength(1);
    expect(ix.body).toContain('<FromVisitNumber>2</FromVisitNumber>');
    expect(ix.body).not.toContain('ToVisitNumber');
    // the element order of the NeTEx XSD: FromPointRef, FromVisitNumber, ToPointRef, FromJourneyRef
    expect(ix.body.indexOf('<FromPointRef')).toBeLessThan(ix.body.indexOf('<FromVisitNumber'));
    expect(ix.body.indexOf('<FromVisitNumber')).toBeLessThan(ix.body.indexOf('<ToPointRef'));
    expect(x.probe.errors).toEqual([]);
  });
  it('the second visit on the target side: ToVisitNumber 2, placed after ToPointRef', () => {
    // trip 0 B-A (ends at A), trip 1 A-B-A-C leaving the second A
    const x = run(ern({ rows: [0, 1, 0, 2], cols: [{ t: ['', '0640', '0650', ''], ix: [2, 1, 2, 1024] }, { t: ['0700', '0710', '0720', '0730'] }] }));
    const [ix] = ixs(x.line);
    expect(ixs(x.line)).toHaveLength(1);
    expect(ix.body).toContain('<ToVisitNumber>2</ToVisitNumber>');
    expect(ix.body).not.toContain('FromVisitNumber');
    expect(ix.body.indexOf('<ToPointRef')).toBeLessThan(ix.body.indexOf('<ToVisitNumber'));
    expect(ix.body.indexOf('<ToVisitNumber')).toBeLessThan(ix.body.indexOf('<FromJourneyRef'));
    expect(x.probe.errors).toEqual([]);
  });
  it('an ordinary interchange at the first visit has no visit numbers', () => {
    const x = run(ern({ rows: [0, 1, 2], cols: [{ t: ['0700', '0710', '0720'], ix: [2, 1, 2, 2048] }, { t: ['', '', '0722'] }] }));
    expect(x.line).not.toContain('VisitNumber');
  });
});

describe('the probe checks both (review 28)', () => {
  const text = ern({ rows: [0, 1, 0], cols: [{ t: ['0700', '0710', '0720'], ix: [2, 1, 0, 2048] }, { t: ['0722', '0740', ''] }] });
  const reprobe = (/** @type {(xml: string) => string} */ edit) => {
    const x = run(text);
    return probeExport({ files: new Map(x.files.map((f) => [f.name, edit(f.xml)])), project: { codespace: 'TST', routes: [{ code: '50', text }], calendars: CAL, orgs: ORGS, orgMode: 'codespace' } }).errors;
  };
  it('a left-out visit number is an error: the stop is called at twice', () => {
    expect(reprobe((xml) => xml)).toEqual([]);
    expect(reprobe((xml) => xml.replace(/\s*<FromVisitNumber>2<\/FromVisitNumber>/, '')).some((e) => /visit 1 → 1 in the export, 2 → 1 in the timetable/.test(e))).toBe(true);
  });
  it('an interchange left out, or one too many, changes the count', () => {
    expect(reprobe((xml) => xml.replace(/<ServiceJourneyInterchange id[\s\S]*?<\/ServiceJourneyInterchange>/, '').replace(/<journeyInterchanges>\s*<\/journeyInterchanges>/, '')).some((e) => /0 interchanges in the export, 1 in the timetables/.test(e))).toBe(true);
  });
});

describe('a target trip split by dates (review 28, B-5)', () => {
  // rows A, B, C, D. Trip 1 runs daily but not to D on weekends; the interchange is at B
  const target = { t: ['0650', '0715', '0725', '0735'] };
  it('the source runs on weekends only: it joins the target journey that runs on weekends, not the weekday one', () => {
    const x = run(ern({ rows: [0, 1, 2, 3], cols: [{ t: ['0700', '0710', '0720', ''], dc: '67', ix: [1, 1, 1, 1024] }, target], extra: WEEKENDS }));
    const list = ixs(x.line);
    expect(list).toHaveLength(1);
    // the usual (weekday) journey keeps the column's ID; the weekend journey has one of its own
    expect(refOf(list[0].body, 'ToJourneyRef')).not.toBe('TST:ServiceJourney:5f0c2e1a-1111-4aaa-8bbb-000000000002');
    expect(x.probe.errors).toEqual([]);
  });
  it('a source that runs daily gets one interchange per target journey: the weekday one and the weekend one', () => {
    const x = run(ern({ rows: [0, 1, 2, 3], cols: [{ t: ['0700', '0710', '0720', ''], ix: [1, 1, 1, 1024] }, target], extra: WEEKENDS }));
    const list = ixs(x.line);
    expect(list).toHaveLength(2);
    expect(new Set(list.map((i) => i.id)).size).toBe(2);
    expect(new Set(list.map((i) => refOf(i.body, 'ToJourneyRef'))).size).toBe(2);
    expect(new Set(list.map((i) => refOf(i.body, 'FromJourneyRef'))).size).toBe(1);
    expect(x.probe.errors).toEqual([]);
  });
  it('both trips split on the same days: weekday to weekday, weekend to weekend, nothing crossed', () => {
    const x = run(ern({ rows: [0, 1, 2, 3], cols: [{ t: ['0700', '0710', '0720', '0730'], ix: [1, 1, 1, 1024] }, target], extra: [...WEEKENDS_SRC, ...WEEKENDS] }));
    const list = ixs(x.line);
    expect(list).toHaveLength(2);
    // the usual journeys (weekdays) end in 0001 / 0002; a weekend journey has an ID of its own: both ends are usual, or neither is
    const usual = list.map((i) => [refOf(i.body, 'FromJourneyRef').endsWith('0001'), refOf(i.body, 'ToJourneyRef').endsWith('0002')]);
    expect(usual.filter(([a, b]) => a !== b)).toEqual([]);
    expect(usual.filter(([a]) => a)).toHaveLength(1);
    expect(x.probe.errors).toEqual([]);
  });
  it('the connection after midnight still finds its journey: the target leaves earlier in the day, so it is the next day\'s', () => {
    // the source arrives 23:50 on a Friday-only trip (5); the target leaves 00:10 each day: it joins the target of Saturday (the day after)
    const x = run(ern({ rows: [0, 1, 2, 3], cols: [{ t: ['2330', '2350', '2355', ''], dc: '5', ix: [1, 1, 1, 1024] }, { t: ['0005', '0010', '0020', '0030'], dc: '6' }] }));
    expect(ixs(x.line)).toHaveLength(1);
    expect(x.probe.errors).toEqual([]);
  });
  it('and not when the target never runs the day after', () => {
    const x = run(ern({ rows: [0, 1, 2, 3], cols: [{ t: ['2330', '2350', '2355', ''], dc: '5', ix: [1, 1, 1, 1024] }, { t: ['0005', '0010', '0020', '0030'], dc: '4' }] }));
    expect(ixs(x.line)).toHaveLength(0);
  });
  it('the interchange id of the usual target journey is the one it always had', () => {
    const x = run(ern({ rows: [0, 1, 2, 3], cols: [{ t: ['0700', '0710', '0720', ''], ix: [1, 1, 1, 1024] }, target] }));
    expect(ixs(x.line).map((i) => i.id)).toEqual(['TST:ServiceJourneyInterchange:5f0c2e1a-1111-4aaa-8bbb-000000000001-1-1-1']);
  });
});
