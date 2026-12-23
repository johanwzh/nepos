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
