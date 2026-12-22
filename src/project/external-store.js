// External NeTEx datasets held by the project (backlog 163, spec §1): zips in data/external/, and which are exported in
// data/external-datasets.json. Nepos never writes inside a zip. Reading never throws into the export: a dataset's problems are
// issues on that dataset only.
import { EXTERNAL_DIR, EXTERNAL_FILE, BACKUPS_DIR, writeJsonBackedUp, uniqueBackupPath, backupStamp } from './layout.js';
import { readText } from './fs.js';
import { openZip } from '../core/import/zip.js';
import { readExternal } from '../core/netex/external.js';

/**
 * @typedef {{ name: string, exported: boolean, dataset: import('../core/netex/external.js').ExternalDataset | null }} ExternalEntry
 * @typedef {{ exported?: boolean, merge?: Record<string, Record<string, string>> }} StoredDataset what data/external-datasets.json keeps per zip: the switch, and the user's picks for the
 *   organisations Nepos and the dataset both hold (spec §4; an entry per id, `{}` is a merge with nothing to pick)
 */

/**
 * @param {import('./fs.js').ProjectFs} fs
 * @returns {Promise<{ datasets: Record<string, StoredDataset>, unreadable: boolean }>}
 */
export async function readExternalSettings(fs) {
  try {
    const text = await readText(fs, EXTERNAL_FILE);
    if (text === null) return { datasets: {}, unreadable: false };
    const v = JSON.parse(text);
    if (!v || typeof v !== 'object' || Array.isArray(v) || (v.datasets && typeof v.datasets !== 'object')) return { datasets: {}, unreadable: true };
    return { datasets: v.datasets ?? {}, unreadable: false };
  } catch {
    return { datasets: {}, unreadable: true };
  }
}

/**
 * @param {import('./fs.js').ProjectFs} fs
 * @param {{ datasets: Record<string, StoredDataset> }} settings
 */
export async function writeExternalSettings(fs, settings) {
  await writeJsonBackedUp(fs, EXTERNAL_FILE, 'external-datasets', { datasets: settings.datasets });
}

/**
 * Switch one dataset on or off for the export.
 * @param {import('./fs.js').ProjectFs} fs
 * @param {string} name the zip's file name
 * @param {boolean} exported
 */
export async function setExternalExported(fs, name, exported) {
  const s = await readExternalSettings(fs);
  await writeExternalSettings(fs, { datasets: { ...s.datasets, [name]: { ...s.datasets[name], exported } } });
}

/** @param {unknown} v @returns {Record<string, Record<string, string>>} */
const mergeOf = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? /** @type {Record<string, Record<string, string>>} */ (v) : {});

/**
 * Save the merge of organisations for one dataset (part 2): the ids given are added to, or replace, what is stored; the other ids and
 * the switch stay.
 * @param {import('./fs.js').ProjectFs} fs
 * @param {string} name the zip's file name
 * @param {Record<string, Record<string, string>>} merge id → the user's pick per clashing field
 */
export async function setExternalMerge(fs, name, merge) {
  const s = await readExternalSettings(fs);
  const entry = s.datasets[name] ?? {};
  await writeExternalSettings(fs, { datasets: { ...s.datasets, [name]: { ...entry, merge: { ...mergeOf(entry.merge), ...merge } } } });
}

/** The zips of data/external/, by name; [] when the folder is missing or cannot be listed. @param {import('./fs.js').ProjectFs} fs */
async function zipNames(fs) {
  try {
    return (await fs.list(EXTERNAL_DIR)).filter((e) => e.kind === 'file' && /\.zip$/i.test(e.name)).map((e) => e.name).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  } catch {
    return [];
  }
}

/**
 * Every zip of data/external/ read and checked. With `onlyExported` (the export), a zip switched to Not exported is not read at all.
 * No zips: nothing else is read (not even the settings).
 * @param {import('./fs.js').ProjectFs} fs
 * @param {string} codespace
 * @param {string} today YYYY-MM-DD
 * @param {{ onlyExported?: boolean }} [opts]
 * @returns {Promise<ExternalEntry[]>}
 */
export async function loadExternal(fs, codespace, today, { onlyExported = false } = {}) {
  const names = await zipNames(fs);
  if (!names.length) return [];
  const settings = await readExternalSettings(fs);
  /** @type {ExternalEntry[]} */
  const out = [];
  for (const name of names) {
    const exported = settings.datasets[name]?.exported !== false;
    if (onlyExported && !exported) { out.push({ name, exported, dataset: null }); continue; }
    const dataset = await readOne(fs, name, codespace, today);
    dataset.merge = mergeOf(settings.datasets[name]?.merge);
    out.push({ name, exported, dataset });
  }
  return out;
}

/** @param {import('./fs.js').ProjectFs} fs @param {string} name @param {string} codespace @param {string} today */
async function readOne(fs, name, codespace, today) {
  /** @param {string} detail */
  const unreadable = (detail) => /** @type {import('../core/netex/external.js').ExternalDataset} */ ({ name, files: [], version: '', lines: [], period: null, ids: new Map(), fileIds: new Map(), issues: [{ level: 'error', code: 'ext-unreadable', dataset: name, detail }] });
  try {
    const bytes = await fs.readBytes(`${EXTERNAL_DIR}/${name}`);
    if (!bytes) return unreadable('missing');
    const zip = openZip(bytes);
    /** @type {{ name: string, bytes: Uint8Array }[]} */
    const entries = [];
    // macOS adds a __MACOSX/ folder and ._ files (binary) when it zips: not part of the dataset
    for (const n of zip.names) if (/\.xml$/i.test(n) && !/(^|[\\/])(__MACOSX[\\/]|\._)/.test(n)) entries.push({ name: n, bytes: await zip.read(n) });
    return readExternal(name, entries, codespace, today);
  } catch (e) {
    return unreadable(e instanceof Error ? e.message : String(e));
  }
}

/**
 * Copy a zip into the project (a name already there is replaced; the caller has asked and backed up).
 * @param {import('./fs.js').ProjectFs} fs
 * @param {string} name
 * @param {Uint8Array} bytes
 */
export async function addExternal(fs, name, bytes) {
  const safe = name.split(/[\\/]/).pop() ?? name;
  await fs.writeBytes(`${EXTERNAL_DIR}/${safe}`, bytes);
  return safe;
}

/**
 * Take a zip out of the project: it moves to data/backups/external/<stamp>-<name>, never deleted.
 * @param {import('./fs.js').ProjectFs} fs
 * @param {string} name
 * @param {Date} [now]
 */
export async function removeExternal(fs, name, now = new Date()) {
  const bytes = await fs.readBytes(`${EXTERNAL_DIR}/${name}`);
  if (bytes) {
    const base = name.replace(/\.zip$/i, '');
    await fs.writeBytes(await uniqueBackupPath(fs, `${BACKUPS_DIR}/external/${backupStamp(now)}-${base}`, '.zip'), bytes);
    await fs.remove(`${EXTERNAL_DIR}/${name}`);
  }
  const s = await readExternalSettings(fs);
  if (name in s.datasets) {
    const { [name]: _gone, ...rest } = s.datasets;
    await writeExternalSettings(fs, { datasets: rest });
  }
}

/** Is there a zip of this name in the project? (the folder is asked, not a list read earlier) @param {import('./fs.js').ProjectFs} fs @param {string} name */
export async function hasExternal(fs, name) {
  const safe = name.split(/[\\/]/).pop() ?? name;
  return (await fs.readBytes(`${EXTERNAL_DIR}/${safe}`)) !== null;
}

/** Back up a zip about to be replaced by one of the same name. @param {import('./fs.js').ProjectFs} fs @param {string} name @param {Date} [now] */
export async function backupExternal(fs, name, now = new Date()) {
  const bytes = await fs.readBytes(`${EXTERNAL_DIR}/${name}`);
  if (!bytes) return;
  await fs.writeBytes(await uniqueBackupPath(fs, `${BACKUPS_DIR}/external/${backupStamp(now)}-${name.replace(/\.zip$/i, '')}`, '.zip'), bytes);
}
