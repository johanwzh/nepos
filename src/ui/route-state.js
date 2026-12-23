// The route state's structure (timetable structure spec §1–§4): table sets, each with periods that
// reference calendars, and one grid per period.
import { dropHubLinks } from '../core/interchanges/hub.js';
const emptyGrid = () => ({ stops: [], cols: [] });
/** A new line's first grid: 3 empty stops by 3 empty trips, ready to type into (user test 2026-10-16). @returns {{ stops: any[], cols: any[] }} */
const starterGrid = () => ({
  stops: [0, 1, 2].map(() => ({ name: '', stopId: null, bold: false, sep: false, isDwellArr: false, price: null })),
  cols: [0, 1, 2].map(() => ({ dayCode: '', uid: crypto.randomUUID(), note: '', dates: [], cells: [null, null, null], dest: null, dests: [null, null, null] })),
});

/** A blank table set's grid: 3 empty stops by 3 empty trips, as a new line starts (user 2026-10-19). */
export const blankGrid = () => starterGrid();

/** @param {'no' | 'en' | string} _lang */
export function newRouteState(_lang) {
  return {
    routeName: '', publicCode: '', privateCode: '', mode: '', submode: '', brandingId: '', exported: true, isPublic: true, transportMode: 0,
    tableSets: [{ id: 1, name: 'Tab1', uid: null }],
    periods: [{ id: 2, setId: 1, calendarIds: [] }],
    activeSet: 1, activePer: 2, nextId: 3,
    grids: { '2:1': starterGrid() },
    kom: '', sek: [],
  };
}

/** A new table set enforces unique trip numbers within itself (user 2026-11-06). */
const newNumbering = () => ({ prefix: '', real: 0, gen: 0, parity: /** @type {const} */ (''), uniqueSet: true, uniqueLine: false });

/** @param {any} rs */
export function gridKey(rs) { return `${rs.activePer}:${rs.activeSet}`; }
/** @param {any} rs @param {number} setId */
export function periodsOf(rs, setId) { return rs.periods.filter((/** @type {any} */ p) => p.setId === setId); }
/** @param {any} rs @param {any} per */
export function gridOf(rs, per) { return rs.grids[`${per.id}:${per.setId}`] ?? (rs.grids[`${per.id}:${per.setId}`] = emptyGrid()); }

/** Make sure there is a table set, a period in the active set, and a grid for it. @param {any} rs */
export function fillMissingPeriod(rs) {
  if (!rs.tableSets?.length) { rs.tableSets = [{ id: rs.nextId++, name: 'Tab1', uid: null, numbering: newNumbering() }]; }
  if (!rs.tableSets.some((/** @type {any} */ s) => s.id === rs.activeSet)) rs.activeSet = rs.tableSets[0].id;
  if (!periodsOf(rs, rs.activeSet).length) rs.periods.push({ id: rs.nextId++, setId: rs.activeSet, calendarIds: [] });
  if (!periodsOf(rs, rs.activeSet).some((/** @type {any} */ p) => p.id === rs.activePer)) rs.activePer = periodsOf(rs, rs.activeSet)[0].id;
  gridOf(rs, rs.periods.find((/** @type {any} */ p) => p.id === rs.activePer));
}

/** @param {any} rs @param {boolean} copyTrips @returns {number} */
export function addPeriod(rs, copyTrips) {
  const src = rs.periods.find((/** @type {any} */ p) => p.id === rs.activePer);
  const id = rs.nextId++;
  rs.periods.push({ id, setId: rs.activeSet, calendarIds: [...(src?.calendarIds ?? [])] });
  const from = src ? rs.grids[`${src.id}:${src.setId}`] : null;
  const copy = from ? JSON.parse(JSON.stringify(from)) : emptyGrid();
  if (!copyTrips) copy.cols = [];
  for (const col of copy.cols) { col.uid = crypto.randomUUID(); dropHubLinks(col); }
  rs.grids[`${id}:${rs.activeSet}`] = copy;
  return id;
}

/** @param {any} rs @returns {boolean} false when it is the set's last period */
export function deletePeriod(rs) {
  const mine = periodsOf(rs, rs.activeSet);
  if (mine.length <= 1) return false;
  const idx = mine.findIndex((/** @type {any} */ p) => p.id === rs.activePer);
  rs.periods = rs.periods.filter((/** @type {any} */ p) => p.id !== rs.activePer);
  delete rs.grids[`${rs.activePer}:${rs.activeSet}`];
  const rest = periodsOf(rs, rs.activeSet);
  rs.activePer = rest[Math.max(0, idx - 1)].id;
  return true;
}

/**
 * Stops in the other direction. A divider (sep) and a waiting stop's arrival mark (isDwellArr) belong to the gap
 * below their row, not to the stop: reversed, they go on the row that is now above the same gap, so the divider
 * stays between the same two stops (user 2026-10-18: the old Reggi problem).
 * @param {any[]} stops
 */
function reverseStops(stops) {
  const n = stops.length;
  return stops.slice().reverse().map((s, k) => ({ ...s, sep: k < n - 1 ? !!stops[n - 2 - k].sep : false, isDwellArr: k < n - 1 ? !!stops[n - 2 - k].isDwellArr : false }));
}

/**
 * A name for a set the user did not name (backlog 50, user 2026-11-01): Tab1, Tab2 … the first not taken. It reads the
 * same in both languages, and an unnamed set is easy to miss. @param {any} rs
 */
function tabName(rs) {
  const taken = new Set(rs.tableSets.map((/** @type {any} */ s) => s.name));
  let n = 1;
  while (taken.has(`Tab${n}`)) n++;
  return `Tab${n}`;
}

/**
 * A new table set copying the active set's periods (with their calendars) and stops, without trips.
 * @param {any} rs @param {string} name @param {{ reversed: boolean, from?: any }} opts @returns {number}
 */
export function addTableSet(rs, name, { reversed, from = rs.activeSet }) {
  const setId = rs.nextId++;
  rs.tableSets.push({ id: setId, name: name.trim() || tabName(rs), uid: crypto.randomUUID(), numbering: newNumbering(), fareIds: [] });
  for (const per of periodsOf(rs, from)) {
    const id = rs.nextId++;
    rs.periods.push({ id, setId, calendarIds: [...per.calendarIds] });
    const stops = JSON.parse(JSON.stringify(rs.grids[`${per.id}:${from}`]?.stops ?? []));
    rs.grids[`${id}:${setId}`] = { stops: reversed ? reverseStops(stops) : stops, cols: [] };
  }
  if (!periodsOf(rs, setId).length) { const id = rs.nextId++; rs.periods.push({ id, setId, calendarIds: [] }); rs.grids[`${id}:${setId}`] = starterGrid(); }
  rs.activeSet = setId;
  rs.activePer = periodsOf(rs, setId)[0].id;
  return setId;
}

/**
 * A copy of a table set right after it, with all its periods, calendars, stops and trips; the set and every
 * column get new IDs. The copy becomes the active set.
 * @param {any} rs @param {number} setId @param {string} name
 * @returns {number} the new set's ID
 */
export function duplicateTableSet(rs, setId, name) {
  const src = rs.tableSets.find((/** @type {any} */ s) => s.id === setId);
  const newId = rs.nextId++;
  rs.tableSets.splice(rs.tableSets.indexOf(src) + 1, 0, { ...src, id: newId, name, uid: crypto.randomUUID(), fareIds: [...(src.fareIds ?? [])] });
  for (const per of periodsOf(rs, setId)) {
    const id = rs.nextId++;
    rs.periods.push({ id, setId: newId, calendarIds: [...per.calendarIds] });
    const copy = JSON.parse(JSON.stringify(rs.grids[`${per.id}:${setId}`] ?? emptyGrid()));
    for (const col of copy.cols) { col.uid = crypto.randomUUID(); dropHubLinks(col); }
    rs.grids[`${id}:${newId}`] = copy;
  }
  if (!periodsOf(rs, newId).length) { const id = rs.nextId++; rs.periods.push({ id, setId: newId, calendarIds: [] }); rs.grids[`${id}:${newId}`] = emptyGrid(); }
  rs.activeSet = newId;
  rs.activePer = periodsOf(rs, newId)[0].id;
  return newId;
}

/** @param {any} rs @returns {boolean} false for the last table set */
export function deleteTableSet(rs) {
  if (rs.tableSets.length <= 1) return false;
  const gone = rs.activeSet;
  for (const per of periodsOf(rs, gone)) delete rs.grids[`${per.id}:${gone}`];
  rs.periods = rs.periods.filter((/** @type {any} */ p) => p.setId !== gone);
  const idx = rs.tableSets.findIndex((/** @type {any} */ s) => s.id === gone);
  rs.tableSets.splice(idx, 1);
  rs.activeSet = rs.tableSets[Math.max(0, idx - 1)].id;
  rs.activePer = periodsOf(rs, rs.activeSet)[0].id;
  return true;
}

/** @param {any} rs @param {number} perId */
export function periodHasData(rs, perId) {
  const per = rs.periods.find((/** @type {any} */ p) => p.id === perId);
  const g = per && rs.grids[`${per.id}:${per.setId}`];
  // Content, not rows: a new line's empty 3×3 grid holds nothing
  return !!g && (g.stops.some((/** @type {any} */ st) => st.stopId || String(st.name ?? '').trim())
    || g.cols.some((/** @type {any} */ c) => c.cells.some((/** @type {any} */ x) => x != null)));
}

/** @param {any} rs @param {number} setId */
export function tableSetHasData(rs, setId) { return periodsOf(rs, setId).some((/** @type {any} */ p) => periodHasData(rs, p.id)); }
