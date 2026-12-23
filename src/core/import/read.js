// Reading NeTEx files into a plain model (import design §5): shared data first (every `_` file), then one line file at a
// time. Definitions are kept by NeTEx ID; a line file's own definitions (some exporters put calendars or stop points
// there) live in a scope of its own, looked up before the shared data. What the reader does not use is counted per frame,
// for the checker's report. Pure.
import { parseXml, kid, kidsNamed, kidText, kidRef } from './xml.js';
import { submodeOf } from './dataset.js';
import { addDays } from '../calendars.js';

/**
 * @typedef {{ id: string, name: string, quay: string }} StopPoint quay: '' when no QuayRef is assigned
 * @typedef {{ id: string, text: string, vias: string[] }} Sign vias: DestinationDisplay IDs
 * @typedef {{ id: string, text: string }} Notice
 * @typedef {{ notice: string, object: string }} NoticeAssignment
 * @typedef {{ id: string, weekdays: number[] | null }} DayType weekdays: 1 = Monday … 7 = Sunday; null when it has no DaysOfWeek
 * @typedef {{ period: string, date: string, day: string, available: boolean }} DayAssignment one of period, date (YYYYMMDD), day (OperatingDay ID)
 * @typedef {{ id: string, from: string, to: string, bits: string }} Period inclusive YYYYMMDD; bits: a UicOperatingPeriod's ValidDayBits
 * @typedef {{ id: string, role: 'operator' | 'authority', name: string, legalName: string, companyNumber: string }} Org
 * @typedef {{ id: string, name: string, authority: string }} Network
 * @typedef {{ id: string, name: string, network: string }} GroupOfLines
 * @typedef {{ id: string, from: string, to: string, distance: number | null, coords: number[][] }} ServiceLink coords [lon, lat]
 * @typedef {{ parent: Scope | null, codespace: string, stopPoints: Map<string, StopPoint>, signs: Map<string, Sign>, notices: Map<string, Notice>,
 *   noticeAssignments: NoticeAssignment[], dayTypes: Map<string, DayType>, dayAssignments: Map<string, DayAssignment[]>,
 *   periods: Map<string, Period>, operatingDays: Map<string, string>, orgs: Map<string, Org>, networks: Map<string, Network>,
 *   groups: Map<string, GroupOfLines>, links: Map<string, ServiceLink>, brandings: Map<string, { id: string, name: string }>,
 *   trainNumbers: Map<string, string>, skipped: Map<string, number>, pendingPeriods: { id: string, fromDay: string, toDay: string, bits: string }[],
 *   pendingTrains: { trip: Trip, ref: string }[], clipped: string[] }} Scope
 *   clipped: IDs of periods cut to MAX_PERIOD_DAYS (a period that runs to the year 9999)
 *   pendingTrains: trips that refer to a TrainNumber the file had not shown yet (NeTEx puts trainNumbers after the journeys in the TimetableFrame)
 * @typedef {'stopPoints' | 'signs' | 'notices' | 'dayTypes' | 'periods' | 'operatingDays' | 'orgs' | 'networks' | 'groups' | 'links' | 'brandings' | 'trainNumbers'} ScopeMap
 *
 * @typedef {{ id: string, name: string, publicCode: string, privateCode: string, mode: string, submode: string, operator: string,
 *   network: string, branding: string, restricted: boolean, flexible: boolean, file: string }} LineInfo
 * @typedef {{ id: string, ssp: string, alight: boolean, board: boolean, request: boolean, sign: string }} PatternPoint
 * @typedef {{ id: string, route: string, points: PatternPoint[], links: string[] }} Pattern
 * @typedef {{ id: string, arr: string, arrOff: number, dep: string, depOff: number }} PassingTime times 'HH:MM:SS', '' when not given; id: the TimetabledPassingTime's
 * @typedef {{ id: string, tripNo: string, operator: string, mode: string, submode: string, pattern: string, dayTypes: string[],
 *   times: Map<string, PassingTime>, windowOnly: number }} Trip mode, submode, operator: the trip's own ('' = the line's)
 * @typedef {{ id: string, sj: string, day: string, alteration: string, replaces: string[] }} DatedTrip
 * @typedef {{ line: LineInfo, routes: Map<string, { id: string, direction: string }>, patterns: Map<string, Pattern>, trips: Trip[],
 *   dated: DatedTrip[], noticeAssignments: NoticeAssignment[], scope: Scope, extraLines: string[] }} LineData
 *   extraLines: IDs of further Line elements in the file (only the first is read: the file holds more than one line)
 */

/** @param {Scope | null} parent @returns {Scope} */
export function newScope(parent = null) {
  return { parent, codespace: parent?.codespace ?? '', stopPoints: new Map(), signs: new Map(), notices: new Map(), noticeAssignments: [], dayTypes: new Map(),
    dayAssignments: new Map(), periods: new Map(), operatingDays: new Map(), orgs: new Map(), networks: new Map(), groups: new Map(),
    links: new Map(), brandings: new Map(), trainNumbers: new Map(), skipped: new Map(), pendingPeriods: [], pendingTrains: [], clipped: [] };
}

/**
 * A definition by ID: the line file's own, else the shared data's.
 * @template {ScopeMap} K @param {Scope} scope @param {K} kind @param {string} id
 * @returns {Scope[K] extends Map<string, infer V> ? V | undefined : never}
 */
export function lookup(scope, kind, id) {
  for (let s = /** @type {Scope | null} */ (scope); s; s = s.parent) {
    const v = /** @type {Map<string, any>} */ (s[kind]).get(id);
    if (v !== undefined) return v;
  }
  return /** @type {any} */ (undefined);
}

/** The DayTypeAssignments of a DayType from every scope. @param {Scope} scope @param {string} dayType @returns {DayAssignment[]} */
export function dayAssignmentsOf(scope, dayType) {
  /** @type {DayAssignment[]} */
  const out = [];
  for (let s = /** @type {Scope | null} */ (scope); s; s = s.parent) out.push(...(s.dayAssignments.get(dayType) ?? []));
  return out;
}

/**
 * Read the shared data files.
 * @param {string[]} texts
 * @returns {Scope}
 */
export function readShared(texts) {
  const scope = newScope();
  for (const text of texts) readDoc(parseXml(text), scope, null);
  resolvePeriods(scope);
  return scope;
}

/**
 * Read one line file, against the shared data.
 * @param {Scope} shared @param {string} text @param {string} file
 * @returns {LineData}
 */
export function readLine(shared, text, file) {
  const scope = newScope(shared);
  /** @type {LineData} */
  const ld = { line: { id: '', name: '', publicCode: '', privateCode: '', mode: '', submode: '', operator: '', network: '', branding: '', restricted: false, flexible: false, file },
    routes: new Map(), patterns: new Map(), trips: [], dated: [], noticeAssignments: scope.noticeAssignments, scope, extraLines: [] };
  readDoc(parseXml(text), scope, ld);
  resolvePeriods(scope);
  resolveTrainNumbers(scope);
  return ld;
}

/** @param {Scope} scope @param {string} what */
const skip = (scope, what) => scope.skipped.set(what, (scope.skipped.get(what) ?? 0) + 1);

/** YYYY-MM-DD(Thh:mm:ss) → YYYYMMDD, '' when not a date. @param {string} s */
export function dateOf(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s.trim());
  return m ? `${m[1]}${m[2]}${m[3]}` : '';
}

const WEEKDAYS = /** @type {Record<string, number[]>} */ ({ Monday: [1], Tuesday: [2], Wednesday: [3], Thursday: [4], Friday: [5], Saturday: [6], Sunday: [7],
  Weekdays: [1, 2, 3, 4, 5], Weekend: [6, 7], Everyday: [1, 2, 3, 4, 5, 6, 7], None: [] });

/** The children a reader uses, per element; others are counted as not read. */
const KNOWN = /** @type {Record<string, string[]>} */ ({
  Line: ['Name', 'TransportMode', 'TransportSubmode', 'PublicCode', 'PrivateCode', 'OperatorRef', 'RepresentedByGroupRef', 'BrandingRef'],
  Route: ['Name', 'ShortName', 'LineRef', 'FlexibleLineRef', 'DirectionType', 'pointsInSequence'],
  JourneyPattern: ['Name', 'RouteRef', 'pointsInSequence', 'linksInSequence'],
  StopPointInJourneyPattern: ['ScheduledStopPointRef', 'ForAlighting', 'ForBoarding', 'RequestStop', 'DestinationDisplayRef'],
  ServiceJourney: ['PrivateCode', 'TransportMode', 'TransportSubmode', 'dayTypes', 'JourneyPatternRef', 'OperatorRef', 'LineRef', 'FlexibleLineRef', 'passingTimes', 'trainNumbers', 'noticeAssignments'],
  TimetabledPassingTime: ['StopPointInJourneyPatternRef', 'ArrivalTime', 'ArrivalDayOffset', 'DepartureTime', 'DepartureDayOffset'],
  DatedServiceJourney: ['ServiceJourneyRef', 'OperatingDayRef', 'ServiceAlteration', 'replacedJourneys'],
  ScheduledStopPoint: ['Name'],
  PassengerStopAssignment: ['ScheduledStopPointRef', 'QuayRef'],
  DestinationDisplay: ['FrontText', 'vias'],
  Notice: ['Text'],
  NoticeAssignment: ['NoticeRef', 'NoticedObjectRef'],
  DayType: ['properties'],
  DayTypeAssignment: ['OperatingPeriodRef', 'Date', 'OperatingDayRef', 'DayTypeRef', 'isAvailable'],
  OperatingPeriod: ['FromDate', 'ToDate', 'FromOperatingDayRef', 'ToOperatingDayRef'],
  UicOperatingPeriod: ['FromDate', 'ToDate', 'FromOperatingDayRef', 'ToOperatingDayRef', 'ValidDayBits'],
  OperatingDay: ['CalendarDate'],
  Operator: ['Name', 'LegalName', 'CompanyNumber'],
  Authority: ['Name', 'LegalName', 'CompanyNumber'],
  Network: ['Name', 'AuthorityRef', 'groupsOfLines'],
  GroupOfLines: ['Name'],
  ServiceLink: ['Distance', 'projections', 'FromPointRef', 'ToPointRef'],
  Branding: ['Name'],
  TrainNumber: ['ForAdvertisement'],
});
/** Collections and elements that hold nothing Nepos needs and are not worth reporting. */
const QUIET = new Set(['routePoints', 'codespaces', 'validityConditions', 'FrameDefaults', 'TypeOfFrameRef', 'Name', 'Description']);

/**
 * @param {import('./xml.js').XEl} doc @param {Scope} scope @param {LineData | null} ld
 */
function readDoc(doc, scope, ld) {
  const objects = kid(doc, 'dataObjects');
  if (!objects) { skip(scope, `${doc.name} (not a PublicationDelivery)`); return; }
  for (const f of objects.kids) readFrame(f, scope, ld);
}

/** @param {import('./xml.js').XEl} frame @param {Scope} scope @param {LineData | null} ld */
function readFrame(frame, scope, ld) {
  if (frame.name === 'CompositeFrame') {
    for (const k of frame.kids) {
      if (k.name === 'frames') for (const f of k.kids) readFrame(f, scope, ld);
      else if (k.name === 'codespaces' && !scope.codespace) {
        const cs = kidsNamed(k, 'Codespace').map((c) => kidText(c, 'Xmlns')).find((x) => x && x !== 'NSR');
        if (cs) scope.codespace = cs;
      } else if (!QUIET.has(k.name)) skip(scope, `CompositeFrame/${k.name}`);
    }
    return;
  }
  for (const k of frame.kids) readMember(frame.name, k, scope, ld, true);
}

/**
 * A frame's child: a collection (its members are read) or an element read directly (a Network in a ServiceFrame).
 * @param {string} frame @param {import('./xml.js').XEl} el @param {Scope} scope @param {LineData | null} ld @param {boolean} top
 */
function readMember(frame, el, scope, ld, top) {
  const handler = HANDLERS[el.name];
  if (handler) {
    handler(el, scope, ld);
    const known = KNOWN[el.name];
    if (known) for (const k of el.kids) if (!known.includes(k.name)) skip(scope, `${el.name}/${k.name}`);
    return;
  }
  if (QUIET.has(el.name)) return;
  const isCollection = top && /^[a-z]/.test(el.name);
  if (isCollection) for (const m of el.kids) readMember(frame, m, scope, ld, false);
  else skip(scope, `${frame}/${el.name}`);
}

/** @param {import('./xml.js').XEl | null} el @param {string} name */
const bool = (el, name) => kidText(el, name).toLowerCase();

/** @type {Record<string, (el: import('./xml.js').XEl, scope: Scope, ld: LineData | null) => void>} */
const HANDLERS = {
  ServiceCalendar(el, scope, ld) { for (const k of el.kids) if (/^[a-z]/.test(k.name)) readMember('ServiceCalendar', k, scope, ld, true); },
  ScheduledStopPoint(el, scope) {
    const id = el.attrs.id ?? '';
    // Its quay may have been assigned already, here or in the shared data
    const prev = scope.stopPoints.get(id) ?? (scope.parent ? lookup(scope.parent, 'stopPoints', id) : undefined);
    scope.stopPoints.set(id, { id, name: kidText(el, 'Name'), quay: prev?.quay ?? '' });
  },
  PassengerStopAssignment(el, scope) {
    const ssp = kidRef(el, 'ScheduledStopPointRef'), quay = kidRef(el, 'QuayRef');
    const sp = scope.stopPoints.get(ssp) ?? lookup(scope, 'stopPoints', ssp);
    if (sp && scope.stopPoints.has(ssp)) sp.quay = quay;
    else scope.stopPoints.set(ssp, { id: ssp, name: sp?.name ?? '', quay });
  },
  DestinationDisplay(el, scope) {
    const id = el.attrs.id ?? '';
    const vias = kidsNamed(kid(el, 'vias'), 'Via').map((v) => kidRef(v, 'DestinationDisplayRef')).filter(Boolean);
    scope.signs.set(id, { id, text: kidText(el, 'FrontText'), vias });
  },
  Notice(el, scope) { scope.notices.set(el.attrs.id ?? '', { id: el.attrs.id ?? '', text: kidText(el, 'Text') }); },
  NoticeAssignment(el, scope) { scope.noticeAssignments.push({ notice: kidRef(el, 'NoticeRef'), object: kidRef(el, 'NoticedObjectRef') }); },
  DayType(el, scope) {
    /** @type {Set<number> | null} */
    let days = null;
    for (const p of kidsNamed(kid(el, 'properties'), 'PropertyOfDay')) {
      const dow = kid(p, 'DaysOfWeek');
      if (!dow) continue;
      days ??= new Set();
      for (const w of dow.text.trim().split(/\s+/)) for (const d of WEEKDAYS[w] ?? []) days.add(d);
    }
    scope.dayTypes.set(el.attrs.id ?? '', { id: el.attrs.id ?? '', weekdays: days ? [...days].sort((a, b) => a - b) : null });
  },
  DayTypeAssignment(el, scope) {
    const dt = kidRef(el, 'DayTypeRef');
    const list = scope.dayAssignments.get(dt) ?? [];
    list.push({ period: kidRef(el, 'OperatingPeriodRef'), date: dateOf(kidText(el, 'Date')), day: kidRef(el, 'OperatingDayRef'), available: bool(el, 'isAvailable') !== 'false' });
    scope.dayAssignments.set(dt, list);
  },
  OperatingPeriod(el, scope) { readPeriod(el, scope); },
  UicOperatingPeriod(el, scope) { readPeriod(el, scope); },
  OperatingDay(el, scope) { scope.operatingDays.set(el.attrs.id ?? '', dateOf(kidText(el, 'CalendarDate'))); },
  Operator(el, scope) { readOrg(el, scope, 'operator'); },
  Authority(el, scope) { readOrg(el, scope, 'authority'); },
  Network(el, scope) {
    const id = el.attrs.id ?? '';
    scope.networks.set(id, { id, name: kidText(el, 'Name'), authority: kidRef(el, 'AuthorityRef') });
    for (const g of kidsNamed(kid(el, 'groupsOfLines'), 'GroupOfLines')) {
      scope.groups.set(g.attrs.id ?? '', { id: g.attrs.id ?? '', name: kidText(g, 'Name'), network: id });
      for (const k of g.kids) if (k.name !== 'Name') skip(scope, `GroupOfLines/${k.name}`);
    }
  },
  Branding(el, scope) { scope.brandings.set(el.attrs.id ?? '', { id: el.attrs.id ?? '', name: kidText(el, 'Name') }); },
  ServiceLink(el, scope) {
    const id = el.attrs.id ?? '';
    const dist = parseFloat(kidText(el, 'Distance'));
    scope.links.set(id, { id, from: kidRef(el, 'FromPointRef'), to: kidRef(el, 'ToPointRef'), distance: Number.isFinite(dist) ? dist : null, coords: linkCoords(el) });
  },
  TrainNumber(el, scope) { scope.trainNumbers.set(el.attrs.id ?? '', kidText(el, 'ForAdvertisement')); },
  Line(el, scope, ld) { readLineEl(el, ld); },
  FlexibleLine(el, scope, ld) { readLineEl(el, ld); },
  Route(el, scope, ld) { ld?.routes.set(el.attrs.id ?? '', { id: el.attrs.id ?? '', direction: kidText(el, 'DirectionType') }); },
  JourneyPattern(el, scope, ld) { readPattern(el, scope, ld); },
  ServiceJourneyPattern(el, scope, ld) { readPattern(el, scope, ld); },
  ServiceJourney(el, scope, ld) {
    if (!ld) return;
    /** @type {Map<string, PassingTime>} */
    const times = new Map();
    let windowOnly = 0;
    for (const t of kidsNamed(kid(el, 'passingTimes'), 'TimetabledPassingTime')) {
      const arr = kidText(t, 'ArrivalTime'), dep = kidText(t, 'DepartureTime');
      if (!arr && !dep && (kid(t, 'EarliestDepartureTime') || kid(t, 'LatestArrivalTime'))) windowOnly++;
      times.set(kidRef(t, 'StopPointInJourneyPatternRef'), { id: t.attrs.id ?? '', arr, arrOff: parseInt(kidText(t, 'ArrivalDayOffset')) || 0, dep, depOff: parseInt(kidText(t, 'DepartureDayOffset')) || 0 });
      for (const k of t.kids) if (!KNOWN.TimetabledPassingTime.includes(k.name)) skip(scope, `TimetabledPassingTime/${k.name}`);
    }
    let tripNo = kidText(el, 'PrivateCode');
    let trainRef = '';
    if (!tripNo) {
      trainRef = kidRef(kid(el, 'trainNumbers'), 'TrainNumberRef');
      if (trainRef) tripNo = lookup(scope, 'trainNumbers', trainRef) ?? '';
    }
    // Notices assigned inside the trip refer to it unless they say otherwise
    for (const a of kidsNamed(kid(el, 'noticeAssignments'), 'NoticeAssignment')) {
      scope.noticeAssignments.push({ notice: kidRef(a, 'NoticeRef'), object: kidRef(a, 'NoticedObjectRef') || (el.attrs.id ?? '') });
    }
    const trip = { id: el.attrs.id ?? '', tripNo, operator: kidRef(el, 'OperatorRef'), mode: kidText(el, 'TransportMode'), submode: submodeOf(el),
      pattern: kidRef(el, 'JourneyPatternRef') || kidRef(el, 'ServiceJourneyPatternRef'),
      dayTypes: kidsNamed(kid(el, 'dayTypes'), 'DayTypeRef').map((d) => d.attrs.ref ?? ''), times, windowOnly };
    ld.trips.push(trip);
    // the TrainNumbers come after the journeys in a conforming file: looked up again once the whole file is read
    if (!tripNo && trainRef) scope.pendingTrains.push({ trip, ref: trainRef });
  },
  DatedServiceJourney(el, scope, ld) {
    ld?.dated.push({ id: el.attrs.id ?? '', sj: kidRef(el, 'ServiceJourneyRef'), day: kidRef(el, 'OperatingDayRef'), alteration: kidText(el, 'ServiceAlteration'),
      replaces: kidsNamed(kid(el, 'replacedJourneys'), 'DatedVehicleJourneyRef').map((r) => r.attrs.ref ?? '') });
  },
};

/** @param {import('./xml.js').XEl} el @param {LineData | null} ld */
function readLineEl(el, ld) {
  if (!ld) return;
  if (ld.line.id) { const id = el.attrs.id ?? ''; if (id !== ld.line.id && !ld.extraLines.includes(id)) ld.extraLines.push(id); return; }
  Object.assign(ld.line, { id: el.attrs.id ?? '', name: kidText(el, 'Name'), publicCode: kidText(el, 'PublicCode'), privateCode: kidText(el, 'PrivateCode'),
    mode: kidText(el, 'TransportMode'), submode: submodeOf(el), operator: kidRef(el, 'OperatorRef'), network: kidRef(el, 'RepresentedByGroupRef'),
    branding: kidRef(el, 'BrandingRef'), restricted: el.attrs.publication === 'restricted', flexible: el.name === 'FlexibleLine' });
}

/** @param {import('./xml.js').XEl} el @param {Scope} scope @param {LineData | null} ld */
function readPattern(el, scope, ld) {
  if (!ld) return;
  const pts = kidsNamed(kid(el, 'pointsInSequence'), 'StopPointInJourneyPattern');
  pts.sort((a, b) => (parseInt(a.attrs.order) || 0) - (parseInt(b.attrs.order) || 0));
  const points = pts.map((p) => {
    for (const k of p.kids) if (!KNOWN.StopPointInJourneyPattern.includes(k.name)) skip(scope, `StopPointInJourneyPattern/${k.name}`);
    return { id: p.attrs.id ?? '', ssp: kidRef(p, 'ScheduledStopPointRef'), alight: bool(p, 'ForAlighting') !== 'false', board: bool(p, 'ForBoarding') !== 'false',
      request: bool(p, 'RequestStop') === 'true', sign: kidRef(p, 'DestinationDisplayRef') };
  });
  for (const k of kid(el, 'pointsInSequence')?.kids ?? []) if (k.name !== 'StopPointInJourneyPattern') skip(scope, `JourneyPattern/pointsInSequence/${k.name}`);
  const links = kidsNamed(kid(el, 'linksInSequence'), 'ServiceLinkInJourneyPattern')
    .sort((a, b) => (parseInt(a.attrs.order) || 0) - (parseInt(b.attrs.order) || 0)).map((l) => kidRef(l, 'ServiceLinkRef'));
  ld.patterns.set(el.attrs.id ?? '', { id: el.attrs.id ?? '', route: kidRef(el, 'RouteRef'), points, links });
}

/** @param {import('./xml.js').XEl} el @param {Scope} scope */
function readPeriod(el, scope) {
  const id = el.attrs.id ?? '';
  const from = dateOf(kidText(el, 'FromDate')), to = dateOf(kidText(el, 'ToDate'));
  const bits = kidText(el, 'ValidDayBits');
  if (from || to) scope.periods.set(id, { id, from, to: clipEnd(scope, id, from, to || from), bits });
  else scope.pendingPeriods.push({ id, fromDay: kidRef(el, 'FromOperatingDayRef'), toDay: kidRef(el, 'ToOperatingDayRef'), bits });
}

/** The longest period read as it stands, about five years. A period that runs to the year 9999 made reading never end (review 60). */
export const MAX_PERIOD_DAYS = 1827;

/**
 * A period's last day, cut to MAX_PERIOD_DAYS from its first (said once per period in `scope.clipped`).
 * @param {Scope} scope @param {string} id @param {string} from YYYYMMDD @param {string} to YYYYMMDD
 */
function clipEnd(scope, id, from, to) {
  if (!from || to <= from) return to;
  let last = from < '99990101' ? addDays(from, MAX_PERIOD_DAYS - 1) : from;
  if (last.length !== 8) last = '99991231';
  if (to <= last) return to;
  if (!scope.clipped.includes(id)) scope.clipped.push(id);
  return last;
}

/** Trip numbers given by a TrainNumber the file shows after the trip, once every TrainNumber is known. @param {Scope} scope */
function resolveTrainNumbers(scope) {
  for (const p of scope.pendingTrains) p.trip.tripNo = lookup(scope, 'trainNumbers', p.ref) ?? '';
  scope.pendingTrains = [];
}

/** OperatingPeriods given by OperatingDay refs, once every OperatingDay is known. @param {Scope} scope */
function resolvePeriods(scope) {
  for (const p of scope.pendingPeriods) {
    const from = lookup(scope, 'operatingDays', p.fromDay) ?? '', to = lookup(scope, 'operatingDays', p.toDay) ?? '';
    scope.periods.set(p.id, { id: p.id, from, to: clipEnd(scope, p.id, from, to || from), bits: p.bits });
  }
  scope.pendingPeriods = [];
}

/** @param {import('./xml.js').XEl} el @param {Scope} scope @param {'operator' | 'authority'} role */
function readOrg(el, scope, role) {
  const id = el.attrs.id ?? '';
  scope.orgs.set(id, { id, role, name: kidText(el, 'Name'), legalName: kidText(el, 'LegalName'), companyNumber: kidText(el, 'CompanyNumber') });
}

/**
 * A ServiceLink's geometry as [lon, lat] pairs. GML in WGS84 is written latitude first; a list that is plainly longitude
 * first (the first number cannot be a Norwegian latitude and the second can) is read that way.
 * @param {import('./xml.js').XEl} el
 */
function linkCoords(el) {
  /** @type {number[]} */
  const nums = [];
  const walk = (/** @type {import('./xml.js').XEl} */ e) => {
    if (e.name === 'posList' || e.name === 'pos') for (const s of e.text.trim().split(/\s+/)) { const n = parseFloat(s); if (Number.isFinite(n)) nums.push(n); }
    else e.kids.forEach(walk);
  };
  walk(kid(el, 'projections') ?? { name: '', attrs: {}, kids: [], text: '' });
  const pairs = [];
  for (let i = 0; i + 1 < nums.length; i += 2) pairs.push([nums[i], nums[i + 1]]);
  const lonFirst = pairs.length > 0 && Math.abs(pairs[0][0]) < 40 && Math.abs(pairs[0][1]) >= 50;
  const out = pairs.map(([a, b]) => (lonFirst ? [a, b] : [b, a]));
  // Not degrees (a projected system such as UTM): no geometry rather than a wrong one
  return out.every(([lon, lat]) => Math.abs(lon) <= 180 && Math.abs(lat) <= 90) ? out : [];
}
