// Point 7 of the user's 15 (backlog 153, 2026-12-24): an interchange between two trips that never run on the same day is not written by the
// export (journeys.js, interchangeTargets). The check says so, mildly (a warning, never an error), with the same function as the export.
import { describe, it, expect } from 'vitest';
import { checkForExport } from '../../src/core/export-check.js';
import { miniErn, gridOf, buildLine } from '../fixtures/mini-line.js';

const check = (/** @type {any} */ rs) => checkForExport({ routes: [{ code: '1', rs, status: 'ok' }], orgs: [], register: null, orgMode: 'codespace', codespace: 'TST', orgsProblem: '', brandings: [], brandingsProblem: '', speedLimits: null,
  calendars: [{ id: 'h1', name: 'V', ranges: /** @type {[string, string][]} */ ([['20260101', '20260630']]) }], quayInfo: new Map() });
const meet = (/** @type {any[]} */ list) => list.filter((i) => i.code === 'ix-never-meet');

/** Two trips, the first with an interchange at Beta (row 1) to the second; their day codes, trip numbers and times as given. */
function pair({ a = '6', b = '7', times = [['0700', '0627', '0720'], ['0800', '0627', '0820']], type = 'stayseated' } = {}) {
  const { rs, grid } = gridOf(miniErn({ times }));
  grid.cols[0].dayCode = a; grid.cols[1].dayCode = b;
  grid.cols[0].tripNo = 'STAY'; grid.cols[1].tripNo = 'SEATED';
  grid.cols[0].cells[1].interchange = { targetC: 1, targetR: 1, type };
  return { rs, grid };
}

describe('an interchange between trips that never meet', () => {
  it('is a warning on the feeder: trips on Saturday and on Sunday never meet', () => {
    const { rs } = pair();
    const found = meet(check(rs));
    expect(found).toHaveLength(1);
    expect(found[0].level).toBe('warning');
    expect(found[0].route).toBe('1');
    expect(found[0].where.column).toBe(1);
    expect(found[0].where.row).toBe(1);
    expect(found[0].detail).toBe('STAY (0627)|SEATED (0627)');
  });
  it('is the same for a guaranteed and for a stay-seated interchange', () => {
    expect(meet(check(pair({ type: 'guaranteed' }).rs))).toHaveLength(1);
  });
  it('is not said when the trips run on the same day', () => {
    expect(meet(check(pair({ a: '6', b: '6' }).rs))).toEqual([]);
    expect(meet(check(pair({ a: 'D', b: '7' }).rs))).toEqual([]);
  });
  it('is not said for a night connection: a Saturday trip arriving at 23:50, the Sunday trip leaving at 00:10 (the next day)', () => {
    expect(meet(check(pair({ times: [['2300', '2350', '2355'], ['0005', '0010', '0020']] }).rs))).toEqual([]);
  });
  it('without a trip number the trip is named by its column', () => {
    const { rs, grid } = pair();
    grid.cols[0].tripNo = ''; grid.cols[1].tripNo = '';
    expect(meet(check(rs))[0].detail).toBe('#1 (0627)|#2 (0627)');
  });
  it('is said once, not once per run of the check, and never as an error: the export is not stopped', () => {
    const issues = check(pair().rs);
    expect(issues.filter((i) => i.level === 'error' && /meet/.test(i.code))).toEqual([]);
    expect(meet(issues)).toHaveLength(1);
  });
  it('is not said for a trip that is cut short on its own days, as long as one of its journeys meets (a time off on one day)', () => {
    const { rs, grid } = pair({ a: 'D', b: '7' });
    // the feeder does not call at Beta on Mondays to Saturdays: the Sunday journey still meets the target
    grid.cols[0].cells[1].dates = [{ on: false, from: '20260101', to: '20260131' }];
    expect(meet(check(rs))).toEqual([]);
  });
  it('is not said twice for a trip that is itself the problem: a target with no time at that stop has no interchange to write (another matter)', () => {
    const { rs, grid } = pair();
    grid.cols[1].cells[1] = null;
    expect(meet(check(rs))).toEqual([]);
  });
  it('agrees with the export: it writes no ServiceJourneyInterchange exactly when the check says the trips never meet', () => {
    const bad = pair(), good = pair({ a: '6', b: '6' });
    expect(meet(check(bad.rs))).toHaveLength(1);
    expect(buildLine(bad.rs).line).not.toContain('<ServiceJourneyInterchange');
    expect(meet(check(good.rs))).toEqual([]);
    expect(buildLine(good.rs).line).toContain('<ServiceJourneyInterchange');
  });
  it('has its text in both languages', async () => {
    const { t, setLang } = await import('../../src/i18n/strings.js');
    setLang('no');
    expect(t('chk:ix-never-meet', 'STAY (0627)|SEATED (0627)')).toBe('Korrespondansen fra tur STAY (0627) til tur SEATED (0627) blir ikke med i eksporten: turene møtes aldri på dagene de går.');
    setLang('en');
    expect(t('chk:ix-never-meet', 'STAY (0627)|SEATED (0627)')).toBe('The interchange from trip STAY (0627) to trip SEATED (0627) is not in the export: the trips never meet on the days they run.');
  });
});
