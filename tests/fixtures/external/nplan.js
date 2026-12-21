// A small Nplan-style (Uttu) dataset for the external-dataset tests (backlog 163): one common file and one line file,
// written the way Uttu writes them (`version` before `id`, 1.15 DatedServiceJourneyRef). It shares codespace TST and the
// days 2026-11-02 … 2026-11-15 with the probe test's Nepos project (tests/fixtures/export-inputs.js).
import { buildZip } from '../../../src/core/zip.js';

/**
 * @typedef {{ version?: string, codespace?: string, lineId?: string, publicCode?: string, extraCommon?: string,
 *   operatingDayDate?: string, frameDefaults?: string, siteFrame?: boolean, frameExtra?: string, authorityId?: string, operatorId?: string,
 *   commonName?: string, lineName?: string, lineExtra?: string, serviceExtra?: string, calendarExtra?: string, siteExtra?: string }} NplanOpts
 */

/** @param {NplanOpts} [o] */
export function nplanDataset(o = {}) {
  const cs = o.codespace ?? 'TST';
  const version = o.version ?? '1.15:NO-NeTEx-networktimetable:1.5';
  const lineId = o.lineId ?? `${cs}:Line:7`;
  const code = o.publicCode ?? '7';
  const authority = o.authorityId ?? `${cs}:Authority:1`;
  const operator = o.operatorId ?? `${cs}:Operator:1`;
  const day = o.operatingDayDate ?? '2026-11-02';
  const lc = cs.toLowerCase();
  const head = (/** @type {string} */ ver) => `<?xml version="1.0" encoding="UTF-8"?>
<PublicationDelivery xmlns="http://www.netex.org.uk/netex" xmlns:gml="http://www.opengis.net/gml/3.2" version="${ver}">
  <PublicationTimestamp>2026-10-30T10:00:00</PublicationTimestamp>
  <ParticipantRef>${cs}</ParticipantRef>
  <dataObjects>`;
  const composite = (/** @type {string} */ id, /** @type {string} */ frames) => `
    <CompositeFrame version="1" id="${cs}:CompositeFrame:${id}">
      <validityConditions>
        <AvailabilityCondition version="1" id="${cs}:AvailabilityCondition:${id}">
          <FromDate>2026-11-02T00:00:00</FromDate>
          <ToDate>2026-11-15T23:59:59</ToDate>
        </AvailabilityCondition>
      </validityConditions>
      <codespaces>
        <Codespace id="${lc}">
          <Xmlns>${cs}</Xmlns>
          <XmlnsUrl>http://www.rutebanken.org/ns/${lc}</XmlnsUrl>
        </Codespace>
        <Codespace id="nsr">
          <Xmlns>NSR</Xmlns>
          <XmlnsUrl>http://www.rutebanken.org/ns/nsr</XmlnsUrl>
        </Codespace>
      </codespaces>${o.frameDefaults ?? ''}
      <frames>${frames}
      </frames>
    </CompositeFrame>`;
  const tail = `
  </dataObjects>
</PublicationDelivery>
`;
  const ssps = [1, 2, 3].map((n) => `
            <ScheduledStopPoint version="1" id="${cs}:ScheduledStopPoint:${n}">
              <Name>Stopp ${n}</Name>
            </ScheduledStopPoint>`).join('');
  const psas = [1, 2, 3].map((n) => `
            <PassengerStopAssignment order="${n}" version="1" id="${cs}:PassengerStopAssignment:${n}">
              <ScheduledStopPointRef ref="${cs}:ScheduledStopPoint:${n}" version="1"/>
              <QuayRef ref="NSR:Quay:${n}"/>
            </PassengerStopAssignment>`).join('');
  const site = o.siteFrame ? `
        <SiteFrame version="1" id="${cs}:SiteFrame:1">
          <flexibleStopPlaces>
            <FlexibleStopPlace version="1" id="${cs}:FlexibleStopPlace:1">
              <Name>Sone 1</Name>
            </FlexibleStopPlace>
          </flexibleStopPlaces>${o.siteExtra ?? ''}
        </SiteFrame>` : '';
  const common = `${head(version)}${composite('1', `
        <ResourceFrame version="1" id="${cs}:ResourceFrame:1">${o.frameExtra ?? ''}
          <organisations>
            <Authority version="1" id="${authority}">
              <Name>Ekstern AS</Name>
              <OrganisationType>authority</OrganisationType>
            </Authority>
            <Operator version="1" id="${operator}">
              <Name>Ekstern AS</Name>
              <OrganisationType>operator</OrganisationType>
            </Operator>${o.extraCommon ?? ''}
          </organisations>
        </ResourceFrame>
        <ServiceFrame version="1" id="${cs}:ServiceFrame:1">
          <Network version="1" id="${cs}:Network:1">
            <Name>Ekstern nett</Name>
            <AuthorityRef ref="${authority}" version="1"/>
          </Network>${o.serviceExtra ?? ''}
          <destinationDisplays>
            <DestinationDisplay version="1" id="${cs}:DestinationDisplay:1">
              <FrontText>Sentrum</FrontText>
            </DestinationDisplay>
          </destinationDisplays>
          <scheduledStopPoints>${ssps}
          </scheduledStopPoints>
          <stopAssignments>${psas}
          </stopAssignments>
        </ServiceFrame>
        <ServiceCalendarFrame version="1" id="${cs}:ServiceCalendarFrame:1">
          <operatingDays>
            <OperatingDay version="0" id="${cs}:OperatingDay:${day}">
              <CalendarDate>${day}</CalendarDate>
            </OperatingDay>
            <OperatingDay version="0" id="${cs}:OperatingDay:2026-11-03">
              <CalendarDate>2026-11-03</CalendarDate>
            </OperatingDay>
          </operatingDays>${o.calendarExtra ?? ''}
        </ServiceCalendarFrame>${site}`)}${tail}`;
  const lineXml = `${head(version)}${composite('7', `
        <ServiceFrame version="1" id="${cs}:ServiceFrame:7">
          <routePoints>
            <RoutePoint version="1" id="${cs}:RoutePoint:1">
              <projections>
                <PointProjection version="1" id="${cs}:PointProjection:1">
                  <ProjectedPointRef ref="${cs}:ScheduledStopPoint:1"/>
                </PointProjection>
              </projections>
            </RoutePoint>
            <RoutePoint version="1" id="${cs}:RoutePoint:2">
              <projections>
                <PointProjection version="1" id="${cs}:PointProjection:2">
                  <ProjectedPointRef ref="${cs}:ScheduledStopPoint:2"/>
                </PointProjection>
              </projections>
            </RoutePoint>
          </routePoints>
          <routes>
            <Route version="1" id="${cs}:Route:7">
              <Name>Sentrum</Name>
              <LineRef ref="${lineId}" version="1"/>
              <pointsInSequence>
                <PointOnRoute order="1" version="1" id="${cs}:PointOnRoute:7-1">
                  <RoutePointRef ref="${cs}:RoutePoint:1" version="1"/>
                </PointOnRoute>
                <PointOnRoute order="2" version="1" id="${cs}:PointOnRoute:7-2">
                  <RoutePointRef ref="${cs}:RoutePoint:2" version="1"/>
                </PointOnRoute>
              </pointsInSequence>
            </Route>
          </routes>
          <lines>
            <Line version="1" id="${lineId}">
              <Name>${o.lineName ?? 'Sentrum - Flyplassen'}</Name>
              <TransportMode>bus</TransportMode>
              <TransportSubmode>
                <BusSubmode>localBus</BusSubmode>
              </TransportSubmode>
              <PublicCode>${code}</PublicCode>
              <OperatorRef ref="${operator}"/>
              <RepresentedByGroupRef ref="${cs}:Network:1"/>
            </Line>
          </lines>
          <journeyPatterns>
            <JourneyPattern version="1" id="${cs}:JourneyPattern:7">
              <Name>Sentrum</Name>
              <RouteRef ref="${cs}:Route:7" version="1"/>
              <pointsInSequence>
                <StopPointInJourneyPattern order="1" version="1" id="${cs}:StopPointInJourneyPattern:7-1">
                  <ScheduledStopPointRef ref="${cs}:ScheduledStopPoint:1"/>
                  <DestinationDisplayRef ref="${cs}:DestinationDisplay:1"/>
                </StopPointInJourneyPattern>
                <StopPointInJourneyPattern order="2" version="1" id="${cs}:StopPointInJourneyPattern:7-2">
                  <ScheduledStopPointRef ref="${cs}:ScheduledStopPoint:2"/>
                </StopPointInJourneyPattern>
              </pointsInSequence>
            </JourneyPattern>
          </journeyPatterns>
        </ServiceFrame>
        <TimetableFrame version="1" id="${cs}:TimetableFrame:7">
          <vehicleJourneys>
            <ServiceJourney version="1" id="${cs}:ServiceJourney:7">
              <JourneyPatternRef ref="${cs}:JourneyPattern:7" version="1"/>
              <passingTimes>
                <TimetabledPassingTime version="1" id="${cs}:TimetabledPassingTime:7-1">
                  <StopPointInJourneyPatternRef ref="${cs}:StopPointInJourneyPattern:7-1" version="1"/>
                  <DepartureTime>08:00:00</DepartureTime>
                </TimetabledPassingTime>
                <TimetabledPassingTime version="1" id="${cs}:TimetabledPassingTime:7-2">
                  <StopPointInJourneyPatternRef ref="${cs}:StopPointInJourneyPattern:7-2" version="1"/>
                  <ArrivalTime>08:20:00</ArrivalTime>
                </TimetabledPassingTime>
              </passingTimes>
            </ServiceJourney>
            <DatedServiceJourney version="1" id="${cs}:DatedServiceJourney:1">
              <ServiceJourneyRef ref="${cs}:ServiceJourney:7" version="1"/>
              <OperatingDayRef ref="${cs}:OperatingDay:${day}"/>
            </DatedServiceJourney>
            <DatedServiceJourney version="1" id="${cs}:DatedServiceJourney:2">
              <ServiceJourneyRef ref="${cs}:ServiceJourney:7" version="1"/>
              <OperatingDayRef ref="${cs}:OperatingDay:2026-11-03"/>
              <DatedServiceJourneyRef ref="${cs}:DatedServiceJourney:1" version="1"/>
            </DatedServiceJourney>
          </vehicleJourneys>
        </TimetableFrame>`)}${tail}`;
  return {
    name: 'nplan.zip',
    files: [
      { name: o.commonName ?? `_${cs}_flexible_shared_data.xml`, text: common },
      { name: o.lineName ? `${cs}_${cs}-Line-7_7_${o.lineName}.xml` : `${cs}_${cs}-Line-7_7_Ekstern.xml`, text: lineXml },
    ],
  };
}

/** @param {NplanOpts} [o] @returns {Uint8Array} */
export function nplanZip(o) {
  const d = nplanDataset(o);
  const enc = new TextEncoder();
  return buildZip(d.files.map((f) => ({ name: f.name, data: enc.encode(f.text) })));
}
