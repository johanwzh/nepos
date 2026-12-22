// Analyse (backlog 110, spec 2026-12-21): a rough tailpipe CO₂ estimate per trip, km × g/km. The g/km is not stored: the tables
// hold its two inputs — consumption per 100 km and kg CO₂ per unit of fuel — so a user can check each against its source.
// Indicators only, and no guessing: a trip with any missing input gets no value, only the reason (the first one in the
// order km, vehicle, mode, fuel, seats, factor). Nothing here is read at runtime from anywhere: two constant lists.

/** @typedef {'km'|'vehicle'|'mode'|'fuel'|'seats'|'factor'} Co2Reason in the order they are checked */
/** @typedef {'small'|'standard'|'large'} SizeClass */
/** @typedef {{ fuel: string, unit: 'l'|'kg'|'Sm3', kgCo2PerUnit: number|null, source: string, url: string, year: number|null, retrieved: string }} FuelRow */
/** @typedef {{ mode: string, fuel: string, size: SizeClass|null, per100km: number|null, unit: 'l'|'kg'|'Sm3', source: string, url: string, year: number|null, retrieved: string }} ConsumptionRow */
/** @typedef {{ fuel: FuelRow[], consumption: ConsumptionRow[] }} Co2Tables */
/** @typedef {{ g: number|null, gPerKm: number|null, factor: string, missing: Co2Reason|null }} TripCo2 factor: a stable id such as 'bus|diesel|standard' or 'zero|battery' */

/** Reasons in the order they are checked and shown. @type {Co2Reason[]} */
export const CO2_REASONS = ['km', 'vehicle', 'mode', 'fuel', 'seats', 'factor'];
/** No combustion on board: 0 g/km for every mode, with no lookup. */
export const ZERO_FUELS = ['battery', 'electricity', 'electricContact', 'hydrogen'];
/** Modes whose consumption depends on the size of the vehicle (seats). */
export const SIZED_MODES = ['bus', 'coach'];
/** A hybrid burns its base fuel: that fuel's CO₂ per unit, the hybrid's own (lower) consumption. */
export const BASE_FUEL = { dieselBatteryHybrid: 'diesel', petrolBatteryHybrid: 'petrol' };

const MD = {
  source: 'Miljødirektoratet, Utslippsfaktorer i klimagassregnskap for Norge (CO2, ulike enheter)',
  url: 'https://www.miljodirektoratet.no/ansvarsomrader/klima/klimagasser-utslippstall-regnskap/utslippsfaktorer-klimagassregnskap/',
  year: null, // the page gives none
  retrieved: '2026-12-21',
};
/** kg CO₂ per unit of fuel — Miljødirektoratet's table, CO₂ only (CH₄ and N₂O would add 0.5–1.5 %). @type {FuelRow[]} */
export const FUEL_CO2 = [
  { fuel: 'diesel', unit: 'l', kgCo2PerUnit: 2.66, ...MD },
  { fuel: 'petrol', unit: 'l', kgCo2PerUnit: 2.32, ...MD },
  { fuel: 'petrolUnleaded', unit: 'l', kgCo2PerUnit: 2.32, ...MD },
  { fuel: 'petrolLeaded', unit: 'l', kgCo2PerUnit: 2.32, ...MD },
  { fuel: 'liquidGas', unit: 'l', kgCo2PerUnit: 1.62, ...MD },
  { fuel: 'naturalGas', unit: 'Sm3', kgCo2PerUnit: 1.991, ...MD },
  { fuel: 'biodiesel', unit: 'l', kgCo2PerUnit: 2.51, ...MD },
  { fuel: 'ethanol', unit: 'l', kgCo2PerUnit: 1.51, ...MD },
  { fuel: 'methane', unit: 'kg', kgCo2PerUnit: 2.75, ...MD },
];

/** @param {string} mode @param {string} fuel @param {SizeClass | null} size @param {'l'|'kg'|'Sm3'} unit @returns {ConsumptionRow} */
const toFill = (mode, fuel, size, unit) => ({ mode, fuel, size, per100km: null, unit, source: '', url: '', year: null, retrieved: '' });
/** @param {string} mode @param {string} fuel @param {SizeClass | null} size @param {number} per100km @param {'l'|'kg'|'Sm3'} unit @param {string} source @param {string} url @returns {ConsumptionRow} */
const row = (mode, fuel, size, per100km, unit, source, url) => ({ mode, fuel, size, per100km, unit, source, url, year: null, retrieved: '2026-12-22' });
const SPRITMONITOR_SPRINTER = /** @type {const} */ (['Spritmonitor.de (Mercedes Sprinter)', 'https://www.spritmonitor.de/en/detail/1022425.html']);
const GIS_RZESZOW = 'https://yadda.icm.edu.pl/baztech/element/bwmeta1.element.baztech-fbd22da8-5d8a-4056-86bc-7e7f0bc856a8/c/Operation_of_Urban_Buses_Powered_Biomethane.pdf';
const SSB_INDICATORS = 'https://www.ssb.no/transport-og-reiseliv/landtransport/artikler/gronnere-transport--steg-for-steg/tabell-2.energiindikatorer-for-ulike-transportformer.2005-2024.prosent';
/**
 * Consumption per 100 km (per train-km for rail), filled 2026-12-22 from public sources (spec 2026-12-21, table B, where the
 * basis of each number is written). Miljødirektoratet's page has no per-km figures, so each row names its own source. Rounded
 * on purpose: the spread between sources is larger than the rounding. Indicators only; several rows rest on one weak source.
 * `water|diesel` stays unfilled on purpose (a boat's fuel per km varies by a factor of 10 or more and Nepos has no boat size
 * class), so boat trips show "not calculated: no factor".
 * @type {ConsumptionRow[]}
 */
export const CONSUMPTION = [
  row('bus', 'diesel', 'small', 13, 'l', ...SPRITMONITOR_SPRINTER),
  row('bus', 'diesel', 'standard', 38, 'l', 'SSB, Energibruk i transport (HBEFA 4.2)', 'https://www.ssb.no/transport-og-reiseliv/landtransport/artikler/energibruk-i-transport-malsetninger-utvikling-og-ladebehov'),
  row('bus', 'diesel', 'large', 55, 'l', 'Misanović et al. 2016 (Solaris Urbino 18)', 'http://www.mvm.fink.rs/Journal/Archive/2016/2016V42N4/Misanovic/Misanovic_Paper.pdf'),
  row('bus', 'dieselBatteryHybrid', 'standard', 26, 'l', 'Volvo Buses 2012', 'https://www.volvobuses.com/en/news/2012/may/news-124765.html'),
  row('bus', 'naturalGas', 'standard', 40, 'Sm3', 'Gis et al., city buses in Rzeszów', GIS_RZESZOW),
  row('bus', 'methane', 'standard', 29, 'kg', 'Gis et al., Rzeszów (× 0.714 kg/m³)', GIS_RZESZOW),
  row('coach', 'diesel', 'small', 13, 'l', ...SPRITMONITOR_SPRINTER),
  row('coach', 'diesel', 'standard', 28, 'l', "Spritmonitor.de (MAN Lion's Coach)", 'https://www.spritmonitor.de/en/detail/1703534.html'),
  row('coach', 'diesel', 'large', 35, 'l', 'Upper end of 25–35 l for 3-axle coaches', 'https://www.itna.tugraz.at/assets/files/vecto/CIF2PDF/completedbus.rslt-customer.pdf'),
  row('taxi', 'petrol', null, 7.7, 'l', 'SSB, energiindikatorer 2024', SSB_INDICATORS),
  row('taxi', 'diesel', null, 7.0, 'l', 'SSB, energiindikatorer 2024', SSB_INDICATORS),
  row('taxi', 'petrolBatteryHybrid', null, 6.0, 'l', 'Toyota JPN Taxi (rated)', 'https://en.avtotachki.com/rashod-topliva-toyota-japan-taxi/'),
  toFill('water', 'diesel', null, 'l'),
  row('rail', 'diesel', null, 180, 'l', 'ČD class 843 railcar', 'https://reference-global.com/2/v2/download/article/10.2478/logi-2025-0020.pdf'),
];

/** The tables the app uses; a test swaps them (never mock the constants: the defaults below would still see the originals). @type {Co2Tables} */
let active = { fuel: FUEL_CO2, consumption: CONSUMPTION };
/** @param {Co2Tables | null} tables null restores the shipped tables */
export function setCo2TablesForTest(tables) { active = tables ?? { fuel: FUEL_CO2, consumption: CONSUMPTION }; }

/** A bus or coach by its seats: small under 25, standard 25–55, large over 55. @param {number | null | undefined} seats @returns {SizeClass | null} */
export const sizeClass = (seats) => (seats == null ? null : seats < 25 ? 'small' : seats <= 55 ? 'standard' : 'large');

/** The CO₂ row of a fuel (its base fuel for a hybrid) when it has a number. @param {string} fuel @param {Co2Tables} tables */
const fuelRow = (fuel, tables) => {
  const base = /** @type {Record<string, string>} */ (BASE_FUEL)[fuel] ?? fuel;
  return tables.fuel.find((r) => r.fuel === base && r.kgCo2PerUnit != null) ?? null;
};
/** The consumption row for mode, fuel and size when it has a number and its unit is the fuel row's. @param {string} mode @param {string} fuel @param {SizeClass | null} size @param {Co2Tables} tables */
const consumptionRow = (mode, fuel, size, tables) => {
  const f = fuelRow(fuel, tables);
  const c = tables.consumption.find((r) => r.mode === mode && r.fuel === fuel && r.size === size && r.per100km != null) ?? null;
  return f && c && f.unit === c.unit ? { f, c } : null;
};

/**
 * g CO₂ per km for a mode, fuel and seats, or the first thing missing.
 * @param {{ mode: string, fuel: string, seats: number | null }} v
 * @param {Co2Tables} [tables]
 * @returns {{ gPerKm: number, factor: string } | { missing: Co2Reason }}
 */
export function factorFor({ mode, fuel, seats }, tables = active) {
  if (!mode) return { missing: 'mode' };
  if (!fuel) return { missing: 'fuel' };
  if (ZERO_FUELS.includes(fuel)) return { gPerKm: 0, factor: `zero|${fuel}` };
  const sized = SIZED_MODES.includes(mode);
  const size = sized ? sizeClass(seats) : null;
  if (sized && !size) return { missing: 'seats' };
  const row = consumptionRow(mode, fuel, size, tables);
  if (!row) return { missing: 'factor' };
  return { gPerKm: (row.c.per100km ?? 0) / 100 * (row.f.kgCo2PerUnit ?? 0) * 1000, factor: `${mode}|${fuel}${size ? `|${size}` : ''}` };
}

/**
 * One trip's CO₂: km × g/km, or the reason there is no value.
 * @param {{ km: number | null, hasVehicle: boolean, mode: string, fuel: string, seats: number | null }} t
 * @param {Co2Tables} [tables]
 * @returns {TripCo2}
 */
export function tripCo2({ km, hasVehicle, mode, fuel, seats }, tables = active) {
  /** @param {Co2Reason} missing @returns {TripCo2} */
  const no = (missing) => ({ g: null, gPerKm: null, factor: '', missing });
  if (km == null) return no('km');
  if (!hasVehicle) return no('vehicle');
  const f = factorFor({ mode, fuel, seats }, tables);
  if ('missing' in f) return no(f.missing);
  return { g: km * f.gPerKm, gPerKm: f.gPerKm, factor: f.factor, missing: null };
}

/** Whether any combustion row has both its numbers: only then does Analyse show the estimate. @param {Co2Tables} [tables] */
export const emissionsReady = (tables = active) => tables.consumption.some((c) => c.per100km != null && consumptionRow(c.mode, c.fuel, c.size, tables) != null);

/** The rows behind a factor id (the fuel's, then the consumption's), for the sources list; none for a zero factor. @param {string} factor @param {Co2Tables} [tables] */
export function factorSources(factor, tables = active) {
  const [mode, fuel, size] = factor.split('|');
  if (mode === 'zero' || !fuel) return [];
  const row = consumptionRow(mode, fuel, /** @type {SizeClass | null} */ (size ?? null), tables);
  return row ? [row.f, row.c] : [];
}

/** A factor id as the parts the receipt shows (a zero factor has no mode). @param {string} factor @returns {{ mode: string, fuel: string, size: SizeClass | null }} */
export function parseFactor(factor) {
  const [a, b, c] = factor.split('|');
  return a === 'zero' ? { mode: '', fuel: b, size: null } : { mode: a, fuel: b, size: /** @type {SizeClass | null} */ (c ?? null) };
}
