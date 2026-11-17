// Fares (backlog 125): the project's rider categories and fare products, in data/fares.json. A product holds its price per
// directed stop pair and the stop signature each matrix was last accepted for (core/fares.js). Table sets point to products
// with #TAK in the line file. A new optional file: a project without it simply has no fares. Exported to _fares.xml when the Export page's Include fares is ticked.
import { FARES_FILE, writeJsonBackedUp } from './layout.js';
import { readText } from './fs.js';
import { normalizeFares } from '../core/fares.js';

/** @typedef {import('../core/fares.js').Fares} Fares */

/** @param {import('./fs.js').ProjectFs} fs @returns {Promise<{ fares: Fares, error: null | 'unreadable' }>} */
export async function readFares(fs) {
  const text = await readText(fs, FARES_FILE);
  if (text == null) return { fares: { categories: [], products: [] }, error: null };
  try {
    const value = JSON.parse(text);
    if (value == null || typeof value !== 'object' || Array.isArray(value)) return { fares: { categories: [], products: [] }, error: 'unreadable' };
    return { fares: normalizeFares(value), error: null };
  } catch {
    return { fares: { categories: [], products: [] }, error: 'unreadable' };
  }
}

/** @param {import('./fs.js').ProjectFs} fs @param {Fares} fares @param {{ now?: Date }} [opts] */
export async function writeFares(fs, fares, opts) {
  await writeJsonBackedUp(fs, FARES_FILE, 'fares', fares, opts);
}
