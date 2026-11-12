// Vehicles (user 2026-10-20): the project's own list of vehicles ("Buss 7"), in data/vehicles.json, kept like the
// labels (a name and a colour for the timetable) plus the vehicle's own data (core/vehicles.js). A column refers to a
// vehicle by its name (ERN text row, flags 512). A vehicle has its own data (exported in full) or points to a register (CVT, NMR);
// it may be a train of elements or a compound train of trains (backlog 108 + 123).
import { VEHICLES_FILE, writeJsonBackedUp } from './layout.js';
import { readTagList, newTag } from './labels-store.js';
import { normalizeVehicle, normalizeElement } from '../core/vehicles.js';

/** @typedef {import('../core/vehicles.js').Vehicle} Vehicle */

/** @param {import('./fs.js').ProjectFs} fs @returns {Promise<{ vehicles: Vehicle[], error: null | 'unreadable' }>} */
export async function readVehicles(fs) {
  const { list, error } = await readTagList(fs, VEHICLES_FILE);
  return { vehicles: list.map(normalizeVehicle), error };
}

/** @param {import('./fs.js').ProjectFs} fs @param {Vehicle[]} vehicles @param {{ now?: Date }} [opts] */
export async function writeVehicles(fs, vehicles, opts) {
  await writeJsonBackedUp(fs, VEHICLES_FILE, 'vehicles', vehicles, opts);
}

/** A new, unnamed vehicle with the next colour in turn and a vehicle type ID in the project's codespace.
 *  @param {number} [n] how many vehicles there are already @param {string} [codespace] @returns {Vehicle} */
export function newVehicle(n = 0, codespace = '') {
  const t = newTag(n);
  return { ...normalizeVehicle(t), vehicleTypeId: vehicleTypeIdFor(codespace) };
}

/** A new vehicle type ID: "ABC:VehicleType:<uuid>". @param {string} codespace */
export const vehicleTypeIdFor = (codespace) => `${codespace}:VehicleType:${crypto.randomUUID()}`;

/** A new compound train: one empty train slot. @param {number} [n] @param {string} [codespace] @returns {Vehicle} */
export function newCompoundTrain(n = 0, codespace = '') {
  return { ...newVehicle(n, codespace), vehicleKind: 'compoundTrain', trains: [{ vehicleId: '', reversed: false }] };
}

/** A new own-data passenger element, its car number the position (1-based). @param {number} position */
export const newElement = (position) => normalizeElement({ carNumber: String(position) });
