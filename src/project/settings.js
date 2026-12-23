import { readText, writeJson } from './fs.js';
import { SETTINGS_FILE, SECRETS_FILE } from './layout.js';

// Personal settings live in private/, never in data/ (spec §5).
export const DEFAULT_SETTINGS = Object.freeze({
  lang: 'no',
  theme: 'system',
  clientName: '',
  geocoderUrl: 'https://api.entur.io/geocoder/v3',
  stopPlacesUrl: 'https://api.entur.io/stop-places/v1/read',
  exportAsZip: true,
  /** write the fare products into the export (_fares.xml); opt-in */
  exportFares: false,
  /** show the Quays' private codes beside the stop names (View menu) */
  showPrivateCode: false,
  // The map (2.3): a MapLibre style URL; empty = OpenFreeMap Positron / Dark (core/map-style.js).
  mapStyleUrl: '',
  /** the map layer when no style URL is set (2.5): today's vector map, OpenStreetMap or aerial */
  mapLayer: 'vector',
  // Before 2.3: a raster tile URL with {z}/{x}/{y}. A custom one still works, as a raster style.
  tileUrl: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  tileAttribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  // Routing (2.6): the published road graph tiles (nepos-tiles), cached in the project's cache/routing/road/.
  routingTilesUrl: 'https://johanwzh.github.io/nepos-tiles/',
  /** Automatic routing (routing editor, 2026-10-31): Ruting offers Update all, which routes and accepts every pattern */
  autoRoute: false,
});

/**
 * The service addresses a project file can set. A project folder from someone else must not point the lookups at its own server
 * (review 59, F-3): an address is https, or a server on this computer; anything else is put back to the default.
 * @type {Record<string, string>}
 */
const ADDRESSES = { geocoderUrl: DEFAULT_SETTINGS.geocoderUrl, stopPlacesUrl: DEFAULT_SETTINGS.stopPlacesUrl, routingTilesUrl: DEFAULT_SETTINGS.routingTilesUrl,
  tileUrl: DEFAULT_SETTINGS.tileUrl, mapStyleUrl: '' };

/** @param {unknown} v @returns {boolean} */
function safeAddress(v) {
  if (typeof v !== 'string') return false;
  try {
    const u = new URL(v.replace(/\{[a-z]\}/g, '0'));
    if (u.protocol === 'https:') return true;
    return u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '[::1]' || u.hostname.endsWith('.localhost'));
  } catch { return false; }
}

/** @type {Record<string, string[]>} */
const ALLOWED = { lang: ['no', 'en'], theme: ['system', 'light', 'dark'], mapLayer: ['vector', 'osm', 'aerial'] };

/**
 * Read a JSON object file. Missing → null; unreadable or not an object → 'unreadable'.
 * @param {import('./fs.js').ProjectFs} fs
 * @param {string} path
 */
async function readObject(fs, path) {
  const text = await readText(fs, path);
  if (text === null) return null;
  try {
    const value = JSON.parse(text);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : 'unreadable';
  } catch {
    return 'unreadable';
  }
}

/**
 * Settings with defaults filled in. Unknown keys are kept so settings from a newer Nepos survive.
 * `recovered` is true when the file was unreadable or had invalid values that were reset.
 * @param {import('./fs.js').ProjectFs} fs
 * @returns {Promise<{ settings: Record<string, any>, recovered: boolean }>}
 */
export async function readSettings(fs) {
  const stored = await readObject(fs, SETTINGS_FILE);
  if (stored === null) return { settings: { ...DEFAULT_SETTINGS }, recovered: false };
  if (stored === 'unreadable') return { settings: { ...DEFAULT_SETTINGS }, recovered: true };
  /** @type {Record<string, any>} */
  const settings = { ...DEFAULT_SETTINGS, ...stored };
  let recovered = false;
  for (const [key, allowed] of Object.entries(ALLOWED)) {
    if (!allowed.includes(settings[key])) {
      settings[key] = DEFAULT_SETTINGS[key];
      recovered = true;
    }
  }
  for (const [key, standard] of Object.entries(ADDRESSES)) {
    if (settings[key] === '' && key === 'mapStyleUrl') continue; // empty: the default map
    if (!safeAddress(settings[key])) { settings[key] = standard; recovered = true; }
  }
  if (typeof settings.showPrivateCode !== 'boolean') settings.showPrivateCode = DEFAULT_SETTINGS.showPrivateCode;
  if (typeof settings.exportFares !== 'boolean') settings.exportFares = DEFAULT_SETTINGS.exportFares;
  if (typeof settings.autoRoute !== 'boolean') settings.autoRoute = DEFAULT_SETTINGS.autoRoute;
  if (typeof settings.exportAsZip !== 'boolean') {
    settings.exportAsZip = DEFAULT_SETTINGS.exportAsZip;
    recovered = true;
  }
  return { settings, recovered };
}

/**
 * @param {import('./fs.js').ProjectFs} fs
 * @param {Record<string, any>} settings
 */
export async function writeSettings(fs, settings) {
  await writeJson(fs, SETTINGS_FILE, settings);
}

/**
 * @param {import('./fs.js').ProjectFs} fs
 * @returns {Promise<{ secrets: Record<string, any>, recovered: boolean }>}
 */
export async function readSecrets(fs) {
  const stored = await readObject(fs, SECRETS_FILE);
  if (stored === null) return { secrets: {}, recovered: false };
  if (stored === 'unreadable') return { secrets: {}, recovered: true };
  return { secrets: stored, recovered: false };
}

/**
 * @param {import('./fs.js').ProjectFs} fs
 * @param {Record<string, any>} secrets
 */
export async function writeSecrets(fs, secrets) {
  await writeJson(fs, SECRETS_FILE, secrets);
}
