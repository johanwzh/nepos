// The frame around the pages: theme, language, tabs, side panels, keyboard shortcuts, status
// bar, the empty-state placeholder, the project name popover and the message dialog.
// Ported from Nepos 1.5.7 (nepos.html lines 2014–2066, 3407–3568, 3824–3908) and adapted.
import { unsavedState } from './components.js';
import { shownSaver } from './editor-saver.js';
import { toggleDestColumns } from './dest-columns.js';
import { toggleMarey } from './marey-view.js';
import { app } from './state.js';
import { t, setLang } from '../i18n/strings.js';
import { writeSettings } from '../project/settings.js';
import { isFileLockError } from '../project/fs.js';
import { renderEnturSettings } from './entur-settings.js';
import { renderExternalSettings, refreshExternal } from './external-section.js';
import { EXTERNAL } from './features.js';
import { writeProjectName, writeSpeedLimits } from '../project/meta.js';
import { SPEED_LIMITS } from '../core/speed-profile.js';
import { modeLabel } from '../i18n/modes.js';
import { VERSION } from '../version.js';
import { applyColourTheme } from './theme.js';

/** @param {string} id */
export const $ = (id) => /** @type {any} */ (document.getElementById(id));

/** @type {(() => void)[]} */
const refreshers = [];

/** Add a listener unless it is there already: parts are started again (tests reload the page
 * markup), and a stacked copy would redraw again on every keystroke. @template T @param {T[]} list @param {T} fn */
export function addOnce(list, fn) {
  if (!list.includes(fn)) list.push(fn);
}

/** Register a redraw function; it runs on every refreshAll(). @param {() => void} fn */
export function onRefresh(fn) {
  addOnce(refreshers, fn);
}

/** Redraw everything: texts, theme, status bar, and every registered part. */
export function refreshAll() {
  applyLang();
  updateStatusBar();
  updateProjectButton();
  updateTabs();
  $('sample-banner').hidden = !app.sampleMode;
  for (const fn of refreshers) fn();
}

/** Save language and theme to the open project's private/settings.json. */
export async function persistSettings() {
  if (app.fs) await writeSettings(app.fs, app.settings);
}

/** Mark the open route as changed; refreshes once (status bar, save button). */
export function markDirty() {
  if (app.dirty) { notifyLinesChanged(); return; }
  app.dirty = true;
  refreshAll();
}

/** @type {(() => void)[]} */
const linesListeners = [];

/** The lines pane redraws when an open line changes, without a full refresh. @param {() => void} fn */
export function onLinesChanged(fn) {
  addOnce(linesListeners, fn);
}

export function notifyLinesChanged() {
  for (const fn of linesListeners) fn();
  updateStatusBar(); // a typed name in a resource, calendar or network editor changes what is unsaved
}


/** @type {(reason?: string) => Promise<boolean>} */
let leaveCheck = async () => true;

/** The route editor registers how to protect unsaved changes. @param {(reason?: string) => Promise<boolean>} fn */
export function setBeforeLeave(fn) {
  leaveCheck = fn;
}

/** @type {((reason?: string) => Promise<boolean>)[]} */
const leaveGuards = [];

/** Another part with work that leaving would lose (an open import): asked after the route editor. @param {(reason?: string) => Promise<boolean>} fn */
export function addLeaveGuard(fn) {
  addOnce(leaveGuards, fn);
}

/**
 * Ask before anything that closes or reads past the open route's unsaved changes.
 * Resolves false when the user wants to stay.
 * @param {string} [reason] 'export' words the question for an export
 */
export async function beforeLeave(reason) {
  if (!(await leaveCheck(reason))) return false;
  for (const guard of leaveGuards) if (!(await guard(reason))) return false;
  return true;
}

// ─── Theme ──────────────────────────────────────────────────────────────────
function resolvedTheme() {
  const theme = app.settings.theme;
  if (theme === 'light' || theme === 'dark') return theme;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function applyTheme() {
  const theme = resolvedTheme();
  document.documentElement.setAttribute('data-theme', theme);
  try { localStorage.setItem('nepos.lastTheme', theme); } catch { /* the splash then follows the system */ }
  applyColourTheme(); // a custom colour theme follows light/dark
}

// ─── Language ───────────────────────────────────────────────────────────────
export function applyLang() {
  setLang(app.settings.lang);
  document.documentElement.lang = app.settings.lang;
  document.querySelectorAll('[data-lk]').forEach((el) => {
    const value = t(/** @type {HTMLElement} */ (el).dataset.lk);
    if (typeof value === 'string') el.textContent = value;
  });
  document.querySelectorAll('[data-lk-title]').forEach((el) => {
    const value = t(/** @type {HTMLElement} */ (el).dataset.lkTitle);
    if (typeof value === 'string') /** @type {HTMLElement} */ (el).title = value;
  });
  applyTheme();
}

// ─── Status bar ─────────────────────────────────────────────────────────────
/** The status bar's save state: of the item the Editor shows (review 52, E-11); on other pages of the open line. */
export function updateStatusBar() {
  const shown = shownSaver(currentPage(), app.editorKind);
  if (shown && app.editorKind !== 'line') { $('sb-save').innerHTML = shown.dirty() ? unsavedState() : t('saved'); return; }
  $('sb-save').innerHTML = app.activeRoute ? (app.dirty ? unsavedState() : t('saved')) : '';
}

/** The status strip's info slot (2.8: context → info). The cursor's context and a hover (a speed arc) are two layers: the hover wins. */
let ctxInfo = '', hoverInfo = '';
function showInfo() {
  const el = document.getElementById('sb-info');
  if (el) el.textContent = hoverInfo || ctxInfo;
}
/** Say something about what the cursor is in; empty clears. @param {string} text */
export function setStatusInfo(text) { ctxInfo = text; showInfo(); }
/** Say something about what the mouse is over, above the cursor's info; empty goes back to it. @param {string} text */
export function setStatusHover(text) { hoverInfo = text; showInfo(); }

// ─── Project button and popover ─────────────────────────────────────────────
/** The project as a title on the right of the top band: "Name (CODESPACE)". */
function updateProjectButton() {
  const el = $('project-title');
  el.textContent = app.meta ? `${app.meta.name}${app.meta.name ? ' ' : ''}(${app.meta.codespace})` : '';
  // The browser gives only the folder's name, never its path
  const folder = app.meta && app.handle?.name ? `\n${t('projectFolderTip', app.handle.name)}` : '';
  el.title = app.meta ? `${app.meta.name} · ${app.meta.codespace}${folder}` : '';
}

/** Prosjektinnstillinger → speed limits per mode (customer 2026-10-19): empty is the default. */
function renderSpeedSettings() {
  const box = $('settings-speed');
  if (!box) return;
  /** @type {Record<string, number>} */
  const own = app.meta?.speedLimits ?? {};
  const lang = app.settings.lang === 'en' ? 'en' : 'no';
  box.innerHTML = `<div class="set-h">${t('settingsSpeed')}</div><div class="set-speed">${Object.entries(SPEED_LIMITS).map(([m, v]) =>
    `<label>${modeLabel(m, lang)}<input type="number" min="1" step="1" data-mode="${m}" placeholder="${v}" value="${typeof own[m] === 'number' && Number.isFinite(own[m]) ? own[m] : ''}"></label>`).join('')}</div><p class="org-missing-note">${t('settingsSpeedNote')}</p>`;
}

/** The levels typed in the dialog. @returns {Record<string, number>} */
function typedSpeedLimits() {
  /** @type {Record<string, number>} */
  const out = {};
  document.querySelectorAll('#settings-speed input[data-mode]').forEach((el) => {
    const input = /** @type {HTMLInputElement} */ (el);
    if (input.value.trim()) out[/** @type {string} */ (input.dataset.mode)] = Number(input.value);
  });
  return out;
}

/** "Prosjektinnstillinger…" in the Prosjekt menu: the project's name and codespace. */
export function openProjectSettings() {
  if (!app.meta) return;
  $('pop-name').value = app.meta.name ?? '';
  $('pop-codespace').textContent = app.meta.codespace ?? '';
  renderSpeedSettings();
  renderEnturSettings();
  // Incorporate external datasets (backlog 163): behind the flag, and closed each time the dialog opens
  const ext = /** @type {HTMLDetailsElement | null} */ (document.getElementById('settings-external'));
  if (ext) { ext.hidden = !EXTERNAL; ext.open = false; }
  renderExternalSettings();
  if (EXTERNAL && app.externalFs !== app.fs) void refreshExternal();
  $('settings-dlg').showModal();
  $('pop-name').focus();
}

function closePop() {
  if ($('settings-dlg').open) $('settings-dlg').close();
}

// ─── Messages ───────────────────────────────────────────────────────────────
/**
 * What to tell the user when writing to the project folder failed. A locked file gets a hint
 * about synced folders, the usual cause.
 * @param {any} e
 */
export function failureText(e) {
  const text = t('actionFailed', e?.message);
  return isFileLockError(e) ? `${text} ${t('fileLockedHint')}` : text;
}

/** Show a message in a dialog. @param {string} text */
export function showMessage(text) {
  $('msg-text').textContent = text;
  if (!$('msg-dlg').open) $('msg-dlg').showModal();
}

/**
 * Run something that writes to the project folder. The button that started it is disabled while
 * it runs (no double runs), and a failure is shown to the user instead of disappearing.
 * @param {() => Promise<any>} action
 * @param {HTMLButtonElement | null} [trigger]
 * @returns {Promise<boolean>} true when it succeeded
 */
export async function runAction(action, trigger = null) {
  if (trigger) trigger.disabled = true;
  try {
    await action();
    return true;
  } catch (e) {
    showMessage(failureText(e));
    return false;
  } finally {
    if (trigger) trigger.disabled = false;
  }
}

// ─── Panels (lines, map) ───────────────────────────────────────────────────────
const MAP_WIDTH_KEY = 'nepos.mapWidth';
const NAV_WIDTH_KEY = 'nepos.navWidth';
const NAV_MIN = 160, NAV_MAX = 480;
/** What the map pane leaves for the timetable when dragged wide. */
const TIMETABLE_MIN = 400;

const panels = {
  nav: { el: null, rz: null, w: 220, open: true },
  map: { el: null, rz: null, w: 300, open: false },
};
/** The map pinned open (user 2026-10-30): unpinned, it opens in the stop column and hides outside it. */
let mapPin = false;

export const mapPinned = () => mapPin;

/** Pin the map open, or unpin it. @param {boolean} on */
export function pinMap(on) {
  mapPin = on;
  document.getElementById('pin-map')?.classList.toggle('on', on);
}

/** Open or open-and-pin the map (Alt+M, the strip); Alt+M on a pinned map unpins and hides it. */
function toggleMap() {
  if (panels.map.open && mapPin) { pinMap(false); togglePanel('map'); return; }
  pinMap(true);
  openPanel('map');
}

/** The map follows the stop column while it is not pinned. @param {boolean} want */
export function autoMap(want) {
  if (mapPin || panels.map.open === want) return;
  togglePanel('map');
}

/** @type {(() => void)[]} */
const panelListeners = [];

/** @param {'nav' | 'map'} side */
/** Open a side panel if it is closed. @param {'nav' | 'map'} side */
export function openPanel(side) {
  if (!panels[side].open) togglePanel(side);
}

export function panelOpen(side) {
  return panels[side].open;
}

/** Called after a side panel opens or closes. @param {() => void} fn */
export function onPanelToggle(fn) {
  addOnce(panelListeners, fn);
}

/** @param {'nav' | 'map'} side */
function applyPanel(side) {
  const p = panels[side];
  p.el.style.width = p.open ? `${p.w}px` : '0';
  p.rz.style.display = p.open ? '' : 'none';
  const strip = $('map-strip');
  if (strip) strip.hidden = panels.map.open; // the closed map is a strip at the timetable's edge
}

/** @param {'nav' | 'map'} side */

function togglePanel(side) {
  panels[side].open = !panels[side].open;
  applyPanel(side);
  for (const fn of panelListeners) fn();
}

// ─── Pages (Alt+1…6, or 7 with the Import tab) ─────────────────────────
let curPage = 'edit';

/** @type {((page: string) => boolean)[]} */
const tabGuards = [];

/** A question before another tab is opened (a click or Alt+number): false keeps the page where it is. @param {(page: string) => boolean} fn */
export function addTabGuard(fn) {
  addOnce(tabGuards, fn);
}

/** Open a tab the user chose, unless a guard says no. @param {string} page */
function goTab(page) {
  if (page !== curPage && !tabGuards.every((guard) => guard(page))) return;
  setPage(page);
}

/** The tabs that are shown, left to right: Alt+1 is the first. */
const shownTabs = () => /** @type {HTMLElement[]} */ ([...document.querySelectorAll('#tabbar .tab[data-page]')]).filter((tab) => !tab.hidden);

/** Number the tabs that are shown (a tab held back from this build has no number, and the others close the gap). */
export function numberTabs() {
  document.querySelectorAll('#tabbar .tab[data-page]').forEach((tab) => tab.removeAttribute('title'));
  shownTabs().forEach((tab, i) => tab.setAttribute('title', `Alt+${i + 1}`));
}

/** @param {string} id */
/** @type {(() => void)[]} */
const beforeViewChange = [];

/** Run before the view changes away from the edit page (e.g. commit a half-typed cell). @param {() => void} fn */
export function onBeforeViewChange(fn) {
  addOnce(beforeViewChange, fn);
}

export function setPage(id) {
  if (curPage === 'edit' && id !== 'edit') for (const fn of beforeViewChange) fn();
  curPage = id;
  document.querySelectorAll('.page').forEach((p) => p.classList.remove('active'));
  document.querySelectorAll('.tab[data-page]').forEach((tab) => tab.classList.remove('active'));
  $(`page-${id}`)?.classList.add('active');
  document.querySelector(`.tab[data-page="${id}"]`)?.classList.add('active');
  for (const fn of refreshers) fn();
}

export function currentPage() {
  return curPage;
}

/** Without an open project there is nothing to switch between: the Editor page holds the start screen,
 * and the other tabs stay locked until a project is open (user 2026-11-03). */
function tabsLocked() {
  return !app.meta;
}

function updateTabs() {
  const locked = tabsLocked();
  document.querySelectorAll('.tab[data-page]').forEach((tab) => {
    const lock = locked && /** @type {HTMLElement} */ (tab).dataset.page !== 'edit';
    tab.classList.toggle('locked', lock);
    if (lock) tab.setAttribute('aria-disabled', 'true'); else tab.removeAttribute('aria-disabled');
  });
}

/** Wire up the shell once at start-up. */
let keysWired = false;

const TEXT_FIELDS = 'input:not([type]), input[type=text], input[type=search]';
/** Chrome offers the user's own name and address for fields it guesses are "name" fields, and
 * ignores autocomplete="off" for them; a value it does not know switches its autofill off. */
function noAutofill(/** @type {ParentNode} */ root) {
  if (root instanceof HTMLInputElement && root.matches(TEXT_FIELDS)) root.setAttribute('autocomplete', 'nepos-no-autofill');
  root.querySelectorAll?.(TEXT_FIELDS).forEach((el) => el.setAttribute('autocomplete', 'nepos-no-autofill'));
}
let autofillWatched = false;

export function initShell() {
  noAutofill(document);
  if (!autofillWatched) {
    autofillWatched = true;
    new MutationObserver((records) => {
      for (const r of records) for (const n of r.addedNodes) if (n.nodeType === 1) noAutofill(/** @type {Element} */ (n));
    }).observe(document.body, { childList: true, subtree: true });
  }
  $('el-ver').textContent = `v${VERSION}`;


  $('pop-cancel').addEventListener('click', closePop);
  $('pop-save').addEventListener('click', async () => {
    if (!app.fs || !app.meta) return;
    const fs = app.fs, meta = app.meta;
    const ok = await runAction(async () => {
      const named = await writeProjectName(fs, meta, $('pop-name').value);
      app.meta = await writeSpeedLimits(fs, named, typedSpeedLimits());
    }, $('pop-save'));
    if (!ok) return;
    closePop();
    refreshAll();
  });

  $('msg-close').addEventListener('click', () => $('msg-dlg').close());

  panels.map.open = false; // the map starts closed
  // The map pane keeps its width in this browser (user test 2026-10-16)
  try { const w = Number(localStorage.getItem(MAP_WIDTH_KEY)); if (w >= 120) panels.map.w = w; } catch { /* the default */ }
  try { const w = Number(localStorage.getItem(NAV_WIDTH_KEY)); panels.nav.w = w >= NAV_MIN && w <= NAV_MAX ? w : 220; } catch { /* the default */ }
  panels.nav.el = $('panel-nav');
  panels.map.el = $('panel-map');
  panels.nav.rz = $('rh-nav');
  panels.map.rz = $('rh-map');
  applyPanel('nav');
  applyPanel('map');
  panels.nav.open = true; // the mini view is always shown (navigation spec §3.1)
  applyPanel('nav');
  $('map-strip').addEventListener('click', () => toggleMap());
  $('close-map').addEventListener('click', () => { pinMap(false); if (panels.map.open) togglePanel('map'); });
  $('pin-map')?.addEventListener('click', () => pinMap(!mapPin));

  /** @type {{ side: 'nav' | 'map', x0: number, w0: number } | null} */
  let drag = null;
  document.querySelectorAll('.rz-handle').forEach((h) => {
    h.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const side = /** @type {'nav' | 'map'} */ (/** @type {HTMLElement} */ (h).dataset.side);
      drag = { side, x0: /** @type {MouseEvent} */ (e).clientX, w0: panels[side].w };
      h.classList.add('active');
    });
  });
  document.addEventListener('mousemove', (e) => {
    if (!drag) return;
    // The map panel sits right of the sheet (dragging left widens it), the navigator left of it (dragging right widens it).
    const dx = drag.side === 'map' ? drag.x0 - e.clientX : e.clientX - drag.x0;
    // The map may take most of the window (seeing more of it matters), leaving room for the timetable
    const max = drag.side === 'map' ? Math.max(480, window.innerWidth - TIMETABLE_MIN - panels.nav.w) : NAV_MAX;
    panels[drag.side].w = Math.max(drag.side === 'map' ? 120 : NAV_MIN, Math.min(max, drag.w0 + dx));
    panels[drag.side].el.style.width = `${panels[drag.side].w}px`;
  });
  document.addEventListener('mouseup', () => {
    if (!drag) return;
    $(`rh-${drag.side}`).classList.remove('active');
    try { localStorage.setItem(drag.side === 'map' ? MAP_WIDTH_KEY : NAV_WIDTH_KEY, String(panels[drag.side].w)); } catch { /* not remembered */ }
    drag = null;
  });

  document.querySelectorAll('.tab[data-page]').forEach((tab) => {
    tab.addEventListener('click', () => {
      const page = /** @type {string} */ (/** @type {HTMLElement} */ (tab).dataset.page);
      if (!tabsLocked() || page === 'edit') goTab(page);
    });
  });

  // View and panel shortcuts (navigation spec §8). Capture phase, so they work from text fields and
  // the grid never sees them; nothing changes behind an open window. F2 belongs to the grid.
  if (!keysWired) document.addEventListener('keydown', (e) => {
    if (document.querySelector('dialog[open]')) return;
    if (!e.altKey || e.ctrlKey || e.metaKey) return;
    // A power tool on: finish with it first (Esc) — nothing else opens or changes page (user 2026-10-24)
    if (document.body.classList.contains('pt-on')) { if (!['j', 'i', 'l'].includes(e.key.toLowerCase())) { e.preventDefault(); e.stopPropagation(); } return; }
    // The map is part of the timetable page: Alt+M opens and closes it there.
    if (e.key.toLowerCase() === 'm') { if (curPage === 'edit' && app.editorKind === 'line') { e.preventDefault(); e.stopPropagation(); toggleMap(); } return; }
    // The destination columns, likewise (destination displays spec)
    if (e.key.toLowerCase() === 'd') { if (curPage === 'edit' && app.editorKind === 'line' && !document.body.classList.contains('marey-on')) { e.preventDefault(); e.stopPropagation(); toggleDestColumns(); } return; }
    // The visual timetable (Marey chart, 2.5): in place of the timetable
    if (e.key.toLowerCase() === 'v') { if (curPage === 'edit' && app.editorKind === 'line' && app.routeState) { e.preventDefault(); e.stopPropagation(); toggleMarey(); } return; }
    // the tabs in the order shown; a tab held back from this build (a feature flag) has no shortcut
    const view = /^[1-9]$/.test(e.key) ? shownTabs()[Number(e.key) - 1]?.dataset.page : undefined;
    if (view) { e.preventDefault(); e.stopPropagation(); if (!tabsLocked() || view === 'edit') goTab(view); }
  }, true);
  keysWired = true; // the document outlives a re-initialised shell (tests): one listener only

  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
}
