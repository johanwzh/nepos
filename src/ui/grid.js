// The timetable grid, ported from Nepos 1.5.7 (that file is not in this repository). Rows are stops,
// columns are departures. Differences from 1.5.7:
// - no price column (the Kr column shows the fare products' prices, backlog 125, never edited) and no vehicle row (hidden in Nepos 2; the data stays in the file);
// - no stop search list: a stop is a name, and an existing stop ID is kept when the name is
//   corrected (picking NSR stops arrives in Plan 3);
// - no distance interpolation and no map updates (both need stop coordinates — Plan 3);
// - a read-only mode for routes the integrity check marked damaged.
import { t } from '../i18n/strings.js';
import { isValidDayCode } from '../core/ern/validate.js';
import { canonicalDayCode } from '../core/day-codes.js';
import { parseCellInput, normalizeCell } from '../core/grid-input.js';
import { pastePlan, textBlock, dayCodeList } from '../core/paste-plan.js';
import { noteMarks } from '../core/note-letters.js';
import { showMessage, addOnce, setStatusInfo } from './shell.js';
import { editingLine } from './editor-host.js';
import { tripFacts } from '../core/trip-facts.js';
import { stopMark, loadQuays, quayInfo, onQuaysLoaded } from './quays.js';
import { NSR_QUAY_PATTERN } from '../core/quays.js';
import { openFnEditor, closeFnEditor, updateFnPreview } from './footnote-editor.js';
import { extrapolateTime, speedUnit, toKmh, interpolateSpan, fixDayOffsets, missingPasses } from '../core/interpolate.js';
import { openDayCodeHelper } from './day-code-helper.js';
import { sortColumns } from '../core/column-sort.js';
import { closeFloatBox } from './float-box.js';
import { activeTool, setJogHandler, onToolChange, setUnpackHandler, notifySelection, jogStep, setEscGuard } from './power-tools.js';

/** The tools that lock the cells: all but the Tidsforskyver, which leaves them editable (hypothesis, user 2026-10-28). */
const toolLocksCells = () => !!activeTool() && activeTool() !== 'jog';
import { effectiveTripNo, blockTripNo, tripNoInput, typedTripNo } from '../core/trip-numbers.js';
import { withBlocks, withoutBlocks, freeUid, DRAG_INTERVALS, blockTrips, canBeBlock, dragResult, snapSpan, firstDeparture, MIN_SPAN, MAX_SPAN, minSpan } from '../core/blocks.js';
import { DRAG_STEP_PX, openBlockDialog, openHowOften } from './interval-tool.js';
import { jogDial } from './jog/jogDial.js';
import { shiftTimes } from '../core/time-shift.js';
import { openDatePicker } from './date-picker.js';
import { placeMenu } from './place-menu.js';
import { unionDays, tripDays } from '../core/calendars.js';
import { app } from './state.js';
import { itemChip } from './components.js';
import { normalizeDests, moveDestsToCalls, servedRows, setDestAt, moveChange, viaDrag, applySuggestion, copyDests, pasteDests, snapshotDests, restoreDests, destLabel } from '../core/destinations.js';
import { destColumnsOpen, onDestToggle, destCellInfo, renderDestCell, openDestEditor, toggleDestColumns } from './dest-columns.js';
import { vehicleShown, vehicleFitsLine } from '../core/vehicles.js';
import { openXWindow } from './x-window.js';
import { openBookingForm } from './booking-form.js';
import { openPasteSpecial } from './paste-special.js';

/** The grid being edited: one period × direction of the open route. */
export const grid = {
  /** @type {any[]} */ stops: [],
  /** @type {any[]} */ cols: [],
  /** the trip-number row is shown (a column's number is col.tripNo) */
  tripRow: false,
  /** the label row is shown (a column's label is col.label, a name from the project's labels) */
  labelRow: false,
  /** the vehicle row is shown (a column's vehicle is col.vehicle, a name from the project's vehicles) */
  vehicleRow: false,
  active: false,
  readOnly: false,
};

let baseline = '';
/** The grid is known to differ from the baseline: no need to copy the whole grid again to find out (user 2026-10-19: speed). */
let differs = false;
/** @type {() => void} */
let onChange = () => {};

/** Called whenever the grid differs from what was loaded or last saved. @param {() => void} fn */
export function onGridChange(fn) {
  onChange = fn;
}

/** @type {(() => void)[]} */
const renderListeners = [];

/** Called after every grid render (the map follows the selected trip). @param {() => void} fn */
export function onGridRender(fn) {
  addOnce(renderListeners, fn);
}

/** Where a stop is, from the NSR lookups. @param {any} stop @returns {[number, number] | null} */
function posOf(stop) {
  const info = stop?.stopId == null ? null : quayInfo.get(String(stop.stopId));
  return info?.lat != null && info.lon != null ? [info.lon, info.lat] : null;
}

let ancR = 0, ancC = 0, endR = 0, endC = 0;
let editing = false, editBuf = '';
let inDC = false, dcCol = 0, dcEdit = false, dcBuf = '';
/** Several day codes (user 2026-10-21): the run dcCol..dcEnd, valid while dcSpanAt === dcCol (any other move of dcCol
 *  makes it one column again); inFN: the selection is in the note row above the day codes, not on the codes */
let dcEnd = 0, dcSpanAt = -1, inFN = false;
/** The selected columns in the day-code or note row, from left to right. @returns {[number, number]} */
const dcRange = () => { const end = dcSpanAt === dcCol ? dcEnd : dcCol; return [Math.min(dcCol, end), Math.max(dcCol, end)]; };
/** @param {number} ci */
const inDcRange = (ci) => { const [a, b] = dcRange(); return ci >= a && ci <= b; };
/** Extend the run to column ci (Shift+click, Shift+arrows). @param {number} ci */
const extendDc = (ci) => { if (dcSpanAt !== dcCol) { dcSpanAt = dcCol; dcEnd = dcCol; } dcEnd = Math.max(0, Math.min(grid.cols.length - 1, ci)); };
/** The note editor for every selected column. */
function openColNotes() {
  const [a, b] = dcRange();
  const cells = [];
  for (let ci = a; ci <= b; ci++) cells.push({ ri: 0, ci });
  openFnEditor('col', 0, a, cells.length > 1 ? cells : undefined);
}
/** The note and dates copied last in the note row */
let fnClip = /** @type {{ note: string, dates: any[], cancelled?: any[], booking: any } | null} */ (null);
/** The trip-number row: selected (its column is dcCol), being typed in */
let inTN = false, tnEdit = false, tnBuf = '';
let inStopCol = false;
/** A mouse button is held after a click in a time cell: moving over cells extends the range */
let dragging = false;
let ctxR = -1, ctxC = -1, ctxIsStop = false, ctxStopRow = -1, ctxDCCol = -1;
let ixMode = false;
/** @type {{ r: number, c: number, type: string } | null} */
let ixSource = null;
let inStopEdit = false, stopEditRow = -1, stopBuf = '', stopPrevName = '';
/** The destination columns (destination displays spec): a destination cell is selected (row, column), with a range end */
let inDest = false, destR = 0, destC = 0, destR2 = 0, destC2 = 0;
/** The destination columns are sliding open: they get their full width on the next frame */
let destOpening = false;
/** One step back for the destination actions (Ctrl+Z), and the destinations copied last */
let destUndo = '';
/** @type {ReturnType<typeof copyDests> | null} */
let destClip = null;
let ctxDestR = -1, ctxDestC = -1;
/** A destination label being dragged: its column and row, and whether it is the column's start */
let destDrag = /** @type {{ ci: number, from: number, start: boolean, moved: boolean } | null} */ (null);

const $ = (/** @type {string} */ id) => /** @type {any} */ (document.getElementById(id));
const clampR = (/** @type {number} */ r) => Math.max(0, Math.min(grid.stops.length - 1, r));
const clampC = (/** @type {number} */ c) => Math.max(0, Math.min(grid.cols.length - 1, c));
const esc = (/** @type {string} */ s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const snapshot = () => JSON.stringify([grid.stops, grid.cols, grid.tripRow, grid.labelRow, grid.vehicleRow]);

/** Index of the selected column (for the footnote preview and, in Plan 3, the map). */
export function selectedColumn() {
  return inDC ? dcCol : ancC;
}

/**
 * Show a period × direction.
 * @param {{ stops: any[], cols: any[], tripRow?: boolean, labelRow?: boolean, vehicleRow?: boolean }} data
 * @param {{ readOnly?: boolean }} [opts]
 */
export function loadGrid(data, { readOnly = false } = {}) {
  grid.stops = JSON.parse(JSON.stringify(data.stops));
  grid.cols = withBlocks(JSON.parse(JSON.stringify(data.cols)));
  for (const col of grid.cols) for (const c of col.cells ?? []) normalizeCell(c);
  stripEndMarks(grid.cols); // before the baseline: tidying an old file is not a change of the user's (no column is being worked in yet)
  grid.tripRow = !!(/** @type {any} */ (data).tripRow);
  grid.labelRow = !!(/** @type {any} */ (data).labelRow);
  grid.vehicleRow = !!(/** @type {any} */ (data).vehicleRow);
  inLB = false;
  normalizeDests(grid); // a start and one change slot per stop for every column
  destUndo = ''; inDest = false;
  inTN = false; tnEdit = false; tnBuf = '';
  // Every column on screen has its stable ID, so saving twice writes the same text.
  for (const col of grid.cols) if (!col.uid) col.uid = crypto.randomUUID();
  grid.readOnly = readOnly;
  grid.active = true;
  baseline = snapshot(); differs = false;
  ancR = 0; ancC = 0; endR = 0; endC = 0;
  editing = false; editBuf = ''; inDC = false; dcEdit = false; inStopCol = false;
  ixMode = false; ixSource = null; inStopEdit = false;
  closeFnEditor(); // its target position belongs to the grid that was shown before
  $('tbl-wrap').style.display = 'block';
  render();
}

/** Finish a half-typed time, day code or stop name, so it counts as a change. */
export function commitPending() {
  if (!grid.active || grid.readOnly) return;
  if (editing) commitEdit();
  if (dcEdit) commitDayCode();
  if (tnEdit) commitTripNo();
  if (inStopEdit) commitStopEdit();
}

/**
 * A change follows its stop when two calls turn into one or one into two (point 8): after an edit it is on the row of the stop's call (the later of
 * two times at the same stop, the time that is left when one is cleared). Virtual block columns are copies and follow the real column (syncBlocks).
 * @param {any[]} [cols]
 */
function healDests(cols = grid.cols) {
  if (grid.readOnly) return;
  for (const col of cols) if (col && !col.of && Array.isArray(col.dests)) moveDestsToCalls(grid, col);
}

/** A copy of the grid's data, for storing in the route state. */
export function gridData() {
  const cols = withoutBlocks(JSON.parse(JSON.stringify(grid.cols)));
  stripEndMarks(cols); // what is saved is finished: no a or p on a trip's first or last time
  const stops = JSON.parse(JSON.stringify(grid.stops));
  for (const col of cols) if (Array.isArray(col.dests)) moveDestsToCalls({ stops }, col); // whatever the screen shows, the file gets it on the stop's row
  return { stops, cols, tripRow: grid.tripRow, labelRow: grid.labelRow, vehicleRow: grid.vehicleRow };
}

/** The grid now matches what is saved: so the screen shows what was written, without the a or p on a trip's ends (point 4). */
export function markGridClean() {
  const tidied = stripEndMarks(grid.cols).length > 0; // the file never has them (gridData); a letter left on the screen while the marker was in the column goes now
  baseline = snapshot(); differs = false;
  if (tidied && grid.active) render();
}

export function clearGrid() {
  grid.active = false;
  grid.tripRow = false;
  grid.stops = [];
  grid.cols = [];
  $('tbl-wrap').style.display = 'none';
  $('tbl').innerHTML = '';
  tdAt = []; drawn = null; pendingCols.clear();
  hideCtx();
  closeFnEditor();
  updateFnPreview(null);
  reportTripFacts(); // no grid, no facts: the status bar must not keep the old line's stops and minutes
}

// ─── Helpers ────────────────────────────────────────────────────────────────
function rect() {
  return { r1: Math.min(ancR, endR), r2: Math.max(ancR, endR), c1: Math.min(ancC, endC), c2: Math.max(ancC, endC) };
}
/** @param {number} r @param {number} c */
function inRect(r, c) {
  const { r1, r2, c1, c2 } = rect();
  return r >= r1 && r <= r2 && c >= c1 && c <= c2;
}
/** @param {string} time @param {number} off */
const toMins = (time, off) => (off || 0) * 1440 + parseInt(time.slice(0, 2), 10) * 60 + parseInt(time.slice(2, 4), 10);

/**
 * The day offset of a time typed or pasted over another: the old time's, as long as the new one still follows the time above it by
 * less than a day. Typed over a trip that ran past midnight, a daytime would otherwise keep "+1" and make a trip of more than 24 hours
 * (review 12). No time above: the old offset stays.
 * @param {any} col @param {number} r @param {string} time @param {number} kept the old cell's offset @returns {number}
 */
function offsetFor(col, r, time, kept) {
  let above = -1;
  for (let i = r - 1; i >= 0; i--) { const c = col.cells[i]; if (c && c.time && c.time !== '|') { above = toMins(c.time, c.dayOffset); break; } }
  let off = kept || 0;
  if (above < 0) return off;
  while (off > 0 && toMins(time, off) - above >= 1440) off--;
  return off;
}
/** A time earlier than the stop above it in the same column. @param {number} r @param {number} c */
function isDecreasing(r, c) {
  const cell = grid.cols[c].cells[r];
  if (!cell || !cell.time || cell.time === '|') return false;
  const cur = toMins(cell.time, cell.dayOffset);
  for (let i = r - 1; i >= 0; i--) {
    const p = grid.cols[c].cells[i];
    if (p && p.time && p.time !== '|') return cur < toMins(p.time, p.dayOffset);
  }
  return false;
}
/**
 * A new time (typed or pasted) keeps the cell's note, dates, request stop and booking: typing never adds or removes
 * them (booking spec 2026-10-22). @param {any} prev @param {any} p
 */
function keepMarks(prev, p) {
  if (prev.note) p.note = prev.note;
  if (prev.dates?.length) p.dates = prev.dates;
  if (prev.req) p.req = true;
  if (prev.booking) p.booking = prev.booking;
}

/**
 * A band column's cell: the minutes past the hour; a collapsed band says "every N min" on its first time.
 * @param {any} col @param {number} ri @param {string} [letter] the first trip's note letter
 */
function bandHTML(col, ri, letter = '') {
  const cell = col.cells[ri];
  if (!cell?.time) return '';
  if (cell.time === '|') return '<span class="g-t">|</span><span class="g-m"></span>';
  if (col.every) return col.cells.findIndex((/** @type {any} */ c) => c?.time && c.time !== '|') === ri ? `<span class="g-band-every">${esc(t('bandEvery', col.every))}</span>` : '';
  // The minutes past the hour, with the first trip's marks (a/p, x, note letter; user 2026-10-24)
  return cellHTML({ ...cell, time: cell.time.slice(2), dayOffset: 0 }, false, '', letter);
}

/** The faint frame round a block: parent, band and end (power tools spec 2026-10-24). @param {HTMLElement} td @param {number} ci */
function blockFrame(td, ci) {
  const col = grid.cols[ci];
  if (!col?.block && !col?.virt) return;
  td.classList.add('g-blk');
  if (col.block) td.classList.add('g-blk-l');
  if (col.virt === 'end') td.classList.add('g-blk-r');
  if (col.virt) td.classList.add('g-locked');
}

/** @param {any} cell @param {boolean} isEdit @param {string} buf @param {string} [letter] */
function cellHTML(cell, isEdit, buf, letter = '') {
  // The time in its own fixed slot and its marks (a/p/x, day offset) in a slot to the right, so every time
  // in a column starts at the same place (user 2026-10-17, as in Reggi)
  const slots = (/** @type {string} */ time, /** @type {string} */ marks) => `<span class="g-t">${time}</span><span class="g-m">${marks}</span>`;
  if (isEdit) return slots(esc(buf) + '▌', '');
  if (!cell || !cell.time) return '';
  if (cell.time === '|') return slots('|', '');
  let m = '';
  if (cell.suffix) m += `<span class="g-sfx-${cell.suffix}">${cell.suffix}</span>`;
  // x: a request stop or a booking on this time (not the trip's or the line's booking)
  if (cell.req || cell.booking) m += '<span class="g-sfx-x">x</span>';
  // The note letter, in place of the old triangle (booking spec 2026-10-22)
  if (letter) m += `<span class="g-fn-l">${letter}</span>`;
  return slots(esc(cell.time), m);
}
/** @param {number} r @param {number} c */
const hasTime = (r, c) => { const cell = grid.cols[c].cells[r]; return !!(cell && cell.time && cell.time !== '|'); };
/** @param {number} r @param {number} c */
function ixTarget(r, c) {
  if (c < 0 || c >= grid.cols.length || r < 0 || r >= grid.stops.length) return null;
  const cell = grid.cols[c].cells[r];
  if (!cell || !cell.interchange) return null;
  const { targetC, targetR } = cell.interchange;
  if (targetR < 0 || targetR >= grid.stops.length || targetC < 0 || targetC >= grid.cols.length) return null;
  return { r: targetR, c: targetC, type: cell.interchange.type };
}
/**
 * Every cell an interchange points to, with the first one's type: found once per render. Asking
 * ixSources for each cell searched the whole table per cell (rows × columns squared), the main
 * slowness of big timetables (user 2026-10-19).
 * @returns {Map<string, string>} "r,c" → type
 */
function ixTargets() {
  /** @type {Map<string, string>} */
  const out = new Map();
  for (let sc = 0; sc < grid.cols.length; sc++) for (let sr = 0; sr < grid.stops.length; sr++) {
    const ix = grid.cols[sc].cells?.[sr]?.interchange;
    const key = ix ? `${ix.targetR},${ix.targetC}` : '';
    if (ix && !out.has(key)) out.set(key, ix.type);
  }
  return out;
}
/** The jog's redraw, waiting for the jog to rest. @type {any} */
let jogTimer = null;
/** How long the jog rests before the full redraw (ms). */
const JOG_REST = 400;

/**
 * While the jog turns, only the moved cells change (user 2026-10-19): a full redraw of a big timetable
 * takes most of a second. Everything else (the marks, the strip, the map, the check) follows once the
 * jog rests, as after typing a time.
 * @param {number} r0 @param {number} r1 @param {number} c0 @param {number} c1
 */
/**
 * a and p only on the stops in between (user 2026-10-27): a trip's first and last time lose theirs, however they became
 * the ends (a deleted first time, a paste, a file from before). Run before every drawing and when a table opens.
 */
function clearEndMarks() {
  stripEndMarks(grid.cols, workingColumns());
}

/**
 * The rule, applied to columns. The columns the selection is in are left alone: the trip is not finished while you work in it
 * (a deleted last time is about to be typed again, a trip is typed from the top: its time so far is "the last one", review 9).
 * Applied when the selection leaves, when a table opens and to what is saved (gridData).
 * @param {any[]} cols @param {Set<number>} [keep] indexes of the columns being worked in
 * @returns {number[]} the columns that lost an a or p
 */
function stripEndMarks(cols, keep) {
  /** @type {number[]} */
  const changed = [];
  cols.forEach((col, ci) => {
    if (col.virt || keep?.has(ci)) return;
    const cells = col.cells ?? [];
    const timed = cells.map((/** @type {any} */ c, /** @type {number} */ i) => (c?.time && c.time !== '|' ? i : -1)).filter((/** @type {number} */ i) => i >= 0);
    let any = false;
    for (const i of [timed[0], timed[timed.length - 1]]) if (i != null && cells[i].suffix) { cells[i].suffix = ''; any = true; }
    if (any) changed.push(ci);
  });
  return changed;
}

/**
 * A time that was just confirmed loses its a or p when it is the trip's first or last time at that moment (user 2026-12-24, point 4):
 * decided when the time is confirmed (Enter, an arrow, a click elsewhere, a paste), not when the column is left. Only that time is looked
 * at, never the rest of the column: deleting the last time must not take the p of the one above it (review 9).
 * @param {number} ci @param {number} ri @returns {boolean} whether a letter went
 */
function stripConfirmedEnd(ci, ri) {
  const col = grid.cols[ci];
  const cell = col?.cells?.[ri];
  if (!col || col.virt || !cell?.suffix || !cell.time || cell.time === '|') return false;
  const timed = col.cells.map((/** @type {any} */ c, /** @type {number} */ i) => (c?.time && c.time !== '|' ? i : -1)).filter((/** @type {number} */ i) => i >= 0);
  if (ri !== timed[0] && ri !== timed[timed.length - 1]) return false;
  cell.suffix = '';
  return true;
}

/** The columns of the times selected now, while plain times are selected (a day code, a stop name or a tool: none). @returns {Set<number> | undefined} */
function workingColumns() {
  if (!timeMode()) return undefined;
  const { c1, c2 } = rect();
  /** @type {Set<number>} */
  const out = new Set();
  for (let c = c1; c <= c2; c++) out.add(c);
  return out;
}

/**
 * Virtual intervals (power tools spec 2026-10-24): each block's band and end columns are rebuilt from their parent before
 * every drawing, so an edit to the parent shows in the whole block, and a deleted parent takes its block along.
 */
function syncBlocks() {
  if (!grid.cols.some((c) => c.block || c.virt)) return;
  grid.cols = withBlocks(withoutBlocks(grid.cols));
}
// ─── Virtual intervals: the drag (power tools spec 2026-10-24) ─────────────
/** The drag in progress: the parent (by uid), where it started, the column width, the steps now. */
let ivDrag = /** @type {{ uid: string, base: number, x0: number, w: number, steps: number, moved: boolean, orig: any } | null} */ (null);
/** The first row with a time in a column. @param {any} col */
const topRow = (col) => col.cells.findIndex((/** @type {any} */ c) => c?.time && c.time !== '|');
/** The index of a column's parent (itself when it is real). @param {number} ci */
const parentIndex = (ci) => { const c = grid.cols[ci]; return c?.virt ? grid.cols.findIndex((x) => x.uid === c.of) : ci; };

/** A press on a time with the tool on: the drag starts here (and the cell is selected, for Unpack). @param {MouseEvent} e @param {number} ri @param {number} ci */
function startIntervalDrag(e, ri, ci) {
  commitEdit(); commitDayCode(); // a half-typed time lands where it was typed
  ancR = ri; ancC = ci; endR = ri; endC = ci;
  const pi = parentIndex(ci);
  const parent = grid.cols[pi];
  if (!parent) return;
  if (!parent.block && !canBeBlock(grid.cols, pi)) { showMessage(t('ivNoIx')); render(); return; }
  const w = /** @type {HTMLElement} */ (e.currentTarget)?.getBoundingClientRect?.().width || DRAG_STEP_PX;
  // A collapsed band (under 10 min) stands for the steps past the band, not its two drawn columns
  const base = parent.block && parent.block.every < 10 && ci !== pi ? DRAG_INTERVALS.length + 2 : ci - pi;
  ivDrag = { uid: parent.uid, base, x0: e.clientX, w, steps: base, moved: false, orig: parent.block ? { ...parent.block } : null };
  render();
}

/**
 * Where letting go does something else than a band: at step 1 (the dialog) a hint by the parent, one step past the band
 * ("how often?") a hint by the end column. @param {string | null} uid @param {string} key the hint's text
 */
function dropHint(uid, key) {
  document.querySelector('.iv-drop-hint')?.remove();
  if (!uid) return;
  const pi = grid.cols.findIndex((c) => c.uid === uid);
  const end = grid.cols.findIndex((c) => c.virt === 'end' && c.of === uid);
  const ci = key === 'ivMoreHint' && end >= 0 ? end : pi;
  const at = document.querySelector(`.g-dc-cell[data-ci="${ci}"]`)?.getBoundingClientRect();
  const hint = document.createElement('div');
  hint.className = 'iv-drop-hint';
  hint.textContent = t(key);
  hint.style.left = `${(at?.right ?? 200) + 6}px`;
  hint.style.top = `${(at?.top ?? 120)}px`;
  document.body.appendChild(hint);
}

/** Put the drag's steps on the parent: a band, or no block. @param {number} steps */
function dragTo(steps) {
  const d = ivDrag;
  const parent = d && grid.cols.find((c) => c.uid === d.uid);
  if (!d || !parent) return;
  d.steps = steps;
  const res = dragResult(steps);
  dropHint(res.kind === 'dialog' || res.kind === 'ask' ? parent.uid : null, res.kind === 'ask' ? 'ivMoreHint' : 'ivDropHint');
  if (res.kind === 'band') parent.block = { every: res.every, span: snapSpan(res.every, d.orig?.span ?? parent.block?.span ?? MIN_SPAN) };
  else if (res.kind === 'none' || res.kind === 'dialog') delete parent.block;
  // Past the band: the band stays at its most (every 10 min) while the hint says what letting go does
  else if (res.kind === 'ask' && !(parent.block && parent.block.every <= DRAG_INTERVALS[DRAG_INTERVALS.length - 1])) { const every = DRAG_INTERVALS[DRAG_INTERVALS.length - 1]; parent.block = { every, span: snapSpan(every, d.orig?.span ?? MIN_SPAN) }; }
  render();
}

/** @param {MouseEvent} e */
function moveIntervalDrag(e) {
  if (!ivDrag) return;
  // The drag stops one step past six band columns: that step means "more often" (user 2026-10-24)
  const steps = Math.min(DRAG_INTERVALS.length + 2, Math.max(0, ivDrag.base + Math.round((e.clientX - ivDrag.x0) / ivDrag.w)));
  if (steps !== ivDrag.steps) { ivDrag.moved = true; dragTo(steps); }
}

/** Letting go: a band stays; step 1 opens the dialog, past the band "how often?". */
function endIntervalDrag() {
  const d = ivDrag;
  if (!d) return;
  ivDrag = null;
  dropHint(null, '');
  const pi = grid.cols.findIndex((c) => c.uid === d.uid);
  const parent = grid.cols[pi];
  render();
  if (!d.moved || !parent) return;
  const res = dragResult(d.steps);
  const at = document.querySelector(`.g-dc-cell[data-ci="${pi}"]`)?.getBoundingClientRect();
  const x = (at?.left ?? 200) + 40, y = (at?.bottom ?? 120) + 4;
  // Cancel gives back the block the drag started from
  const restore = () => { if (d.orig) parent.block = d.orig; else delete parent.block; render(); };
  if (res.kind === 'dialog') {
    openBlockDialog({ first: firstDeparture(parent) ?? 0, every: d.orig?.every, span: d.orig?.span, x, y, onApply: (b) => { parent.block = b; render(); }, onCancel: restore });
  } else if (res.kind === 'ask') {
    openHowOften({ x, y, onPick: (every) => { parent.block = { every, span: snapSpan(every, d.orig?.span ?? parent.block?.span ?? MIN_SPAN) }; render(); }, onCancel: restore });
  }
}

/** Each end jog's turn, by its block's parent: kept when the table is redrawn. @type {Map<string, { value: number }>} */
const endJogAngles = new Map();
/** @param {string} uid */
const endJogAngle = (uid) => { if (!endJogAngles.has(uid)) endJogAngles.set(uid, { value: 0 }); return /** @type {{ value: number }} */ (endJogAngles.get(uid)); };

/** The end column's jog: each notch moves the last departure by the interval (2 h to 23 h 59 min). @param {any} end */
function endJog(end) {
  const dial = jogDial({
    size: 18, detents: true, pxPerNotch: 9, downward: true, angleRef: endJogAngle(end.of),
    onNudge: (/** @type {1 | -1} */ dir) => {
      const parent = grid.cols.find((c) => c.uid === end.of);
      if (!parent?.block) return;
      const span = parent.block.span + dir * parent.block.every;
      if (span < minSpan(parent.block.every) || span > MAX_SPAN) return;
      parent.block = { ...parent.block, span };
      // Only the end column changes while the dial turns (it stays under the mouse); the full redraw waits for rest
      syncBlocks();
      const ci = grid.cols.findIndex((c) => c.virt === 'end' && c.of === parent.uid);
      if (ci >= 0) patchTimes(0, grid.stops.length - 1, ci, ci);
    },
  });
  dial.addEventListener('keydown', (e) => e.stopPropagation()); // its arrows are not the grid's
  return dial;
}

/** Unpack the selected block into real columns (asks first: there is no undo). */
function unpackBlock() {
  if (grid.readOnly) return;
  const pi = parentIndex(ancC);
  const parent = grid.cols[pi];
  if (!parent?.block) { showMessage(t('ivNoBlock')); return; }
  const used = new Set(grid.cols.filter((c) => !c.virt).map((c) => c.uid));
  const trips = blockTrips(parent).map((trip) => ({ ...trip, uid: freeUid(trip.uid, used) }));
  if (!confirm(t('ivUnpackConfirm', trips.length + 1))) return;
  delete parent.block;
  grid.cols = withoutBlocks(grid.cols);
  ancC = endC = grid.cols.indexOf(parent); // the band and end columns are gone: the selection goes to the trip itself (review 44)
  insertColumnsAfter(grid.cols.indexOf(parent), trips);
}

/**
 * The maximum wait time of a guaranteed interchange, in whole minutes 0–60 (Antu: at most an hour; 0 is allowed but warned
 * about); null when cancelled or not a number. @param {number} now
 */
function askMaxWait(now) {
  const answer = prompt(t('ixWaitPrompt'), String(now));
  if (answer === null) return null;
  if (!answer.trim()) return null;
  const m = Math.round(Number(answer.trim()));
  return m >= 0 && m <= 60 ? m : null;
}

/** A parent, band or end column: no interchanges this round (power tools spec). @param {number} ci */
const inBlock = (ci) => !!grid.cols[ci]?.block || !!grid.cols[ci]?.virt;
/** The working-copy index of a stored column (the problems count stored columns). @param {number} n */
export function viewColumn(n) {
  let seen = -1;
  for (let ci = 0; ci < grid.cols.length; ci++) if (!grid.cols[ci].virt && ++seen === n) return ci;
  return n;
}
/** A band or end column: drawn from its parent, never edited itself. @param {number} ci */
const locked = (ci) => !!grid.cols[ci]?.virt;

/** The note letters of the table drawn last ('ci:ri' → letter). @type {Map<string, string>} */
let letters = new Map();

/** The redraw once the jog rests — not while a dial is still held, which the redraw would take from under the mouse. */
function restRender() {
  if (document.body.classList.contains('scrubbing')) { jogTimer = setTimeout(restRender, JOG_REST); return; }
  jogTimer = null;
  render();
}

/** The cells the last jog step moved. @type {{ r0: number, r1: number, c0: number, c1: number } | null} */
let lastMoved = null;

/** A short flash on the times the last step moved, so a + or − is seen. @param {string} cls */
function flashMoved(cls) {
  if (!lastMoved) return;
  const { r0, r1, c0, c1 } = lastMoved;
  lastMoved = null;
  for (let c = c0; c <= c1; c++) for (let r = r0; r <= r1; r++) {
    const td = /** @type {HTMLElement | null} */ (document.querySelector(`#tbl td[data-r="${r}"][data-c="${c}"]`));
    const cell = grid.cols[c]?.cells[r];
    if (!td || !cell?.time || cell.time === '|') continue;
    td.classList.remove('g-flash-up', 'g-flash-down');
    void td.offsetWidth; // restart the animation
    td.classList.add(cls);
    td.addEventListener('animationend', () => td.classList.remove(cls), { once: true });
  }
}

/**
 * Every time on a later day than the day code is marked from the cell's right edge, one step per day (user 2026-10-30;
 * it replaces the divider line: a line between two cells read as a setting on one cell). Cells drawn empty (a collapsed
 * band, a block being dragged) get no mark. Set while the cell is painted (backlog 66: no search per column).
 * @param {HTMLElement} td @param {any} cell
 */
function dayMark(td, cell) {
  const d = cell?.time && cell.time !== '|' && td.textContent?.trim() ? cell.dayOffset || 0 : 0;
  td.classList.toggle('g-day', d > 0);
  if (d > 0) td.style.setProperty('--d', String(Math.min(d, 6))); // up to +6 (Hurtigruten, user 2026-10-30)
  else if (td.style.getPropertyValue('--d')) {
    td.style.removeProperty('--d');
    if (!td.getAttribute('style')) td.removeAttribute('style');
  }
}

/**
 * The interchanges as thin dashed chains over the timetable, from the empty space after the source's time to the empty
 * space before the target's (user 2026-10-30). @param {HTMLTableElement} tbl
 */
function drawChains(tbl) {
  const wrap = $('tbl-wrap');
  wrap.querySelector('#ix-chains')?.remove();
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.id = 'ix-chains';
  svg.setAttribute('width', String(tbl.offsetWidth));
  svg.setAttribute('height', String(tbl.offsetHeight));
  const parts = [];
  for (let c = 0; c < grid.cols.length; c++) for (let r = 0; r < grid.stops.length; r++) {
    const target = grid.cols[c].cells[r]?.interchange ? ixTarget(r, c) : null;
    if (!target) continue;
    // Offsets within the table (not screen rectangles): right at any zoom
    const from = /** @type {HTMLElement | null} */ (tbl.querySelector(`td[data-r="${r}"][data-c="${c}"]`));
    const to = /** @type {HTMLElement | null} */ (tbl.querySelector(`td[data-r="${target.r}"][data-c="${target.c}"]`));
    if (!from || !to) continue;
    const x1 = from.offsetLeft + from.offsetWidth - 3, y1 = from.offsetTop + from.offsetHeight / 2;
    const x2 = to.offsetLeft + 3, y2 = to.offsetTop + to.offsetHeight / 2;
    parts.push(`<line class="ix-chain ix-chain-${target.type === 'guaranteed' ? 'g' : 's'}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"></line>`);
  }
  svg.innerHTML = parts.join('');
  svg.style.left = `${tbl.offsetLeft}px`;
  svg.style.top = `${tbl.offsetTop}px`;
  wrap.appendChild(svg);
}

/** Repaint the time cells of a rectangle in place (and the row after: its "earlier than above" mark), then redraw whole once the jog rests. @param {number} r0 @param {number} r1 @param {number} c0 @param {number} c1 */
function patchTimes(r0, r1, c0, c1) {
  const linked = linkedNow();
  for (let c = c0; c <= c1; c++) {
    if (!grid.cols[c]) continue;
    // the row after too: its "earlier than above" mark
    for (let r = r0; r <= r1 + 1 && r < grid.stops.length; r++) { const td = tdAt[r]?.[c]; if (td) paintTimeCell(td, r, c, linked); }
  }
  clearTimeout(jogTimer);
  jogTimer = setTimeout(restRender, JOG_REST);
}

/**
 * The stop name cell flashes when its stop was set from somewhere else (the search window, the map): a click in one
 * place changed another (stop picking 2, 2.5). @param {number} ri
 */
export function flashStopCell(ri) {
  const td = /** @type {HTMLElement | null} */ (document.querySelector(`#tbl .g-td-name[data-ri="${ri}"]`));
  if (!td) return;
  td.classList.remove('g-flash-pick');
  void td.offsetWidth; // restart the animation
  td.classList.add('g-flash-pick');
  td.addEventListener('animationend', () => td.classList.remove('g-flash-pick'), { once: true });
}

/** @type {Map<string, string>} the targets for the render running now */
let targetsNow = new Map();

/** @param {number} r @param {number} c */
function ixSources(r, c) {
  const out = [];
  for (let sc = 0; sc < grid.cols.length; sc++) for (let sr = 0; sr < grid.stops.length; sr++) {
    const cell = grid.cols[sc].cells?.[sr];
    if (cell && cell.interchange && cell.interchange.targetR === r && cell.interchange.targetC === c) out.push({ r: sr, c: sc, type: cell.interchange.type });
  }
  return out;
}

// ─── Stop names ─────────────────────────────────────────────────────────────
/** @param {number} ri @param {string | null} [initVal] */
function enterStopEdit(ri, initVal = null) {
  if (grid.readOnly || ri < 0 || ri >= grid.stops.length || grid.stops[ri].isDwellArr) return;
  const preselect = initVal == null;
  stopPrevName = grid.stops[ri].name;
  inStopEdit = true; inStopCol = false; stopEditRow = ri;
  // The edited row becomes the selected row, so what is typed after the name goes into this row.
  inDC = false; ancR = ri; endR = ri;
  stopBuf = preselect ? grid.stops[ri].name : initVal;
  render();
  const input = /** @type {HTMLInputElement | null} */ (document.querySelector('.g-stop-input'));
  if (input) {
    input.value = stopBuf;
    input.focus();
    if (preselect) input.select(); else input.setSelectionRange(stopBuf.length, stopBuf.length);
  }
}
function commitStopEdit() {
  if (!inStopEdit) return;
  inStopEdit = false;
  // The stop ID is kept: correcting a name must not unlink the stop.
  grid.stops[stopEditRow].name = stopBuf.trim() || stopPrevName;
  inStopCol = true;
  render();
}
function cancelStopEdit() {
  if (!inStopEdit) return;
  inStopEdit = false;
  grid.stops[stopEditRow].name = stopPrevName;
  inStopCol = true;
  render();
}

// ─── Stop marks (NSR status, spec §7.2) ─────────────────────────────────────
const MARK_CLASSES = ['stop-unlinked', 'stop-broken', 'n2-quay-notseen', 'n2-quay-unknown'];

/** @param {HTMLElement} td @param {any} stop */
function applyStopMark(td, stop) {
  td.classList.remove(...MARK_CLASSES);
  td.removeAttribute('title');
  if (stop.isDwellArr) return;
  const mark = stopMark(stop);
  if (mark.cls) td.classList.add(mark.cls);
  td.title = mark.title;
}

/**
 * A stop's name, and its platform code (the Quay's public code from NSR, e.g. "B") when it has one, so two
 * platforms of the same stop are told apart at a glance (customer request 2026-10-19).
 * @param {HTMLElement} td @param {any} stop
 */
function fillStopName(td, stop) {
  td.textContent = stop.name;
  const info = stop.stopId == null ? null : quayInfo.get(String(stop.stopId));
  const code = info?.publicCode?.trim() ?? '';
  if (code) {
    const chip = document.createElement('span');
    chip.className = 'g-plat';
    chip.textContent = code;
    chip.title = t('platformCode', code);
    td.appendChild(chip);
  }
  // The private code (a view setting, user 2026-10-19): a grey chip in inverted colours, unlike the public code
  const priv = app.settings?.showPrivateCode ? info?.privateCode?.trim() ?? '' : '';
  if (priv) {
    const chip = document.createElement('span');
    chip.className = 'g-priv';
    chip.textContent = priv;
    chip.title = t('privateCodeTitle', priv);
    td.appendChild(chip);
  }
}

/** New NSR results: update the marks and platform codes in place, so nothing is rebuilt under the cursor. */
function updateStopMarks() {
  if (!grid.active) return;
  document.querySelectorAll('#tbl .g-td-name[data-ri]').forEach((td) => {
    const stop = grid.stops[Number(/** @type {HTMLElement} */ (td).dataset.ri)];
    if (!stop) return;
    applyStopMark(/** @type {HTMLElement} */ (td), stop);
    fillStopName(/** @type {HTMLElement} */ (td), stop);
  });
}

/** Select a row, keeping the column (the speed profile's dots and legs). @param {number} ri */
export function selectRow(ri) {
  if (!grid.active || !grid.stops[ri]) return;
  commitPending(); // a half-typed time lands in its own cell, not in the row selected now (review 8)
  inDC = false; inStopEdit = false; inLB = false;
  ancR = ri; endR = ri; endC = ancC;
  render();
}

/** Select a time cell (the problems marker goes there). @param {number} ri @param {number} ci */
export function selectCell(ri, ci) {
  if (!grid.active || !grid.stops[ri] || !grid.cols[ci]) return;
  commitPending();
  inStopCol = false; inTN = false; inDest = false; inLB = false; inDC = false; inStopEdit = false;
  ancR = ri; endR = ri; ancC = ci; endC = ci;
  render();
}

/** Select a column's day code (the problems marker goes there). @param {number} ci */
export function selectDayCode(ci) {
  if (!grid.active || !grid.cols[ci]) return;
  commitPending();
  inStopCol = false; inTN = false; inDest = false; inLB = false; inDC = true; dcEdit = false; dcCol = ci;
  render();
}

/** Select a stop's name cell. @param {number} ri */
export function selectStopCell(ri) {
  if (!grid.active || !grid.stops[ri]) return;
  commitPending();
  inDC = false; inTN = false; inDest = false; inLB = false; inStopCol = true; ancR = ri; endR = ri;
  render();
}

/** Select a destination cell, opening the destination columns when they are closed. @param {number} r @param {number} c */
export function selectDestCell(r, c) {
  if (!grid.active || !grid.cols[c]) return;
  commitPending();
  if (!destColumnsOpen()) toggleDestColumns();
  inDC = false; inTN = false; inStopCol = false; inLB = false; inDest = true; destR = r; destC = c; destR2 = r; destC2 = c;
  render();
}

/** The selected row in any column (the stop card follows it), or null. */
export function selectedRowIndex() {
  return grid.active && !inDC && grid.stops[ancR] ? ancR : null;
}

/** The selected stop row (the stop-name column), or null (stop picking spec §1). */
export function selectedStopRow() {
  return grid.active && inStopCol && !inStopEdit && grid.stops[ancR] ? ancR : null;
}

/** The rows a stop is set on: a dwell stop is two rows (arrival, departure) and stays one stop. @param {number} ri */
function stopRows(ri) {
  const at = grid.stops[ri]?.isDwellArr ? ri + 1 : ri;
  const stop = grid.stops[at];
  if (!stop) return [];
  return grid.stops[at - 1]?.isDwellArr ? [grid.stops[at - 1], stop] : [stop];
}

/** @type {((info: import('../services/nsr.js').QuayInfo) => void)[]} */
const stopInfoListeners = [];

/** Called when a stop put into a row turns out to have NSR facts (its mode sets a new line's mode). @param {(info: import('../services/nsr.js').QuayInfo) => void} fn */
export function onStopInfo(fn) {
  addOnce(stopInfoListeners, fn);
}

/**
 * Put a Quay into a row (stop picking spec §3: only on Bruk). An empty name is filled from NSR.
 * @param {number} ri
 * @param {{ quayId: string, name?: string, info?: import('../services/nsr.js').QuayInfo | null }} pick
 *   info: what NSR said (null: it does not know the Quay); undefined: not asked yet
 */
export function setStopOnRow(ri, pick) {
  // Only the row asked for changes (backlog 150): two rows with the same stop are linked for the arrival/departure
  // behaviour only, never for choosing the stop. If the two no longer match, they stop being one waiting stop.
  const row = grid.stops[ri];
  const rows = row ? [row] : [];
  if (!rows.length || grid.readOnly) return;
  const arrAt = row.isDwellArr ? ri : grid.stops[ri - 1]?.isDwellArr ? ri - 1 : -1;
  if (pick.info) quayInfo.set(pick.quayId, pick.info);
  else if (pick.info === null) quayInfo.set(pick.quayId, null);
  for (const r of rows) {
    r.stopId = pick.quayId;
    if (pick.name) r.name = pick.name;
  }
  if (arrAt >= 0 && grid.stops[arrAt].stopId !== grid.stops[arrAt + 1]?.stopId) grid.stops[arrAt].isDwellArr = false;
  if (pick.info) for (const fn of stopInfoListeners) fn(pick.info);
  render();
  if (pick.info !== undefined) return;
  const stop = rows[rows.length - 1];
  loadQuays([pick.quayId]).then(() => {
    const info = quayInfo.get(pick.quayId);
    if (info) for (const fn of stopInfoListeners) fn(info);
    if (!info || stop.name.trim() || !grid.stops.includes(stop)) return;
    if (inStopEdit) { updateStopMarks(); return; } // a name is being typed: never rebuild under it
    for (const r of rows) r.name = info.stopPlaceName;
    render();
  });
}

/** Remove the stop from a row; the name stays as a plain label. @param {number} ri */
export function clearStopOnRow(ri) {
  const rows = stopRows(ri);
  if (!rows.length || grid.readOnly) return;
  for (const r of rows) r.stopId = null;
  if (rows.length === 2) rows[0].isDwellArr = false; // no longer one stop
  render();
}

/** Give the keyboard back to the grid (Esc in the map pane). */
export function focusGrid() {
  const el = /** @type {HTMLElement | null} */ (document.activeElement);
  if (el && el !== document.body) el.blur();
}

/** @type {((text: string, ri: number, select?: boolean) => void) | null} */
let stopTypeHandler = null;
/**
 * Typing in a selected stop cell goes to the stop search (stop picking 2). Enter / F2 open it with the stop's name,
 * selected (user 2026-10-30: a stop's name is never free text).
 * @param {((text: string, ri: number, select?: boolean) => void) | null} fn
 */
export function setStopTypeHandler(fn) {
  stopTypeHandler = fn;
}

/** Enter / F2 on a stop: the search for that row, with its name; the old text editor only without a stop search. @param {number} ri */
function editStop(ri) {
  if (stopTypeHandler) { if (grid.stops[ri] && !grid.stops[ri].isDwellArr) stopTypeHandler(grid.stops[ri].name ?? '', ri, true); }
  else enterStopEdit(ri);
}

// ─── Interchanges ───────────────────────────────────────────────────────────
/** @param {number} r @param {number} c @param {string} type */
function enterIx(r, c, type) {
  ixMode = true;
  ixSource = { r, c, type };
  $('grid-status').textContent = t('ixPick', type);
  $('grid-status').classList.add('on');
  render();
}
function exitIx() {
  ixMode = false;
  ixSource = null;
  $('grid-status').textContent = '';
  $('grid-status').classList.remove('on');
  render();
}
/** @param {number} tr @param {number} tc */
function completeIx(tr, tc) {
  const { r, c, type } = /** @type {{ r: number, c: number, type: string }} */ (ixSource);
  if (inBlock(c) || inBlock(tc)) { exitIx(); showMessage(t('ivNoIx')); return; } // not with a block (this round)
  if (r !== tr || c !== tc) {
    const cell = grid.cols[c].cells[r];
    if (cell) {
      cell.interchange = { targetC: tc, targetR: tr, type };
      // A guarantee needs how long the trip waits (user 2026-10-24): asked at once
      if (type === 'guaranteed') { const w = askMaxWait(5); if (w !== null) cell.interchange.maxWait = w; }
    }
  }
  exitIx();
}

/** The status strip's context → info: the trip column under the cursor says how many stops it serves and how long it takes. */
function reportTripFacts() {
  let text = '';
  if (grid.active && !inStopCol && !inStopEdit && !inTN && !inDest && !inLB) {
    const ci = inDC ? dcCol : ancC;
    const col = grid.cols[ci];
    const trip = col?.virt ? grid.cols[parentIndex(ci)] : col; // a block shows its first trip
    const facts = trip ? tripFacts(grid, trip) : null;
    if (facts) text = facts.minutes == null ? t('sbTripStops', facts.stops) : t('sbTripFacts', facts.stops, t('sbDuration', Math.floor(facts.minutes / 60), facts.minutes % 60));
  }
  setStatusInfo(text);
}

// ─── Render ─────────────────────────────────────────────────────────────────
export function render() {
  if (!grid.active) return;
  // A box that edits a cell or a trip is closed when rows or trips change under it: its Apply would land on another one (review 44)
  const shape = shapeKey();
  if (renderedShape !== null && shape !== renderedShape && document.querySelector('.float-box:not(.iv-box)')) closeFloatBox();
  renderedShape = shape;
  healDests();
  clearEndMarks();
  syncBlocks();
  notifySelection(`${inDC}|${ancR},${ancC}|${endR},${endC}`);
  reportTripFacts();
  const marks = noteMarks(grid);
  letters = marks.letters;
  if (!inDC) { inFN = false; dcSpanAt = -1; }
  const linked = linkedNow();
  const tbl = $('tbl');
  clearTimeout(jogTimer); jogTimer = null;
  targetsNow = ixTargets();
  tbl.innerHTML = '';
  krNow = priceColumn(grid.stops);
  tbl.classList.toggle('has-kr', !!krNow);
  tbl.classList.toggle('has-kr-wide', !!krNow?.wide);
  tdAt = [];
  pendingCols.clear();
  renderInsertRow(tbl);
  renderFootRow(tbl);
  renderDayCodeRow(tbl);
  if (grid.labelRow) renderLabelRow(tbl, 'label');
  if (grid.vehicleRow) renderLabelRow(tbl, 'vehicle');
  if (grid.tripRow) renderTripRow(tbl);
  grid.stops.forEach((stop, ri) => renderStopRow(tbl, stop, ri, linked));
  renderBottomRow(tbl);
  drawn = { shape: shapeKey(), mode: modeKey(), sel: selKey(), rect: rect(), ancR, ancC, linked, letters: lettersKey(letters), targets: targetsKey(targetsNow) };
  if (destColumnsOpen()) {
    addDestColumns(tbl);
    if (!destOpening) tbl.classList.add('dest-shown');
  } else tbl.classList.remove('dest-shown');
  layoutFrozen(tbl);
  drawChains(tbl);
  updateFnPreview(inDC ? { type: 'col', ri: 0, ci: dcCol } : inStopCol ? null : { type: 'cell', ri: ancR, ci: ancC }, marks);
  if (differs || snapshot() !== baseline) { differs = true; onChange(); }
  for (const fn of renderListeners) fn();
}

// ─── Drawing only what changed (backlog 66) ─────────────────────────────────
// A rebuilt table costs the browser a fresh layout of every cell: in a wide table most of a second per key, so typing
// a time (6 redraws) lagged. A changed cell costs a small relayout. Typing, moving and committing a time therefore
// repaint only their cells, with the same painter as the full drawing; anything else draws the whole table.

/** The time cells on screen, by row and column. @type {HTMLElement[][]} */
let tdAt = [];
/**
 * What the table on screen was drawn from: its shape, its mode, the selection, and the marks that cross cells. A patch
 * is made only while these still hold. null: draw it all.
 * @type {{ shape: string, mode: string, sel: string, rect: { r1: number, r2: number, c1: number, c2: number }, ancR: number, ancC: number, linked: Set<string>, letters: string, targets: string } | null}
 */
let drawn = null;
/** Columns with a committed time not yet drawn: the next update repaints them whole (with their block). */
const pendingCols = new Set();

/** The shape of the table at the last full drawing. @type {string | null} */
let renderedShape = null;
/** The columns and rows: a patch never adds or removes cells. */
const shapeKey = () => `${grid.stops.length}|${grid.cols.map((c) => c.uid + (c.virt ? `:${c.virt}` : '')).join(',')}`;
/** Plain time cells selected: no other row, mode or power tool (the Time shifter leaves the cells as they are). */
const timeMode = () => !inDC && !dcEdit && !inTN && !tnEdit && !inLB && !inStopCol && !inStopEdit && !ixMode && !inDest && !ivDrag
  && (!activeTool() || activeTool() === 'jog');
/** Everything outside the time cells that the drawing depends on. */
const modeKey = () => `${timeMode()}|${grid.readOnly}|${activeTool()}|${destColumnsOpen()}|${destOpening}|${!!grid.tripRow}|${!!grid.labelRow}|${!!grid.vehicleRow}`;
const selKey = () => `${ancR},${ancC}|${endR},${endC}`;
/** @param {Map<string, string>} m */
const lettersKey = (m) => [...m].join(';');
const targetsKey = lettersKey;

/** The cells linked to the selected time by an interchange (its target, and the times that point to it): "r,c:type". */
function linkedNow() {
  /** @type {Set<string>} */
  const linked = new Set();
  if (!inDC && !inStopCol) {
    const target = ixTarget(ancR, ancC);
    if (target) linked.add(`${target.r},${target.c}:${target.type}`);
    for (const s of ixSources(ancR, ancC)) linked.add(`${s.r},${s.c}:${s.type}`);
  }
  return linked;
}

/** @param {Set<string>} out @param {{ r1: number, r2: number, c1: number, c2: number }} q */
function addRect(out, q) {
  for (let r = q.r1; r <= q.r2; r++) for (let c = q.c1; c <= q.c2; c++) out.add(`${r},${c}`);
}

/**
 * Draw what changed since the last drawing: typing repaints the time being typed; a move, the cells whose selection
 * changed; a committed time, its column and its block's band and end columns. Another row or mode, a change of shape
 * (columns, rows, note letters, interchanges) or the destination columns open after a commit: the whole table.
 * Only a move or a commit tells the side panes; typing tells nobody (nothing has changed until the time is committed).
 */
function update() {
  if (!grid.active) return;
  const was = drawn;
  if (!was || !timeMode() || modeKey() !== was.mode) { render(); return; }
  const changed = pendingCols.size > 0;
  let marks;
  if (changed) {
    healDests([...pendingCols].map((ci) => grid.cols[ci]));
    clearEndMarks();
    syncBlocks();
    marks = noteMarks(grid);
    if (destColumnsOpen() || lettersKey(marks.letters) !== was.letters || targetsKey(ixTargets()) !== was.targets) { render(); return; }
  }
  // Checked on every update, not only after a commit: the cells' own listeners know their row and column (review)
  if (shapeKey() !== was.shape) { render(); return; }
  inFN = false; dcSpanAt = -1;
  const linked = linkedNow();
  const sel = selKey();
  const moved = sel !== was.sel;
  /** @type {Set<string>} "r,c" */
  const cells = new Set([`${ancR},${ancC}`]);
  if (moved) {
    cells.add(`${was.ancR},${was.ancC}`);
    addRect(cells, was.rect);
    addRect(cells, rect());
  }
  // The selected time's interchange partners, before and after: a commit can change them without a move (review)
  if (moved || changed) for (const k of [...was.linked, ...linked]) cells.add(k.slice(0, k.indexOf(':')));
  // Leaving a column finishes its trip: the ends lose their a and p (review 9)
  const finished = moved ? stripEndMarks(grid.cols, workingColumns()) : [];
  for (const ci of finished) for (let r = 0; r < grid.stops.length; r++) cells.add(`${r},${ci}`);
  for (const ci of pendingCols) {
    const uid = grid.cols[ci]?.uid;
    grid.cols.forEach((c, i) => { if (i === ci || (uid && c.of === uid)) for (let r = 0; r < grid.stops.length; r++) cells.add(`${r},${i}`); });
  }
  pendingCols.clear();
  for (const k of cells) {
    const [r, c] = k.split(',').map(Number);
    const td = tdAt[r]?.[c];
    if (td && grid.cols[c]) paintTimeCell(td, r, c, linked);
  }
  if (changed && targetsNow.size) drawChains($('tbl'));
  drawn = { ...was, sel, rect: rect(), ancR, ancC, linked };
  if (!moved && !changed) return;
  notifySelection(`${inDC}|${ancR},${ancC}|${endR},${endC}`);
  reportTripFacts();
  updateFnPreview({ type: 'cell', ri: ancR, ci: ancC }, marks);
  if ((changed || finished.length) && (differs || snapshot() !== baseline)) { differs = true; onChange(); }
  for (const fn of renderListeners) fn();
}

// ─── Destination columns ────────────────────────────────────────────────────
/** The destination cells selected: a rectangle of rows and columns. */
function destRect() {
  return { r0: Math.min(destR, destR2), r1: Math.max(destR, destR2), c0: Math.min(destC, destC2), c1: Math.max(destC, destC2) };
}

/** A destination cell after each trip's time cell, in every row. @param {HTMLTableElement} tbl */
function addDestColumns(tbl) {
  // A block's band and end columns show their first trip's destination (user 2026-10-25)
  const infos = grid.cols.map((col, ci) => destCellInfo(grid, col.virt ? grid.cols[parentIndex(ci)] ?? col : col));
  const sel = destRect();
  let ri = -1;
  for (const tr of [...tbl.rows]) {
    const stopRow = tr.classList.contains('g-row-stop');
    if (stopRow) ri++;
    [...tr.cells].filter((td) => td.classList.contains('cw-time')).forEach((timeTd, ci) => {
      const td = document.createElement('td');
      td.className = 'cw-dest';
      timeTd.after(td);
      if (!stopRow) { renderDestCell(td, undefined); return; }
      const r = ri;
      td.dataset.dr = String(r);
      td.dataset.dc = String(ci);
      renderDestCell(td, infos[ci]?.[r]);
      if (locked(ci)) td.classList.add('g-locked');
      if (!infos[ci]?.[r]?.served) td.classList.add('dest-off');
      if (inDest && r === destR && ci === destC) td.classList.add('dest-sel');
      else if (inDest && r >= sel.r0 && r <= sel.r1 && ci >= sel.c0 && ci <= sel.c1) td.classList.add('dest-range');
      wireDestCell(td, r, ci);
    });
  }
}

/** Selecting, editing (double click) and the menu of a destination cell. @param {HTMLElement} td @param {number} r @param {number} ci */
function wireDestCell(td, r, ci) {
  td.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (ixMode || grid.readOnly) return;
    const { r0, r1, c0, c1 } = destRect();
    if (!inDest || r < r0 || r > r1 || ci < c0 || ci > c1) { destR = r; destC = ci; destR2 = r; destC2 = ci; }
    inDest = true; inStopCol = false; inDC = false; inTN = false;
    ctxDestR = r; ctxDestC = ci;
    render();
    showDestCtx(e.clientX, e.clientY);
  });
  td.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    if (ixMode) { exitIx(); return; }
    // A label can be dragged to another stop (shift at the drop: the stop becomes a via)
    destDrag = !grid.readOnly && /** @type {HTMLElement} */ (e.target).closest?.('.dest-label')
      ? { ci, from: r, start: servedRows(grid, grid.cols[ci])[0] === r, moved: false } : null;
    commitEdit(); commitDayCode(); commitTripNo();
    if (inStopEdit) commitStopEdit();
    inStopCol = false; inDC = false; inTN = false; inDest = true;
    if (e.shiftKey) { destR2 = r; destC2 = ci; } else { destR = r; destC = ci; destR2 = r; destC2 = ci; }
    render();
    // A double click opens the destination (the grid is rebuilt on every click, so the browser's dblclick never arrives)
    if (e.detail >= 2 && !e.shiftKey) { destDrag = null; openDestEditorAt(r, ci); }
  });
}

/** The destination that starts at a row of a column (the start on its first served stop), or null. @param {number} r @param {number} ci */
function destStartingAt(r, ci) {
  const col = grid.cols[ci];
  if (!col) return null;
  return servedRows(grid, col)[0] === r ? col.dest : col.dests[r];
}

/** Where a destination may start: a stop the trip serves, not its last (unless it is also its first). @param {number} r @param {number} ci */
function canSetDestAt(r, ci) {
  const col = grid.cols[ci];
  const served = col ? servedRows(grid, col) : [];
  return served.includes(r) && (r === served[0] || r !== served[served.length - 1]);
}

/** Every destination text used in the open route, for the editor's suggestions. */
function projectDestTexts() {
  /** @type {Set<string>} */
  const out = new Set();
  /** @param {any} d */
  const add = (d) => { if (d) { out.add(d.text); for (const v of d.vias) out.add(v); } };
  const grids = [grid, ...Object.values(app.routeState?.grids ?? {})];
  for (const g of grids) for (const col of /** @type {any} */ (g).cols ?? []) { add(col.dest); for (const d of col.dests ?? []) add(d); }
  return [...out].filter(Boolean).sort((a, b) => a.localeCompare(b));
}

/** Counts the rows added and deleted: an undo step taken before that no longer fits the stops (review 44). */
let rowChanges = 0;
/** What an undo step belongs to: the columns (by ID) and the number of rows. */
const undoKey = () => `${rowChanges}|${grid.stops.length}|${grid.cols.map((c) => c.uid).join(',')}`;

/** Run a destination action with one step of undo, then show it. @param {() => void} fn */
function destAction(fn) {
  if (grid.readOnly) return;
  destUndo = undoKey() + '\n' + snapshotDests(grid.cols);
  fn();
  render();
}

/** The editing box for the destination starting at a cell. @param {number} r @param {number} ci @param {string} [initial] typed first character */
function openDestEditorAt(r, ci, initial) {
  if (locked(ci)) return; // a block's band and end follow their first trip
  if (grid.stops[r]?.isDwellArr && grid.stops[r + 1]) r += 1; // a waiting stop's destination is on its departure row
  if (grid.readOnly || !canSetDestAt(r, ci)) return;
  const rc = document.querySelector(`.cw-dest[data-dr="${r}"][data-dc="${ci}"]`)?.getBoundingClientRect();
  openDestEditor({
    x: rc?.left ?? 200, y: (rc?.bottom ?? 160) + 4, dest: destStartingAt(r, ci) ?? null, initial, suggestions: projectDestTexts(),
    onApply: (dest) => destAction(() => { setDestAt(grid, grid.cols[ci], r, dest); }),
  });
}

/** Remove the destinations starting in the selected cells. */
function removeSelectedDests() {
  const { r0, r1, c0, c1 } = destRect();
  destAction(() => {
    for (let c = c0; c <= c1; c++) {
      const col = grid.cols[c];
      if (!col) continue;
      const first = servedRows(grid, col)[0];
      for (let r = r0; r <= r1; r++) {
        if (r === first) col.dest = null;
        else if (col.dests[r]) col.dests[r] = null;
      }
    }
  });
}

/** Copy the selected rows of the first selected destination column. */
function copyDestSelection() {
  const { r0, r1, c0 } = destRect();
  if (!grid.cols[c0]) return;
  destClip = copyDests(grid, grid.cols[c0], r0, r1);
  const shown = destStartingAt(destR, destC);
  if (shown) { const l = destLabel(shown); void navigator.clipboard?.writeText([l.text, l.vias].filter(Boolean).join(' ')).catch(() => {}); }
}

/** Paste the copied destinations into every selected column, from the top selected row. */
function pasteDestSelection() {
  const clip = destClip;
  if (!clip) return;
  const { r0, c0, c1 } = destRect();
  destAction(() => { for (let c = c0; c <= c1; c++) if (grid.cols[c]) pasteDests(grid, grid.cols[c], clip, r0); });
}

/** Keys in the destination cells. @param {KeyboardEvent} e */
function keyDest(e) {
  if (e.ctrlKey || e.metaKey) {
    const k = e.key.toLowerCase();
    if (k === 'c') { e.preventDefault(); copyDestSelection(); }
    else if (k === 'v' && !grid.readOnly) { e.preventDefault(); pasteDestSelection(); }
    else if (k === 'z' && destUndo && !grid.readOnly) {
      e.preventDefault();
      // Only onto the same columns and rows it was taken from
      const [key, snap] = [destUndo.slice(0, destUndo.indexOf('\n')), destUndo.slice(destUndo.indexOf('\n') + 1)];
      if (key === undoKey()) restoreDests(grid.cols, snap);
      destUndo = '';
      render();
    }
    return;
  }
  /** @type {Record<string, [number, number]>} */
  const moves = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
  const m = moves[e.key];
  if (m) {
    e.preventDefault();
    if (e.shiftKey) { destR2 = clampR(destR2 + m[0]); destC2 = clampC(destC2 + m[1]); }
    else { destR = clampR(destR + m[0]); destC = clampC(destC + m[1]); destR2 = destR; destC2 = destC; }
    render();
    return;
  }
  if (e.key === 'Escape') { e.preventDefault(); if (destDrag) { destDrag = null; clearDropMarks(); return; } inDest = false; render(); return; }
  if (grid.readOnly) return;
  if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); openDestEditorAt(destR, destC); return; }
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeSelectedDests(); return; }
  if (e.key.length === 1 && !e.altKey) { e.preventDefault(); openDestEditorAt(destR, destC, e.key); }
}

/** Whether a dragged label may be dropped on a row: tried on a copy of its column. @param {boolean} shift @param {number} to */
function canDropDest(shift, to) {
  if (!destDrag) return false;
  const col = structuredClone(grid.cols[destDrag.ci]);
  const g = { stops: grid.stops };
  return shift ? viaDrag(g, col, destDrag.from, to) : !destDrag.start && moveChange(g, col, destDrag.from, to);
}

function clearDropMarks() {
  document.querySelectorAll('#tbl .dd-ok, #tbl .dd-no').forEach((el) => el.classList.remove('dd-ok', 'dd-no'));
}

/** The destination cell under a pointer event, in the dragged label's column. @param {Event} e */
function dropTarget(e) {
  const td = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest?.('.cw-dest[data-dr]'));
  return td && destDrag && Number(td.dataset.dc) === destDrag.ci ? td : null;
}

/** The destination cells' menu. @param {number} x @param {number} y */
function showDestCtx(x, y) {
  for (const id of ['gctx-time', 'gctx-stop', 'gctx-dc', 'gctx-fn', 'gctx-view']) $(id).style.display = 'none';
  $('gctx-dest').style.display = '';
  $('gc-dest-remove').className = 'gci red' + (destStartingAt(ctxDestR, ctxDestC) ? '' : ' dis');
  const m = $('grid-ctx');
  m.style.display = 'block';
  placeMenu(m, x, y);
}

/** Show or hide the destination columns: they slide open, and slide shut before they go. */
function onDestColumnsToggled() {
  if (!grid.active) return;
  const tbl = $('tbl');
  if (destColumnsOpen()) {
    destOpening = true;
    tbl.classList.remove('dest-shown');
    render();
    setTimeout(() => { destOpening = false; tbl.classList.add('dest-shown'); }, 16);
  } else {
    inDest = false;
    tbl.classList.remove('dest-shown');
    setTimeout(render, 160);
  }
}

/**
 * Frozen panes, as in Reggi and Excel (user 2026-10-18): the header rows (insert, notes, day codes, trip numbers)
 * stay at the top and the stop column at the left. Each header row is placed under the one above it, by the
 * heights it really has, and the scroll area is told how much is frozen, so a selected cell scrolled into view
 * is never hidden under them.
 * @param {HTMLTableElement} tbl
 */
function layoutFrozen(tbl) {
  let top = 0;
  for (const tr of [...tbl.rows]) {
    if (!/\bg-row-(ins|foot|dc|lb|tn)\b/.test(tr.className)) break;
    tr.style.top = `${top}px`;
    top += tr.offsetHeight;
  }
  const name = /** @type {HTMLElement | null} */ (tbl.querySelector('.g-row-dc .g-sticky1'));
  const wrap = $('tbl-wrap');
  wrap.style.scrollPaddingTop = `${top}px`;
  wrap.style.scrollPaddingLeft = `${name ? name.offsetLeft + name.offsetWidth : 0}px`;
}

/** @param {string} label @param {string} cls @param {string} title @param {() => void} fn */
function smallButton(label, cls, title, fn) {
  const s = document.createElement('span');
  s.className = cls;
  s.textContent = label;
  s.title = title;
  // a half-typed time, day code or trip number lands where it was typed first: the button may move or remove that cell (review 8)
  s.addEventListener('mousedown', (e) => { e.preventDefault(); commitPending(); fn(); });
  return s;
}

/**
 * The Kr column (backlog 125): what the fare products say each row costs from the first stop. The fares view hands over the
 * data for the stops on screen; the grid only shows it. null = no column.
 * A zone product shows its Zone column in this place instead of Kr (`wide`: names, not numbers).
 * @typedef {{ title: string, head: string, orange: boolean, wide?: boolean, cells: ({ text: string, red: boolean, title?: string } | null)[], open?: () => void }} PriceColumn
 * @type {(stops: any[]) => PriceColumn | null}
 */
let priceColumn = () => null;
/** @type {PriceColumn | null} */
let krNow = null;

/** @param {(stops: any[]) => PriceColumn | null} fn */
export function setPriceColumn(fn) { priceColumn = fn; }

/** A cell of the Kr column in this row, when there is one. @param {HTMLTableRowElement} tr @param {'' | 'head' | 'stop'} kind @param {number} [ri] */
function krCell(tr, kind, ri = -1) {
  if (!krNow) return;
  const td = tr.insertCell();
  td.className = 'cw-kr g-sticky-price' + (krNow.orange ? ' kr-orange' : '') + (krNow.wide ? ' cw-kr-wide' : '');
  if (kind === 'head') { td.textContent = krNow.head; td.title = krNow.title; }
  if (kind !== 'stop') return;
  const c = krNow.cells[ri];
  if (c) { td.textContent = c.text; if (c.title) td.title = c.title; if (c.red) td.classList.add('kr-red'); }
  td.addEventListener('dblclick', () => krNow?.open?.());
}

/** @param {HTMLTableElement} tbl */
function renderInsertRow(tbl) {
  const tr = tbl.insertRow();
  tr.className = 'g-row-ins';
  tr.insertCell().className = 'cw-ins g-sticky0';
  krCell(tr, '');
  tr.insertCell().className = 'cw-name g-sticky1';
  grid.cols.forEach((_, ci) => {
    const td = tr.insertCell();
    td.className = 'cw-time';
    if (!grid.readOnly) td.appendChild(smallButton('+', 'g-ibtn', t('insColLeft'), () => insertCol(ci)));
  });
  // The add column: "+ column" above the row × buttons (same column), tinted like the add row.
  const end = tr.insertCell();
  end.className = 'cw-ins g-add';
  if (!grid.readOnly) end.appendChild(smallButton('+', 'g-ibtn g-ibtn-end', t('addColEnd'), () => insertCol(grid.cols.length)));
}

/** @param {HTMLTableElement} tbl */
function renderFootRow(tbl) {
  const tr = tbl.insertRow();
  tr.className = 'g-row-foot';
  tr.insertCell().className = 'cw-ins g-sticky0';
  krCell(tr, '');
  // The corner: a button with the menu of the rows that can be shown or hidden (trip numbers, labels, vehicles; backlog 148)
  const corner = tr.insertCell();
  corner.className = 'cw-name g-sticky1';
  if (!grid.readOnly) {
    const vb = document.createElement('span');
    vb.className = 'g-fn-view';
    vb.textContent = '▾';
    const openView = () => { const r = vb.getBoundingClientRect(); showPanel('gctx-view', r.left, r.bottom + 2); };
    vb.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault(); e.stopPropagation();
      openView();
    });
    // A right-click anywhere in the corner does what the button does
    corner.addEventListener('contextmenu', (e) => { e.preventDefault(); openView(); });
    corner.appendChild(vb);
  }
  grid.cols.forEach((col, ci) => {
    const td = tr.insertCell();
    td.className = 'cw-time g-fn-cell';
    td.dataset.ci = String(ci);
    if (inDC && inFN && inDcRange(ci)) td.classList.add('fn-sel');
    // The note cell (backlog 148): a button with a menu for the note, dates and booking; a click on the cell around the
    // button selects it (user 2026-10-21: Shift+click for several, a double-click opens the note), a right-click anywhere
    // in it opens the same menu as the button
    /** @param {MouseEvent} e */
    const selectFn = (e) => {
      if (ixMode) { exitIx(); return; }
      commitEdit(); commitDayCode(); commitTripNo();
      if (inStopEdit) commitStopEdit();
      if (e.shiftKey && inDC && inFN) extendDc(ci);
      else { inStopCol = false; inTN = false; inDest = false; inLB = false; inDC = true; inFN = true; dcEdit = false; dcCol = ci; dcSpanAt = -1; }
    };
    td.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      selectFn(e);
      render();
      if (e.detail >= 2 && !grid.readOnly) openColNotes();
    });
    td.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (ixMode || grid.readOnly || col.virt) return;
      if (!(inDC && inFN && inDcRange(ci))) selectFn(e);
      render();
      const at = document.querySelector(`.g-fn-cell[data-ci="${ci}"] .fn-btn`)?.getBoundingClientRect();
      showPanel('gctx-fn', at?.left ?? e.clientX, at ? at.bottom + 2 : e.clientY);
    });
    if (!col.virt) {
      const b = document.createElement('span');
      b.className = 'fn-btn' + (col.note || col.dates?.length || col.cancelled?.length || col.booking ? ' on' : '');
      b.textContent = '≡';
      b.addEventListener('mousedown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault(); e.stopPropagation();
        selectFn(e);
        render();
        if (grid.readOnly) return;
        const at = document.querySelector(`.g-fn-cell[data-ci="${ci}"] .fn-btn`)?.getBoundingClientRect();
        showPanel('gctx-fn', at?.left ?? e.clientX, at ? at.bottom + 2 : e.clientY);
      });
      td.appendChild(b);
    }
    // What is set, as small marks beside the button: the note, the dates and the booking (one each, in this order)
    for (const [on, cls, glyph] of /** @type {[any, string, string][]} */ ([[col.note, 'fn-mark-note', '✎'], [col.dates?.length || col.cancelled?.length, 'fn-mark-dates', '📅'], [col.booking, 'fn-mark-booking', '☎']])) {
      if (!on) continue;
      const m = document.createElement('span');
      m.className = `fn-mark ${cls}`;
      m.textContent = glyph;
      td.appendChild(m);
    }
  });
  tr.insertCell().className = 'cw-ins g-add';
}

// ─── Labels (62) and vehicles ───────────────────────────────────────────────
// Two rows of the same kind under the day codes: the planner's labels ("Normal", "Rush", user 2026-10-19) and the
// vehicles (user 2026-10-20), each a name from the project's own list, shown as a chip in that entry's colour.
/** @typedef {'label' | 'vehicle'} TagKind */
/** What differs between the two rows: the column field, the project list (all, and those offered), what a chip shows, the texts, the row's class. */
const TAGS = /** @type {const} */ ({
  label: { field: 'label', list: () => app.labels ?? [], offered: () => app.labels ?? [], shown: (/** @type {string} */ n) => n, title: 'labelsRow', none: 'labelNone', noneYet: 'labelsNoneYet', cls: 'g-row-lb' },
  // A vehicle shows its short code; the picker offers those whose mode goes with the line's (vehicleFitsLine), and those without a mode
  vehicle: { field: 'vehicle', list: () => app.vehicles ?? [],
    offered: () => (app.vehicles ?? []).filter((v) => vehicleFitsLine(v.transportMode, app.routeState?.mode ?? '')),
    shown: (/** @type {string} */ n) => { const v = app.vehicles?.find((x) => x.name === n); return v ? vehicleShown(v) : n; }, title: 'vehiclesRow', none: 'vehicleNone', noneYet: 'vehiclesNoneYet', cls: 'g-row-lb g-row-vh' },
});
/** A tag row is selected: which one (lbKind) and its column (lbCol) */
let inLB = false, lbCol = 0, lbKind = /** @type {TagKind} */ ('label');
/** The entry copied last with Ctrl+C in each row (a label is never pasted as a vehicle) */
const lbClip = /** @type {Record<TagKind, string | null>} */ ({ label: null, vehicle: null });

/** An entry's colour, from the project's list (grey for a name not in it). @param {TagKind} kind @param {string} name */
const tagColour = (kind, name) => TAGS[kind].list().find((l) => l.name === name)?.colour ?? '#888888';

/** A tag row, under the day codes. @param {HTMLTableElement} tbl @param {TagKind} kind */
function renderLabelRow(tbl, kind) {
  const tag = TAGS[kind];
  const tr = tbl.insertRow();
  tr.className = tag.cls;
  tr.insertCell().className = 'cw-ins g-sticky0';
  krCell(tr, '');
  const th = tr.insertCell();
  th.className = 'cw-name g-sticky1 g-lb-label';
  th.textContent = t(tag.title);
  grid.cols.forEach((col, ci) => {
    const td = tr.insertCell();
    td.className = 'cw-time g-lb-cell';
    td.dataset.ci = String(ci);
    td.dataset.kind = kind;
    if (inLB && lbKind === kind && ci === lbCol) td.classList.add('lb-sel');
    const name = col[tag.field];
    if (name) {
      // the vehicle's hexagon or the label's cut-corner box, small; the cell's own behaviour wins (no link)
      const chip = itemChip(/** @type {'label' | 'vehicle'} */ (kind), { name, shortCode: tag.shown(name), colour: tagColour(kind, name) }, { size: 'sm', link: false });
      chip.classList.add('g-lb-chip');
      td.appendChild(chip);
    }
    td.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      commitEdit(); commitDayCode(); commitTripNo();
      if (inStopEdit) commitStopEdit();
      inStopCol = false; inDC = false; inTN = false; inDest = false; inLB = true; lbKind = kind; lbCol = ci;
      render();
      if (e.detail >= 2 && !grid.readOnly) openLabelPicker(ci, kind);
    });
  });
  tr.insertCell().className = 'cw-ins g-add';
}

function closeLabelPicker() { document.querySelector('.lb-pick')?.remove(); }

/** The project's labels or vehicles to choose from, under a column's cell. @param {number} ci @param {TagKind} kind */
function openLabelPicker(ci, kind) {
  closeLabelPicker();
  const tag = TAGS[kind];
  const anchor = document.querySelector(`.g-lb-cell[data-kind="${kind}"][data-ci="${ci}"]`)?.getBoundingClientRect();
  const box = document.createElement('div');
  box.className = 'lb-pick';
  const set = (/** @type {string} */ name) => { closeLabelPicker(); if (grid.cols[ci]) { grid.cols[ci][tag.field] = name; render(); } };
  const names = [...tag.offered()].map((l) => l.name).filter(Boolean).sort((a, b) => a.localeCompare(b, 'nb'));
  for (const name of [...names, '']) {
    const item = document.createElement('div');
    item.className = 'lb-item';
    if (name) { const sw = document.createElement('span'); sw.className = 'lb-swatch'; sw.style.background = tagColour(kind, name); item.appendChild(sw); }
    item.append(name || t(tag.none));
    item.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); set(name); });
    box.appendChild(item);
  }
  if (!names.length) { const hint = document.createElement('div'); hint.className = 'lb-hint'; hint.textContent = t(tag.noneYet); box.prepend(hint); }
  box.style.left = `${anchor?.left ?? 200}px`;
  box.style.top = `${(anchor?.bottom ?? 160) + 2}px`;
  document.body.appendChild(box);
  setTimeout(() => document.addEventListener('mousedown', function away(e) { if (!/** @type {HTMLElement} */ (e.target).closest?.('.lb-pick')) { closeLabelPicker(); } document.removeEventListener('mousedown', away, true); }, true), 0);
}

/** Keys in a tag row. @param {KeyboardEvent} e */
function keyLabel(e) {
  const col = grid.cols[lbCol];
  const field = TAGS[lbKind].field;
  if (e.ctrlKey || e.metaKey) {
    const k = e.key.toLowerCase();
    if (k === 'c' && col) { e.preventDefault(); const v = col[field] ?? ''; lbClip[lbKind] = v; void navigator.clipboard?.writeText(v).catch(() => {}); }
    const clip = lbClip[lbKind];
    if (k === 'v' && col && clip != null && !grid.readOnly) { e.preventDefault(); col[field] = clip; render(); }
    return;
  }
  // Up from the vehicle row goes to the label row when it is shown
  const up = () => { if (lbKind === 'vehicle' && grid.labelRow) { lbKind = 'label'; render(); } else { inLB = false; inDC = true; dcCol = lbCol; render(); } };
  const down = () => { if (lbKind === 'label' && grid.vehicleRow) { lbKind = 'vehicle'; render(); } else { inLB = false; dcCol = lbCol; downFromDayCodes(); } };
  switch (e.key) {
    case 'ArrowLeft': e.preventDefault(); lbCol = Math.max(0, lbCol - 1); render(); break;
    case 'ArrowRight': e.preventDefault(); lbCol = Math.min(grid.cols.length - 1, lbCol + 1); render(); break;
    case 'ArrowUp': e.preventDefault(); up(); break;
    case 'ArrowDown': e.preventDefault(); down(); break;
    case 'Escape': e.preventDefault(); closeLabelPicker(); inLB = false; render(); break;
    case 'Enter': case 'F2': e.preventDefault(); if (!grid.readOnly) openLabelPicker(lbCol, lbKind); break;
    case 'Delete': case 'Backspace': e.preventDefault(); if (col && !grid.readOnly) { col[field] = ''; render(); } break;
  }
}

/** The trip-number row, between the day codes and the first stop. @param {HTMLTableElement} tbl */
function renderTripRow(tbl) {
  const tr = tbl.insertRow();
  tr.className = 'g-row-tn';
  tr.insertCell().className = 'cw-ins g-sticky0';
  krCell(tr, '');
  const th = tr.insertCell();
  th.className = 'cw-name g-sticky1 g-tn-label';
  th.textContent = t(app.routeState?.mode === 'rail' ? 'tnTrain' : 'tnTrip');
  const numbering = activeNumbering(); // backlog 83
  grid.cols.forEach((col, ci) => {
    const td = tr.insertCell();
    td.className = 'cw-time g-tn-cell';
    td.dataset.ci = String(ci);
    const isSel = inTN && ci === dcCol && !tnEdit, isEdit = inTN && ci === dcCol && tnEdit;
    if (isEdit) { td.classList.add('tn-edit'); td.innerHTML = esc((numbering?.real ? numbering.prefix : '') + tnBuf) + '▌'; } // the prefix is not typed
    else {
      // the effective number (template applied); a block's band and end columns show their generated numbers
      td.textContent = col.virt ? (col.k ? blockTripNo(grid.cols.find((/** @type {any} */ c) => c.uid === col.of)?.tripNo ?? '', numbering, col.k) : '')
        : effectiveTripNo(col.tripNo ?? '', numbering);
      if (isSel) td.classList.add('tn-sel');
    }
    td.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || grid.readOnly) return;
      e.preventDefault();
      commitEdit(); commitDayCode(); commitStopEdit(); commitTripNo();
      inStopCol = false; inDC = false; inTN = true; dcCol = ci; tnEdit = false;
      render();
    });
  });
  tr.insertCell().className = 'cw-ins g-add';
}

/** The active table set's trip-number template (backlog 83), or null. */
function activeNumbering() {
  const rs = app.routeState;
  return rs?.tableSets?.find((/** @type {any} */ s) => s.id === rs.activeSet)?.numbering ?? null;
}

/** With a template, the trip-number row takes digits only, as many as the template says (the prefix is added). @param {string} key */
const tnKeyOk = (key) => { const n = activeNumbering(); return !n?.real || (/^\d$/.test(key) && tnBuf.length < n.real); };

function commitTripNo() {
  if (!tnEdit) return;
  tnEdit = false;
  const r = tripNoInput(tnBuf, activeNumbering());
  if ('error' in r) showMessage(t(`tnErr_${r.error}`)); // refused: the old number stays
  else if (grid.cols[dcCol]) grid.cols[dcCol].tripNo = r.value;
  tnBuf = '';
  render();
}

/** @param {KeyboardEvent} e */
function keyTripNav(e) {
  switch (e.key) {
    case 'ArrowLeft': e.preventDefault(); dcCol = Math.max(0, dcCol - 1); render(); break;
    case 'ArrowRight': e.preventDefault(); dcCol = Math.min(grid.cols.length - 1, dcCol + 1); render(); break;
    case 'ArrowUp': e.preventDefault(); inTN = false; inDC = true; render(); break;
    case 'ArrowDown': e.preventDefault(); inTN = false; inDC = true; downFromDayCodes(true); break;
    case 'Escape': e.preventDefault(); inTN = false; render(); break;
    case 'Enter': case 'F2': e.preventDefault(); tnEdit = true; tnBuf = typedTripNo(grid.cols[dcCol]?.tripNo ?? '', activeNumbering()); render(); break;
    case 'Delete': case 'Backspace': e.preventDefault(); if (grid.cols[dcCol]) grid.cols[dcCol].tripNo = ''; render(); break;
    default:
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); tnBuf = ''; if (tnKeyOk(e.key)) { tnEdit = true; tnBuf = e.key; render(); } }
  }
}

/** @param {KeyboardEvent} e */
function keyTripEdit(e) {
  switch (e.key) {
    case 'Escape': e.preventDefault(); tnEdit = false; tnBuf = ''; render(); break;
    case 'Enter': e.preventDefault(); commitTripNo(); break;
    case 'Backspace': e.preventDefault(); tnBuf = tnBuf.slice(0, -1); render(); break;
    case 'ArrowLeft': e.preventDefault(); commitTripNo(); dcCol = Math.max(0, dcCol - 1); render(); break;
    case 'ArrowRight': e.preventDefault(); commitTripNo(); dcCol = Math.min(grid.cols.length - 1, dcCol + 1); render(); break;
    case 'ArrowUp': e.preventDefault(); commitTripNo(); inTN = false; inDC = true; render(); break;
    case 'ArrowDown': e.preventDefault(); commitTripNo(); inTN = false; inDC = true; downFromDayCodes(true); break;
    default:
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && tnBuf.length < 20) { e.preventDefault(); if (tnKeyOk(e.key)) { tnBuf += e.key; render(); } }
  }
}

/** @param {HTMLTableElement} tbl */
function renderDayCodeRow(tbl) {
  const tr = tbl.insertRow();
  tr.className = 'g-row-dc';
  tr.insertCell().className = 'cw-ins g-sticky0';
  krCell(tr, 'head');
  const th = tr.insertCell();
  th.className = 'cw-name g-sticky1';
  th.textContent = t('stopHeader');
  grid.cols.forEach((col, ci) => {
    const td = tr.insertCell();
    td.className = 'cw-time g-dc-cell';
    td.dataset.ci = String(ci);
    const isSel = inDC && !inFN && inDcRange(ci) && !dcEdit, isEdit = inDC && ci === dcCol && dcEdit;
    if (isEdit) { td.classList.add('dc-edit'); td.innerHTML = esc(dcBuf) + '▌'; }
    else if (col.virt) { td.textContent = ''; td.classList.add('g-locked', col.virt === 'end' ? 'g-blk-dc-end' : 'g-blk-dc'); if (col.virt === 'end' && activeTool() === 'intervals' && !grid.readOnly) td.appendChild(endJog(col)); }
    else { td.textContent = col.dayCode; if (isSel) td.classList.add('dc-sel'); if (col.block) td.classList.add('g-blk-dc-start'); }
    td.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      // The day code stands for its column: with Virtual intervals on it drags like the times (user 2026-10-24)
      if (activeTool() === 'intervals' && !grid.readOnly && !(/** @type {HTMLElement} */ (e.target).closest?.('.jd'))) { e.preventDefault(); startIntervalDrag(e, Math.max(0, topRow(col)), ci); return; }
      e.preventDefault();
      if (ixMode) { exitIx(); return; }
      commitEdit(); commitDayCode(); commitStopEdit();
      if (e.shiftKey && inDC) { inFN = false; extendDc(ci); render(); return; }
      inStopCol = false; inDC = true; inFN = false; dcCol = ci; dcSpanAt = -1; dcEdit = false;
      render();
    });
    td.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (ixMode || grid.readOnly) return;
      // Inside the selected run the run stays (a note for all of them); elsewhere this column alone
      if (!(inDC && inDcRange(ci))) { dcCol = ci; dcSpanAt = -1; }
      ctxDCCol = ci; inDC = true; inFN = false; inStopCol = false;
      showCtx(e.clientX, e.clientY, true);
    });
  });
  tr.insertCell().className = 'cw-ins g-add';
}

/**
 * Everything a time cell shows (its classes, text, block frame and day mark), drawn the same way by a full redraw and
 * by a patch (backlog 66), so a patched cell never looks different from a redrawn one.
 * @param {HTMLElement} td @param {number} ri @param {number} ci
 * @param {Set<string>} linked the cells linked to the selected time by an interchange ("r,c:type")
 */
function paintTimeCell(td, ri, ci, linked) {
  const col = grid.cols[ci];
  const cell = col.cells[ri];
  td.className = 'cw-time g-td-time';
  const isSel = !inDC && !inTN && !inLB && !inStopCol && !inStopEdit && ri === ancR && ci === ancC;
  const isRange = !inDC && !inTN && !inLB && !inStopCol && !inStopEdit && inRect(ri, ci) && !isSel;
  if (cell && cell.interchange) td.classList.add(cell.interchange.type === 'guaranteed' ? 'g-ix-g' : 'g-ix-s');
  // An approved Knutepunkt link: our trip waits here for a feeder from another line (2026-10-31)
  if (cell?.hubLink?.line && grid.stops[ri]?.hub) td.classList.add('g-hub');
  const into = targetsNow.get(`${ri},${ci}`);
  if (into) td.classList.add(into === 'guaranteed' ? 'g-ix-tg' : 'g-ix-ts');
  if (linked.has(`${ri},${ci}:guaranteed`)) td.classList.add('g-ix-lg');
  if (linked.has(`${ri},${ci}:stayseated`)) td.classList.add('g-ix-ls');
  if (ixMode && ixSource) {
    if (ri === ixSource.r && ci === ixSource.c) td.classList.add('g-ix-pend');
    else if (hasTime(ri, ci)) td.classList.add('g-ix-pick');
    else td.classList.add('g-ix-dim');
  }
  if (cell && cell.time === '|') td.classList.add('is-pipe');
  // No hover text: the note bar shows a time's note, dates and booking (booking spec 2026-10-22)
  if (cell?.note) td.classList.add('has-fn');
  if (cell?.dates?.length) td.classList.add('has-dates');
  if (isDecreasing(ri, ci) && !ixMode) td.classList.add('is-dec');
  if (isRange && !ixMode) td.classList.add('in-range');
  if (isSel && editing) { td.classList.add('is-edit'); td.innerHTML = cellHTML(cell, true, editBuf); }
  else { td.innerHTML = col.virt && ivDrag && ri !== topRow(col) ? '' : col.virt === 'band' ? bandHTML(col, ri, letters.get(`${parentIndex(ci)}:${ri}`)) : cellHTML(cell, false, '', letters.get(`${col.virt ? parentIndex(ci) : ci}:${ri}`)); if (isSel && !ixMode) td.classList.add('is-anchor'); }
  blockFrame(td, ci);
  if (ivDrag && ((ivDrag.steps === 1 && col.uid === ivDrag.uid) || (ivDrag.steps > DRAG_INTERVALS.length + 1 && col.virt === 'end' && col.of === ivDrag.uid))) td.classList.add('g-blk-pending');
  dayMark(td, cell);
}

/**
 * @param {HTMLTableElement} tbl
 * @param {any} stop
 * @param {number} ri
 * @param {Set<string>} linked
 */
function renderStopRow(tbl, stop, ri, linked) {
  const tr = tbl.insertRow();
  tr.className = 'g-row-stop' + (stop.isDwellArr ? ' g-row-dwell' : '') + (stop.sep ? ' g-row-sep' : '');
  const tdi = tr.insertCell();
  tdi.className = 'cw-ins g-sticky0 g-td-btn g-td-ins';
  if (!grid.readOnly) tdi.appendChild(smallButton('+', 'g-ibtn', t('insRowAbove'), () => insertRow(ri)));
  krCell(tr, 'stop', ri);

  const tdn = tr.insertCell();
  if (inStopEdit && stopEditRow === ri) {
    tdn.className = 'cw-name g-sticky1 g-td-name stop-editing';
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'g-stop-input';
    input.value = stopBuf;
    input.setAttribute('autocomplete', 'off');
    input.addEventListener('input', () => { stopBuf = input.value; });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancelStopEdit(); }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); commitStopEdit(); }
    });
    input.addEventListener('blur', () => { if (inStopEdit) commitStopEdit(); });
    tdn.appendChild(input);
  } else {
    const isSel = inStopCol && ri >= Math.min(ancR, endR) && ri <= Math.max(ancR, endR);
    tdn.className = 'cw-name g-sticky1 g-td-name' + (stop.bold ? ' stop-bold' : '') + (isSel ? ' stop-sel' : '');
    tdn.dataset.ri = String(ri);
    applyStopMark(tdn, stop);
    fillStopName(tdn, stop);
    tdn.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      if (ixMode) return;
      commitEdit(); commitDayCode();
      if (inStopEdit) commitStopEdit();
      inDC = false;
      if (e.shiftKey && inStopCol) endR = ri; else { inStopCol = true; ancR = ri; endR = ri; }
      render();
    });
    tdn.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (ixMode || grid.readOnly) return;
      commitEdit(); commitDayCode();
      if (inStopEdit) commitStopEdit();
      // Inside the selected stops the run stays (to delete them all); elsewhere this stop alone
      if (!(inStopCol && ri >= Math.min(ancR, endR) && ri <= Math.max(ancR, endR))) { ancR = ri; endR = ri; }
      inStopCol = true; ctxIsStop = true; ctxStopRow = ri;
      showCtx(e.clientX, e.clientY);
    });
  }

  const tds = (tdAt[ri] = /** @type {HTMLElement[]} */ ([]));
  grid.cols.forEach((col, ci) => {
    const td = tr.insertCell();
    td.dataset.r = String(ri);
    td.dataset.c = String(ci);
    tds[ci] = td;
    paintTimeCell(td, ri, ci, linked);
    td.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      if (activeTool() === 'intervals' && !grid.readOnly) { startIntervalDrag(e, ri, ci); return; }
      if (ixMode && ixSource) {
        if (ri === ixSource.r && ci === ixSource.c) { exitIx(); return; }
        if (hasTime(ri, ci)) { completeIx(ri, ci); return; }
        exitIx();
        return;
      }
      commitEdit(false); commitDayCode();
      if (inStopEdit) commitStopEdit();
      inStopCol = false; inDC = false;
      if (e.shiftKey) { endR = ri; endC = ci; } else { ancR = ri; ancC = ci; endR = ri; endC = ci; }
      dragging = true; // click and drag selects a range
      update(); // the typed time and the move in one drawing (backlog 66)
    });
    td.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (ixMode) { exitIx(); return; }
      if (grid.readOnly) return;
      commitEdit(); commitDayCode();
      if (inStopEdit) commitStopEdit();
      inStopCol = false; inDC = false;
      if (!inRect(ri, ci)) { ancR = ri; ancC = ci; endR = ri; endC = ci; }
      ctxIsStop = false; ctxR = ri; ctxC = ci;
      showCtx(e.clientX, e.clientY);
    });
  });
  const tdd = tr.insertCell();
  tdd.className = 'cw-ins g-td-btn g-add';
  if (!grid.readOnly) tdd.appendChild(smallButton('×', 'g-ibtn g-ibtn-del', t('delRow'), () => { const run = selectedRowRun(); if (run.length > 1 && run.includes(ri)) deleteRows(run); else deleteRow(ri); }));
}

/** @param {HTMLTableElement} tbl */
function renderBottomRow(tbl) {
  const tr = tbl.insertRow();
  tr.className = 'g-row-bot';
  const ti = tr.insertCell();
  ti.className = 'cw-ins g-sticky0 g-td-btn g-td-ins g-add';
  if (!grid.readOnly) ti.appendChild(smallButton('+', 'g-ibtn g-ibtn-end', t('addRowEnd'), () => insertRow(grid.stops.length)));
  krCell(tr, '');
  tr.insertCell().className = 'cw-name g-sticky1 g-add';
  grid.cols.forEach((col, ci) => {
    const td = tr.insertCell();
    td.className = 'cw-time g-td-btn g-add';
    if (!grid.readOnly && !col.virt) td.appendChild(smallButton('×', 'g-ibtn g-ibtn-del', t('delCol'), () => { const run = selectedColRun(); if (run.length > 1 && run.includes(ci)) deleteCols(run); else deleteCol(ci); }));
  });
  tr.insertCell().className = 'cw-ins g-add';
}

// ─── Selection and editing ──────────────────────────────────────────────────
/** @param {number} r @param {number} c */
function setAnchor(r, c) {
  inDC = false; inStopCol = false;
  ancR = clampR(r); ancC = clampC(c); endR = ancR; endC = ancC;
  editing = false; editBuf = '';
}
/** @param {number} r @param {number} c */
function extend(r, c) { endR = clampR(r); endC = clampC(c); }
function clearSelection() { clearRect(rect()); }
/** @param {{ r1: number, r2: number, c1: number, c2: number }} q */
function clearRect({ r1, r2, c1, c2 }) {
  for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) if (grid.cols[c] && !locked(c)) grid.cols[c].cells[r] = null;
}
/** @param {string} init */
function startEdit(init) { if (locked(ancC)) return; editing = true; editBuf = init || ''; update(); }
/**
 * The typed time goes into its cell. `draw` false: the caller draws (with update(), so a commit and the move after it
 * are one drawing, backlog 66).
 */
function commitEdit(draw = true) {
  if (!editing) return;
  editing = false;
  if (locked(ancC)) { editBuf = ''; if (draw) render(); return; }
  const raw = editBuf.trim();
  pendingCols.add(ancC);
  if (!raw) {
    // nothing typed (or all of it erased): the time stays. Deleting is Delete or Backspace on the selected time (review 43)
  } else {
    const p = /** @type {any} */ (parseCellInput(raw));
    if (p) {
      const prev = grid.cols[ancC].cells[ancR];
      if (prev && p.time !== '|') p.dayOffset = offsetFor(grid.cols[ancC], ancR, p.time, prev.dayOffset);
      p.interchange = prev && p.time !== '|' ? prev.interchange : null;
      // A new time keeps the cell's note and dates
      if (prev && p.time !== '|') keepMarks(prev, p);
      grid.cols[ancC].cells[ancR] = p;
      stripConfirmedEnd(ancC, ancR);
    }
  }
  editBuf = '';
  if (draw) render();
}
function cancelEdit() { editing = false; editBuf = ''; update(); }
function commitDayCode() {
  if (!dcEdit) return;
  dcEdit = false;
  const v = canonicalDayCode(dcBuf); // one spelling: DX76 → DX67, 1234567 → D (user 2026-10-18)
  dcBuf = '';
  if (locked(dcCol)) { render(); return; } // a band or end column has its parent's day code
  if (isValidDayCode(v)) { grid.cols[dcCol].dayCode = v; render(); return; }
  render();
  const td = document.querySelector(`.g-dc-cell[data-ci="${dcCol}"]`);
  if (td) { td.classList.add('dc-err'); setTimeout(() => td.classList.remove('dc-err'), 600); }
}
function cancelDayCode() { dcEdit = false; dcBuf = ''; render(); }
/** @param {number} r @param {number} c */
function scrollTo(r, c) {
  /** @type {any} */ (tdAt[r]?.[c])?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
}

// ─── Keyboard ───────────────────────────────────────────────────────────────
/** Keys a power tool keeps from the grid: typing and the editing keys. @param {KeyboardEvent} e */
function toolBlocksKey(e) {
  if (e.altKey) return false;
  if (e.ctrlKey || e.metaKey) return ['v', 'x'].includes(e.key.toLowerCase());
  return e.key.length === 1 || ['Delete', 'Backspace', 'Enter', 'F2', 'F7', 'F8'].includes(e.key);
}

/** The visual timetable or the Fares view is open: the table is hidden, and nothing may change it from the keyboard (review 11). */
export const tableHidden = () => document.body.classList.contains('marey-on') || document.body.classList.contains('fare-on');

/** @param {KeyboardEvent} e */
function onKeyDown(e) {
  if (!grid.active || !editingLine() || tableHidden()) return;
  // A floating box (note, dates, helpers) or a dialog has the keyboard
  if (document.querySelector('.float-box, dialog[open]')) return;
  if (inStopEdit) return; // the name input handles its own keys
  const tag = /** @type {HTMLElement} */ (e.target)?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  // While a power tool is on, only that tool works: no typing, pasting or editing keys (selecting still works)
  if (toolLocksCells() && toolBlocksKey(e)) { e.preventDefault(); return; }
  // Space steps one cell right (Shift+Space left), as Enter steps down (Shift+Enter up), and never scrolls the page (user 2026-12-24, point 4b).
  // On a button or link it is theirs; where a trip number is typed without numbering rules it stays a space. A step is the arrow key's own:
  // it confirms what is typed first, in every row of the table.
  if (e.key === ' ' && !e.ctrlKey && !e.metaKey && !e.altKey && !onButtonOrLink(e)) {
    e.preventDefault();
    if (ixMode || $('grid-ctx').style.display === 'block') return;
    if (!(tnEdit && tnKeyOk(' '))) e = asKey(e, e.shiftKey ? 'ArrowLeft' : 'ArrowRight');
  }
  if (ixMode) { if (e.key === 'Escape') { e.preventDefault(); exitIx(); } return; }
  if ($('grid-ctx').style.display === 'block') { if (e.key === 'Escape') hideCtx(); return; }
  if (inDest) { keyDest(e); return; }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && inStopCol && !inStopEdit) {
    const stop = grid.stops[ancR];
    // Several stops selected: their Quay IDs as a list, a waiting stop once (user 2026-10-30); pasting a list fills rows
    const r0 = Math.min(ancR, endR), r1 = Math.max(ancR, endR);
    if (r1 > r0) {
      const ids = grid.stops.slice(r0, r1 + 1).filter((s) => s.stopId && !s.isDwellArr).map((s) => String(s.stopId));
      if (ids.length) { e.preventDefault(); stopClip = null; void navigator.clipboard?.writeText(ids.join('\n')).catch(() => {}); }
      return;
    }
    if (stop?.stopId) {
      e.preventDefault();
      stopClip = { quayId: String(stop.stopId), name: stop.name };
      void navigator.clipboard?.writeText(String(stop.stopId)).catch(() => {});
    }
    return;
  }
  // Day codes: Ctrl+C on a column's day code, Ctrl+V on another's (user 2026-10-18)
  if ((e.ctrlKey || e.metaKey) && inDC && inFN && grid.cols[dcCol]) {
    const k = e.key.toLowerCase();
    const [a, b] = dcRange();
    if (k === 'c') { e.preventDefault(); const col = grid.cols[a]; fnClip = { note: col.note ?? '', dates: structuredClone(col.dates ?? []), cancelled: structuredClone(col.cancelled ?? []), booking: copyOf(col.booking) }; void navigator.clipboard?.writeText(fnClip.note).catch(() => {}); return; }
    if (k === 'v' && !grid.readOnly && fnClip) {
      e.preventDefault();
      const clip = fnClip;
      /** @param {Set<string>} parts */
      const put = (parts) => {
        for (let ci = a; ci <= b; ci++) {
          const col = grid.cols[ci];
          if (parts.has('note')) col.note = clip.note;
          if (parts.has('dates')) {
            col.dates = structuredClone(clip.dates);
            if (clip.cancelled?.length) col.cancelled = structuredClone(clip.cancelled); else delete col.cancelled;
          }
          if (parts.has('booking')) { if (clip.booking) col.booking = copyOf(clip.booking); else delete col.booking; }
        }
        render();
      };
      if (e.shiftKey) { const at = document.querySelector(`.g-fn-cell[data-ci="${a}"]`)?.getBoundingClientRect(); openPasteSpecial({ kind: 'note-row', x: at?.left ?? 200, y: (at?.bottom ?? 120) + 4, onApply: put }); }
      else put(new Set(['note', 'dates', 'booking']));
      return;
    }
    return;
  }
  if ((e.ctrlKey || e.metaKey) && inDC && !dcEdit && grid.cols[dcCol]) {
    // Several columns: their day codes, in order (user 2026-10-30). Pasting is left to the paste event (onPaste), which
    // reads the clipboard's text: codes copied here and in Excel alike (backlog 102)
    if (e.key.toLowerCase() === 'c') { e.preventDefault(); cellClip = null; const [a, b] = dcRange(); void navigator.clipboard?.writeText(grid.cols.slice(a, b + 1).map((c) => c.dayCode).join('\t')).catch(() => {}); return; }
  }
  if ((e.ctrlKey || e.metaKey) && !editing && !dcEdit && !inStopCol && !inDC && !inTN && !tnEdit && !inLB) {
    if (e.key.toLowerCase() === 'c') { e.preventDefault(); void copySelection(); return; } // also with Caps Lock on (review 42)
    // Paste special (booking spec 2026-10-22): which parts of the cells copied inside Nepos
    if (e.key.toLowerCase() === 'v' && e.shiftKey && !grid.readOnly && cellClip) {
      e.preventDefault();
      const at = document.querySelector(`[data-r="${ancR}"][data-c="${ancC}"]`)?.getBoundingClientRect();
      openPasteSpecial({ kind: 'cell', x: at?.left ?? 200, y: (at?.bottom ?? 120) + 4, onApply: (parts) => pasteCells(parts) });
      return;
    }
    if (e.key.toLowerCase() === 'x' && !grid.readOnly) {
      e.preventDefault();
      // Cut clears the cells that were copied (not those selected when a slow clipboard answers), and only when the copy went through
      const cut = rect();
      void copySelection().then((ok) => { if (ok) { clearRect(cut); render(); } });
      return;
    }
  }
  if (grid.readOnly) { keyReadOnly(e); return; }
  if (inLB) { keyLabel(e); return; }
  if (tnEdit) { keyTripEdit(e); return; }
  if (inTN) { keyTripNav(e); return; }
  if (dcEdit) { keyDayCodeEdit(e); return; }
  if (inDC && inFN) { keyNoteRow(e); return; }
  if (inDC) { keyDayCodeNav(e); return; }
  if (inStopCol) { keyStopCol(e); return; }
  if (editing) { keyEdit(e); return; }
  keyNav(e);
}

/** Is the key pressed on a button or a link: its own keys then (Enter and Space click it). @param {Event} e */
const onButtonOrLink = (e) => !!(/** @type {Element | null} */ (e.target))?.closest?.('button, a[href], [role="button"]');

/** A plain key press standing in for another, with the same target: Space stepping as an arrow key (no Shift: Shift+Space is a step left, not a selection). @param {KeyboardEvent} e @param {string} key @returns {KeyboardEvent} */
function asKey(e, key) {
  return /** @type {KeyboardEvent} */ (/** @type {unknown} */ ({ key, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, target: e.target, preventDefault: () => e.preventDefault(), stopPropagation: () => e.stopPropagation() }));
}

/** Read-only: moving around only; Enter steps down and Space (as an arrow) right, as in an editable table. @param {KeyboardEvent} e */
function keyReadOnly(e) {
  const moves = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1], Enter: [e.shiftKey ? -1 : 1, 0] };
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey || e.altKey || onButtonOrLink(e))) return;
  const m = moves[/** @type {keyof typeof moves} */ (e.key)];
  if (!m) return;
  e.preventDefault();
  if (!grid.cols.length) return;
  setAnchor(ancR + m[0], ancC + m[1]);
  update();
  scrollTo(ancR, ancC);
}

/** @param {KeyboardEvent} e */
function keyStopCol(e) {
  switch (e.key) {
    case 'ArrowUp': e.preventDefault(); if (e.shiftKey) { if (endR > 0) { endR--; render(); } } else if (ancR > 0) { ancR--; endR = ancR; render(); } break;
    case 'ArrowDown': e.preventDefault(); if (e.shiftKey) { if (endR < grid.stops.length - 1) { endR++; render(); } } else if (ancR < grid.stops.length - 1) { ancR++; endR = ancR; render(); } break;
    case 'ArrowRight': e.preventDefault(); if (!grid.cols.length) break; inStopCol = false; ancC = 0; endC = 0; render(); scrollTo(ancR, 0); break;
    case 'Escape': e.preventDefault(); inStopCol = false; render(); break;
    case 'Enter': case 'F2': e.preventDefault(); editStop(ancR); break;
    case 'Delete': case 'Backspace': {
      e.preventDefault();
      // every selected stop (review 44); a waiting stop is two rows and both are emptied
      const rows = new Set();
      for (let r = Math.min(ancR, endR); r <= Math.max(ancR, endR); r++) for (const s of stopRows(r)) rows.add(s);
      for (const s of rows) { s.name = ''; s.stopId = null; }
      if (rows.size) render();
      break;
    }
    default:
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && grid.stops[ancR] && !grid.stops[ancR].isDwellArr) {
        e.preventDefault();
        if (stopTypeHandler) stopTypeHandler(e.key, ancR); else enterStopEdit(ancR, e.key);
      }
  }
}

/** @param {KeyboardEvent} e */
function keyNav(e) {
  const sh = e.shiftKey;
  if (!grid.cols.length || !grid.stops.length) {
    if (e.key === 'ArrowLeft' && grid.stops.length) { e.preventDefault(); inStopCol = true; ancR = clampR(ancR); render(); }
    return;
  }
  switch (e.key) {
    case 'ArrowUp':
      e.preventDefault();
      if (ancR === 0 && !sh) { dcCol = ancC; if (grid.tripRow) inTN = true; else inDC = true; render(); return; }
      if (sh) extend(endR - 1, endC); else setAnchor(ancR - 1, ancC);
      update(); scrollTo(ancR, ancC); break;
    case 'ArrowDown': e.preventDefault(); if (sh) extend(endR + 1, endC); else setAnchor(ancR + 1, ancC); update(); scrollTo(ancR, ancC); break;
    case 'ArrowLeft':
      e.preventDefault();
      if (!sh && ancC === 0) { commitEdit(); commitDayCode(); inDC = false; inStopCol = true; ancR = clampR(ancR); endR = ancR; render(); return; }
      if (sh) extend(endR, endC - 1); else setAnchor(ancR, ancC - 1);
      update(); scrollTo(ancR, ancC); break;
    case 'ArrowRight': e.preventDefault(); if (sh) extend(endR, endC + 1); else setAnchor(ancR, ancC + 1); update(); scrollTo(ancR, ancC); break;
    case 'F2': e.preventDefault(); editStop(ancR); break;
    case 'F7': e.preventDefault(); openNoteOnSelection(ancR, ancC); break;
    case 'F8': e.preventDefault(); openXOnSelection(); break;
    // Enter never opens a time and never deletes one (review 43); on a selected time it is ArrowDown: the marker steps down a row (user 2026-12-23)
    // Plain Enter only; on a focused button or link Enter is theirs (it clicks them)
    // Shift+Enter is the way back: up a row (user 2026-12-24)
    case 'Enter':
      if (e.ctrlKey || e.metaKey || e.altKey || onButtonOrLink(e)) break;
      e.preventDefault(); setAnchor(ancR + (e.shiftKey ? -1 : 1), ancC); update(); scrollTo(ancR, ancC); break;
    case 'Delete': case 'Backspace': e.preventDefault(); clearSelection(); render(); break;
    case '|': e.preventDefault(); grid.cols[ancC].cells[ancR] = { time: '|', dayOffset: 0, suffix: '', interchange: null }; render(); break;
    // + and − step the selection a minute, through the Tidsforskyver (user 2026-10-28)
    case '+': case '-':
      if (e.ctrlKey || e.metaKey || e.altKey || grid.readOnly || activeTool() === 'intervals') break;
      e.preventDefault();
      lastMoved = null; // only what this step moves flashes
      jogStep(e.key === '+' ? 1 : -1);
      flashMoved(e.key === '+' ? 'g-flash-up' : 'g-flash-down');
      break;
    default:
      if (e.key.length === 1 && /\d/.test(e.key) && !e.ctrlKey && !e.metaKey) { e.preventDefault(); startEdit(e.key); }
  }
}

/** @param {KeyboardEvent} e */
function keyEdit(e) {
  switch (e.key) {
    case 'Escape': e.preventDefault(); cancelEdit(); break;
    // The commit and the move are one drawing; each typed key repaints only its cell (backlog 66)
    case 'Enter': case 'ArrowDown': e.preventDefault(); commitEdit(false); setAnchor(ancR + (e.key === 'Enter' && e.shiftKey ? -1 : 1), ancC); update(); scrollTo(ancR, ancC); break;
    case 'ArrowUp': e.preventDefault(); commitEdit(false); setAnchor(ancR - 1, ancC); update(); scrollTo(ancR, ancC); break;
    case 'ArrowRight': e.preventDefault(); commitEdit(false); setAnchor(ancR, ancC + 1); update(); scrollTo(ancR, ancC); break;
    case 'ArrowLeft': e.preventDefault(); commitEdit(false); setAnchor(ancR, ancC - 1); update(); scrollTo(ancR, ancC); break;
    case 'Backspace': e.preventDefault(); editBuf = editBuf.slice(0, -1); update(); break;
    default:
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
        const digits = editBuf.replace(/[apx]/, '').length, hasSuffix = /[apx]$/.test(editBuf);
        if (/\d/.test(e.key) && digits < 4 && !hasSuffix) { e.preventDefault(); editBuf += e.key; update(); }
        else if (/[apx]/i.test(e.key) && digits >= 3 && !hasSuffix) { e.preventDefault(); editBuf += e.key.toLowerCase(); update(); }
      }
  }
}

/**
 * Down from the day-code row: the next row below it, in the same column (like a spreadsheet) — the
 * trip-number row when shown, else the first stop. From the trip-number row (pastTrip): the first stop.
 */
function downFromDayCodes(pastTrip = false) {
  inDC = false;
  if (grid.tripRow && !pastTrip) { inTN = true; render(); return; }
  inTN = false; ancC = dcCol; endC = dcCol; ancR = 0; endR = 0;
  render(); scrollTo(ancR, ancC);
}

/** @param {KeyboardEvent} e */
function keyDayCodeNav(e) {
  switch (e.key) {
    case 'ArrowLeft': e.preventDefault(); if (e.shiftKey) extendDc(dcRangeEnd() - 1); else { dcCol = Math.max(0, dcCol - 1); dcSpanAt = -1; } render(); break;
    case 'ArrowRight': e.preventDefault(); if (e.shiftKey) extendDc(dcRangeEnd() + 1); else { dcCol = Math.min(grid.cols.length - 1, dcCol + 1); dcSpanAt = -1; } render(); break;
    case 'ArrowDown': e.preventDefault(); downFromDayCodes(); break;
    case 'Escape': e.preventDefault(); inDC = false; render(); break;
    case 'F7': e.preventDefault(); openColNotes(); break;
    case 'F8': e.preventDefault(); if (!grid.readOnly) openTripBooking(); break;
    case 'Delete': e.preventDefault(); if (!grid.readOnly) { const run = selectedColRun(); if (run.length > 1) deleteCols(run); else deleteCol(dcCol); } break;
    case 'Enter': e.preventDefault(); dcEdit = true; dcBuf = grid.cols[dcCol].dayCode; render(); break;
    default:
      if (e.key.length === 1 && /[A-Za-z0-9]/.test(e.key) && !e.ctrlKey && !e.metaKey) { e.preventDefault(); dcEdit = true; dcBuf = e.key.toUpperCase(); render(); }
  }
}

/** The moving end of the run (dcCol alone when there is none). */
const dcRangeEnd = () => (dcSpanAt === dcCol ? dcEnd : dcCol);

/** Keys in the note row (user 2026-10-21): arrows (Shift for several), Enter or F7 edits the notes, down to the day codes. @param {KeyboardEvent} e */
function keyNoteRow(e) {
  switch (e.key) {
    case 'ArrowLeft': e.preventDefault(); if (e.shiftKey) extendDc(dcRangeEnd() - 1); else { dcCol = Math.max(0, dcCol - 1); dcSpanAt = -1; } render(); break;
    case 'ArrowRight': e.preventDefault(); if (e.shiftKey) extendDc(dcRangeEnd() + 1); else { dcCol = Math.min(grid.cols.length - 1, dcCol + 1); dcSpanAt = -1; } render(); break;
    case 'ArrowDown': e.preventDefault(); inFN = false; render(); break;
    case 'Escape': e.preventDefault(); inDC = false; render(); break;
    case 'Enter': case 'F7': e.preventDefault(); if (!grid.readOnly) openColNotes(); break;
    case 'F8': e.preventDefault(); if (!grid.readOnly) openTripBooking(); break;
    default: if (e.key.length === 1) e.preventDefault(); // typing here does not change a day code
  }
}

/** @param {KeyboardEvent} e */
function keyDayCodeEdit(e) {
  switch (e.key) {
    case 'Escape': e.preventDefault(); cancelDayCode(); break;
    case 'Enter': e.preventDefault(); commitDayCode(); break;
    case 'ArrowLeft': e.preventDefault(); commitDayCode(); dcCol = Math.max(0, dcCol - 1); render(); break;
    case 'ArrowRight': e.preventDefault(); commitDayCode(); dcCol = Math.min(grid.cols.length - 1, dcCol + 1); render(); break;
    case 'ArrowDown': e.preventDefault(); commitDayCode(); downFromDayCodes(); break;
    case 'Backspace': e.preventDefault(); dcBuf = dcBuf.slice(0, -1); render(); break;
    default:
      if (e.key.length === 1 && /[A-Za-z0-9]/.test(e.key) && !e.ctrlKey && !e.metaKey) { e.preventDefault(); dcBuf += e.key.toUpperCase(); render(); }
  }
}

// ─── Clipboard ──────────────────────────────────────────────────────────────
/** @returns {Promise<boolean>} whether the text reached the clipboard */
async function copySelection() {
  const { r1, r2, c1, c2 } = rect();
  const lines = [];
  /** @type {any[][]} */
  const cells = [];
  for (let r = r1; r <= r2; r++) {
    const row = [];
    /** @type {any[]} */
    const whole = [];
    for (let c = c1; c <= c2; c++) { const cell = grid.cols[c]?.cells[r]; row.push(cell ? cell.time + (cell.suffix || '') : ''); whole.push(copyOf(cell)); }
    lines.push(row.join('\t'));
    cells.push(whole);
  }
  // Inside Nepos the whole cell comes along (booking spec 2026-10-22); the text is for other programs
  cellClip = { text: lines.join('\n'), cells };
  try { await navigator.clipboard.writeText(lines.join('\n')); return true; } catch { return false; /* the clipboard is not available or refused */ }
}

/** The cells copied last with Ctrl+C, whole (time, a/p, x, booking, note, dates), and the text that went with them. */
let cellClip = /** @type {{ text: string, cells: any[][] } | null} */ (null);
/** @param {string} s */
const sameText = (s) => !!cellClip && s.replace(/\r\n/g, '\n').replace(/\n+$/, '') === cellClip.text.replace(/\n+$/, '');

/**
 * One paste for every block of times (backlog 102, spec 2026-11-04): where it goes follows Excel's rule — repeated over a
 * selection that is a whole multiple of the block (one cell: filling the selection), else once from the selection's
 * top-left cell, adding the rows and columns it needs (asking above 50). `put` writes the block's cell (sr, sc) at (r, c);
 * a block's generated columns are never written to, but still take their place. Then the area written is selected and
 * the table drawn once.
 * @param {{ rows: number, cols: number, usedRows?: number, usedCols?: number }} src the block's size; `used*` how much of it grows the table
 * @param {(r: number, c: number, sr: number, sc: number) => void} put
 * @param {() => void} [beforeDraw] run after the cells are written and before the table is drawn
 * @returns {boolean} false when nothing was pasted (nothing to paste, or the user said no to the new rows and columns)
 */
function pasteBlock(src, put, beforeDraw) {
  const { r1, r2, c1, c2 } = rect();
  const plan = pastePlan(src, { r0: r1, r1: r2, c0: c1, c1: c2 }, { rows: grid.stops.length, cols: grid.cols.length });
  if (!plan || !growGrid(plan.addRows, plan.addCols)) return false;
  for (let r = plan.r0; r <= plan.r1; r++) {
    for (let c = plan.c0; c <= plan.c1; c++) if (!locked(c)) put(r, c, (r - plan.r0) % src.rows, (c - plan.c0) % src.cols);
  }
  ancR = plan.r0; endR = plan.r1; ancC = plan.c0; endC = plan.c1;
  beforeDraw?.();
  render();
  return true;
}

/**
 * Put the copied cells where the selection says (pasteBlock), only the given parts: times (time and day offset),
 * boarding (a/p), booking (x: request stop or booking), notes (note and dates). Parts other than times go only onto times.
 * @param {Set<string>} parts
 */
function pasteCells(parts) {
  const clip = cellClip;
  if (!clip || grid.readOnly || !clip.cells.length || !clip.cells[0].length) return;
  /** @type {[number, number][]} */
  const put = [];
  pasteBlock({ rows: clip.cells.length, cols: clip.cells[0].length }, (r, c, sr, sc) => { putCell(grid.cols[c], r, clip.cells[sr][sc], parts); put.push([c, r]); },
    () => { for (const [c, r] of put) stripConfirmedEnd(c, r); });
}

/** One copied cell onto a cell (see pasteCells). @param {any} col @param {number} r @param {any} src @param {Set<string>} parts */
function putCell(col, r, src, parts) {
  if (parts.has('times')) {
    if (!src?.time) { col.cells[r] = null; return; }
    const prev = col.cells[r];
    // the cell that is pasted over keeps its own interchange: the copy's points at cells of its own table (review 13)
    col.cells[r] = { ...(prev && prev.time !== '|' && src.time !== '|' ? prev : {}), time: src.time, dayOffset: src.dayOffset || 0, suffix: prev?.suffix ?? '', interchange: prev && prev.time !== '|' && src.time !== '|' ? prev.interchange ?? null : null };
    if (src.time === '|') { col.cells[r] = { time: '|', dayOffset: 0, suffix: '', interchange: null }; return; }
  }
  const cell = col.cells[r];
  if (!cell?.time || cell.time === '|') return;
  if (parts.has('boarding')) cell.suffix = src?.suffix ?? '';
  if (parts.has('booking')) {
    if (src?.req) cell.req = true; else delete cell.req;
    if (src?.booking) cell.booking = copyOf(src.booking); else delete cell.booking;
  }
  if (parts.has('notes')) {
    if (src?.note) cell.note = src.note; else delete cell.note;
    if (src?.dates?.length) cell.dates = copyOf(src.dates); else delete cell.dates;
  }
}

/**
 * Day codes onto the selected columns of the day-code row, by the same rule (backlog 102): one code fills the selection,
 * several are repeated or pasted once from the first selected column, adding columns at the right. Nothing happens
 * unless every entry is a day code.
 * @param {string} text what is on the clipboard: tab- or line-separated codes, from Nepos or Excel
 */
function pasteDayCodes(text) {
  const list = dayCodeList(text);
  if (!list) return;
  const [a, b] = dcRange();
  const plan = pastePlan({ rows: 1, cols: list.length }, { r0: 0, r1: 0, c0: a, c1: b }, { rows: 1, cols: grid.cols.length });
  if (!plan || !growGrid(0, plan.addCols)) return;
  for (let c = plan.c0; c <= plan.c1; c++) if (!locked(c)) grid.cols[c].dayCode = list[(c - plan.c0) % list.length];
  dcCol = plan.c0; dcSpanAt = plan.c0; dcEnd = plan.c1;
  render();
}

/** The stop copied last with Ctrl+C (its name comes along when the same Quay ID is pasted). */
let stopClip = /** @type {{ quayId: string, name: string } | null} */ (null);

/** A Quay ID pasted on a stop row becomes that row's stop, with its name. @param {string} id */
function pasteStop(id) {
  if (!NSR_QUAY_PATTERN.test(id) || !grid.stops[ancR] || grid.readOnly) return;
  const info = quayInfo.has(id) ? quayInfo.get(id) : undefined;
  const name = stopClip?.quayId === id ? stopClip.name : info?.stopPlaceName ?? '';
  if (!name) grid.stops[ancR].name = ''; // the lookup fills it in
  setStopOnRow(ancR, { quayId: id, name, info });
}

/** Paste uses the paste event, so the browser never asks for clipboard permission. @param {ClipboardEvent} e */
function onPaste(e) {
  if (!grid.active || grid.readOnly || !editingLine() || tableHidden() || inStopEdit || toolLocksCells() || document.querySelector('dialog[open]')) return;
  // Only into the times and the day codes: never while the note row, the trip-number row or a box has the keyboard
  if ((inDC && inFN) || dcEdit || inTN || tnEdit || inLB || inDest || document.querySelector('.float-box')) return;
  const tag = /** @type {HTMLElement} */ (e.target)?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;
  const text = e.clipboardData?.getData('text');
  if (!text) return;
  e.preventDefault();
  if (editing) { editing = false; editBuf = ''; } // the paste wins over a time half typed: it must not be committed over (or empty) what was pasted (review 10)
  // The day-code row: the codes in the text (copied here or in Excel), by the same rule as times (backlog 102). Times copied
  // in Nepos are never day codes, though 1234 is both (a day-code copy clears that copy, so the newer one wins)
  if (inDC) { if (!sameText(text)) pasteDayCodes(text); return; }
  // What Nepos copied itself: the whole cells
  if (!inStopCol && sameText(text)) { pasteCells(new Set(['times', 'boarding', 'booking', 'notes'])); return; }
  if (inStopCol) {
    // A list of stops (user 2026-10-18): every Quay ID in the text, in order, from any text, CSV or sloppy JSON
    const ids = text.match(/NSR:Quay:\d+/g) ?? [];
    if (ids.length > 1) pasteStopList(ids); else pasteStop(text.trim());
    return;
  }
  // Text from Excel (backlog 102): one time onto many cells, a block repeated over a bigger selection, a block that hangs over
  // the edge adds the columns and rows it needs (user 2026-10-19), as in Excel — as far as it holds times (or |): pasted
  // junk adds nothing. '' = an empty cell (clears its target), false = not a time (leaves its target), undefined = a short row.
  /** @type {any[][]} */
  const block = textBlock(text).map((row) => row.map((v) => { const s = v.trim(); return s ? (parseCellInput(s) ?? false) : ''; }));
  let cols = 0, usedRows = 0, usedCols = 0;
  block.forEach((row, dr) => { cols = Math.max(cols, row.length); row.forEach((p, dc) => { if (p) { usedRows = dr + 1; usedCols = Math.max(usedCols, dc + 1); } }); });
  if (!usedRows && !block.some((row) => row.includes(''))) { // nothing reads as a time: nothing changes, and one message says how many cells were left out (click test 41)
    const notTimes = block.flat().filter((p) => p === false).length;
    if (notTimes) showMessage(t('pasteSkipped', notTimes));
    return;
  }
  let skipped = 0;
  /** @type {[number, number][]} the cells a time was pasted into */
  const pasted = [];
  const done = pasteBlock({ rows: block.length, cols, usedRows, usedCols }, (r, c, sr, sc) => {
    const p = block[sr][sc];
    if (p === false) skipped++; // text that is not a time: the cell keeps its time
    if (p === undefined || p === false) return;
    const col = grid.cols[c];
    if (p === '') { col.cells[r] = null; return; }
    const cell = { ...p }; // one copy per cell: a repeated block never shares one object
    const prev = col.cells[r];
    if (prev && cell.time !== '|') cell.dayOffset = offsetFor(col, r, cell.time, prev.dayOffset);
    cell.interchange = prev && cell.time !== '|' ? prev.interchange ?? null : null; // a time pasted over one keeps its interchange, as a typed one does (review 13)
    // A pasted time keeps the cell's note and dates, as a typed one does; a and p only on the stops in between (clearEndMarks)
    if (prev && cell.time !== '|') keepMarks(prev, cell);
    col.cells[r] = cell;
    pasted.push([c, r]);
  }, () => { for (const [c, r] of pasted) stripConfirmedEnd(c, r); }); // a pasted time is a confirmed one: decided before the drawing
  if (done && skipped) showMessage(t('pasteSkipped', skipped)); // no silent skipping (review 41)
}

/**
 * Add rows at the bottom and columns at the right, asking first when a paste would add more than 50 of either.
 * @param {number} rows @param {number} cols
 * @returns {boolean} false when the user said no
 */
function growGrid(rows, cols) {
  if ((rows > 50 || cols > 50) && !confirm(t('pasteGrowConfirm', rows, cols))) return false;
  for (let i = 0; i < rows; i++) {
    grid.stops.push({ name: '', stopId: null, bold: false, sep: false, isDwellArr: false, price: null });
    for (const col of grid.cols) { col.cells.push(null); col.dests.push(null); }
  }
  for (let i = 0; i < cols; i++) grid.cols.push({ dayCode: grid.cols[grid.cols.length - 1]?.dayCode ?? '', uid: crypto.randomUUID(), note: '', dates: [], cells: grid.stops.map(() => null), dest: null, dests: grid.stops.map(() => null) });
  return true;
}

/**
 * Pasted stops, from the selected stop row down (Excel logic, user 2026-10-18): each row gets the next Quay; rows
 * are added as needed; the times stay where they are. Names come from NSR (looked up when not known yet).
 * @param {string[]} ids
 */
function pasteStopList(ids) {
  if (grid.readOnly || !grid.stops[ancR]) return;
  // The rows each Quay goes to: a waiting stop (arrival and departure row) is one stop, so both its rows get it
  /** @type {number[][]} */
  const targets = [];
  let r = grid.stops[ancR - 1]?.isDwellArr ? ancR - 1 : ancR, extra = 0;
  for (let i = 0; i < ids.length; i++) {
    if (r >= grid.stops.length + extra) { targets.push([r]); r++; extra++; continue; }
    if (grid.stops[r]?.isDwellArr && r + 1 < grid.stops.length) { targets.push([r, r + 1]); r += 2; } else { targets.push([r]); r++; }
  }
  if (!growGrid(extra, 0)) return;
  ids.forEach((id, i) => {
    for (const ri of targets[i]) {
      const stop = grid.stops[ri];
      stop.stopId = id;
      const known = quayInfo.get(id)?.stopPlaceName;
      if (known) stop.name = known; // not known yet: looked up below; one NSR does not know keeps the row's name
    }
  });
  const first = quayInfo.get(ids[0]);
  if (first) for (const fn of stopInfoListeners) fn(first);
  render();
  const missing = ids.filter((id) => !quayInfo.has(id));
  if (!missing.length) return;
  loadQuays(missing).then(() => {
    const info0 = quayInfo.get(ids[0]);
    if (info0 && !first) for (const fn of stopInfoListeners) fn(info0);
    for (const id of missing) {
      const name = quayInfo.get(id)?.stopPlaceName;
      if (name) for (const stop of grid.stops) if (stop.stopId === id) stop.name = name;
    }
    if (inStopEdit) { updateStopMarks(); return; }
    render();
  });
}

/** The days of the open period (its calendars). */
function periodDays() {
  const rs = app.routeState;
  const per = rs?.periods?.find((/** @type {any} */ p) => p.id === rs.activePer);
  const cals = (per?.calendarIds ?? []).map((/** @type {string} */ id) => app.calendars.find((c) => c.id === id)).filter(Boolean);
  return unionDays(/** @type {any[]} */ (cals));
}

/**
 * The date picker for a trip (its own dates on top of its calendars and day code) or a single time
 * (on top of the trip's days).
 * @param {'col' | 'cell'} type @param {number} ri @param {number} ci
 */
export function openDates(type, ri, ci) {
  const col = grid.cols[ci];
  const at = type === 'col' ? col : col?.cells[ri];
  if (!at || grid.readOnly) return;
  const base = type === 'col' ? tripDays(periodDays(), { dayCode: col.dayCode }) : tripDays(periodDays(), col);
  const anchor = /** @type {HTMLElement | null} */ (document.querySelector(type === 'col' ? `.g-dc-cell[data-ci="${ci}"]` : `[data-r="${ri}"][data-c="${ci}"]`));
  const r = anchor?.getBoundingClientRect();
  openDatePicker({
    x: r?.left ?? 200, y: (r?.bottom ?? 160) + 4, title: t(type === 'col' ? 'dpTitleCol' : 'dpTitleCell'), base, dates: at.dates ?? [],
    removeOnly: type === 'cell', // a single time can only be switched off (user 2026-10-18)
    withCancel: type === 'col', cancelled: type === 'col' ? col.cancelled ?? [] : [], // only a whole trip can be cancelled (backlog 144)
    onApply: (dates, cancelled) => {
      at.dates = dates;
      if (type === 'col') { if (cancelled.length) col.cancelled = cancelled; else delete col.cancelled; }
      render();
    },
  });
}

/**
 * The times a click in the note box edits (backlog 119): the selected times with a time in them; empty when the selection
 * is a stop, a day code, the note row or a destination (the caller then takes the times that carry the letter).
 * @returns {{ ri: number, ci: number }[]}
 */
export function selectedTimes() {
  if (inDC || inStopCol || inDest) return [];
  const { r0, r1, c0, c1 } = selRect();
  /** @type {{ ri: number, ci: number }[]} */
  const out = [];
  for (let ci = c0; ci <= c1; ci++) for (let ri = r0; ri <= r1; ri++) {
    const cell = grid.cols[ci]?.cells[ri];
    if (cell && cell.time && cell.time !== '|') out.push({ ri, ci });
  }
  return out;
}

/**
 * The date picker for times (a row of the note box): the dates are set on all of them; they can only be switched off, as
 * with one time.
 * @param {{ ri: number, ci: number }[]} at @param {any[]} dates what the picker starts from
 */
export function openDatesOnTimes(at, dates) {
  const first = at[0];
  const col = first && grid.cols[first.ci];
  if (!col || grid.readOnly) return;
  const r = document.querySelector(`[data-r="${first.ri}"][data-c="${first.ci}"]`)?.getBoundingClientRect();
  openDatePicker({
    x: r?.left ?? 200, y: (r?.bottom ?? 160) + 4, title: t('dpTitleCell'), base: tripDays(periodDays(), col), dates, removeOnly: true,
    onApply: (picked) => {
      for (const { ri, ci } of at) { const cell = grid.cols[ci]?.cells[ri]; if (cell) cell.dates = picked.map((d) => ({ ...d })); }
      render();
    },
  });
}

/** The day offset of the selected times, asked for in a small prompt (the note box and the context menu). @param {number} r @param {number} c */
export function editDayOffset(r = ancR, c = ancC) {
  if (grid.readOnly) return;
  const cell = grid.cols[c]?.cells[r];
  if (!cell || !cell.time || cell.time === '|') return;
  const val = prompt(t('dayOffsetPrompt'), String(cell.dayOffset || 0));
  if (val === null) return;
  const n = parseInt(val, 10);
  if (isNaN(n) || n < 0) return;
  const { r1, r2, c1, c2 } = rect();
  for (let rr = r1; rr <= r2; rr++) for (let cc = c1; cc <= c2; cc++) {
    const cl = grid.cols[cc].cells[rr];
    if (cl && cl.time && cl.time !== '|') cl.dayOffset = n;
  }
  render();
}

/** The maximum wait of a guaranteed interchange on a time. @param {number} r @param {number} c */
export function editMaxWait(r, c) {
  const ix = grid.cols[c]?.cells[r]?.interchange;
  if (!ix || ix.type !== 'guaranteed' || grid.readOnly) return;
  const w = askMaxWait(ix.maxWait ?? 5);
  if (w !== null) { ix.maxWait = w; render(); }
}

/** The request stop / booking window for the selected times (the note box). */
export function editXOnSelection() { openXOnSelection(); }

/** The booking window of one trip (the note box). @param {number} ci */
export function editTripBooking(ci) { openTripBooking([ci, ci]); }

// ─── Context menu ───────────────────────────────────────────────────────────
/** The selected rectangle of time cells. */
function selRect() {
  return { r0: Math.min(ancR, endR), r1: Math.max(ancR, endR), c0: Math.min(ancC, endC), c1: Math.max(ancC, endC) };
}

/**
 * Whether a time is its trip's first or last stop (the first or last time in the column): there a and p are either
 * impossible or say nothing — only the stops in between can have them (user 2026-10-27). @param {number} r @param {number} c
 */
function isTripEnd(r, c) {
  const cells = grid.cols[c]?.cells ?? [];
  const timedAt = (/** @type {number} */ i) => !!cells[i]?.time && cells[i].time !== '|';
  let first = -1, last = -1;
  for (let i = 0; i < cells.length; i++) if (timedAt(i)) { if (first < 0) first = i; last = i; }
  return r === first || r === last;
}

/** The selected times that can have a or p: not a trip's first or last stop. */
function markableInSelection() {
  const { r0, r1, c0, c1 } = selRect();
  const out = [];
  for (let c = c0; c <= c1; c++) for (let r = r0; r <= r1; r++) {
    const cell = locked(c) ? null : grid.cols[c]?.cells[r];
    if (cell && cell.time && cell.time !== '|' && !isTripEnd(r, c)) out.push(cell);
  }
  return out;
}

/** The timed cells (not |) in the selection. */
function timedInSelection() {
  const { r0, r1, c0, c1 } = selRect();
  const out = [];
  for (let c = c0; c <= c1; c++) for (let r = r0; r <= r1; r++) {
    const cell = locked(c) ? null : grid.cols[c]?.cells[r];
    if (cell && cell.time && cell.time !== '|') out.push(cell);
  }
  return out;
}

/**
 * The note box for the selected times (user 2026-10-18): one note on every time in the selection, or on the one
 * cell when only one is selected.
 * @param {number} r @param {number} c the cell the box opens at
 */
function openNoteOnSelection(r, c) {
  const { r0, r1, c0, c1 } = selRect();
  /** @type {{ ri: number, ci: number }[]} */
  const cells = [];
  for (let ci = c0; ci <= c1; ci++) for (let ri = r0; ri <= r1; ri++) {
    const cell = grid.cols[ci]?.cells[ri];
    if (cell && cell.time && cell.time !== '|') cells.push({ ri, ci });
  }
  if (cells.length > 1) openFnEditor('cell', cells[0].ri, cells[0].ci, cells);
  else openFnEditor('cell', r, c);
}

/** A deep copy, so cells never share one booking object. @param {any} b */
const copyOf = (b) => (b ? JSON.parse(JSON.stringify(b)) : null);

/**
 * The x window on the selected times (booking spec 2026-10-22): one choice for all of them. A new booking starts as a
 * copy of the trip's, else the line's.
 */
function openXOnSelection() {
  if (grid.readOnly) return;
  const cells = timedInSelection();
  if (!cells.length) return;
  const at = document.querySelector(`[data-r="${ancR}"][data-c="${ancC}"]`)?.getBoundingClientRect();
  openXWindow({
    req: !!cells[0].req, booking: cells[0].booking ?? null, startFrom: grid.cols[ancC]?.booking ?? app.routeState?.booking ?? null,
    x: at?.left ?? 200, y: (at?.bottom ?? 120) + 4,
    onApply: ({ req, booking }) => {
      for (const c of cells) {
        if (req) c.req = true; else delete c.req;
        if (booking) c.booking = copyOf(booking); else delete c.booking;
      }
      render();
    },
  });
}

/** The trip booking of the note row's selected columns (a trip has a booking, never a request stop). */
function openTripBooking(range = dcRange()) {
  const [a, b] = range;
  const at = document.querySelector(`.g-fn-cell[data-ci="${a}"]`)?.getBoundingClientRect();
  openBookingForm({
    booking: grid.cols[a]?.booking ?? null, startFrom: app.routeState?.booking ?? null, allowReq: false, title: t('bkTrip'),
    x: at?.left ?? 200, y: (at?.bottom ?? 120) + 4,
    onApply: ({ booking }) => {
      for (let ci = a; ci <= b; ci++) { const col = grid.cols[ci]; if (!col || col.virt) continue; if (booking) col.booking = copyOf(booking); else delete col.booking; }
      render();
    },
  });
}

/** What "Interpoler tider" would fill: per column of the selection (a single cell: the whole column). */
function interpolationFills() {
  const { r0, r1, c0, c1 } = selRect();
  const single = r0 === r1 && c0 === c1;
  /** @type {{ ci: number, ri: number, cell: any }[]} */
  const out = [];
  for (let c = c0; c <= c1; c++) {
    if (!grid.cols[c]) continue;
    for (const f of interpolateSpan(grid, c, single ? 0 : r0, single ? grid.stops.length - 1 : r1, posOf)) out.push({ ci: c, ...f });
  }
  return out;
}

/** @param {number} x @param {number} y @param {boolean} [isDC] */
function showCtx(x, y, isDC = false) {
  if (toolLocksCells()) return; // no menus while a power tool is on (the Tidsforskyver leaves them)
  const isStop = ctxIsStop && !isDC;
  $('gctx-time').style.display = !isStop && !isDC ? '' : 'none';
  $('gctx-stop').style.display = isStop ? '' : 'none';
  $('gctx-dc').style.display = isDC ? '' : 'none';
  $('gctx-fn').style.display = 'none';
  $('gctx-view').style.display = 'none';
  $('gctx-dest').style.display = 'none';
  // Several selected: delete them all from here too (user 2026-10-26: the × alone was hard to find)
  $('gc-del-cols').className = 'gci red' + (selectedColRun().length > 1 ? '' : ' dis');
  $('gc-del-rows').className = 'gci red' + (selectedRowRun().length > 1 ? '' : ' dis');
  if (!isStop && !isDC && ctxC >= 0 && ctxC < grid.cols.length) {
    const cell = grid.cols[ctxC].cells[ctxR];
    const timed = !!(cell && cell.time && cell.time !== '|'), withIx = timed && !!cell.interchange;
    const ixOk = timed && !withIx && !inBlock(ctxC);
    $('gc-ix-g').className = 'gci' + (ixOk ? '' : ' dis');
    $('gc-ix-s').className = 'gci' + (ixOk ? '' : ' dis');
    $('gc-ix-del').className = 'gci red' + (withIx ? '' : ' dis');
    $('gc-ix-wait').className = 'gci' + (withIx && cell.interchange.type === 'guaranteed' ? '' : ' dis');
    // Boarding restrictions: ticked when every timed cell in the selection has it
    const timedSel = timedInSelection();
    const sfx = timedSel.map((c) => c.suffix || '');
    // a and p: only on the stops in between (a trip's first and last stop are left out)
    const markable = markableInSelection().map((c) => c.suffix || '');
    for (const [k, key] of /** @type {[string, string][]} */ ([['a', 'ctxSfxA'], ['p', 'ctxSfxP'], ['x', 'ctxSfxX']])) {
      const list = k === 'x' ? sfx : markable;
      const on = k === 'x' ? timedSel.length > 0 && timedSel.every((c) => c.req || c.booking) : list.length > 0 && list.every((v) => v === k);
      $(`gc-sfx-${k}`).textContent = (on ? '✓ ' : '    ') + t(k === 'x' ? 'ctxXWindow' : key);
      $(`gc-sfx-${k}`).className = 'gci' + (list.length ? '' : ' dis');
    }
    $('gc-sfx-none').className = 'gci' + (sfx.some((v) => v) ? '' : ' dis');
    // Interpolating: between the times inside the selection (one cell selected: its whole column)
    $('gc-interp').className = 'gci' + (interpolationFills().length ? '' : ' dis');
    // Filling the missing | is for the whole table, whatever is selected (backlog 169)
    $('gc-pipes').className = 'gci' + (missingPasses(grid).length ? '' : ' dis');
    // Extrapolation by speed is hidden (user test 2026-10-17); the code stays for later
    $('gc-extrap-fwd').style.display = 'none';
    $('gc-extrap-bwd').style.display = 'none';
  } else if (isStop) {
    const stop = grid.stops[ctxStopRow];
    $('gc-bold').textContent = (stop.bold ? '✓ ' : '    ') + t('ctxBold');
    $('gc-sep').textContent = (stop.sep ? '✓ ' : '    ') + t('ctxSep');
  }
  const m = $('grid-ctx');
  m.style.display = 'block';
  placeMenu(m, x, y); // inside the window, also near its bottom and right edge
}
/**
 * One of the small menus of the note row (backlog 148): the note, dates and booking of the selected columns ('gctx-fn'), or the
 * rows that can be shown ('gctx-view', ticked when shown).
 * @param {'gctx-fn' | 'gctx-view'} panel @param {number} x @param {number} y
 */
function showPanel(panel, x, y) {
  if (toolLocksCells() || grid.readOnly) return;
  for (const id of ['gctx-time', 'gctx-stop', 'gctx-dc', 'gctx-fn', 'gctx-view', 'gctx-dest']) $(id).style.display = id === panel ? '' : 'none';
  if (panel === 'gctx-view') {
    const on = (/** @type {boolean} */ v) => (v ? '✓ ' : '    ');
    $('gc-tripno').textContent = on(!!grid.tripRow) + t('ctxTripShow');
    $('gc-labels').textContent = on(!!grid.labelRow) + t('ctxLabelsShow');
    $('gc-vehicles').textContent = on(!!grid.vehicleRow) + t('ctxVehiclesShow');
  }
  if (panel === 'gctx-fn') $('gc-fn-clear').className = 'gci red' + (selectedAnnotated() ? '' : ' dis');
  const m = $('grid-ctx');
  m.style.display = 'block';
  placeMenu(m, x, y);
}
/** Does any selected column of the note row have a note, dates, cancelled days or a booking? */
function selectedAnnotated() {
  const [a, b] = dcRange();
  return grid.cols.slice(a, b + 1).some((/** @type {any} */ c) => !c.virt && (c.note || c.dates?.length || c.cancelled?.length || c.booking));
}
function hideCtx() {
  const m = $('grid-ctx');
  if (m) m.style.display = 'none';
  ctxIsStop = false;
}

// ─── Insert / delete ────────────────────────────────────────────────────────
/** @param {number} at */
function insertCol(at) {
  while (locked(at)) at++; // not inside a block: after its end
  grid.cols.splice(at, 0, { dayCode: '', uid: crypto.randomUUID(), note: '', dates: [], cells: grid.stops.map(() => null), dest: null, dests: grid.stops.map(() => null) });
  for (const col of grid.cols) for (const cell of col.cells) if (cell && cell.interchange && cell.interchange.targetC >= at) cell.interchange.targetC++;
  if (!inDC) { if (ancC >= at && grid.cols.length > 1) ancC++; if (endC >= at && grid.cols.length > 1) endC++; } else if (dcCol >= at) dcCol++;
  ancC = clampC(ancC); endC = clampC(endC);
  render();
}
/** @param {number} at */
function insertRow(at) {
  rowChanges++;
  grid.stops.splice(at, 0, { name: '', stopId: null, bold: false, sep: false, isDwellArr: false, price: null });
  for (const col of grid.cols) { col.cells.splice(at, 0, null); col.dests.splice(at, 0, null); }
  for (const col of grid.cols) for (const cell of col.cells) if (cell && cell.interchange && cell.interchange.targetR >= at) cell.interchange.targetR++;
  // The new row's stop cell is selected, so the map pane offers to find its stop at once; Enter or
  // F2 names it (user test 2026-10-16: no name box popping up)
  inDC = false; inStopEdit = false; inStopCol = true; ancR = at; endR = at;
  render();
}

/** Add an empty stop row at a position and select it (adding a stop from the map). @param {number} at */
export function addStopRowAt(at) {
  if (grid.readOnly) return;
  insertRow(Math.max(0, Math.min(grid.stops.length, at)));
}
/** Put new columns right after column ci; interchanges to later columns move with them. @param {number} ci @param {any[]} cols */
function insertColumnsAfter(ci, cols) {
  if (!cols.length) return;
  while (locked(ci + 1)) ci++; // after a block's end
  for (const c of cols) { delete c.block; delete c.virt; delete c.of; } // a copy of a parent is a trip, not a block
  for (const c of cols) for (const cell of c.cells ?? []) if (cell?.hubLink) delete cell.hubLink; // a copy is another trip: no knutepunkt link
  for (const col of grid.cols) for (const cell of col.cells) if (cell?.interchange && cell.interchange.targetC > ci) cell.interchange.targetC += cols.length;
  grid.cols.splice(ci + 1, 0, ...cols);
  if (ancC > ci) ancC += cols.length;
  if (endC > ci) endC += cols.length;
  if (dcCol > ci) dcCol += cols.length;
  inDC = false;
  render();
}

/** The selected run of columns in the day-code row (several: Shift+click or Shift+arrows), else none. */
function selectedColRun() {
  if (!inDC || inFN || dcSpanAt !== dcCol) return [];
  const [a, b] = dcRange();
  const out = [];
  for (let ci = a; ci <= b; ci++) out.push(ci);
  return out;
}
/** The selected run of stops (Shift+click or Shift+arrows in the stop column), else none. */
function selectedRowRun() {
  if (!inStopCol) return [];
  const out = [];
  for (let ri = Math.min(ancR, endR); ri <= Math.max(ancR, endR); ri++) out.push(ri);
  return out;
}

/**
 * Delete several columns after one question (backlog 74). A block's band and end columns are skipped; a parent takes
 * its block along. @param {number[]} list
 */
function deleteCols(list) {
  const real = list.filter((ci) => !locked(ci));
  if (!real.length) return;
  if (real.length > 1 ? !confirm(t('confirmDelCols', real.length)) : grid.cols[real[0]].cells.some((/** @type {any} */ c) => c !== null) && !confirm(t('confirmDelCol'))) return;
  for (const ci of real.sort((a, b) => b - a)) dropCol(ci);
  inDC = false;
  render();
}

/** Delete several rows after one question. @param {number[]} list */
function deleteRows(list) {
  if (list.length > 1 ? !confirm(t('confirmDelRows', list.length)) : grid.cols.some((col) => col.cells[list[0]] !== null) && !confirm(t('confirmDelRow'))) return;
  for (const ri of [...list].sort((a, b) => b - a)) dropRow(ri);
  ancR = clampR(Math.min(ancR, endR)); endR = ancR;
  render();
}

/** @param {number} ci */
function deleteCol(ci) {
  if (locked(ci)) return;
  if (grid.cols[ci].cells.some((/** @type {any} */ c) => c !== null) && !confirm(t('confirmDelCol'))) return;
  dropCol(ci);
  render();
}
/** Remove a column; interchanges to it go, to later ones move along. @param {number} ci */
function dropCol(ci) {
  grid.cols.splice(ci, 1);
  for (const col of grid.cols) for (const cell of col.cells) {
    if (cell && cell.interchange) {
      if (cell.interchange.targetC === ci) cell.interchange = null;
      else if (cell.interchange.targetC > ci) cell.interchange.targetC--;
    }
  }
  ancC = clampC(ancC); endC = clampC(endC);
  if (inDC) dcCol = clampC(dcCol);
}
/** @param {number} ri */
function deleteRow(ri) {
  if (grid.cols.some((col) => col.cells[ri] !== null) && !confirm(t('confirmDelRow'))) return;
  dropRow(ri);
  render();
}

/** @param {number} ri */
function dropRow(ri) {
  rowChanges++;
  // The departure row of a dwell stop goes: its arrival row is an ordinary stop again
  if (grid.stops[ri - 1]?.isDwellArr) grid.stops[ri - 1].isDwellArr = false;
  grid.stops.splice(ri, 1);
  for (const col of grid.cols) { col.cells.splice(ri, 1); col.dests.splice(ri, 1); }
  for (const col of grid.cols) for (const cell of col.cells) {
    if (cell && cell.interchange) {
      if (cell.interchange.targetR === ri) cell.interchange = null;
      else if (cell.interchange.targetR > ri) cell.interchange.targetR--;
    }
  }
  ancR = clampR(ancR); endR = clampR(endR); // the caller draws: deleting several rows draws once (review 45)
}

/** Wire keyboard, paste and the context menu once at start-up. */
let documentWired = false;

export function initGrid() {
  // Clicks in the grid prevent the default (no text selection), so they never move focus: take the
  // keyboard back from a field outside the grid (the map pane's search box) here.
  document.addEventListener('mousedown', (e) => {
    const target = /** @type {HTMLElement} */ (e.target);
    const el = document.activeElement;
    if (target.closest?.('#tbl') && el instanceof HTMLElement && el !== document.body && !el.closest('#tbl')) el.blur();
  }, true);
  // Page-wide listeners only once, also when tests reload the page markup; the menu items below
  // belong to the markup and are wired on every call.
  if (!documentWired) {
    documentWired = true;
    document.addEventListener('keydown', onKeyDown);
    // The jog (a power tool): each notch moves the cells selected at that moment, and only those
    setJogHandler((minutes) => {
      if (!grid.active || grid.readOnly || !timeMode() || tableHidden()) return; // only marked times move: not a label, destination, day code, trip number or stop name
      const { r0, r1, c0, c1 } = selRect();
      const rows = [];
      for (let r = r0; r <= r1; r++) rows.push(r);
      // A band or end column moves its parent, and so the whole block (power tools spec 2026-10-24)
      const targets = new Set();
      for (let c = c0; c <= c1; c++) if (grid.cols[c]) targets.add(parentIndex(c));
      for (const c of targets) if (c >= 0) shiftTimes(grid.cols[c], rows, minutes);
      syncBlocks();
      let lo = c0, hi = c1;
      for (const c of targets) { lo = Math.min(lo, c); while (grid.cols[hi + 1]?.virt) hi++; }
      patchTimes(r0, r1, lo, hi);
      lastMoved = { r0, r1, c0: lo, c1: hi };
    });
    setEscGuard(() => editing || dcEdit || tnEdit || inStopEdit);
    // Turning a tool off: the redraw the jog was waiting for happens now
    onToolChange(() => {
      commitEdit(); commitDayCode(); commitTripNo(); // a half-typed time lands where it was typed
      clearTimeout(jogTimer); jogTimer = null;
      render(); // the blocks' look and the end jogs follow the tool at once
    });
    document.addEventListener('paste', onPaste);
    document.addEventListener('mousedown', (e) => {
      const el = /** @type {HTMLElement} */ (e.target);
      if (inLB && el.closest?.('#tbl') && !el.closest('.g-lb-cell')) inLB = false;
      if (!inTN || !el.closest?.('#tbl') || el.closest('.g-tn-cell')) return;
      commitTripNo();
      inTN = false;
    }, true);
    document.addEventListener('mouseover', (e) => {
      if (!dragging || inDC || ixMode) return;
      if ((e.buttons & 1) === 0) { dragging = false; return; } // released outside the window
      const td = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest?.('#tbl [data-r][data-c]'));
      if (!td) return;
      const r = Number(td.dataset.r), c = Number(td.dataset.c);
      if (r !== endR || c !== endC) { endR = r; endC = c; update(); }
    });
    document.addEventListener('mouseup', () => { dragging = false; endIntervalDrag(); });
    document.addEventListener('mousemove', moveIntervalDrag);
    setUnpackHandler(unpackBlock);
    document.addEventListener('mousedown', (e) => {
      if (!/** @type {HTMLElement} */ (e.target).closest?.('#grid-ctx')) hideCtx();
    });
    onQuaysLoaded(updateStopMarks);
    onDestToggle(onDestColumnsToggled);
    // Dragging a destination label: mark where it may go; drop it there
    document.addEventListener('mouseover', (e) => {
      if (!destDrag) return;
      if ((e.buttons & 1) === 0) { destDrag = null; clearDropMarks(); return; } // released outside the window
      const td = dropTarget(e);
      if (!td) return;
      const to = Number(td.dataset.dr);
      if (to !== destDrag.from) destDrag.moved = true;
      clearDropMarks();
      if (destDrag.moved) td.classList.add(canDropDest(e.shiftKey, to) ? 'dd-ok' : 'dd-no');
    });
    document.addEventListener('mouseup', (e) => {
      const drag = destDrag;
      destDrag = null;
      clearDropMarks();
      if (!drag?.moved) return;
      destDrag = drag; // dropTarget and canDropDest read it
      const td = dropTarget(e);
      const to = td ? Number(td.dataset.dr) : -1;
      const ok = td && canDropDest(e.shiftKey, to);
      destDrag = null;
      if (!ok) return;
      destR = to; destC = drag.ci; destR2 = to; destC2 = drag.ci;
      destAction(() => { if (e.shiftKey) viaDrag(grid, grid.cols[drag.ci], drag.from, to); else moveChange(grid, grid.cols[drag.ci], drag.from, to); });
    });
    // A click anywhere else in the grid leaves the destination cells (their own handler selects them)
    document.addEventListener('mousedown', (e) => {
      const el = /** @type {HTMLElement} */ (e.target);
      if (inDest && el.closest?.('#tbl') && !el.closest('.cw-dest')) inDest = false;
    }, true);
  }
  $('gc-clear').addEventListener('click', () => { clearSelection(); hideCtx(); render(); });
  // Destinations: a suggestion for the clicked column, or for each selected column when several are
  $('gc-dest-suggest').addEventListener('click', () => {
    hideCtx();
    const { c0, c1 } = destRect();
    const cols = c1 > c0 && ctxDestC >= c0 && ctxDestC <= c1 ? grid.cols.slice(c0, c1 + 1) : [grid.cols[ctxDestC]];
    destAction(() => { for (const col of cols) if (col) applySuggestion(grid, col); });
  });
  $('gc-dest-remove').addEventListener('click', () => {
    hideCtx();
    const col = grid.cols[ctxDestC];
    if (!col || !destStartingAt(ctxDestR, ctxDestC)) return;
    destAction(() => { if (servedRows(grid, col)[0] === ctxDestR) col.dest = null; else col.dests[ctxDestR] = null; });
  });
  $('gc-offset').addEventListener('click', () => {
    hideCtx();
    editDayOffset(ctxR, ctxC);
  });
  /** @param {(r: number, c: number) => any} compute */
  const fill = (compute) => {
    hideCtx();
    if (grid.readOnly || ctxC < 0 || ctxC >= grid.cols.length) return;
    const existing = grid.cols[ctxC].cells[ctxR];
    if (existing && existing.time) return; // never overwrite a time
    const result = compute(ctxR, ctxC);
    if (!result) return;
    grid.cols[ctxC].cells[ctxR] = result;
    render();
  };
  /** @param {'fwd' | 'bwd'} direction */
  const extrapolate = (direction) => fill((r, c) => {
    const unit = speedUnit(app.routeState?.transportMode ?? 0);
    const answer = prompt(t('speedPrompt', unit), unit === 'knots' ? '9' : '50');
    if (answer === null) return null;
    const value = parseFloat(answer.replace(',', '.'));
    return extrapolateTime(grid, c, r, direction, toKmh(value, unit), posOf);
  });
  for (const k of ['a', 'p', 'x', 'none']) {
    $(`gc-sfx-${k}`).addEventListener('click', () => {
      hideCtx();
      if (grid.readOnly) return;
      if (k === 'x') { openXOnSelection(); return; } // request stop or booking: the x window
      if (k === 'none') for (const cell of timedInSelection()) cell.suffix = '';
      else for (const cell of markableInSelection()) cell.suffix = k; // not on a trip's first or last stop
      render();
    });
  }
  $('gc-interp').addEventListener('click', () => {
    hideCtx();
    if (grid.readOnly) return;
    const fills = interpolationFills();
    for (const f of fills) grid.cols[f.ci].cells[f.ri] = f.cell;
    for (const ci of new Set(fills.map((f) => f.ci))) fixDayOffsets(grid.cols[ci]); // the times after midnight get their +1
    render();
  });
  $('gc-pipes').addEventListener('click', () => {
    hideCtx();
    if (grid.readOnly) return;
    const fills = missingPasses(grid);
    for (const f of fills) grid.cols[f.ci].cells[f.ri] = { time: '|', dayOffset: 0, suffix: '', interchange: null }; // as typing | does
    if (fills.length) render();
  });
  $('gc-extrap-fwd').addEventListener('click', () => extrapolate('fwd'));
  $('gc-extrap-bwd').addEventListener('click', () => extrapolate('bwd'));
  $('gc-ix-wait').addEventListener('click', () => {
    hideCtx();
    editMaxWait(ctxR, ctxC);
  });
  $('gc-ix-g').addEventListener('click', () => { hideCtx(); if (hasTime(ctxR, ctxC) && !inBlock(ctxC)) enterIx(ctxR, ctxC, 'guaranteed'); });
  $('gc-ix-s').addEventListener('click', () => { hideCtx(); if (hasTime(ctxR, ctxC)) enterIx(ctxR, ctxC, 'stayseated'); });
  $('gc-ix-del').addEventListener('click', () => {
    hideCtx();
    const cell = grid.cols[ctxC]?.cells[ctxR];
    if (cell) { cell.interchange = null; render(); }
  });
  $('gc-bold').addEventListener('click', () => {
    if (ctxStopRow < 0) return;
    grid.stops[ctxStopRow].bold = !grid.stops[ctxStopRow].bold;
    hideCtx(); render();
  });
  $('gc-sep').addEventListener('click', () => {
    if (ctxStopRow < 0) return;
    grid.stops[ctxStopRow].sep = !grid.stops[ctxStopRow].sep;
    hideCtx(); render();
  });
  $('gc-add-note').addEventListener('click', () => { hideCtx(); openNoteOnSelection(ctxR, ctxC); });
  // Show or hide a tag row; hiding removes what is in it (after asking)
  for (const [id, kind, rowKey, ask] of /** @type {const} */ ([['gc-labels', 'label', 'labelRow', 'confirmLabelsHide'], ['gc-vehicles', 'vehicle', 'vehicleRow', 'confirmVehiclesHide']])) {
    $(id).addEventListener('click', () => {
      hideCtx();
      if (grid.readOnly) return;
      if (grid[rowKey]) {
        if (grid.cols.some((/** @type {any} */ c) => c[kind]) && !confirm(t(ask))) return;
        for (const c of grid.cols) c[kind] = '';
        if (lbKind === kind) inLB = false;
      }
      grid[rowKey] = !grid[rowKey];
      render();
    });
  }
  $('gc-tripno').addEventListener('click', () => {
    hideCtx();
    if (grid.readOnly) return;
    if (grid.tripRow) {
      const numbered = grid.cols.some((/** @type {any} */ c) => c.tripNo);
      if (numbered && !confirm(t('confirmTripHide'))) return;
      for (const c of grid.cols) c.tripNo = '';
      inTN = false;
    }
    grid.tripRow = !grid.tripRow;
    render();
  });
  $('gc-dc-days').addEventListener('click', (e) => {
    hideCtx();
    const ci = ctxDCCol >= 0 ? ctxDCCol : dcCol;
    if (grid.readOnly || !grid.cols[ci]) return;
    openDayCodeHelper({ code: grid.cols[ci].dayCode, x: e.clientX, y: e.clientY, onApply: (code) => { grid.cols[ci].dayCode = code; render(); } });
  });
  // Whatever the menu does, a half-typed time or day code is settled first (review 8): the menu sorts, deletes or moves cells
  $('grid-ctx').addEventListener('click', () => commitPending(), true);
  for (const [id, by] of /** @type {[string, 'time' | 'daycode'][]} */ ([['gc-sort-time', 'time'], ['gc-sort-dc', 'daycode']])) {
    $(id).addEventListener('click', () => {
      hideCtx();
      if (grid.readOnly) return;
      grid.cols = withoutBlocks(grid.cols);
      sortColumns(grid, by);
      inDC = false; ancC = 0; endC = 0;
      render();
    });
  }
  $('gc-fn-dates').addEventListener('click', () => { hideCtx(); openDates('col', 0, dcRange()[0]); });
  $('gc-cell-dates').addEventListener('click', () => { hideCtx(); openDates('cell', ctxR, ctxC); });
  $('gc-fn-clear').addEventListener('click', () => {
    hideCtx();
    if (grid.readOnly) return;
    const [a, b] = dcRange();
    for (let ci = a; ci <= b; ci++) {
      const col = grid.cols[ci];
      if (!col || col.virt) continue;
      col.note = ''; col.dates = []; delete col.cancelled; delete col.booking;
    }
    render();
  });
  $('gc-fn-note').addEventListener('click', () => { hideCtx(); openColNotes(); });
  $('gc-fn-booking').addEventListener('click', () => { hideCtx(); if (!grid.readOnly) openTripBooking(); });
  $('gc-del-cols').addEventListener('click', () => { hideCtx(); const run = selectedColRun(); if (run.length > 1 && !grid.readOnly) deleteCols(run); });
  $('gc-del-rows').addEventListener('click', () => { hideCtx(); const run = selectedRowRun(); if (run.length > 1 && !grid.readOnly) deleteRows(run); });
}
