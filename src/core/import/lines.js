// A line draft (import design §6–§9): the incoming trips of one line, put into initial table sets (direction or Route ×
// calendar group × submode and operator), each with its pattern tree; and, once a set is settled, its columns with day
// codes and own dates so that Nepos's tripDays() gives exactly each trip's incoming dates within the set's calendars.
// Pure.
import { lookup } from './read.js';
import { datedIndex, tripDays as incomingDays } from './days.js';
import { calendarCoverage } from './calendars.js';
import { newTree, addSet, setRows, isSettled } from './tree.js';
import { unionDays, calendarDays, weekdayOf, addDays, tripDays, columnDays } from '../calendars.js';
import { dayCodeFor } from '../day-codes.js';
import { DIRECTION_TYPES } from '../directions.js';
import { sortColumns } from '../column-sort.js';
import { normalizeDests, sameDest } from '../destinations.js';
import { rewriteVia } from './via.js';

/**
 * @typedef {{ t: string, off: number, sec: boolean }} Time t: 'HHMM'; sec: the incoming time had seconds (dropped)
 * @typedef {{ key: string, ssp: string, quay: string, name: string, arr: Time | null, dep: Time | null, alight: boolean, board: boolean,
 *   request: boolean, sign: import('../destinations.js').Dest | null, signFrom: string, note: string }} Call signFrom: the sign's text before the via rewrite ('' when it was not rewritten)
 * @typedef {{ id: string, tripNo: string, mode: string, submode: string, operator: string, ownSubmode: string, ownOperator: string,
 *   pattern: string, route: string, direction: string, dirKey: string, calls: Call[], note: string, dates: string[], weekdays: number[] | null,
 *   problems: { code: string, at?: string }[] }} ImportTrip ownSubmode, ownOperator: '' when the line's
 * @typedef {{ id: string, trip: ImportTrip, dates: string[], calendars: string[], pid: string }} Instance a trip in one calendar group
 * @typedef {{ ld: import('./read.js').LineData, line: import('./read.js').LineInfo, trips: ImportTrip[], instances: Map<string, Instance>,
 *   byPid: Map<string, string[]>, tree: import('./tree.js').Tree, calendars: import('../calendars.js').Calendar[], calendarMode: CalendarMode, kom: string,
 *   unplacedNotices: { notice: string, object: string, text: string }[], outside: { trip: string, dates: string[] }[], noCalendar: string[], noDays: string[],
 *   otherMode: string[], cancelled: number, replaced: number, daysGuessed: string[] }} LineDraft
 *   daysGuessed: the candidates: trips with no weekdays of their own and one or two dates (or none), whose day code is worked out from them (not in 'dataset' mode);
 *   whether one is a guess is settled once the trips are merged into columns (guessedColumns)
 * @typedef {'as-is' | 'merge' | 'join'} Transform
 * @typedef {'discard' | 'saved' | 'dataset'} CalendarMode
 * @typedef {{ outbound: string, inbound: string, clockwise: string, anticlockwise: string, route: string, set: string }} SetLabels
 */

/** @type {SetLabels} */
export const ENGLISH_LABELS = { outbound: 'Outbound', inbound: 'Inbound', clockwise: 'Clockwise', anticlockwise: 'Anticlockwise', route: 'Route', set: 'Table set' };

/** 'HH:MM:SS' → a cell time, or null. @param {string} s @param {number} off @returns {Time | null} */
export function cellTime(s, off) {
  const m = /^(\d{2}):(\d{2})(?::(\d{2}))?/.exec(s);
  return m ? { t: `${m[1]}${m[2]}`, off, sec: !!m[3] && m[3] !== '00' } : null;
}
/** Minutes from the trip's first day's midnight. @param {Time} x */
const minutes = (x) => x.off * 1440 + Number(x.t.slice(0, 2)) * 60 + Number(x.t.slice(2));

/**
 * The trips of a line as the import sees them: stops (by quay and occurrence), times, rules, signs, notes and days.
 * @param {import('./read.js').LineData} ld
 * @param {{ via?: boolean }} [opts] via: rewrite "Xxxx via Yyyy" signs into a text and via stops
 */
export function importTrips(ld, { via = false } = {}) {
  const scope = ld.scope, line = ld.line;
  const dated = datedIndex(ld);
  /** @type {Map<string, string[]>} object → notice texts */
  const notes = new Map();
  /** @type {{ notice: string, object: string, text: string }[]} */
  const assigned = [];
  for (let s = /** @type {import('./read.js').Scope | null} */ (scope); s; s = s.parent) {
    for (const a of s.noticeAssignments) {
      const text = lookup(scope, 'notices', a.notice)?.text?.trim() ?? '';
      if (!text) continue;
      assigned.push({ ...a, text });
      notes.set(a.object, [...new Set([...(notes.get(a.object) ?? []), text])]);
    }
  }
  const noteOf = (/** @type {string[]} */ ...ids) => [...new Set(ids.flatMap((id) => notes.get(id) ?? []))].join(' / ');
  /** @type {Set<string>} */ const placed = new Set([line.id]);
  /** @type {Map<string, import('../destinations.js').Dest | null>} */
  const signs = new Map();
  /** @type {Map<import('../destinations.js').Dest, string>} a rewritten sign → its text before */
  const wasText = new Map();
  const signOf = (/** @type {string} */ id) => {
    if (!id) return null;
    if (!signs.has(id)) {
      const d = lookup(scope, 'signs', id);
      const own = d ? { text: d.text, vias: d.vias.map((v) => lookup(scope, 'signs', v)?.text ?? '').filter(Boolean) } : null;
      const out = via ? rewriteVia(own) : own;
      if (out && out !== own) wasText.set(out, /** @type {import('../destinations.js').Dest} */ (own).text);
      signs.set(id, out);
    }
    return /** @type {import('../destinations.js').Dest | null} */ (signs.get(id));
  };
  let cancelled = 0, replaced = 0;
  /** @type {ImportTrip[]} */
  const trips = [];
  for (const t of ld.trips) {
    /** @type {{ code: string, at?: string }[]} */
    const problems = [];
    const jp = ld.patterns.get(t.pattern);
    if (!jp) problems.push({ code: 'broken-ref', at: t.pattern || 'JourneyPatternRef' });
    const route = jp ? ld.routes.get(jp.route) : undefined;
    if (jp && !route) problems.push({ code: 'broken-ref', at: jp.route || 'RouteRef' });
    const direction = route?.direction ?? '';
    /** @type {Record<string, number>} */
    const occ = {};
    const pts = jp?.points ?? [];
    /** @type {Call[]} */
    const calls = pts.map((p, i) => {
      const sp = lookup(scope, 'stopPoints', p.ssp);
      if (!sp) problems.push({ code: 'broken-ref', at: p.ssp });
      const quay = sp?.quay ?? '';
      const base = quay || p.ssp;
      const key = `${base}#${(occ[base] = (occ[base] ?? 0) + 1)}`;
      const pt = t.times.get(p.id);
      if (!pt || (!pt.arr && !pt.dep)) problems.push({ code: t.windowOnly ? 'window-only' : 'time-missing', at: p.id });
      // The first call only departs and the last only arrives (as Nepos exports them)
      const arr = i === 0 || !pt ? null : cellTime(pt.arr, pt.arrOff);
      const dep = i === pts.length - 1 || !pt ? null : cellTime(pt.dep, pt.depOff);
      if (p.sign && !signOf(p.sign)) problems.push({ code: 'broken-ref', at: p.sign });
      if (pt?.id) placed.add(pt.id);
      placed.add(p.id);
      return { key, ssp: p.ssp, quay, name: sp?.name ?? '', arr: arr ?? (i === pts.length - 1 && pt ? cellTime(pt.dep, pt.depOff) : null),
        dep: dep ?? (i === 0 && pt ? cellTime(pt.arr, pt.arrOff) : null), alight: i === 0 ? true : p.alight, board: i === pts.length - 1 ? true : p.board,
        request: p.request, sign: signOf(p.sign), signFrom: wasText.get(/** @type {any} */ (signOf(p.sign))) ?? '', note: noteOf(pt?.id ?? '', p.id) };
    });
    // Times that run backwards
    let last = -Infinity;
    for (const c of calls) for (const x of [c.arr, c.dep]) {
      if (!x) continue;
      const m = minutes(x);
      if (m < last) { problems.push({ code: 'times-backwards', at: c.ssp }); last = Infinity; break; }
      last = m;
    }
    placed.add(t.id);
    if (jp) placed.add(jp.id);
    const mode = t.mode || line.mode, submode = t.submode || line.submode, operator = t.operator || line.operator;
    const days = incomingDays(ld, t, dated);
    cancelled += days.cancelled;
    replaced += days.replaced;
    trips.push({ id: t.id, tripNo: t.tripNo, mode, submode, operator, ownSubmode: submode !== line.submode ? submode : '',
      ownOperator: operator !== line.operator ? operator : '', pattern: t.pattern, route: jp?.route ?? '', direction, dirKey: direction || `route:${jp?.route ?? ''}`,
      calls, note: noteOf(t.id, t.pattern), dates: days.dates, weekdays: days.weekdays, problems });
  }
  const unplacedNotices = assigned.filter((a) => !placed.has(a.object));
  return { trips, kom: noteOf(line.id), unplacedNotices, cancelled, replaced };
}

/** Everything a column shows except its days. @param {ImportTrip} t */
export function tripSignature(t) {
  return JSON.stringify([t.dirKey, t.ownSubmode, t.ownOperator, t.tripNo, t.note,
    t.calls.map((c) => [c.key, c.arr?.t, c.arr?.off, c.dep?.t, c.dep?.off, c.alight, c.board, c.request, c.sign, c.note])]);
}

/** The order of direction keys: the NeTEx directions, then Routes without one in file order. @param {import('./read.js').LineData} ld @param {string} k */
function dirRank(ld, k) {
  const d = DIRECTION_TYPES.indexOf(/** @type {any} */ (k));
  if (d >= 0) return d;
  return DIRECTION_TYPES.length + [...ld.routes.keys()].indexOf(k.slice(6));
}

/**
 * A line draft: initial table sets with their trees.
 * @param {import('./read.js').LineData} ld
 * @param {{ calendars: import('../calendars.js').Calendar[], labels?: SetLabels, orgName?: (id: string) => string,
 *   calendarMode?: CalendarMode, via?: boolean }} opts
 *   calendarMode: 'dataset' (default): the dataset's dates, table sets per calendar group, own dates; 'saved': no dates are
 *   used, every set gets `calendars` (the user's saved ones); 'discard': no dates and no calendars. In the last two every trip
 *   comes in, sets are not split by calendar, day codes come from the trip's weekdays and there are no own dates.
 *   via: rewrite "Xxxx via Yyyy" signs (see via.js)
 * @returns {LineDraft}
 */
export function draftLine(ld, { calendars, labels = ENGLISH_LABELS, orgName = (id) => id, calendarMode = 'dataset', via = false }) {
  const { trips: all, kom, unplacedNotices, cancelled, replaced } = importTrips(ld, { via });
  const otherMode = all.filter((t) => t.mode !== ld.line.mode).map((t) => t.id);
  const trips = all.filter((t) => t.mode === ld.line.mode);
  const dataset = calendarMode === 'dataset';
  if (!dataset && calendarMode === 'discard') calendars = [];
  const cov = dataset ? calendarCoverage(trips.map((t) => ({ key: t.id, dates: t.dates })), calendars) : { none: [], partial: [], perTrip: new Map() };
  const byId = new Map(trips.map((t) => [t.id, t]));
  const calIdx = new Map(calendars.map((c, i) => [c.id, i]));
  // Calendars where the line has the same distinct columns (ignoring days) share a table set
  /** @type {Map<string, Set<string>>} calendar → signatures */
  const sigs = new Map();
  const sigOf = new Map(trips.map((t) => [t.id, tripSignature(t)]));
  for (const t of trips) for (const c of cov.perTrip.get(t.id) ?? []) {
    if (!sigs.has(c)) sigs.set(c, new Set());
    /** @type {Set<string>} */ (sigs.get(c)).add(/** @type {string} */ (sigOf.get(t.id)));
  }
  /** @type {Map<string, string[]>} signature set → calendars */
  const groupsBy = new Map();
  for (const c of dataset ? calendars : []) {
    const s = sigs.get(c.id);
    if (!s) continue;
    const k = [...s].sort().join('\n');
    groupsBy.set(k, [...(groupsBy.get(k) ?? []), c.id]);
  }
  // Without the dataset's dates there is one group: all the chosen calendars
  const groups = dataset ? [...groupsBy.values()] : [calendars.map((c) => c.id)];
  const groupOf = new Map(groups.flatMap((g, i) => g.map((c) => [c, i])));
  /** @type {Map<string, Set<string>>} */
  const dayCals = new Map();
  if (dataset) for (const c of calendars) for (const d of calendarDays(c)) if (!dayCals.has(d)) dayCals.set(d, new Set([c.id]));
  // Instances: a trip once per calendar group it runs in
  /** @type {Map<string, Instance>} */
  const instances = new Map();
  /** @type {Map<string, { group: number, dirKey: string, own: string, trip: ImportTrip, inst: string }[]>} */
  const bySet = new Map();
  for (const t of trips) {
    /** @type {Map<number, string[]>} */
    const perGroup = new Map();
    if (!dataset) perGroup.set(0, t.dates);
    else for (const d of t.dates) {
      const c = dayCals.get(d);
      if (!c) continue;
      const g = /** @type {number} */ (groupOf.get([...c][0]));
      const list = perGroup.get(g);
      if (list) list.push(d); else perGroup.set(g, [d]);
    }
    for (const [g, dates] of perGroup) {
      const id = perGroup.size > 1 ? `${t.id}@${g}` : t.id;
      const cals = dataset ? groups[g].filter((c) => dates.some((d) => dayCals.get(d)?.has(c))) : groups[0];
      instances.set(id, { id, trip: t, dates, calendars: cals, pid: '' });
      const key = `${g}|${t.dirKey}|${t.ownSubmode}|${t.ownOperator}`;
      const entry = { group: g, dirKey: t.dirKey, own: `${t.ownSubmode}|${t.ownOperator}`, trip: t, inst: id };
      const list = bySet.get(key);
      if (list) list.push(entry); else bySet.set(key, [entry]);
    }
  }
  const setKeys = [...bySet.keys()].sort((a, b) => {
    const [ga, da, sa, oa] = a.split('|'), [gb, db, sb, ob] = b.split('|');
    return Number(ga) - Number(gb) || dirRank(ld, da) - dirRank(ld, db) || (sa + oa ? 1 : 0) - (sb + ob ? 1 : 0) || (sa + oa).localeCompare(sb + ob);
  });
  const tree = newTree();
  /** @type {Map<string, string[]>} */
  const byPid = new Map();
  let nPid = 0;
  for (const key of setKeys) {
    const members = /** @type {any[]} */ (bySet.get(key));
    const { group, dirKey, own, trip } = members[0];
    /** @type {Map<string, string>} key sequence → pid */
    const pidOfSeq = new Map();
    for (const m of members) {
      const seq = m.trip.calls.map((/** @type {Call} */ c) => c.key).join('>');
      let pid = pidOfSeq.get(seq);
      if (!pid) {
        pid = `p${++nPid}`;
        pidOfSeq.set(seq, pid);
        tree.pats.set(pid, { keys: m.trip.calls.map((/** @type {Call} */ c) => c.key), own, trips: 0 });
        byPid.set(pid, []);
      }
      /** @type {import('./tree.js').Pat} */ (tree.pats.get(pid)).trips++;
      /** @type {string[]} */ (byPid.get(pid)).push(m.inst);
      /** @type {Instance} */ (instances.get(m.inst)).pid = pid;
    }
    const dir = DIRECTION_TYPES.includes(/** @type {any} */ (dirKey)) ? dirKey : '';
    const parts = [dir ? labels[/** @type {'outbound'} */ (dir)] : groupsRouteName(ld, dirKey, labels)];
    if (groups.length > 1) parts.push(groups[group].map((c) => calendars[/** @type {number} */ (calIdx.get(c))].name).join(' + '));
    if (trip.ownSubmode) parts.push(trip.ownSubmode);
    if (trip.ownOperator) parts.push(orgName(trip.ownOperator));
    addSet(tree, { name: parts.join(' · '), direction: dir, submode: trip.ownSubmode, operator: trip.ownOperator }, [...pidOfSeq.values()]);
  }
  return { ld, line: ld.line, trips: all, instances, byPid, tree, calendars, calendarMode, kom, unplacedNotices,
    outside: cov.partial.map((/** @type {string} */ id) => ({ trip: id, dates: /** @type {ImportTrip} */ (byId.get(id)).dates.filter((d) => !dayCals.has(d)) })),
    noCalendar: cov.none.filter((/** @type {string} */ id) => byId.get(id)?.dates.length),
    noDays: dataset ? trips.filter((t) => !t.dates.length).map((t) => t.id) : [], otherMode, cancelled, replaced,
    daysGuessed: dataset ? [] : trips.filter((t) => !t.weekdays?.length && t.dates.length <= 2).map((t) => t.id) };
}

/**
 * Where a day code is a guess (point 11, user 2026-12-24): the columns the import writes (after the Transform, so identical trips are one column) whose trips
 * have no weekdays of their own and together have one or two dates, or none. Each says what the column becomes. Only the sets that hold a candidate
 * (draft.daysGuessed) are worked out; a set that is not settled yet (a fork, red) has no columns: its candidate trips are named one by one.
 * @param {LineDraft} draft @param {Transform} [transform] @param {boolean} [ignoreTripNo]
 * @returns {{ trips: string[], tripNo: string, dep: string, dates: string[], dayCode: string, weekdays: number[] }[]}
 */
export function guessedColumns(draft, transform = 'merge', ignoreTripNo = false) {
  if (draft.calendarMode === 'dataset' || !draft.daysGuessed.length) return [];
  const cand = new Set(draft.daysGuessed);
  /** @type {ReturnType<typeof guessedColumns>} */
  const out = [];
  for (const set of draft.tree.sets) {
    const insts = setInstances(draft, set);
    if (!insts.some((i) => cand.has(i.trip.id))) continue;
    if (!isSettled(draft.tree, set)) {
      for (const i of insts.filter((x) => cand.has(x.trip.id))) {
        const weekdays = i.dates.length ? weekdaysFromDates(i.dates, spanDays(i.dates)) : [1, 2, 3, 4, 5, 6, 7];
        const first = i.trip.calls[0];
        out.push({ trips: [i.trip.id], tripNo: ignoreTripNo ? '' : i.trip.tripNo, dep: (first?.dep ?? first?.arr)?.t ?? '', dates: i.dates, dayCode: codeOf(weekdays), weekdays });
      }
      continue;
    }
    const { grid, columns } = setGrid(draft, set, transform, { ignoreTripNo });
    columns.forEach((c, n) => {
      const members = c.instances.map((id) => /** @type {Instance} */ (draft.instances.get(id)));
      if (members.some((m) => m.trip.weekdays?.length) || c.dates.length > 2) return;
      const col = grid.cols[n];
      out.push({ trips: [...new Set(members.map((m) => m.trip.id))], tripNo: col.tripNo, dep: col.cells.find((x) => x && x.time && x.time !== '|')?.time ?? '', dates: c.dates, dayCode: col.dayCode, weekdays: c.weekdays });
    });
  }
  return out;
}

/**
 * Name the sets with other labels (another language), keeping the rest of each name and a number after the label
 * ("Outbound 2" → "Tur 2"); names that do not start with a label stay. The tree is changed in place.
 * @param {import('./tree.js').Tree} tree @param {SetLabels} from @param {SetLabels} to
 */
export function relabelSets(tree, from, to) {
  const keys = /** @type {(keyof SetLabels)[]} */ (Object.keys(from));
  for (const set of tree.sets) {
    const [head, ...rest] = set.name.split(' · ');
    const m = /^(.*?)( \d+)?$/.exec(head);
    const k = m ? keys.find((x) => from[x] === m[1]) : undefined;
    if (m && k) set.name = [`${to[k]}${m[2] ?? ''}`, ...rest].join(' · ');
  }
}

/** A set's name from its Route when the Route has no direction. @param {import('./read.js').LineData} ld @param {string} dirKey @param {SetLabels} labels */
function groupsRouteName(ld, dirKey, labels) {
  const routes = [...ld.routes.keys()].filter((r) => !ld.routes.get(r)?.direction);
  if (routes.length <= 1) return labels.set;
  return `${labels.route} ${routes.indexOf(dirKey.slice(6)) + 1}`;
}

/** The instances of a set. @param {LineDraft} draft @param {import('./tree.js').TreeSet} set */
export function setInstances(draft, set) {
  return set.pids.flatMap((p) => draft.byPid.get(p) ?? []).map((id) => /** @type {Instance} */ (draft.instances.get(id)));
}

/** A set's calendars: those its trips run in, in the order chosen. @param {LineDraft} draft @param {import('./tree.js').TreeSet} set */
export function setCalendars(draft, set) {
  const used = new Set(setInstances(draft, set).flatMap((i) => i.calendars));
  return draft.calendars.filter((c) => used.has(c.id));
}

/**
 * The weekdays a trip's day code gets: those it runs on more often than not within the period, at least one. Used when the
 * dataset names no weekdays (dates only).
 * @param {string[]} dates @param {string[]} periodDays
 */
export function weekdaysFromDates(dates, periodDays) {
  const on = new Array(8).fill(0), off = new Array(8).fill(0);
  const mine = new Set(dates);
  for (const d of dates) on[weekdayOf(d)]++;
  for (const d of periodDays) if (!mine.has(d)) off[weekdayOf(d)]++;
  const w = [1, 2, 3, 4, 5, 6, 7].filter((x) => on[x] > 0 && on[x] >= off[x]);
  if (w.length) return w;
  const best = [1, 2, 3, 4, 5, 6, 7].reduce((a, b) => (on[b] > on[a] ? b : a));
  return [best];
}

/**
 * Own dates so that the day code over the period gives exactly `dates`: days to add and days to take away, as ranges.
 * An added range may run over days the trip has anyway, a removed one over days it never has.
 * @param {string[]} dates @param {string[]} periodDays @param {string} dayCode
 * @returns {{ from: string, to: string, on: boolean }[]}
 */
export function ownDates(dates, periodDays, dayCode) {
  const want = new Set(dates);
  const codeDays = new Set(columnDays(periodDays, dayCode));
  const add = dates.filter((d) => !codeDays.has(d));
  const drop = [...codeDays].filter((d) => !want.has(d)).sort();
  /** @param {string[]} list @param {(d: string) => boolean} bridge a day a range may run over */
  const ranges = (list, bridge) => {
    /** @type {[string, string][]} */
    const out = [];
    for (const d of list) {
      const last = out[out.length - 1];
      if (last) {
        let x = addDays(last[1], 1);
        while (x < d && bridge(x)) x = addDays(x, 1);
        if (x === d) { last[1] = d; continue; }
      }
      out.push([d, d]);
    }
    return out;
  };
  const final = (/** @type {string} */ d) => want.has(d);
  return [
    ...ranges(add, final).map(([from, to]) => ({ from, to, on: true })),
    ...ranges(drop, (d) => !final(d)).map(([from, to]) => ({ from, to, on: false })),
  ];
}

/** A day code with the holidays as normal days (the dataset mode tries the DX…H form where it saves own dates). @param {number[]} weekdays */
const codeOf = (weekdays) => /** @type {string} */ (dayCodeFor(new Set(weekdays), true));

/**
 * A settled set's grid: its rows (a stop where any trip waits gets an arrival and a departure row) and its columns, after the
 * Transform. Each column lists the instances it holds.
 * @param {LineDraft} draft @param {import('./tree.js').TreeSet} set @param {Transform} transform
 * @param {{ stopName?: (quay: string) => string | undefined, ignoreTripNo?: boolean }} [opts] ignoreTripNo: strip the trip numbers:
 *   columns merge as if the trips had none, and the columns have none
 *
 * A stop a trip runs past (a row between two stops it serves that another pattern serves in the same stretch, as an express
 * trip passes a local stop) gets `|`; rows of a branch the trip does not take stay empty.
 */
export function setGrid(draft, set, transform, { stopName, ignoreTripNo = false } = {}) {
  const { rows, rowsOf } = setRows(draft.tree, set);
  const insts = setInstances(draft, set).filter((i) => rowsOf.has(i.pid));
  // Waiting stops
  const waits = new Array(rows.length).fill(false);
  for (const i of insts) {
    const at = /** @type {number[]} */ (rowsOf.get(i.pid));
    i.trip.calls.forEach((c, n) => { if (waitsAt(i.trip.calls, n)) waits[at[n]] = true; });
  }
  /** @type {(Call | undefined)[]} the first call at each key row (its stop's name and quay) */
  const firstCall = [];
  for (const i of insts) {
    const at = /** @type {number[]} */ (rowsOf.get(i.pid));
    i.trip.calls.forEach((c, n) => { firstCall[at[n]] ??= c; });
  }
  /** @type {number[]} key row → its departure row in the grid */
  const depRow = [];
  /** @type {any[]} */
  const stops = [];
  rows.forEach((r, ri) => {
    const call = firstCall[ri];
    const quay = call?.quay ?? '';
    const stop = { name: (quay && stopName?.(quay)) || call?.name || '', stopId: quay || null, bold: false, sep: false, isDwellArr: false, price: null };
    if (waits[ri]) stops.push({ ...stop, isDwellArr: true });
    depRow[ri] = stops.length;
    stops.push(stop);
  });
  const dataset = draft.calendarMode === 'dataset';
  const periodDays = unionDays(setCalendars(draft, set));
  const passed = passedRows(insts, rowsOf);
  /** @type {{ col: any, instances: string[], dates: string[], weekdays: number[] }[]} */
  let cols = insts.map((inst) => {
    const at = /** @type {number[]} */ (rowsOf.get(inst.pid));
    /** @type {any[]} */
    const cells = new Array(stops.length).fill(null);
    /** @type {(import('../destinations.js').Dest | null)[]} */
    const dests = new Array(stops.length).fill(null);
    /** @type {import('../destinations.js').Dest | null} */
    let dest = null, current = null;
    const first = firstServed(inst.trip.calls), last = lastServed(inst.trip.calls);
    inst.trip.calls.forEach((c, n) => {
      const dr = depRow[at[n]], wait = waitsAt(inst.trip.calls, n);
      // the trip's last stop has no departure and its first no arrival (some data gives both)
      const one = n === last ? c.arr ?? c.dep : c.dep ?? c.arr;
      if (!one) return;
      const suffix = !c.alight && !c.board ? '' : !c.board ? 'a' : !c.alight ? 'p' : '';
      /** @type {any} */
      const cell = !c.alight && !c.board ? { time: '|', dayOffset: 0, suffix: '', interchange: null }
        : { time: (wait ? /** @type {Time} */ (c.dep) : one).t, dayOffset: (wait ? /** @type {Time} */ (c.dep) : one).off, suffix, interchange: null };
      if (c.request && cell.time !== '|') cell.req = true;
      if (c.note) cell.note = c.note;
      const twoRows = !!stops[dr - 1]?.isDwellArr;
      if (wait) {
        cells[dr] = cell;
        cells[dr - 1] = { time: /** @type {Time} */ (c.arr).t, dayOffset: /** @type {Time} */ (c.arr).off, suffix: '', interchange: null };
      } else if (twoRows && n === last && n !== first) cells[dr - 1] = cell; // ends here: arrives
      else {
        cells[dr] = cell;
        // goes on without waiting: the same time in the arrival row
        if (twoRows && n !== first) cells[dr - 1] = { time: cell.time, dayOffset: cell.dayOffset, suffix: '', interchange: null };
      }
      if (c.sign && cell.time !== '|' && !sameDest(c.sign, current)) {
        if (!current && dest === null && n === firstServed(inst.trip.calls)) dest = c.sign; else dests[dr] = c.sign;
        current = c.sign;
      }
    });
    for (const x of passed.get(inst.pid) ?? []) {
      cells[depRow[x]] ??= { time: '|', dayOffset: 0, suffix: '', interchange: null };
      if (stops[depRow[x] - 1]?.isDwellArr) cells[depRow[x] - 1] ??= { time: '|', dayOffset: 0, suffix: '', interchange: null };
    }
    const weekdays = inst.trip.weekdays?.length ? inst.trip.weekdays
      : dataset ? weekdaysFromDates(inst.dates, periodDays) : inst.dates.length ? weekdaysFromDates(inst.dates, spanDays(inst.dates)) : [1, 2, 3, 4, 5, 6, 7];
    const col = { dayCode: codeOf(weekdays), uid: null, note: inst.trip.note, dates: [], tripNo: ignoreTripNo ? '' : inst.trip.tripNo, label: '', vehicle: '', cells, dest, dests };
    return { col, instances: [inst.id], dates: inst.dates, weekdays };
  });
  if (transform !== 'as-is') {
    /** @type {Map<string, typeof cols[number]>} */
    const merged = new Map();
    for (const c of cols) {
      const key = JSON.stringify([transform === 'join' ? '' : c.col.dayCode, c.col.note, c.col.tripNo, c.col.cells, c.col.dest, c.col.dests]);
      const into = merged.get(key);
      if (!into) { merged.set(key, c); continue; }
      into.instances.push(...c.instances);
      into.dates = [...new Set([...into.dates, ...c.dates])].sort();
      into.weekdays = [...new Set([...into.weekdays, ...c.weekdays])].sort();
      into.col.dayCode = codeOf(into.weekdays);
    }
    cols = [...merged.values()];
  }
  for (const c of cols) {
    // Without the dataset's dates a column has none of its own (the day code is the weekdays)
    let own = dataset ? ownDates(c.dates, periodDays, c.col.dayCode) : [];
    // A holiday-aware code (DX…H) when it needs fewer own dates than the weekdays do
    if (own.length) {
      const alt = dayCodeFor(new Set(c.weekdays), false);
      if (alt && alt !== c.col.dayCode) {
        const other = ownDates(c.dates, periodDays, alt);
        if (other.length < own.length) { c.col.dayCode = alt; own = other; }
      }
    }
    c.col.dates = own;
  }
  const grid = { stops, cols: cols.map((c) => c.col), tripRow: cols.some((c) => c.col.tripNo), labelRow: false, vehicleRow: false };
  normalizeDests(grid);
  sortColumns(grid, 'time');
  const order = new Map(cols.map((c) => [c.col, c]));
  return { grid, columns: grid.cols.map((col) => /** @type {typeof cols[number]} */ (order.get(col))), periodDays, exact: dataset };
}

/** The days from a trip's first to its last date. @param {string[]} dates sorted */
function spanDays(dates) {
  /** @type {string[]} */
  const out = [];
  for (let d = dates[0]; d <= dates[dates.length - 1]; d = addDays(d, 1)) out.push(d);
  return out;
}

/**
 * The rows each pattern runs past: between two rows it serves, a row some other pattern serves between the same two rows.
 * @param {Instance[]} insts @param {Map<string, number[]>} rowsOf
 * @returns {Map<string, number[]>} pattern → rows
 */
function passedRows(insts, rowsOf) {
  const pids = [...new Set(insts.map((i) => i.pid))];
  const rowSets = new Map(pids.map((p) => [p, new Set(rowsOf.get(p))]));
  /** @type {Map<string, number[]>} */
  const out = new Map();
  for (const p of pids) {
    const at = /** @type {number[]} */ (rowsOf.get(p));
    /** @type {number[]} */
    const rows = [];
    for (let n = 0; n + 1 < at.length; n++) {
      if (at[n + 1] - at[n] < 2) continue;
      const others = pids.filter((q) => q !== p && rowSets.get(q)?.has(at[n]) && rowSets.get(q)?.has(at[n + 1]));
      for (let x = at[n] + 1; x < at[n + 1]; x++) if (others.some((q) => rowSets.get(q)?.has(x))) rows.push(x);
    }
    if (rows.length) out.set(p, rows);
  }
  return out;
}

/** The index of the first call that is served (not passed). @param {Call[]} calls */
const firstServed = (calls) => calls.findIndex((c) => (c.alight || c.board) && (c.dep || c.arr));
/** The index of the last call that is served (not passed). @param {Call[]} calls */
const lastServed = (calls) => {
  for (let n = calls.length - 1; n >= 0; n--) if ((calls[n].alight || calls[n].board) && (calls[n].dep || calls[n].arr)) return n;
  return -1;
};

/**
 * Does the trip wait at its call n: served, with a departure later than the arrival, and neither its first nor its last stop
 * (a first stop's arrival and a last stop's departure are not times the trip keeps). @param {Call[]} calls @param {number} n
 */
function waitsAt(calls, n) {
  const c = calls[n];
  if (!(c.alight || c.board) || !c.arr || !c.dep || (c.arr.t === c.dep.t && c.arr.off === c.dep.off)) return false;
  return n !== firstServed(calls) && n !== lastServed(calls);
}

/**
 * How many columns a set gets with each Transform (only settled sets have columns), and `numbers`: how many Merge identical
 * would give if the trips had no trip numbers (fewer than `merge`: trip numbers keep identical trips apart).
 * @param {LineDraft} draft @param {import('./tree.js').TreeSet} set @param {{ ignoreTripNo?: boolean }} [opts] the counts of as-is, merge and join without trip numbers
 */
export function columnCounts(draft, set, { ignoreTripNo = false } = {}) {
  if (!isSettled(draft.tree, set)) return null;
  const n = (/** @type {Transform} */ tf, ignore = ignoreTripNo) => setGrid(draft, set, tf, { ignoreTripNo: ignore }).grid.cols.length;
  return { 'as-is': n('as-is'), merge: n('merge'), join: n('join'), numbers: n('merge', true) };
}

/**
 * Check the day invariant: every column's days (tripDays over the set's calendars) are exactly the union of its trips'
 * dates. Returns the columns that differ. @param {ReturnType<typeof setGrid>} g
 */
export function dayMismatches(g) {
  if (!g.exact) return []; // no dates were used: the days are the day codes
  return g.columns.filter((c) => tripDays(g.periodDays, c.col).join() !== [...c.dates].sort().join());
}
