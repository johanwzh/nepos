// GroupOfLines (backlog 132): the project's own groups of lines, in data/groups-of-lines.json. A group lists its lines;
// the lines do not know. Saved at once (like the line flags). An older Nepos ignores the file; a field this Nepos does not
// know is kept when a group is saved again.
import { GROUPS_FILE, writeJsonBackedUp } from './layout.js';
import { readText } from './fs.js';
import { normalizeGroup } from '../core/networks.js';

/** @typedef {import('../core/networks.js').Group} Group */

/** @param {import('./fs.js').ProjectFs} fs @returns {Promise<{ groups: Group[], error: null | 'unreadable' }>} */
export async function readGroups(fs) {
  const text = await readText(fs, GROUPS_FILE);
  if (text === null) return { groups: [], error: null };
  try {
    const value = JSON.parse(text);
    if (!Array.isArray(value)) return { groups: [], error: 'unreadable' };
    const groups = value.map((g) => (normalizeGroup(g) ? { ...g, ...normalizeGroup(g) } : null));
    return groups.every(Boolean) ? { groups: /** @type {Group[]} */ (groups), error: null } : { groups: [], error: 'unreadable' };
  } catch {
    return { groups: [], error: 'unreadable' };
  }
}

/** @param {import('./fs.js').ProjectFs} fs @param {Group[]} groups @param {{ now?: Date }} [opts] */
export async function writeGroups(fs, groups, opts) {
  await writeJsonBackedUp(fs, GROUPS_FILE, 'groups-of-lines', groups, opts);
}

/** A new group with no name or lines yet. @param {string} colour @returns {Group} */
export function newGroup(colour = '') {
  return { id: crypto.randomUUID(), name: '', code: '', pog: '', colour, emoji: '', lines: [] };
}
