// Table-set tabs above the grid (timetable structure spec §2, navigation spec §1): one tab per
// table set (#TRA). Click switches; right-click opens a menu (new, duplicate, edit, delete); double-click
// or Edit opens a dialog with the name and the direction (user 2026-10-19); "+" adds one (stops copied in
// the same or reversed order); "×" on the active tab deletes it. A tab reads "<name> [<direction>]".
import { app } from './state.js';
import { $, onRefresh, markDirty, showMessage } from './shell.js';
import { t } from '../i18n/strings.js';
import { addTableSet, deleteTableSet, tableSetHasData, duplicateTableSet, blankGrid } from './route-state.js';
import { DIRECTION_TYPES } from '../core/directions.js';
import { readNumbering, isNumbering, effectiveTripNo, blockTripNo, MAX_REAL, MAX_GEN } from '../core/trip-numbers.js';
import { render as renderGrid } from './grid.js';
import { placeMenu } from './place-menu.js';
import { switchTableSet, isRouteReadOnly, storeGrid } from './route-editor.js';
import { toggleDestColumns, destColumnsOpen, onDestToggle } from './dest-columns.js';
import { toggleMarey, mareyOn } from './marey-view.js';
import { toggleFareView, fareViewOn } from './fare-view.js';
import { FARES } from './features.js';
import { openModeMenu } from './mode-menu.js';
import { createOrgPicker } from './org-picker.js';
import { modeIconSvg } from './mode-icons.js';
import { addToProjectCopy } from './org-register.js';
import { modeLabel, submodeLabel } from '../i18n/modes.js';
import { findRole } from '../core/orgs.js';
import { setSubmodeChoices } from '../core/set-own.js';

const langOf = () => (app.settings.lang === 'en' ? 'en' : 'no');
/** The organisation's name, from the register or the project's copy, else `fallback` (a name a line stored), else its ID. @param {string} id @param {string} [fallback] */
const orgName = (id, fallback) => findRole(app.orgRegister?.companies ?? [], id)?.company.name ?? findRole(app.orgs, id)?.company.name ?? (fallback || id);
/** What a table set that differs from its line has of its own, as words: its submode and its operator. @param {any} rs @param {any} set */
function ownWords(rs, set) {
  const sub = set.submode && set.submode !== rs.submode ? submodeLabel(set.submode, langOf()) : '';
  const lineOperator = (rs.sek ?? []).find((/** @type {any} */ s) => s.isOperator)?.orgId;
  return [sub, set.operator && set.operator !== lineOperator ? orgName(set.operator) : ''].filter(Boolean).join(' · ');
}

export function renderTableSetTabs() {
  const el = $('ts-tabs');
  if (!el) return;
  const rs = app.routeState;
  el.innerHTML = '';
  el.hidden = !rs;
  if (!rs) return;
  const ro = isRouteReadOnly();
  for (const set of rs.tableSets) {
    const tab = document.createElement('div');
    tab.className = `ts-tab${set.id === rs.activeSet ? ' active' : ''}`;
    tab.dataset.set = String(set.id);
    const name = document.createElement('span');
    // A table set needs a name: unnamed (only a new line's) is red, like "No calendar" (user 2026-10-29)
    name.className = `ts-name${set.name ? '' : ' ts-unnamed'}`;
    name.textContent = set.name || t('tableSetUnnamed');
    // The whole tab is the surface, the direction part too (user 2026-10-19)
    tab.addEventListener('click', () => { if (set.id !== rs.activeSet) switchTableSet(set.id); });
    tab.addEventListener('dblclick', (e) => { if (!ro && !/** @type {Element} */ (e.target).closest('.ts-del')) openEditDialog(set.id); });
    tab.addEventListener('contextmenu', (e) => { e.preventDefault(); if (!ro) openTabMenu(set.id, e.clientX, e.clientY); });
    // A set with a submode of its own (a school bus set on a local bus line) shows that submode's icon; its submode and
    // operator are the tab's tooltip
    if (set.submode && rs.mode && set.submode !== rs.submode) {
      const icon = document.createElement('span');
      icon.className = 'ts-sub';
      icon.title = submodeLabel(set.submode, langOf());
      icon.innerHTML = modeIconSvg(rs.mode, set.submode);
      tab.appendChild(icon);
    }
    const words = ownWords(rs, set);
    if (words) tab.title = words;
    tab.appendChild(name);
    if (set.direction) {
      const dir = document.createElement('span');
      dir.className = 'ts-dir';
      dir.textContent = `[${t(`dir_${set.direction}`)}]`;
      tab.appendChild(dir);
    }
    if (!ro && set.id === rs.activeSet && rs.tableSets.length > 1) {
      const del = document.createElement('button');
      del.className = 'ts-del';
      del.textContent = '×';
      del.title = t('deleteTableSet');
      del.addEventListener('click', () => deleteSet(set.id));
      tab.appendChild(del);
    }
    el.appendChild(tab);
  }
  if (!ro) {
    const add = document.createElement('button');
    add.className = 'ts-add';
    add.textContent = '+';
    add.title = t('newTableSet');
    add.addEventListener('click', () => openNewTableSet());
    el.appendChild(add);
  }
  // The destination columns' toggle, at the right end of the row (destination displays spec)
  const dest = document.createElement('button');
  dest.className = `ts-dest-toggle${destColumnsOpen() ? ' on' : ''}`;
  dest.textContent = t('destToggle');
  dest.title = 'Alt+D';
  dest.addEventListener('click', toggleDestColumns);
  dest.disabled = mareyOn(); // nothing to show while the visual timetable is open
  el.appendChild(dest);
  // The visual timetable (Marey chart, 2.5), next to it
  const marey = document.createElement('button');
  marey.className = `ts-marey-toggle${mareyOn() ? ' on' : ''}`;
  marey.textContent = t('mrToggle');
  marey.title = 'Alt+V';
  marey.addEventListener('click', toggleMarey);
  el.appendChild(marey);
  // The fares view (backlog 125)
  if (FARES) {
    const fares = document.createElement('button');
    fares.className = `ts-fare-toggle ts-marey-toggle${fareViewOn() ? ' on' : ''}`;
    fares.textContent = t('fareToggle');
    fares.addEventListener('click', toggleFareView);
    el.appendChild(fares);
  }
}

/** Delete a table set (the active one, after switching to it), asking when it has data. @param {number} setId */
function deleteSet(setId) {
  const rs = app.routeState;
  if (!rs) return;
  if (rs.tableSets.length <= 1) { showMessage(t('lastTableSet')); return; }
  storeGrid(); // the grid on screen counts as data too
  const set = rs.tableSets.find((/** @type {any} */ x) => x.id === setId);
  if (tableSetHasData(rs, setId) && !confirm(t('deleteTableSetConfirm', set?.name || t('tableSetUnnamed')))) return;
  if (rs.activeSet !== setId) switchTableSet(setId);
  if (!deleteTableSet(rs)) { showMessage(t('lastTableSet')); return; }
  markDirty();
  switchTableSet(rs.activeSet, { store: false });
}

/** The tab's menu: new, duplicate, edit, delete. @param {number} setId @param {number} x @param {number} y */
function openTabMenu(setId, x, y) {
  const m = $('ts-menu');
  m.dataset.set = String(setId);
  m.style.display = 'block';
  placeMenu(m, x, y);
}
function hideTabMenu() { const m = $('ts-menu'); if (m) m.style.display = 'none'; }

const numEl = (/** @type {string} */ id) => /** @type {HTMLInputElement} */ ($(id));

/** The trip-number part of the edit dialog: its fields from the set's numbering (backlog 83). @param {import('../core/trip-numbers.js').Numbering | null | undefined} n */
function fillNumbering(n) {
  const opts = (/** @type {number} */ max) => Array.from({ length: max + 1 }, (_, i) => `<option value="${i}">${i}</option>`).join('');
  numEl('tse-tn-real').innerHTML = opts(MAX_REAL);
  numEl('tse-tn-gen').innerHTML = opts(MAX_GEN);
  numEl('tse-tn-parity').innerHTML = [['', 'tnsAny'], ['even', 'tnsEven'], ['odd', 'tnsOdd']].map(([v, k]) => `<option value="${v}">${t(k)}</option>`).join('');
  numEl('tse-tn-prefix').value = n?.prefix ?? '';
  numEl('tse-tn-real').value = String(n?.real ?? 0);
  numEl('tse-tn-gen').value = String(n?.gen ?? 0);
  numEl('tse-tn-parity').value = n?.parity ?? '';
  numEl('tse-tn-uset').checked = !!n?.uniqueSet;
  numEl('tse-tn-uline').checked = !!n?.uniqueLine;
  showNumberingExample();
}

/** @returns {import('../core/trip-numbers.js').Numbering} */
function readNumberingForm() {
  return /** @type {any} */ (readNumbering([
    numEl('tse-tn-prefix').value, numEl('tse-tn-real').value, numEl('tse-tn-gen').value, numEl('tse-tn-parity').value,
    numEl('tse-tn-uset').checked ? '1' : '', numEl('tse-tn-uline').checked ? '1' : '',
  ])) ?? { prefix: '', real: 0, gen: 0, parity: '', uniqueSet: false, uniqueLine: false };
}

function showNumberingExample() {
  const n = readNumberingForm();
  const ex = $('tse-tn-ex');
  if (!n.real) { ex.textContent = t('tnsNoExample'); return; }
  const real = effectiveTripNo('7', n);
  ex.textContent = n.gen ? t('tnsExample', real, `${blockTripNo('7', n, 1)}, ${blockTripNo('7', n, 2)} …`) : t('tnsExample', real, '—');
}

/** What the open Edit dialog has chosen for the set's own submode and operator; stored on OK. @type {{ submode: string, operator: string, picked: import('../core/orgs.js').Company | null }} */
let own = { submode: '', operator: '', picked: null };

/** The line's own submode (else its mode) as words, for "same as the line". @param {any} rs */
const lineSubmodeWords = (rs) => (rs.submode ? submodeLabel(rs.submode, langOf()) : modeLabel(rs.mode, langOf()));

/** Show the dialog's submode and operator choices as they stand. @param {any} rs */
function drawOwn(rs) {
  const sub = /** @type {HTMLButtonElement} */ ($('tse-sub'));
  sub.disabled = !rs.mode; // the mode is the line's: without one there is nothing to choose from
  sub.innerHTML = rs.mode ? `${modeIconSvg(rs.mode, own.submode || rs.submode)} ` : '';
  sub.append(rs.mode ? (own.submode ? submodeLabel(own.submode, langOf()) : t('tsoSame', lineSubmodeWords(rs))) : t('tsoNeedMode'));

  const lineOp = (rs.sek ?? []).find((/** @type {any} */ s) => s.isOperator);
  const hit = own.operator ? findRole(app.orgRegister?.companies ?? app.orgs, own.operator) : null;
  const known = hit && hit.role === 'operator' ? hit : null;
  const box = $('tse-op');
  box.innerHTML = '';
  box.appendChild(createOrgPicker({
    role: 'operator', currentId: own.operator, currentName: known?.company.name ?? orgName(own.operator),
    projectCompanies: app.orgs, registerCompanies: app.orgRegister?.companies ?? [],
    invalid: own.operator && !known ? t('orgNotInRegister') : '', disabled: false,
    emptyLabel: lineOp ? t('tsoSame', orgName(String(lineOp.orgId), lineOp.name)) : t('tsoSameNone'),
    onPick: (company) => {
      const id = company.operator?.id ?? '';
      own.operator = id === lineOp?.orgId ? '' : id; // the line's own operator is "same as the line"
      own.picked = own.operator ? company : null;
      drawOwn(rs);
    },
  }));
  $('tse-op-clear').hidden = !own.operator;
}

/** The submode menu: the line's mode's submodes, "same as the line" first. */
function openOwnSubmodeMenu() {
  const rs = app.routeState;
  if (!rs?.mode) return;
  openModeMenu($('tse-sub'), {
    mode: rs.mode, submode: own.submode, lang: langOf(), noneLabel: t('tsoSame', lineSubmodeWords(rs)),
    submodes: setSubmodeChoices(rs.mode, rs.submode, own.submode).filter((s) => s !== rs.submode), // the line's own is the first row
    onPick: (_mode, sub) => { own.submode = sub; drawOwn(rs); },
  });
}

/** The edit dialog: the set's name, direction, own submode and operator, and trip numbers. @param {number} setId */
export function openEditDialog(setId) {
  if (isRouteReadOnly()) return; // a damaged line cannot be saved; a problem in the list leads here too
  const rs = app.routeState;
  const set = rs?.tableSets.find((/** @type {any} */ x) => x.id === setId);
  if (!set) return;
  const dlg = $('tse-dlg');
  dlg.dataset.set = String(setId);
  const name = /** @type {HTMLInputElement} */ ($('tse-name'));
  name.value = set.name;
  name.classList.remove('invalid');
  const dir = /** @type {HTMLSelectElement} */ ($('tse-dir'));
  dir.innerHTML = ['', ...DIRECTION_TYPES].map((d) => `<option value="${d}">${t(d ? `dir_${d}` : 'dirNone')}</option>`).join('');
  dir.value = set.direction ?? '';
  // what the line has anyway is "same as the line"
  own = { submode: set.submode === rs.submode ? '' : set.submode ?? '', operator: set.operator && set.operator === rs.sek?.find((/** @type {any} */ s) => s.isOperator)?.orgId ? '' : set.operator ?? '', picked: null };
  drawOwn(rs);
  fillNumbering(set.numbering);
  dlg.showModal();
  name.focus();
  name.select();
}

function applyEditDialog() {
  const rs = app.routeState;
  const dlg = $('tse-dlg');
  const set = rs?.tableSets.find((/** @type {any} */ x) => x.id === Number(dlg.dataset.set));
  if (!set) { dlg.close(); return; }
  const name = /** @type {HTMLInputElement} */ ($('tse-name'));
  if (!name.value.trim()) { name.classList.add('invalid'); return; }
  set.name = name.value.trim();
  set.direction = /** @type {HTMLSelectElement} */ ($('tse-dir')).value;
  set.submode = own.submode;
  set.operator = own.operator;
  if (own.picked) addToProjectCopy(own.picked, 'operator'); // as when the line's operator is picked
  const n = readNumberingForm();
  set.numbering = isNumbering(n) ? n : null;
  dlg.close();
  markDirty();
  renderTableSetTabs();
  renderGrid(); // the trip-number row shows the new template (markDirty does not redraw an already dirty route)
}

/** The new-table-set dialog (timetable structure spec §2): name, and the stops to start with (copied from `from`). @param {number} [from] */
function openNewTableSet(from) {
  $('ts-dlg').dataset.from = from != null ? String(from) : '';
  const name = /** @type {HTMLInputElement} */ ($('ts-dlg-name'));
  name.value = '';
  name.classList.remove('invalid');
  /** @type {HTMLInputElement} */ ($('ts-stops-same')).checked = true;
  $('ts-dlg').showModal();
  name.focus();
}

function createFromDialog() {
  const rs = app.routeState;
  const name = /** @type {HTMLInputElement} */ ($('ts-dlg-name'));
  if (!rs) return;
  if (!name.value.trim()) { name.classList.add('invalid'); return; }
  const stops = /** @type {HTMLInputElement | null} */ (document.querySelector('input[name="ts-stops"]:checked'))?.value ?? 'same';
  storeGrid();
  const from = Number($('ts-dlg').dataset.from) || rs.activeSet; // "Ny…" from a tab's menu copies that tab
  const id = addTableSet(rs, name.value.trim(), { reversed: stops === 'reversed', from });
  if (stops === 'empty') for (const per of rs.periods.filter((/** @type {any} */ p) => p.setId === id)) rs.grids[`${per.id}:${id}`] = blankGrid();
  $('ts-dlg').close();
  markDirty();
  switchTableSet(id, { store: false });
}

let dialogWired = false;
export function initTableSetTabs() {
  onRefresh(renderTableSetTabs);
  onDestToggle(renderTableSetTabs); // the toggle shows whether the columns are open
  if (dialogWired) return;
  dialogWired = true;
  document.addEventListener('click', (e) => {
    const target = /** @type {HTMLElement} */ (e.target);
    if (target.id === 'ts-dlg-ok') createFromDialog();
    else if (target.id === 'ts-dlg-cancel') $('ts-dlg').close();
    else if (target.id === 'tse-ok') applyEditDialog();
    else if (target.id === 'tse-cancel') $('tse-dlg').close();
    else if (target.closest?.('#tse-sub')) openOwnSubmodeMenu();
    else if (target.id === 'tse-op-clear') { own.operator = ''; own.picked = null; if (app.routeState) drawOwn(app.routeState); }
    else if (target.closest?.('#ts-menu .gci')) {
      const id = Number($('ts-menu').dataset.set);
      const rs = app.routeState;
      hideTabMenu();
      if (!rs) return;
      const item = /** @type {HTMLElement} */ (target.closest('.gci')).id;
      if (item === 'tsm-new') openNewTableSet(id);
      else if (item === 'tsm-edit') openEditDialog(id);
      else if (item === 'tsm-del') deleteSet(id);
      else if (item === 'tsm-dup') {
        storeGrid();
        const src = rs.tableSets.find((/** @type {any} */ x) => x.id === id);
        const newId = duplicateTableSet(rs, id, t('tableSetCopyName', src?.name || t('tableSetUnnamed')));
        markDirty();
        switchTableSet(newId, { store: false });
      }
    }
  });
  document.addEventListener('keydown', (e) => {
    const id = /** @type {HTMLElement} */ (e.target).id;
    if (e.key === 'Escape') hideTabMenu();
    if (id.startsWith('tse-tn-')) { e.stopPropagation(); return; } // the grid must not react to typing here
    if (id !== 'ts-dlg-name' && id !== 'tse-name' && id !== 'tse-dir') return;
    e.stopPropagation(); // the grid must not react to typing in the dialogs
    if (e.key === 'Enter') { e.preventDefault(); if (id === 'ts-dlg-name') createFromDialog(); else applyEditDialog(); }
  }, true);
  // A click outside the tab menu closes it
  document.addEventListener('mousedown', (e) => { if (!/** @type {HTMLElement} */ (e.target).closest?.('#ts-menu')) hideTabMenu(); });
  for (const ev of ['input', 'change']) $('tse-dlg').addEventListener(ev, showNumberingExample);
}
