/**
 * NeTEx import: the core (import design, Nepos 2.7). Pure: no DOM, no files, no network; the same code runs in the
 * browser and in the checker (tools/check-import). Nothing here writes a project: the screen does that on Import.
 *
 * ## Flow and API
 *
 * 1. **Open a dataset.** `openZip(bytes)` → an `ImportSource` ({ names, read(name) }); files are inflated only when read.
 *    `listLines(source)` → `{ problem, codespace, shared, lineFiles, lines }`: `problem` is 'not-netex' or 'no-lines' (say
 *    so calmly, nothing else), `shared` the `_` files, `lines` one `LineHeader` per line file ({ file, id, name, publicCode,
 *    privateCode, mode, submode, operator, network, trips, flexible }), from each file's `<Line>` only. FlexibleLines are
 *    listed with `flexible: true` and can't be imported yet.
 * 2. **Read a batch.** `readBatch(source, list, files)` → `{ shared, lines }`: the shared data (`Scope`) and one
 *    `LineData` per chosen line file. Read only the batch's lines: a line file can be 60 MB.
 * 3. **Calendars (batch step).** `suggestCalendars(lines)` → new calendars ({ id, name, ranges }), one per big group of the
 *    lines' planning periods (none for dates-only datasets). The user adds saved calendars, edits new ones, and gives the
 *    left-over dates a home. `batchCoverage(lines, calendars)` → `calendarCoverage` of every trip: `twice` (red), `none`
 *    (red), `outside` (amber, the dates are dropped), `perTrip`; `calendarIssues(coverage)` words it as issues.
 * 4. **Organisations (batch step).** `incomingOrgs(lines)` → each incoming operator and authority with the lines using it.
 *    `matchOrg(companies, incomingId)` finds the Nepos organisation (by an incoming ID it carries, its own ID or alias).
 *    Attaching: `attachIncoming(companies, roleId, incomingId)` (add the company to the project copy first with
 *    `addToCopy` from core/orgs.js); `detachIncoming` undoes it. Org role entries carry `incoming: string[]` in orgs.json.
 *    Networks: `lineNetwork(ld)` (the dataset's), `matchNetwork(incoming, projectNetworks)` by name; else create one.
 * 5. **A line (transformer).** `draftLine(ld, { calendars, labels, orgName, calendarMode, via })` → a `LineDraft`: the line's trips
 *    (`ImportTrip`, with problems), `instances` (a trip once per calendar group it runs in), and `tree`: the initial table
 *    sets (direction or Route × calendar group × own submode/operator), each a `TreeSet` with a layout of blocks.
 *    Tree operations for the screen (tree.js): `validGaps`, `tryMove` (stack within a set), `stackFork` (stack one fork's
 *    branches in the order shown), `orderChecked` (the user takes a guessed order as right), `moveToSet` (stack at a gap of another set, or merge into it with gapPath null),
 *    `newSetFrom` (the dashed box), `isSettled`, `setRows`, `hasWarnBlock`. Blocks: { keys, pids, tone (0 = all patterns,
 *    black), warn }; `tree.pats.get(pid).trips` for badges; stop names via the draft's trips' calls (`call.key` →
 *    `call.name`). A set's calendars follow its trips: `setCalendars(draft, set)`.
 *    Calendar mode (`calendarMode`): 'discard' (the default of the screen and the checker: no dates, no calendars, one table
 *    set per direction or Route, every trip in, day codes from the weekdays, no own dates), 'saved' (as discard, with `calendars`
 *    on every set) or 'dataset' (the default of the core: the dates of the dataset, sets per calendar group, own dates).
 *    `via`: rewrite signs "Xxxx via Yyyy" into a text and via stops (via.js, `rewriteVia`).
 *    Optimise table: `columnCounts(draft, set, { ignoreTripNo })` → { 'as-is', merge, join, numbers } for a settled set
 *    (numbers: Merge identical without trip numbers); `setGrid(draft, set, transform, { ignoreTripNo })` → the Nepos grid (rows,
 *    columns with day code and own dates) and which instances each column holds; ignoreTripNo strips the trip numbers.
 *    A stop a trip runs past (another pattern serves it between two stops the trip serves) gets `|`; a branch not taken stays empty.
 *    Check: `lineIssues(draft, ctx)` → red and amber issues as data (codes in issues.js); `statusOf(issues)`;
 *    `lineFacts(draft)` → the line's signs, notices, trip numbers and drawn routes as they will land.
 * 6. **Import.** `planImport` (plan.js) takes one Transform for every line or a function giving each line's own.
 *    `toRouteState(draft, { transform, orgId, orgName, network, brandingId, stopName, quayPosition })` →
 *    `{ rs, links, unsettled, linkStats }`: `rs` for `serializeERN(rs, newUuid)`, `links` for data/links/<code>.json
 *    (status 'imported'). Calendars to write: the batch's new ones that a line uses (dataset mode only).
 *
 * In dataset mode days are exact: for every column, `tripDays(unionDays(set calendars), col)` is the union of its trips' incoming
 * dates within the chosen calendars (`dayMismatches(setGrid(...))` checks it). A holiday-aware code (DX…H) is used where it
 * needs fewer own dates than the weekdays do.
 */
import { readShared, readLine } from './read.js';
import { textOf } from './zip.js';
import { calendarCoverage } from './calendars.js';
import { importTrips } from './lines.js';

export { openZip, textOf } from './zip.js';
export { listLines, isSharedFile } from './dataset.js';
export { readShared, readLine, lookup } from './read.js';
export { dayTypeDates, tripDays, datedIndex } from './days.js';
export { suggestCalendars, suggestFromPeriods, linePeriods, calendarCoverage } from './calendars.js';
export { validGaps, tryMove, stackFork, orderChecked, moveToSet, newSetFrom, isSettled, setRows, hasFork, hasWarnBlock, flatten, findBlock, fitsSet } from './tree.js';
export { lineFacts } from './facts.js';
export { draftLine, importTrips, setGrid, setCalendars, setInstances, columnCounts, dayMismatches, ENGLISH_LABELS } from './lines.js';
export { toRouteState, stackBranches, importedLinks } from './route-state.js';
export { lineIssues, calendarIssues, statusOf } from './issues.js';
export { matchOrg, attachIncoming, detachIncoming, incomingOrgs, lineNetwork, matchNetwork } from './orgs.js';

/**
 * The shared data and the chosen line files of a dataset.
 * @param {import('./zip.js').ImportSource} source @param {import('./dataset.js').DatasetList} list @param {string[]} files the line files to read
 */
export async function readBatch(source, list, files) {
  const shared = readShared(await Promise.all(list.shared.map(async (n) => textOf(await source.read(n)))));
  const lines = [];
  for (const f of files) lines.push(readLine(shared, textOf(await source.read(f)), f));
  return { shared, lines };
}

/**
 * Where every trip of the batch falls in the chosen calendars (trips with another mode than their line are left out).
 * @param {import('./read.js').LineData[]} lines @param {import('../calendars.js').Calendar[]} calendars
 */
export function batchCoverage(lines, calendars) {
  const trips = lines.flatMap((ld) => importTrips(ld).trips.filter((t) => t.mode === ld.line.mode).map((t) => ({ key: t.id, dates: t.dates })));
  return calendarCoverage(trips, calendars);
}

