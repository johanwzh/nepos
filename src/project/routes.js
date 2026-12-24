import { ROUTES_DIR, BACKUPS_DIR, backupStamp, uniqueBackupPath, pruneBackups } from './layout.js';
import { encodeWin1252, decodeWin1252, fileText } from '../core/ern/win1252.js';
import { compareRouteCodes } from '../core/route-codes.js';
import { deleteLineLinks } from './links-store.js';

/**
 * Route codes in the project, from data/routes/*.txt. Numeric codes come first in numeric order.
 * @param {import('./fs.js').ProjectFs} fs
 * @returns {Promise<string[]>}
 */
export async function listRoutes(fs) {
  return (await fs.list(ROUTES_DIR))
    // Only the exact '.txt' Nepos writes: a '12.TXT' would be read and saved under different names.
    .filter((e) => e.kind === 'file' && e.name.endsWith('.txt'))
    .map((e) => e.name.slice(0, -4))
    .sort(compareRouteCodes);
}

/**
 * @param {import('./fs.js').ProjectFs} fs
 * @param {string} code
 * @returns {Promise<string | null>}
 */
export async function readRoute(fs, code) {
  const bytes = await fs.readBytes(`${ROUTES_DIR}/${code}.txt`);
  return bytes === null ? null : decodeWin1252(bytes);
}

/**
 * When a line file was last saved (milliseconds), null when it is missing or the folder does not say (the message about two files with the same IDs gives it).
 * @param {import('./fs.js').ProjectFs} fs @param {string} code @returns {Promise<number | null>}
 */
export async function routeSavedAt(fs, code) {
  try { return (await fs.modified?.(`${ROUTES_DIR}/${code}.txt`)) ?? null; } catch { return null; }
}

/** @param {Uint8Array} a @param {Uint8Array} b */
function sameBytes(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/**
 * Save a route, backing up the previous version first (not with `backup: false`: the list's flag switches, 2.5).
 * @param {import('./fs.js').ProjectFs} fs
 * @param {string} code
 * @param {string} text ERN text
 * @param {{ now?: Date, backup?: boolean }} [opts]
 */
export async function writeRoute(fs, code, text, { now = new Date(), backup = true } = {}) {
  const path = `${ROUTES_DIR}/${code}.txt`;
  const existing = await fs.readBytes(path);
  const bytes = encodeWin1252(fileText(text)); // a letter in two parts is saved as the one letter
  if (existing !== null && sameBytes(existing, bytes)) return; // nothing changed: no backup (it would push out the older versions) and no write
  if (backup && existing !== null && existing.length > 0) {
    await fs.writeBytes(await uniqueBackupPath(fs, `${BACKUPS_DIR}/${code}.${backupStamp(now)}`, '.txt'), existing);
    await pruneBackups(fs, code); // the 10 newest per line (user 2026-10-24)
  }
  await fs.writeBytes(path, bytes);
}

/**
 * Delete a route file, backing it up first.
 * @param {import('./fs.js').ProjectFs} fs
 * @param {string} code
 * @param {{ now?: Date }} [opts]
 */
export async function deleteRoute(fs, code, { now = new Date() } = {}) {
  const path = `${ROUTES_DIR}/${code}.txt`;
  const existing = await fs.readBytes(path);
  if (existing === null) return;
  await fs.writeBytes(await uniqueBackupPath(fs, `${BACKUPS_DIR}/${code}.${backupStamp(now)}.deleted`, '.txt'), existing);
  await fs.remove(path);
  await deleteLineLinks(fs, code, { now }); // a line's links go with it (2.6)
}
