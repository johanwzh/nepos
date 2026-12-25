// The export probe (user 2026-10-30): reads a NeTEx export as XML and checks it twice — on its own (every reference
// resolves, passing times run forward, every trip runs on some day) and against the project it came from (every trip of
// every table, generated interval trips included, with its stops, times, day offsets, notes and operating days).
// The expected side uses Nepos's own model of a trip (parse, blocks, calendars, journeys) — the same definition as the
// export; what is checked independently is the XML that was actually written. Add a check here with each new feature
// that changes the export (docs/RELEASING.md §4).
import { parseERN } from '../../src/core/ern/parse.js';
import { UUID_PATTERN } from '../../src/core/ern/serialize.js';
import { expandRoute } from '../../src/core/blocks.js';
import { unionDays, tripDays, isoDate, cancelledDays } from '../../src/core/calendars.js';
import { destSegments } from '../../src/core/destinations.js';
import { tripVariants } from '../../src/core/netex/journeys.js';
import { uuid5 } from '../../src/core/uuid5.js';
import { haversineM } from '../../src/routing/geometry.js';
import { hubState } from '../../src/core/interchanges/hub.js';
import { addDays } from '../../src/core/calendars.js';
import { ernModeNeTEx, NETEX_PROFILE } from '../../src/core/netex/xml.js';
import { findRole, exportOrgId, netexOrgId } from '../../src/core/orgs.js';
import { profileFor } from '../../src/routing/profiles.js';
import { upgradeTo116, ANTU_EXEMPT, scanLines } from '../../src/core/netex/external.js';
import { numberedName, CONTAINER_ORDER, MERGEABLE } from '../../src/core/netex/external-merge.js';
import { LIMITS, NESTED } from '../../src/core/netex/org-merge.js';
import { children, findFrames, normalise } from '../../src/core/netex/xml-slice.js';

/** @param {string} s */
const unesc = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
/** @param {string} block @param {string} tag */
const val = (block, tag) => { const m = new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(block); return m ? unesc(m[1]) : undefined; };
/** @param {string} block @param {string} tag */
const refOf = (block, tag) => new RegExp(`<${tag} ref="([^"]+)"`).exec(block)?.[1];
/** The submode value inside a TransportSubmode (whatever mode's element it sits in), or undefined. @param {string} block */
const submodeOf = (block) => /<TransportSubmode>\s*<\w+>([^<]*)<\//.exec(block)?.[1];
/** @param {string} xml @param {string} tag */
const blocks = (xml, tag) => [...xml.matchAll(new RegExp(`<${tag} [^>]*?id="([^"]+)"[^>]*>([\\s\\S]*?)</${tag}>`, 'g'))].map((m) => ({ id: m[1], body: m[2] }));

/**
 * What is wrong with the XML as a text, or null: a tag that is not closed or closed in the wrong order, a text that is cut off, a
 * character XML cannot hold (the control characters), a bare &. Not a schema check, only that it is XML at all.
 * @param {string} xml
 */
export function xmlProblem(xml) {
  const bad = /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.exec(xml);
  if (bad) return `a control character (code ${bad[0].charCodeAt(0)}) that XML cannot hold, near "${xml.slice(Math.max(0, bad.index - 25), bad.index).replace(/\s+/g, ' ')}"`;
  /** @type {string[]} */
  const open = [];
  const tag = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<(\/?)([A-Za-z_][\w:.-]*)((?:[^<>"']|"[^"]*"|'[^']*')*?)(\/?)>/g;
  let last = 0, m;
  while ((m = tag.exec(xml))) {
    const between = xml.slice(last, m.index);
    if (/<|&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/.test(between)) return `a stray "<" or "&" in the text before position ${m.index}`;
    last = tag.lastIndex;
    if (m[2] === undefined) continue; // a comment, declaration or CDATA
    if (m[1]) { const top = open.pop(); if (top !== m[2]) return `</${m[2]}> where ${top ? `</${top}>` : 'nothing'} was expected (position ${m.index})`; }
    else if (!m[4]) open.push(m[2]);
  }
  if (/<|&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/.test(xml.slice(last))) return 'the file ends inside a tag or text';
  return open.length ? `<${open[open.length - 1]}> is never closed` : null;
}
/** What the export leaves out of a text (src/core/netex/xml.js xe). */
const NOT_XML = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g;
/** A time of day as xs:time wants it (hours 00–23). @param {string} t */
const legalTime = (t) => /^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(t);

/** Minutes from day 0. @param {string | undefined} time HH:MM:SS @param {string | undefined} off */
const xmlMins = (time, off) => (time === undefined ? null : Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) + 1440 * Number(off || 0));
/** @param {any} cell */
const cellMins = (cell) => (cell ? (cell.dayOffset || 0) * 1440 + Number(cell.time.slice(0, 2)) * 60 + Number(cell.time.slice(2, 4)) : null);
/** 14:05+1 @param {number | null} m */
export const fmt = (m) => (m == null ? '—' : `${String(Math.floor((m % 1440) / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}${m >= 1440 ? `+${Math.floor(m / 1440)}` : ''}`);

/**
 * What the XML says, per file and across files.
 * @param {Map<string, string>} files name → XML
 * @param {Set<string>} [skip] files of an external dataset (backlog 163): the trip-level facts (journeys, days, interchanges, links) leave them out
 */
export function readExport(files, skip = new Set()) {
  const all = [...files.values()].join('\n');
  const mine = skip.size ? [...files].filter(([n]) => !skip.has(n)).map(([, x]) => x).join('\n') : all;
  /** @type {Map<string, string>} id → element */
  const ids = new Map();
  /** @type {string[]} a repeat within one file (the Codespaces, for one, are in every file) */
  const duplicates = [];
  for (const [name, xml] of files) {
    /** @type {Set<string>} */
    const seen = new Set();
    for (const m of xml.matchAll(/<([A-Za-z]+)\s[^>]*?\bid="([^"]+)"/g)) {
      if (seen.has(`${m[1]} ${m[2]}`)) duplicates.push(`${m[1]} ${m[2]} (${name})`);
      seen.add(`${m[1]} ${m[2]}`);
      ids.set(m[2], m[1]);
    }
  }
  const refs = [...all.matchAll(/\bref="([^"]+)"/g)].map((m) => m[1]);
  /** What is wrong with the XML itself, per file (not well-formed, containers with nothing in them, a Line without a name) @type {string[]} */
  const xmlErrors = [];
  for (const [name, xml] of files) {
    const bad = xmlProblem(xml);
    if (bad) { xmlErrors.push(`${name}: not well-formed XML — ${bad}`); continue; }
    // NeTEx's containers (a lower-case name: passingTimes, pointsInSequence…) with nothing in them are not valid
    for (const m of new Set([...xml.matchAll(/<([a-z][A-Za-z]*)>\s*<\/\1>/g)].map((x) => x[1]))) xmlErrors.push(`${name}: <${m}> has nothing in it`);
    // a Line has a name (the others are optional in NeTEx, and another operator's dataset need not give them)
    if (!skip.has(name)) for (const b of blocks(xml, 'Line')) if (!val(b.body, 'Name')?.trim()) xmlErrors.push(`${name}: Line ${b.id} has no Name`);
  }
  /** @type {Map<string, string>} ScheduledStopPoint → Quay */
  const quayOf = new Map();
  for (const { body } of blocks(all, 'PassengerStopAssignment')) quayOf.set(/** @type {string} */ (refOf(body, 'ScheduledStopPointRef')), /** @type {string} */ (refOf(body, 'QuayRef')));
  /** @type {Map<string, string[]>} JourneyPattern → its StopPointInJourneyPattern IDs in order */
  const jpPoints = new Map();
  /** @type {Map<string, string>} StopPointInJourneyPattern → ScheduledStopPoint */
  const spOf = new Map();
  /** StopPointInJourneyPatterns where nobody may get off, or on (ForAlighting / ForBoarding false) @type {Set<string>} */
  const noAlight = new Set(), noBoard = new Set();
  /** StopPointInJourneyPatterns that are request stops, or hold a booking; and the destination (its FrontText) that starts at one @type {Set<string>} */
  const requestAt = new Set(), bookingAt = new Set();
  /** @type {Map<string, string>} */
  const ddAt = new Map();
  /** @type {Map<string, string>} DestinationDisplay → FrontText */
  const ddText = new Map(blocks(all, 'DestinationDisplay').map(({ id, body }) => [id, val(body, 'FrontText') ?? '']));
  for (const { id, body } of blocks(all, 'JourneyPattern')) {
    const pts = blocks(body, 'StopPointInJourneyPattern');
    jpPoints.set(id, pts.map((p) => p.id));
    for (const p of pts) {
      spOf.set(p.id, /** @type {string} */ (refOf(p.body, 'ScheduledStopPointRef')));
      if (val(p.body, 'ForAlighting') === 'false') noAlight.add(p.id);
      if (val(p.body, 'ForBoarding') === 'false') noBoard.add(p.id);
      if (val(p.body, 'RequestStop') === 'true') requestAt.add(p.id);
      if (/<BookingArrangements>/.test(p.body)) bookingAt.add(p.id);
      const dd = refOf(p.body, 'DestinationDisplayRef');
      if (dd) ddAt.set(p.id, ddText.get(dd) ?? `(${dd} is not a DestinationDisplay)`);
    }
  }
  /** @type {Map<string, string>} Notice → text */
  const noticeText = new Map(blocks(all, 'Notice').map(({ id, body }) => [id, val(body, 'Text') ?? '']));
  /** @type {Map<string, string[]>} noticed object → notice texts */
  const notesOn = new Map();
  for (const { body } of blocks(all, 'NoticeAssignment')) {
    const obj = /** @type {string} */ (refOf(body, 'NoticedObjectRef'));
    notesOn.set(obj, [...(notesOn.get(obj) ?? []), noticeText.get(/** @type {string} */ (refOf(body, 'NoticeRef'))) ?? '?']);
  }
  /** Each line file's Line: its mode and submode. @type {Map<string, { mode: string, sub: string }>} */
  const lineOf = new Map();
  for (const [file, xml] of files) {
    if (skip.has(file)) continue;
    const line = blocks(xml, 'Line')[0];
    if (line) lineOf.set(file, { mode: val(line.body, 'TransportMode') ?? '', sub: submodeOf(line.body) ?? '' });
  }
  /** @type {string[]} a time that is not a time of day (24:10, 08:60) */
  const badTimes = [];
  /** @type {Map<string, { file: string, jp: string, mode: string, submode: string, operator: string, priv: string, booked: boolean, pts: { id: string, sp: string, arr: number | null, dep: number | null, seconds: boolean }[] }>} */
  const sjs = new Map();
  for (const [file, xml] of files) for (const { id, body } of skip.has(file) ? [] : blocks(xml, 'ServiceJourney')) {
    const pts = blocks(body, 'TimetabledPassingTime').map((p) => {
      const at = val(p.body, 'ArrivalTime'), dt = val(p.body, 'DepartureTime');
      for (const [tag, v] of /** @type {const} */ ([['ArrivalTime', at], ['DepartureTime', dt]])) if (v !== undefined && !legalTime(v)) badTimes.push(`${p.id}: ${tag} ${v} is not a time (hours 00–23, minutes and seconds 00–59)`);
      return { id: p.id, sp: /** @type {string} */ (refOf(p.body, 'StopPointInJourneyPatternRef')), arr: xmlMins(at, val(p.body, 'ArrivalDayOffset')), dep: xmlMins(dt, val(p.body, 'DepartureDayOffset')), seconds: [at, dt].some((x) => x && !x.endsWith(':00')) };
    });
    // the trip's own mode, submode and operator (a table set's own; none when it has the line's)
    const own = body.replace(/<passingTimes>[\s\S]*<\/passingTimes>/, '');
    sjs.set(id, { file, jp: /** @type {string} */ (refOf(body, 'JourneyPatternRef')), mode: val(own, 'TransportMode') ?? '', submode: submodeOf(own) ?? '', operator: refOf(own, 'OperatorRef') ?? '', priv: val(own, 'PrivateCode') ?? '', booked: /<FlexibleServiceProperties[ >]/.test(own), pts });
  }
  /** @type {Map<string, string[]>} ServiceJourney → its days (YYYY-MM-DD) */
  const daysOf = new Map();
  /** @type {Map<string, string[]>} ServiceJourney → the days it is cancelled (ServiceAlteration cancellation) */
  const cancelledOf = new Map();
  /** @type {string[]} */
  const dsjDuplicates = [];
  for (const { body } of blocks(mine, 'DatedServiceJourney')) {
    const sj = /** @type {string} */ (refOf(body, 'ServiceJourneyRef')), day = (refOf(body, 'OperatingDayRef') ?? '').split(':').pop() ?? '';
    const list = daysOf.get(sj) ?? [];
    if (list.includes(day)) dsjDuplicates.push(`${sj} ${day}`);
    list.push(day); daysOf.set(sj, list);
    if (val(body, 'ServiceAlteration') === 'cancellation') cancelledOf.set(sj, [...(cancelledOf.get(sj) ?? []), day]);
  }
  // Routed links (2.6): each ServiceLink's length, ends and shape; each JourneyPattern's links in order
  const links = blocks(mine, 'ServiceLink').map(({ id, body }) => {
    const nums = (/<gml:posList[^>]*>([^<]*)<\/gml:posList>/.exec(body)?.[1] ?? '').trim().split(/\s+/).filter(Boolean).map(Number);
    /** @type {[number, number][]} [lon, lat] */
    const pts = [];
    for (let i = 0; i + 1 < nums.length; i += 2) pts.push([nums[i + 1], nums[i]]);
    return { id, distance: Number(val(body, 'Distance')), from: refOf(body, 'FromPointRef'), to: refOf(body, 'ToPointRef'), pts };
  });
  /** @type {Map<string, string[]>} JourneyPattern → its ServiceLinks in order */
  const jpLinks = new Map();
  for (const { id, body } of blocks(mine, 'JourneyPattern')) {
    const refs = blocks(body, 'ServiceLinkInJourneyPattern').map((l) => /** @type {string} */ (refOf(l.body, 'ServiceLinkRef')));
    if (refs.length) jpLinks.set(id, refs);
  }
  const interchanges = blocks(mine, 'ServiceJourneyInterchange').map(({ id, body }) => ({ id, from: refOf(body, 'FromJourneyRef'), to: refOf(body, 'ToJourneyRef'), fromPt: refOf(body, 'FromPointRef'), toPt: refOf(body, 'ToPointRef'),
    fromVisit: Number(val(body, 'FromVisitNumber') ?? 1), toVisit: Number(val(body, 'ToVisitNumber') ?? 1),
    guaranteed: val(body, 'Guaranteed') === 'true', staySeated: val(body, 'StaySeated') === 'true', maxWait: /^PT(\d+)M$/.exec(val(body, 'MaximumWaitTime') ?? '')?.[1] ?? null }));
  return { ids, duplicates, refs, quayOf, jpPoints, spOf, noAlight, noBoard, requestAt, bookingAt, ddAt, notesOn, sjs, lineOf, daysOf, cancelledOf, dsjDuplicates, interchanges, links, jpLinks, xmlErrors, badTimes };
}

/**
 * The trips the project should export, as the export defines them.
 * @param {{ codespace: string, routes: { code: string, text: string }[], calendars: any[], orgs?: import('../../src/core/orgs.js').Company[], orgMode?: 'codespace' | 'nog' }} project
 *   orgs, orgMode: the project's organisations and how they are written; without them a table set's own operator is only checked
 *   to be an operator of the export
 */
export function expectedTrips({ codespace: cs, routes, calendars, orgs, orgMode = 'codespace' }) {
  /** @type {Map<string, { route: string, label: string, own: { mode: string, submode: string, operator: string }, calls: { stopId: string, arr: number | null, dep: number | null, notes: string[], board: boolean, alight: boolean, req: boolean, dd: string | null, booked: boolean }[], note: string, tripNo: string, booked: boolean, cancelled: string[], days: string[] }>} */
  const trips = new Map();
  /** How an operator is written, as the export defines it (collect.js orgFor). @param {string} orgId */
  const operatorId = (orgId) => {
    const hit = orgs && findRole(orgs, orgId);
    return hit && hit.role === 'operator' ? exportOrgId(hit.entry, 'operator', orgMode, cs) : netexOrgId(orgId, 'Operator', cs);
  };
  let interchanges = 0;
  /** The interchanges with what kind they are, by the journeys they join @type {{ from: string, to: string, fromVisit?: number, toVisit?: number, guaranteed: boolean, staySeated: boolean, maxWait: string | null }[]} */
  const ixs = [];
  /** Each line's written variants by trip uid, for the Knutepunkt links. @type {Map<string, Map<string, { id: string, label: string, calls: { ri: number, stopId: string }[], days: Set<string> }[]>>} */
  const byUid = new Map();
  /** @type {{ code: string, rs: any }[]} */
  const parsed = [];
  for (const { code, text } of routes) {
    const rs = expandRoute(parseERN(text));
    if (rs.exported === false) continue; // Eksporteres off (#EKS;0): not in the export, so nothing to expect
    parsed.push({ code, rs });
    const uids = new Map();
    byUid.set(code, uids);
    const fromErn = ernModeNeTEx(rs.transportMode) /* no mode: no guess, as genLineXml (167) */;
    const lineMode = rs.mode || fromErn.mode, lineSub = rs.mode ? rs.submode : fromErn.sub;
    const lineOperator = (rs.sek ?? []).find((/** @type {any} */ s) => s.isOperator)?.orgId;
    (rs.tableSets ?? []).forEach((/** @type {any} */ set, /** @type {number} */ di) => {
      // What a trip of this set carries of its own: the line's mode with its own submode, and its own operator ('*': some
      // operator, when the project's organisations are not known); nothing when it has the line's
      const ownSub = set.submode && set.submode !== lineSub ? set.submode : '';
      let ownOperator = '';
      if (set.operator && orgs) { if (operatorId(set.operator) !== (lineOperator ? operatorId(lineOperator) : '')) ownOperator = operatorId(set.operator); }
      else if (set.operator && set.operator !== lineOperator) ownOperator = '*';
      const own = { mode: ownSub ? lineMode : '', submode: ownSub, operator: ownOperator };
      for (const per of (rs.periods ?? []).filter((/** @type {any} */ p) => p.setId === set.id)) {
        const grid = rs.grids[`${per.id}:${set.id}`] ?? { stops: [], cols: [] };
        const periodDays = unionDays(calendars.filter((c) => per.calendarIds.includes(c.id)));
        /** @param {any} col @param {number} ci */
        const baseId = (col, ci) => (col?.uid && UUID_PATTERN.test(col.uid) ? `${cs}:ServiceJourney:${col.uid}` : `${cs}:ServiceJourney:${code}-${di}-${per.id}-${ci}`);
        /** @param {string} base @param {any} v */
        const variantId = (base, v) => (v.main ? base : `${cs}:ServiceJourney:${uuid5(`${base}|calls:${v.calls.map((/** @type {any} */ c) => (c.parts ? `${c.ri}m${c.arrRi}` : c.ri)).join(',')}`)}`);
        const daysOfCol = (/** @type {any} */ col) => tripDays(periodDays, col);
        grid.cols.forEach((/** @type {any} */ col, /** @type {number} */ ci) => {
          for (const v of tripVariants(grid, col, daysOfCol(col))) {
            if (v.calls.length < 2 || !v.days.length) continue;
            const id = variantId(baseId(col, ci), v);
            // Where a destination starts: the first call's, and a change further on (not the last stop)
            const segs = destSegments(grid, col).filter((s) => s.state === 'ok');
            const destAt = (/** @type {number} */ row) => segs.filter((s) => s.row <= row).pop()?.dest ?? null;
            const calls = v.calls.map((/** @type {any} */ c, /** @type {number} */ i) => {
              const last = i === v.calls.length - 1;
              const both = [c.arrCell, c.depCell];
              // a destination (even the same text again) that starts between the call before and this one
              const dr = (/** @type {any} */ x) => x.destRi ?? x.ri; // a call that keeps one of two merged times stands on the row its destination was moved to
              const dest = i === 0 ? destAt(dr(c)) : !last && segs.some((g) => g.row > dr(v.calls[i - 1]) && g.row <= dr(c)) ? destAt(dr(c)) : null;
              return { stopId: c.stopId, arr: cellMins(last ? (c.arrCell ?? c.depCell) : i === 0 ? null : c.arrCell), dep: last ? null : cellMins(c.depCell),
                notes: [...new Set(both.map((x) => x?.note?.trim().replace(NOT_XML, '')).filter(Boolean))],
                // Nobody gets off at the first stop nor on at the last; an "a" (alighting only) or "p" (boarding only) on either time of the stop counts
                board: !last && (i === 0 || !both.some((x) => x?.suffix === 'a')), alight: i > 0 && (last || !both.some((x) => x?.suffix === 'p')), // an a on the first stop and a p on the last say nothing (review 39)
                req: both.some((x) => !!x?.req), dd: dest ? dest.text : null, booked: !!both.find((x) => x?.booking)?.booking };
            });
            const label = `${rs.publicCode || code} ${set.name ?? ''} ${col.dayCode} ${fmt(calls[0].dep)}${col.parentCi != null ? ' (interval)' : ''}`;
            const cancelled = cancelledDays(col);
            trips.set(id, { route: code, label, own, calls, note: col.note?.trim().replace(NOT_XML, '') ?? '', tripNo: (col.tripNo ?? '').replace(NOT_XML, ''), booked: !!(col.booking ?? rs.booking), cancelled: v.days.filter((d) => cancelled.has(d)).map(isoDate), days: v.days.map(isoDate) });
            if (col.uid) uids.set(col.uid, [...(uids.get(col.uid) ?? []), { id, label, calls: v.calls.map((/** @type {any} */ c) => ({ ri: c.ri, stopId: c.stopId })), days: new Set(v.days) }]);
            // Interchanges, on the same conditions as the export (line.js)
            for (let ri = 0; ri < grid.stops.length; ri++) {
              const cell = col.cells[ri];
              const here = (/** @type {any[]} */ calls, /** @type {number} */ row) => calls.findIndex((c) => c.ri === row || c.arrRi === row || c.parts?.some((/** @type {any} */ p) => p.ri === row || p.arrRi === row));
              const k = cell?.interchange ? here(v.calls, ri) : -1;
              if (!cell?.interchange || k < 0) continue;
              const { targetC, targetR } = cell.interchange;
              const tgt = grid.cols[targetC]?.cells?.[targetR];
              if (!tgt?.time || tgt.time === '|' || grid.stops[ri]?.stopId == null || grid.stops[targetR]?.stopId == null) continue;
              const tv = tripVariants(grid, grid.cols[targetC], daysOfCol(grid.cols[targetC]));
              // Each journey of the target trip that calls at the target row AND runs the day of the connection (review 28): the day the feeder
              // arrives, or the next when the target leaves earlier in the day than the feeder arrives (a target that began the day before: a day back)
              const clock = (/** @type {any} */ cell) => (cell?.time && cell.time !== '|' ? (cell.dayOffset || 0) * 1440 + Number(cell.time.slice(0, 2)) * 60 + Number(cell.time.slice(2, 4)) : null);
              const arr = clock(v.calls[k].arrCell) ?? clock(v.calls[k].depCell);
              const visit = (/** @type {any[]} */ calls, /** @type {number} */ i) => calls.slice(0, i + 1).filter((c) => c.stopId === calls[i].stopId).length;
              for (const tgtVariant of tv) {
                const tk = here(tgtVariant.calls, targetR);
                if (tk < 0) continue;
                const dep = clock(tgtVariant.calls[tk].depCell) ?? clock(tgtVariant.calls[tk].arrCell);
                const shift = arr != null && dep != null ? Math.ceil((arr - dep) / 1440) : 0;
                const there = new Set(tgtVariant.days);
                if (!v.days.some((/** @type {string} */ d) => there.has(addDays(d, shift)))) continue;
                interchanges++;
                ixs.push({ from: id, to: variantId(baseId(grid.cols[targetC], targetC), tgtVariant), fromVisit: visit(v.calls, k), toVisit: visit(tgtVariant.calls, tk), guaranteed: cell.interchange.type === 'guaranteed', staySeated: cell.interchange.type === 'stayseated',
                  maxWait: cell.interchange.type === 'guaranteed' && cell.interchange.maxWait != null ? String(cell.interchange.maxWait) : null });
              }
            }
          }
        });
      }
    });
  }
  return { trips, interchanges, ixs, hubs: hubInterchanges(parsed, byUid) };
}

/**
 * The Knutepunkt interchanges the export should write (2.6), worked out as the spec says, not with the export's code:
 * for each approved link on a hub row whose stop is unchanged, every variant of our trip that calls at the row with
 * every variant of the feeder's trip that calls at the link's stop, when they run on a common or neighbouring day.
 * @param {{ code: string, rs: any }[]} parsed @param {Map<string, Map<string, { id: string, label: string, calls: { ri: number, stopId: string }[], days: Set<string> }[]>>} byUid
 * @returns {{ from: string, to: string, label: string }[]}
 */
function hubInterchanges(parsed, byUid) {
  const near = (/** @type {Set<string>} */ a, /** @type {Set<string>} */ b) => [...a].some((d) => b.has(d) || b.has(addDays(d, -1)) || b.has(addDays(d, 1)));
  /** @type {{ from: string, to: string, label: string }[]} */
  const out = [];
  for (const { code, rs } of parsed) {
    for (const grid of Object.values(rs.grids ?? {})) {
      /** @type {any} */ const g = grid;
      g.stops.forEach((/** @type {any} */ stop, /** @type {number} */ ri) => {
        if (hubState(g, ri) !== 'ok') return;
        for (const col of g.cols) {
          const link = col.cells[ri]?.hubLink;
          if (!link?.line || !col.uid) continue;
          const tos = (byUid.get(code)?.get(col.uid) ?? []).filter((v) => v.calls.some((c) => c.ri === ri));
          const froms = (byUid.get(link.line)?.get(link.trip ?? '') ?? []).filter((v) => v.calls.some((c) => c.stopId === link.stopId));
          for (const to of tos) for (const from of froms) if (near(to.days, from.days)) out.push({ from: from.id, to: to.id, label: `${to.label} waits for ${from.label} at ${stop.stopId}` });
        }
      });
    }
  }
  return out;
}

/**
 * Every check. Errors are what is wrong in the export; warnings are worth a look.
 * @param {{ files: Map<string, string>, project?: { codespace: string, routes: { code: string, text: string }[], calendars: any[], exportFares?: boolean, links?: Map<string, any>, orgs?: import('../../src/core/orgs.js').Company[], orgMode?: 'codespace' | 'nog', fares?: { categories: any[], products: any[] }, external?: { name: string, exported: boolean, files: Map<string, string>, merge?: Record<string, Record<string, string>> }[] } }} input
 *   external (backlog 163): the project's external datasets, `{ name, exported, files: Map<file name, text>, merge? }[]`; only exported ones are checked. `merge`: the picks per organisation id (data/external-datasets.json, part 2). fares: data/fares.json; with it, every product the project exports must be in _fares.xml. links: the project's links files (data/links/<code>.json) by line code; orgs, orgMode: the project's organisations and how the
 *   export writes them (data/orgs.json, the project's setting)
 */
export function probeExport({ files, project }) {
  /** @type {string[]} */ const errors = [];
  /** @type {string[]} */ const warnings = [];
  const names = [...files.keys()];
  // External datasets (backlog 163): everything about them runs only when the project has an exported one (spec §0, §7)
  const datasets = (project?.external ?? []).filter((d) => d.exported);
  const ext = datasets.length ? locateExternal(files, datasets) : null;
  const x = readExport(files, ext?.lineFiles ?? new Set());
  const cs = project?.codespace ?? names.find((n) => n.startsWith('_') && n !== '_fares.xml')?.slice(1).split('-')[0] ?? '';
  const own = new RegExp(`^${cs}:`, 'i');

  // ── The XML on its own ──
  if (!names.some((n) => /^_.*-shared\.xml$/.test(n))) errors.push('no shared file (_CS-shared.xml)');
  errors.push(...x.xmlErrors, ...x.badTimes);
  for (const d of x.duplicates) errors.push(`duplicate id: ${d}`);
  const unresolved = [...new Set(x.refs.filter((r) => own.test(r) && !x.ids.has(r)))];
  for (const r of unresolved) errors.push(`reference to nothing: ${r}`);
  for (const d of x.dsjDuplicates) errors.push(`a trip twice on one day: ${d}`);
  // The XSD's keyrefs match ref + version within one PublicationDelivery: a versioned reference must point into its own file
  for (const [name, xml] of files) {
    const declared = /<PublicationDelivery\b[^>]*\sversion="([^"]*)"/.exec(xml)?.[1];
    if (declared !== undefined && declared !== NETEX_PROFILE) errors.push(`${name}: declares ${declared}, Nepos writes ${NETEX_PROFILE} (export again)`);
    const here = new Set([...xml.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
    for (const m of xml.matchAll(/<(\w+Ref) ref="([^"]+)" version="[^"]*"/g)) {
      if (own.test(m[2]) && !here.has(m[2]) && x.ids.has(m[2])) errors.push(`${name}: ${m[1]} ${m[2]} has a version but is in another file (the XSD keyref fails)`);
    }
  }
  let maxOffset = 0, afterMidnight = 0, passingTimes = 0;
  for (const [id, sj] of x.sjs) {
    const pts = x.jpPoints.get(sj.jp) ?? [];
    passingTimes += sj.pts.length;
    if (sj.pts.length < 2) errors.push(`${id}: fewer than two passing times`);
    if (sj.pts.length !== pts.length || sj.pts.some((p, i) => p.sp !== pts[i])) errors.push(`${id}: passing times do not follow its JourneyPattern's stop points`);
    if (sj.pts[0]?.arr != null) errors.push(`${id}: the first call has an arrival`);
    if (sj.pts[0]?.dep == null) errors.push(`${id}: the first call has no departure`);
    const last = sj.pts[sj.pts.length - 1];
    if (last && (last.arr == null || last.dep != null)) errors.push(`${id}: the last call should only arrive`);
    if (sj.pts.some((p) => p.seconds)) warnings.push(`${id}: times with seconds`);
    let prev = -1;
    sj.pts.forEach((p, i) => {
      for (const m of [p.arr, p.dep]) {
        if (m == null) continue;
        if (m < prev) errors.push(`${id}: time goes backwards at call ${i + 1} (${fmt(m)} after ${fmt(prev)})`);
        prev = Math.max(prev, m);
        maxOffset = Math.max(maxOffset, Math.floor(m / 1440));
      }
    });
    if ((sj.pts[0]?.dep ?? 0) >= 1440) afterMidnight++;
    if (!x.daysOf.get(id)?.length) errors.push(`${id}: runs on no day (no DatedServiceJourney)`);
    // A trip's own mode, submode and operator (a table set's own): the mode is its line's, the submode routes as the line
    // does, the operator is an Operator of the export
    const line = x.lineOf.get(sj.file);
    if (sj.submode && !sj.mode) errors.push(`${id}: a TransportSubmode without a TransportMode`);
    if (sj.mode && line && sj.mode !== line.mode) errors.push(`${id}: TransportMode ${sj.mode} is not its line's (${line.mode})`);
    if (sj.submode && line && sj.mode === line.mode && profileFor(line.mode, sj.submode) !== profileFor(line.mode, line.sub)) errors.push(`${id}: submode ${sj.submode} routes differently from its line's (${line.sub})`);
    if (sj.operator && own.test(sj.operator) && x.ids.get(sj.operator) !== 'Operator') errors.push(`${id}: OperatorRef ${sj.operator} is not an Operator in the export (${x.ids.get(sj.operator) ?? 'nothing'})`);
  }
  for (const ix of x.interchanges) {
    for (const [sj, pt, visit, side] of /** @type {const} */ ([[ix.from, ix.fromPt, ix.fromVisit, 'from'], [ix.to, ix.toPt, ix.toVisit, 'to']])) {
      const j = sj ? x.sjs.get(sj) : undefined;
      if (!j) { errors.push(`${ix.id}: its ${side} journey is not in the export`); continue; }
      // the visit the interchange means (VisitNumber, default 1): the feeder must let people off there, ours on (as Antu checks)
      const call = j.pts.filter((p) => x.spOf.get(p.sp) === pt)[visit - 1];
      if (!call) { errors.push(`${ix.id}: the ${side} journey does not call at ${pt}${visit > 1 ? ` a ${visit}. time` : ''}`); continue; }
      if (side === 'from' && x.noAlight.has(call.sp)) errors.push(`${ix.id}: passengers cannot get off the feeder at ${pt} (visit ${visit})`);
      if (side === 'to' && x.noBoard.has(call.sp)) errors.push(`${ix.id}: passengers cannot get on our journey at ${pt} (visit ${visit})`);
    }
  }

  // ── Against the project ──
  let expected = 0;
  if (project) {
    const exp = expectedTrips(project);
    expected = exp.trips.size;
    for (const [id, t] of exp.trips) {
      const sj = x.sjs.get(id);
      if (!sj) { errors.push(`${t.label}: missing from the export (${id})`); continue; }
      if (sj.pts.length !== t.calls.length) { errors.push(`${t.label}: ${sj.pts.length} calls in the export, ${t.calls.length} in the timetable`); continue; }
      t.calls.forEach((c, i) => {
        const p = sj.pts[i];
        const quay = x.quayOf.get(x.spOf.get(p.sp) ?? '');
        if (quay !== c.stopId) errors.push(`${t.label}, call ${i + 1}: stop ${quay} in the export, ${c.stopId} in the timetable`);
        if (p.arr !== c.arr) errors.push(`${t.label}, call ${i + 1}: arrives ${fmt(p.arr)} in the export, ${fmt(c.arr)} in the timetable`);
        if (p.dep !== c.dep) errors.push(`${t.label}, call ${i + 1}: departs ${fmt(p.dep)} in the export, ${fmt(c.dep)} in the timetable`);
        const notes = (x.notesOn.get(p.id) ?? []).slice().sort().join(' | '), want = c.notes.slice().sort().join(' | ');
        if (notes !== want) errors.push(`${t.label}, call ${i + 1}: notes "${notes}" in the export, "${want}" in the timetable`);
        // Who may get on and off, request stops, where a destination starts, a booking on the stop (the pattern point this call has)
        if (x.noBoard.has(p.sp) === c.board) errors.push(`${t.label}, call ${i + 1}: boarding ${c.board ? 'allowed in the timetable, ForBoarding false in the export' : 'not allowed in the timetable, nothing in the export'}`);
        if (x.noAlight.has(p.sp) === c.alight) errors.push(`${t.label}, call ${i + 1}: alighting ${c.alight ? 'allowed in the timetable, ForAlighting false in the export' : 'not allowed in the timetable, nothing in the export'}`);
        if (x.requestAt.has(p.sp) !== c.req) errors.push(`${t.label}, call ${i + 1}: request stop ${c.req ? 'in the timetable, not in the export' : 'in the export, not in the timetable'}`);
        const dd = x.ddAt.get(p.sp) ?? null;
        if (dd !== c.dd) errors.push(`${t.label}, call ${i + 1}: destination ${dd === null ? 'none' : `"${dd}"`} in the export, ${c.dd === null ? 'none' : `"${c.dd}"`} in the timetable`);
        if (x.bookingAt.has(p.sp) !== c.booked) errors.push(`${t.label}, call ${i + 1}: booking ${c.booked ? 'in the timetable, not in the export' : 'in the export, not in the timetable'}`);
      });
      // The set's own mode and submode, and operator: exactly where the timetable says, and nowhere else
      if (sj.mode !== t.own.mode) errors.push(`${t.label}: TransportMode "${sj.mode}" in the export, "${t.own.mode}" in the timetable`);
      if (sj.submode !== t.own.submode) errors.push(`${t.label}: submode "${sj.submode}" in the export, "${t.own.submode}" in the timetable`);
      if (t.own.operator === '*' ? !sj.operator : sj.operator !== t.own.operator) errors.push(`${t.label}: operator "${sj.operator}" in the export, "${t.own.operator === '*' ? 'an operator of its own' : t.own.operator}" in the timetable`);
      if (sj.priv !== t.tripNo) errors.push(`${t.label}: trip number "${sj.priv}" in the export, "${t.tripNo}" in the timetable`);
      if (sj.booked !== t.booked) errors.push(`${t.label}: booking ${t.booked ? 'in the timetable, not in the export' : 'in the export, not in the timetable'}`);
      const cancelled = (x.cancelledOf.get(id) ?? []).slice().sort().join(), wantCancelled = t.cancelled.slice().sort().join();
      if (cancelled !== wantCancelled) errors.push(`${t.label}: cancelled days "${cancelled}" in the export, "${wantCancelled}" in the timetable`);
      const sjNotes = (x.notesOn.get(id) ?? []).join(' | ');
      if (sjNotes !== t.note) errors.push(`${t.label}: trip note "${sjNotes}" in the export, "${t.note}" in the timetable`);
      const days = (x.daysOf.get(id) ?? []).slice().sort();
      if (days.join() !== t.days.join()) {
        const extra = days.filter((d) => !t.days.includes(d)), missing = t.days.filter((d) => !days.includes(d));
        errors.push(`${t.label}: operating days differ — ${missing.length} missing (${missing.slice(0, 3).join(', ')}${missing.length > 3 ? ' …' : ''}), ${extra.length} extra (${extra.slice(0, 3).join(', ')}${extra.length > 3 ? ' …' : ''})`);
      }
    }
    for (const id of x.sjs.keys()) if (!exp.trips.has(id)) errors.push(`in the export but not in the timetable: ${id}`);
    // Knutepunkt (2.6): each approved link's interchange, From the feeder To our trip
    const written = new Set(x.interchanges.map((ix) => `${ix.from}|${ix.to}`));
    for (const h of exp.hubs) if (!written.has(`${h.from}|${h.to}`)) errors.push(`Knutepunkt: ${h.label} — no interchange in the export (${h.to} ← ${h.from})`);
    for (const e of exp.ixs) {
      const w = x.interchanges.find((ix) => ix.from === e.from && ix.to === e.to);
      if (!w) continue; // a missing one shows in the count below
      if (w.guaranteed !== e.guaranteed || w.staySeated !== e.staySeated) errors.push(`interchange ${w.id}: ${w.guaranteed ? 'guaranteed' : w.staySeated ? 'stay seated' : 'ordinary'} in the export, ${e.guaranteed ? 'guaranteed' : e.staySeated ? 'stay seated' : 'ordinary'} in the timetable`);
      if (e.fromVisit != null && (w.fromVisit !== e.fromVisit || w.toVisit !== e.toVisit)) errors.push(`interchange ${w.id}: visit ${w.fromVisit} → ${w.toVisit} in the export, ${e.fromVisit} → ${e.toVisit} in the timetable (a stop called at twice)`);
      if (w.maxWait !== e.maxWait) errors.push(`interchange ${w.id}: longest wait ${w.maxWait ?? 'none'} minutes in the export, ${e.maxWait ?? 'none'} in the timetable`);
    }
    const want = exp.interchanges + exp.hubs.length;
    if (want !== x.interchanges.length) errors.push(`${x.interchanges.length} interchanges in the export, ${exp.interchanges} in the timetables${exp.hubs.length ? ` and ${exp.hubs.length} from Knutepunkt` : ''}`);
  }

  if (ext) errors.push(...ext.errors, ...checkExternal(files, ext));

  // ── Routed links (2.6) ──
  const linkById = new Map(x.links.map((l) => [l.id, l]));
  for (const [jp, refs] of x.jpLinks) {
    const sps = (x.jpPoints.get(jp) ?? []).map((p) => x.spOf.get(p));
    const ok = refs.length === sps.length - 1 && refs.every((r, i) => linkById.get(r)?.from === sps[i] && linkById.get(r)?.to === sps[i + 1]);
    if (!ok) errors.push(`${jp}: its links do not follow its stops`);
  }
  if (project?.links && x.links.length) {
    /** @type {Map<string, any>} ServiceLink id → saved link */
    const saved = new Map();
    for (const [code, ll] of project.links) for (const [key, s] of Object.entries(ll.links ?? {})) saved.set(`${cs}:ServiceLink:${uuid5(`${code}|${key}`)}`, s);
    // A far stop is routed up to 300 m from the road and exported (spec §5): the end check allows that (final review I6)
    const END_M = 300;
    for (const l of x.links) {
      const s = saved.get(l.id);
      if (!s) { warnings.push(`${l.id}: not in the project's links files`); continue; }
      if (l.distance !== Math.round(s.distanceM)) errors.push(`${l.id}: Distance ${l.distance}, saved ${Math.round(s.distanceM)}`);
      // measured from where the link's own Quays were when it was routed
      for (const [side, pos, pt] of /** @type {const} */ ([['starts', s.from, l.pts[0]], ['ends', s.to, l.pts[l.pts.length - 1]]])) {
        if (!pos || !pt) continue;
        const m = haversineM(pt, pos);
        if (m > END_M) errors.push(`${l.id}: ${side} ${Math.round(m)} m from its stop`);
      }
    }
  }

  const stats = { external: ext?.stats ?? [], links: x.links.length, linkKm: x.links.reduce((n, l) => n + (l.distance || 0), 0) / 1000, files: names.length, journeys: x.sjs.size, expected, passingTimes, datedJourneys: [...x.daysOf.values()].reduce((n, d) => n + d.length, 0), maxDayOffset: maxOffset, startAfterMidnight: afterMidnight, interchanges: x.interchanges.length, references: x.refs.length };
  if (files.has('_fares.xml')) checkFares(files, project, errors);
  else if (project?.fares && exportableProducts(project).length) {
    const msg = `the project has fares to export (${exportableProducts(project).map((p) => `"${p.name}"`).join(', ')}) and the export has no _fares.xml`;
    if (project.exportFares) errors.push(msg); else warnings.push(`${msg} (Include fares was off?)`);
  }
  return { errors, warnings, stats };
}

/**
 * The fares file (_fares.xml): every price has an amount and a rider category, every stop pair's stop points are in the shared
 * file, every product has an access right; with the project, every product it exports is there.
 * @param {Map<string, string>} files @param {{ routes: { code: string, text: string }[], fares?: { categories: any[], products: any[] } } | undefined} project @param {string[]} errors
 */
function checkFares(files, project, errors) {
  const xml = /** @type {string} */ (files.get('_fares.xml'));
  const shared = [...files].find(([n]) => /^_.*-shared\.xml$/.test(n))?.[1] ?? '';
  const sharedIds = new Set([...shared.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
  for (const c of blocks(xml, 'Cell')) {
    const amount = val(c.body, 'Amount');
    if (amount === undefined || !(Number(amount) >= 0)) errors.push(`fares: ${c.id} has no valid price`);
    if (!refOf(c.body, 'UserProfileRef')) errors.push(`fares: ${c.id} has no rider category`);
  }
  for (const d of blocks(xml, 'DistanceMatrixElement')) {
    for (const tag of ['StartStopPointRef', 'EndStopPointRef']) {
      const r = refOf(d.body, tag);
      if (!r || !sharedIds.has(r)) errors.push(`fares: ${d.id} ${tag} ${r ?? '(missing)'} is not a stop point of the shared file`);
    }
  }
  for (const p of blocks(xml, 'PreassignedFareProduct')) if (!/<AccessRightInProduct /.test(p.body)) errors.push(`fares: ${p.id} has no AccessRightInProduct`);
  if (!project?.fares) return;
  for (const p of exportableProducts(project)) if (!xml.includes(`:PreassignedFareProduct:${p.id}"`)) errors.push(`fares: the product "${p.name}" is not in _fares.xml`);
}

/** The fare products the project exports: a stop-to-stop one used by an exported line with a price, a zone one with zones and a price. @param {{ routes: { code: string, text: string }[], fares?: { categories: any[], products: any[] } }} project @returns {any[]} */
function exportableProducts(project) {
  return (project.fares?.products ?? []).filter((/** @type {any} */ p) => {
    const stopToStop = p.basis === 'pointToPoint' && project.routes.some((r) => !/^#EKS;0/m.test(r.text) && r.text.includes(`#TAK;${p.id}`)) && Object.keys(p.prices ?? {}).length > 0;
    const zone = p.basis === 'zone' && (p.zones ?? []).length > 0 && (p.zoneSteps ?? []).some((/** @type {any} */ v) => v != null);
    return stopToStop || zone;
  });
}

/**
 * Where each exported dataset's line files are in the delivery: by name, or the `-2`, `-3` rename the export gives (the same
 * numbering as the export's lineFileNames), told apart by their content (the upgraded text of the zip's entry).
 * @param {Map<string, string>} files
 * @param {{ name: string, exported: boolean, files: Map<string, string>, merge?: Record<string, Record<string, string>> }[]} datasets
 */
function locateExternal(files, datasets) {
  /** @type {string[]} */
  const errors = [];
  /** @type {Set<string>} */
  const lineFiles = new Set();
  /** @type {Set<string>} */
  const claimed = new Set();
  /** @type {{ dataset: string, file: string, name: string }[]} */
  const located = [];
  const stats = datasets.map((d) => ({ name: d.name, lineFiles: 0, lines: 0, merged: 0 }));
  datasets.forEach((d, di) => {
    for (const [file, raw] of d.files) {
      if (file.startsWith('_')) continue;
      const want = upgradeTo116(raw.replace(/^\uFEFF/, ''));
      let found = '';
      for (let n = 1; n < 100; n++) {
        const cand = numberedName(file, n);
        if (!files.has(cand)) break;
        if (!claimed.has(cand) && files.get(cand) === want) { found = cand; break; }
      }
      if (!found) { errors.push(`${d.name}: its line file ${file} is not in the export as it is (upgraded to 1.16 if needed)`); continue; }
      claimed.add(found);
      lineFiles.add(found);
      located.push({ dataset: d.name, file, name: found });
      stats[di].lineFiles++;
      stats[di].lines += scanLines(want, found).length;
    }
  });
  return { errors, lineFiles, located, datasets, stats };
}

/** The items of a shared file: each child of a container of a frame, with its container and normalised text. @param {string} text */
function sharedItems(text) {
  /** @type {Map<string, { container: string, norm: string, range: [number, number] }[]>} */
  const byId = new Map();
  /** @type {Map<string, string>} frame id → normalised frame */
  const frames = new Map();
  for (const f of findFrames(text).frames) {
    const id = f.attrs.get('id');
    if (id) frames.set(id, normalise(text, f.start, f.end));
    const order = CONTAINER_ORDER[f.local];
    if (!order) continue;
    for (const k of children(text, f.innerStart, f.innerEnd)) {
      /** @type {[string, import('../../src/core/netex/xml-slice.js').XmlChild[]]} */
      const [container, items] = k.local === 'Network' && f.local === 'ServiceFrame' ? ['Network', [k]] : k.local === 'ServiceCalendar' ? ['ServiceCalendar', [k]] : order.includes(k.local) ? [k.local, children(text, k.innerStart, k.innerEnd)] : ['', []];
      for (const it of items) {
        const id = it.attrs.get('id');
        if (!id) continue;
        const list = byId.get(id) ?? [];
        list.push({ container, norm: normalise(text, it.start, it.end), range: [it.start, it.end] });
        byId.set(id, list);
      }
    }
  }
  return { byId, frames };
}

/**
 * A merged Authority or Operator (part 2): every field the dataset has is in the shared file's record at the dataset's value, or at
 * another value when the merge's pick for it is Nepos's, or at the value of another dataset that holds the organisation too (the datasets
 * are merged one after the other: the later one's pick can be the value that stays). Validity limits are left out of the merge. Nothing is
 * said about what Nepos's side had: the probe does not have it.
 * @param {{ name: string, merge?: Record<string, Record<string, string>> }} d @param {string} id
 * @param {string} text the dataset's file @param {import('../../src/core/netex/xml-slice.js').XmlChild} it its record
 * @param {string} shared the delivery's shared file @param {[number, number]} range the record there
 * @param {{ text: string, el: import('../../src/core/netex/xml-slice.js').XmlChild }[]} others the same record in the other datasets
 * @returns {string[]}
 */
function checkMerged(d, id, text, it, shared, range, others) {
  const merge = d.merge?.[id];
  if (!merge || typeof merge !== 'object') return [`${d.name}: ${id} differs from the dataset's in the shared file, and the dataset has no merge entry for it`];
  const root = children(shared, range[0], range[1])[0];
  if (!root) return [`${d.name}: ${id} is not in the shared file`];
  /** @type {string[]} */
  const errors = [];
  /** @param {string} t @param {import('../../src/core/netex/xml-slice.js').XmlChild[]} els */
  const norm = (t, els) => els.map((e) => normalise(t, e.start, e.end)).join('');
  /** @param {string} t @param {import('../../src/core/netex/xml-slice.js').XmlChild} el */
  const kidsOf = (t, el) => children(t, el.innerStart, el.innerEnd).filter((k) => k.attrs.size > 0 || t.slice(k.innerStart, k.innerEnd).trim());
  /** @typedef {{ text: string, el: import('../../src/core/netex/xml-slice.js').XmlChild }} Rec */
  /** @param {string} prefix @param {import('../../src/core/netex/xml-slice.js').XmlChild} gEl @param {import('../../src/core/netex/xml-slice.js').XmlChild | undefined} sEl @param {Rec[]} others */
  const walk = (prefix, gEl, sEl, others) => {
    const gk = kidsOf(text, gEl), sk = sEl ? kidsOf(shared, sEl) : [];
    const ok = others.map((o) => ({ text: o.text, kids: kidsOf(o.text, o.el) }));
    for (const name of new Set(gk.map((k) => k.local))) {
      if (!prefix && LIMITS.has(name)) continue;
      const field = `${prefix}${name}`;
      const g = gk.filter((k) => k.local === name), s = sk.filter((k) => k.local === name);
      const og = ok.map((o) => ({ text: o.text, els: o.kids.filter((k) => k.local === name) }));
      if (!prefix && NESTED.has(name) && g.length === 1 && s.length === 1) { walk(`${name} / `, g[0], s[0], og.filter((o) => o.els.length === 1).map((o) => ({ text: o.text, el: o.els[0] }))); continue; }
      if (!s.length) errors.push(`${d.name}: ${id} ${field} of the dataset is missing in the shared file's record`);
      else if (norm(text, g) !== norm(shared, s) && merge[field] !== 'nepos' && !og.some((o) => o.els.length && norm(o.text, o.els) === norm(shared, s))) errors.push(`${d.name}: ${id} ${field} differs from the dataset's in the shared file, and the merge does not pick Nepos's value`);
    }
  };
  walk('', it, root, others);
  return errors;
}

/**
 * The records of one id in the common files of some datasets (the same organisation, held by several).
 * @param {{ files: Map<string, string> }[]} datasets @param {string} local @param {string} id
 * @returns {{ text: string, el: import('../../src/core/netex/xml-slice.js').XmlChild }[]}
 */
function recordsIn(datasets, local, id) {
  /** @type {{ text: string, el: import('../../src/core/netex/xml-slice.js').XmlChild }[]} */
  const out = [];
  for (const d of datasets) {
    for (const [file, raw] of d.files) {
      if (!file.startsWith('_')) continue;
      const text = raw.replace(/^\uFEFF/, '');
      for (const f of findFrames(text).frames) {
        for (const k of children(text, f.innerStart, f.innerEnd)) {
          for (const el of children(text, k.innerStart, k.innerEnd)) if (el.local === local && el.attrs.get('id') === id) out.push({ text, el });
        }
      }
    }
  }
  return out;
}

/**
 * The checks of spec §7 on a delivery with external datasets.
 * @param {Map<string, string>} files @param {ReturnType<typeof locateExternal>} ext
 * @returns {string[]}
 */
function checkExternal(files, ext) {
  /** @type {string[]} */
  const errors = [];
  const sharedName = [...files.keys()].find((n) => /^_.*-shared\.xml$/.test(n));
  const shared = sharedName ? /** @type {string} */ (files.get(sharedName)) : '';
  const have = sharedItems(shared);
  ext.datasets.forEach((d, di) => {
    for (const [file, raw] of d.files) {
      if (!file.startsWith('_')) continue;
      if (files.has(file)) errors.push(`${d.name}: its shared file ${file} is in the export as a file (it should be merged into ${sharedName})`);
      const text = raw.replace(/^\uFEFF/, '');
      const fr = findFrames(text);
      for (const f of fr.frames) {
        const order = CONTAINER_ORDER[f.local];
        if (!order) {
          const id = f.attrs.get('id') ?? '';
          if (have.frames.get(id) !== normalise(text, f.start, f.end)) errors.push(`${d.name}: its ${f.local} ${id} is not in the shared file as it is`);
          else ext.stats[di].merged++;
          continue;
        }
        for (const k of children(text, f.innerStart, f.innerEnd)) {
          const isNet = f.local === 'ServiceFrame' && k.local === 'Network';
          const items = isNet || k.local === 'ServiceCalendar' ? [k] : order.includes(k.local) ? children(text, k.innerStart, k.innerEnd) : [];
          for (const it of items) {
            const id = it.attrs.get('id');
            if (!id) continue;
            ext.stats[di].merged++;
            const hits = have.byId.get(id) ?? [];
            if (hits.length !== 1) { errors.push(`${d.name}: ${id} is ${hits.length ? `${hits.length} times` : 'not'} in the shared file`); continue; }
            if (hits[0].norm !== normalise(text, it.start, it.end)) {
              // An Authority or Operator both Nepos and the dataset hold is merged (part 2): the record has what the dataset has
              if (MERGEABLE.has(it.local)) errors.push(...checkMerged(d, id, text, it, shared, hits[0].range, recordsIn(ext.datasets.filter((x) => x !== d), it.local, id)));
              else errors.push(`${d.name}: ${id} differs from the dataset's in the shared file`);
            }
            const want = isNet ? 'additionalNetworks' : k.local;
            if (!isNet && k.local === 'ServiceCalendar') continue;
            if (hits[0].container !== want && !(isNet && hits[0].container === 'additionalNetworks')) errors.push(`${d.name}: ${id} sits in ${hits[0].container}, should be in ${want}`);
          }
        }
      }
    }
  });
  // The containers of every frame in the merged shared file are in the XSD's order (review of 163)
  for (const f of findFrames(shared).frames) {
    const order = CONTAINER_ORDER[f.local];
    if (!order) continue;
    const names = children(shared, f.innerStart, f.innerEnd).map((c) => c.local);
    const idx = names.map((n) => order.indexOf(n));
    if (idx.some((v, i) => v < 0 || (i > 0 && v < idx[i - 1]))) errors.push(`${sharedName}: ${f.local} ${f.attrs.get('id') ?? ''} has its containers out of XSD order (${names.join(', ')})`);
  }
  // §3.1 between the files: an id in two files is an error unless Antu exempts the element, and a common file is one of them
  /** @type {Map<string, { file: string, el: string, line: boolean }[]>} */
  const seen = new Map();
  for (const [name, xml] of files) {
    const line = !name.startsWith('_');
    /** @type {Set<string>} */
    const here = new Set();
    for (const m of xml.matchAll(/<([A-Za-z]+)\s[^>]*?\bid="([^"]+)"/g)) {
      if (m[1] === 'Codespace' || here.has(m[2])) continue;
      here.add(m[2]);
      const list = seen.get(m[2]) ?? [];
      list.push({ file: name, el: m[1], line });
      seen.set(m[2], list);
    }
  }
  for (const [id, list] of seen) {
    if (list.length < 2 || ANTU_EXEMPT.has(list[0].el)) continue;
    if (list.some((o) => o.line)) errors.push(`${id} is in ${list.map((o) => o.file).join(' and ')} (an id may be in one file only)`);
  }
  // The merged shared file: a versioned reference has the version of what it points at; a stop point has one Quay
  const ver = new Map([...shared.matchAll(/<[A-Za-z]+\s[^>]*?\bid="([^"]+)"[^>]*?\bversion="([^"]*)"|<[A-Za-z]+\s[^>]*?\bversion="([^"]*)"[^>]*?\bid="([^"]+)"/g)].map((m) => [m[1] ?? m[4], m[2] ?? m[3]]));
  for (const m of shared.matchAll(/<(\w+Ref) ref="([^"]+)" version="([^"]*)"/g)) {
    const v = ver.get(m[2]);
    if (v !== undefined && m[3] !== 'any' && v !== m[3]) errors.push(`${sharedName}: ${m[1]} ${m[2]} is version ${m[3]}, the item is version ${v}`);
  }
  /** @type {Map<string, Set<string>>} */
  const quays = new Map();
  for (const { body } of blocks(shared, 'PassengerStopAssignment')) {
    const sp = refOf(body, 'ScheduledStopPointRef'), q = refOf(body, 'QuayRef');
    if (sp && q) quays.set(sp, (quays.get(sp) ?? new Set()).add(q));
  }
  for (const [sp, q] of quays) if (q.size > 1) errors.push(`${sp} has ${q.size} Quays (${[...q].join(', ')})`);
  for (const [name, xml] of files) if (/<DatedServiceJourney\b[^>]*>(?:(?!<\/DatedServiceJourney>)[\s\S])*?<DatedServiceJourneyRef\b/.test(xml)) errors.push(`${name}: a DatedServiceJourney has a DatedServiceJourneyRef (NeTEx 1.16 wants replacedJourneys)`);
  return errors;
}
