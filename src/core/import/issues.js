// What stops a line or a batch from being imported (red) and what only needs a look (amber), import design §10. Issues
// are data: a code and its details; the screen words them. Pure.
import { setRows, hasFork, hasWarnBlock } from './tree.js';
import { guessedColumns } from './lines.js';
import { hasViaWord } from '../destinations.js';
import { NSR_QUAY_PATTERN } from '../quays.js';
import { TRANSMODEL_MODES, ANTU_MODES, ANTU_SUBMODES } from '../modes.js';
import { setSubmodeProblem } from '../set-own.js';
import { clippedPeriodsUsed } from './days.js';

/**
 * @typedef {{ level: 'red' | 'amber', code: string, [k: string]: any }} Issue
 * codes, red: fork {set}, stop-order {set, trips}, org-unmapped {org, role}, trip-no-calendar {trips}, trip-other-mode {trips},
 *   broken-data {trips: {trip, code, at}[]}, no-trips, no-submode {mode} (a mode that has submodes, and the line has none),
 *   bad-submode {mode, submode} (the line's submode is not one of its mode's: another mode's, or one Nepos does not know),
 *   bad-mode {mode} (a transport mode Nepos does not know: the line would open read-only), several-lines {lines} (the file holds more
 *   lines than the first one, which is all that is read), trip-id-twice {trips} (two trips of the file have one ID);
 * amber: no-mode (the line has no transport mode: set it in the Editor), mode-refused {mode} (a mode Nepos knows that Entur's validator refuses: lift, trolleyBus, ferry),
 *   submode-refused {mode, submode} (a submode of the mode that Entur's validator
 *   does not accept), set-submode {set, submode} (a table set's own submode is not one of the line's mode, or routes differently), stop-unplaced {stops: {ssp, name, quay}[]}, days-guessed {trips, columns} (the day code of a trip with one or two dates, or none, is worked out from them), period-clipped {periods} (a period
 *   that runs far into the future is read for its first five years only), via-in-sign {signs}, code-shared {field, value, lines}, dates-outside {trips, dates},
 *   notice-unplaced {notices: {notice, object, text}[]}, branding-unmatched {branding}, seconds-dropped {trips}, dated-skipped {cancelled, replaced}, trip-no-days {trips} (it runs on no day: not imported),
 *   order-check {set} (a set whose stop order Nepos had to guess), already-in-project {lines} (a project line has the same line number
 *   and name: importing adds a second copy)
 */

/**
 * @param {import('./lines.js').LineDraft} draft
 * @param {{ orgMatched?: (incomingId: string) => boolean, knownQuay?: (quay: string) => boolean | undefined,
 *   codes?: { publicCode: string, privateCode: string, line: string, name?: string, project?: boolean }[],
 *   brandingMatched?: boolean, authority?: string, transform?: import('./lines.js').Transform, ignoreTripNo?: boolean }} [ctx]
 *   knownQuay: false when Nepos's stop data does not know the quay (undefined: not looked up, taken as known); codes: the
 *   public and private codes (and names) of the batch's other lines and the project's lines (`project: true`); authority: the line's incoming authority;
 *   transform, ignoreTripNo: how the trips become columns (the batch's choice for the line; default Merge identical), which the day-code guess is counted after
 * @returns {Issue[]}
 */
export function lineIssues(draft, ctx = {}) {
  /** @type {Issue[]} */
  const out = [];
  const red = (/** @type {string} */ code, /** @type {any} */ more = {}) => out.push({ level: 'red', code, ...more });
  const amber = (/** @type {string} */ code, /** @type {any} */ more = {}) => out.push({ level: 'amber', code, ...more });
  const { tree } = draft;
  if (!draft.trips.length) red('no-trips');
  // A file with more than one line, or a trip ID used twice, is not read as the file says (reviews 24: C-6, C-10): stopped, not guessed
  if (draft.ld.extraLines.length) red('several-lines', { lines: draft.ld.extraLines });
  const idCount = new Map();
  for (const t of draft.ld.trips) idCount.set(t.id, (idCount.get(t.id) ?? 0) + 1);
  const twice = [...idCount].filter(([, n]) => n > 1).map(([id]) => id);
  if (twice.length) red('trip-id-twice', { trips: twice });
  // A mode with submodes needs one, and it must be one of that mode's (backlog 155). Nepos never picks it: the user does.
  const { mode, submode } = draft.line;
  const known = TRANSMODEL_MODES.find((m) => m.mode === mode);
  if (known?.submodes.length) {
    if (!submode) red('no-submode', { mode });
    else if (!known.submodes.includes(submode)) red('bad-submode', { mode, submode });
    else if (!ANTU_SUBMODES.includes(submode)) amber('submode-refused', { mode, submode });
  }
  // An unknown mode made the line open read-only after import (review 30, C-12); none at all can be set in the Editor
  if (!mode) amber('no-mode');
  else if (!known) red('bad-mode', { mode });
  else if (!ANTU_MODES.includes(mode)) amber('mode-refused', { mode }); // the export would stop on it (review 30)
  for (const set of tree.sets) {
    // A table set's own submode must be one of the line's mode that routes as the line does (what the export check asks)
    if (known && set.submode && setSubmodeProblem(mode, submode, set.submode)) amber('set-submode', { set: set.id, submode: set.submode });
    if (hasFork(set.layout)) red('fork', { set: set.id });
    else {
      const broken = setRows(tree, set).broken;
      if (broken.length) red('stop-order', { set: set.id, trips: broken.flatMap((p) => draft.byPid.get(p) ?? []) });
      else if (hasWarnBlock(tree, set)) amber('order-check', { set: set.id });
    }
  }
  const orgs = new Set([draft.line.operator, ...draft.trips.map((t) => t.operator), ctx.authority ?? ''].filter(Boolean));
  if (ctx.orgMatched) for (const id of orgs) if (!ctx.orgMatched(id)) red('org-unmapped', { org: id });
  if (draft.noCalendar.length) red('trip-no-calendar', { trips: draft.noCalendar });
  if (draft.otherMode.length) red('trip-other-mode', { trips: draft.otherMode });
  const broken = draft.trips.flatMap((t) => t.problems.map((p) => ({ trip: t.id, ...p })));
  if (broken.length) red('broken-data', { trips: broken });

  /** @type {Map<string, { ssp: string, name: string, quay: string }>} */
  const unplaced = new Map();
  /** @type {Set<string>} */ const viaSigns = new Set();
  let seconds = 0;
  for (const t of draft.trips) {
    let sec = false;
    for (const c of t.calls) {
      const known = c.quay && NSR_QUAY_PATTERN.test(c.quay) ? ctx.knownQuay?.(c.quay) ?? true : false;
      if (!known && !unplaced.has(c.ssp)) unplaced.set(c.ssp, { ssp: c.ssp, name: c.name, quay: c.quay });
      if (c.sign && !c.sign.vias.length && hasViaWord(c.sign.text)) viaSigns.add(c.sign.text);
      if (c.arr?.sec || c.dep?.sec) sec = true;
    }
    if (sec) seconds++;
  }
  if (unplaced.size) amber('stop-unplaced', { stops: [...unplaced.values()] });
  if (viaSigns.size) amber('via-in-sign', { signs: [...viaSigns].sort() });
  if (seconds) amber('seconds-dropped', { trips: seconds });
  // A project line with the same line number and name is the line itself, imported before: said once, not as a shared code
  const sameName = (/** @type {string | undefined} */ a, /** @type {string} */ b) => (a ?? '').trim().toLowerCase() === b.trim().toLowerCase();
  const already = draft.line.publicCode ? (ctx.codes ?? []).filter((c) => c.project && c.publicCode === draft.line.publicCode && sameName(c.name, draft.line.name)).map((c) => c.line) : [];
  if (already.length) amber('already-in-project', { lines: already });
  for (const field of /** @type {const} */ (['publicCode', 'privateCode'])) {
    const code = draft.line[field];
    const lines = code ? (ctx.codes ?? []).filter((c) => c.line !== draft.line.id && c[field] === code && !already.includes(c.line)).map((c) => c.line) : [];
    if (lines.length) amber('code-shared', { field, value: code, lines });
  }
  if (draft.outside.length) amber('dates-outside', { trips: draft.outside.length, dates: [...new Set(draft.outside.flatMap((o) => o.dates))].sort() });
  if (draft.unplacedNotices.length) amber('notice-unplaced', { notices: draft.unplacedNotices });
  if (draft.line.branding && ctx.brandingMatched === false) amber('branding-unmatched', { branding: draft.line.branding });
  if (draft.noDays.length) amber('trip-no-days', { trips: draft.noDays });
  // counted after the trips are merged into columns, as the import will write them (point 11)
  const guess = guessedColumns(draft, ctx.transform, ctx.ignoreTripNo);
  if (guess.length) amber('days-guessed', { trips: guess.flatMap((c) => c.trips), columns: guess });
  const clipped = clippedPeriodsUsed(draft.ld);
  if (clipped.length) amber('period-clipped', { periods: clipped });
  if (draft.cancelled || draft.replaced) amber('dated-skipped', { cancelled: draft.cancelled, replaced: draft.replaced });
  return out;
}

/**
 * The batch's calendar step: a trip date in two chosen calendars (red), trips with no date in any (red), dates outside every
 * calendar (amber). @param {ReturnType<typeof import('./calendars.js').calendarCoverage>} coverage
 * @returns {Issue[]}
 */
export function calendarIssues(coverage) {
  /** @type {Issue[]} */
  const out = [];
  if (coverage.twice.length) out.push({ level: 'red', code: 'date-two-calendars', dates: coverage.twice });
  if (coverage.none.length) out.push({ level: 'red', code: 'trip-no-calendar', trips: coverage.none });
  if (coverage.outside.length) out.push({ level: 'amber', code: 'dates-outside', dates: coverage.outside });
  return out;
}

/** green, amber or red. @param {Issue[]} issues */
export function statusOf(issues) {
  return issues.some((i) => i.level === 'red') ? 'red' : issues.length ? 'amber' : 'green';
}
