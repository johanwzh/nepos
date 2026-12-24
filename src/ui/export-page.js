// The Export page (F4): check the whole project, then write the NeTEx delivery into
// exports/<time>/ in the project folder. Errors block the export; warnings never do.
import { app } from './state.js';
import { $, onRefresh, refreshAll, runAction, beforeLeave, persistSettings, showMessage, failureText, currentPage } from './shell.js';
import { projectIssues, lineLabel, lineState } from './line-info.js';
import { t } from '../i18n/strings.js';
import { parseERN } from '../core/ern/parse.js';
import { orgExportMode, writeOrgExportMode } from '../project/meta.js';
import { checkForExport } from '../core/export-check.js';
import { routedLinks } from '../core/features.js';
import { buildDelivery } from '../core/netex/export.js';
import { writeExport } from '../project/export.js';
import { listRoutes, readRoute, routeSavedAt } from '../project/routes.js';
import { checkRouteFile } from '../core/integrity/check.js';
import { quayInfo, refreshProjectQuays } from './quays.js';
import { stopPlaceOf } from './fare-drafts.js';
import { groupIssues } from '../core/issue-groups.js';
import { recordExports, writeExports } from '../project/exports-store.js';
import { lineFingerprint } from './line-fingerprint.js';
import { justCreatedLines } from './line-rows.js';
import { GROUPS_EXPORT, EXTERNAL } from './features.js';
import { loadExternal } from '../project/external-store.js';
import { refreshExternal, renderExternal, initExternalSection, onExternalChanged, todayLocal } from './external-section.js';

/** @param {string} s */
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The last check, for the project it was made for. */
let result = /** @type {{ fs: any, issues: import('../core/export-check.js').CheckIssue[] } | null} */ (null);
let status = /** @type {{ fs: any, text: string, bad: boolean } | null} */ (null);

let busy = false;

/**
 * Run one check or export at a time; a failure is shown instead of disappearing.
 * @param {() => Promise<void>} work
 */
async function exclusive(work) {
  if (busy) return;
  busy = true;
  renderExportPage();
  try {
    await work();
  } catch (e) {
    result = null;
    renderResults();
    showMessage(failureText(e));
  } finally {
    busy = false;
    renderExportPage();
  }
}

/**
 * Save first, read the route files again from disk and check their integrity (spec §9), look the
 * Quays up again (spec §7.2), then check everything for the export.
 * @returns {Promise<{ routes: { code: string, rs: any }[], issues: import('../core/export-check.js').CheckIssue[] } | null>}
 *   null when the user cancelled, or another project was opened meanwhile
 */
async function runCheck() {
  const fs = app.fs, meta = app.meta;
  if (!meta || !fs) return null;
  if (!(await beforeLeave('export'))) return null;
  if (app.fs !== fs) return null;
  $('val-results').textContent = t('checking');

  // The files as they are now: another program (or a colleague) may have changed them.
  /** @type {{ code: string, text: string, status: string, issues: any[], savedAt: number | null }[]} */
  const fresh = [];
  for (const code of await listRoutes(fs)) {
    const text = await readRoute(fs, code);
    if (text === null) continue;
    fresh.push({ code, text, savedAt: await routeSavedAt(fs, code), ...checkRouteFile(text) });
  }
  if (app.fs !== fs) return null;
  const changedOnDisk = fresh.filter((r) => app.routes.some((old) => old.code === r.code && old.text !== r.text)).map((r) => r.code);
  for (const r of fresh) if (!app.routes.some((old) => old.code === r.code)) justCreatedLines.add(r.code); // a file put in the folder meanwhile: the Editor list shows it
  app.routes = /** @type {any} */ (fresh);

  await refreshProjectQuays();
  if (app.fs !== fs) return null;

  const routes = fresh.map((r) => ({
    code: r.code,
    savedAt: r.savedAt,
    status: r.status,
    problem: r.status === 'damaged' ? (({ code, line, detail }) => `${t(`issue:${code}`, detail ?? '')}${line ? ` (${t('lineNo', line)})` : ''}`)(/** @type {any} */ (r.issues.find((i) => i.severity === 'damaged') ?? {})) : '',
    rs: r.status === 'damaged' ? null : parseERN(r.text, { lang: /** @type {'no' | 'en'} */ (app.settings.lang) }),
    // "Eksporteres: nei" (#EKS;0), read from the text too: a damaged line is not parsed (user 2026-10-18)
    excluded: /^\s*#EKS;\s*0\s*$/m.test(r.text),
  }));
  const orgsProblem = app.orgsError ? 'unreadable' : '';
  // Lines set to "Eksporteres: nei" are left out entirely (navigation spec §4), damaged or not; other
  // damaged lines are still checked (and block the export).
  const exported = routes.filter((r) => (r.rs ? r.rs.exported !== false : !r.excluded));
  const issues = checkForExport({ routes: exported, orgs: app.orgs, register: app.orgRegister?.companies ?? null, orgMode: orgExportMode(meta), codespace: meta.codespace, orgsProblem, brandings: app.brandings, brandingsProblem: app.brandingsError ? 'unreadable' : '', calendars: app.calendars, calendarsProblem: app.calendarsError ? 'unreadable' : '', quayInfo, changedOnDisk, vehicles: app.vehicles ?? [], speedLimits: meta.speedLimits ?? null, links: routedLinks(app.lineLinks), groups: GROUPS_EXPORT ? app.groups : [],
    fares: app.settings.exportFares ? app.fares : null, faresProblem: app.faresError ? 'unreadable' : '', stopPlaceOf });
  result = { fs, issues };
  refreshAll(); // the route list shows the files as they are now
  return { routes: exported.map(({ code, rs }) => ({ code, rs })), issues };
}

/**
 * What the delivery is built from: the project as it is now and the lines given (export and check build it the same way).
 * @param {{ code: string, rs: any }[]} routes
 */
function deliveryInput(routes) {
  const meta = /** @type {NonNullable<typeof app.meta>} */ (app.meta);
  return { codespace: meta.codespace, deliveryName: meta.name, routes, orgs: app.orgs, orgMode: orgExportMode(meta), brandings: app.brandings, calendars: app.calendars,
    links: routedLinks(app.lineLinks), quayInfo, vehicles: app.vehicles ?? [], groups: GROUPS_EXPORT ? app.groups : [],
    fares: app.settings.exportFares ? app.fares : null, stopPlaceOf };
}

let checkSeq = 0;
/** Let the browser draw what was just set, before something slow runs. */
const painted = () => new Promise((resolve) => { if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(resolve, 0)); else setTimeout(resolve, 0); });

/**
 * The exported datasets checked together with the project's lines (backlog 163 part 2, spec §6.2): the delivery is built in memory and
 * thrown away, nothing is written. The lines are as they are now, unsaved changes included, like the live check. Not when a dataset has
 * errors of its own (they are shown as they are) or when the lines have errors (the delivery cannot be built from them).
 */
export async function checkDatasets() {
  const fs = app.fs, meta = app.meta;
  const seq = ++checkSeq;
  const list = app.externalFs === fs ? app.external : [];
  const used = list.flatMap((e) => (e.exported && e.dataset ? [e.dataset] : []));
  if (!EXTERNAL || !fs || !meta || !used.length) { app.externalCheck = null; renderExternal(); return; }
  app.externalCheck = { fs, state: 'checking', issues: [], inBoth: [] };
  renderExternal();
  await painted();
  if (seq !== checkSeq || app.fs !== fs) return;
  /** @type {NonNullable<typeof app.externalCheck>} */
  let next;
  try {
    if (used.some((d) => d.issues.some((i) => i.level === 'error'))) next = { fs, state: 'own-errors', issues: [], inBoth: [] };
    else if (projectIssues().some((i) => i.level === 'error')) next = { fs, state: 'lines-first', issues: [], inBoth: [] };
    else {
      const routes = app.routes.map((r) => ({ code: r.code, rs: lineState(r.code) })).filter((r) => r.rs && r.rs.exported !== false);
      const built = buildDelivery(deliveryInput(routes), used, { orgs: app.orgs, today: todayLocal() });
      next = { fs, state: 'done', issues: built.issues, inBoth: built.inBoth ?? [] };
    }
  } catch (e) {
    next = { fs, state: 'failed', issues: [], inBoth: [], message: e instanceof Error ? e.message : String(e) };
  }
  if (seq !== checkSeq || app.fs !== fs) return;
  app.externalCheck = next;
  renderExternal();
}

async function runExport() {
  const fs = app.fs, meta = app.meta;
  const checked = await runCheck();
  if (!checked || !fs || !meta || app.fs !== fs) return;
  // External datasets (backlog 163): only the exported ones are read, and only with the feature on. None: nothing changes.
  /** @type {import('../core/netex/external.js').ExternalDataset[]} */
  let datasets = [];
  if (EXTERNAL) {
    const list = await loadExternal(fs, meta.codespace, todayLocal(), { onlyExported: true });
    if (app.fs !== fs) return;
    datasets = list.flatMap((e) => (e.exported && e.dataset ? [e.dataset] : []));
    const own = datasets.flatMap((d) => d.issues);
    if (own.length) { result = { fs, issues: [...checked.issues, .../** @type {any[]} */ (own)] }; renderResults(); }
    if (own.some((i) => i.level === 'error')) { setStatus(t('exportBlocked'), true); return; }
  }
  if (checked.issues.some((i) => i.level === 'error')) {
    setStatus(t('exportBlocked'), true);
    return;
  }
  const built = buildDelivery(deliveryInput(checked.routes), datasets, { orgs: app.orgs, today: todayLocal() });
  if (datasets.length) { app.externalCheck = { fs, state: 'done', issues: built.issues, inBoth: built.inBoth ?? [] }; renderExternal(); }
  if (built.issues.length) {
    result = { fs, issues: [...(result?.issues ?? checked.issues), .../** @type {any[]} */ (built.issues)] };
    renderResults();
  }
  if (built.issues.some((i) => i.level === 'error')) { setStatus(t('exportBlocked'), true); return; }
  const files = built.files;
  const asZip = app.settings.exportAsZip !== false;
  let written = '';
  const ok = await runAction(async () => { written = await writeExport(fs, files, { codespace: meta.codespace, asZip }); });
  if (ok) {
    // Remember the export of each line, for Tasks (user 2026-10-21): when, and what it looked like
    app.exports = recordExports(app.exports ?? {}, checked.routes.map(({ code, rs }) => ({ code, hash: lineFingerprint(code, rs).hash })), new Date());
    await runAction(() => writeExports(fs, app.exports));
    // Where it is, from the project folder (a web page knows no more of the path than that), as Explorer writes it
    const place = [app.handle?.name ?? app.meta?.name ?? '', ...written.split('/')].filter(Boolean).join('\\');
    setStatus(t('exportDone', place, files.length), false);
  }
}

/** @param {string} text @param {boolean} bad */
function setStatus(text, bad) {
  status = { fs: app.fs, text, bad };
  renderStatus();
}

function renderStatus() {
  const el = $('export-status');
  const current = status && status.fs === app.fs ? status : null;
  el.textContent = current?.text ?? '';
  el.classList.toggle('bad', !!current?.bad);
}

/** @param {import('../core/export-check.js').CheckIssue} i */
function issueLine(i) {
  const place = [/** @type {any} */ (i).dataset ?? '', i.route ? lineLabel(i.route) : '', i.where?.tableSet, i.where?.period, i.where?.column ? t('columnLabel', i.where.column) : '', i.code.startsWith('booking-') && i.detail === 'line' ? t('bkLine') : '']
    .filter(Boolean).join(' · ');
  return `<div class="n2-issue ${i.level}">
    <span class="n2-issue-ico">${i.level === 'error' ? '✖' : '⚠'}</span>
    ${place ? `<span class="n2-issue-where">${esc(place)}</span>` : ''}
    <span class="n2-issue-text">${esc(t(`chk:${i.code}`, i.detail ?? ''))}</span>
  </div>`;
}

/**
 * A kind of problem on a line (user 2026-10-21): one issue as before; several as one row with a count that opens to
 * the single issues, so hundreds of columns do not push the export button out of reach.
 * @param {import('../core/issue-groups.js').IssueGroup} g
 */
function groupLine(g) {
  if (g.count === 1) return issueLine(g.issues[0]);
  const first = g.issues[0];
  return `<details class="n2-group ${g.level}"><summary class="n2-issue ${g.level}">
    <span class="n2-issue-ico">${g.level === 'error' ? '✖' : '⚠'}</span>
    ${g.route ? `<span class="n2-issue-where">${esc(lineLabel(g.route))}</span>` : ''}
    <span class="n2-issue-text">${esc(t(`chk:${g.code}`, first.detail ?? ''))}</span>
    <span class="n2-group-count">×${g.count}</span>
  </summary>${g.issues.map(issueLine).join('')}</details>`;
}

function renderResults() {
  const el = $('val-results');
  const run = result && result.fs === app.fs ? result : null;
  // The live check runs only while the page is shown (it covers every line).
  if (!app.meta || (!run && currentPage() !== 'export')) { el.innerHTML = ''; return; }
  // The last export run while on this page, else the live check of the lines as they are now.
  const current = run ?? { issues: projectIssues() };
  const live = current !== result ? `<div class="n2-issue-live">${esc(t('liveCheckNote'))}</div>` : '';
  if (!current.issues.length) { el.innerHTML = `${live}<span class="n2-issue-ok">✔ ${esc(t('checkClean'))}</span>`; return; }
  const errors = current.issues.filter((i) => i.level === 'error').length;
  const warnings = current.issues.length - errors;
  el.innerHTML = `${live}<div class="n2-issue-summary">${esc(t('checkSummary', errors, warnings))}</div>${groupIssues(current.issues).map(groupLine).join('')}`;
}

let wasOnPage = false;

/** Opening the Export page starts the slow part of the check: asking NSR about the stops (spec §5). */
function onPageEnter() {
  result = null;
  const fs = app.fs;
  if (!fs) return;
  void (async () => {
    await refreshExternal();
    await refreshProjectQuays().catch(() => {});
    if (app.fs !== fs || currentPage() !== 'export') return;
    renderResults();
    await checkDatasets();
  })();
}

function renderExportPage() {
  const onPage = currentPage() === 'export';
  if (onPage && !wasOnPage) { wasOnPage = true; onPageEnter(); }
  else if (!onPage) wasOnPage = false;
  const open = !!app.meta;
  $('btn-netex').disabled = !open || busy;
  $('chk-zip').disabled = !open;
  $('chk-zip').checked = app.settings.exportAsZip !== false;
  $('chk-fares').disabled = !open;
  $('chk-fares').checked = !!app.settings.exportFares;
  const mode = orgExportMode(app.meta);
  for (const id of ['org-mode-codespace', 'org-mode-nog']) {
    $(id).disabled = !open;
    $(id).checked = $(id).value === mode;
  }
  renderResults();
  renderStatus();
  renderExternal();
}

export function initExportPage() {
  onRefresh(renderExportPage);
  initExternalSection();
  onExternalChanged(() => { if (currentPage() === 'export') void checkDatasets(); });
  $('btn-netex').addEventListener('click', () => exclusive(runExport));
  $('chk-zip').addEventListener('change', () => {
    app.settings.exportAsZip = $('chk-zip').checked;
    runAction(persistSettings);
  });
  $('chk-fares').addEventListener('change', () => {
    app.settings.exportFares = $('chk-fares').checked;
    runAction(persistSettings);
  });
  for (const id of ['org-mode-codespace', 'org-mode-nog']) {
    $(id).addEventListener('change', () => {
      const fs = app.fs, meta = app.meta;
      if (!fs || !meta || !$(id).checked) return;
      const mode = /** @type {'codespace' | 'nog'} */ ($(id).value);
      void runAction(async () => { app.meta = await writeOrgExportMode(fs, meta, mode); }).then((ok) => { if (ok && currentPage() === 'export') void checkDatasets(); });
    });
  }
  renderExportPage();
}
