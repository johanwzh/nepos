// The open route: loading it into the grid, the route header (name, line, mode, periods and
// dates), the comment bar, the footer (direction, organisations, save, delete), saving, new and
// delete. Ported from Nepos 1.5.7 (that file is not in this repository)
// with the Nepos 2 project layer, read-only damaged routes and a guard for unsaved changes.
import { cleanField } from '../core/ern/validate.js';
import { justCreatedLines } from './line-rows.js';
import { unsavedState, itemChipHtml } from './components.js';
import { editingLine, renderEditorContent, onLineShownAgain } from './editor-host.js';
import { registerSaver } from './editor-saver.js';
import { app } from './state.js';
import { $, onRefresh, refreshAll, runAction, markDirty, setBeforeLeave, showMessage, currentPage, onBeforeViewChange, notifyLinesChanged } from './shell.js';
import { t } from '../i18n/strings.js';
import { grid, loadGrid, gridData, markGridClean, clearGrid, render as renderGrid, onGridChange, commitPending, onGridRender, onStopInfo } from './grid.js';
import { newRouteState, fillMissingPeriod, gridKey, periodsOf } from './route-state.js';
import { parseERN } from '../core/ern/parse.js';
import { serializeERN } from '../core/ern/serialize.js';
import { changesWithoutStart } from '../core/destinations.js';
import { fileText, asSaved } from '../core/ern/win1252.js';
import { confirmLostLetters } from './lost-letters.js';
import { lineLabel } from './line-info.js';
import { watchPopup, closePopup } from './popup.js';
import { checkRouteFile } from '../core/integrity/check.js';
import { orgNameList, findRole, addToCopy } from '../core/orgs.js';
import { createOrgPicker } from './org-picker.js';
import { wireProblemMarker, initProblemNav } from './problem-nav.js';
import { openModeMenu } from './mode-menu.js';
import { modeIconSvg } from './mode-icons.js';
import { ernCodeFor, NORDIC_MODES } from '../core/modes.js';
import { byDate } from '../core/calendars.js';
import { modeLabel, submodeLabel } from '../i18n/modes.js';
import { writeOrgs } from '../project/orgs-store.js';
import { pruneProjectCopy } from './org-register.js';
import { compareRouteCodes } from '../core/route-codes.js';
import { writeRoute } from '../project/routes.js';
import { openBookingForm } from './booking-form.js';
import { chipHtml, chipClick, groupsOfLine, allNetworks, keepNetworksOf } from './networks.js';
import { newNetworkDraft } from './network-editor.js';
import { networkIsValid } from '../core/networks.js';
import { showProjectCheck } from './project-ui.js';
import { renderTimeline } from './timeline.js';
import { confirmLeave, unsavedTotal } from './unsaved.js';
import { issueMessage } from './messages.js';
import { placeMenu } from './place-menu.js';
import { parkOpenLine, takeDraft, unsavedCodes } from './drafts.js';

/** @param {string} s */
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const activeEntry = () => app.routes.find((r) => r.code === app.activeRoute) ?? null;
const isReadOnly = () => activeEntry()?.status === 'damaged';
/** Whether the open route is read-only (damaged). */
export const isRouteReadOnly = () => isReadOnly();

/** Store the visible grid back into the route state. */
function saveGridToState() {
  if (app.routeState && grid.active) app.routeState.grids[gridKey(app.routeState)] = gridData();
}

/** Finish any typing in the grid and store it in the route state (before changing the structure). */
export function storeGrid() {
  commitPending();
  saveGridToState();
}

/**
 * Show another period (of any table set: the table set follows the period).
 * @param {number} perId
 * @param {{ store?: boolean }} [opts] store: false after deleting the shown period or table set —
 *   the grid on screen belongs to the deleted one and must not be stored under the new key
 */
export function switchPeriod(perId, { store = true } = {}) {
  if (store) {
    commitPending();
    saveGridToState();
  }
  const rs = app.routeState;
  const per = rs.periods.find((/** @type {any} */ p) => p.id === perId) ?? periodsOf(rs, rs.activeSet)[0];
  rs.activePer = per.id;
  rs.activeSet = per.setId;
  loadGrid(rs.grids[gridKey(rs)] ?? { stops: [], cols: [] }, { readOnly: isReadOnly() });
  refreshAll();
}

/**
 * Show another table set, at its first period.
 * @param {number} setId
 * @param {{ store?: boolean }} [opts]
 */
export function switchTableSet(setId, opts = {}) {
  const per = periodsOf(app.routeState, setId)[0];
  if (per) switchPeriod(per.id, opts);
}

/** A period's label: its calendars' names (timetable structure spec §4). @param {any} per */
export function periodLabel(per) {
  const names = per.calendarIds.map((/** @type {string} */ id) => app.calendars.find((c) => c.id === id)?.name ?? '⚠ ' + id);
  return names.length ? names.join(' + ') : t('periodNoCalendar');
}

let saving = false;
/** @type {Set<string>} lines saved without a name in this session */
const savedNameless = new Set();

/**
 * A name made from the timetable: the bold stops in order ("Oslo-Drammen-Gol"), or the first and
 * last stop when fewer than two are bold.
 */
function nameFromStops() {
  const rows = grid.stops.filter((s) => !s.isDwellArr && String(s.name ?? '').trim());
  const bold = rows.filter((s) => s.bold);
  const picked = bold.length >= 2 ? bold : rows.length ? [rows[0], rows[rows.length - 1]] : [];
  // A plain hyphen without spaces ("Oslo-Drammen-Gol"): what anyone can type, so generated and typed names look alike
  return picked.map((s) => String(s.name).trim()).filter((n, i, all) => n !== all[i - 1]).join('-');
}

/** The name field's right-click menu. @param {MouseEvent} e @param {() => void} make */
function nameMenu(e, make) {
  document.querySelector('.map-ctx')?.remove();
  const menu = document.createElement('div');
  menu.className = 'map-ctx';
  menu.style.left = `${e.clientX}px`;
  menu.style.top = `${e.clientY}px`;
  const b = document.createElement('button');
  b.textContent = t('routeNameFromStops');
  b.addEventListener('mousedown', (ev) => { ev.preventDefault(); ev.stopPropagation(); menu.remove(); make(); });
  menu.appendChild(b);
  // The line's ID (its file name): small, until the top of the timetable is redesigned (2.8 part E)
  const copy = document.createElement('button');
  copy.textContent = t('copyLineId');
  copy.addEventListener('mousedown', (ev) => {
    ev.preventDefault(); ev.stopPropagation(); menu.remove();
    if (app.activeRoute) navigator.clipboard?.writeText(app.activeRoute).catch(() => {});
  });
  menu.appendChild(copy);
  document.body.appendChild(menu);
  placeMenu(menu, e.clientX, e.clientY);
  setTimeout(() => document.addEventListener('mousedown', () => menu.remove(), { once: true }), 0);
}

/**
 * Save the open route (backup first). Returns false when nothing was saved.
 * @param {HTMLButtonElement | null} [trigger]
 * @param {boolean} [lettersAsked] the caller has asked about letters the file cannot hold, for this line with others (Save all)
 */
export async function saveRoute(trigger = null, lettersAsked = false) {
  if (!app.fs || !app.meta || !app.activeRoute || !app.routeState || isReadOnly() || saving) return false;
  commitPending();
  const code = app.activeRoute;
  const fs = app.fs;
  const text = currentText();
  const { status, issues } = checkRouteFile(text);
  // Never write a file that Nepos itself would then refuse to edit.
  if (status === 'damaged') {
    const noStart = changesWithoutStartText(app.routeState);
    if (noStart) { showMessage(t('saveChangeNoStart', noStart)); return false; }
    showMessage(t('saveWouldDamage', issues.filter((i) => i.severity === 'damaged').map(issueMessage).join('\n')));
    return false;
  }
  if (!lettersAsked && !confirmLostLetters([{ label: lineLabel(code), text }])) return false; // letters the file cannot hold: the user decides
  saving = true; // one save at a time (Ctrl+S held down, or Ctrl+S during a button save)
  const ok = await runAction(() => writeRoute(fs, code, text), trigger).finally(() => { saving = false; });
  if (!ok) return false;
  app.routes = app.routes.map((r) => (r.code === code ? { code, text: asSaved(text), status, issues } : r));
  // A line saved without a name gets its name field outlined until it has one (user test 2026-10-16)
  if (app.routeState?.routeName) savedNameless.delete(code); else savedNameless.add(code);
  await pruneProjectCopy();
  // Edits made while the file was being written are not in it: they stay unsaved.
  if (app.activeRoute === code && currentText() === text) {
    app.dirty = false;
    markGridClean();
  }
  refreshAll();
  return true;
}

/**
 * The trips of a line that have a destination change but no start, one line each ("Table set: the 07:00 trip, change at Beta"), or ''.
 * @param {any} rs
 */
function changesWithoutStartText(rs) {
  /** @type {string[]} */ const lines = [];
  for (const set of rs.tableSets) for (const per of rs.periods.filter((/** @type {any} */ p) => p.setId === set.id)) {
    const g = rs.grids[`${per.id}:${set.id}`];
    if (!g) continue;
    for (const { ci, ri } of changesWithoutStart(g)) {
      const time = g.cols[ci].cells.find((/** @type {any} */ c) => c?.time && c.time !== '|')?.time ?? '';
      const at = /^\d{4}$/.test(time) ? `${time.slice(0, 2)}:${time.slice(2)}` : String(time || ci + 1);
      lines.push(`• ${set.name || '—'}: ${t('tripAt', at)}, ${t('changeAtStop', g.stops[ri]?.name ?? '')}`);
    }
  }
  return lines.join('\n');
}

/** The open route as ERN text, including the grid on screen. */
function currentText() {
  saveGridToState();
  return fileText(serializeERN(app.routeState, /** @type {string} */ (app.activeRoute), { delivery: { name: app.meta.name, codespace: app.meta.codespace }, orgs: orgNameList(app.orgs) }));
}

/**
 * Save the open line and every line with unsaved changes (navigation spec §2). Returns false when
 * any could not be saved; the message names them.
 * @param {HTMLButtonElement | null} [trigger]
 */
export async function saveAllRoutes(trigger = null) {
  return saveRoutes(unsavedCodes(), trigger);
}

/**
 * Save the given lines that have unsaved changes (the open one and parked ones). Returns false
 * when any could not be saved; the message names them.
 * @param {string[]} codes
 * @param {HTMLButtonElement | null} [trigger]
 */
export async function saveRoutes(codes, trigger = null) {
  if (!app.fs || !app.meta) return false;
  const fs = app.fs, meta = app.meta;
  /** @type {string[]} */ const failed = [];
  /** @type {string[]} */ const why = [];
  const saveOpen = !!(app.routeState && app.dirty && codes.includes(/** @type {string} */ (app.activeRoute)));
  const parked = [...app.drafts].filter(([c]) => codes.includes(c)).map(([code, rs]) => ({ code, rs, text: fileText(serializeERN(rs, code, { delivery: { name: meta.name, codespace: meta.codespace }, orgs: orgNameList(app.orgs) })) }));
  // Letters the file cannot hold: one question for every line about to be written, the open one and the parked ones (click test 1).
  // "No" writes none of them. A damaged open line is refused by its own save, so it is not asked about.
  const toAsk = parked.map((p) => ({ label: lineLabel(p.code), text: p.text }));
  if (saveOpen && app.routeState) {
    commitPending();
    const openText = currentText();
    if (checkRouteFile(openText).status !== 'damaged') toAsk.unshift({ label: lineLabel(/** @type {string} */ (app.activeRoute)), text: openText });
  }
  if (!confirmLostLetters(toAsk)) return false; // declined: nothing is written, and nothing is reported as failed
  if (saveOpen && !(await saveRoute(trigger, true))) failed.push(/** @type {string} */ (app.activeRoute));
  for (const { code, rs, text } of parked) {
    const { status, issues } = checkRouteFile(text);
    if (status === 'damaged') { failed.push(code); const noStart = changesWithoutStartText(rs); if (noStart) why.push(`${code}:\n${noStart}`); continue; }
    try {
      await writeRoute(fs, code, text);
      app.routes = app.routes.map((r) => (r.code === code ? { code, text: asSaved(text), status, issues } : r));
      app.drafts.delete(code);
    } catch {
      failed.push(code);
    }
  }
  await pruneProjectCopy();
  if (failed.length) showMessage([t('saveAllFailed', failed.join(', ')), ...(why.length ? [t('saveChangeNoStart', why.join('\n'))] : [])].join('\n\n'));
  refreshAll();
  return !failed.length;
}

/** Throw away every unsaved change, after asking (the shared list: lines, calendars, fares, resources and networks). */
export { discardAllChanges } from './unsaved.js';

/** Throw away the lines' unsaved changes (not calendars or resources; the caller has asked): the open line is read again. */
export function discardLineChanges() {
  app.drafts.clear();
  const entry = activeEntry();
  if (entry) {
    const rs = parseERN(entry.text, { lang: /** @type {'no' | 'en'} */ (app.settings.lang) });
    fillMissingPeriod(rs);
    app.routeState = rs;
    loadGrid(rs.grids[gridKey(rs)] ?? { stops: [], cols: [] }, { readOnly: entry.status === 'damaged' }); // drops a half-typed cell too
  }
  app.dirty = false;
  refreshAll();
}

/** Close the open route (after the leave check has passed). */
export function closeRoute() {
  app.activeRoute = null;
  app.routeState = null;
  app.dirty = false;
  clearGrid();
  refreshAll();
}

/**
 * Open a route in the editor.
 * @param {string} code
 * @returns {Promise<boolean>} false when the user chose to stay on the current route
 */
export async function selectRoute(code) {
  if (app.editorKind !== 'line') { app.editorKind = 'line'; renderEditorContent(); } // a line is opened: the Editor shows it
  if (code === app.activeRoute) return true;
  const entry = app.routes.find((r) => r.code === code);
  if (!entry) return false;
  // Switching lines never asks (navigation spec §2): unsaved edits stay with their line.
  if (app.routeState) { storeGrid(); parkOpenLine(); }
  const draft = takeDraft(code);
  const rs = draft ?? parseERN(entry.text, { lang: /** @type {'no' | 'en'} */ (app.settings.lang) });
  fillMissingPeriod(rs);
  app.activeRoute = code;
  app.routeState = rs;
  app.dirty = !!draft;
  loadGrid(rs.grids[gridKey(rs)] ?? { stops: [], cols: [] }, { readOnly: entry.status === 'damaged' });
  refreshAll();
  return true;
}

/** @param {HTMLButtonElement | null} [trigger] */
/** Header and footnote fields keep their text on "change" (blur); Ctrl+S and view keys commit it first. */
export function commitFocusedField() {
  const el = document.activeElement;
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) el.dispatchEvent(new Event('change', { bubbles: true }));
}

export async function newRoute(trigger = null) {
  if (!app.fs || !app.meta) return;
  // Like switching lines, a new line never asks: the open line's edits are parked (navigation spec §2).
  // IDs carry no data and never change (line header spec §4): the route ID is a UUID.
  const code = crypto.randomUUID();
  const text = serializeERN(newRouteState(app.settings.lang), code, { delivery: { name: app.meta.name, codespace: app.meta.codespace }, orgs: [] });
  const fs = app.fs;
  const ok = await runAction(() => writeRoute(fs, code, text), trigger);
  if (!ok) return;
  const { status, issues } = checkRouteFile(text);
  app.routes = [...app.routes, { code, text, status, issues }].sort((a, b) => compareRouteCodes(a.code, b.code));
  justCreatedLines.add(code);
  await selectRoute(code);
}

// ─── Route header ───────────────────────────────────────────────────────────
function renderHeader() {
  const hdr = $('route-hdr');
  const rs = app.routeState;
  if (!rs) { hdr.innerHTML = '<span class="rh-hint" id="rh-hint"></span>'; return; }
  const ro = isReadOnly();
  const lang = app.settings.lang === 'en' ? 'en' : 'no';
  const dis = ro ? ' disabled' : '';
  const modeTitle = rs.mode ? [modeLabel(rs.mode, lang), rs.submode ? submodeLabel(rs.submode, lang) : ''].filter(Boolean).join(' · ') : t('pickMode');
  const brandKnown = app.brandings.some((b) => b.id === rs.brandingId);
  const brandOptions = [`<option value="">${esc(t('brandingNone'))}</option>`,
    ...[...app.brandings].sort((x, y) => x.name.localeCompare(y.name, 'nb')).map((b) => `<option value="${esc(b.id)}"${b.id === rs.brandingId ? ' selected' : ''}>${esc(b.name)}</option>`),
    ...(rs.brandingId && !brandKnown ? [`<option value="${esc(rs.brandingId)}" selected>⚠ ${esc(rs.brandingId)}</option>`] : [])].join('');
  const auth = String(rs.sek.find((/** @type {any} */ x) => x.isAuthority)?.orgId ?? '');
  const nets = [...allNetworks().values()].filter((n) => networkIsValid(n, auth)).sort((x, y) => x.code.localeCompare(y.code, 'nb'));
  const curNet = rs.network;
  const netOptions = [`<option value="">${esc(t('networkNone'))}</option>`,
    ...nets.map((n) => `<option value="${esc(n.id)}"${n.id === curNet?.id ? ' selected' : ''}>${esc(n.code || n.name)}${n.code && n.name ? ` · ${esc(n.name)}` : ''}</option>`),
    ...(curNet && !nets.some((n) => n.id === curNet.id) ? [`<option value="${esc(curNet.id)}" selected>⚠ ${esc(curNet.code || curNet.name)}</option>`] : []),
    `<option value="__new">${esc(t('networkNew'))}</option>`].join('');
  const subText = rs.mode ? (rs.submode ? submodeLabel(rs.submode, lang) : t('submodeNone')) : '';
  hdr.innerHTML = `
    <div class="rh-parta">
      <input class="rh-name${!rs.routeName && savedNameless.has(String(app.activeRoute)) ? ' missing' : ''}" id="rh-name" value="${esc(rs.routeName)}" title="${esc(t('routeNameHint'))}"${dis}>
      <div class="rh-row">
        <button class="rh-mode-tile${rs.mode ? '' : ' empty'}" id="rh-mode-tile" title="${esc(modeTitle)}"${dis}>${modeIconSvg(rs.mode, rs.submode)}</button>
        <input class="rh-public" id="rh-public" value="${esc(rs.publicCode)}" placeholder="${esc(t('publicCodePh'))}"${dis}>
        <label class="rh-private-box" title="${esc(t('privateCodeHint'))}"><span class="rh-private-cap">${esc(t('privateCodeLabel'))}</span><input class="rh-private" id="rh-private" value="${esc(rs.privateCode)}" placeholder="—"${dis}></label>
      </div>
      ${rs.mode ? `<button type="button" class="rh-submode${rs.submode ? '' : ' none'}" id="rh-submode"${dis}>${esc(subText)}</button>` : ''}
      <div class="rh-chips" id="rh-chips"></div>
    </div>
    <div class="rh-side">
      <div class="rh-orgs" id="rh-orgs"></div>
      <div class="rh-pickrow">
      <label class="rh-brand-chip rh-net-chip${curNet ? '' : ' empty'}"><span class="org-pick-role">${esc(t('networkLabel'))}</span><select class="rh-branding" id="rh-network"${dis}>${netOptions}</select></label>
      <label class="rh-brand-chip${rs.brandingId ? '' : ' empty'}"><span class="org-pick-role">${esc(t('brandingLabel'))}</span><select class="rh-branding" id="rh-branding"${dis}>${brandOptions}</select></label>
      </div>
    </div>
  `;

  for (const id of ['rh-name', 'rh-public', 'rh-private']) $(id).addEventListener('keydown', (/** @type {Event} */ e) => e.stopPropagation());
  renderOrgPickers();
  renderChips();
  fitSelect($('rh-network'));
  fitSelect($('rh-branding'));
  $('rh-chips').addEventListener('click', (/** @type {Event} */ e) => { chipClick(e, () => { renderChips(); refreshAll(); }); });
  if (ro) return;
  $('rh-name').addEventListener('change', () => { rs.routeName = cleanField($('rh-name').value); $('rh-name').value = rs.routeName; $('rh-name').classList.toggle('missing', !rs.routeName && savedNameless.has(String(app.activeRoute))); markDirty(); });
  $('rh-name').addEventListener('contextmenu', (/** @type {MouseEvent} */ e) => {
    e.preventDefault();
    nameMenu(e, () => { rs.routeName = nameFromStops(); $('rh-name').value = rs.routeName; $('rh-name').classList.remove('missing'); markDirty(); });
  });
  $('rh-public').addEventListener('change', () => { rs.publicCode = cleanField($('rh-public').value); $('rh-public').value = rs.publicCode; markDirty(); });
  $('rh-private').addEventListener('change', () => { rs.privateCode = $('rh-private').value.trim(); markDirty(); });
  $('rh-branding').addEventListener('change', () => { rs.brandingId = $('rh-branding').value; markDirty(); renderHeader(); });
  $('rh-network').addEventListener('change', () => {
    const v = $('rh-network').value;
    if (v === '__new') { renderHeader(); newNetworkDraft([String(app.activeRoute)]); return; }
    const n = v ? allNetworks().get(v) : null;
    keepNetworksOf([String(app.activeRoute)]); // the one the line had stays in the project when no other line has it
    rs.network = n ? { ...n } : null;
    markDirty();
    renderHeader();
  });
  const openMenu = () => openModeMenu($('rh-mode-tile'), { mode: rs.mode, submode: rs.submode, lang, onPick: (m, sub) => {
    rs.mode = m; rs.submode = sub; rs.transportMode = ernCodeFor(m, sub, rs.transportMode); markDirty(); renderHeader();
  } });
  $('rh-mode-tile').addEventListener('click', openMenu);
  document.getElementById('rh-submode')?.addEventListener('click', openMenu);
}

// ─── Calendars of the table set ──────────────────────────────────────────────
/** The calendars the open table set runs on (its period's #KAL), as chips under the tabs, picked
 * from a multi-choice list. An older file with several periods in one table set gets a selector. */
function renderCalendarBar() {
  const bar = $('cal-bar');
  const rs = app.routeState;
  closeCalendarPop();
  if (!rs) { bar.innerHTML = ''; bar.style.display = 'none'; renderTimeline(); return; }
  bar.style.display = '';
  const ro = isReadOnly();
  const per = rs.periods.find((/** @type {any} */ p) => p.id === rs.activePer);
  const periods = periodsOf(rs, rs.activeSet);
  // The chips in date order; ones whose calendar is missing at the end
  const known = byDate(/** @type {any[]} */ ((per?.calendarIds ?? []).map((/** @type {string} */ id) => app.calendars.find((c) => c.id === id)).filter(Boolean)));
  const ids = /** @type {string[]} */ ([...known.map((c) => c.id), ...(per?.calendarIds ?? []).filter((/** @type {string} */ id) => !known.some((c) => c.id === id))]);
  const chips = ids.map((id) => {
    const cal = app.calendars.find((c) => c.id === id);
    const html = itemChipHtml('calendar', { id, name: cal?.name ?? '⚠ ' + id }, { removable: !ro, link: false });
    return cal ? html : html.replace('class="ic ', 'class="n2-missing ic ');
  }).join('');
  const legacy = periods.length > 1 ? `<select class="rh-select" id="sel-period" title="${esc(t('periodLabel'))}">${periods.map((/** @type {any} */ p) =>
    `<option value="${p.id}"${p.id === rs.activePer ? ' selected' : ''}>${esc(periodLabel(p))}</option>`).join('')}</select>` : '';
  bar.innerHTML = `<span class="cal-bar-label">${esc(t('calendarsLabel'))}</span>${ro ? '' : `<button class="cal-add" id="cal-add">${esc(t('addCalendar'))}</button>`}${legacy}${chips || `<span class="cal-bar-none">${esc(t('periodNoCalendar'))}</span>`}`;
  $('sel-period')?.addEventListener('change', () => switchPeriod(+$('sel-period').value));
  renderTimeline();
  if (ro || !per) return;
  bar.querySelectorAll('.ic-x').forEach((/** @type {HTMLElement} */ b) => b.addEventListener('click', () => {
    const id = /** @type {HTMLElement} */ (b.closest('.ic-calendar')).dataset.id;
    per.calendarIds = per.calendarIds.filter((/** @type {string} */ c) => c !== id);
    markDirty();
    renderCalendarBar();
  }));
  $('cal-add').addEventListener('click', () => openCalendarPop(per));
}

/** @type {HTMLElement | null} */
let calPop = null;
function closeCalendarPop() {
  closePopup('line-calendar-pop'); // removes the list and clears calPop (below)
  calPop?.remove();
  calPop = null;
}
/** The list closes on a press outside it (not on its button) and on Esc, which is then the list's alone; the focus goes back to the button (click test 53 E-20). @param {HTMLElement} pop */
function watchCalendarPop(pop) {
  watchPopup('line-calendar-pop', { el: pop, anchor: () => document.getElementById('cal-add'), onClose: () => { if (calPop === pop) calPop = null; } });
}

/** A list of every calendar with a tick box; ticking adds or removes it at once. @param {any} per */
function openCalendarPop(per) {
  if (calPop) { closeCalendarPop(); return; }
  calPop = document.createElement('div');
  calPop.id = 'cal-pop';
  calPop.className = 'cal-pop';
  const cals = byDate(app.calendars);
  calPop.innerHTML = cals.length
    ? cals.map((c) => `<label class="cal-pop-row"><input type="checkbox" value="${esc(c.id)}"${per.calendarIds.includes(c.id) ? ' checked' : ''}> ${esc(c.name || '—')}</label>`).join('')
    : `<div class="cal-pop-none">${esc(t('noCalendarsYet'))}</div>`;
  calPop.addEventListener('change', (e) => {
    const box = /** @type {HTMLInputElement} */ (e.target);
    per.calendarIds = box.checked
      ? [...per.calendarIds.filter((/** @type {string} */ c) => c !== box.value), box.value]
      : per.calendarIds.filter((/** @type {string} */ c) => c !== box.value);
    const pop = calPop;
    calPop = null; // keep the list open while the chips redraw
    markDirty();
    renderCalendarBarKeepingPop(pop);
  });
  document.body.appendChild(calPop);
  placeCalendarPop();
  watchCalendarPop(calPop);
}

/** Under the "+ Kalender" button, measured now and once more after layout has settled. */
function placeCalendarPop() {
  const place = () => {
    const btn = document.getElementById('cal-add');
    if (!calPop || !btn) return;
    const r = btn.getBoundingClientRect();
    calPop.style.left = `${r.left}px`;
    calPop.style.top = `${r.bottom + 2}px`;
  };
  place();
  requestAnimationFrame(place);
}

/** Redraw the chips without closing the open list. @param {HTMLElement | null} pop */
function renderCalendarBarKeepingPop(pop) {
  calPop = null;
  const keep = pop;
  pop?.remove();
  renderCalendarBar();
  if (keep) { document.body.appendChild(keep); calPop = keep; placeCalendarPop(); watchCalendarPop(keep); }
}

// ─── Comment bar (#KOM) ─────────────────────────────────────────────────────
function renderCommentBar() {
  const el = $('kom-bar');
  const rs = app.routeState;
  if (!rs) { el.style.display = 'none'; el.onclick = null; return; }
  el.style.display = '';
  const text = rs.kom?.trim() || '';
  el.innerHTML = `<span class="kom-icon">✎</span><span class="kom-text${text ? '' : ' empty'}">${text ? esc(text) : esc(t('komPlaceholder'))}</span>`;
  // The line's booking (booking spec 2026-10-22), at the right end of the line's note bar
  const bk = document.createElement('button');
  bk.type = 'button';
  bk.className = 'kom-booking';
  const b = rs.booking;
  bk.textContent = b ? `☎ ${t('bkLine')}: ${b.phone || b.email || b.url || '✓'}` : `☎ ${t('bkLineNone')}`;
  bk.addEventListener('click', (e) => {
    e.stopPropagation();
    if (isReadOnly()) return;
    const at = bk.getBoundingClientRect();
    openBookingForm({ booking: rs.booking ?? null, allowReq: false, title: t('bkLine'), x: at.left, y: at.bottom + 4, onApply: ({ booking: nb }) => {
      if (nb) rs.booking = nb; else delete rs.booking;
      markDirty();
      renderCommentBar();
    } });
  });
  el.appendChild(bk);
  el.onclick = isReadOnly() ? null : () => {
    el.innerHTML = `<input class="kom-edit" placeholder="${esc(t('komPlaceholder'))}">`;
    const input = el.querySelector('.kom-edit');
    input.value = rs.kom || '';
    input.focus();
    input.select();
    input.addEventListener('keydown', (/** @type {KeyboardEvent} */ e) => {
      e.stopPropagation();
      if (e.key === 'Enter' || e.key === 'Escape') input.blur();
    });
    // The note is kept when the field loses focus, or when Ctrl+S asks it to commit (a "change"); the redraw that follows removes the field,
    // which sends a blur of its own in some browsers: that one finds the work done.
    let closed = false;
    const keep = () => {
      if (closed) return;
      closed = true;
      // Single line: the comment is one ERN record.
      const value = input.value.replace(/[\r\n]+/g, ' ').trim();
      if (value !== (rs.kom || '').trim()) { rs.kom = value; markDirty(); }
      renderCommentBar();
    };
    input.addEventListener('blur', keep);
    input.addEventListener('change', keep);
    el.onclick = null;
  };
}

// ─── Footer ─────────────────────────────────────────────────────────────────
function renderFooter() {
  const el = $('edit-footer');
  const rs = app.routeState;
  if (!rs) { el.classList.remove('visible'); el.innerHTML = ''; return; }
  el.classList.add('visible');
  const ro = isReadOnly();

  el.innerHTML = `
    <button class="ef-problems" id="ef-problems" hidden></button>
    <span class="ef-heavy" id="ef-heavy" hidden></span>
    <div class="ef-spacer"></div>
    ${ro ? `<span class="n2-readonly-note">${esc(t('statusDamaged'))}</span>` : `
    <span class="ef-state" id="ef-state">${app.dirty ? unsavedState() : ''}</span>
    <button class="ef-discard" id="ef-discard"${app.dirty ? '' : ' disabled'}>${esc(t('discardLine'))}</button>
    <button class="ef-save-btn${app.dirty ? ' dirty' : ''}" id="ef-save"${app.dirty ? '' : ' disabled'}>${esc(t(app.dirty ? 'save' : 'savedBtn'))}</button>`}`;

  $('ef-save')?.addEventListener('click', () => { if (app.dirty) void saveRoute($('ef-save')); });
  $('ef-discard')?.addEventListener('click', discardLine);
  wireProblemMarker();
}

/** "Forkast endringer": the open line goes back to its saved file, after asking. */
function discardLine() {
  const entry = activeEntry();
  if (!entry || !app.dirty || !confirm(t('discardLineConfirm'))) return;
  const rs = parseERN(entry.text, { lang: /** @type {'no' | 'en'} */ (app.settings.lang) });
  fillMissingPeriod(rs);
  app.routeState = rs;
  loadGrid(rs.grids[gridKey(rs)] ?? { stops: [], cols: [] }, { readOnly: entry.status === 'damaged' }); // drops a half-typed cell too
  app.dirty = false;
  refreshAll();
}

/**
 * A select as wide as the option it shows (a native select takes its longest option's width), but never wider than the
 * maximum. Without layout (tests) it is left alone. @param {HTMLSelectElement} sel @param {number} [max]
 */
function fitSelect(sel, max = 260) {
  const text = sel.selectedOptions[0]?.textContent ?? '';
  const probe = document.createElement('span');
  const cs = getComputedStyle(sel);
  probe.style.cssText = `position:absolute;visibility:hidden;white-space:pre;font:${cs.font}`;
  probe.textContent = text;
  document.body.appendChild(probe);
  const w = probe.getBoundingClientRect().width;
  probe.remove();
  if (w > 0) { sel.style.width = `${Math.min(max, Math.ceil(w) + 6)}px`; sel.style.textOverflow = 'ellipsis'; }
}

/** The authority and operator pickers in the header (organisations spec §4, line header spec §2). */
/** The line's Network and groups as chips (backlog 132), a click opens their dialog. */
function renderChips() {
  const rs = app.routeState, box = document.getElementById('rh-chips');
  if (!rs || !box || !app.activeRoute) return;
  box.innerHTML = groupsOfLine(app.activeRoute).map((g) => chipHtml('grp', g)).join('');
}

function renderOrgPickers() {
  const rs = app.routeState;
  const orgsEl = $('rh-orgs');
  if (!rs || !orgsEl) return;
  orgsEl.innerHTML = '';
  const ro = isReadOnly();
  const register = app.orgRegister?.companies ?? app.orgs;
  for (const role of /** @type {('authority' | 'operator')[]} */ (['authority', 'operator'])) {
    const ofRole = rs.sek.filter((/** @type {any} */ s) => (role === 'authority' ? s.isAuthority : s.isOperator));
    const first = ofRole[0];
    const hit = first ? findRole(register, first.orgId) : null;
    const known = hit && hit.role === role ? hit : null;
    const picker = createOrgPicker({
      role, currentId: first?.orgId ?? '', currentName: known?.company.name ?? first?.name ?? '',
      projectCompanies: app.orgs, registerCompanies: app.orgRegister?.companies ?? [],
      invalid: first && !known ? t('orgNotInRegister') : '', disabled: ro,
      onPick: (company) => pickOrg(role, company),
    });
    picker.id = `ef-pick-${role}`;
    orgsEl.appendChild(picker);
    if (ofRole.length > 1) {
      const note = document.createElement('span');
      note.className = 'ef-org-extra';
      note.textContent = t('orgExtra', ofRole.length, t(role === 'authority' ? 'rolesAuthority' : 'rolesOperator'));
      if (!ro) {
        const x = document.createElement('button');
        x.className = 'ef-org-extra-x';
        x.textContent = t('orgExtraRemove');
        x.addEventListener('click', () => {
          rs.sek = rs.sek.filter((/** @type {any} */ s) => s === first || !(role === 'authority' ? s.isAuthority : s.isOperator));
          markDirty();
          renderOrgPickers();
        });
        note.appendChild(x);
      }
      orgsEl.appendChild(note);
    }
  }

}

/**
 * Put a company on the open line in one role (replacing every #SEK of that role) and add it to the
 * project copy — unless the copy could not be read, which is never overwritten.
 * @param {'authority' | 'operator'} role
 * @param {import('../core/orgs.js').Company} company
 */
function pickOrg(role, company) {
  const rs = app.routeState;
  const entry = company[role];
  if (!rs || !entry) return;
  rs.sek = [
    ...rs.sek.filter((/** @type {any} */ s) => !(role === 'authority' ? s.isAuthority : s.isOperator)),
    { orgId: entry.id, isAuthority: role === 'authority', isOperator: role === 'operator', name: company.name },
  ];
  markDirty();
  renderOrgPickers();
  if (role === 'authority') { renderChips(); if (rs.network && !networkIsValid(rs.network, entry.id)) showMessage(t('ntNowInvalid', 1)); }
  const fs = app.fs;
  const next = addToCopy(app.orgs, company, role);
  if (fs && !app.orgsError && next !== app.orgs) {
    app.orgs = next;
    void runAction(() => writeOrgs(fs, next));
  }
}

function renderReadOnlyBar() {
  const bar = $('grid-status');
  if (app.routeState && isReadOnly()) {
    bar.textContent = t('readOnlyBar');
    bar.classList.add('on', 'n2-readonly');
    bar.onclick = () => showProjectCheck({ always: true });
  } else if (bar.classList.contains('n2-readonly')) {
    bar.textContent = '';
    bar.classList.remove('on', 'n2-readonly');
    bar.onclick = null;
  }
}

function renderEditor() {
  if (!app.routeState) {
    if (grid.active) clearGrid();
    renderHeader();
    renderCalendarBar();
    renderCommentBar();
    renderFooter();
    renderReadOnlyBar();
    return;
  }
  renderHeader();
  renderCalendarBar();
  renderCommentBar();
  renderFooter();
  renderReadOnlyBar();
  if (grid.active) renderGrid();
}

let listenersWired = false;

/**
 * A line without a mode takes the mode of the first stop put into it (user 2026-10-18): the stop picker then
 * keeps the stops to that mode. The submode is left for the user.
 * @param {import('../services/nsr.js').QuayInfo} info
 */
function adoptModeFromStop(info) {
  const rs = app.routeState;
  if (!rs || isRouteReadOnly() || (rs.mode && rs.mode !== 'other')) return;
  const m = NORDIC_MODES.find((x) => x.mode === info.mode);
  if (!m) return;
  rs.mode = m.mode; rs.submode = ''; rs.transportMode = ernCodeFor(m.mode, '', rs.transportMode);
  markDirty();
  renderHeader();
}

export function initRouteEditor() {
  initProblemNav();
  onStopInfo(adoptModeFromStop);
  onGridRender(renderTimeline); // the column under the cursor shows on the timeline
  onRefresh(renderEditor);
  onLineShownAgain(renderEditor);
  onGridChange(() => { if (app.dirty) notifyLinesChanged(); else markDirty(); });
  setBeforeLeave(confirmLeave);
  registerSaver('line', { dirty: () => !!app.activeRoute && app.dirty, save: () => saveRoute() });
  // Document and window listeners only once, also when tests reload the page markup.
  if (listenersWired) return;
  listenersWired = true;
  // Ctrl+S saves the open line, also from text fields (navigation spec §2); not behind a window.
  document.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.key.toLowerCase() !== 's') return;
    e.preventDefault(); // never the browser's own Save dialog, also in a window or on another page
    if (document.querySelector('dialog[open]')) return;
    if (!editingLine()) return; // the calendar and resource editors and Ctrl+Shift+S handle their own
    if (document.body.classList.contains('route-on')) return; // Ruting locks the app (routing editor, 2026-10-31)
    e.stopPropagation();
    if (currentPage() === 'edit' && app.activeRoute) { commitFocusedField(); void saveRoute(); }
  }, true);
  onBeforeViewChange(() => { commitFocusedField(); if (app.routeState) commitPending(); });
  window.addEventListener('beforeunload', (e) => {
    if (unsavedTotal()) { e.preventDefault(); e.returnValue = ''; }
  });
}
