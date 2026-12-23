// The import on real Norwegian datasets and on a Nepos export. They live outside the repository (in the maintainer's
// workspace, beside it): each test is skipped when its data is not there.
import { describe, it, expect } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { openZip, listLines, readShared, readLine, textOf, linePeriods, suggestFromPeriods, draftLine, setGrid, dayMismatches, calendarCoverage,
  toRouteState, stackBranches, isSettled } from '../../../src/core/import/index.js';
import { ownDates, weekdaysFromDates, setCalendars } from '../../../src/core/import/lines.js';
import { unionDays, tripDays } from '../../../src/core/calendars.js';
import { dayCodeFor } from '../../../src/core/day-codes.js';
import { serializeERN } from '../../../src/core/ern/serialize.js';
import { parseERN } from '../../../src/core/ern/parse.js';
import { buildNeTExFiles } from '../../../src/core/netex/export.js';
import { tripFacts, readAll } from '../../fixtures/import/roundtrip.js';

const ROOT = resolve(__dirname, '../../../../..');
const DATA = join(ROOT, 'references', 'import-data-examples');
const zipAt = (/** @type {string} */ name) => join(DATA, name);
// The trial dataset is read from its zip, as Entur delivers it (the tests used to look for an unpacked folder that is not there, so they never ran; review 79)
const TEL = zipAt('rb_tel-aggregated-netex.zip');
const telSource = () => openZip(new Uint8Array(readFileSync(TEL)));

/** @typedef {import('../../../src/core/calendars.js').Calendar} Calendar */
const cal = (/** @type {string} */ id, /** @type {string} */ a, /** @type {string} */ b) => /** @type {Calendar} */ ({ id, name: id, ranges: [[a, b]] });

describe.skipIf(!existsSync(TEL))('the trial dataset', () => {
  it('suggests its four calendars, leaves only 24.12 and 31.12, and every trip\'s days come out exact', async () => {
    const src = telSource();
    const list = await listLines(src);
    const shared = readShared(await Promise.all(list.shared.map(async (n) => textOf(await src.read(n)))));
    const four = [cal('a', '20261104', '20261213'), cal('b', '20261214', '20261223'), cal('c', '20261225', '20261230'), cal('d', '20270101', '20270321')];
    // as the user would: 24.12 and 31.12 added to the calendars before them
    const withEves = [cal('a', '20261104', '20261213'), cal('b', '20261214', '20261224'), cal('c', '20261225', '20261231'), cal('d', '20270101', '20270321')];
    /** @type {ReturnType<typeof linePeriods>[]} */ const periods = [];
    /** @type {{ key: string, dates: string[] }[]} */ const all = [];
    let trips = 0, instances = 0, exact = 0, settledSets = 0;
    for (const h of list.lines.filter((l) => !l.flexible)) {
      const ld = readLine(shared, textOf(await src.read(h.file)), h.file);
      periods.push(linePeriods(ld));
      const draft = draftLine(ld, { calendars: withEves });
      for (const t of draft.trips) all.push({ key: t.id, dates: t.dates });
      trips += draft.trips.length;
      expect(draft.noCalendar).toEqual([]);
      expect(draft.outside).toEqual([]);
      // Every trip, on its own (As is): day code and own dates give exactly its dates in its set's calendars
      for (const set of draft.tree.sets) {
        const periodDays = unionDays(setCalendars(draft, set));
        for (const p of set.pids) for (const id of draft.byPid.get(p) ?? []) {
          const inst = /** @type {any} */ (draft.instances.get(id));
          const code = /** @type {string} */ (dayCodeFor(new Set(inst.trip.weekdays?.length ? inst.trip.weekdays : weekdaysFromDates(inst.dates, periodDays)), true));
          expect(tripDays(periodDays, { dayCode: code, dates: ownDates(inst.dates, periodDays, code) })).toEqual(inst.dates);
          instances++;
          exact++;
        }
        if (stackBranches(draft.tree, set)) {
          settledSets++;
          expect(dayMismatches(setGrid(draft, set, 'merge'))).toEqual([]);
        }
      }
      // A trip's instances together hold all its dates
      for (const t of draft.trips) {
        const got = [...draft.instances.values()].filter((i) => i.trip === t).flatMap((i) => i.dates).sort();
        expect(got).toEqual(t.dates);
      }
    }
    expect(trips).toBe(8829);
    expect(exact).toBe(instances);
    expect(settledSets).toBeGreaterThan(0);
    expect(suggestFromPeriods(periods).map((c) => c.ranges)).toEqual(four.map((c) => c.ranges));
    const cov = calendarCoverage(all, four);
    expect(cov.outside.map((o) => o.date)).toEqual(['20261224', '20261231']);
    expect(cov.twice).toEqual([]);
    expect([...cov.perTrip.values()].filter((c) => c.length > 1).length).toBe(22);
  }, 300_000);
});

describe.skipIf(!existsSync(TEL))('the trial dataset\'s busiest line', () => {
  it('merges identical trips: 503 outbound trips into 197 columns, 492 inbound into 189', async () => {
    const src = telSource();
    const list = await listLines(src);
    const shared = readShared(await Promise.all(list.shared.map(async (n) => textOf(await src.read(n)))));
    const file = /** @type {string} */ (list.lines.find((l) => l.publicCode === 'M1')?.file);
    const draft = draftLine(readLine(shared, textOf(await src.read(file)), file), { calendars: [cal('all', '20261104', '20270321')] });
    const counts = draft.tree.sets.map((s) => (stackBranches(draft.tree, s), [s.name, setGrid(draft, s, 'as-is').grid.cols.length, setGrid(draft, s, 'merge').grid.cols.length]));
    expect(counts).toEqual([['Outbound', 503, 197], ['Inbound', 492, 189]]);
  }, 60_000);
});

describe.skipIf(!existsSync(zipAt('rb_atu-aggregated-netex.zip')))('periods given by OperatingDays', () => {
  it('gives every trip its days', async () => {
    const { lines } = await readAll(openZip(new Uint8Array(readFileSync(zipAt('rb_atu-aggregated-netex.zip')))));
    const trips = lines.flatMap((ld) => draftLine(ld, { calendars: [] }).trips);
    expect(trips).toHaveLength(49);
    expect(trips.every((t) => t.dates.length > 0)).toBe(true);
  });
});

describe.skipIf(!existsSync(zipAt('rb_flt-aggregated-netex.zip')))('dated trips', () => {
  it('skips the cancelled and replaced ones', async () => {
    const { lines } = await readAll(openZip(new Uint8Array(readFileSync(zipAt('rb_flt-aggregated-netex.zip')))));
    const drafts = lines.map((ld) => draftLine(ld, { calendars: [] }));
    expect(drafts.reduce((s, d) => s + d.cancelled, 0)).toBe(5);
    expect(drafts.reduce((s, d) => s + d.replaced, 0)).toBe(83);
    expect(drafts.flatMap((d) => d.trips).filter((t) => t.dates.length).length).toBe(21531 - 88);
  }, 120_000);
});

const PRT = join(ROOT, 'data-dev', 'PRT', 'exports', '2026-11-07T224742');
const prtZip = existsSync(PRT) ? readdirSync(PRT).find((f) => f.endsWith('.zip')) : undefined;

describe.skipIf(!prtZip)('a Nepos export, imported', () => {
  it('gives back the same trips when exported and imported again', async () => {
    const { lines } = await readAll(openZip(new Uint8Array(readFileSync(join(PRT, /** @type {string} */ (prtZip))))));
    const dates = lines.flatMap((ld) => draftLine(ld, { calendars: [] }).trips.flatMap((t) => t.dates)).sort();
    const calendars = [cal('all', dates[0], dates[dates.length - 1])];
    let compared = 0;
    for (const ld of lines) {
      const draft = draftLine(ld, { calendars });
      for (const s of draft.tree.sets) stackBranches(draft.tree, s);
      if (!draft.tree.sets.every((s) => isSettled(draft.tree, s))) continue;
      const { rs } = toRouteState(draft, {});
      const files = buildNeTExFiles({ codespace: 'PRT', deliveryName: 'T', routes: [{ code: 'c1', rs: parseERN(serializeERN(rs, 'c1')) }], orgs: [], calendars, timestamp: '2026-01-01T00:00:00' });
      const again = (await readAll({ names: files.map((f) => f.name), read: async (n) => new TextEncoder().encode(/** @type {any} */ (files.find((f) => f.name === n)).xml) })).lines;
      const known = (/** @type {any[]} */ trips) => trips.map((t) => ({ ...t, calls: t.calls.filter((/** @type {any} */ c) => c.quay) })).filter((t) => t.calls.length >= 2);
      expect(tripFacts(known(again.flatMap((l) => draftLine(l, { calendars }).trips))), ld.line.name).toEqual(tripFacts(known(draft.trips)));
      compared++;
    }
    expect(compared).toBeGreaterThan(0);
  }, 120_000);
});
