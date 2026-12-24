// The check that runs before an export (spec §9, §7.2, §8): everything that would make the NeTEx
// wrong or surprising. Errors block the export; warnings are shown and never block. Quay status
// from NSR is advisory, so it only ever gives warnings. Pure.
import { quayStatus, stopLocalId, lineModeOf } from './quays.js';
import { vehicleFitsLine, normalizeVehicle, isTrainNow } from './vehicles.js';
import { findRole, aliasIssues, orgRole } from './orgs.js';
import { ROUTE_CODE_PATTERN } from './route-names.js';
import { journeyStops, tripVariants, callAt, interchangeTargets } from './netex/journeys.js';
import { UUID_PATTERN } from './ern/serialize.js';
import { calendarDays, unionDays, tripDays, cancelledDays } from './calendars.js';
import { isAllowedDayCode } from './day-codes.js';
import { TRANSMODEL_MODES, ANTU_MODES, ANTU_SUBMODES } from './modes.js';
import { destSegments, hasViaWord, firstWord } from './destinations.js';
import { speedProfile, SPEED_LIMITS, HIGH_LIMIT } from './speed-profile.js';
import { ERN_MODES } from './ern/modes.js';
import { expandRoute } from './blocks.js';
import { tripNumberProblems } from './trip-numbers.js';
import { normalizeBooking, bookingProblems } from './booking.js';
import { lineLinkSummary } from './link-status.js';
import { groupOf, groupKey, fit } from './vehicle-limits.js';
import { linkFor } from './vehicle-links.js';
import { IMPORTED } from './link-state.js';
import { profileFor } from '../routing/profiles.js';
import { hubState } from './interchanges/hub.js';
import { proposals } from './interchanges/proposals.js';
import { networkIsValid, duplicateCodes } from './networks.js';
import { setSubmodeProblem } from './set-own.js';
import { matrixStops, squareMate, matrixStatus } from './fares.js';

/** Every code the check can give; each has a text 'chk:<code>' in both languages. */
export const CHECK_CODES = [
  'orgs-unreadable', 'route-damaged', 'no-trips', 'route-code', 'no-period', 'no-authority', 'no-operator', 'stop-missing', 'stop-not-nsr', 'stop-id-clash', 'col-no-daycode',
  'col-one-stop', 'no-name', 'org-not-in-register', 'org-register-missing', 'org-alias-format', 'org-alias-duplicate', 'org-not-in-project', 'no-mode', 'branding-missing', 'brandings-unreadable', 'table-set-name', 'no-calendar',
  'calendar-missing', 'calendar-empty', 'day-code', 'no-operating-days', 'calendars-unreadable', 'stop-not-seen', 'stop-mode',
  'stop-unchecked', 'col-decreasing', 'cell-dates-also', 'cell-dates-short', 'cancel-not-running', 'route-no-trips',
  'route-changed-on-disk', 'org-alias-missing', 'no-submode', 'speed-over', 'speed-limit-high', 'dest-missing', 'vehicle-train-empty', 'vehicle-compound-empty', 'vehicle-ref-missing', 'dest-last-dropped', 'dest-via-text', 'dest-unserved', 'dest-not-on-route', 'vehicle-mode',
  'link-missing', 'link-imported', 'hub-lost', 'hub-stale', 'hub-missing-feeder', 'vehicle-limit', 'vehicle-limit-close', 'vehicle-route-check', 'tripno-overflow', 'tripno-parity', 'tripno-duplicate',
  'network-authority-mismatch', 'network-code-duplicate', 'network-copies-differ', 'set-submode', 'set-operator', 'mode-refused', 'submode-refused', 'set-submode-refused', 'route-never-runs', 'duplicate-trip-ids',
  'same-stop-twice', 'fares-unreadable', 'fare-price-missing', 'fare-not-accepted', 'fare-product-missing', 'fare-zones-empty', 'fare-no-base-price', 'fare-calendar-missing', 'ix-wait-long',
  // given by the check or by the booking rules (booking.js), and for a long time missing here (review 69)
  'trip-duplicate', 'block-empty', 'stop-no-use', 'ix-no-wait', 'ix-never-meet', 'booking-no-contact', 'booking-latest', 'booking-both', 'booking-neither', 'booking-ahead-order',
];

/**
 * @typedef {{ level: 'error' | 'warning', code: string, route?: string,
 *             where?: { tableSet: string, period: string, column?: number, row?: number, setId?: number, periodId?: number }, detail?: string }} CheckIssue
 */

/** @param {any} cell */
const timed = (cell) => !!cell?.time && cell.time !== '|';

/** @type {WeakMap<string[], Set<string>>} */
const daySets = new WeakMap();
/** One Set per shared day list (tripDays shares its lists), not one per trip (backlog 96). @param {string[]} days */
function daySet(days) {
  let s = daySets.get(days);
  if (!s) daySets.set(days, (s = new Set(days)));
  return s;
}
/** @param {string[]} names */
const list = (names) => names.slice(0, 3).join(', ') + (names.length > 3 ? ` (+${names.length - 3})` : '');
/** @param {any} cell */
const minutes = (cell) => (cell.dayOffset || 0) * 1440 + Number(cell.time.slice(0, 2)) * 60 + Number(cell.time.slice(2, 4));

/**
 * @param {{ routes: { code: string, rs: any | null, status: string, problem?: string, savedAt?: number | null }[],
 *           orgs: import('./orgs.js').Company[], register: import('./orgs.js').Company[] | null,
 *           orgMode: 'codespace' | 'nog', codespace: string, orgsProblem: '' | 'unreadable',
 *           brandings: { id: string }[], brandingsProblem?: '' | 'unreadable',
 *           calendars: import('./calendars.js').Calendar[], calendarsProblem?: '' | 'unreadable',
 *           quayInfo: Map<string, any>, changedOnDisk?: string[], speedLimits?: Record<string, number> | null,
 *           vehicles?: { name: string, transportMode?: string }[], links?: Map<string, import('../project/links-store.js').LineLinks>,
 *           hubLines?: () => { code: string, rs: any }[], groups?: { code: string }[],
 *           fares?: import('./fares.js').Fares | null, faresProblem?: '' | 'unreadable', stopPlaceOf?: (s: { stopId: string, name: string }) => string }} input
 *   routes[].savedAt: when the line file was last saved (milliseconds), for the message about two files with the same IDs;
 *   vehicles: the project's (a trip's vehicle must run the line's mode); links: each line's routed links (2.6);
 *   hubLines: the exported lines a Knutepunkt's feeders come from (default: `routes`)
 * @returns {CheckIssue[]} errors first, then warnings
 */
export function checkForExport({ routes, orgs, register, orgMode, codespace, orgsProblem, brandings, brandingsProblem = '', calendars = [], calendarsProblem = '', quayInfo, changedOnDisk = [], speedLimits = null, vehicles = [], links = undefined, hubLines = undefined, groups = [], fares = null, faresProblem = '', stopPlaceOf = (s) => s.name }) {
  /** @type {CheckIssue[]} */
  const issues = [];
  /** @param {'error' | 'warning'} level @param {string} code @param {Partial<CheckIssue>} [extra] */
  const add = (level, code, extra = {}) => { issues.push({ level, code, ...extra }); };

  if (orgsProblem === 'unreadable') add('error', 'orgs-unreadable');
  if (brandingsProblem === 'unreadable') add('error', 'brandings-unreadable');
  if (calendarsProblem === 'unreadable') add('error', 'calendars-unreadable');
  if (!register) add('warning', 'org-register-missing');
  /** @type {Set<string>} organisation IDs the exported routes use */
  const usedOrgIds = new Set();

  /** @type {Map<string, string>} NeTEx local ID → the first stop ID that produced it */
  const localIds = new Map();
  /** @type {Set<string>} the modes of the exported lines */
  const modesUsed = new Set();
  let trips = 0, damaged = 0;
  /** @type {Map<string, import('./networks.js').Network>} the custom networks the exported lines carry */
  const networksUsed = new Map();
  for (const code of changedOnDisk) add('warning', 'route-changed-on-disk', { route: code });
  /** @type {Map<string, string>} trip and table-set ID → the first line that holds it (a copied line file, a sync conflict copy; review 21) */
  const idOwner = new Map();
  for (const { code, rs, status, problem } of routes) {
    if (status === 'damaged' || !rs) { add('error', 'route-damaged', { route: code, detail: problem || undefined }); damaged++; continue; }
    // The route code becomes part of NeTEx IDs and the line file name.
    if (!ROUTE_CODE_PATTERN.test(code)) add('error', 'route-code', { route: code });
    // A block's trips are checked as the export writes them, their problems shown on the parent column
    // the same trip or table-set ID in two lines is delivered twice under two lines: Antu refuses it (NETEX_ID_1). Which file is the copy is for the user to say
    /** @type {Map<string, number>} the lines this one shares IDs with, and how many */
    const shared = new Map();
    for (const id of [...(rs.tableSets ?? []).map((/** @type {any} */ s) => s.uid), ...Object.values(rs.grids ?? {}).flatMap((/** @type {any} */ g) => (g.cols ?? []).map((/** @type {any} */ c) => c.uid))]) {
      if (!id) continue;
      const first = idOwner.get(id);
      if (first == null) idOwner.set(id, code);
      else if (first !== code) shared.set(first, (shared.get(first) ?? 0) + 1);
    }
    // the files are named in the message, with when each was last saved, and the one whose name Nepos did not make (its own are UUIDs) as probably the copy (point 14)
    for (const [other] of shared) {
      const first = routes.find((r) => r.code === other);
      const files = [first, { code, savedAt: routes.find((r) => r.code === code)?.savedAt }].map((r) => ({ name: r?.code ?? '', savedAt: r?.savedAt ?? null, copy: false }));
      const own = files.map((x) => UUID_PATTERN.test(x.name));
      if (own[0] !== own[1]) files[own[0] ? 1 : 0].copy = true;
      add('error', 'duplicate-trip-ids', { route: code, detail: JSON.stringify({ label: first?.rs?.publicCode || first?.rs?.privateCode || first?.rs?.routeName || other, files }) });
    }
    const ex = expandRoute(rs); // once per line: the links and vehicle limits read the same expansion (backlog 96)
    const { trips: routeTrips, running } = checkRoute(code, ex, { orgs: register ?? orgs, copy: orgMode === 'codespace' ? orgs : null, brandings, calendars, quayInfo, add, localIds, usedOrgIds, speedLimits, modesUsed });
    if (!routeTrips) add('warning', 'route-no-trips', { route: code });
    else if (!running) add('warning', 'route-never-runs', { route: code }); // left out of the export (review 27)
    checkVehicles(code, rs, vehicles, add);
    checkBookings(code, rs, add);
    // Trip numbers against the table set's template (backlog 83): a duplicate is an error (only checked when the table set
    // or line enforces uniqueness); a number off the template is a warning
    for (const p of tripNumberProblems(rs)) {
      const set = rs.tableSets.find((/** @type {any} */ s) => s.id === p.setId);
      const per = rs.periods.find((/** @type {any} */ x) => x.id === p.periodId);
      const period = (per?.calendarIds ?? []).map((/** @type {string} */ id) => calendars.find((c) => c.id === id)?.name ?? id).join(' + ');
      add(p.code === 'tripno-duplicate' ? 'error' : 'warning', p.code, { route: code, detail: p.detail, where: { tableSet: set?.name ?? '', period, setId: p.setId, periodId: p.periodId, column: p.column } });
    }
    checkSameStopTwice(code, ex, add);
    if (links) checkLinks(code, ex, links.get(code), { calendars, quayInfo, vehicles, add });
    if (links) checkVehicleLimits(code, ex, vehicles, links.get(code), { quayInfo, add });
    checkHubs(code, rs, () => hubLines?.() ?? routes.filter((x) => x.rs && x.status !== 'damaged'), { calendars, quayInfo, add });
    trips += running; // only what the export writes: a trip that runs on some day
    // The line's own Network must belong to the line's Authority (backlog 132)
    const auth = (rs.sek ?? []).find((/** @type {any} */ s) => s.isAuthority)?.orgId ?? '';
    if (rs.network && !networkIsValid(rs.network, String(auth))) add('error', 'network-authority-mismatch', { route: code, detail: rs.network.code || rs.network.name });
    if (rs.network) {
      // Lines that carry one Network must carry the same copy (one line saved or discarded alone can leave them apart)
      const seen = networksUsed.get(rs.network.id);
      if (seen && (seen.authorityId !== rs.network.authorityId || seen.name !== rs.network.name || seen.code !== rs.network.code)) add('error', 'network-copies-differ', { route: code, detail: rs.network.code || rs.network.name });
      else networksUsed.set(rs.network.id, rs.network);
    }
  }
  for (const k of duplicateCodes([...networksUsed.values(), ...groups])) add('warning', 'network-code-duplicate', { detail: k });
  if (orgMode === 'codespace') {
    const used = orgs.map((c) => ({ ...c,
      authority: c.authority && usedOrgIds.has(c.authority.id) ? c.authority : null,
      operator: c.operator && usedOrgIds.has(c.operator.id) ? c.operator : null }));
    for (const i of aliasIssues(used, codespace)) add(i.code === 'org-alias-missing' ? 'warning' : 'error', i.code, { detail: i.alias });
  }
  if (!trips && !damaged) add('error', 'no-trips');
  // The project's own speed level far above the default: Entur may not accept such speeds (customer 2026-10-19)
  for (const [m, v] of Object.entries(speedLimits ?? {})) {
    const normal = SPEED_LIMITS[m];
    if (modesUsed.has(m) && normal && v > normal * HIGH_LIMIT) add('warning', 'speed-limit-high', { detail: `${m}: ${v} km/h` });
  }
  if (fares || faresProblem) checkFares({ routes, fares, faresProblem, stopPlaceOf, calendars: calendarsProblem === 'unreadable' ? null : calendars, add });

  return [...issues.filter((i) => i.level === 'error'), ...issues.filter((i) => i.level === 'warning')];
}

/**
 * An interchange from this trip to a trip that never runs on the day of the connection is not written by the export: it writes one interchange to
 * each journey of the target trip that runs that day (journeys.js, interchangeTargets: the very function used here) and none when there is none.
 * A warning on the feeder, never an error (user 2026-12-24, point 7). Said only when the export would try to write it: both rows have a stop and a
 * time, both trips are exported and run on some day (a trip with no operating day, or with one stop, is said by its own rules).
 * The detail is `feeder (time)|target (time)`, the trips named by their trip number, else their column.
 * @param {any} grid @param {any} col @param {number} ci @param {string[]} periodDays
 * @param {any} at @param {(level: 'error' | 'warning', code: string, extra?: any) => void} add
 */
function checkInterchangeMeets(grid, col, ci, periodDays, at, add) {
  if (!col.cells.some((/** @type {any} */ c) => c?.interchange)) return;
  const days = tripDays(periodDays, col);
  if (!days.length) return;
  const variants = tripVariants(grid, col, days);
  if (variants[0].calls.length < 2) return;
  const name = (/** @type {any} */ c, /** @type {number} */ i, /** @type {any} */ cell) => `${String(c.tripNo || `#${(c.parentCi ?? i) + 1}`).replace(/\|/g, ' ')} (${cell.time})`;
  for (let ri = 0; ri < grid.stops.length; ri++) {
    const cell = col.cells[ri];
    if (!cell?.interchange) continue;
    const { targetC, targetR } = cell.interchange;
    const tgtCol = grid.cols[targetC];
    const tgtCell = tgtCol?.cells?.[targetR];
    if (!tgtCell?.time || tgtCell.time === '|' || !cell.time || cell.time === '|') continue;
    if (grid.stops[ri]?.stopId == null || grid.stops[targetR]?.stopId == null) continue;
    const tgtDays = tripDays(periodDays, tgtCol);
    if (!tgtDays.length) continue;
    const tgtVariants = tripVariants(grid, tgtCol, tgtDays);
    if (tgtVariants[0].calls.length < 2) continue;
    let calls = false, meets = false;
    for (const v of variants) {
      const k = callAt(v.calls, ri);
      if (k < 0) continue;
      calls = true;
      if (interchangeTargets(v, k, tgtVariants, targetR).length) { meets = true; break; }
    }
    if (calls && !meets) add('warning', 'ix-never-meet', { where: { ...at, row: ri }, detail: `${name(col, ci, cell)}|${name(tgtCol, targetC, tgtCell)}` });
  }
}

/**
 * @param {string} code
 * @param {any} rs
 * @param {{ orgs: import('./orgs.js').Company[], quayInfo: Map<string, any>, localIds: Map<string, string>, usedOrgIds: Set<string>, copy: import('./orgs.js').Company[] | null, brandings: { id: string }[], calendars: import('./calendars.js').Calendar[],
 *           add: (level: 'error' | 'warning', code: string, extra?: Partial<CheckIssue>) => void, speedLimits: Record<string, number> | null, modesUsed: Set<string> }} ctx
 * @returns {{ trips: number, running: number }} trips (columns with times) in the route, and those that run on some day
 */
function checkRoute(code, rs, { orgs, copy, brandings, calendars, quayInfo, add, localIds, usedOrgIds, speedLimits, modesUsed }) {
  const addIssue = add;
  const mode = rs.mode || /** @type {any} */ (ERN_MODES)[rs.transportMode ?? 0]?.mode || '';
  modesUsed.add(mode);
  const r = { route: code };
  // Line details (line header spec §7)
  if (!rs.routeName?.trim()) add('error', 'no-name', r);
  if (!rs.mode || rs.mode === 'other') add('error', 'no-mode', r); // 'other' is what a new line starts as
  // A mode with submodes needs one (user 2026-10-19); lift, trolleyBus, ferry and other have none
  else if (!rs.submode && (TRANSMODEL_MODES.find((m) => m.mode === rs.mode)?.submodes.length ?? 0) > 0) add('error', 'no-submode', r);
  // A mode or submode Entur's validator refuses on a line is an error there (review 30; a table set's own only a warning, below)
  if (rs.mode && rs.mode !== 'other' && !ANTU_MODES.includes(rs.mode)) add('error', 'mode-refused', { ...r, detail: rs.mode });
  else if (rs.submode && !ANTU_SUBMODES.includes(rs.submode)) add('error', 'submode-refused', { ...r, detail: rs.submode });
  if (rs.brandingId && !brandings.some((b) => b.id === rs.brandingId)) add('error', 'branding-missing', { ...r, detail: rs.brandingId });

  const sek = rs.sek ?? [];
  if (!sek.some((/** @type {any} */ s) => s.isAuthority)) add('error', 'no-authority', r);
  if (!sek.some((/** @type {any} */ s) => s.isOperator)) add('error', 'no-operator', r);
  for (const s of sek) {
    const hit = findRole(orgs, s.orgId);
    const role = s.isAuthority ? 'authority' : 'operator';
    if (!hit || hit.role !== role || orgRole(s.orgId) !== role) add('error', 'org-not-in-register', { ...r, detail: s.orgId });
    // Codespace mode writes the organisation from the project copy: it must be there.
    else if (copy && !findRole(copy, s.orgId)) add('error', 'org-not-in-project', { ...r, detail: s.orgId });
    usedOrgIds.add(s.orgId);
  }

  // Table sets, their periods and calendars (timetable structure spec §8)
  let trips = 0, running = 0;
  for (const set of rs.tableSets ?? []) {
    if (!set.name?.trim()) add('error', 'table-set-name', { ...r, where: { tableSet: '', period: '', setId: set.id } });
    // The set's own submode must be one of the line's mode that routes as the line does (a line with no mode is said above)
    if (rs.mode && setSubmodeProblem(rs.mode, rs.submode, set.submode ?? '')) add('error', 'set-submode', { ...r, detail: set.submode, where: { tableSet: set.name, period: '', setId: set.id } });
    else if (set.submode && set.submode !== rs.submode && !ANTU_SUBMODES.includes(set.submode)) add('warning', 'set-submode-refused', { ...r, detail: set.submode, where: { tableSet: set.name, period: '', setId: set.id } });
    // Its own operator is written like the line's: an operator the register knows and, in codespace mode, the project's copy holds
    if (set.operator) {
      const hit = findRole(orgs, set.operator);
      if (!hit || hit.role !== 'operator' || orgRole(set.operator) !== 'operator' || (copy && !findRole(copy, set.operator))) add('error', 'set-operator', { ...r, detail: set.operator, where: { tableSet: set.name, period: '', setId: set.id } });
      usedOrgIds.add(set.operator);
    }
    const pers = (rs.periods ?? []).filter((/** @type {any} */ p) => p.setId === set.id);
    if (!pers.length) add('error', 'no-period', { ...r, detail: set.name, where: { tableSet: set.name, period: '', setId: set.id } });
    for (const per of pers) {
      const label = per.calendarIds.map((/** @type {string} */ id) => calendars.find((c) => c.id === id)?.name ?? id).join(' + ');
      const where = { tableSet: set.name, period: label, setId: set.id, periodId: per.id };
      if (!per.calendarIds.length) add('error', 'no-calendar', { ...r, where });
      for (const id of per.calendarIds) {
        const cal = calendars.find((c) => c.id === id);
        if (!cal) add('error', 'calendar-missing', { ...r, where, detail: id });
        else if (!calendarDays(cal).length) add('warning', 'calendar-empty', { ...r, where, detail: cal.name });
      }
      const periodDays = unionDays(calendars.filter((c) => per.calendarIds.includes(c.id)));
      const grid = rs.grids[`${per.id}:${per.setId}`];
      if (!grid) continue;

      /** @type {Record<string, string[]>} */
      const byStatus = { missing: [], 'not-nsr': [], 'not-seen': [], 'mode-mismatch': [], unknown: [] };
      grid.stops.forEach((/** @type {any} */ stop, /** @type {number} */ ri) => {
        // Only rows that are exported: a time in at least one column.
        if (!grid.cols.some((/** @type {any} */ col) => timed(col.cells[ri]))) return;
        const id = stop.stopId == null || stop.stopId === '' ? null : String(stop.stopId);
        const status = quayStatus(id, id ? quayInfo.get(id) : undefined, lineModeOf(rs));
        const label = stop.name || `#${ri + 1}`;
        if (status in byStatus) byStatus[status].push(status === 'not-nsr' ? `${label} (${id})` : label);
        if (id) {
          const local = stopLocalId(id);
          const first = localIds.get(local);
          if (first === undefined) localIds.set(local, id);
          else if (first !== id) add('error', 'stop-id-clash', { ...r, where, detail: `${first} / ${id}` });
        }
      });
      if (byStatus.missing.length) add('error', 'stop-missing', { ...r, where, detail: list(byStatus.missing) });
      if (byStatus['not-nsr'].length) add('error', 'stop-not-nsr', { ...r, where, detail: list(byStatus['not-nsr']) });
      if (byStatus['not-seen'].length) add('warning', 'stop-not-seen', { ...r, where, detail: list(byStatus['not-seen']) });
      if (byStatus['mode-mismatch'].length) add('error', 'stop-mode', { ...r, where, detail: list(byStatus['mode-mismatch']) });
      if (byStatus.unknown.length) add('warning', 'stop-unchecked', { ...r, where, detail: list(byStatus.unknown) });

      /** @type {Set<string>} */
      const said = new Set();
      // Two trips with the same times at the same stops on a shared day (user 2026-10-24): easy with blocks, e.g. a
      // block every 30 min over a real 07:05, or a 1 and a D that meet on Mondays. A warning: the user decides.
      /** @type {Map<string, { ci: number, days: Set<string> }[]>} */
      const seen = new Map();
      grid.cols.forEach((/** @type {any} */ col, /** @type {number} */ ci) => {
        const calls = journeyStops(grid, col);
        if (calls.length < 2) return;
        const key = calls.map((c) => `${c.stopId}@${c.depCell.dayOffset || 0}:${c.depCell.time}`).join('|');
        const days = daySet(tripDays(periodDays, col));
        const list = seen.get(key) ?? [];
        if (list.some((o) => [...days].some((d) => o.days.has(d)))) add('warning', 'trip-duplicate', { ...r, where: { ...where, column: (col.parentCi ?? ci) + 1 } });
        list.push({ ci, days });
        seen.set(key, list);
      });
      grid.cols.forEach((/** @type {any} */ col, /** @type {number} */ ci) => {
        // A block waiting for times (its parent has none left) is an error on the parent
        if (col.block && !col.cells.some(timed)) { addIssue('error', 'block-empty', { ...r, where: { ...where, column: ci + 1 } }); return; }
        if (!col.cells.some(timed)) return;
        const at = { ...where, column: (col.parentCi ?? ci) + 1 };
        // a stop in the middle with an a on one of its times and a p on the other leaves nobody getting on or off there (Antu: "JourneyPattern
        // stop point without boarding or alighting"). An a on a trip's first stop or a p on its last says nothing there and is ignored
        // (user 2026-12-23, review 39: it was an error, and an old file with such a mark could not be opened clean)
        const calls = journeyStops(grid, col);
        if (calls.length >= 2 && col.parentCi == null) { // a block's trips: said once, on the first trip
          // an a or p on either time of a stop counts (a waiting stop has two; review 29): and a stop in the middle with an a on one time and a p on
          // the other has nobody on or off either
          const mark = (/** @type {any} */ c, /** @type {string} */ m) => [c.arrCell, c.depCell].some((/** @type {any} */ x) => x?.suffix === m);
          calls.forEach((c, i) => {
            if (i > 0 && i < calls.length - 1 && mark(c, 'a') && mark(c, 'p')) addIssue('error', 'stop-no-use', { ...r, where: { ...at, row: c.ri } });
          });
        }
        // A guarantee says little without how long the trip waits (user 2026-10-24; Antu INTERCHANGE_2/3)
        if (col.cells.some((/** @type {any} */ c) => c?.interchange?.type === 'guaranteed' && !c.interchange.maxWait)) addIssue('warning', 'ix-no-wait' /* none, or 0 minutes (user 2026-10-26) */, { ...r, where: at });
        // The editor allows 0 to 60 minutes; a file may say more. The value is kept and written as it is, and said here (167)
        if (col.cells.some((/** @type {any} */ c) => c?.interchange?.type === 'guaranteed' && c.interchange.maxWait > 60)) addIssue('warning', 'ix-wait-long', { ...r, where: at });
        // A block's trips share their parent's problems: each is said once
        const add = (/** @type {'error' | 'warning'} */ level, /** @type {string} */ c, /** @type {any} */ extra) => {
          const key = `${level}|${c}|${JSON.stringify(extra)}`;
          if (!said.has(key)) { said.add(key); addIssue(level, c, extra); }
        };
        // What the export writes (journeys.js): two or more calls make a trip. Timed rows
        // without a stop ID count too here — they are already errors of their own.
        const unnamed = grid.stops.filter((/** @type {any} */ st, /** @type {number} */ ri) => timed(col.cells[ri]) && (st.stopId == null || st.stopId === '') && !st.isDwellArr).length;
        if (journeyStops(grid, col).length + unnamed >= 2) { trips++; if (!calendars.length || tripDays(periodDays, col).length || !col.dayCode || !isAllowedDayCode(col.dayCode)) running++; } // a day code that is no code is an error of its own
        else add('error', 'col-one-stop', { ...r, where: at });
        checkCellDates(grid, col, periodDays, at, (level, c, extra) => add(level, c, { ...r, ...extra }));
        checkInterchangeMeets(grid, col, ci, periodDays, at, (level, c, extra) => add(level, c, { ...r, ...extra }));
        // A cancelled day the trip does not run is left out of the export (backlog 144)
        if (col.cancelled?.length) {
          const runs = new Set(tripDays(periodDays, col));
          const n = [...cancelledDays(col)].filter((d) => !runs.has(d)).length;
          if (n) add('warning', 'cancel-not-running', { ...r, where: at, detail: String(n) });
        }
        // A red arc in the speed strip: faster than the mode's level, even in a straight line (user 2026-10-19)
        const profile = speedProfile(grid, col, quayInfo, mode, speedLimits);
        const over = profile.legs.filter((l) => l.kind === 'over');
        if (over.length) {
          const worst = over.reduce((a, b) => (/** @type {number} */ (b.kmh) > /** @type {number} */ (a.kmh) ? b : a));
          add('error', 'speed-over', { ...r, where: { ...at, row: worst.to }, detail: `${worst.fromName} → ${worst.toName}: ${Math.round(/** @type {number} */ (worst.kmh))} km/h (${profile.limit})` });
        }
        if (journeyStops(grid, col).length >= 2) checkDestinations(grid, col, (level, c, extra) => add(level, c, { ...r, where: at, ...extra }));
        // An empty day code would be exported as "every day" — never what the user meant.
        if (!col.dayCode) add('error', 'col-no-daycode', { ...r, where: at });
        else if (!isAllowedDayCode(col.dayCode)) add('error', 'day-code', { ...r, where: at, detail: col.dayCode });
        else if (journeyStops(grid, col).length >= 2 && !tripDays(periodDays, col).length) add('warning', 'no-operating-days', { ...r, where: at });
        let prev = -1;
        grid.stops.forEach((/** @type {any} */ stop, /** @type {number} */ ri) => {
          const cell = col.cells[ri];
          if (!timed(cell)) return;
          const m = minutes(cell);
          if (prev >= 0 && m < prev) add('error', 'col-decreasing', { ...r, where: at, detail: `${stop.name} ${cell.time}` });
          prev = m;
        });
      });
    }
  }
  return { trips, running };
}

/** An own train with no elements, or a PEN element without its id. @param {any} v */
const trainEmpty = (v) => !v.elements.length || v.elements.some((/** @type {any} */ e) => e.source === 'pen' && !e.penRef.trim());

/**
 * A trip's vehicle must run a mode that goes with the line's (user 2026-10-20; vehicleFitsLine, backlog 70): one error
 * per vehicle and line. A vehicle without a mode, or a name no longer in the list, is not checked.
 * @param {string} code @param {any} rs @param {{ name: string, transportMode?: string }[]} vehicles
 * @param {(level: 'error' | 'warning', code: string, extra?: Partial<CheckIssue>) => void} add
 */
function checkVehicles(code, rs, vehicles, add) {
  if (!vehicles.length) return;
  const mode = rs.mode || /** @type {any} */ (ERN_MODES)[rs.transportMode ?? 0]?.mode || '';
  /** @type {Set<string>} */ const said = new Set();
  /** @param {string} c @param {any} v */
  const say = (c, v) => { if (said.has(c + '|' + v.name)) return; said.add(c + '|' + v.name); add(c === 'vehicle-ref-missing' ? 'warning' : 'error', c, { route: code, detail: v.name }); };
  const vs = vehicles.map(normalizeVehicle);
  for (const grid of Object.values(rs.grids ?? {})) {
    for (const col of /** @type {any} */ (grid).cols ?? []) {
      const v = col.vehicle ? vs.find((x) => x.name === col.vehicle) : null;
      if (!v) continue;
      if (v.transportMode && !vehicleFitsLine(v.transportMode, mode)) say('vehicle-mode', v);
      if (v.vehicleKind === 'compoundTrain') {
        const bad = !v.trains.length || v.trains.some((t) => {
          const tv = vs.find((x) => x.id === t.vehicleId);
          return !tv || tv.vehicleKind === 'compoundTrain' || !isTrainNow(tv) || (tv.source !== 'project' && !tv.vehicleTypeRef.trim()) || (tv.source === 'project' && trainEmpty(tv));
        });
        if (bad) say('vehicle-compound-empty', v);
      } else if (v.source === 'project') {
        if (isTrainNow(v) && trainEmpty(v)) say('vehicle-train-empty', v);
      } else if (!v.vehicleTypeRef.trim()) say('vehicle-ref-missing', v);
    }
  }
}

/**
 * A booking needs a way to book: a phone number, an e-mail or a web address (booking spec 2026-10-22). One warning per
 * line. @param {string} code @param {any} rs @param {(level: 'error' | 'warning', code: string, extra?: Partial<CheckIssue>) => void} add
 */
function checkBookings(code, rs, add) {
  // Where each booking is (user 2026-10-25): the line's, a trip's (its column) or a time's (its column and row), so the
  // problem list can take the user to it
  /** @type {{ booking: any, where?: any, detail?: string }[]} */
  const all = [{ booking: rs.booking, detail: 'line' }];
  for (const set of rs.tableSets ?? []) for (const per of (rs.periods ?? []).filter((/** @type {any} */ p) => p.setId === set.id)) {
    const grid = rs.grids?.[`${per.id}:${set.id}`];
    if (!grid) continue;
    const at = { tableSet: set.name, period: '', setId: set.id, periodId: per.id };
    grid.cols.forEach((/** @type {any} */ col, /** @type {number} */ ci) => {
      if (col.virt) return;
      all.push({ booking: col.booking, where: { ...at, column: ci + 1 } });
      (col.cells ?? []).forEach((/** @type {any} */ c, /** @type {number} */ ri) => all.push({ booking: c?.booking, where: { ...at, column: ci + 1, row: ri } }));
    });
  }
  for (const { booking, where, detail } of all) {
    const n = normalizeBooking(booking);
    if (!n) continue;
    const extra = { route: code, ...(where ? { where } : {}), ...(detail ? { detail } : {}) };
    if (!n.phone && !n.email && !n.url) add('warning', 'booking-no-contact', extra);
    // What Antu refuses (BookWhen / LatestBookingTime / MinimumBookingPeriod) and a way to book without its contact
    for (const p of bookingProblems(n)) add('error', p, extra);
  }
}

/** The "not one of the stops this trip goes on to" warning: off for now (user 2026-10-20). */
const DEST_NOT_ON_ROUTE = false;

/**
 * A trip's destinations (destination displays spec): every trip needs one; "via" is data, not text;
 * a change on a stop the trip does not serve, and a destination or via the trip does not go on to,
 * are warnings (destinations are not linked to stops, so the user has to be attentive).
 * @param {any} grid @param {any} col
 * @param {(level: 'error' | 'warning', code: string, extra?: Partial<CheckIssue>) => void} add
 */
function checkDestinations(grid, col, add) {
  if (!col.dest) { add('error', 'dest-missing'); return; }
  /** @type {Set<string>} */ const said = new Set();
  /** @type {typeof add} */ const once = (level, code, extra) => { const k = `${code}|${extra?.detail ?? ''}`; if (!said.has(k)) { said.add(k); add(level, code, extra); } };
  const calls = journeyStops(grid, col);
  const word = (/** @type {string} */ s) => firstWord(s).toLowerCase();
  for (const seg of destSegments(grid, col)) {
    if (hasViaWord(seg.dest.text)) once('error', 'dest-via-text', { detail: seg.dest.text });
    if (seg.state === 'unserved') { once('warning', 'dest-unserved', { detail: grid.stops[seg.row]?.name ?? '' }); continue; }
    if (seg.state === 'last') { once('warning', 'dest-last-dropped', { detail: grid.stops[seg.row]?.name ?? '' }); continue; }
    // 'dest-not-on-route' (a destination or via the trip does not go on to) is off for now: too repetitive (user
    // 2026-10-20). Its code and texts are kept; set DEST_NOT_ON_ROUTE to bring it back.
    if (seg.state !== 'ok' || !DEST_NOT_ON_ROUTE) continue;
    const ahead = new Set(calls.filter((c) => c.ri > seg.row).map((c) => word(c.name)));
    for (const text of [seg.dest.text, ...seg.dest.vias]) if (!ahead.has(word(text))) once('warning', 'dest-not-on-route', { detail: text });
  }
}

/**
 * Dates on a single time (user 2026-10-17): a time can be switched off on some of the trip's days, which
 * splits the trip in the export. "Runs also" on a single time does nothing; days on which only one stop
 * is left are not exported.
 * @param {any} grid @param {any} col @param {string[]} periodDays
 * @param {{ tableSet: string, period: string, column: number }} at
 * @param {(level: 'error' | 'warning', code: string, extra?: Partial<CheckIssue>) => void} add
 */
function checkCellDates(grid, col, periodDays, at, add) {
  if (col.cells.some((/** @type {any} */ c) => c?.dates?.some((/** @type {any} */ d) => d.on))) add('warning', 'cell-dates-also', { where: at });
  const short = tripVariants(grid, col, tripDays(periodDays, col)).filter((v) => v.calls.length < 2).reduce((n, v) => n + v.days.length, 0);
  if (short && journeyStops(grid, col).length >= 2) add('warning', 'cell-dates-short', { where: at, detail: String(short) });
}

/**
 * Knutepunkt links (interchanges spec 2026-10-31) that no longer hold: a hub whose row's stop was changed (hub-lost),
 * approved links whose feeder arrives otherwise or not at all (hub-stale), a feeder line not in the export
 * (hub-missing-feeder). Warnings only: no interchanges is never an error, and a link is written while both journeys
 * exist. `lines`: the exported lines, read only when the line has a hub.
 * @param {string} code @param {any} rs @param {() => { code: string, rs: any }[]} lines
 * @param {{ calendars: import('./calendars.js').Calendar[], quayInfo: Map<string, any>, add: (level: 'error' | 'warning', code: string, extra?: Partial<CheckIssue>) => void }} ctx
 */
function checkHubs(code, rs, lines, { calendars, quayInfo, add }) {
  /** @type {{ code: string, rs: any }[] | null} */
  let all = null;
  for (const set of rs.tableSets ?? []) {
    for (const per of (rs.periods ?? []).filter((/** @type {any} */ p) => p.setId === set.id)) {
      const grid = rs.grids?.[`${per.id}:${per.setId}`];
      if (!grid) continue;
      grid.stops.forEach((/** @type {any} */ stop, /** @type {number} */ ri) => {
        if (!stop.hub) return;
        const linked = grid.cols.map((/** @type {any} */ c) => c.cells[ri]?.hubLink).filter((/** @type {any} */ l) => l?.line);
        if (!linked.length) return;
        const r = { route: code, where: { tableSet: set.name, period: '', setId: set.id, periodId: per.id, row: ri } };
        const name = stop.name || `#${ri + 1}`;
        if (hubState(grid, ri) === 'lost') { add('warning', 'hub-lost', { ...r, detail: name }); return; }
        all ??= lines();
        const codes = new Set(all.map((l) => l.code));
        for (const missing of new Set(linked.map((/** @type {any} */ l) => l.line).filter((/** @type {string} */ c) => !codes.has(c)))) add('warning', 'hub-missing-feeder', { ...r, detail: `${name}|${missing}` });
        const withOurs = codes.has(code) ? all.map((l) => (l.code === code ? { code, rs } : l)) : [...all, { code, rs }];
        const stale = proposals(grid, ri, withOurs, { calendars, quayInfo, ownCode: code })
          .filter((p) => p.link.line && codes.has(p.link.line) && (p.state === 'changed' || p.state === 'gone' || p.state === 'pick')).length;
        if (stale) add('warning', 'hub-stale', { ...r, detail: `${stale}|${name}` });
      });
    }
  }
}

/**
 * Legs of a line not routed or out of date: one warning with the counts (2.6). Such a pattern is exported without
 * ServiceLinks, so this never blocks the export. Imported legs (routes that came with a dataset) are exported as they
 * are: their own warning, with their count, until the user keeps or routes them again. Air lines are not routed and
 * have no legs.
 * @param {string} code @param {any} rs @param {import('../project/links-store.js').LineLinks | undefined} lineLinks
 * @param {{ calendars: import('./calendars.js').Calendar[], quayInfo: Map<string, any>, vehicles: any[], add: (level: 'error' | 'warning', code: string, extra?: Partial<CheckIssue>) => void }} ctx
 */
function checkLinks(code, rs, lineLinks, { calendars, quayInfo, vehicles, add }) {
  const sum = lineLinkSummary(rs, lineLinks, { calendars, quayInfo, vehicles });
  if (sum.notRouted || sum.outOfDate) add('warning', 'link-missing', { route: code, detail: `${sum.notRouted}|${sum.outOfDate}` });
  if (sum.imported) add('warning', 'link-imported', { route: code, detail: String(sum.imported) });
}

/**
 * A trip that calls twice in a row at one stop, with a row between the two that it passes or leaves empty (rows next to each other are
 * one stop with an arrival and a departure and are never two calls): the export has a call with no link to the next. One warning per
 * line, naming the first such stop (review 57, F-13).
 * @param {string} code @param {any} rs @param {(level: 'error' | 'warning', code: string, extra?: Partial<CheckIssue>) => void} add
 */
function checkSameStopTwice(code, rs, add) {
  for (const per of rs?.periods ?? []) {
    const grid = rs.grids?.[`${per.id}:${per.setId}`];
    for (const col of grid?.cols ?? []) {
      const calls = journeyStops(grid, col);
      for (let i = 1; i < calls.length; i++) {
        if (calls[i].stopId === calls[i - 1].stopId) { add('warning', 'same-stop-twice', { route: code, detail: calls[i].name || calls[i].stopId }); return; }
      }
    }
  }
}

/**
 * A trip's vehicle on the limits of its route (backlog 93, design 2026-11-03 §11): over a limit is an error, close to
 * one a warning, each once per vehicle and limit on the line with the trips counted and the first as its place; routes
 * to reconfirm or not yet checked against the vehicle are one warning per line. Only on roads, only vehicles with sizes.
 * @param {string} code @param {any} rs @param {any[]} vehicles @param {import('../project/links-store.js').LineLinks | undefined} lineLinks
 * @param {{ quayInfo: Map<string, any>, add: (level: 'error' | 'warning', code: string, extra?: Partial<CheckIssue>) => void }} ctx
 */
function checkVehicleLimits(code, rs, vehicles, lineLinks, { quayInfo, add }) {
  if (profileFor(rs?.mode ?? '', rs?.submode ?? '') !== 'bus' || !vehicles.length || !lineLinks) return;
  const ex = expandRoute(rs);
  /** @type {Map<string, { level: 'error' | 'warning', code: string, detail: string, trips: Set<string>, where: any }>} */
  const found = new Map();
  /** @type {Set<string>} */
  const toCheck = new Set();
  for (const set of ex.tableSets ?? []) for (const per of (ex.periods ?? []).filter((/** @type {any} */ p) => p.setId === set.id)) {
    const grid = ex.grids?.[`${per.id}:${set.id}`];
    if (!grid) continue;
    grid.cols.forEach((/** @type {any} */ col, /** @type {number} */ ci) => {
      if (col.virt) return;
      const g = groupOf(String(col.vehicle ?? ''), vehicles);
      if (!Object.keys(g).length) return;
      const trip = `${per.id}:${set.id}:${ci}`, column = (col.parentCi ?? ci) + 1;
      const calls = journeyStops(grid, col);
      for (let i = 1; i < calls.length; i++) {
        const a = calls[i - 1], b = calls[i];
        if (a.stopId === b.stopId || !quayInfo.has(a.stopId) || !quayInfo.has(b.stopId)) continue;
        const pair = `${a.stopId}|${b.stopId}|bus`;
        const { link, how } = linkFor(pair, g, lineLinks.links, { lineMode: String(rs?.mode ?? '') });
        // an imported route's limits are not known either: its own warning (link-imported) already asks for a look
        if (!link || link.status === IMPORTED) continue;
        if (!link.limits) { toCheck.add(`${pair}#${groupKey(g)}`); continue; }
        const f = fit(link.limits, g);
        if (!f.over.length && how === 'candidate') toCheck.add(`${pair}#${groupKey(g)}`);
        for (const [level, issue, list] of /** @type {const} */ ([['error', 'vehicle-limit', f.over], ['warning', 'vehicle-limit-close', f.close]])) {
          for (const l of list) {
            const id = `${issue}|${col.vehicle}|${l.kind}|${l.way}`;
            let x = found.get(id);
            if (!x) {
              x = { level, code: issue, detail: [col.vehicle, l.kind, g[l.kind], l.value, l.road, a.name ?? '', b.name ?? ''].join('|'), trips: new Set(),
                where: { tableSet: set.name, period: '', setId: set.id, periodId: per.id, column } };
              found.set(id, x);
            }
            x.trips.add(trip);
          }
        }
      }
    });
  }
  for (const x of found.values()) add(x.level, x.code, { route: code, detail: `${x.detail}|${x.trips.size}`, where: x.where });
  if (toCheck.size) add('warning', 'vehicle-route-check', { route: code, detail: String(toCheck.size) });
}

/**
 * The fare products a delivery with fares writes: a price for every required stop pair, accepted matrices, products that exist,
 * zones with a price for every step. Only products applied to an exported table set are checked (a zone product that is
 * started but not applied is checked too).
 * @param {{ routes: { code: string, rs: any }[], fares: import('./fares.js').Fares | null, faresProblem: string, stopPlaceOf: (s: { stopId: string, name: string }) => string,
 *           calendars: { id: string, name: string, ranges: [string, string][] }[] | null, // null: the calendar file cannot be read
 *           add: (level: 'error' | 'warning', code: string, extra?: Partial<CheckIssue>) => void }} input
 */
function checkFares({ routes, fares, faresProblem, stopPlaceOf, calendars, add }) {
  if (faresProblem === 'unreadable' || !fares) { if (faresProblem === 'unreadable') add('error', 'fares-unreadable'); return; }
  /** @type {Set<string>} */ const checked = new Set();
  /** @param {import('./fares.js').FareProduct} p */
  function checkProduct(p) {
    if (checked.has(p.id)) return;
    checked.add(p.id);
    if (!fares?.categories.some((c) => c.id === p.baseCategoryId)) add('error', 'fare-no-base-price', { detail: p.name });
    // a calendar the product names that is gone or has no days: the export leaves the validity out. No calendar at all is by design.
    if (calendars && (p.calendarIds ?? []).some((id) => { const cal = calendars.find((c) => c.id === id); return !cal || !calendarDays(cal).length; })) add('warning', 'fare-calendar-missing', { detail: p.name });
    if (p.basis === 'zone' && (!(p.zones ?? []).length || !(p.zoneSteps ?? []).length || (p.zoneSteps ?? []).some((v) => v == null))) add('error', 'fare-zones-empty', { detail: p.name });
  }
  for (const { code, rs } of routes) {
    if (!rs) continue;
    for (const set of rs.tableSets ?? []) for (const id of set.fareIds ?? []) {
      const p = fares.products.find((x) => x.id === id);
      if (!p) { add('warning', 'fare-product-missing', { route: code, detail: `${id} · ${code}` }); continue; }
      checkProduct(p);
      if (p.basis !== 'pointToPoint') continue;
      const stops = matrixStops(rs, set);
      const m = squareMate(rs, set, stopPlaceOf);
      const mate = m && (m.fareIds ?? []).includes(id) ? matrixStops(rs, m) : null;
      if (mate && set.direction === 'inbound') continue; // a square pair is checked once, as its outbound set
      const status = matrixStatus(p, stops, `${code}|${set.uid}`, mate);
      const detail = `${p.name} · ${code} ${set.name}`;
      if (status === 'red') add('error', 'fare-price-missing', { route: code, detail });
      else if (status === 'orange') add('warning', 'fare-not-accepted', { route: code, detail });
    }
  }
  for (const p of fares.products) if (p.basis === 'zone' && ((p.zones ?? []).length || (p.zoneSteps ?? []).length)) checkProduct(p);
}
