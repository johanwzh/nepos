// Networks that no line uses (review 17, backlog 153): the project's own list in data/networks.json, optional. A Network lives on
// the lines that carry it (ERN #NTV); one made in the editor, taken off its last line or left by a deleted line would be gone with
// the next opening, so this file keeps it. Not exported. Read and written like data/vehicles.json: a file that cannot be read is
// reported and never overwritten; an older Nepos ignores the file; a field this Nepos does not know is kept.
import { NETWORKS_FILE, writeJsonBackedUp } from './layout.js';
import { readText } from './fs.js';
import { normalizeNetwork } from '../core/networks.js';

/** @typedef {import('../core/networks.js').Network} Network */

/** @param {import('./fs.js').ProjectFs} fs @returns {Promise<{ networks: Network[], error: null | 'unreadable' }>} */
export async function readNetworks(fs) {
  const text = await readText(fs, NETWORKS_FILE);
  if (text === null) return { networks: [], error: null };
  try {
    const value = JSON.parse(text);
    if (!Array.isArray(value)) return { networks: [], error: 'unreadable' };
    const networks = value.map(normalizeNetwork);
    return networks.every(Boolean) ? { networks: /** @type {Network[]} */ (networks), error: null } : { networks: [], error: 'unreadable' };
  } catch {
    return { networks: [], error: 'unreadable' };
  }
}

/** @param {import('./fs.js').ProjectFs} fs @param {Network[]} networks @param {{ now?: Date }} [opts] */
export async function writeNetworks(fs, networks, opts) {
  await writeJsonBackedUp(fs, NETWORKS_FILE, 'networks', networks, opts);
}
