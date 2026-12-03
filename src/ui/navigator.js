// The navigator (2.8 part C, backlog 88): one pane for everything the project holds. A search filter over all of it,
// a folding group per kind (rows from the shared item model, project-items.js), a New menu above Tools.
// Rows: icon or calendar marker, name, the unsaved dot right after the name; issues in small print under the name.
import { app } from './state.js';
import { $, onRefresh, onLinesChanged, notifyLinesChanged, setPage } from './shell.js';
import { newRoute } from './route-editor.js';
import { t } from '../i18n/strings.js';
import { hasFolderAccess } from '../project/folder-access.js';
import { projectItems, openItem } from './project-items.js';
import { newDraft } from './calendars-page.js';
import { newBrandingDraft, newTagDraft } from './resources-page.js';
import { openNetworkOrGroupDialog } from './networks.js';
import { unsavedDot } from './components.js';
import { onEditorShown } from './editor-host.js';
import { openList } from './lists-page.js';

/** @typedef {import('./project-items.js').Item} Item @typedef {import('./project-items.js').ItemKind} ItemKind */

/** @param {string} s */
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const FOLDS_KEY = 'nepos.navFolds';
/** The search text lasts the session. */
let query = '';

/** @returns {Record<string, boolean>} */
function loadFolds() {
  try { const v = JSON.parse(localStorage.getItem(FOLDS_KEY) ?? '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}
/** @param {Record<string, boolean>} folds */
function saveFolds(folds) {
  try { localStorage.setItem(FOLDS_KEY, JSON.stringify(folds)); } catch { /* not remembered */ }
}

/** Does the item match the search text (case-insensitive)? @param {Item} item */
const matches = (item) => item.search.toLowerCase().includes(query.trim().toLowerCase());

/** @param {Item} item */
function rowHtml(item) {
  const dot = item.unsaved ? unsavedDot() : '';
  const problems = item.errors + item.warnings;
  const issues = problems ? `<div class="nav-issues${item.errors ? ' has-errors' : ''}">${esc(t('navIssues', item.errors, item.warnings))}</div>` : '';
  const icon = `<span class="nav-ic">${item.iconSvg}</span>`; // a fixed slot in every row
  return `<div class="rl-top">${icon}<span class="rl-code">${esc(item.name)}</span>${dot}</div>${issues}`;
}

export function renderNavigator() {
  const el = $('route-list');
  el.innerHTML = '';
  const newBtn = /** @type {HTMLButtonElement | null} */ (document.getElementById('nav-new'));
  if (newBtn) { newBtn.textContent = t('navNew'); newBtn.disabled = !app.meta; }
  if (!app.meta) {
    // a browser that cannot open folders gets its explanation on the start screen, not a hint to open one
    if (hasFolderAccess()) el.innerHTML = `<div class="route-list-hint">${esc(t('noProjectOpen'))}</div>`;
    return;
  }
  const searching = query.trim() !== '';
  const folds = loadFolds();
  let shown = 0;
  for (const g of projectItems()) {
    const items = searching ? g.items.filter(matches) : g.items;
    if (searching && !items.length) continue;
    shown++;
    const folded = !searching && !!folds[g.kind];
    const group = document.createElement('div');
    group.className = `nav-group${folded ? ' folded' : ''}`;
    group.dataset.kind = g.kind;
    const hdr = document.createElement('div');
    hdr.className = 'nav-ghdr';
    hdr.innerHTML = `<span class="nav-gname">${esc(t(`navG${g.kind[0].toUpperCase()}${g.kind.slice(1)}`))}</span><span class="nav-gcount">${items.length}</span><button type="button" class="nav-fold" title="${esc(t('navFold'))}">${folded ? '▲' : '▼'}</button>`;
    hdr.addEventListener('click', () => {
      if (searching) return; // a search shows every group with matches, open
      const f = loadFolds();
      f[g.kind] = !f[g.kind];
      saveFolds(f);
      renderNavigator();
    });
    group.appendChild(hdr);
    if (!folded) for (const item of items) group.appendChild(rowEl(item));
    el.appendChild(group);
  }
  if (searching && !shown) el.innerHTML = `<div class="route-list-hint">${esc(t('navNoMatches'))}</div>`;
}

/** @param {Item} item */
function rowEl(item) {
  const div = document.createElement('div');
  div.className = `route-item nav-item nav-${item.kind}${item.active ? ' active' : ''}${item.notExported ? ' rl-not-exported' : ''}${item.state ? ` nav-state-${item.state}` : ''}`;
  div.dataset.kind = item.kind;
  div.dataset.id = item.id;
  div.innerHTML = rowHtml(item);
  div.title = item.title ?? item.name;
  div.addEventListener('click', () => openItem(item));
  return div;
}

// ─── The New menu ────────────────────────────────────────────────────────────
/** @returns {{ kind: string, label: string, enabled: boolean, run: () => void }[]} */
function newEntries() {
  return [
    { kind: 'line', label: t('navNewLine'), enabled: true, run: () => { void newRoute(); } },
    { kind: 'calendar', label: t('navNewCalendar'), enabled: !app.calendarsError, run: () => newDraft() },
    { kind: 'branding', label: t('navNewBranding'), enabled: !app.brandingsError, run: () => newBrandingDraft() },
    { kind: 'vehicle', label: t('navNewVehicle'), enabled: !app.vehiclesError, run: () => newTagDraft('vehicle') },
    { kind: 'label', label: t('navNewLabel'), enabled: !app.labelsError, run: () => newTagDraft('label') },
    { kind: 'network', label: t('navNewNetwork'), enabled: true, run: () => openNetworkOrGroupDialog('net', null, { onDone: notifyLinesChanged }) },
  ];
}

function closeNewMenu() { document.querySelector('.nav-new-menu')?.remove(); }

function toggleNewMenu() {
  if (document.querySelector('.nav-new-menu')) { closeNewMenu(); return; }
  const btn = $('nav-new');
  if (!app.meta) return;
  const menu = document.createElement('div');
  menu.className = 'map-ctx nav-new-menu';
  for (const e of newEntries()) {
    const b = document.createElement('button');
    b.textContent = e.label;
    b.dataset.kind = e.kind;
    b.disabled = !e.enabled;
    b.addEventListener('click', () => { closeNewMenu(); e.run(); });
    menu.appendChild(b);
  }
  document.body.appendChild(menu);
  // above the button: the button sits at the bottom of the pane
  const r = btn.getBoundingClientRect();
  menu.style.left = `${Math.round(r.left)}px`;
  menu.style.top = `${Math.max(8, Math.round(r.top - menu.offsetHeight - 2))}px`;
  setTimeout(() => document.addEventListener('mousedown', (ev) => { if (!menu.contains(/** @type {Node} */ (ev.target))) menu.remove(); }, { once: true }), 0);
}

export function initNavigator() {
  onRefresh(renderNavigator);
  onEditorShown(renderNavigator);
  onLinesChanged(renderNavigator);
  const input = /** @type {HTMLInputElement | null} */ (document.getElementById('nav-search'));
  if (input && !input.dataset.wired) {
    input.dataset.wired = '1';
    input.value = query;
    input.addEventListener('input', () => { query = input.value; renderNavigator(); });
    // keys typed here must not reach the grid; Esc clears the search
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape' && input.value) { input.value = ''; query = ''; renderNavigator(); }
    });
  }
  // ⤢: the Lists tab at the group of the item the Editor shows (the line when none)
  const open = document.getElementById('close-nav');
  if (open && !open.dataset.wired) {
    open.dataset.wired = '1';
    open.addEventListener('click', () => {
      if (!app.meta) return;
      const shown = projectItems().find((g) => g.items.some((i) => i.active));
      openList(shown?.kind ?? 'line');
    });
  }
  const btn = document.getElementById('nav-new');
  if (btn && !btn.dataset.wired) { btn.dataset.wired = '1'; btn.addEventListener('click', toggleNewMenu); }
}
