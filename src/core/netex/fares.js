// The fares file of a delivery (_fares.xml): fare products with prices per rider category, for stop-to-stop products (a price
// per stop pair) and zone products (a price per number of zones). Opt-in on the Export page. Pure: the caller passes the fares,
// the collected export data and the calendars. The element order follows the NeTEx XSD (see the two sample deliveries it was
// checked with); ids are stable across exports.
import { xe, pubDelivery, compositeFrame } from './xml.js';
import { uuid5 } from '../uuid5.js';
import { stopLocalId } from '../quays.js';
import { matrixStops, squareMate, requiredCells, pairKey, derivedPrice } from '../fares.js';
import { unionDays, isoDate } from '../calendars.js';

/** @typedef {import('../fares.js').FareProduct} FareProduct */
/** @typedef {import('../fares.js').Fares} Fares */
/** @typedef {import('../fares.js').RiderCategory} RiderCategory */
/** @typedef {{ from: string, to: string, price: number, inverse: boolean }} ExportPair */

const CHARGING = { before: 'beforeTravel', onboard: 'onStartOfTravel', either: 'anyTime' };

/** The table sets that carry a product, with their line. @param {FareProduct} product @param {any} data @returns {{ code: string, rs: any, set: any }[]} */
function carrying(product, data) {
  /** @type {{ code: string, rs: any, set: any }[]} */
  const out = [];
  for (const { code, rs } of data.routes ?? []) for (const set of rs.tableSets ?? []) if ((set.fareIds ?? []).includes(product.id)) out.push({ code, rs, set });
  return out;
}

/** The directed stop pairs a stop-to-stop product prices in this delivery: what its table sets require (a square pair's mate
 *  included) that has a price and whose stops the delivery writes. Two directions with the same price become one pair that
 *  allows the inverse. @param {FareProduct} product @param {any} data @param {(s: { stopId: string, name: string }) => string} [stopPlaceOf] @returns {ExportPair[]} */
export function productPairs(product, data, stopPlaceOf = (s) => s.name) {
  /** @type {Map<string, { from: string, to: string }>} */
  const wanted = new Map();
  for (const { rs, set } of carrying(product, data)) {
    const m = squareMate(rs, set, stopPlaceOf);
    const mate = m && (m.fareIds ?? []).includes(product.id) ? matrixStops(rs, m) : null;
    for (const p of requiredCells(matrixStops(rs, set), mate)) wanted.set(pairKey(p.from, p.to), p);
  }
  /** @type {ExportPair[]} */
  const out = [];
  const done = new Set();
  for (const [k, { from, to }] of wanted) {
    const price = product.prices[k];
    if (done.has(k) || price == null || !data.usedStops.has(from) || !data.usedStops.has(to)) continue;
    const back = pairKey(to, from);
    const inverse = wanted.has(back) && product.prices[back] === price && data.usedStops.has(from) && data.usedStops.has(to);
    if (inverse) done.add(back);
    out.push({ from, to, price, inverse });
  }
  return out;
}

/** The products this delivery writes: stop-to-stop products with a priced pair on a table set of an exported line, and zone
 *  products with zones and a step price. @param {Fares} fares @param {any} data @param {(s: { stopId: string, name: string }) => string} [stopPlaceOf] @returns {FareProduct[]} */
export function exportableProducts(fares, data, stopPlaceOf) {
  return (fares?.products ?? []).filter((p) => {
    if (!fares.categories.some((c) => c.id === p.baseCategoryId)) return false;
    if (p.basis === 'zone') return (p.zones ?? []).length > 0 && (p.zoneSteps ?? []).some((v) => v != null);
    if (p.basis !== 'pointToPoint') return false;
    return productPairs(p, data, stopPlaceOf).length > 0;
  });
}

/** The price per category: the base category gets the price, a discount row's categories the discounted one; a category in
 *  neither is not priced. @param {FareProduct} product @param {RiderCategory[]} categories @param {number} price @returns {{ category: RiderCategory, amount: number }[]} */
export function categoryPrices(product, categories, price) {
  /** @type {{ category: RiderCategory, amount: number }[]} */
  const out = [];
  const base = categories.find((c) => c.id === product.baseCategoryId);
  if (base) out.push({ category: base, amount: price });
  for (const row of product.discounts) for (const id of row.categoryIds) {
    const category = categories.find((c) => c.id === id);
    if (category && !out.some((o) => o.category.id === id)) out.push({ category, amount: derivedPrice(price, row.percent) });
  }
  return out;
}

/** @param {FareProduct} p @param {RiderCategory[]} categories */
const productCategories = (p, categories) => categoryPrices(p, categories, 0).map((o) => o.category);

/** The usage validity period and the frequency of use of a product (single trip, or a duration from activation). @param {FareProduct} p @param {string} cs */
export function usageXml(p, cs) {
  const time = p.coverage === 'time' && p.minutes;
  const period = time
    ? `        <UsageValidityPeriod id="${cs}:UsageValidityPeriod:${p.id}" version="1">
          <Name>${xe(`${p.minutes} min`)}</Name>
          <ValidityPeriodType>singleTrip</ValidityPeriodType>
          <UsageTrigger>activation</UsageTrigger>
          <UsageEnd>standardDuration</UsageEnd>
          <StandardDuration>PT${p.minutes}M</StandardDuration>
        </UsageValidityPeriod>`
    : `        <UsageValidityPeriod id="${cs}:UsageValidityPeriod:${p.id}" version="1">
          <Name>Enkeltreise</Name>
          <ValidityPeriodType>singleTrip</ValidityPeriodType>
          <UsageTrigger>startOutboundRide</UsageTrigger>
          <UsageEnd>endOfTrip</UsageEnd>
          <ActivationMeans>noneRequired</ActivationMeans>
        </UsageValidityPeriod>`;
  return `${period}
        <FrequencyOfUse id="${cs}:FrequencyOfUse:${p.id}" version="1">
          <Name>Én reise</Name>
          <FrequencyOfUseType>single</FrequencyOfUseType>
        </FrequencyOfUse>`;
}

/** @param {RiderCategory} c @param {string} cs */
function userProfileXml(c, cs) {
  return `        <UserProfile id="${cs}:UserProfile:${c.id}" version="1">
          <Name>${xe(c.name)}</Name>
          <UserType>${xe(c.userType)}</UserType>${c.minAge != null ? `\n          <MinimumAge>${c.minAge}</MinimumAge>` : ''}${c.maxAge != null ? `\n          <MaximumAge>${c.maxAge}</MaximumAge>` : ''}
        </UserProfile>`;
}

/** The zone steps that have a price: `{ n, name, open }`, the last entry of the list being "n or more". @param {FareProduct} p */
function zoneIntervals(p) {
  const steps = p.zoneSteps ?? [];
  return steps.map((price, i) => ({ n: i + 1, price, open: i === steps.length - 1 })).filter((s) => s.price != null)
    .map((s) => ({ ...s, name: s.open && s.n > 1 ? `${s.n} soner eller flere` : s.n === 1 ? '1 sone' : `${s.n} soner` }));
}

/** @param {string} a @param {string} b */
function priceLabel(a, b) { return `${a} – ${b}`; }

/** The product's tariff with its fare structure element (and, for stop to stop, its stop pairs). @param {FareProduct} p @param {string} cs @param {RiderCategory[]} cats @param {any} data @param {ExportPair[]} pairs */
export function tariffXml(p, cs, cats, data, pairs) {
  const zone = p.basis === 'zone';
  const profiles = productCategories(p, cats).map((c) => `              <UserProfileRef ref="${cs}:UserProfile:${xe(c.id)}" version="1"/>`).join('\n');
  const content = zone
    ? `          <geographicalIntervals>\n${zoneIntervals(p).map((s) => `            <GeographicalInterval id="${cs}:GeographicalInterval:${p.id}-${s.n}" version="1">
              <Name>${xe(s.name)}</Name>
              <StartGeographicalValue>${s.n}</StartGeographicalValue>${s.open ? '' : `\n              <EndGeographicalValue>${s.n}</EndGeographicalValue>`}
              <IntervalType>tariffZone</IntervalType>
            </GeographicalInterval>`).join('\n')}\n          </geographicalIntervals>`
    : `          <distanceMatrixElements>\n${pairs.map((x) => `            <DistanceMatrixElementRef ref="${dmeId(cs, p, x)}" version="1"/>`).join('\n')}\n          </distanceMatrixElements>`;
  const dmes = zone ? '' : `
          <distanceMatrixElements>
${pairs.map((x) => `            <DistanceMatrixElement id="${dmeId(cs, p, x)}" version="1">
          <Name>${xe(priceLabel(data.usedStops.get(x.from)?.name ?? '', data.usedStops.get(x.to)?.name ?? ''))}</Name>
          <InverseAllowed>${x.inverse}</InverseAllowed>
          <StartStopPointRef ref="${cs}:ScheduledStopPoint:${stopLocalId(x.from)}"/>
          <EndStopPointRef ref="${cs}:ScheduledStopPoint:${stopLocalId(x.to)}"/>
            </DistanceMatrixElement>`).join('\n')}
          </distanceMatrixElements>`;
  return `        <Tariff id="${cs}:Tariff:${p.id}" version="1">
          <Name>${xe(p.name)}</Name>
          <TariffBasis>${zone ? 'zone' : 'pointToPoint'}</TariffBasis>
          <fareStructureElements>
            <FareStructureElement id="${cs}:FareStructureElement:${p.id}" version="1">
              <Name>${xe(zone ? 'Antall soner' : `${p.name}, stopp til stopp`)}</Name>
              <TariffBasis>${zone ? 'zone' : 'pointToPoint'}</TariffBasis>
${content.replace(/^/gm, '  ')}
              <GenericParameterAssignment id="${cs}:GenericParameterAssignment:${p.id}-profiles" version="1" order="1">
                <limitations>
${profiles.replace(/^/gm, '    ')}
                </limitations>
              </GenericParameterAssignment>
            </FareStructureElement>
          </fareStructureElements>${dmes}
        </Tariff>`;
}

/** @param {string} cs @param {FareProduct} p @param {ExportPair} x */
const dmeId = (cs, p, x) => `${cs}:DistanceMatrixElement:${uuid5(`${p.id}|${x.from}>${x.to}`)}`;

/** The validable element, the where-it-is-valid assignment and the product (with its calendars). @param {FareProduct} p @param {string} cs @param {any} data @param {Fares} fares @param {import('../calendars.js').Calendar[]} calendars */
export function productXml(p, cs, data, calendars) {
  const zone = p.basis === 'zone';
  /** @type {string[]} */ let where;
  if (zone) where = p.zones.map((z) => `                <FareZoneRef ref="${xe(z.id)}"/>`);
  else {
    const lines = [...new Set(carrying(p, data).map((c) => c.code))];
    const operators = [...new Set(carrying(p, data).map(({ rs }) => {
      const first = (rs.sek || []).find((/** @type {any} */ s) => s.isOperator);
      return first ? data.orgFor(first, 'Operator').id : '';
    }).filter(Boolean))];
    where = [...lines.map((c) => `                <LineRef ref="${cs}:Line:${xe(c)}"/>`), ...operators.map((o) => `                <OperatorRef ref="${xe(o)}"/>`)];
  }
  const days = unionDays(calendars.filter((c) => (p.calendarIds ?? []).includes(c.id)));
  const validity = days.length ? `
              <validityConditions>
                <AvailabilityCondition id="${cs}:AvailabilityCondition:${p.id}" version="1">
                  <FromDate>${isoDate(days[0])}T00:00:00</FromDate>
                  <ToDate>${isoDate(days[days.length - 1])}T23:59:59</ToDate>
                </AvailabilityCondition>
              </validityConditions>` : '';
  const time = p.coverage === 'time' && p.minutes;
  const validable = `        <ValidableElement id="${cs}:ValidableElement:${p.id}" version="1">
          <Name>${xe(p.name)}</Name>
          <fareStructureElements>
            <FareStructureElementRef ref="${cs}:FareStructureElement:${p.id}" version="1"/>
          </fareStructureElements>
          <validityParameterAssignments>
            <GenericParameterAssignment id="${cs}:GenericParameterAssignment:${p.id}-scope" version="1" order="1">
              <limitations>
                <UsageValidityPeriodRef ref="${cs}:UsageValidityPeriod:${p.id}" version="1"/>
                <FrequencyOfUseRef ref="${cs}:FrequencyOfUse:${p.id}" version="1"/>
              </limitations>
              <ValidityParameterGroupingType>${zone ? 'OR' : 'AND'}</ValidityParameterGroupingType>
              <validityParameters>
${where.join('\n')}
              </validityParameters>
            </GenericParameterAssignment>
          </validityParameterAssignments>
        </ValidableElement>`;
  const product = `        <PreassignedFareProduct id="${cs}:PreassignedFareProduct:${p.id}" version="1">${validity.replace(/^/gm, '')}
          <Name>${xe(p.name)}</Name>
          <ChargingMomentType>${CHARGING[p.purchase] ?? 'anyTime'}</ChargingMomentType>
          <accessRightsInProduct>
            <AccessRightInProduct id="${cs}:AccessRightInProduct:${p.id}" version="1" order="1">
              <ValidableElementRef ref="${cs}:ValidableElement:${p.id}" version="1"/>
            </AccessRightInProduct>
          </accessRightsInProduct>
          <ProductType>${time ? 'timeLimitedSingleTrip' : 'singleTrip'}</ProductType>
        </PreassignedFareProduct>`;
  return { validable, product };
}

/** The price cells of a product: one per category and stop pair (or zone step). @param {FareProduct} p @param {string} cs @param {RiderCategory[]} cats @param {ExportPair[]} pairs @param {boolean} withCurrency */
export function fareTableXml(p, cs, cats, pairs, withCurrency) {
  const zone = p.basis === 'zone';
  const items = zone
    ? zoneIntervals(p).map((s) => ({ elementId: `${cs}:GeographicalInterval:${p.id}-${s.n}`, price: /** @type {number} */ (s.price) }))
    : pairs.map((x) => ({ elementId: dmeId(cs, p, x), price: x.price }));
  const type = zone ? 'GeographicalIntervalPrice' : 'DistanceMatrixElementPrice';
  const ref = zone ? 'GeographicalIntervalRef' : 'DistanceMatrixElementRef';
  let order = 0;
  const cells = items.flatMap((it) => categoryPrices(p, cats, it.price).map(({ category, amount }) => {
    const u = uuid5(`${p.id}|${it.elementId}|${category.id}`);
    return `            <Cell id="${cs}:Cell:${u}" version="1" order="${++order}">
              <${type} id="${cs}:${type}:${u}" version="1">
                <Amount>${amount}</Amount>${withCurrency ? `\n                <Currency>${xe(p.currency)}</Currency>` : ''}
                <${ref} ref="${xe(it.elementId)}" version="1"/>
              </${type}>
              <UserProfileRef ref="${cs}:UserProfile:${xe(category.id)}" version="1"/>
            </Cell>`;
  }));
  return `        <FareTable id="${cs}:FareTable:${p.id}" version="1">
          <Name>${xe(p.name)}</Name>
          <pricesFor>
            <PreassignedFareProductRef ref="${cs}:PreassignedFareProduct:${p.id}" version="1"/>
          </pricesFor>
          <cells>
${cells.join('\n')}
          </cells>
        </FareTable>`;
}

/**
 * The whole fares file, or null when no product can be exported.
 * @param {{ fares: Fares, data: any, calendars?: import('../calendars.js').Calendar[], timestamp?: string, stopPlaceOf?: (s: { stopId: string, name: string }) => string }} input
 * @returns {string | null}
 */
export function genFaresXml({ fares, data, calendars = [], timestamp, stopPlaceOf }) {
  const products = exportableProducts(fares, data, stopPlaceOf);
  if (!products.length) return null;
  const cs = data.cs;
  const cats = fares.categories;
  const pairsOf = new Map(products.map((p) => [p.id, p.basis === 'zone' ? [] : productPairs(p, data, stopPlaceOf)]));
  const usedCats = cats.filter((c) => products.some((p) => productCategories(p, cats).some((x) => x.id === c.id)));
  const currencies = [...new Set(products.map((p) => p.currency))];
  const single = currencies.length === 1;
  const parts = products.map((p) => ({ p, ...productXml(p, cs, data, calendars) }));
  const frame = `      <FareFrame id="${cs}:FareFrame:fares" version="1">
        <tariffs>
${products.map((p) => tariffXml(p, cs, cats, data, pairsOf.get(p.id) ?? [])).join('\n')}
        </tariffs>
        <validableElements>
${parts.map((x) => x.validable).join('\n')}
        </validableElements>
        <usageParameters>
${products.map((p) => usageXml(p, cs)).join('\n')}
${usedCats.map((c) => userProfileXml(c, cs)).join('\n')}
        </usageParameters>
        <fareProducts>
${parts.map((x) => x.product).join('\n')}
        </fareProducts>
        <fareTables>
${products.map((p) => fareTableXml(p, cs, cats, pairsOf.get(p.id) ?? [], !single)).join('\n')}
        </fareTables>
      </FareFrame>`;
  return pubDelivery(cs, compositeFrame(cs, 'fares', null, null, single ? { currency: currencies[0] } : false, frame), timestamp);
}
