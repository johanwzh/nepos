// The Import tab's state (import design §4): the dataset picked, the lines ticked and the open batch. In memory only:
// nothing is written until Import, and closing the page loses it. Kept across tabs, so the user can look at their lines
// or edit Resources and come back; the project's organisations and calendars are read live, never copied.
import { app } from './state.js';
import { t } from '../i18n/strings.js';
import { relabelSets } from '../core/import/lines.js';
import { openZip, listLines, readBatch, draftLine, importTrips, lineIssues, statusOf, calendarCoverage, calendarIssues, suggestCalendars,
  incomingOrgs, lineNetwork, matchNetwork } from '../core/import/index.js';
import { resolveOrg, planImport } from '../core/import/plan.js';
import { lookup } from '../core/import/read.js';
import { NSR_QUAY_PATTERN } from '../core/quays.js';
import { normalizeRanges, calendarDays } from '../core/calendars.js';
import { quayInfo, loadQuays } from './quays.js';
import { routeSummary } from './route-summary.js';
import { allNetworks } from './networks.js';

/** @typedef {import('../core/calendars.js').Calendar} Calendar */
/** @typedef {import('../core/import/lines.js').LineDraft} LineDraft */
/** @typedef {import('../core/import/issues.js').Issue} Issue */
/** @typedef {import('../core/import/plan.js').Attachment} Attachment */
/**
 * Where the batch screen is: the Import Lines list, a batch step, or one line.
 * @typedef {{ kind: 'list' } | { kind: 'settings' } | { kind: 'calendars' } | { kind: 'orgs' } | { kind: 'line', id: string }} BatchView
 */
/**
 * @typedef {{ shared: import('../core/import/read.js').Scope, lines: import('../core/import/read.js').LineData[],
 *   tripDates: Map<string, { key: string, dates: string[] }[]>, newCals: Calendar[], savedCals: string[], attach: Attachment[],
 *   leftOut: Set<string>, transform: import('../core/import/lines.js').Transform, transforms: Map<string, import('../core/import/lines.js').Transform>,
 *   ignoreTripNo: boolean, ignores: Map<string, boolean>, calendarMode: import('../core/import/lines.js').CalendarMode, modeSaved: string[], via: boolean,
 *   view: BatchView, calendar: string | null, drafts: Map<string, { key: string, labels: import('../core/import/lines.js').SetLabels, draft: LineDraft }>,
 *   arranged: Set<string>, rebuilt: Set<string>, written: Set<string>, picked: Set<string>, pendingLinks: Map<string, { code: string, links: any }> }} Batch
 *   tripDates: per line, its trips' dates (for the calendar step); newCals: the batch's own calendars (suggested or made
 *   here); savedCals: project calendars picked for the batch (the dataset mode); transform and ignoreTripNo: the batch's Optimise
 *   table default, transforms and ignores: a line's own choice (made in its transformer); calendarMode: what the batch does with
 *   calendars (settings: discard by default, apply saved ones, or use the dataset's dates), modeSaved: the saved calendars to apply;
 *   via: write "Xxxx via Yyyy" signs as a text and via stops; calendar: the new calendar open in the step's editor;
 *   arranged: lines whose table sets the user has changed (a change of calendars rebuilds them, so it asks first);
 *   rebuilt: arranged lines built again because a saved calendar changed elsewhere (their transformer says so);
 *   written: lines an Import has written already (it failed later on): done, never written again;
 *   picked: lines the user chose a submode for (backlog 155), so the choice stays changeable in the line's view;
 *   pendingLinks: lines written whose routes (links) could not be written yet: the next Import writes them (review 61)
 */

export const imp = {
  /** @type {'pick' | 'reading' | 'choose' | 'starting' | 'batch'} */
  stage: 'pick',
  /** @type {{ done: number, total: number }} */
  progress: { done: 0, total: 0 },
  /** @type {{ done: number, total: number } | null} Import is writing the lines (null: it is not) */
  writing: null,
  /** @type {string} a calm message about the file picked: not-zip, not-netex, no-lines, or a read error */
  problem: '',
  fileName: '',
  /** @type {import('../core/import/zip.js').ImportSource | null} */
  source: null,
  /** @type {import('../core/import/dataset.js').DatasetList | null} */
  list: null,
  /** @type {Set<string>} the line files ticked for the next batch */
  ticked: new Set(),
  /** @type {Set<string>} the dataset's lines imported this session */
  imported: new Set(),
  /** @type {import('../project/fs.js').ProjectFs | null} the project the import belongs to */
  fs: null,
  /** @type {Batch | null} */
  batch: null,
};

/** Forget the dataset and the batch (another project, or the user starts over). */
export function resetImport() {
  Object.assign(imp, { stage: 'pick', progress: { done: 0, total: 0 }, writing: null, problem: '', fileName: '', source: null, list: null, ticked: new Set(),
    imported: new Set(), fs: null, batch: null });
}

/** Is a batch open in the project that is open (the page warns before it is closed)? */
export const batchOpen = () => !!imp.batch && imp.fs === app.fs;

/**
 * Read a picked zip's line list, file by file (only each file's Line; no file's text is kept).
 * @param {Uint8Array} bytes @param {string} name @param {() => void} [onProgress]
 */
export async function openDataset(bytes, name, onProgress) {
  resetImport();
  imp.fileName = name;
  const fs = app.fs;
  imp.fs = fs;
  imp.stage = 'reading';
  const mine = ++opened;
  // the project was closed or changed while the zip was read: this dataset belongs to nobody now (review 25, C-8)
  const stale = () => mine !== opened || app.fs !== fs;
  let source;
  try { source = openZip(bytes); } catch { imp.stage = 'pick'; imp.problem = 'not-zip'; return; }
  try {
    const list = await listLines(source, { onFile: (done, total) => { if (stale()) return; imp.progress = { done, total }; onProgress?.(); } });
    if (stale()) { if (mine === opened) resetImport(); return; }
    if (list.problem) { imp.stage = 'pick'; imp.problem = list.problem; return; }
    Object.assign(imp, { source, list, stage: 'choose' });
  } catch (e) {
    if (stale()) { if (mine === opened) resetImport(); return; }
    imp.stage = 'pick';
    imp.problem = `error:${/** @type {Error} */ (e).message}`;
  }
}

/** Which openDataset call is the latest (an older one that finishes late must not fill the page). */
let opened = 0;

/** Read the shared data and the ticked lines, and open the batch with the suggested calendars. */
export async function startBatch() {
  if (!imp.source || !imp.list) return;
  const picked = imp.list.lines.filter((l) => !l.flexible && imp.ticked.has(l.file));
  const files = picked.map((l) => l.file);
  if (!files.length) return;
  // Two files with one Line ID would be one line in the batch (the first file's trips twice, the second's nowhere): stop (review 24, C-5)
  const twice = picked.find((l, i) => picked.findIndex((x) => x.id === l.id) !== i);
  if (twice) { imp.problem = `line-twice:${twice.id}`; return; }
  imp.stage = 'starting';
  const source = imp.source;
  // the dataset was closed (or another opened) while the lines were read
  const gone = () => imp.source !== source || imp.stage !== 'starting';
  try {
    const { shared, lines } = await readBatch(source, imp.list, files);
    if (gone()) return;
    /** @type {Map<string, { key: string, dates: string[] }[]>} */
    const tripDates = new Map();
    for (const ld of lines) {
      tripDates.set(ld.line.id, importTrips(ld).trips.filter((x) => x.mode === ld.line.mode && x.dates.length).map((x) => ({ key: `${ld.line.id}|${x.id}`, dates: x.dates })));
    }
    // A suggestion the project has already (an earlier batch wrote it) is that saved calendar, not a copy of it
    const daysOf = (/** @type {Calendar} */ c) => calendarDays(c).join();
    /** @type {Calendar[]} */ const newCals = [];
    /** @type {string[]} */ const savedCals = [];
    for (const s of suggestCalendars(lines)) {
      const same = app.calendars.find((c) => daysOf(c) === daysOf(s));
      if (same) { if (!savedCals.includes(same.id)) savedCals.push(same.id); } else newCals.push(s);
    }
    imp.batch = { shared, lines, tripDates, newCals, savedCals, attach: [], leftOut: new Set(), transform: 'merge', transforms: new Map(), ignoreTripNo: false, ignores: new Map(), calendarMode: 'discard', modeSaved: [], via: true,
      view: { kind: 'list' }, calendar: null, drafts: new Map(), arranged: new Set(), rebuilt: new Set(), written: new Set(), picked: new Set(), pendingLinks: new Map() };
    imp.batch.calendar = imp.batch.newCals[0]?.id ?? null;
    imp.stage = 'batch';
    // Nepos's stop data names the rows and places the links; the batch's own stops are looked up in the background
    /** @type {Set<string>} */
    const quays = new Set();
    for (const ld of lines) for (const jp of ld.patterns.values()) for (const p of jp.points) {
      const q = lookup(ld.scope, 'stopPoints', p.ssp)?.quay ?? '';
      if (NSR_QUAY_PATTERN.test(q)) quays.add(q);
    }
    void loadQuays([...quays]);
  } catch (e) {
    if (gone()) return;
    imp.stage = 'choose';
    imp.problem = `error:${/** @type {Error} */ (e).message}`;
  }
}

/** Throw the batch away; the dataset's line list stays. */
export function discardBatch() {
  imp.batch = null;
  imp.stage = imp.list ? 'choose' : 'pick';
}

// ─── Calendars ───────────────────────────────────────────────────────────────

/**
 * The calendars the batch uses. Discard: none. Apply saved calendars: those ticked in the settings. The dataset's dates: its own
 * and the saved ones picked, in date order. @returns {Calendar[]}
 */
export function chosenCalendars() {
  const b = imp.batch;
  if (!b || b.calendarMode === 'discard') return [];
  if (b.calendarMode === 'saved') return /** @type {Calendar[]} */ (b.modeSaved.map((id) => app.calendars.find((c) => c.id === id)).filter(Boolean));
  const saved = /** @type {Calendar[]} */ (b.savedCals.map((id) => app.calendars.find((c) => c.id === id)).filter(Boolean));
  const first = (/** @type {Calendar} */ c) => normalizeRanges(c.ranges)[0]?.[0] ?? '99999999';
  return [...b.newCals, ...saved].sort((a, c) => first(a).localeCompare(first(c)));
}

/** The lines that count: those not left out, and not written by an Import that failed later on. */
export const importedLines = () => (imp.batch ? imp.batch.lines.filter((ld) => !imp.batch?.leftOut.has(ld.line.id) && !imp.batch?.written.has(ld.line.id)) : []);

/** The organisation or calendar file could not be read: Import would write over it, so it waits. */
export const filesUnreadable = () => !!(app.orgsError || app.calendarsError);

/** Where the counted lines' trips fall in the chosen calendars. */
export function coverage() {
  const trips = importedLines().flatMap((ld) => imp.batch?.tripDates.get(ld.line.id) ?? []);
  return calendarCoverage(trips, chosenCalendars());
}

/**
 * The batch's calendar issues. Without the dataset's dates (discard, apply saved) there is nothing to cover: only "apply saved"
 * with none ticked is red. With them (red: a date in two calendars, a trip with no date in any, a new calendar without a name).
 */
export const calendarStep = () => once('cal', calendarStepNow);

/** @type {Map<string, any>} answers worked out in the redraw going on (cleared when it is over) */
const oncePerRedraw = new Map();
/** @template T @param {string} key @param {() => T} work @returns {T} */
function once(key, work) {
  if (!oncePerRedraw.size) queueMicrotask(() => oncePerRedraw.clear());
  if (!oncePerRedraw.has(key)) oncePerRedraw.set(key, work());
  return oncePerRedraw.get(key);
}

function calendarStepNow() {
  if (imp.batch && imp.batch.calendarMode !== 'dataset') {
    /** @type {Issue[]} */
    const issues = imp.batch.calendarMode === 'saved' && !chosenCalendars().length ? [{ level: 'red', code: 'no-calendars' }] : [];
    return { coverage: calendarCoverage([], []), issues, status: statusOf(issues) };
  }
  const cov = coverage();
  const issues = calendarIssues(cov);
  const unnamed = (imp.batch?.newCals ?? []).filter((c) => !c.name.trim());
  if (unnamed.length) issues.unshift({ level: 'red', code: 'calendar-unnamed', calendars: unnamed.map((c) => c.id) });
  if (!chosenCalendars().length) issues.unshift({ level: 'red', code: 'no-calendars' });
  return { coverage: cov, issues, status: statusOf(issues) };
}

/** Change the batch's calendars; the lines' table sets follow (they are rebuilt from the new calendars). @param {(b: Batch) => void} fn */
export function changeCalendars(fn) {
  if (!imp.batch) return;
  fn(imp.batch);
  imp.batch.arranged.clear();
  imp.batch.rebuilt.clear();
}

/** Change a setting that builds the lines' table sets again (calendars, via); the lines follow. @param {(b: Batch) => void} fn */
export const changeSettings = changeCalendars;

/** Does a change of calendars throw away arranging the user did? */
export const calendarsChangeAsks = () => !!imp.batch?.arranged.size;

// ─── Lines ───────────────────────────────────────────────────────────────────

/** Table set names in the user's language. */
function labels() {
  return { outbound: t('dir_outbound'), inbound: t('dir_inbound'), clockwise: t('dir_clockwise'), anticlockwise: t('dir_anticlockwise'), route: t('impSetRoute'), set: t('impSetDefault') };
}

/**
 * A line's draft for the chosen calendars, built again only when they change (they include saved calendars, read live,
 * so an edit on the Calendars page counts). Another language only renames the table sets, keeping the user's arranging.
 * @param {string} id the incoming line ID
 * @returns {LineDraft | null}
 */
export function draftOf(id) {
  const b = imp.batch;
  const ld = b?.lines.find((x) => x.line.id === id);
  if (!b || !ld) return null;
  const cals = chosenCalendars();
  const key = JSON.stringify([b.calendarMode, b.via, cals]);
  const names = labels();
  const hit = b.drafts.get(id);
  if (hit?.key === key) {
    if (JSON.stringify(hit.labels) !== JSON.stringify(names)) { relabelSets(hit.draft.tree, hit.labels, names); hit.labels = names; }
    return hit.draft;
  }
  // built again although the user had arranged it (not through the Calendars step, which asks first): say so
  if (hit && b.arranged.delete(id)) b.rebuilt.add(id);
  const draft = draftLine(ld, { calendars: cals, labels: names, orgName: (x) => orgFor(x)?.name ?? x, calendarMode: b.calendarMode, via: b.via });
  b.drafts.set(id, { key, labels: names, draft });
  return draft;
}

/** How a line's trips become columns: its own choice, else the batch's. @param {string} id @returns {import('../core/import/lines.js').Transform} */
export const transformOf = (id) => {
  const tf = imp.batch?.transforms.get(id) ?? imp.batch?.transform ?? 'merge';
  // Join day codes needs the day codes of the dataset (DaysOfWeek); a line without them gets Merge identical
  return tf === 'join' && !offersJoin(draftOf(id)) ? 'merge' : tf;
};

/** Does the line have trips with day codes of their own (so that Join day codes is offered)? @param {LineDraft | null} draft */
export const offersJoin = (draft) => !!draft?.trips.some((tr) => tr.weekdays?.length);

/** Whether a line strips its trip numbers: its own choice, else the batch's. @param {string} id */
export const ignoreOf = (id) => imp.batch?.ignores.get(id) ?? imp.batch?.ignoreTripNo ?? false;

/** @param {string} id @param {boolean} on */
export function setIgnore(id, on) {
  imp.batch?.ignores.set(id, on);
  forgetCheck(id); // the day-code guess is counted after the trips are merged
}

/** @param {string} id @param {import('../core/import/lines.js').Transform} transform */
export function setTransform(id, transform) {
  imp.batch?.transforms.set(id, transform);
  forgetCheck(id); // the day-code guess is counted after the trips are merged
}

/** The user arranged a line's table sets: a change of calendars, which rebuilds them, asks first. @param {string} id */
export function markArranged(id) {
  forgetCheck(id);
  imp.batch?.arranged.add(id);
  imp.batch?.rebuilt.delete(id);
}

/**
 * The user's choice of submode for lines of the batch (backlog 155). Only the batch's copy of the line changes (nothing is written
 * before Import), and the draft stays as it is: the user's arranging of its table sets is kept. Lines Import has written are left alone.
 * @param {string[]} ids the incoming line IDs @param {string} submode '' is no submode: the line stays red
 */
export function setLineSubmode(ids, submode) {
  const b = imp.batch;
  if (!b) return;
  for (const id of ids) {
    const ld = b.lines.find((x) => x.line.id === id);
    if (!ld || b.written.has(id)) continue;
    ld.line.submode = submode;
    b.picked.add(id);
    forgetCheck(id);
  }
}

/** The Nepos organisation of an incoming one: the batch's choice, else what the project knows (read live). @param {string} incomingId */
export const orgFor = (incomingId) => resolveOrg(app.orgs, imp.batch?.attach ?? [], incomingId);

/** The public and private codes in use: the project's lines and the batch's. */
function codesInUse() {
  if (!codesMemo) codesMemo = codesNow();
  return codesMemo;
}

/** @type {ReturnType<typeof codesNow> | null} the codes in use, worked out once until the project's lines or the batch change */
let codesMemo = null;

function codesNow() {
  const own = app.routes.map((r) => { const s = routeSummary(r.text); return { publicCode: s.publicCode ?? '', privateCode: s.privateCode ?? '', line: r.code, name: s.name ?? '', project: true }; });
  const batch = (imp.batch?.lines ?? []).map((ld) => ({ publicCode: ld.line.publicCode, privateCode: ld.line.privateCode, line: ld.line.id, name: ld.line.name, project: false }));
  return [...own, ...batch];
}

/** The project branding an incoming line's branding matches (by ID or name), or null. @param {LineDraft} draft */
export function brandingFor(draft) {
  const ref = draft.line.branding;
  if (!ref) return null;
  const name = lookup(draft.ld.scope, 'brandings', ref)?.name?.trim() ?? '';
  return app.brandings.find((b) => b.id === ref || (!!name && b.name.trim() === name)) ?? null;
}

/**
 * The network a line will carry: a project network with the incoming name and the same authority, or a new one (null match).
 * @param {LineDraft} draft
 */
export function networkFor(draft) {
  const incoming = lineNetwork(draft.ld);
  if (!incoming) return null;
  const authorityId = orgFor(incoming.authority)?.roleId ?? '';
  return { incoming, authorityId, match: matchNetwork(incoming, [...allNetworks().values()].filter((n) => n.authorityId === authorityId)) };
}

/** @type {Map<string, { draft: LineDraft, issues: Issue[], status: 'green' | 'amber' | 'red' }>} each line's check in this redraw */
let checks = new Map();

/** What a line's check reads besides its draft: the organisations (the project's and the batch's attached), the project's lines (codes) and brandings, the stop data. */
let readKey = /** @type {unknown[]} */ ([]);

/**
 * A new redraw: line checks are kept until something they read has changed (organisations, stops, codes, brandings, the batch's
 * lines), and the codes in use are worked out again then.
 */
export function newRound() {
  const key = [app.orgs, imp.batch?.attach, app.routes, app.brandings, quayInfo.size, imp.batch?.lines];
  if (key.length === readKey.length && key.every((v, i) => v === readKey[i])) return;
  readKey = key;
  checks = new Map();
  codesMemo = null;
}

/** The user arranged a line (its table sets changed in place): its check is worked out again. @param {string} id */
function forgetCheck(id) {
  checks.delete(id);
}

/**
 * A line's issues and status, against the project as it is now (organisations, stops, codes, brandings); once per redraw.
 * @param {string} id @returns {{ draft: LineDraft, issues: Issue[], status: 'green' | 'amber' | 'red' } | null}
 */
export function lineCheck(id) {
  const hit = checks.get(id);
  if (hit && hit.draft === draftOf(id)) return hit;
  const draft = draftOf(id);
  if (!draft) return null;
  const issues = lineIssues(draft, {
    orgMatched: (x) => !!orgFor(x),
    knownQuay: (q) => (quayInfo.has(q) ? quayInfo.get(q) != null : undefined),
    codes: codesInUse(),
    brandingMatched: draft.line.branding ? !!brandingFor(draft) : undefined,
    authority: lineNetwork(draft.ld)?.authority ?? '',
    transform: transformOf(id), ignoreTripNo: ignoreOf(id),
  });
  const check = { draft, issues, status: /** @type {'green' | 'amber' | 'red'} */ (statusOf(issues)) };
  checks.set(id, check);
  return check;
}

// ─── Organisations ──────────────────────────────────────────────────────────

/** The Organisations step: every incoming operator and authority of the counted lines, with the Nepos one it maps to. */
export const orgStep = () => once('org', orgStepNow);

function orgStepNow() {
  const lines = importedLines();
  const orgs = incomingOrgs(lines).map((o) => ({ ...o, nepos: orgFor(o.id) }));
  const missing = orgs.filter((o) => !o.nepos);
  /** @type {Issue[]} */
  const issues = missing.map((o) => ({ level: /** @type {'red'} */ ('red'), code: 'org-unmapped', org: o.id, role: o.role }));
  return { orgs, issues, status: statusOf(issues) };
}

/**
 * Tie an incoming organisation to a Nepos one (or undo it with null). Written to Resources on Import.
 * @param {string} incomingId @param {'authority' | 'operator'} role @param {import('../core/orgs.js').Company | null} company
 */
export function attachOrg(incomingId, role, company) {
  const b = imp.batch;
  if (!b) return;
  b.attach = b.attach.filter((a) => a.incomingId !== incomingId);
  if (company) b.attach.push({ incomingId, role, company });
}

// ─── Import ──────────────────────────────────────────────────────────────────

/** Can the batch be imported: at least one line, every counted line green or amber, and both steps not red? */
export function canImport() {
  const lines = importedLines();
  // lines written whose routes are still to write: Import writes those (review 61, C-20)
  if (!lines.length) return linksLeft() > 0 && !filesUnreadable();
  if (filesUnreadable() || calendarStep().status === 'red' || orgStep().status === 'red') return false;
  return lines.every((ld) => lineCheck(ld.line.id)?.status !== 'red');
}

/** How many written lines are still waiting for their routes to be written. */
export const linksLeft = () => imp.batch?.pendingLinks.size ?? 0;

/** What Import would write, for the counted lines. */
export function importPlan() {
  const drafts = /** @type {LineDraft[]} */ (importedLines().map((ld) => draftOf(ld.line.id)).filter(Boolean));
  const info = (/** @type {string} */ q) => quayInfo.get(q) ?? null;
  return planImport({
    drafts, transform: (draft) => transformOf(draft.line.id), ignoreTripNo: (draft) => ignoreOf(draft.line.id),
    newCalendars: imp.batch?.calendarMode === 'dataset' ? imp.batch.newCals : [], calendars: app.calendars, companies: app.orgs,
    attach: imp.batch?.attach ?? [], networks: [...allNetworks().values()], brandings: app.brandings,
    delivery: { name: app.meta?.name ?? '', codespace: app.meta?.codespace ?? '' }, uuid: () => crypto.randomUUID(),
    stopName: (q) => info(q)?.stopPlaceName || undefined,
    quayPosition: (q) => { const x = info(q); return x ? [x.lon, x.lat] : undefined; },
  });
}

/** The days the batch's counted trips run on (for the months view). */
export function tripDays() {
  /** @type {Set<string>} */
  const out = new Set();
  for (const ld of importedLines()) for (const x of imp.batch?.tripDates.get(ld.line.id) ?? []) for (const d of x.dates) out.add(d);
  return out;
}

