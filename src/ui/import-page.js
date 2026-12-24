// The Import tab (import design §4): pick a NeTEx zip, choose its lines, then the batch: the Import Lines list with the
// Calendars and Organisations steps at the top, a line's own view, and the navigation pane on the right. Import writes
// everything in one action; nothing is written before. Behind the IMPORT flag (on in every build from 2.7).
import { app } from './state.js';
import { showInEditor } from './editor-host.js';
import { openList } from './lists-page.js';
import { $, onRefresh, refreshAll, runAction, currentPage, addLeaveGuard, addTabGuard, numberTabs, showMessage } from './shell.js';
import { t } from '../i18n/strings.js';
import { IMPORT } from './features.js';
import { confirmLostLetters } from './lost-letters.js';
import { imp, resetImport, batchOpen, openDataset, startBatch, discardBatch, linksLeft, chosenCalendars, importedLines, calendarStep, changeCalendars,
  calendarsChangeAsks, lineCheck, newRound, orgStep, orgFor, attachOrg, canImport, importPlan, tripDays, filesUnreadable, transformOf, setTransform,
  markArranged, changeSettings, ignoreOf, setIgnore, offersJoin, setLineSubmode } from './import-state.js';
import { setName as setNameOf } from '../core/import/plan.js';
import { renderImportLine } from './import-line.js';
import { lineNetwork } from '../core/import/orgs.js';
import { createListView } from './list-view.js';
import { createOrgPicker } from './org-picker.js';
import { renderMonthsView } from './year-view.js';
import { modeIconSvg } from './mode-icons.js';
import { openModeMenu } from './mode-menu.js';
import { modeLabel } from '../i18n/modes.js';
import { submodeChoices } from '../core/modes.js';
import { onQuaysLoaded } from './quays.js';
import { calendarDays, setDays, normalizeRanges, weekdayOf } from '../core/calendars.js';
import { newCalendar, writeCalendars } from '../project/calendars-store.js';
import { writeOrgs } from '../project/orgs-store.js';
import { writeRoute } from '../project/routes.js';
import { writeLineLinks } from '../project/links-store.js';
import { checkRouteFile } from '../core/integrity/check.js';
import { compareRouteCodes } from '../core/route-codes.js';
import { justCreatedLines } from './line-rows.js';

/** @typedef {import('../core/import/issues.js').Issue} Issue */

/** @param {any} s */
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** @param {string} d YYYYMMDD */
const dmy = (d) => `${d.slice(6, 8)}.${d.slice(4, 6)}.${d.slice(0, 4)}`;
/** A date with its weekday: "fr 24.12.2026". @param {string} d */
const dayText = (d) => `${t('impWeekday')[weekdayOf(d) - 1] ?? ''} ${dmy(d)}`;
/** @param {HTMLElement} root @param {string} sel */
const q = (root, sel) => /** @type {HTMLElement} */ (root.querySelector(sel));

/** A message under the line list after Import (cleared by the next batch). */
let notice = '';

/** @type {ReturnType<typeof createListView> | null} */
let chooseView = null;
/** @type {ReturnType<typeof createListView> | null} */
let batchView = null;

// ─── Issues in words ────────────────────────────────────────────────────────

/**
 * An issue as the user reads it. @param {Issue} i @param {import('../core/import/lines.js').LineDraft | null} [draft]
 */
export function issueText(i, draft = null) {
  const setName = (/** @type {number} */ id) => { const s = draft?.tree.sets.find((x) => x.id === id); return s ? setNameOf(s, orgFor) : ''; };
  const list = (/** @type {string[]} */ xs, n = 4) => `${xs.slice(0, n).join(', ')}${xs.length > n ? ` …` : ''}`;
  switch (i.code) {
    case 'fork': return t('impIss_fork', setName(i.set));
    case 'stop-order': return t('impIss_stop-order', setName(i.set), i.trips.length);
    case 'order-check': return t('impIss_order-check', setName(i.set));
    case 'org-unmapped': return t('impIss_org-unmapped', i.org);
    case 'trip-no-calendar': return t('impIss_trip-no-calendar', i.trips.length);
    case 'trip-other-mode': return t('impIss_trip-other-mode', i.trips.length);
    case 'broken-data': return t('impIss_broken-data', new Set(i.trips.map((/** @type {any} */ x) => x.trip)).size, list(i.trips.map((/** @type {any} */ x) => `${x.code}${x.at ? ` (${x.at})` : ''}`), 3));
    case 'no-trips': return t('impIss_no-trips');
    case 'no-submode': return t('impIss_no-submode', modeLabel(i.mode, langOf()));
    case 'bad-submode': return t('impIss_bad-submode', modeLabel(i.mode, langOf()), i.submode);
    case 'bad-mode': return t('impIss_bad-mode', i.mode);
    case 'no-mode': return t('impIss_no-mode');
    case 'mode-refused': return t('impIss_mode-refused', modeLabel(i.mode, langOf()));
    case 'submode-refused': return t('impIss_submode-refused', modeLabel(i.mode, langOf()), i.submode);
    case 'set-submode': return t('impIss_set-submode', setName(i.set), i.submode);
    case 'stop-unplaced': return t('impIss_stop-unplaced', i.stops.length, list(i.stops.map((/** @type {any} */ s) => s.name || s.ssp)));
    case 'via-in-sign': return t('impIss_via-in-sign', i.signs.length, list(i.signs.map((/** @type {string} */ s) => `«${s}»`)));
    case 'already-in-project': return t('impIss_already-in-project');
    case 'code-shared': return t('impIss_code-shared', i.field === 'publicCode' ? t('impPublicCode') : t('impPrivateCode'), i.value, i.lines.length);
    case 'dates-outside': return Array.isArray(i.dates) && typeof i.dates[0] === 'object'
      ? t('impIss_dates-left', i.dates.length, list(i.dates.map((/** @type {any} */ d) => dmy(d.date))))
      : t('impIss_dates-outside', i.trips, list((/** @type {string[]} */ (i.dates)).map(dmy)));
    case 'notice-unplaced': return t('impIss_notice-unplaced', i.notices.length);
    case 'branding-unmatched': return t('impIss_branding-unmatched', i.branding);
    case 'seconds-dropped': return t('impIss_seconds-dropped', i.trips);
    case 'dated-skipped': return t('impIss_dated-skipped', i.cancelled, i.replaced);
    case 'trip-no-days': return t('impIss_trip-no-days', i.trips.length);
    case 'days-guessed': {
      // each column: its trip number and first time ("1101 (1110)"), else the time; what it becomes (point 11)
      const cols = (i.columns ?? []).map((/** @type {any} */ c) => ({ label: c.tripNo ? `${c.tripNo} (${c.dep})` : c.dep, dates: c.dates.map(dmy), dayCode: c.dayCode, weekdays: c.weekdays }));
      return t('impIss_days-guessed', cols, list(cols.map((/** @type {any} */ c) => c.label), 8));
    }
    case 'period-clipped': return t('impIss_period-clipped', i.periods.length);
    case 'several-lines': return t('impIss_several-lines', i.lines.length);
    case 'trip-id-twice': return t('impIss_trip-id-twice', i.trips.length, list(i.trips));
    case 'date-two-calendars': return t('impIss_date-two-calendars', i.dates.length, list(i.dates.map((/** @type {any} */ d) => dmy(d.date))));
    case 'calendar-unnamed': return t('impIss_calendar-unnamed', i.calendars.length);
    case 'no-calendars': return t(imp.batch?.calendarMode === 'saved' ? 'impIss_no-saved' : 'impIss_no-calendars');
    default: return i.code;
  }
}

/** @returns {'no' | 'en'} */
const langOf = () => (app.settings.lang === 'en' ? 'en' : 'no');

/**
 * The choice of submode for these lines of one mode, from the mode's own submodes only (never the mode: that is the dataset's).
 * What is picked goes on the batch's copy of the lines; nothing is written before Import (backlog 155).
 * @param {HTMLElement} anchor @param {string[]} ids @param {string} mode @param {string} current the submode they all have now, or ''
 */
function pickSubmode(anchor, ids, mode, current) {
  openModeMenu(anchor, { mode, submode: current, lang: langOf(), submodes: submodeChoices(mode),
    onPick: (_mode, sub) => { setLineSubmode(ids, sub); render(); } });
}

/** The step an issue is fixed in, when it is not the line's own. @param {Issue} i */
const stepOf = (i) => (i.code === 'org-unmapped' ? 'orgs' : i.code === 'trip-no-calendar' || i.code === 'dates-outside' ? 'calendars' : null);

/** A status as a coloured dot. @param {string} status */
const dot = (status) => `<span class="imp-dot imp-${esc(status)}" aria-hidden="true"></span>`;

// ─── Opening a line (the one entry point: the transformer replaces the line view) ───────────────

/** Open one line of the batch, optionally at one of its issues. @param {string} id @param {number} [issue] */
export function openImportLine(id, issue) {
  if (!imp.batch) return;
  imp.batch.view = { kind: 'line', id };
  render();
  if (issue != null) {
    const el = /** @type {HTMLElement | null} */ ((document.querySelector(`#import-body .imp-ts[data-issue="${issue}"]`) ?? document.querySelector(`#import-body [data-issue="${issue}"]`)));
    el?.classList.add('imp-hit');
    el?.scrollIntoView?.({ block: 'nearest' });
  }
}

/** @param {'list' | 'settings' | 'calendars' | 'orgs'} kind */
function openView(kind) {
  if (!imp.batch) return;
  imp.batch.view = { kind };
  render();
}

// ─── The screens ────────────────────────────────────────────────────────────

function render() {
  if (!IMPORT) return;
  // the import belonged to a project that is no longer open (the leave guard asked before it went)
  if (imp.fs && imp.fs !== app.fs) { resetImport(); notice = ''; }
  if (currentPage() !== 'import') return;
  const body = $('import-body');
  if (!body) return;
  if (!app.meta) { body.innerHTML = ''; return; }
  newRound();
  if (imp.stage === 'pick' || imp.stage === 'reading') renderPick(body);
  else if (imp.stage === 'choose' || imp.stage === 'starting') renderChoose(body);
  else renderBatch(body);
}

/** @param {HTMLElement} body */
function renderPick(body) {
  const reading = imp.stage === 'reading';
  const problem = problemText();
  body.dataset.stage = 'pick';
  body.innerHTML = `<div class="imp-pick">
    <h2>${esc(t('impTitle'))}</h2>
    <p>${esc(t('impIntro'))}</p>
    <p>${esc(t('impNotImported'))}</p>
    <p>${esc(t('impIntroBatches'))}</p>
    <label class="pop-btn primary imp-pick-btn${reading ? ' disabled' : ''}"><input type="file" id="imp-file" accept=".zip,application/zip" hidden${reading ? ' disabled' : ''}>${esc(t('impPickZip'))}</label>
    <p class="imp-progress" id="imp-progress">${reading ? esc(progressText()) : ''}</p>
    ${problem ? `<p class="imp-problem">${esc(problem)}</p>` : ''}
  </div>`;
  const input = /** @type {HTMLInputElement} */ (body.querySelector('#imp-file'));
  input.addEventListener('change', () => { const f = input.files?.[0]; if (f) void pickFile(f); });
}

/** The calm message about the file or the ticked lines, or ''. */
function problemText() {
  const p = imp.problem;
  return p.startsWith('error:') ? t('impProblemError', p.slice(6)) : p.startsWith('line-twice:') ? t('impProblemLineTwice', p.slice(11)) : p ? t(`impProblem_${p}`) : '';
}

const progressText = () => (imp.progress.total ? t('impReading', imp.progress.done, imp.progress.total, imp.fileName) : t('impReadingStart', imp.fileName));

/** Read a picked file. @param {File} file */
export async function pickFile(file) {
  notice = '';
  imp.stage = 'reading';
  imp.fileName = file.name;
  const fs = app.fs;
  render();
  let last = 0;
  const bytes = new Uint8Array(await file.arrayBuffer());
  // the project was closed or another opened while the file was read: nothing to start (review 25, C-8)
  if (app.fs !== fs) { resetImport(); render(); return; }
  await openDataset(bytes, file.name, () => {
    // the count only, not the whole page, and not for every file of a large dataset
    const now = Date.now();
    if (now - last < 100 && imp.progress.done < imp.progress.total) return;
    last = now;
    const el = document.getElementById('imp-progress');
    if (el) el.textContent = progressText();
  });
  render();
}

// ─── Choose lines ───────────────────────────────────────────────────────────

/** @typedef {import('../core/import/dataset.js').LineHeader} LineHeader */

/** The Nepos name of an incoming organisation, else its ID. @param {string} id */
const orgLabel = (id) => (id ? orgFor(id)?.name ?? id : '');

/** @param {HTMLElement} body */
function renderChoose(body) {
  const list = /** @type {import('../core/import/dataset.js').DatasetList} */ (imp.list);
  const starting = imp.stage === 'starting';
  if (body.dataset.stage !== 'choose') {
    body.dataset.stage = 'choose';
    body.innerHTML = `<div class="imp-work">
      <div class="imp-band"><span class="imp-file"></span><span class="imp-notice"></span></div>
      <div class="imp-view"><div class="imp-lv" id="imp-choose"></div></div>
      <div class="imp-foot"><span class="imp-foot-state"></span><button class="ef-discard" id="imp-forget"></button><button class="ef-save-btn" id="imp-start"></button></div>
    </div>`;
    q(body, '#imp-forget').addEventListener('click', () => { resetImport(); notice = ''; render(); });
    q(body, '#imp-start').addEventListener('click', () => { void start(); });
    chooseView = makeChooseView(q(body, '#imp-choose'));
  }
  const flex = list.lines.filter((l) => l.flexible).length;
  q(body, '.imp-file').textContent = t('impDataset', imp.fileName, list.codespace, list.lines.length, flex);
  const n = q(body, '.imp-notice');
  n.textContent = notice || problemText();
  n.classList.toggle('bad', !notice && !!imp.problem);
  const ticked = list.lines.filter((l) => !l.flexible && imp.ticked.has(l.file)).length;
  q(body, '.imp-foot-state').textContent = starting ? t('impStarting') : ticked ? t('impTicked', ticked) : t('impTickHint');
  q(body, '#imp-forget').textContent = t('impForget');
  /** @type {HTMLButtonElement} */ (q(body, '#imp-forget')).disabled = starting;
  q(body, '#imp-start').textContent = t('impStart');
  const go = /** @type {HTMLButtonElement} */ (q(body, '#imp-start'));
  go.disabled = !ticked || starting;
  go.classList.toggle('dirty', ticked > 0);
  chooseView?.render();
}

async function start() {
  imp.problem = '';
  notice = '';
  const pending = startBatch();
  render();
  await pending;
  render();
}

/** @param {LineHeader[]} lines @param {boolean} on */
function tick(lines, on) {
  if (imp.problem.startsWith('line-twice:')) imp.problem = ''; // it named a pick that has changed
  for (const l of lines) if (!l.flexible) { if (on) imp.ticked.add(l.file); else imp.ticked.delete(l.file); }
  render();
}

/** @param {HTMLElement} host */
function makeChooseView(host) {
  const rows = () => imp.list?.lines ?? [];
  const byFile = (/** @type {string[]} */ files) => rows().filter((l) => files.includes(l.file));
  const view = createListView(host, {
    id: 'import-choose',
    defaultSort: { col: 'code', dir: 1 },
    rows,
    rowId: (/** @type {LineHeader} */ l) => l.file,
    columns: [
      { key: 'tick', label: () => '', width: '28px', cell: (/** @type {LineHeader} */ l) => `<input type="checkbox" class="imp-tick"${imp.ticked.has(l.file) && !l.flexible ? ' checked' : ''}${l.flexible ? ' disabled' : ''} aria-label="${esc(t('impTickLabel', l.publicCode || l.name))}">` },
      { key: 'code', label: () => t('ltCol_code'), width: '84px', sort: (/** @type {LineHeader} */ l) => l.publicCode, cell: (/** @type {LineHeader} */ l) => `<span class="lt-mode">${modeIconSvg(l.mode, l.submode)}</span>${esc(l.publicCode)}`, text: (/** @type {LineHeader} */ l) => l.publicCode },
      { key: 'name', label: () => t('ltCol_name'), width: 'minmax(0, 2fr)', sort: (/** @type {LineHeader} */ l) => l.name, cell: (/** @type {LineHeader} */ l) => esc(l.name), text: (/** @type {LineHeader} */ l) => l.name },
      { key: 'private', label: () => t('impColPrivate'), width: '100px', sort: (/** @type {LineHeader} */ l) => l.privateCode, cell: (/** @type {LineHeader} */ l) => esc(l.privateCode), text: (/** @type {LineHeader} */ l) => l.privateCode },
      { key: 'operator', label: () => t('ltCol_operator'), sort: (/** @type {LineHeader} */ l) => orgLabel(l.operator), cell: (/** @type {LineHeader} */ l) => esc(orgLabel(l.operator)), text: (/** @type {LineHeader} */ l) => orgLabel(l.operator) },
      { key: 'trips', label: () => t('impColTrips'), width: '70px', sort: (/** @type {LineHeader} */ l) => l.trips, cell: (/** @type {LineHeader} */ l) => String(l.trips), text: (/** @type {LineHeader} */ l) => String(l.trips) },
      { key: 'state', label: () => t('ltCol_status'), width: '170px', cell: (/** @type {LineHeader} */ l) => (l.flexible ? `<span class="lv-tag none">${esc(t('impFlexible'))}</span>`
        : imp.imported.has(l.id) ? `<span class="lv-tag valid">${esc(t('impWasImported'))}</span>` : '') },
    ],
    rowClass: (/** @type {LineHeader} */ l) => (l.flexible ? 'imp-off' : ''),
    renderFinders: (box, state, changed) => {
      box.innerHTML = `<input id="imp-search" type="search" autocomplete="off" placeholder="${esc(t('ltSearch'))}">`;
      const input = /** @type {HTMLInputElement} */ (box.querySelector('#imp-search'));
      input.value = state.search ?? '';
      input.addEventListener('input', () => { state.search = input.value; changed(); });
    },
    matches: (/** @type {LineHeader} */ l, state) => {
      const s = String(state.search ?? '').trim().toLowerCase();
      return !s || [l.publicCode, l.name, l.privateCode, l.id, orgLabel(l.operator)].some((v) => String(v).toLowerCase().includes(s));
    },
    tools: [
      { id: 'imp-tick-sel', label: () => t('impTickSelected'), enabled: (sel) => sel.length > 0, run: (sel) => tick(byFile(sel), true) },
      { id: 'imp-untick-sel', label: () => t('impUntickSelected'), enabled: (sel) => sel.length > 0, run: (sel) => tick(byFile(sel), false) },
      { id: 'imp-tick-all', label: () => t('impTickAll'), run: () => tick(rows(), true) },
      { id: 'imp-untick-all', label: () => t('impUntickAll'), run: () => tick(rows(), false) },
    ],
    onEdit: (file) => { const l = byFile([file])[0]; if (l) tick([l], !imp.ticked.has(file)); },
    empty: () => t('noMatches'),
  });
  // a tick: the selected lines when its row is selected, else its own
  host.addEventListener('change', (e) => {
    const box = /** @type {HTMLInputElement} */ (e.target);
    if (!box.classList.contains('imp-tick')) return;
    const file = /** @type {HTMLElement | null} */ (box.closest('.lv-row'))?.dataset.id ?? '';
    const sel = view.selected();
    tick(byFile(sel.includes(file) ? sel : [file]), box.checked);
  });
  return view;
}

// ─── The batch ──────────────────────────────────────────────────────────────

/** @param {HTMLElement} body */
function renderBatch(body) {
  const b = /** @type {import('./import-state.js').Batch} */ (imp.batch);
  if (body.dataset.stage !== 'batch') {
    body.dataset.stage = 'batch';
    body.innerHTML = `<div class="imp-frame">
      <div class="imp-work">
        <div class="imp-band" id="imp-band"></div>
        <div class="imp-view" id="imp-view"></div>
        <div class="imp-foot"><span class="imp-foot-state"></span><button class="ef-discard" id="imp-discard"></button><button class="ef-save-btn" id="imp-import"></button></div>
      </div>
      <aside class="imp-nav" id="imp-nav"></aside>
    </div>`;
    q(body, '#imp-discard').addEventListener('click', () => {
      if (imp.writing) return;
      // routes that could not be written are lost with the batch: say so (review 61)
      const left = linksLeft();
      if (!confirm(left ? `${t('impDiscardConfirm')}\n${t('impDiscardLinks', left)}` : t('impDiscardConfirm'))) return;
      discardBatch();
      render();
    });
    q(body, '#imp-import').addEventListener('click', (e) => { void runImport(/** @type {HTMLButtonElement} */ (e.currentTarget)); });
    body.addEventListener('click', onBatchClick);
    batchView = null;
  }
  const view = q(body, '#imp-view');
  const kind = b.view.kind;
  // another view starts at the top; the same view keeps where it is scrolled to (the list and a line's transformer also
  // keep their content: they draw over it)
  const lineId = b.view.kind === 'line' ? b.view.id : '';
  const other = view.dataset.kind !== kind || (view.dataset.line ?? '') !== lineId;
  if (other || (kind !== 'list' && kind !== 'line')) {
    // cleared and drawn again in one go, without a layout in between: the browser keeps the scroll position
    view.innerHTML = '';
    view.dataset.kind = kind;
    view.dataset.line = lineId;
  }
  if (other) {
    view.scrollTop = 0;
    view.scrollLeft = 0;
  }
  view.classList.toggle('imp-view-line', kind === 'line');
  renderBand(q(body, '#imp-band'));
  if (kind === 'list') {
    if (!view.firstElementChild) { const host = document.createElement('div'); host.className = 'imp-lv'; host.id = 'imp-batch'; view.appendChild(host); batchView = makeBatchView(host); }
    batchView?.render();
  } else if (kind === 'settings') renderSettingsStep(view);
  else if (kind === 'calendars') renderCalendarsStep(view);
  else if (kind === 'orgs') renderOrgsStep(view);
  else if (b.view.kind === 'line') {
    const id = b.view.id;
    const check = lineCheck(id);
    if (check) {
      renderImportLine(view, {
        id, check, issueText: (i) => issueText(i, check.draft), orgFor, leftOut: b.leftOut.has(id), rebuilt: b.rebuilt.has(id), transform: transformOf(id),
        ignoreTripNo: ignoreOf(id), offersJoin: offersJoin(check.draft), submodePicked: b.picked.has(id),
        pickSubmode: b.written.has(id) || !submodeChoices(check.draft.line.mode).length ? undefined : (anchor) => pickSubmode(anchor, [id], check.draft.line.mode, check.draft.line.submode),
        setTransform: (tf) => { setTransform(id, tf); render(); },
        setIgnoreTripNo: (on) => { setIgnore(id, on); render(); },
        changed: () => { markArranged(id); render(); },
        redraw: render,
      });
    }
  }
  renderNav(q(body, '#imp-nav'));
  renderFoot(body);
}

/** The steps at the top of the list; elsewhere the way back to it. @param {HTMLElement} band */
function renderBand(band) {
  const b = /** @type {import('./import-state.js').Batch} */ (imp.batch);
  if (b.view.kind !== 'list') {
    const title = b.view.kind === 'settings' ? t('impStepSettings') : b.view.kind === 'calendars' ? t('impStepCalendars') : b.view.kind === 'orgs' ? t('impStepOrgs') : '';
    band.innerHTML = `<button class="imp-back" data-go="list">← ${esc(t('impBackToList'))}</button>${title ? `<span class="imp-band-title">${esc(title)}</span>` : ''}`;
    return;
  }
  const cal = calendarStep(), org = orgStep();
  const cals = chosenCalendars().length, left = cal.coverage.outside.length;
  const calText = cal.status === 'red' ? cal.issues.filter((i) => i.level === 'red').map((i) => issueText(i)).join(' · ')
    : `${t('impCalCount', cals)}${left ? ` · ${t('impCalLeft', left)}` : ''}`;
  const matched = org.orgs.filter((o) => o.nepos).length;
  const dataset = b.calendarMode === 'dataset';
  const setText = `${t(`impCalShort_${b.calendarMode}`, chosenCalendars().length)} · ${t(`impTf_${b.transform}`)}${b.ignoreTripNo ? ` · ${t('impSetIgnoreShort')}` : ''}`;
  band.innerHTML = `<button class="imp-step" data-go="settings">${dot(dataset ? 'green' : cal.status)}<b>${esc(t('impStepSettings'))}</b><span>${esc(setText)}</span></button>`
    + (dataset ? `<button class="imp-step" data-go="calendars">${dot(cal.status)}<b>${esc(t('impStepCalendars'))}</b><span>${esc(calText)}</span></button>` : '')
    + `<button class="imp-step" data-go="orgs">${dot(org.status)}<b>${esc(t('impStepOrgs'))}</b><span>${esc(t('impOrgCount', matched, org.orgs.length))}</span></button>`;
}

/** The progress of Import: the line being written, of all. */
const writingText = () => t('impWriting', Math.min((imp.writing?.done ?? 0) + 1, imp.writing?.total ?? 0), imp.writing?.total ?? 0);

/** Import and Discard at the bottom right, with what Import will do. @param {HTMLElement} body */
function renderFoot(body) {
  const b = /** @type {import('./import-state.js').Batch} */ (imp.batch);
  const n = importedLines().length;
  const ok = canImport();
  // writing: the buttons wait, and the text counts the lines
  const writing = !!imp.writing;
  q(body, '.imp-foot-state').textContent = writing ? writingText() : !n && linksLeft() ? t('impLinksLeft', linksLeft()) : !n ? t(b.written.size ? 'impNothingLeft' : 'impNoneToImport') : filesUnreadable() ? t('impBlockedFile')
    : ok ? t('impWillImport', n, b.lines.length) : t('impBlocked', n, b.lines.length);
  q(body, '#imp-discard').textContent = t('impDiscard');
  q(body, '#imp-import').textContent = t('impImport');
  const go = /** @type {HTMLButtonElement} */ (q(body, '#imp-import'));
  go.disabled = !ok || writing;
  go.classList.toggle('dirty', ok && !writing);
  /** @type {HTMLButtonElement} */ (q(body, '#imp-discard')).disabled = writing;
}

/** Clicks anywhere in the batch frame: steps, the way back, the navigation pane, the switches. @param {MouseEvent} e */
function onBatchClick(e) {
  const el = /** @type {HTMLElement} */ (e.target);
  const go = /** @type {HTMLElement | null} */ (el.closest('[data-go]'));
  if (go) { openView(/** @type {'list' | 'settings' | 'calendars' | 'orgs'} */ (go.dataset.go)); return; }
  const nav = /** @type {HTMLElement | null} */ (el.closest('[data-line]'));
  if (nav && el.closest('#imp-nav')) {
    const issue = nav.dataset.issue != null ? Number(nav.dataset.issue) : undefined;
    const step = nav.dataset.step;
    if (step) openView(/** @type {'settings' | 'calendars' | 'orgs'} */ (step));
    else openImportLine(/** @type {string} */ (nav.dataset.line), issue);
    return;
  }
  const sw = /** @type {HTMLButtonElement | null} */ (el.closest('.imp-switch'));
  if (sw && imp.batch) {
    const id = sw.dataset.id ?? '';
    const sel = batchView && imp.batch.view.kind === 'list' ? batchView.selected() : [];
    const ids = sel.includes(id) ? sel : [id];
    const out = sw.getAttribute('aria-checked') === 'true';
    for (const x of ids) {
      if (imp.batch.written.has(x)) continue; // written by an Import that failed later on: done
      if (out) imp.batch.leftOut.add(x); else imp.batch.leftOut.delete(x);
    }
    render();
  }
}

/** @typedef {{ id: string, ld: import('../core/import/read.js').LineData, check: NonNullable<ReturnType<typeof lineCheck>>, out: boolean, done: boolean }} BatchRow
 *  done: written by an Import that failed later on */

/** @returns {BatchRow[]} */
function batchRows() {
  const b = imp.batch;
  if (!b) return [];
  return b.lines.map((ld) => ({ id: ld.line.id, ld, check: /** @type {any} */ (lineCheck(ld.line.id)), out: b.leftOut.has(ld.line.id), done: b.written.has(ld.line.id) }));
}

/** @param {BatchRow} r */
function statusText(r) {
  if (r.done) return t('impWasImported');
  if (r.out) return t('impLeftOut');
  const reds = r.check.issues.filter((i) => i.level === 'red').length, ambers = r.check.issues.length - reds;
  return r.check.status === 'red' ? t('impStatusRed', reds) : r.check.status === 'amber' ? t('impStatusAmber', ambers) : t('impStatusGreen');
}

/** @param {HTMLElement} host */
function makeBatchView(host) {
  const orgCell = (/** @type {string} */ id) => (!id ? '' : orgFor(id) ? esc(orgFor(id)?.name) : `<span class="imp-missing">⚠ ${esc(id)}</span>`);
  const view = createListView(host, {
    id: 'import-batch',
    defaultSort: { col: 'code', dir: 1 },
    rows: batchRows,
    rowId: (/** @type {BatchRow} */ r) => r.id,
    columns: [
      { key: 'code', label: () => t('ltCol_code'), width: '84px', sort: (/** @type {BatchRow} */ r) => r.ld.line.publicCode, cell: (/** @type {BatchRow} */ r) => `<span class="lt-mode">${modeIconSvg(r.ld.line.mode, r.ld.line.submode)}</span>${esc(r.ld.line.publicCode)}`, text: (/** @type {BatchRow} */ r) => r.ld.line.publicCode },
      { key: 'name', label: () => t('ltCol_name'), width: 'minmax(0, 2fr)', sort: (/** @type {BatchRow} */ r) => r.ld.line.name, cell: (/** @type {BatchRow} */ r) => esc(r.ld.line.name), text: (/** @type {BatchRow} */ r) => r.ld.line.name },
      { key: 'private', label: () => t('impColPrivate'), width: '90px', sort: (/** @type {BatchRow} */ r) => r.ld.line.privateCode, cell: (/** @type {BatchRow} */ r) => esc(r.ld.line.privateCode), text: (/** @type {BatchRow} */ r) => r.ld.line.privateCode },
      { key: 'authority', label: () => t('ltCol_authority'), cell: (/** @type {BatchRow} */ r) => orgCell(lineAuthority(r)), text: (/** @type {BatchRow} */ r) => orgLabel(lineAuthority(r)) },
      { key: 'operator', label: () => t('ltCol_operator'), sort: (/** @type {BatchRow} */ r) => orgLabel(r.ld.line.operator), cell: (/** @type {BatchRow} */ r) => orgCell(r.ld.line.operator), text: (/** @type {BatchRow} */ r) => orgLabel(r.ld.line.operator) },
      { key: 'sets', label: () => t('impColSets'), width: '72px', sort: (/** @type {BatchRow} */ r) => r.check.draft.tree.sets.length, cell: (/** @type {BatchRow} */ r) => String(r.check.draft.tree.sets.length) },
      { key: 'trips', label: () => t('impColTrips'), width: '56px', sort: (/** @type {BatchRow} */ r) => r.check.draft.trips.length, cell: (/** @type {BatchRow} */ r) => String(r.check.draft.trips.length) },
      { key: 'import', label: () => t('impColImport'), width: '64px', sort: (/** @type {BatchRow} */ r) => (r.out ? 0 : 1),
        cell: (/** @type {BatchRow} */ r) => `<button class="lv-switch imp-switch" role="switch" aria-checked="${r.done || !r.out}" data-id="${esc(r.id)}" title="${esc(t(r.done ? 'impWasImported' : r.out ? 'impOut' : 'impIn'))}"${r.done ? ' disabled' : ''}></button>`,
        text: (/** @type {BatchRow} */ r) => t(r.out ? 'impOut' : 'impIn') },
      { key: 'status', label: () => t('ltCol_status'), width: '160px', sort: (/** @type {BatchRow} */ r) => (r.out ? 3 : r.check.status === 'red' ? 0 : r.check.status === 'amber' ? 1 : 2),
        cell: (/** @type {BatchRow} */ r) => `<span class="imp-status">${dot(r.done ? 'green' : r.out ? 'out' : r.check.status)}${esc(statusText(r))}</span>`, text: statusText },
    ],
    rowClass: (/** @type {BatchRow} */ r) => (r.out || r.done ? 'imp-off' : ''),
    renderFinders: (box, state, changed) => {
      box.innerHTML = `<input id="imp-bsearch" type="search" autocomplete="off" placeholder="${esc(t('ltSearch'))}">`;
      const input = /** @type {HTMLInputElement} */ (box.querySelector('#imp-bsearch'));
      input.value = state.search ?? '';
      input.addEventListener('input', () => { state.search = input.value; changed(); });
    },
    matches: (/** @type {BatchRow} */ r, state) => {
      const s = String(state.search ?? '').trim().toLowerCase();
      return !s || [r.ld.line.publicCode, r.ld.line.name, r.ld.line.privateCode, r.id].some((v) => String(v).toLowerCase().includes(s));
    },
    tools: [{ id: 'imp-open', label: () => t('impOpenLine'), enabled: (sel) => sel.length === 1, run: (sel) => openImportLine(sel[0]) }],
    renderExtraTools: renderSubmodeTool,
    onEdit: (id) => openImportLine(id),
    empty: () => t('noMatches'),
  });
  return view;
}

/**
 * Set the submode of the selected lines together (backlog 155): the same menu as the line's own view, for lines of one mode.
 * @param {HTMLElement} box @param {string[]} sel
 */
function renderSubmodeTool(box, sel) {
  const lines = (imp.batch?.lines ?? []).filter((ld) => sel.includes(ld.line.id) && !imp.batch?.written.has(ld.line.id));
  const modes = [...new Set(lines.map((ld) => ld.line.mode))];
  const mode = modes.length === 1 ? modes[0] : '';
  const choices = mode ? submodeChoices(mode) : [];
  const hint = !lines.length ? '' : modes.length > 1 ? t('impSubmodeOneMode') : choices.length ? '' : t('impSubmodeNone');
  box.innerHTML = `<div class="lv-h lv-h-sub">${esc(t('lvBatch'))}</div>`
    + `<button class="lv-tool" id="imp-set-submode"${choices.length ? '' : ' disabled'}${hint ? ` title="${esc(hint)}"` : ''}>${esc(t('impPickSubmode'))}</button>`;
  const subs = new Set(lines.map((ld) => ld.line.submode));
  box.querySelector('#imp-set-submode')?.addEventListener('click', (e) => pickSubmode(/** @type {HTMLElement} */ (e.currentTarget), lines.map((ld) => ld.line.id), mode, subs.size === 1 ? [...subs][0] : ''));
}

/** The line's incoming authority: its network's. @param {BatchRow} r */
const lineAuthority = (r) => lineNetwork(r.ld)?.authority ?? '';

// ─── The navigation pane ────────────────────────────────────────────────────

/** @param {HTMLElement} nav */
function renderNav(nav) {
  const b = /** @type {import('./import-state.js').Batch} */ (imp.batch);
  const cal = calendarStep(), org = orgStep();
  const at = b.view;
  const item = (/** @type {string} */ attrs, /** @type {string} */ status, /** @type {string} */ text, on = false) =>
    `<div class="imp-nav-item${on ? ' active' : ''}" ${attrs}>${dot(status)}<span>${esc(text)}</span></div>`;
  let html = `<div class="imp-nav-h">${esc(t('impNavBatch'))}</div>`
    + item('data-line="" data-step="settings"', b.calendarMode === 'dataset' ? 'green' : cal.status, t('impStepSettings'), at.kind === 'settings')
    + (b.calendarMode === 'dataset' ? item('data-line="" data-step="calendars"', cal.status, t('impStepCalendars'), at.kind === 'calendars') : '')
    + item('data-line="" data-step="orgs"', org.status, t('impStepOrgs'), at.kind === 'orgs');
  const rows = batchRows();
  const groups = /** @type {const} */ ([['red', 'impNavRed'], ['amber', 'impNavAmber'], ['green', 'impNavGreen']]);
  for (const [status, key] of groups) {
    const these = rows.filter((r) => !r.out && !r.done && r.check.status === status);
    if (!these.length) continue;
    html += `<div class="imp-nav-h">${esc(t(key, these.length))}</div>`;
    // only the lines that must be fixed are listed, with their issues; the others are a count (hundreds of lines: the list is in the middle)
    if (status === 'amber') continue;
    for (const r of these) {
      const open = at.kind === 'line' && at.id === r.id;
      html += item(`data-line="${esc(r.id)}"`, status, `${r.ld.line.publicCode} ${r.ld.line.name}`.trim(), open);
      if (status === 'green') continue;
      html += r.check.issues.map((i, n) => {
        const step = stepOf(i);
        return `<div class="imp-nav-issue imp-${i.level}" data-line="${esc(r.id)}"${step ? ` data-step="${step}"` : ` data-issue="${n}"`}>${esc(issueText(i, r.check.draft))}</div>`;
      }).join('');
    }
  }
  const done = rows.filter((r) => r.done);
  if (done.length) {
    html += `<div class="imp-nav-h">${esc(t('impNavDone', done.length))}</div>`;
    for (const r of done) html += item(`data-line="${esc(r.id)}"`, 'green', `${r.ld.line.publicCode} ${r.ld.line.name}`.trim(), at.kind === 'line' && at.id === r.id);
  }
  const out = rows.filter((r) => r.out && !r.done);
  if (out.length) {
    html += `<div class="imp-nav-h">${esc(t('impNavOut', out.length))}</div>`;
    for (const r of out) html += item(`data-line="${esc(r.id)}"`, 'out', `${r.ld.line.publicCode} ${r.ld.line.name}`.trim(), at.kind === 'line' && at.id === r.id);
  }
  // not rebuilt when nothing in it changed (hundreds of lines)
  if (navHtml.get(nav) !== html) { nav.innerHTML = html; navHtml.set(nav, html); }
}

/** @type {WeakMap<HTMLElement, string>} what each navigation pane shows now */
const navHtml = new WeakMap();

// ─── The settings ───────────────────────────────────────────────────────────

/** Change a setting that builds the lines again, asking first when that throws away arranging the user did. @param {(b: import('./import-state.js').Batch) => void} fn */
function editSettings(fn) {
  if (calendarsChangeAsks() && !confirm(t('impSetRebuild'))) { render(); return; }
  changeSettings(fn);
  render();
}

/** The settings of a batch, before its lines are drafted (a change that matters drafts them again). @param {HTMLElement} host */
function renderSettingsStep(host) {
  const b = /** @type {import('./import-state.js').Batch} */ (imp.batch);
  const step = calendarStep();
  const modes = /** @type {const} */ (['discard', 'saved', 'dataset']);
  const tfs = /** @type {const} */ (['as-is', 'merge', 'join']);
  const radio = (/** @type {string} */ name, /** @type {string} */ value, /** @type {boolean} */ on, /** @type {string} */ label, /** @type {string} */ hint) =>
    `<label class="imp-tf-opt"><input type="radio" name="${name}" value="${value}"${on ? ' checked' : ''}><b>${esc(label)}</b><span class="imp-hint">${esc(hint)}</span></label>`;
  const saved = [...app.calendars].sort((x, y) => x.name.localeCompare(y.name, 'nb'));
  host.innerHTML = `<div class="imp-step-page imp-settings">
    ${step.issues.length ? `<div class="imp-st-line">${step.issues.map((i) => `<div class="imp-${i.level}">${dot(i.level)}${esc(issueText(i))}</div>`).join('')}</div>` : ''}
    <h3>${esc(t('impSetCalendars'))}</h3>
    <div class="imp-tf-choice" role="radiogroup" aria-label="${esc(t('impSetCalendars'))}">${modes.map((m) => radio('imp-cal-mode', m, b.calendarMode === m, t(`impCal_${m}`), t(`impCalHint_${m}`))).join('')}</div>
    ${b.calendarMode === 'saved' ? `<h4>${esc(t('impSetSavedPick'))}</h4>${saved.length ? `<div class="imp-cal-saved">${saved.map((c) =>
      `<label class="n2-check"><input type="checkbox" data-saved="${esc(c.id)}"${b.modeSaved.includes(c.id) ? ' checked' : ''}> <span>${esc(c.name)} · ${esc(spanText(c))}</span></label>`).join('')}</div>` : `<p class="imp-hint">${esc(t('impSetNoSaved'))}</p>`}` : ''}
    <h3>${esc(t('impTfSection'))}</h3>
    <p class="imp-hint">${esc(t('impSetTfIntro'))}</p>
    <div class="imp-tf-choice" role="radiogroup" aria-label="${esc(t('impTfSection'))}">${tfs.map((tf) => radio('imp-set-tf', tf, b.transform === tf, t(`impTf_${tf}`), t(`impTfHint_${tf}`))).join('')}</div>
    <label class="n2-check"><input type="checkbox" id="imp-set-ignore"${b.ignoreTripNo ? ' checked' : ''}> <span><b>${esc(t('impSetIgnore'))}</b> <span class="imp-hint">${esc(t('impSetIgnoreHint'))}</span></span></label>
    <h3>${esc(t('impSetVia'))}</h3>
    <label class="n2-check"><input type="checkbox" id="imp-set-via"${b.via ? ' checked' : ''}> <span><b>${esc(t('impSetViaOn'))}</b> <span class="imp-hint">${esc(t('impSetViaHint'))}</span></span></label>
  </div>`;
  host.querySelectorAll('input[name="imp-cal-mode"]').forEach((r) => r.addEventListener('change', () => {
    const v = /** @type {import('../core/import/lines.js').CalendarMode} */ (/** @type {HTMLInputElement} */ (r).value);
    if (v !== b.calendarMode) editSettings((x) => { x.calendarMode = v; });
  }));
  host.querySelectorAll('[data-saved]').forEach((box) => box.addEventListener('change', () => {
    const id = /** @type {string} */ (/** @type {HTMLInputElement} */ (box).dataset.saved), on = /** @type {HTMLInputElement} */ (box).checked;
    editSettings((x) => { x.modeSaved = on ? [...x.modeSaved, id] : x.modeSaved.filter((s) => s !== id); });
  }));
  host.querySelectorAll('input[name="imp-set-tf"]').forEach((r) => r.addEventListener('change', () => {
    b.transform = /** @type {import('../core/import/lines.js').Transform} */ (/** @type {HTMLInputElement} */ (r).value);
    render();
  }));
  q(host, '#imp-set-ignore').addEventListener('change', (e) => { b.ignoreTripNo = /** @type {HTMLInputElement} */ (e.target).checked; render(); });
  q(host, '#imp-set-via').addEventListener('change', (e) => { const on = /** @type {HTMLInputElement} */ (e.target).checked; editSettings((x) => { x.via = on; }); });
}

// ─── The Calendars step ─────────────────────────────────────────────────────

/** Change calendars, asking first when that throws away arranged table sets. @param {(b: import('./import-state.js').Batch) => void} fn */
function editCalendars(fn) {
  if (calendarsChangeAsks() && !confirm(t('impCalRebuild'))) return;
  changeCalendars(fn);
  render();
}

/** @param {import('../core/calendars.js').Calendar} c */
function spanText(c) {
  const r = normalizeRanges(c.ranges);
  return r.length ? `${dmy(r[0][0])} – ${dmy(r[r.length - 1][1])}` : t('calNoDates');
}

/** The month the editor starts at. */
let calMonth = '';

/** @param {HTMLElement} host */
function renderCalendarsStep(host) {
  const b = /** @type {import('./import-state.js').Batch} */ (imp.batch);
  const step = calendarStep();
  const chosen = chosenCalendars();
  const isNew = (/** @type {string} */ id) => b.newCals.some((c) => c.id === id);
  if (b.calendar && !isNew(b.calendar)) b.calendar = null;
  const open = b.newCals.find((c) => c.id === b.calendar) ?? null;
  const tripsIn = (/** @type {string} */ id) => [...step.coverage.perTrip.values()].filter((cs) => cs.includes(id)).length;
  const statusLine = step.issues.length ? step.issues.map((i) => `<div class="imp-${i.level}">${dot(i.level)}${esc(issueText(i))}</div>`).join('')
    : `<div>${dot('green')}${esc(t('impCalAllGood'))}</div>`;
  const newOptions = b.newCals.map((c) => `<option value="${esc(c.id)}">${esc(c.name || t('impCalUnnamed'))}</option>`).join('');
  host.innerHTML = `<div class="imp-step-page imp-cal-page">
    <div class="imp-cal-side">
      <div class="imp-st-line">${statusLine}</div>
      <p class="imp-hint">${esc(t('impCalIntro'))}</p>
      <h3>${esc(t('impCalChosen'))}</h3>
      <div class="imp-cal-list">${chosen.map((c) => `<div class="imp-cal-row${c.id === b.calendar ? ' active' : ''}${isNew(c.id) ? ' new' : ''}" data-cal="${esc(c.id)}">
        <b>${esc(c.name || t('impCalUnnamed'))}</b><span>${esc(spanText(c))}</span><span>${esc(t('impCalTrips', tripsIn(c.id)))}</span><span class="imp-cal-kind">${esc(t(isNew(c.id) ? 'impCalNew' : 'impCalSaved'))}</span></div>`).join('')
        || `<p class="imp-hint">${esc(t('impCalNone'))}</p>`}</div>
      <button class="pop-btn" id="imp-cal-add">${esc(t('impCalAdd'))}</button>
      ${app.calendars.length ? `<h3>${esc(t('impCalSavedTitle'))}</h3><div class="imp-cal-saved">${[...app.calendars].sort((x, y) => x.name.localeCompare(y.name, 'nb')).map((c) =>
        `<label class="n2-check"><input type="checkbox" data-saved="${esc(c.id)}"${b.savedCals.includes(c.id) ? ' checked' : ''}> <span>${esc(c.name)} · ${esc(spanText(c))}</span></label>`).join('')}</div>` : ''}
      ${step.coverage.outside.length ? `<h3>${esc(t('impCalLeftTitle'))}</h3><div class="imp-cal-dates">${step.coverage.outside.map((d) => `<div class="imp-cal-date" data-date="${d.date}">
        <span>${esc(dayText(d.date))}</span><span>${esc(t('impCalTrips', d.trips))}</span>
        ${b.newCals.length ? `<select class="imp-ctl" data-addto="${d.date}"><option value="">${esc(t('impCalAddTo'))}</option>${newOptions}</select>` : ''}
        <button class="pop-btn" data-newfor="${d.date}">${esc(t('impCalNewFor'))}</button></div>`).join('')}</div>` : ''}
      ${step.coverage.twice.length ? `<h3>${esc(t('impCalTwiceTitle'))}</h3><div class="imp-cal-dates">${step.coverage.twice.map((d) => `<div class="imp-cal-date imp-red">
        <span>${esc(dayText(d.date))}</span><span>${esc(d.calendars.map((id) => chosen.find((c) => c.id === id)?.name || t('impCalUnnamed')).join(' + '))}</span></div>`).join('')}</div>` : ''}
    </div>
    <div class="imp-cal-edit" id="imp-cal-edit"></div>
  </div>`;
  const edit = q(host, '#imp-cal-edit');
  if (open) renderCalendarEditor(edit, open);
  else edit.innerHTML = `<p class="imp-hint">${esc(t(chosen.length ? 'impCalPick' : 'impCalNone'))}</p>`;
  host.querySelectorAll('[data-cal]').forEach((row) => row.addEventListener('click', () => {
    const id = /** @type {string} */ (/** @type {HTMLElement} */ (row).dataset.cal);
    if (isNew(id)) { b.calendar = id; calMonth = ''; render(); }
    else showInEditor('calendar', id);
  }));
  q(host, '#imp-cal-add').addEventListener('click', () => {
    const cal = newCalendar('');
    editCalendars((x) => { x.newCals.push(cal); x.calendar = cal.id; });
  });
  host.querySelectorAll('[data-saved]').forEach((box) => box.addEventListener('change', () => {
    const id = /** @type {string} */ (/** @type {HTMLInputElement} */ (box).dataset.saved), on = /** @type {HTMLInputElement} */ (box).checked;
    editCalendars((x) => { x.savedCals = on ? [...x.savedCals, id] : x.savedCals.filter((s) => s !== id); });
  }));
  host.querySelectorAll('[data-addto]').forEach((sel) => sel.addEventListener('change', () => {
    const s = /** @type {HTMLSelectElement} */ (sel);
    const target = b.newCals.find((c) => c.id === s.value);
    const date = /** @type {string} */ (s.dataset.addto);
    if (target) editCalendars(() => { target.ranges = setDays(target, [date], true).ranges; });
  }));
  host.querySelectorAll('[data-newfor]').forEach((btn) => btn.addEventListener('click', () => {
    const date = /** @type {string} */ (/** @type {HTMLElement} */ (btn).dataset.newfor);
    const cal = { ...newCalendar(dmy(date)), ranges: /** @type {[string, string][]} */ ([[date, date]]) };
    editCalendars((x) => { x.newCals.push(cal); x.calendar = cal.id; });
  }));
}

/** @param {string} ym @param {number} n */
const addMonths = (ym, n) => { const i = Number(ym.slice(0, 4)) * 12 + Number(ym.slice(4, 6)) - 1 + n; return `${Math.floor(i / 12)}${String((i % 12) + 1).padStart(2, '0')}`; };

/** A new calendar of the batch, edited as on the Calendars page: name, days, merge into another, delete. @param {HTMLElement} host @param {import('../core/calendars.js').Calendar} cal */
function renderCalendarEditor(host, cal) {
  const b = /** @type {import('./import-state.js').Batch} */ (imp.batch);
  const first = normalizeRanges(cal.ranges)[0]?.[0] ?? [...tripDays()].sort()[0] ?? '';
  const start = calMonth || (first ? first.slice(0, 6) : `${new Date().getFullYear()}01`);
  const others = b.newCals.filter((c) => c.id !== cal.id);
  host.innerHTML = `<div class="ce-head"><input class="ce-name imp-cal-name${cal.name.trim() ? '' : ' invalid'}" value="${esc(cal.name)}" placeholder="${esc(t('calNamePh'))}">
      <div class="ce-span">${esc(spanText(cal))}</div></div>
    <div class="cal-toolbar"><button class="pop-btn ce-prev" title="${esc(t('calPrevMonth'))}">↑</button><button class="pop-btn ce-next" title="${esc(t('calNextMonth'))}">↓</button>
      <span class="ce-gap"></span>
      ${others.length ? `<select class="imp-ctl imp-cal-merge"><option value="">${esc(t('impCalMergeInto'))}</option>${others.map((c) => `<option value="${esc(c.id)}">${esc(c.name || t('impCalUnnamed'))}</option>`).join('')}</select>` : ''}
      <button class="pop-btn imp-cal-del">${esc(t('impCalRemove'))}</button></div>
    <p class="imp-hint">${esc(t('impCalMarks'))}</p>
    <div class="cal-year-view"></div>`;
  const name = /** @type {HTMLInputElement} */ (q(host, '.imp-cal-name'));
  name.addEventListener('keydown', (e) => e.stopPropagation());
  // the name is taken when the field is left (the line drafts are named after the calendars)
  name.addEventListener('change', () => editCalendars(() => { cal.name = name.value.trim(); }));
  // a click on a day keeps the focus in the field (no change event): a name being typed is taken first
  const typed = () => { cal.name = name.value.trim(); };
  const move = (/** @type {number} */ n) => {
    calMonth = addMonths(start, n);
    if (name.value.trim() !== cal.name) editCalendars(typed); else render();
  };
  q(host, '.ce-prev').addEventListener('click', () => move(-3));
  q(host, '.ce-next').addEventListener('click', () => move(3));
  host.querySelector('.imp-cal-merge')?.addEventListener('change', (e) => {
    const into = others.find((c) => c.id === /** @type {HTMLSelectElement} */ (e.target).value);
    if (!into) return;
    editCalendars((x) => {
      into.ranges = normalizeRanges([...into.ranges, ...cal.ranges]);
      x.newCals = x.newCals.filter((c) => c.id !== cal.id);
      x.calendar = into.id;
    });
  });
  q(host, '.imp-cal-del').addEventListener('click', () => editCalendars((x) => { x.newCals = x.newCals.filter((c) => c.id !== cal.id); x.calendar = x.newCals[0]?.id ?? null; }));
  const trips = tripDays();
  const covered = new Set(chosenCalendars().filter((c) => c.id !== cal.id).flatMap((c) => calendarDays(c)));
  /** @type {Map<string, string>} the batch's trip days: in another calendar, or in none */
  const marks = new Map([...trips].map((d) => [d, covered.has(d) ? 'imp-day-other' : 'imp-day-trips']));
  renderMonthsView(/** @type {HTMLElement} */ (host.querySelector('.cal-year-view')), {
    start, count: 12, active: new Set(calendarDays(cal)), today: '', lang: app.settings.lang === 'en' ? 'en' : 'no', marks,
    onChange: (days, on) => editCalendars(() => { typed(); cal.ranges = setDays(cal, days, on).ranges; }),
  });
}

// ─── The Organisations step ────────────────────────────────────────────────

/** @param {HTMLElement} host */
function renderOrgsStep(host) {
  const b = /** @type {import('./import-state.js').Batch} */ (imp.batch);
  const step = orgStep();
  const statusLine = step.issues.length ? `<div class="imp-red">${dot('red')}${esc(t('impOrgMissingN', step.issues.length))}</div>` : `<div>${dot('green')}${esc(t('impOrgAllGood'))}</div>`;
  host.innerHTML = `<div class="imp-step-page imp-org-page">
    <div class="imp-st-line">${statusLine}</div>
    <p class="imp-hint">${esc(t('impOrgIntro'))}</p>
    <div class="imp-orgs"><div class="imp-org-head"><span>${esc(t('impOrgRole'))}</span><span>${esc(t('impOrgIncoming'))}</span><span>${esc(t('impOrgLines'))}</span><span>${esc(t('impOrgNepos'))}</span></div></div>
    <p><button class="pop-btn" id="imp-to-resources">${esc(t('impOrgResources'))}</button></p>
  </div>`;
  const table = q(host, '.imp-orgs');
  for (const o of step.orgs) {
    const row = document.createElement('div');
    row.className = `imp-org-row${o.nepos ? '' : ' imp-red'}`;
    row.innerHTML = `<span>${esc(t(o.role === 'authority' ? 'roleAuthority' : 'roleOperator'))}</span>
      <span><b>${esc(o.name || o.id)}</b>${o.name ? `<small>${esc(o.id)}</small>` : ''}${o.companyNumber ? `<small>${esc(t('orgCompanyNumber'))}: ${esc(o.companyNumber)}</small>` : ''}</span>
      <span>${esc(String(o.lines.filter((l) => !b.leftOut.has(l)).length))}</span><span class="imp-org-pick"></span>`;
    const cell = q(row, '.imp-org-pick');
    cell.appendChild(createOrgPicker({ role: o.role, currentId: o.nepos?.roleId ?? '', currentName: o.nepos?.name ?? '', projectCompanies: app.orgs,
      registerCompanies: app.orgRegister?.companies ?? [], invalid: o.nepos ? '' : t('impOrgNone'), disabled: false, emptyLabel: t('impOrgPick'),
      onPick: (company) => { attachOrg(o.id, o.role, company); render(); } }));
    if (o.nepos?.attached) {
      const undo = document.createElement('button');
      undo.className = 'imp-org-undo';
      undo.title = t('impOrgUndo');
      undo.textContent = '×';
      undo.addEventListener('click', () => { attachOrg(o.id, o.role, null); render(); });
      cell.appendChild(undo);
    } else if (o.nepos) {
      const how = document.createElement('small');
      how.className = 'imp-hint';
      how.textContent = t('impOrgKnown');
      cell.appendChild(how);
    }
    table.appendChild(row);
  }
  q(host, '#imp-to-resources').addEventListener('click', () => openList('org'));
}

// ─── Import ──────────────────────────────────────────────────────────────────

/** Write the batch: calendars, organisations, then each line and its links; the app's state follows each write. @param {HTMLButtonElement} trigger */
async function runImport(trigger) {
  const fs = app.fs, b = imp.batch;
  if (imp.writing || !fs || !b || !canImport()) return; // a second click while writing starts nothing
  const plan = importPlan();
  // letters the line files cannot hold (a Sami stop name from Nepos's stop data, an arrow in a sign): the user decides before anything is written
  if (!confirmLostLetters(plan.lines.map((l) => ({ label: lineCheck(l.id)?.draft.line.name || l.id, text: l.text })))) return;
  /** @type {string[]} */
  const done = [];
  // the app's state follows the writes only while the project is the one that was open when Import started (review 25, C-7)
  const same = () => app.fs === fs;
  const retry = [...b.pendingLinks];
  let painted = Date.now();
  const ok = await runAction(async () => {
    try {
      // set inside the try: whatever fails below, `writing` is cleared and the project can be closed again
      imp.writing = { done: 0, total: plan.lines.length + retry.length };
      const bodyEl = $('import-body');
      if (bodyEl) renderFoot(bodyEl);
      // the routes a failed try left behind: the lines are in the project, only their routes are to write
      for (const [id, p] of retry) {
        await writeLineLinks(fs, p.code, p.links);
        if (same()) app.lineLinks = new Map(app.lineLinks).set(p.code, p.links);
        b.pendingLinks.delete(id);
        if (imp.writing) imp.writing.done++;
      }
      // no line left to write (only routes): the calendars and organisations are not written again
      if (plan.calendars && plan.lines.length) { await writeCalendars(fs, plan.calendars); if (same()) app.calendars = plan.calendars; }
      if (plan.companies && plan.lines.length) { await writeOrgs(fs, plan.companies); if (same()) app.orgs = plan.companies; }
      for (const l of plan.lines) {
        await writeRoute(fs, l.code, l.text);
        // written: the line is in the project, and a second try must not write it again
        const { status, issues } = checkRouteFile(l.text);
        if (same()) { app.routes = [...app.routes, { code: l.code, text: l.text, status, issues }].sort((x, y) => compareRouteCodes(x.code, y.code)); justCreatedLines.add(l.code); } // the Editor's list shows it at once
        b.written.add(l.id);
        imp.imported.add(l.id);
        done.push(l.id);
        // its routes: kept in the batch until they are written, so a failed write is tried again without the line (review 61, C-20)
        if (l.links) {
          b.pendingLinks.set(l.id, { code: l.code, links: l.links });
          await writeLineLinks(fs, l.code, l.links);
          if (same()) app.lineLinks = new Map(app.lineLinks).set(l.code, l.links);
          b.pendingLinks.delete(l.id);
        }
        if (imp.writing) imp.writing.done++;
        // let the count be painted now and then (not after every line: hundreds of lines)
        if (Date.now() - painted > 80) {
          const el = document.querySelector('#import-body .imp-foot-state');
          if (el && imp.writing) el.textContent = writingText();
          await new Promise((r) => setTimeout(r, 0));
          painted = Date.now();
        }
      }
    } finally {
      imp.writing = null;
    }
  }, trigger);
  // another project is open now: the page has reset the import already, and what is left belongs to nobody (a batch opened there stays)
  if (ok && same()) {
    for (const l of imp.list?.lines ?? []) if (b.written.has(l.id)) imp.ticked.delete(l.file);
    discardBatch();
    notice = t('impDone', b.written.size);
  }
  refreshAll();
}

// ─── Start-up ───────────────────────────────────────────────────────────────

let wired = false;

function quaysLoaded() {
  if (imp.batch) render();
}

/**
 * Opening or closing a project throws the batch away: ask first. Only ask: the user may still cancel (a folder picker),
 * and the batch goes when the project really changes (render()). Not for an export, which leaves the project open.
 * @param {string} [reason]
 */
async function leaveGuard(reason) {
  // Import is writing into this project: closing it or opening another now would put the lines in the wrong one (review 25, C-7)
  // (an export, which leaves the project open, goes on)
  if (imp.writing && !reason) { showMessage(t('impWritingClose')); return false; }
  if (reason || !batchOpen()) return true;
  return confirm(t('impLeaveProject'));
}

export function initImportPage() {
  const tab = /** @type {HTMLElement | null} */ (document.querySelector('.tab[data-page="import"]'));
  if (tab) tab.hidden = !IMPORT;
  numberTabs();
  if (!IMPORT) return;
  const body = $('import-body');
  if (body) delete body.dataset.stage; // the markup was loaded again (tests)
  onRefresh(render);
  onQuaysLoaded(quaysLoaded);
  addLeaveGuard(leaveGuard);
  addTabGuard(() => !imp.writing || confirm(t('impWritingLeave')));
  if (wired) return;
  wired = true;
  window.addEventListener('beforeunload', (e) => { if (batchOpen()) { e.preventDefault(); e.returnValue = ''; } });
}
