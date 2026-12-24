// The export fixes of the full code review (backlog 153, Batch C), one describe per number. Each starts from the probe's case.
import { describe, it, expect } from 'vitest';
import { ern, run } from './review-c-helpers.js';

describe('26: a time of 24:00 or later is written as the next day', () => {
  const r = run(ern({ rows: [0, 1, 2], cols: [{ t: ['2350', '2410', '2510'] }] }));
  it('writes 00:10 on day +1 and 01:10 on day +1, never an hour over 23', () => {
    expect(r.line).not.toMatch(/<(Arrival|Departure)Time>2[4-9]:/);
    expect(r.line).toContain('<DepartureTime>23:50:00</DepartureTime>');
    expect(r.line).toMatch(/<DepartureTime>00:10:00<\/DepartureTime>\s*<DepartureDayOffset>1<\/DepartureDayOffset>/);
    expect(r.line).toMatch(/<ArrivalTime>01:10:00<\/ArrivalTime>\s*<ArrivalDayOffset>1<\/ArrivalDayOffset>/);
  });
  it('a time already on day +1 with an hour of 24 or more goes to day +2', () => {
    const t = ern({ rows: [0, 1], cols: [{ t: ['2350', '0010'] }] }).replace('#TRC;0;0010;0;', '#TRC;0;2410;1;');
    const x = run(t);
    expect(x.line).toMatch(/<ArrivalTime>00:10:00<\/ArrivalTime>\s*<ArrivalDayOffset>2<\/ArrivalDayOffset>/);
  });
  it('the probe and the check agree with it', () => {
    expect(r.probe.errors).toEqual([]);
  });
});

describe('29: a or p on the arrival time of a waiting stop counts as on the stop', () => {
  // rows: A, B (arrival), B (departure), C
  const wait = (/** @type {number[]} */ m) => run(ern({ rows: [0, 1, 1, 2], cols: [{ t: ['0700', '0710', '0715', '0720'], m }] }));
  const points = (/** @type {string} */ xml) => [...xml.matchAll(/<StopPointInJourneyPattern id[\s\S]*?<\/StopPointInJourneyPattern>/g)].map((m) => m[0]);
  it('a on the arrival row: nobody boards there', () => {
    const p = points(wait([0, 1, 0, 0]).line);
    expect(p).toHaveLength(3);
    expect(p[1]).toContain('<ForBoarding>false</ForBoarding>');
    expect(p[1]).not.toContain('<ForAlighting>false</ForAlighting>');
  });
  it('p on the arrival row: nobody gets off there', () => {
    const p = points(wait([0, 2, 0, 0]).line);
    expect(p[1]).toContain('<ForAlighting>false</ForAlighting>');
    expect(p[1]).not.toContain('<ForBoarding>false</ForBoarding>');
  });
  it('a on the departure row still works, and the probe agrees with all of them', () => {
    expect(points(wait([0, 0, 1, 0]).line)[1]).toContain('<ForBoarding>false</ForBoarding>');
    for (const m of [[0, 1, 0, 0], [0, 2, 0, 0], [0, 0, 1, 0]]) expect(wait(m).probe.errors).toEqual([]);
  });
  it('a on one row and p on the other: nobody on or off, and the export check says so', () => {
    const x = wait([0, 1, 2, 0]);
    expect(x.issues.some((i) => i.code === 'stop-no-use')).toBe(true);
  });
});

describe('31: a control character in a text is left out when writing', () => {
  it('a note, a name and a line name with a vertical tab give a readable file', () => {
    const t = ern({ rows: [0, 1], cols: [{ t: ['0700', '0710'] }], name: 'Lin\u000bje', extra: ['#FOT;0;-1;Tur\u0001merknad;nob'] });
    const x = run(t);
    for (const xml of x.files.map((f) => f.xml)) expect(xml).not.toMatch(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/);
    expect(x.line).toContain('Turmerknad');
    expect(x.probe.errors).toEqual([]);
  });
  it('tab, line feed and carriage return stay', () => {
    const t = ern({ rows: [0, 1], cols: [{ t: ['0700', '0710'] }], extra: ['#FOT;0;-1;Tur\tmerknad;nob'] });
    expect(run(t).line).toContain('Tur\tmerknad');
  });
});

describe('32: the same note on both times of a waiting stop is exported once', () => {
  it('one NoticeAssignment with one id', () => {
    const x = run(ern({ rows: [0, 1, 1, 2], cols: [{ t: ['0700', '0710', '0715', '0720'] }], extra: ['#FOT;0;1;Venter;nob', '#FOT;0;2;Venter;nob'] }));
    const ids = [...x.line.matchAll(/<NoticeAssignment id="([^"]+)"/g)].map((m) => m[1]);
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
    expect(x.probe.errors).toEqual([]);
  });
  it('two different notes on the two times are both kept', () => {
    const x = run(ern({ rows: [0, 1, 1, 2], cols: [{ t: ['0700', '0710', '0715', '0720'] }], extra: ['#FOT;0;1;Venter;nob', '#FOT;0;2;Avgang;nob'] }));
    expect(x.line).toContain('<Text>Venter</Text>');
    expect(x.line).toContain('<Text>Avgang</Text>');
  });
});

describe('27: a line that runs on no day is left out of the export, with a message', () => {
  const live = ern({ rows: [0, 1], cols: [{ t: ['0700', '0710'] }] });
  const dead = ern({ rows: [0, 1], cols: [{ t: ['0800', '0810'] }], code: '51' }).replaceAll('8bbb', '8ccc'); // its own trip ids
  const empty = [{ id: 'h1', name: 'Tom', ranges: /** @type {[string, string][]} */ ([]) }];
  const monFri = [{ id: 'h1', name: 'Uke', ranges: /** @type {[string, string][]} */ ([['20260105', '20260109']]) }];

  it('a calendar without dates: no line file, a warning that names the line, and nothing else exported from it', () => {
    const x = run([live, dead], { calendars: empty });
    expect(x.files.some((f) => f.name.includes('-Line-'))).toBe(false);
    const issue = x.issues.find((i) => i.code === 'route-never-runs');
    expect(issue).toMatchObject({ level: 'warning', route: '50' });
    expect(x.issues.find((i) => i.code === 'route-never-runs' && i.route === '51')).toBeDefined();
  });
  it('with nothing left to export the check still stops the export', () => {
    expect(run(live, { calendars: empty }).issues.some((i) => i.code === 'no-trips' && i.level === 'error')).toBe(true);
  });
  it('a Saturday trip in a Monday to Friday period: that line is left out, the other line is exported', () => {
    const sat = ern({ rows: [0, 1], cols: [{ t: ['0800', '0810'], dc: '6' }], code: '51' }).replaceAll('8bbb', '8ccc');
    const x = run([live, sat], { calendars: monFri });
    const files = x.files.filter((f) => f.name.includes('-Line-')).map((f) => f.name);
    expect(files).toHaveLength(1);
    expect(files[0]).toContain('-Line-50');
    expect(x.issues.filter((i) => i.code === 'route-never-runs').map((i) => i.route)).toEqual(['51']);
    expect(x.issues.some((i) => i.level === 'error' && i.code === 'no-trips')).toBe(false);
    expect(x.probe.errors).toEqual([]);
  });
  it('one dead trip among living ones is still only a warning, and the line is exported', () => {
    const two = ern({ rows: [0, 1, 2], cols: [{ t: ['0700', '0710', '0720'] }, { t: ['0800', '0810', ''], dc: '6' }] });
    const x = run(two, { calendars: monFri });
    expect(x.issues.map((i) => i.code)).toContain('no-operating-days');
    expect(x.issues.map((i) => i.code)).not.toContain('route-never-runs');
    expect(x.line.match(/<ServiceJourney /g)).toHaveLength(1);
  });
  it('a project with no calendar at all: the check does not say lines never run or that nothing is left (the export does not ask for days then)', () => {
    const x = run([live, dead], { calendars: [] });
    expect(x.issues.some((i) => i.code === 'route-never-runs')).toBe(false);
    expect(x.issues.some((i) => i.code === 'no-trips')).toBe(false);
    expect(x.issues.some((i) => i.code === 'calendar-missing' && i.level === 'error')).toBe(true);
  });
  it('the new warning has a text in both languages', async () => {
    const { STRINGS } = await import('../../../src/i18n/strings.js');
    const { CHECK_CODES } = await import('../../../src/core/export-check.js');
    expect(CHECK_CODES).toContain('route-never-runs');
    for (const lang of ['en', 'no']) expect(/** @type {any} */ (STRINGS)[lang]['chk:route-never-runs']).toBeTruthy();
  });
});

describe('21: two line files with the same trips (a copied file, a sync conflict copy)', () => {
  const text = ern({ rows: [0, 1], cols: [{ t: ['0700', '0710'] }] });
  /** The same trips under another line number: only the line's own number, name and organisation ids differ. */
  const copy = text.replace('#RUT;-1;50;Linje 50', '#RUT;-1;51;Linje 51');
  it('the check says so with an error naming both lines, once', () => {
    const x = run([text, copy]);
    const found = x.issues.filter((i) => i.code === 'duplicate-trip-ids');
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ level: 'error', route: '51' });
    // the detail names both files (point 14, user 2026-12-24: it was '50|1', the other line and a count)
    expect(JSON.parse(found[0].detail)).toMatchObject({ label: '50', files: [{ name: '50' }, { name: '51' }] });
  });
  it('two different lines are fine (a line duplicated in the app gets new trip ids)', () => {
    const other = ern({ rows: [0, 1], cols: [{ t: ['0700', '0710'] }], code: '52' }).replaceAll(/5f0c2e1a-1111-4aaa-8bbb-00000000000(\d)/g, '5f0c2e1a-1111-4aaa-8ddd-00000000000$1');
    expect(run([text, other]).issues.map((i) => i.code)).not.toContain('duplicate-trip-ids');
  });
  it('the table sets count too: the same set id in two lines', () => {
    const setId = '#TRA;Tur';
    const withSet = (/** @type {string} */ t, /** @type {string} */ uid) => t.replace(setId, `${setId}\r\n#UID;${uid}`);
    const a = withSet(text, '6a0c2e1a-2222-4aaa-8bbb-000000000001');
    const b = withSet(ern({ rows: [0, 1], cols: [{ t: ['0800', '0810'] }], code: '53' }).replaceAll(/5f0c2e1a-1111-4aaa-8bbb-00000000000(\d)/g, '5f0c2e1a-1111-4aaa-8eee-00000000000$1'), '6a0c2e1a-2222-4aaa-8bbb-000000000001');
    expect(run([a, b]).issues.filter((i) => i.code === 'duplicate-trip-ids')).toHaveLength(1);
  });
  it('the error has a text in both languages', async () => {
    const { STRINGS } = await import('../../../src/i18n/strings.js');
    const { CHECK_CODES } = await import('../../../src/core/export-check.js');
    expect(CHECK_CODES).toContain('duplicate-trip-ids');
    const detail = JSON.stringify({ label: 'BUS2', files: [{ name: '50', savedAt: null, copy: false }, { name: '51', savedAt: null, copy: true }] });
    for (const lang of ['en', 'no']) expect(/** @type {any} */ (STRINGS)[lang]['chk:duplicate-trip-ids'](detail)).toContain('50.txt');
  });
});

describe('39: an a on a trip\'s first stop and a p on its last say nothing (user 2026-12-23)', () => {
  const plain = ern({ rows: [0, 1, 2], cols: [{ t: ['0700', '0710', '0720'] }] });
  const marked = ern({ rows: [0, 1, 2], cols: [{ t: ['0700', '0710', '0720'], m: [1, 0, 2] }] }); // a on the first, p on the last
  it('the export check does not stop the export for them', () => {
    expect(run(marked).issues.filter((i) => i.code === 'stop-no-use')).toEqual([]);
  });
  it('the export is the same as without the marks: nothing written for them, the same pattern', () => {
    const a = run(plain), b = run(marked);
    expect(b.line).toBe(a.line);
    expect(b.probe.errors).toEqual([]);
  });
  it('the a still means no boarding on a stop that is not the first', () => {
    const x = run(ern({ rows: [0, 1, 2], cols: [{ t: ['0700', '0710', '0720'], m: [0, 1, 0] }] }));
    expect(x.line).toContain('<ForBoarding>false</ForBoarding>');
    expect(x.probe.errors).toEqual([]);
  });
});
