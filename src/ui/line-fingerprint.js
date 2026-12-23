// A line's fingerprint for "changed since its last export" (Oversikt, review 37): its ERN text AND what the export reads for it
// besides the text — its calendars' days, its branding, its vehicles, the organisations it names and its routed links. The text holds
// only their ids (#KAL, #MRK, #TTC, #SEK), so a change to the thing itself left the line "as exported". Records written by earlier versions
// (no v) are compared by the text alone, as they always were. The one function Oversikt and the export page both use.
import { app } from './state.js';
import { lineState } from './line-info.js';
import { lineErn } from './line-text.js';
import { textHash } from '../core/hash.js';

/** The fingerprint's version, written to the export record (absent: the text alone). */
export const FINGERPRINT_V = 2;

/** @type {WeakMap<object, string>} a line state → the hash of its ERN text (parsing a saved line again is what costs) */
const texts = new WeakMap();
/** @type {WeakMap<object, string>} a line's saved links → their hash */
const linkHashes = new WeakMap();

/** What the export reads for the line besides its text, as one string. @param {string} code @param {any} rs */
function extras(code, rs) {
  const calendarIds = new Set(/** @type {string[]} */ ((rs.periods ?? []).flatMap((/** @type {any} */ p) => p.calendarIds ?? [])));
  const vehicleNames = new Set();
  for (const g of Object.values(rs.grids ?? {})) for (const c of /** @type {any} */ (g).cols ?? []) if (c.vehicle) vehicleNames.add(String(c.vehicle));
  const orgIds = new Set([...(rs.sek ?? []).map((/** @type {any} */ s) => s.orgId), ...(rs.tableSets ?? []).map((/** @type {any} */ s) => s.operator)].filter(Boolean));
  const links = app.lineLinks.get(code);
  let linkHash = '';
  if (links) {
    if (!linkHashes.has(links)) linkHashes.set(links, textHash(JSON.stringify(links.links ?? {})));
    linkHash = /** @type {string} */ (linkHashes.get(links));
  }
  return JSON.stringify({
    calendars: (app.calendars ?? []).filter((c) => calendarIds.has(c.id)),
    branding: (app.brandings ?? []).find((b) => b.id === rs.brandingId) ?? null,
    vehicles: (app.vehicles ?? []).filter((v) => vehicleNames.has(String(v.name))),
    orgs: (app.orgs ?? []).filter((c) => (c.authority && orgIds.has(c.authority.id)) || (c.operator && orgIds.has(c.operator.id))),
    links: linkHash,
  });
}

/**
 * @param {string} code @param {any} [rs] the line's state now (default: the saved line's)
 * @returns {{ hash: string, text: string }} hash: the full fingerprint (record v 2); text: the ERN text alone (older records)
 */
export function lineFingerprint(code, rs = lineState(code)) {
  if (!rs) return { hash: '', text: '' };
  let text = texts.get(rs);
  if (text == null) { text = textHash(lineErn(code, rs)); texts.set(rs, text); }
  return { hash: textHash(`${text}|${extras(code, rs)}`), text };
}
