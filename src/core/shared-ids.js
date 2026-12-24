// Which line files carry the same trip or table-set IDs (a copied file, a sync conflict copy): the export refuses it (Antu NETEX_ID_1), and Lists shows
// the file names of such lines so the user can tell the copy from the original (point 14, user 2026-12-24). Pure.

/** The trip and table-set IDs of a line file: its #UID records. @param {string} text @returns {string[]} */
export function uidsOf(text) {
  return [...text.matchAll(/^#UID;([^;\r\n]+)/gm)].map((m) => m[1].trim());
}

/**
 * For each file that shares at least one ID with another file: the codes of those other files, in the order given.
 * @param {{ code: string, uids: string[] }[]} files @returns {Map<string, string[]>}
 */
export function filesSharingIds(files) {
  /** @type {Map<string, Set<string>>} ID → the files that hold it */
  const holders = new Map();
  for (const f of files) for (const id of f.uids) {
    const set = holders.get(id);
    if (set) set.add(f.code); else holders.set(id, new Set([f.code]));
  }
  /** @type {Map<string, Set<string>>} */
  const sharing = new Map();
  for (const set of holders.values()) {
    if (set.size < 2) continue;
    for (const a of set) for (const b of set) if (a !== b) { const s = sharing.get(a); if (s) s.add(b); else sharing.set(a, new Set([b])); }
  }
  const order = new Map(files.map((f, i) => [f.code, i]));
  return new Map([...sharing].map(([code, others]) => [code, [...others].sort((x, y) => (order.get(x) ?? 0) - (order.get(y) ?? 0))]));
}
