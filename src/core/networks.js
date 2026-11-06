// Networks and GroupOfLines (backlog 132). A Network is a property of a line (ERN #NTV, one per line, the same record
// in every line that carries it); a GroupOfLines is a project file the lines know nothing about.

/** @typedef {{ id: string, name: string, code: string, authorityId: string, colour: string, emoji: string }} Network */
/** @typedef {{ id: string, name: string, code: string, pog: string, colour: string, emoji: string, lines: string[] }} Group */

/**
 * What the user types as a purpose of grouping, as a camel-cased enum value (best effort).
 * @param {string} text
 */
export function camelPog(text) {
  // ASCII only: the value becomes part of a NeTEx ID
  const ascii = String(text ?? '').replace(/[æÆ]/g, 'ae').replace(/[øØ]/g, 'o').replace(/[åÅ]/g, 'aa').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const words = ascii.split(/[^A-Za-z0-9]+/).filter(Boolean);
  return words.map((w, i) => (i === 0 ? w.charAt(0).toLocaleLowerCase('nb') : w.charAt(0).toLocaleUpperCase('nb')) + w.slice(1)).join('');
}

/** A Network is valid for a line only when the line's Authority is the Network's. @param {Pick<Network, 'authorityId'>} network @param {string} lineAuthorityId */
export const networkIsValid = (network, lineAuthorityId) => !!lineAuthorityId && network.authorityId === lineAuthorityId;

/** The short codes used more than once (compared without case and edge spaces), networks and groups alike. @param {{ code: string }[]} items */
export function duplicateCodes(items) {
  const seen = new Set(), dup = new Set();
  for (const i of items) {
    const k = String(i.code ?? '').trim().toLowerCase();
    if (!k) continue;
    if (seen.has(k)) dup.add(k); else seen.add(k);
  }
  return dup;
}

/** The networks the lines carry by id; the first copy of an id wins. @param {{ network?: Network | null }[]} summaries @returns {Map<string, Network>} */
export function networksFromLines(summaries) {
  /** @type {Map<string, Network>} */
  const map = new Map();
  for (const s of summaries) if (s.network && !map.has(s.network.id)) map.set(s.network.id, s.network);
  return map;
}

/** The chip text: emoji and the short code. @param {{ code: string, emoji: string }} x */
export const chipText = (x) => `${x.emoji ? `${x.emoji} ` : ''}${x.code}`;

/** @param {string[]} f the fields after the record name @returns {Network | null} */
export function networkFromFields(f) {
  const id = (f[0] ?? '').trim();
  if (!id) return null;
  return { id, name: f[1] ?? '', code: f[2] ?? '', authorityId: (f[3] ?? '').trim(), colour: (f[4] ?? '').trim(), emoji: f[5] ?? '' };
}

/** @param {unknown} v @returns {v is string} */
const str = (v) => typeof v === 'string';

/** A group from a project file entry, or null when it is not one. @param {any} g @returns {Group | null} */
export function normalizeGroup(g) {
  if (!g || typeof g !== 'object' || !str(g.id) || !g.id) return null;
  return { id: g.id, name: str(g.name) ? g.name : '', code: str(g.code) ? g.code : '', pog: str(g.pog) ? g.pog : '',
    colour: str(g.colour) ? g.colour : '', emoji: str(g.emoji) ? g.emoji : '', lines: Array.isArray(g.lines) ? [...new Set(g.lines.filter(str))] : [] };
}
