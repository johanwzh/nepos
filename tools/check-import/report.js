// The import checker's analysis: runs the import core over a whole dataset with the defaults (every line, calendars discarded
// or the dataset's own with suggested calendars, Merge identical, via signs rewritten, branches stacked in the order shown where the stops allow it) and counts what imports
// cleanly and what snags. One line file at a time, so the largest datasets fit in memory.
import { listLines, readShared, readLine, textOf, linePeriods, suggestFromPeriods, draftLine, setGrid, dayMismatches,
  toRouteState, stackBranches, lineIssues, statusOf, lookup, hasWarnBlock, isSettled } from '../../src/core/import/index.js';
import { dayAssignmentsOf } from '../../src/core/import/read.js';
import { datedIndex, tripDays } from '../../src/core/import/days.js';
import { serializeERN } from '../../src/core/ern/serialize.js';

/** @param {Map<string, number> | Record<string, number>} m @param {string} k @param {number} [n] */
const bump = (m, k, n = 1) => { if (m instanceof Map) m.set(k, (m.get(k) ?? 0) + n); else m[k] = (m[k] ?? 0) + n; };

/**
 * @param {import('../../src/core/import/zip.js').ImportSource} source
 * @param {{ name?: string, onLine?: (done: number, total: number) => void, memory?: () => number, calendars?: 'discard' | 'dataset', via?: boolean }} [opts]
 *   memory: the process's memory in bytes now (sampled after each line); calendars: 'discard' (default: no dates are used) or
 *   'dataset' (the dataset's dates with suggested calendars); via: rewrite "Xxxx via Yyyy" signs (default on)
 */
export async function checkDataset(source, { name = '', onLine, memory, calendars: mode = 'discard', via = true } = {}) {
  const t0 = Date.now();
  let peak = 0;
  const sample = () => { if (memory) peak = Math.max(peak, memory()); };
  const list = await listLines(source);
  const report = {
    name, problem: list.problem, codespace: list.codespace, calendarMode: mode,
    files: { total: source.names.length, shared: list.shared.length, lines: list.lineFiles.length },
    lines: { total: list.lines.length, flexible: list.lines.filter((l) => l.flexible).length, checked: 0 },
    trips: 0, tripsImported: 0, dateRange: ['', ''],
    patterns: /** @type {Record<string, number>} */ ({}),
    sets: { total: 0, settledAsProposed: 0, settledByStacking: 0, forks: 0, fallback: 0 },
    stopPoints: { used: 0, noQuay: 0, notNsr: 0 },
    dayTypes: /** @type {Record<string, number>} */ ({}),
    calendars: /** @type {{ name: string, ranges: [string, string][] }[]} */ ([]), wholePeriod: false,
    leftOver: /** @type {{ date: string, trips: number }[]} */ ([]), twice: /** @type {{ date: string, trips: number }[]} */ ([]), noCalendar: 0,
    other: { operator: 0, submode: 0, mode: 0, cancelled: 0, replaced: 0, windowOnly: 0, seconds: 0 },
    signs: { used: 0, via: /** @type {string[]} */ ([]), withVias: 0, rewritten: 0 },
    notices: { byTarget: /** @type {Record<string, number>} */ ({}), unplaced: /** @type {Record<string, number>} */ ({}) },
    links: { pairs: 0, imported: 0, missing: 0 },
    status: { green: 0, amber: 0, red: 0 },
    issues: /** @type {Record<string, number>} */ ({}),
    redLines: /** @type {{ line: string, name: string, codes: string[] }[]} */ ([]),
    columns: { asIs: 0, merge: 0, join: 0, mergeNoNo: 0, joinNoNo: 0 },
    dayMismatches: 0, ernErrors: /** @type {string[]} */ ([]), lineErrors: /** @type {string[]} */ ([]),
    skipped: /** @type {Record<string, number>} */ ({}),
    seconds: 0, peakMB: 0,
  };
  if (list.problem) return report;
  const shared = readShared(await Promise.all(list.shared.map(async (n) => textOf(await source.read(n)))));
  for (const [k, v] of shared.skipped) bump(report.skipped, k, v);
  for (const a of shared.noticeAssignments) bump(report.notices.byTarget, a.object.split(':')[1] ?? '?');
  sample();
  const fixed = list.lines.filter((l) => !l.flexible);
  // Pass 1: each line's planning periods, for the suggested calendars
  /** @type {ReturnType<typeof linePeriods>[]} */
  const periods = [];
  let from = '', to = '';
  for (const h of mode === 'dataset' ? fixed : []) {
    const ld = readLine(shared, textOf(await source.read(h.file)), h.file);
    periods.push(linePeriods(ld));
    const dated = datedIndex(ld);
    for (const t of ld.trips) {
      const d = tripDays(ld, t, dated).dates;
      if (d.length && (!from || d[0] < from)) from = d[0];
      if (d.length && d[d.length - 1] > to) to = d[d.length - 1];
    }
    sample();
  }
  /** @type {import('../../src/core/calendars.js').Calendar[]} */
  let calendars = mode === 'dataset' ? suggestFromPeriods(periods) : [];
  // A dataset with dates only gets no suggestion; the user makes calendars. To check the rest, the checker takes one
  // calendar over the whole period, the least a user would do.
  if (!calendars.length && from) { calendars = [{ id: 'whole', name: 'whole period', ranges: [[from, to]] }]; report.wholePeriod = true; }
  report.calendars = calendars.map((c) => ({ name: c.name, ranges: c.ranges }));
  /** @type {Map<string, number>} */ const leftOver = new Map(), twice = new Map();
  /** @type {Set<string>} */ const ssps = new Set(), signs = new Set(), viaSigns = new Set(), shapes = new Set();
  let first = '', last = '';
  // Pass 2: each line as the import would draft it
  for (let n = 0; n < fixed.length; n++) {
    const h = fixed[n];
    onLine?.(n + 1, fixed.length);
    try {
      const ld = readLine(shared, textOf(await source.read(h.file)), h.file);
      for (const [k, v] of ld.scope.skipped) bump(report.skipped, k, v);
      for (const a of ld.noticeAssignments) bump(report.notices.byTarget, a.object.split(':')[1] ?? '?');
      for (const t of ld.trips) for (const dt of t.dayTypes) if (!shapes.has(dt)) { shapes.add(dt); bump(report.dayTypes, dayTypeShape(ld, dt)); }
      const draft = draftLine(ld, { calendars, calendarMode: mode, via });
      report.lines.checked++;
      report.trips += draft.trips.length;
      for (const t of draft.trips) {
        if (t.ownOperator) report.other.operator++;
        if (t.ownSubmode && t.mode === ld.line.mode) report.other.submode++;
        if (t.mode !== ld.line.mode) report.other.mode++;
        if (t.problems.some((p) => p.code === 'window-only')) report.other.windowOnly++;
        if (t.calls.some((c) => c.arr?.sec || c.dep?.sec)) report.other.seconds++;
        if (t.dates.length) { if (!first || t.dates[0] < first) first = t.dates[0]; if (t.dates[t.dates.length - 1] > last) last = t.dates[t.dates.length - 1]; }
        for (const c of t.calls) {
          if (!ssps.has(c.ssp)) { ssps.add(c.ssp); report.stopPoints.used++; if (!c.quay) report.stopPoints.noQuay++; else if (!/^NSR:Quay:\d+$/.test(c.quay)) report.stopPoints.notNsr++; }
          if (c.sign) {
            const k = `${c.sign.text}|${c.sign.vias.join(',')}`;
            if (!signs.has(k)) { signs.add(k); report.signs.used++; if (c.sign.vias.length) report.signs.withVias++; if (c.signFrom) report.signs.rewritten++; }
          }
        }
      }
      report.other.cancelled += draft.cancelled;
      report.other.replaced += draft.replaced;
      report.noCalendar += draft.noCalendar.length;
      for (const t of mode === 'dataset' ? draft.trips : []) {
        if (t.mode !== ld.line.mode) continue;
        for (const d of t.dates) if (!calendars.some((c) => c.ranges.some(([a, b]) => a <= d && d <= b))) bump(leftOver, d);
        /** @type {Map<string, number>} */
        const seen = new Map();
        for (const d of t.dates) for (const c of calendars) if (c.ranges.some(([a, b]) => a <= d && d <= b)) bump(seen, d);
        for (const [d, k] of seen) if (k > 1) bump(twice, d);
      }
      for (const nt of draft.unplacedNotices) bump(report.notices.unplaced, nt.object.split(':')[1] ?? '?');
      /** @type {Set<string>} */ const placed = new Set();
      for (const set of draft.tree.sets) {
        report.sets.total++;
        for (const pid of set.pids) bump(report.patterns, set.direction || 'none');
        if (hasWarnBlock(draft.tree, set)) report.sets.fallback++;
        if (isSettled(draft.tree, set)) report.sets.settledAsProposed++;
        else if (stackBranches(draft.tree, set)) report.sets.settledByStacking++;
        else report.sets.forks++;
        if (isSettled(draft.tree, set)) {
          const g = setGrid(draft, set, 'merge');
          report.dayMismatches += dayMismatches(g).length;
          report.columns.merge += g.grid.cols.length;
          report.columns.join += setGrid(draft, set, 'join').grid.cols.length;
          report.columns.mergeNoNo += setGrid(draft, set, 'merge', { ignoreTripNo: true }).grid.cols.length;
          report.columns.joinNoNo += setGrid(draft, set, 'join', { ignoreTripNo: true }).grid.cols.length;
          report.columns.asIs += g.columns.reduce((s, c) => s + c.instances.length, 0);
          for (const c of g.columns) for (const i of c.instances) placed.add(/** @type {any} */ (draft.instances.get(i)).trip.id);
        }
      }
      const issues = lineIssues(draft, {});
      for (const i of issues) bump(report.issues, `${i.level}:${i.code}`);
      const st = statusOf(issues);
      report.status[st]++;
      if (st === 'red') report.redLines.push({ line: ld.line.id, name: ld.line.name, codes: [...new Set(issues.filter((i) => i.level === 'red').map((i) => i.code))] });
      for (const i of issues) if (i.code === 'via-in-sign') for (const s of i.signs) viaSigns.add(s);
      const { rs, linkStats } = toRouteState(draft, {});
      report.links.pairs += linkStats.pairs; report.links.imported += linkStats.imported; report.links.missing += linkStats.missing;
      report.tripsImported += placed.size;
      try { serializeERN(rs, 'check'); } catch (e) { report.ernErrors.push(`${h.file}: ${/** @type {Error} */ (e).message}`); }
    } catch (e) {
      report.lineErrors.push(`${h.file}: ${/** @type {Error} */ (e).message}`);
    }
    sample();
  }
  report.leftOver = [...leftOver].sort().map(([date, trips]) => ({ date, trips }));
  report.twice = [...twice].sort().map(([date, trips]) => ({ date, trips }));
  report.signs.via = [...viaSigns].sort();
  report.dateRange = [first, last];
  report.seconds = Math.round((Date.now() - t0) / 100) / 10;
  report.peakMB = Math.round(peak / 1e6);
  return report;
}

/**
 * A DayType's shape: what its assignments are made of.
 * @param {import('../../src/core/import/read.js').LineData} ld @param {string} id
 */
function dayTypeShape(ld, id) {
  const dt = lookup(ld.scope, 'dayTypes', id);
  if (!dt) return 'missing';
  const as = dayAssignmentsOf(ld.scope, id);
  const parts = [];
  if (as.some((a) => a.available && a.period)) parts.push(dt.weekdays ? 'period + weekdays' : 'period, no weekdays');
  if (as.some((a) => a.available && (a.date || a.day))) parts.push(as.some((a) => a.day) ? 'operating days' : 'dates');
  if (as.some((a) => !a.available)) parts.push('minus dates');
  if (!parts.length) return 'no days';
  return parts.join(' + ');
}

/** @param {string} d */
const dmy = (d) => (d ? `${d.slice(6, 8)}.${d.slice(4, 6)}.${d.slice(0, 4)}` : '–');
/** @param {Record<string, number>} o */
const list = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ') || '—';

/**
 * The report as short text.
 * @param {Awaited<ReturnType<typeof checkDataset>>} r @param {{ skippedTop?: number }} [opts]
 */
export function formatReport(r, { skippedTop = 15 } = {}) {
  const out = [];
  out.push(`== ${r.name} (${r.codespace || '?'})`);
  if (r.problem) { out.push(`  Not importable: ${r.problem}`); return out.join('\n'); }
  out.push(`  Files ${r.files.total} (${r.files.shared} shared, ${r.files.lines} line) · lines ${r.lines.total} (${r.lines.flexible} flexible, ${r.lines.checked} checked) · trips ${r.trips} · ${dmy(r.dateRange[0])}–${dmy(r.dateRange[1])}`);
  out.push(`  Lines: ${r.status.green} green, ${r.status.amber} amber, ${r.status.red} red · trips in a settled set ${r.tripsImported} of ${r.trips}`);
  out.push(`  Patterns by direction: ${list(r.patterns)}`);
  out.push(`  Table sets ${r.sets.total}: ${r.sets.settledAsProposed} settled as proposed, ${r.sets.settledByStacking} by stacking branches, ${r.sets.forks} need a hand; fallback order ${r.sets.fallback}`);
  out.push(`  Columns: ${r.columns.asIs} as is → Merge identical ${r.columns.merge} (without trip numbers ${r.columns.mergeNoNo}) → Join day codes ${r.columns.join} (without trip numbers ${r.columns.joinNoNo}) · day check: ${r.dayMismatches ? `${r.dayMismatches} COLUMNS WRONG` : 'every column exact'}`);
  out.push(`  Stop points used ${r.stopPoints.used}: ${r.stopPoints.noQuay} without a quay, ${r.stopPoints.notNsr} with a non-NSR quay`);
  out.push(`  DayTypes: ${list(r.dayTypes)}`);
  if (r.calendarMode === 'discard') out.push('  Calendars: discarded (no dates used; every trip comes in)');
  else out.push(r.wholePeriod ? `  Suggested calendars: none (dates only); checked with one calendar ${dmy(r.calendars[0].ranges[0][0])}–${dmy(r.calendars[0].ranges[0][1])}`
    : `  Suggested calendars: ${r.calendars.map((c) => c.ranges.map(([a, b]) => `${dmy(a)}–${dmy(b)}`).join('+')).join(', ') || 'none'}`);
  const lo = r.leftOver.length > 8 ? `${r.leftOver.slice(0, 8).map((x) => `${dmy(x.date)} (${x.trips})`).join(', ')} … ${r.leftOver.length} dates` : r.leftOver.map((x) => `${dmy(x.date)} (${x.trips})`).join(', ');
  out.push(`  Dates left over (trip-dates): ${lo || 'none'} · trips with no calendar ${r.noCalendar}${r.twice.length ? ` · ${r.twice.length} dates in two calendars` : ''}`);
  out.push(`  Trips with another operator ${r.other.operator}, submode ${r.other.submode}, mode ${r.other.mode} · dated trips skipped: ${r.other.cancelled} cancelled, ${r.other.replaced} replaced · window-only times ${r.other.windowOnly} · seconds dropped ${r.other.seconds}`);
  out.push(`  Signs ${r.signs.used} (${r.signs.withVias} with vias, ${r.signs.rewritten} rewritten from "via" in the text) · "via" left in the text: ${r.signs.via.length}`);
  out.push(`  Notices by target: ${list(r.notices.byTarget)} · not placed: ${list(r.notices.unplaced)}`);
  out.push(`  Links: ${r.links.imported} of ${r.links.pairs} stop pairs (${r.links.missing} without a usable ServiceLink)`);
  out.push(`  Issues (lines): ${list(r.issues)}`);
  if (r.redLines.length) out.push(`  Red: ${r.redLines.slice(0, 10).map((l) => `${l.line} [${l.codes.join(',')}]`).join('; ')}${r.redLines.length > 10 ? ` … ${r.redLines.length}` : ''}`);
  if (r.lineErrors.length) out.push(`  LINE ERRORS: ${r.lineErrors.slice(0, 5).join('; ')}`);
  if (r.ernErrors.length) out.push(`  ERN ERRORS: ${r.ernErrors.slice(0, 5).join('; ')}`);
  const sk = Object.entries(r.skipped).sort((a, b) => b[1] - a[1]);
  out.push(`  Not read (${sk.length} kinds): ${sk.slice(0, skippedTop).map(([k, v]) => `${k} ${v}`).join(', ')}${sk.length > skippedTop ? ' …' : ''}`);
  out.push(`  Time ${r.seconds} s${r.peakMB ? ` · peak memory ${r.peakMB} MB` : ''}`);
  return out.join('\n');
}
