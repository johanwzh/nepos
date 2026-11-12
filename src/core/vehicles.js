// A vehicle's own data (user 2026-10-20), named as in NeTEx's VehicleType: the mode it runs (must go with the line's:
// vehicleFitsLine), fuel, low floor, capacity, size in metres, permitted total weight in tonnes (backlog 93), the
// vehicle type ID Nepos makes. A vehicle either has its own data (exported in full) or points to a register (CVT, NMR),
// and may be a train made of elements, or a compound train of trains (backlog 108 + 123, design 2026-11-09).
import { uuid5 } from './uuid5.js';

/** NeTEx FuelTypeEnumeration (netex_nm_equipmentEnergy_support.xsd), in the schema's order. */
export const FUEL_TYPES = ['battery', 'biodiesel', 'diesel', 'dieselBatteryHybrid', 'electricContact', 'electricity', 'ethanol',
  'hydrogen', 'liquidGas', 'tpg', 'methane', 'naturalGas', 'petrol', 'petrolBatteryHybrid', 'petrolLeaded', 'petrolUnleaded', 'none', 'other'];

/** Where a vehicle's data comes from. */
export const VEHICLE_SOURCES = ['project', 'cvt', 'nmr'];
/** The fixed start of a register reference. @param {string} source @param {boolean} isTrain */
export const registryPrefix = (source, isTrain) => `${source.toUpperCase()}:${isTrain ? 'Train' : 'VehicleType'}:`;
export const PEN_ELEMENT_PREFIX = 'PEN:TrainElement:';
/** Modes that may be a train or a compound train. */
export const TRAIN_MODES = ['rail', 'metro', 'tram'];
export const ROAD_MODES = ['bus', 'coach', 'taxi'];
export const ELEMENTS_MAX = 20;
export const COMPOUND_MAX = 10;

/** The longest short code (it has to fit in a timetable column). */
export const SHORT_CODE_MAX = 8;

/** @typedef {{ id: string, source: 'own'|'pen', carNumber: string, passengers: boolean, toilet: boolean, bistro: boolean,
 *   seats: number|null, standing: number|null, wheelchairPlaces: number|null, length: number|null,
 *   orientation: 'forwards'|'backwards', penRef: string }} TrainElement */
/** @typedef {{ vehicleId: string, reversed: boolean }} TrainInCompound */
/**
 * @typedef {{ id: string, name: string, colour: string, shortCode: string, transportMode: string, fuelType: string,
 *   lowFloor: boolean, seats: number | null, length: number | null, width: number | null, height: number | null, weight: number | null,
 *   vehicleTypeId: string, vehicleTypeRef: string, source: 'project'|'cvt'|'nmr', vehicleKind: 'vehicle'|'compoundTrain', isTrain: boolean,
 *   standing: number|null, wheelchairPlaces: number|null, boardingHeight: number|null, draught: number|null,
 *   hasLiftOrRamp: boolean, toilet: boolean, bistro: boolean, euroClass: string, elements: TrainElement[], trains: TrainInCompound[] }} Vehicle
 */

/**
 * Vehicle and line modes that go together (backlog 70, user 2026-11-03): road vehicles run any road line, a boat and
 * the old "ferry" any water line.
 */
const ROAD = ROAD_MODES;
const VEHICLE_MODE_GROUPS = [ROAD, ['water', 'ferry']];

/**
 * Whether a vehicle of this mode may run a line of that mode: the same group, or the same mode, and one way a snowAndIce
 * vehicle (a snowcoach) on any road line (not the other way; user 2026-11-03). A vehicle or a line without a mode fits anything.
 * @param {string} vehicleMode @param {string} lineMode
 */
export function vehicleFitsLine(vehicleMode, lineMode) {
  if (!vehicleMode || !lineMode || vehicleMode === lineMode) return true;
  if (vehicleMode === 'snowAndIce') return ROAD.includes(lineMode);
  return VEHICLE_MODE_GROUPS.some((g) => g.includes(vehicleMode) && g.includes(lineMode));
}

/** @param {any} v */
const positive = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
/** A whole number >= 0, else null. @param {any} v */
const count = (v) => (Number.isInteger(v) && v >= 0 ? v : null);
/** @param {any} v */
const str = (v) => (typeof v === 'string' ? v : '');

/** A train element as read from the file. @param {any} e @returns {TrainElement} */
export function normalizeElement(e) {
  e = e ?? {};
  return {
    ...e,
    id: str(e.id) || crypto.randomUUID(), source: e.source === 'pen' ? 'pen' : 'own', carNumber: str(e.carNumber),
    passengers: e.passengers !== false, toilet: e.toilet === true, bistro: e.bistro === true,
    seats: count(e.seats), standing: count(e.standing), wheelchairPlaces: count(e.wheelchairPlaces), length: positive(e.length),
    orientation: e.orientation === 'backwards' ? 'backwards' : 'forwards', penRef: str(e.penRef),
  };
}

/** A vehicle as read from the file: missing fields filled in, invalid ones emptied. A field this Nepos does not know is
 *  kept as it is, so a newer Nepos's data survives a save from an older one (backlog 29). @param {any} v @returns {Vehicle} */
export function normalizeVehicle(v) {
  const ref = str(v.vehicleTypeRef);
  const tr = ref.trim();
  return {
    ...v,
    id: v.id, name: v.name, colour: v.colour,
    shortCode: str(v.shortCode),
    transportMode: v.transportMode === 'ferry' ? 'water' : str(v.transportMode), // the old mode (backlog 70)
    fuelType: FUEL_TYPES.includes(v.fuelType) ? v.fuelType : '',
    lowFloor: v.lowFloor === true,
    seats: count(v.seats),
    length: positive(v.length), width: positive(v.width), height: positive(v.height), weight: positive(v.weight),
    vehicleTypeId: str(v.vehicleTypeId),
    vehicleTypeRef: ref,
    source: VEHICLE_SOURCES.includes(v.source) ? v.source : tr.startsWith('NMR:') ? 'nmr' : tr.startsWith('CVT:') ? 'cvt' : 'project',
    vehicleKind: v.vehicleKind === 'compoundTrain' ? 'compoundTrain' : 'vehicle',
    isTrain: v.isTrain === true,
    standing: count(v.standing), wheelchairPlaces: count(v.wheelchairPlaces),
    boardingHeight: positive(v.boardingHeight), draught: positive(v.draught),
    hasLiftOrRamp: v.hasLiftOrRamp === true, toilet: v.toilet === true, bistro: v.bistro === true,
    euroClass: str(v.euroClass).trim(),
    elements: Array.isArray(v.elements) ? v.elements.map(normalizeElement) : [],
    trains: Array.isArray(v.trains) ? v.trains.filter((/** @type {any} */ t) => t && typeof t.vehicleId === 'string').map((/** @type {any} */ t) => ({ ...t, vehicleId: t.vehicleId, reversed: t.reversed === true })) : [],
  };
}

/** Whether a vehicle is a train for trips and the export: Is train, and a train mode (else it is a vehicle type). @param {any} v */
export const isTrainNow = (v) => v.vehicleKind !== 'compoundTrain' && v.isTrain === true && TRAIN_MODES.includes(v.transportMode);

const ID_RE = /^[A-Za-z0-9_-]+$/;
/** @param {any} n */
const badCount = (n) => n != null && !(Number.isInteger(n) && n >= 0);
/** @param {any} n */
const badPos = (n) => n != null && !(typeof n === 'number' && Number.isFinite(n) && n > 0);

/** What is wrong with one train element, by field. @param {any} e @returns {Record<string, true>} */
export function elementProblems(e) {
  /** @type {Record<string, true>} */
  const p = {};
  for (const k of ['seats', 'standing', 'wheelchairPlaces']) if (badCount(e[k])) p[k] = true;
  if (badPos(e.length)) p.length = true;
  const pen = str(e.penRef);
  if (e.source === 'pen' && pen && !(pen.startsWith(PEN_ELEMENT_PREFIX) && ID_RE.test(pen.slice(PEN_ELEMENT_PREFIX.length)))) p.penRef = true;
  if (str(e.carNumber).includes(';')) p.carNumber = true;
  return p;
}

/**
 * What is wrong with a vehicle's own fields (the name is checked with the other vehicles), by field.
 * Numbers are checked as typed: counts whole numbers, sizes and weight positive. @param {Vehicle | any} v
 * @returns {Record<string, true>}
 */
export function vehicleProblems(v) {
  /** @type {Record<string, true>} */
  const p = {};
  if (v.shortCode && (v.shortCode.length > SHORT_CODE_MAX || v.shortCode.includes(';'))) p.shortCode = true;
  for (const k of ['seats', 'standing', 'wheelchairPlaces']) if (badCount(v[k])) p[k] = true;
  for (const k of ['length', 'width', 'height', 'weight', 'boardingHeight', 'draught']) if (badPos(v[k])) p[k] = true;
  const ref = str(v.vehicleTypeRef);
  const source = v.source ?? (ref.startsWith('NMR:') ? 'nmr' : ref.startsWith('CVT:') ? 'cvt' : 'project');
  if ((source === 'cvt' || source === 'nmr') && ref) {
    const prefix = registryPrefix(source, isTrainNow(v));
    if (!(ref.startsWith(prefix) && ID_RE.test(ref.slice(prefix.length)))) p.vehicleTypeRef = true;
  }
  if (isTrainNow(v) && Array.isArray(v.elements) && (v.elements.length > ELEMENTS_MAX || v.elements.some((/** @type {any} */ e) => Object.keys(elementProblems(e)).length))) p.elements = true;
  if (Array.isArray(v.trains) && v.trains.length > COMPOUND_MAX) p.trains = true;
  return p;
}

/** @param {(number|null)[]} xs @returns {number|null} the sum, null when none is set */
const sumOf = (xs) => (xs.some((x) => x != null) ? xs.reduce((/** @type {number} */ a, x) => a + (x ?? 0), 0) : null);

/**
 * A train's totals for the form and the export: sums over own-data passenger elements; length only when every element is
 * own data with a length. @param {Vehicle} v
 * @returns {{ seats: number|null, standing: number|null, wheelchairPlaces: number|null, total: number|null, length: number|null, allOwn: boolean }}
 */
export function trainTotals(v) {
  const els = v.elements ?? [];
  const own = els.filter((e) => e.source === 'own');
  const pass = own.filter((e) => e.passengers);
  const seats = sumOf(pass.map((e) => e.seats)), standing = sumOf(pass.map((e) => e.standing)), wheelchairPlaces = sumOf(pass.map((e) => e.wheelchairPlaces));
  const total = seats != null || standing != null ? (seats ?? 0) + (standing ?? 0) : null;
  const allOwn = els.length > 0 && own.length === els.length;
  const length = allOwn && own.every((e) => e.length != null) ? Math.round(own.reduce((a, e) => a + (e.length ?? 0), 0) * 1000) / 1000 : null;
  return { seats, standing, wheelchairPlaces, total, length, allOwn };
}

/**
 * What saving writes: a train's seats/standing/wheelchairPlaces/length from trainTotals; a compound train's
 * transportMode from its first train (list = all vehicles). @param {Vehicle} v @param {Vehicle[]} list @returns {Vehicle}
 */
export function withDerived(v, list) {
  if (v.vehicleKind === 'compoundTrain') {
    const first = list.find((x) => x.id === v.trains[0]?.vehicleId);
    return first ? { ...v, transportMode: first.transportMode } : v;
  }
  if (isTrainNow(v) && v.source === 'project' && v.elements.length) { // a train with no elements yet keeps what the vehicle had
    const t = trainTotals(v);
    return { ...v, seats: t.seats, standing: t.standing, wheelchairPlaces: t.wheelchairPlaces, length: t.length };
  }
  return v;
}

/** The export id: `${cs}:VehicleType|Train|CompoundTrain:${uuid}`. @param {Vehicle} v @param {string} cs */
export function vehicleExportId(v, cs) {
  const u = v.vehicleTypeId ? v.vehicleTypeId.split(':').pop() : uuid5(`${cs}|vehicle|${v.id}`);
  const kind = v.vehicleKind === 'compoundTrain' ? 'CompoundTrain' : isTrainNow(v) ? 'Train' : 'VehicleType';
  return `${cs}:${kind}:${u}`;
}

/**
 * The trip's reference, or null. @param {Vehicle} v @param {string} cs
 * @returns {{ el: 'VehicleTypeRef'|'TrainRef'|'CompoundTrainRef', ref: string } | null}
 */
export function tripVehicleRef(v, cs) {
  if (v.vehicleKind === 'compoundTrain') return { el: 'CompoundTrainRef', ref: vehicleExportId(v, cs) };
  const el = isTrainNow(v) ? 'TrainRef' : 'VehicleTypeRef';
  if (v.source === 'cvt' || v.source === 'nmr') {
    const ref = v.vehicleTypeRef.trim();
    return ref ? { el, ref } : null;
  }
  return { el, ref: vehicleExportId(v, cs) };
}

/** What the timetable shows for a vehicle: its short code, or its name. @param {{ name: string, shortCode?: string }} v */
export const vehicleShown = (v) => v.shortCode || v.name;
