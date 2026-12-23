// Opening, creating and reopening projects, and the empty-state placeholder.
import { app } from './state.js';
import { $, onRefresh, refreshAll, showMessage, runAction, beforeLeave, addLeaveGuard, applyTheme, setPage } from './shell.js';
import { setTool, toolMayLeave } from './power-tools.js';
import { mareyOn, toggleMarey } from './marey-view.js';
import { fareViewOn, toggleFareView, discardFareViewEdits } from './fare-view.js';
import { t } from '../i18n/strings.js';
import { createHandleFs } from '../project/fs.js';
import { hasFolderAccess } from '../project/folder-access.js';
import { openProject, updateOutdatedRoutes } from '../project/open.js';
import { createProject } from '../project/create.js';
import { findFileNameProblems, repairFileNames } from '../project/repair.js';
import { summarizeIntegrity } from '../core/integrity/check.js';
import { normalizeCodespace } from '../core/codespace.js';
import { recodeProject } from '../core/recode.js';
import { writeRoute } from '../project/routes.js';
import { writeBrandings } from '../project/brandings-store.js';
import { writeOrgs } from '../project/orgs-store.js';
import { writeProjectCodespace } from '../project/meta.js';
import { loadRecentFolders, rememberFolder, forgetFolder, keepRecentFolders, sameFolder } from './recent-folders.js';

/** @type {() => Promise<void>} the menu reloads its list */
let onRecentChanged = async () => {};
/** @param {() => Promise<void>} fn */
export function setOnRecentChanged(fn) {
  onRecentChanged = fn;
}
import { clearGrid } from './grid.js';
import { loadProjectQuays } from './quays.js';
import { syncProjectCopy } from './org-register.js';
import { openFailureMessage, createFailureMessage, issueMessage, summaryMessage, fileNameMessage } from './messages.js';
import { readAllLinks } from '../project/links-store.js';
import { lineLabel } from './line-info.js';

/**
 * Routing and Hubs hold work that leaving loses (a proposal, a routing whose file write failed). Every way out of the project
 * (close, open, recent, new, copy, rename, codespace) asks the tool's own question first, as leaving the tool does (click test 117).
 * An export leaves nothing, and what is not saved is not exported: it asks nothing. @param {string} [reason]
 */
const toolLeaveGuard = async (reason) => reason === 'export' || toolMayLeave();

/**
 * The views of the project that goes away: nothing of it may stay on screen. The question was asked by beforeLeave, so Routing
 * and Hubs close without asking again; the Fares view's typed prices were saved or counted there (a project leaves only after
 * 'Save all' or a Cancel), so what is left of them is dropped with the view.
 */
function closeViews() {
  setTool('', true);
  if (mareyOn()) toggleMarey();
  if (fareViewOn()) { discardFareViewEdits(); toggleFareView(); }
}

/** Notes to show in the next project check (settings reset, format upgraded). @type {string[]} */
let pendingNotes = [];

const supported = () => hasFolderAccess();

/** The project folder opened last, and its token (`app.projectKey`); it outlives a close, so closing and opening the same folder is the same project. @type {{ fs: any, handle: any, key: object } | null} */
let lastOpened = null;

/**
 * The token of the project folder being opened: the last one's when it is the same folder (told apart by the browser's own
 * comparison, never by the name: two folders may both be called "Rutedata"), else a new one (click test 88, backlog 153).
 * @param {any} fs @param {any} handle
 */
async function projectKeyFor(fs, handle) {
  const last = lastOpened;
  const same = !!last && (last.fs === fs || (!!handle && !!last.handle && (await sameFolder(last.handle, handle))));
  const key = same && last ? last.key : {};
  lastOpened = { fs, handle, key };
  return key;
}

/**
 * Load a project folder into the app.
 * @param {import('../project/fs.js').ProjectFs} fs
 * @param {{ handle?: any, sample?: boolean, landing?: boolean }} [opts] landing: show Oppgaver (when the user opens it, not on a reload)
 * @returns {Promise<boolean>} whether the project opened
 */
export async function openFs(fs, { handle = null, sample = false, landing = false } = {}) {
  let result, lineLinks, fileNameProblems;
  /** @type {{ code: string, backup: string }[]} links files that could not be read: moved to the backups, said in the project check */
  const brokenLinks = [];
  try {
    result = await openProject(fs);
    if (result.ok) { lineLinks = await readAllLinks(fs, { onBroken: (b) => brokenLinks.push(b) }); fileNameProblems = await findFileNameProblems(fs); }
  } catch (e) {
    showMessage(t('open:error', /** @type {Error} */ (e).message));
    return false;
  }
  if (result.ok === false) {
    showMessage(openFailureMessage(result));
    return false;
  }
  const projectKey = await projectKeyFor(fs, handle);
  closeViews(); // the old project's Routing, Visual and Fares views go with it: nothing of them may write into the new one
  Object.assign(app, {
    fs, handle, projectKey, sampleMode: sample,
    meta: result.meta, settings: result.settings,
    orgs: result.orgs, orgsError: result.orgsError,
    brandings: result.brandings, brandingsError: result.brandingsError,
    labels: result.labels ?? [], labelsError: result.labelsError ?? null,
    vehicles: result.vehicles ?? [], vehiclesError: result.vehiclesError ?? null, groups: result.groups ?? [], groupsError: result.groupsError ?? null, fares: result.fares ?? { categories: [], products: [] }, faresError: result.faresError ?? null, networks: new Map((result.networks ?? []).map((/** @type {any} */ n) => [n.id, n])), networksError: result.networksError ?? null, exports: result.exports ?? {},
    lineLinks,
    calendars: result.calendars, calendarsError: result.calendarsError,
    routes: result.routes, activeRoute: null, routeState: null, dirty: false, drafts: new Map(), calendarDrafts: new Map(), calendarSelected: null, editorKind: 'line', fareDrafts: new Map(), fareSelected: null, resourceDrafts: new Map(), resourceSelected: null, networkDrafts: new Map(), networkSelected: null, calendarMonth: '',
    fileNameProblems,
  });
  pendingNotes = [];
  if (result.settingsRecovered) pendingNotes.push(t('settingsRecovered'));
  if (result.migrated) pendingNotes.push(t('migrated'));
  for (const b of brokenLinks) pendingNotes.push(t('linksBroken', lineLabel(b.code), b.backup)); // the line opens without routes: the user is told (click test 40)
  if (handle) {
    await rememberFolder(handle);
    await onRecentChanged();
    app.lastHandle = handle;
  }
  if (landing) setPage('tasks'); // Oppgaver is a project's first page (dashboard design 2026-10-21; its own tab, user 2026-11-01)
  refreshAll();
  showProjectCheck();
  void syncProjectCopy(); // the organisation copy follows Entur's register (organisations spec §3.2)
  void loadProjectQuays(); // advisory, in the background (spec §7.2)
  return true;
}

/** Notes for the project check dialog; cleared once shown. */
export function takePendingNotes() {
  const notes = pendingNotes;
  pendingNotes = [];
  return notes;
}

/**
 * The project check dialog: summary, notes, the files that need action with their issues,
 * file-name problems, and buttons to update outdated files and repair file names.
 * @param {{ always?: boolean }} [opts]
 */
export function showProjectCheck({ always = false } = {}) {
  const notes = takePendingNotes();
  const summary = summarizeIntegrity(app.routes);
  const attention = summary.outdated + summary.damaged + app.fileNameProblems.length + notes.length;
  if (!attention && !always) return;

  const body = $('check-body');
  const parts = [`<p><strong>${escapeHtml(summaryMessage(summary))}</strong></p>`];
  for (const note of notes) parts.push(`<p>${escapeHtml(note)}</p>`);

  for (const route of app.routes.filter((r) => r.status !== 'ok')) {
    const badge = `<span class="n2-badge ${route.status}">${escapeHtml(t(route.status === 'damaged' ? 'statusDamaged' : 'statusOutdated'))}</span>`;
    const issues = route.issues.filter((i) => i.severity !== 'note').map((i) => `<li>${escapeHtml(issueMessage(i))}</li>`).join('');
    parts.push(`<div class="n2-file"><div class="n2-file-head">${escapeHtml(route.code)} ${badge}</div><ul>${issues}</ul></div>`);
  }

  if (app.fileNameProblems.length) {
    const items = app.fileNameProblems.map((p) => `<li>${escapeHtml(fileNameMessage(p))}</li>`).join('');
    parts.push(`<div class="n2-file"><div class="n2-file-head">${escapeHtml(t('fileNamesTitle'))}</div><ul>${items}</ul></div>`);
  }
  // The mild remarks (a vehicle sign or another language Nepos does not keep): last, as hints. They never open the check by themselves.
  const remarks = app.routes.flatMap((r) => r.issues.filter((i) => i.severity === 'note').map((i) => `<p class="n2-hint">${escapeHtml(r.code)}: ${escapeHtml(issueMessage(i))}</p>`));
  if (remarks.length) parts.push(`<div class="n2-file"><div class="n2-file-head">${escapeHtml(t('checkRemarks'))}</div>${remarks.join('')}</div>`);
  body.innerHTML = parts.join('');

  const actions = $('check-actions');
  actions.innerHTML = '';
  if (summary.outdated > 0) actions.appendChild(button(t('updateOutdated', summary.outdated), updateOutdated));
  const repairable = app.fileNameProblems.filter((p) => p.rename).length;
  if (repairable > 0) actions.appendChild(button(t('repairNames', repairable), repairNames));
  actions.appendChild(button(t('close'), () => $('check-dlg').close(), true));

  if (!$('check-dlg').open) $('check-dlg').showModal();
}

/** @param {HTMLButtonElement} trigger */
async function updateOutdated(trigger) {
  if (!app.fs || !app.meta) return;
  const fs = app.fs;
  const ok = await runAction(async () => {
    const updated = await updateOutdatedRoutes(fs, { meta: app.meta, orgs: app.orgs, routes: app.routes });
    app.routes = app.routes.map((r) => updated.find((u) => u.code === r.code) ?? r);
  }, trigger);
  refreshAll();
  if (ok) showProjectCheck({ always: true });
}

/** @param {HTMLButtonElement} trigger */
async function repairNames(trigger) {
  if (!app.fs) return;
  if (!(await beforeLeave())) return;
  const fs = app.fs;
  await runAction(() => repairFileNames(fs, app.fileNameProblems), trigger);
  $('check-dlg').close();
  // Reopen either way: after a failure some of the renames may already have happened.
  await openFs(fs, { handle: app.handle, sample: app.sampleMode });
}

/** @param {any} handle */
async function hasPermission(handle, ask) {
  const opts = { mode: 'readwrite' };
  if ((await handle.queryPermission(opts)) === 'granted') return true;
  return ask && (await handle.requestPermission(opts)) === 'granted';
}

/**
 * Open a remembered folder ("Åpne nylig", "Reopen"). Asks first what would be lost; a refused permission keeps the current
 * project and says so.
 * @param {any} handle
 */
export async function openRecent(handle) {
  if (!(await beforeLeave())) return false;
  return openAsked(handle);
}

/** The rest of openRecent, for a caller that has asked already (Open project asks before its picker: once, not again after it). @param {any} handle */
async function openAsked(handle) {
  let granted = false;
  try { granted = await hasPermission(handle, true); } catch { granted = false; }
  // A folder that was moved or deleted still has a handle; reading it fails.
  let exists = true;
  if (granted) try { await handle.values().next(); } catch { exists = false; }
  if (!granted || !exists) {
    if (confirm(t(exists ? 'recentNoAccessForget' : 'recentGoneForget', handle.name))) {
      await forgetFolder(handle);
      await onRecentChanged();
    }
    return false;
  }
  return openFs(createHandleFs(handle), { handle, landing: true });
}


export async function pickAndOpen() {
  if (!supported()) { showMessage(t('unsupportedBrowser')); return; }
  if (!(await beforeLeave())) return;
  try {
    const handle = await /** @type {any} */ (window).showDirectoryPicker({ mode: 'readwrite', id: 'nepos-project' });
    await openAsked(handle);
  } catch (e) {
    if (/** @type {Error} */ (e).name !== 'AbortError') showMessage(t('open:error', /** @type {Error} */ (e).message));
  }
}

/** Close the open project (after the unsaved-changes check). */
export async function closeProject() {
  if (!app.meta || !(await beforeLeave())) return;
  closeViews();
  setPage('edit'); // without a project the tabs are locked: back to the start screen
  Object.assign(app, { fs: null, handle: null, meta: null, routes: [], orgs: [], orgsError: null, brandings: [], brandingsError: null, labels: [], labelsError: null, vehicles: [], vehiclesError: null, groups: [], groupsError: null, fares: { categories: [], products: [] }, faresError: null, networks: new Map(), networksError: null, exports: {}, lineLinks: new Map(),
    calendars: [], calendarsError: null, activeRoute: null, routeState: null, dirty: false, drafts: new Map(), calendarDrafts: new Map(), calendarSelected: null, editorKind: 'line', fareDrafts: new Map(), fareSelected: null, resourceDrafts: new Map(), resourceSelected: null, networkDrafts: new Map(), networkSelected: null, fileNameProblems: [], sampleMode: false });
  clearGrid();
  refreshAll();
}

/** Copy the project's data/ into an empty folder the user picks, then open the copy (navigation spec §6). */
export async function copyProject() {
  if (!app.fs || !app.meta || !(await beforeLeave())) return;
  const from = app.fs;
  let handle;
  try {
    handle = await /** @type {any} */ (window).showDirectoryPicker({ mode: 'readwrite', id: 'nepos-copy' });
  } catch (e) {
    if (/** @type {Error} */ (e).name !== 'AbortError') showMessage(t('open:error', /** @type {Error} */ (e).message));
    return;
  }
  const to = createHandleFs(handle);
  const found = (await to.list('')).filter((e) => !/^(desktop\.ini|thumbs\.db|\.ds_store)$/i.test(e.name));
  if (found.length) { showMessage(t('create:folder-not-empty', found.slice(0, 5).map((e) => e.name).join(', '))); return; }
  /** @param {string} dir */
  const copyTree = async (dir) => {
    for (const entry of await from.list(dir)) {
      const path = `${dir}/${entry.name}`;
      if (entry.kind === 'directory') await copyTree(path);
      else { const bytes = await from.readBytes(path); if (bytes) await to.writeBytes(path, bytes); }
    }
  };
  if (!(await runAction(() => copyTree('data')))) return;
  await openFs(to, { handle, landing: true });
}

// ─── New project dialog ─────────────────────────────────────────────────────
/** The language and theme when the dialog opened: Cancel goes back to them. */
let before = { lang: 'no', theme: 'system' };

export async function openNewDialog() {
  if (!(await beforeLeave())) return;
  $('new-name').value = '';
  $('new-cs').value = '';
  $('new-error').textContent = '';
  // Language and light/dark from the start (user 2026-10-19): a new project's settings start from these
  before = { lang: app.settings.lang, theme: app.settings.theme };
  for (const lang of ['no', 'en']) $(`new-lang-${lang}`).checked = app.settings.lang === lang;
  for (const theme of ['light', 'dark', 'system']) $(`new-theme-${theme}`).checked = app.settings.theme === theme;
  $('new-dlg').showModal();
  $('new-name').focus();
}

async function createFromDialog() {
  const cs = normalizeCodespace($('new-cs').value);
  if (cs.ok === false) {
    $('new-error').textContent = t(`create:codespace-${cs.error}`);
    return;
  }
  let handle;
  try {
    handle = await /** @type {any} */ (window).showDirectoryPicker({ mode: 'readwrite', id: 'nepos-project' });
  } catch (e) {
    if (/** @type {Error} */ (e).name !== 'AbortError') $('new-error').textContent = t('open:error', /** @type {Error} */ (e).message);
    return;
  }
  const fs = createHandleFs(handle);
  /** @type {any} */
  let result;
  const ok = await runAction(async () => { result = await createProject(fs, { name: $('new-name').value, codespace: cs.value, settings: { lang: app.settings.lang, theme: app.settings.theme } }); }, $('new-create'));
  if (!ok) return;
  if (result.ok === false) {
    $('new-error').textContent = createFailureMessage(result);
    return;
  }
  $('new-dlg').close();
  await openFs(fs, { handle, landing: true });
}

// ─── Placeholder (shown where the grid will be) ─────────────────────────────
/**
 * @param {string} label
 * @param {(trigger: HTMLButtonElement) => void} onClick receives the button, e.g. to disable it while working
 * @param {boolean} [primary]
 */
function button(label, onClick, primary = false) {
  const b = document.createElement('button');
  b.className = primary ? 'open-btn' : 'pop-btn';
  b.textContent = label;
  b.addEventListener('click', () => onClick(b));
  return b;
}

export function renderPlaceholder() {
  const actions = $('grid-ph-actions');
  const info = $('grid-ph-info');
  actions.innerHTML = '';
  info.innerHTML = '';
  $('grid-ph').style.display = app.routeState ? 'none' : '';
  const browserNotice = !supported() && !app.sampleMode;
  $('grid-ph').classList.toggle('n2-ph-notice', browserNotice);

  if (browserNotice) {
    $('grid-ph-h').textContent = t('unsupportedBrowserTitle');
    $('grid-ph-s').textContent = t('unsupportedBrowser');
    return;
  }
  if (!app.meta) {
    $('grid-ph-h').textContent = 'Nepos';
    $('grid-ph-s').textContent = t('noProjectOpen');
    if (app.lastHandle) actions.appendChild(button(t('reopen', app.lastHandle.name), () => openRecent(app.lastHandle), true));
    actions.appendChild(button(t('openProject'), pickAndOpen, !app.lastHandle));
    actions.appendChild(button(t('newProject'), openNewDialog));
    return;
  }
  $('grid-ph-h').textContent = app.meta.name || app.meta.codespace;
  $('grid-ph-s').textContent = t('noRouteOpen');
}

/** @param {string} s */
function escapeHtml(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Wire up project actions and, unless told not to, try to reopen the last folder.
 * @param {{ restoreLast?: boolean }} [opts]
 */
// ─── Change the codespace (Prosjekt → Bytt codespace…) ───────────────────────
/** The codespace is locked in Project settings; changing it is a conversion of the whole project. */
export function openCodespaceDialog() {
  if (!app.meta || !app.fs) return;
  $('cs-current').textContent = app.meta.codespace;
  /** @type {HTMLInputElement} */ ($('cs-new')).value = '';
  $('cs-error').textContent = '';
  $('cs-dlg').showModal();
  $('cs-new').focus();
}

async function applyCodespace() {
  const fs = app.fs, meta = app.meta;
  if (!fs || !meta) return;
  const parsed = normalizeCodespace(/** @type {HTMLInputElement} */ ($('cs-new')).value);
  if (parsed.ok === false) { $('cs-error').textContent = t(`create:codespace-${parsed.error}`); return; }
  const from = meta.codespace, to = parsed.value;
  if (to === from) { $('cs-dlg').close(); return; }
  $('cs-dlg').close();
  // Unsaved edits still hold the old IDs: save them first (or stop).
  if (!(await beforeLeave())) return;
  // Nepos never edits a damaged file; those keep the old codespace and are named.
  const skipped = app.routes.filter((r) => r.status === 'damaged').map((r) => r.code);
  const out = recodeProject(from, to, { brandings: app.brandings, orgs: app.orgs,
    routes: app.routes.filter((r) => r.status !== 'damaged').map(({ code, text }) => ({ code, text })) });
  const ok = await runAction(async () => {
    for (const r of out.routes) if (r.changed) await writeRoute(fs, r.code, r.text); // backups kept
    if (!app.brandingsError && JSON.stringify(out.brandings) !== JSON.stringify(app.brandings)) await writeBrandings(fs, out.brandings);
    if (!app.orgsError && JSON.stringify(out.orgs) !== JSON.stringify(app.orgs)) await writeOrgs(fs, out.orgs);
    await writeProjectCodespace(fs, meta, to);
  });
  await openFs(fs, { handle: app.handle, sample: app.sampleMode });
  if (ok) showMessage([t('csDone', from, to), skipped.length ? t('csSkipped', skipped.join(', ')) : ''].filter(Boolean).join('\n'));
}

export async function initProjectUi({ restoreLast = true } = {}) {
  addLeaveGuard(toolLeaveGuard); // before the first await: a test or the app may close a project at once
  $('cs-ok').addEventListener('click', () => { void applyCodespace(); });
  $('cs-cancel').addEventListener('click', () => $('cs-dlg').close());
  $('cs-new').addEventListener('keydown', (/** @type {KeyboardEvent} */ e) => { if (e.key === 'Enter') { e.preventDefault(); void applyCodespace(); } });
  // Cancel (or Esc) keeps the open project's language and theme; they are the new project's only once it is made
  const revert = () => {
    if (app.settings.lang === before.lang && app.settings.theme === before.theme) return;
    app.settings.lang = before.lang; app.settings.theme = before.theme;
    applyTheme(); refreshAll();
  };
  $('new-cancel').addEventListener('click', () => { revert(); $('new-dlg').close(); });
  $('new-dlg').addEventListener('cancel', revert);
  // The choices apply at once, so the dialog itself shows them
  for (const lang of ['no', 'en']) $(`new-lang-${lang}`).addEventListener('change', () => { app.settings.lang = lang; refreshAll(); });
  for (const theme of ['light', 'dark', 'system']) $(`new-theme-${theme}`).addEventListener('change', () => { app.settings.theme = theme; applyTheme(); });
  $('new-create').addEventListener('click', createFromDialog);
  onRefresh(renderPlaceholder);
  if (!supported()) return;
  void keepRecentFolders();
  if (!restoreLast) return;
  try { // whatever goes wrong with the last project, the app still starts (and the message says what)
    const last = (await loadRecentFolders())[0]?.handle;
    if (!last) return;
    app.lastHandle = last;
    if (await hasPermission(last, false)) await openFs(createHandleFs(last), { handle: last, landing: true });
    else refreshAll();
  } catch (e) {
    showMessage(t('open:error', /** @type {Error} */ (e).message));
    refreshAll();
  }
}
