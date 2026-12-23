// Routed links, one file per line (spec §7, 2026-10-30): data/links/<line code>.json. A line's links and its stop snaps
// belong to the line; two lines with the same stop pair have a link each. A file is written only on Apply in a
// routing session. An unreadable file does not stop the project opening: it is moved to data/backups/ and the line
// starts with no links.
import { readText, writeJson } from './fs.js';
import { LINKS_DIR, BACKUPS_DIR, backupStamp, uniqueBackupPath, pruneBackups } from './layout.js';

/** @typedef {import('../core/link-state.js').SavedLink} SavedLink */
/** @typedef {import('../routing/snap.js').SnapRef} SnapRef */
/**
 * An accepted journey pattern (routing editor, 2026-10-31): its stop IDs in order, each leg's link key (null where it
 * cannot be routed) and the UUIDs of the trips that ran it, so a changed timetable can be traced back to it.
 * @typedef {{ stops: string[], keys: (string | null)[], trips: string[], acceptedAt: string }} SavedPattern
 */
/**
 * links: by key fromQuay|toQuay|profile; snaps: one per Quay id (spec §5); patterns: by stop IDs joined by a space.
 * @typedef {{ version: 1, line: string, links: Record<string, SavedLink>, snaps: Record<string, SnapRef>, patterns?: Record<string, SavedPattern> }} LineLinks
 */

const pathOf = (/** @type {string} */ code) => `${LINKS_DIR}/${code}.json`;
const isObject = (/** @type {any} */ v) => !!v && typeof v === 'object' && !Array.isArray(v);

/** @param {string} code @returns {LineLinks} */
export function emptyLineLinks(code) {
  return { version: 1, line: code, links: {}, snaps: {} };
}

/**
 * @typedef {(broken: { code: string, backup: string }) => void} BrokenReport called when a file could not be read and was moved: the line, and where it is kept
 */

/** @param {import('./fs.js').ProjectFs} fs @param {string} code @param {{ now?: Date, onBroken?: BrokenReport }} [opts] @returns {Promise<LineLinks>} */
export async function readLineLinks(fs, code, { now = new Date(), onBroken } = {}) {
  const text = await readText(fs, pathOf(code));
  if (text === null) return emptyLineLinks(code);
  try {
    const v = JSON.parse(text);
    if (v?.version === 1 && isObject(v.links) && isObject(v.snaps)) {
      return { version: 1, line: code, links: v.links, snaps: v.snaps, ...(isObject(v.patterns) ? { patterns: v.patterns } : {}) };
    }
  } catch { /* unreadable: below */ }
  const bytes = /** @type {Uint8Array} */ (await fs.readBytes(pathOf(code)));
  const backup = await uniqueBackupPath(fs, `${BACKUPS_DIR}/links-${code}.${backupStamp(now)}.broken`, '.json');
  await fs.writeBytes(backup, bytes);
  await fs.remove(pathOf(code));
  onBroken?.({ code, backup });
  return emptyLineLinks(code);
}

/** @param {Record<string, any>} o */
const sorted = (o) => Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]]));

/**
 * Backs the previous file up (the 10 newest kept), then writes with keys sorted for stable diffs.
 * @param {import('./fs.js').ProjectFs} fs @param {string} code @param {LineLinks} data @param {{ now?: Date }} [opts]
 */
export async function writeLineLinks(fs, code, data, { now = new Date() } = {}) {
  const old = await fs.readBytes(pathOf(code));
  if (old) {
    await fs.writeBytes(await uniqueBackupPath(fs, `${BACKUPS_DIR}/links-${code}.${backupStamp(now)}`, '.json'), old);
    await pruneBackups(fs, `links-${code}`, undefined, '.json');
  }
  await writeJson(fs, pathOf(code), { version: 1, line: code, links: sorted(data.links), snaps: sorted(data.snaps),
    ...(data.patterns && Object.keys(data.patterns).length ? { patterns: sorted(data.patterns) } : {}) });
}

/** With the line (deleteRoute): backed up as `.deleted.json`. @param {import('./fs.js').ProjectFs} fs @param {string} code @param {{ now?: Date }} [opts] */
export async function deleteLineLinks(fs, code, { now = new Date() } = {}) {
  const old = await fs.readBytes(pathOf(code));
  if (old === null) return;
  await fs.writeBytes(await uniqueBackupPath(fs, `${BACKUPS_DIR}/links-${code}.${backupStamp(now)}.deleted`, '.json'), old);
  await fs.remove(pathOf(code));
}

/** Follows a line file renamed by repairFileNames. @param {import('./fs.js').ProjectFs} fs @param {string} from @param {string} to */
export async function renameLineLinks(fs, from, to) {
  if (from === to) return;
  const text = await readText(fs, pathOf(from));
  if (text === null || (await fs.readBytes(pathOf(to))) !== null) return;
  let value;
  try { value = { ...JSON.parse(text), line: to }; } catch { value = null; }
  if (value) await writeJson(fs, pathOf(to), value);
  else await fs.writeBytes(pathOf(to), /** @type {Uint8Array} */ (await fs.readBytes(pathOf(from))));
  await fs.remove(pathOf(from));
}

/** Every line's links, by code. A file that cannot be read is moved to the backups and reported through `onBroken`. @param {import('./fs.js').ProjectFs} fs @param {{ onBroken?: BrokenReport }} [opts] @returns {Promise<Map<string, LineLinks>>} */
export async function readAllLinks(fs, { onBroken } = {}) {
  /** @type {Map<string, LineLinks>} */
  const out = new Map();
  const names = (await fs.list(LINKS_DIR)).filter((e) => e.kind === 'file' && e.name.endsWith('.json')).map((e) => e.name).sort();
  for (const name of names) {
    const code = name.slice(0, -'.json'.length);
    try {
      out.set(code, await readLineLinks(fs, code, { onBroken }));
    } catch (e) {
      throw new Error(`${LINKS_DIR}/${name}: ${/** @type {Error} */ (e).message}`); // which file, so the message can say it
    }
  }
  return out;
}
