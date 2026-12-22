// Made-up NeTEx files for the import tests, in the Norwegian layout: a shared data file and line files. Only what a test
// gives is written. Times are [arrival, departure] as 'HH:MM:SS' (null = none), with optional day offsets.

const esc = (/** @type {any} */ s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const pd = (/** @type {string} */ body) => `<?xml version="1.0" encoding="UTF-8"?>
<PublicationDelivery xmlns="http://www.netex.org.uk/netex" xmlns:gml="http://www.opengis.net/gml/3.2" version="1.15:NO-NeTEx-networktimetable:1.5">
  <PublicationTimestamp>2026-01-01T00:00:00</PublicationTimestamp>
  <ParticipantRef>TST</ParticipantRef>
  <dataObjects>
    <CompositeFrame id="TST:CompositeFrame:1" version="1">
      <frames>
${body}
      </frames>
    </CompositeFrame>
  </dataObjects>
</PublicationDelivery>
`;
const coll = (/** @type {string} */ name, /** @type {string[]} */ items) => (items.length ? `<${name}>\n${items.join('\n')}\n</${name}>` : '');

/**
 * @typedef {{ id: string, name?: string, quay?: string }} TStop
 * @typedef {{ id: string, text: string, vias?: string[] }} TSign
 * @typedef {{ id: string, days?: string }} TDayType
 * @typedef {{ id: string, from?: string, to?: string, fromDay?: string, toDay?: string }} TPeriod
 * @typedef {{ dayType: string, period?: string, date?: string, day?: string, available?: boolean }} TAssign
 * @typedef {{ id: string, from: string, to: string, distance?: number, coords?: number[][] }} TLink
 */

/**
 * @param {{ stops?: TStop[], signs?: TSign[], notices?: { id: string, text: string }[], assignments?: { notice: string, object: string }[],
 *   dayTypes?: TDayType[], periods?: TPeriod[], days?: { id: string, date: string }[], dayAssignments?: TAssign[],
 *   operators?: { id: string, name: string }[], authorities?: { id: string, name: string }[],
 *   networks?: { id: string, name: string, authority: string, groups?: { id: string, name: string }[] }[], links?: TLink[], extra?: string }} o
 */
export function sharedXml(o) {
  const res = [
    ...(o.authorities ?? []).map((a) => `<Authority id="${a.id}" version="1"><Name>${esc(a.name)}</Name></Authority>`),
    ...(o.operators ?? []).map((a) => `<Operator id="${a.id}" version="1"><Name>${esc(a.name)}</Name><LegalName>${esc(a.name)} AS</LegalName></Operator>`),
  ];
  const nets = (o.networks ?? []).map((n) => `<Network id="${n.id}" version="1"><Name>${esc(n.name)}</Name><AuthorityRef ref="${n.authority}"/>${coll('groupsOfLines', (n.groups ?? []).map((g) => `<GroupOfLines id="${g.id}" version="1"><Name>${esc(g.name)}</Name></GroupOfLines>`))}</Network>`);
  const svc = [
    nets[0] ?? '', coll('additionalNetworks', nets.slice(1)),
    coll('scheduledStopPoints', (o.stops ?? []).map((s) => `<ScheduledStopPoint id="${s.id}" version="1"><Name>${esc(s.name ?? s.id)}</Name></ScheduledStopPoint>`)),
    coll('serviceLinks', (o.links ?? []).map((l) => `<ServiceLink id="${l.id}" version="1">${l.distance != null ? `<Distance>${l.distance}</Distance>` : ''}${l.coords ? `<projections><LinkSequenceProjection id="${l.id}-p" version="1"><gml:LineString gml:id="ls"><gml:posList>${l.coords.map(([lon, lat]) => `${lat} ${lon}`).join(' ')}</gml:posList></gml:LineString></LinkSequenceProjection></projections>` : ''}<FromPointRef ref="${l.from}"/><ToPointRef ref="${l.to}"/></ServiceLink>`)),
    coll('stopAssignments', (o.stops ?? []).filter((s) => s.quay).map((s, i) => `<PassengerStopAssignment id="TST:PassengerStopAssignment:${i}" version="1" order="${i + 1}"><ScheduledStopPointRef ref="${s.id}"/><QuayRef ref="${s.quay}"/></PassengerStopAssignment>`)),
    coll('destinationDisplays', (o.signs ?? []).map((d) => `<DestinationDisplay id="${d.id}" version="1"><FrontText>${esc(d.text)}</FrontText>${d.vias?.length ? `<vias>${d.vias.map((v) => `<Via><DestinationDisplayRef ref="${v}"/></Via>`).join('')}</vias>` : ''}</DestinationDisplay>`)),
    coll('notices', (o.notices ?? []).map((n) => `<Notice id="${n.id}" version="1"><Text>${esc(n.text)}</Text></Notice>`)),
    coll('noticeAssignments', (o.assignments ?? []).map((a, i) => `<NoticeAssignment id="TST:NoticeAssignment:s${i}" version="1" order="${i + 1}"><NoticeRef ref="${a.notice}"/><NoticedObjectRef ref="${a.object}"/></NoticeAssignment>`)),
  ].filter(Boolean);
  const cal = [
    coll('dayTypes', (o.dayTypes ?? []).map((d) => `<DayType id="${d.id}" version="1">${d.days ? `<properties><PropertyOfDay><DaysOfWeek>${d.days}</DaysOfWeek></PropertyOfDay></properties>` : ''}</DayType>`)),
    coll('operatingDays', (o.days ?? []).map((d) => `<OperatingDay id="${d.id}" version="1"><CalendarDate>${d.date}</CalendarDate></OperatingDay>`)),
    coll('operatingPeriods', (o.periods ?? []).map((p) => `<OperatingPeriod id="${p.id}" version="1">${p.from ? `<FromDate>${p.from}T00:00:00</FromDate><ToDate>${p.to}T00:00:00</ToDate>` : `<FromOperatingDayRef ref="${p.fromDay}"/><ToOperatingDayRef ref="${p.toDay}"/>`}</OperatingPeriod>`)),
    coll('dayTypeAssignments', (o.dayAssignments ?? []).map((a, i) => `<DayTypeAssignment id="TST:DayTypeAssignment:${i}" version="1" order="${i + 1}">${a.period ? `<OperatingPeriodRef ref="${a.period}"/>` : ''}${a.date ? `<Date>${a.date}</Date>` : ''}${a.day ? `<OperatingDayRef ref="${a.day}"/>` : ''}<DayTypeRef ref="${a.dayType}"/>${a.available === false ? '<isAvailable>false</isAvailable>' : ''}</DayTypeAssignment>`)),
  ].filter(Boolean);
  return pd(`${res.length ? `<ResourceFrame id="TST:ResourceFrame:1" version="1"><organisations>${res.join('')}</organisations></ResourceFrame>` : ''}
<ServiceFrame id="TST:ServiceFrame:shared" version="1">${svc.join('\n')}${o.extra ?? ''}</ServiceFrame>
${cal.length ? `<ServiceCalendarFrame id="TST:ServiceCalendarFrame:1" version="1">${cal.join('\n')}</ServiceCalendarFrame>` : ''}`);
}

/**
 * @typedef {{ ssp: string, alight?: boolean, board?: boolean, request?: boolean, sign?: string }} TPoint
 * @typedef {{ id: string, route: string, points: (string | TPoint)[], links?: string[] }} TPattern
 * @typedef {{ arr?: string | null, dep?: string | null, arrOff?: number, depOff?: number }} TTime
 * @typedef {{ id: string, pattern: string, tripNo?: string, operator?: string, mode?: string, submode?: string, dayTypes?: string[],
 *   times: (string | [string | null, string | null] | TTime)[] }} TTrip
 */

/**
 * @param {{ line: { id: string, name?: string, publicCode?: string, privateCode?: string, mode?: string, submode?: string, operator?: string, network?: string, branding?: string, flexible?: boolean },
 *   routes: { id: string, direction?: string }[], patterns: TPattern[], trips: TTrip[],
 *   dated?: { id: string, sj: string, day: string, alteration?: string, replaces?: string[] }[], assignments?: { notice: string, object: string }[],
 *   notices?: { id: string, text: string }[], calendarFrame?: string, extra?: string }} o
 */
export function lineXml(o) {
  const l = o.line, tag = l.flexible ? 'FlexibleLine' : 'Line';
  const mode = l.mode ?? 'bus', sub = l.submode ?? 'localBus'; // submode '' leaves the element out: a line with a mode and no submode
  const subEl = (/** @type {string} */ m, /** @type {string} */ s) => `<TransportSubmode><${m === 'rail' ? 'Rail' : m === 'water' ? 'Water' : 'Bus'}Submode>${s}</${m === 'rail' ? 'Rail' : m === 'water' ? 'Water' : 'Bus'}Submode></TransportSubmode>`;
  const line = `<${tag} id="${l.id}" version="1"><Name>${esc(l.name ?? l.id)}</Name><TransportMode>${mode}</TransportMode>${sub ? subEl(mode, sub) : ''}${l.publicCode != null ? `<PublicCode>${esc(l.publicCode)}</PublicCode>` : ''}${l.privateCode ? `<PrivateCode>${esc(l.privateCode)}</PrivateCode>` : ''}${l.operator ? `<OperatorRef ref="${l.operator}"/>` : ''}${l.network ? `<RepresentedByGroupRef ref="${l.network}"/>` : ''}</${tag}>`;
  const routes = o.routes.map((r) => `<Route id="${r.id}" version="1"><Name>${r.id}</Name><LineRef ref="${l.id}"/>${r.direction ? `<DirectionType>${r.direction}</DirectionType>` : ''}</Route>`);
  const sp = (/** @type {string} */ jp, /** @type {number} */ i) => `${jp.replace(':JourneyPattern:', ':StopPointInJourneyPattern:')}-${i + 1}`;
  const jps = o.patterns.map((p) => `<JourneyPattern id="${p.id}" version="1"><RouteRef ref="${p.route}"/><pointsInSequence>${p.points.map((pt, i) => {
    const x = typeof pt === 'string' ? { ssp: pt } : pt;
    return `<StopPointInJourneyPattern id="${sp(p.id, i)}" version="1" order="${i + 1}"><ScheduledStopPointRef ref="${x.ssp}"/>${x.alight === false ? '<ForAlighting>false</ForAlighting>' : ''}${x.board === false ? '<ForBoarding>false</ForBoarding>' : ''}${x.sign ? `<DestinationDisplayRef ref="${x.sign}"/>` : ''}${x.request ? '<RequestStop>true</RequestStop>' : ''}</StopPointInJourneyPattern>`;
  }).join('')}</pointsInSequence>${p.links?.length ? `<linksInSequence>${p.links.map((id, i) => `<ServiceLinkInJourneyPattern id="${p.id}-l${i}" version="1" order="${i + 1}"><ServiceLinkRef ref="${id}"/></ServiceLinkInJourneyPattern>`).join('')}</linksInSequence>` : ''}</JourneyPattern>`);
  const sjs = o.trips.map((t) => {
    const own = t.mode || t.submode ? `<TransportMode>${t.mode ?? mode}</TransportMode>${t.submode ? subEl(t.mode ?? mode, t.submode) : ''}` : '';
    const pts = t.times.map((x, i) => {
      const tm = typeof x === 'string' ? { dep: x } : Array.isArray(x) ? { arr: x[0], dep: x[1] } : x;
      return `<TimetabledPassingTime id="${t.id}-${i + 1}" version="1"><StopPointInJourneyPatternRef ref="${sp(t.pattern, i)}"/>${tm.arr ? `<ArrivalTime>${tm.arr}</ArrivalTime>` : ''}${tm.arrOff ? `<ArrivalDayOffset>${tm.arrOff}</ArrivalDayOffset>` : ''}${tm.dep ? `<DepartureTime>${tm.dep}</DepartureTime>` : ''}${tm.depOff ? `<DepartureDayOffset>${tm.depOff}</DepartureDayOffset>` : ''}</TimetabledPassingTime>`;
    }).join('');
    return `<ServiceJourney id="${t.id}" version="1">${t.tripNo ? `<PrivateCode>${esc(t.tripNo)}</PrivateCode>` : ''}${own}${t.dayTypes?.length ? `<dayTypes>${t.dayTypes.map((d) => `<DayTypeRef ref="${d}"/>`).join('')}</dayTypes>` : ''}<JourneyPatternRef ref="${t.pattern}"/>${t.operator ? `<OperatorRef ref="${t.operator}"/>` : ''}<passingTimes>${pts}</passingTimes></ServiceJourney>`;
  });
  const dsjs = (o.dated ?? []).map((d) => `<DatedServiceJourney id="${d.id}" version="1">${d.alteration ? `<ServiceAlteration>${d.alteration}</ServiceAlteration>` : ''}<ServiceJourneyRef ref="${d.sj}"/>${d.replaces?.length ? `<replacedJourneys>${d.replaces.map((r) => `<DatedVehicleJourneyRef ref="${r}"/>`).join('')}</replacedJourneys>` : ''}<OperatingDayRef ref="${d.day}"/></DatedServiceJourney>`);
  const assigns = coll('noticeAssignments', (o.assignments ?? []).map((a, i) => `<NoticeAssignment id="TST:NoticeAssignment:l${i}" version="1" order="${i + 1}"><NoticeRef ref="${a.notice}"/><NoticedObjectRef ref="${a.object}"/></NoticeAssignment>`));
  return pd(`<ServiceFrame id="TST:ServiceFrame:${l.id}" version="1">${coll('routes', routes)}<lines>${line}</lines>${coll('journeyPatterns', jps)}${coll('notices', (o.notices ?? []).map((n) => `<Notice id="${n.id}" version="1"><Text>${esc(n.text)}</Text></Notice>`))}</ServiceFrame>
${o.calendarFrame ?? ''}
<TimetableFrame id="TST:TimetableFrame:${l.id}" version="1"><vehicleJourneys>${[...sjs, ...dsjs].join('\n')}</vehicleJourneys>${assigns}${o.extra ?? ''}</TimetableFrame>`);
}

/**
 * A source of files, as the import reads a zip.
 * @param {Record<string, string>} files name → text
 * @returns {import('../../../src/core/import/zip.js').ImportSource}
 */
export function sourceOf(files) {
  return { names: Object.keys(files), read: async (name) => new TextEncoder().encode(files[name]) };
}
