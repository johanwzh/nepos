// Reading, checking and upgrading one external NeTEx dataset (backlog 163, spec §2 and §5). Pure: text in, text and issues out.
// The dataset's text is never re-serialised; everything here works on the original string.
import { NETEX_PROFILE } from './xml.js';

/**
 * @typedef {{ level: 'error' | 'warning', code: string, dataset: string, detail?: string, file?: string }} ExternalIssue
 * @typedef {{ name: string, text: string, common: boolean, version: string }} ExternalFile
 * @typedef {{ id: string, publicCode: string, name: string, file: string }} ExternalLine
 * @typedef {{ name: string, files: ExternalFile[], version: string, lines: ExternalLine[], period: { from: string, to: string } | null,
 *   ids: Map<string, { el: string, file: string, common: boolean }>, fileIds: Map<string, { id: string, el: string }[]>, issues: ExternalIssue[],
 *   merge?: Record<string, Record<string, string>> }} ExternalDataset
 */

/** Every code the external checks can give; each has a text 'chk:<code>' in both languages. */
export const EXTERNAL_CODES = [
  'ext-unreadable', 'ext-empty', 'ext-duplicate-file', 'ext-not-netex', 'ext-version', 'ext-upgraded', 'ext-encoding', 'ext-duplicate',
  'ext-codespace', 'ext-unresolved', 'ext-expired', 'ext-line-clash', 'ext-clash', 'ext-clash-datasets', 'ext-same-org', 'ext-public-code',
  'ext-conflict', 'ext-unsupported', 'ext-defaults', 'ext-merge',
];

/**
 * Elements Antu does not require to be unique (copied from netex-validator-java `NetexIdUniquenessValidator.DEFAULT_IGNORABLE_ELEMENTS`,
 * references/netex-validator-java-main/src/main/java/org/entur/netex/validation/validator/id/NetexIdUniquenessValidator.java).
 * Nepos's own export repeats these in its line files.
 */
export const ANTU_EXEMPT = new Set([
  'ResourceFrame', 'SiteFrame', 'CompositeFrame', 'TimetableFrame', 'ServiceFrame', 'ServiceCalendarFrame', 'VehicleScheduleFrame',
  'Block', 'RoutePoint', 'PointProjection', 'ScheduledStopPoint', 'PassengerStopAssignment', 'NoticeAssignment',
  'ServiceLinkInJourneyPattern', 'ServiceFacilitySet', 'AvailabilityCondition',
]);

/** A start tag: name without prefix, and its attribute text (a `>` inside quotes does not end it). */
const TAG = /<(?:[\w-]+:)?([\w-]+)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
const ATTR = /\s([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

/**
 * @param {string} attrs the text after the element name
 * @returns {Map<string, string>}
 */
function attrMap(attrs) {
  /** @type {Map<string, string>} */
  const m = new Map();
  for (const a of attrs.matchAll(ATTR)) m.set(a[1], a[2] ?? a[3]);
  return m;
}

/**
 * Every `id` attribute (not `gml:id`), any attribute order, either quote style. `Codespace` elements are skipped: their id
 * is the codespace's short name, written in every file by every producer, not a NeTEx object id.
 * @param {string} xml
 * @returns {{ id: string, el: string }[]}
 */
export function scanIds(xml) {
  /** @type {{ id: string, el: string }[]} */
  const out = [];
  for (const m of xml.matchAll(TAG)) {
    if (m[1] === 'Codespace' || !m[2].includes('id')) continue;
    const id = attrMap(m[2]).get('id');
    if (id !== undefined) out.push({ id, el: m[1] });
  }
  return out;
}

/**
 * Every `ref` attribute, and whether the same element carries a `version`.
 * @param {string} xml
 * @returns {{ ref: string, el: string, versioned: boolean }[]}
 */
export function scanRefs(xml) {
  /** @type {{ ref: string, el: string, versioned: boolean }[]} */
  const out = [];
  for (const m of xml.matchAll(TAG)) {
    if (!m[2].includes('ref')) continue;
    const a = attrMap(m[2]);
    const ref = a.get('ref');
    if (ref !== undefined) out.push({ ref, el: m[1], versioned: a.has('version') });
  }
  return out;
}

/** The PublicationDelivery's version attribute, or null when the file has none. @param {string} xml */
export function deliveryVersion(xml) {
  for (const m of xml.matchAll(TAG)) if (m[1] === 'PublicationDelivery') return attrMap(m[2]).get('version') ?? null;
  return null;
}

/** @param {string} s */
const unxml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
/** First child text of a given name inside an element's inner text. @param {string} inner @param {string} tag */
const childText = (inner, tag) => { const m = new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(inner); return m ? unxml(m[1].trim()) : ''; };

/**
 * @param {string} xml
 * @param {string} file
 * @returns {ExternalLine[]}
 */
export function scanLines(xml, file) {
  /** @type {ExternalLine[]} */
  const out = [];
  for (const m of xml.matchAll(TAG)) {
    if ((m[1] !== 'Line' && m[1] !== 'FlexibleLine') || m[2].endsWith('/')) continue;
    const id = attrMap(m[2]).get('id');
    if (id === undefined) continue;
    const start = (m.index ?? 0) + m[0].length;
    const end = xml.indexOf(`</${m[0].slice(1).split(/[\s>]/)[0]}>`, start);
    const inner = xml.slice(start, end < 0 ? start : end);
    out.push({ id, publicCode: childText(inner, 'PublicCode'), name: childText(inner, 'Name'), file });
  }
  return out;
}

/** The dates of a file: every OperatingDay's CalendarDate, and the From/To dates of its AvailabilityConditions and OperatingPeriods. @param {string} xml @returns {string[]} */
export function datesOf(xml) {
  /** @type {string[]} */
  const out = [];
  for (const m of xml.matchAll(/<CalendarDate>\s*(\d{4}-\d\d-\d\d)/g)) out.push(m[1]);
  for (const b of xml.matchAll(/<(AvailabilityCondition|OperatingPeriod|UicOperatingPeriod)\b[^>]*>([\s\S]*?)<\/\1>/g)) {
    for (const d of b[2].matchAll(/<(?:FromDate|ToDate)>\s*(\d{4}-\d\d-\d\d)/g)) out.push(d[1]);
  }
  return out;
}

/** @param {string} name */
const baseName = (name) => name.split('/').pop() ?? name;

/** One issue per code: the first detail and a count, so a bad zip does not give 10 000 rows. @param {ExternalIssue[]} issues @param {Map<string, { first: string, n: number, level: 'error' | 'warning' }>} groups @param {string} dataset */
function flush(issues, groups, dataset) {
  for (const [code, g] of groups) issues.push({ level: g.level, code, dataset, detail: g.n > 1 ? `${g.first} (+${g.n - 1})` : g.first });
}

/**
 * Read one dataset's files and check them on their own (spec §2).
 * @param {string} name the dataset's name (its zip file name)
 * @param {{ name: string, bytes?: Uint8Array, text?: string }[]} entries every .xml entry; a `text` is taken as UTF-8
 * @param {string} codespace the project's codespace
 * @param {string} today YYYY-MM-DD
 * @returns {ExternalDataset}
 */
export function readExternal(name, entries, codespace, today) {
  const CS = codespace.toUpperCase();
  /** @type {ExternalIssue[]} */
  const issues = [];
  /** @type {Map<string, { first: string, n: number, level: 'error' | 'warning' }>} */
  const groups = new Map();
  /** @param {string} code @param {string} detail @param {'error' | 'warning'} [level] */
  const group = (code, detail, level = 'error') => { const g = groups.get(code); if (g) g.n++; else groups.set(code, { first: detail, n: 1, level }); };
  /** @param {string} code @param {string} [detail] @param {'error' | 'warning'} [level] */
  const single = (code, detail, level = 'error') => issues.push({ level, code, dataset: name, ...(detail ? { detail } : {}) });

  /** @type {ExternalFile[]} */
  const files = [];
  const seen = new Set();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const xmls = entries.filter((e) => /\.xml$/i.test(e.name));
  if (!xmls.length) single('ext-empty');
  for (const e of xmls) {
    const fname = baseName(e.name);
    if (seen.has(fname)) { single('ext-duplicate-file', fname); continue; }
    seen.add(fname);
    let text;
    try {
      text = e.text ?? decoder.decode(e.bytes ?? new Uint8Array());
    } catch {
      group('ext-encoding', fname);
      continue;
    }
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    const enc = /^\s*<\?xml[^>]*\sencoding\s*=\s*["']([^"']+)["']/i.exec(text);
    if (enc && !/^utf-?8$/i.test(enc[1])) { group('ext-encoding', fname); continue; }
    const version = deliveryVersion(text);
    if (version === null) { single('ext-not-netex', fname); continue; }
    const [major, profile] = version.split(':');
    if ((major !== '1.15' && major !== '1.16') || profile !== 'NO-NeTEx-networktimetable') { group('ext-version', `${fname}: ${version}`); continue; }
    files.push({ name: fname, text, common: fname.startsWith('_'), version });
  }

  /** @type {Map<string, { el: string, file: string, common: boolean }>} */
  const ids = new Map();
  const perFile = new Map(files.map((f) => [f.name, scanIds(f.text)]));
  for (const f of files) {
    for (const { id, el } of perFile.get(f.name) ?? []) {
      if (!id.startsWith(`${CS}:`) && !id.startsWith('NOG:')) group('ext-codespace', id);
      const was = ids.get(id);
      if (was) {
        // Antu's own exemption: the same id in two files is fine for these elements when one of them is a line file
        const exempt = ANTU_EXEMPT.has(el) && was.file !== f.name && (!f.common || !was.common);
        if (!exempt) group('ext-duplicate', id);
        continue;
      }
      ids.set(id, { el, file: f.name, common: f.common });
    }
  }
  // Every reference into the project's codespace resolves in the dataset's common files or the file itself
  const commonIds = new Set(files.filter((f) => f.common).flatMap((f) => (perFile.get(f.name) ?? []).map((x) => x.id)));
  for (const f of files) {
    const own = new Set((perFile.get(f.name) ?? []).map((x) => x.id));
    for (const r of scanRefs(f.text)) if (r.ref.startsWith(`${CS}:`) && !own.has(r.ref) && !commonIds.has(r.ref)) group('ext-unresolved', `${r.ref} (${f.name})`);
  }

  const lines = files.flatMap((f) => scanLines(f.text, f.name));
  const dates = files.flatMap((f) => datesOf(f.text)).sort();
  const period = dates.length ? { from: dates[0], to: dates[dates.length - 1] } : null;
  if (period && period.to < today) single('ext-expired', period.to, 'warning');
  if (files.some((f) => f.version.startsWith('1.15'))) single('ext-upgraded', undefined, 'warning');
  flush(issues, groups, name);
  const order = new Map(EXTERNAL_CODES.map((c, i) => [c, i]));
  issues.sort((a, b) => (a.level === b.level ? 0 : a.level === 'error' ? -1 : 1) || (order.get(a.code) ?? 0) - (order.get(b.code) ?? 0));
  const version = files.find((f) => f.version.startsWith('1.15'))?.version ?? files[0]?.version ?? '';
  return { name, files, version, lines, period, ids, fileIds: perFile, issues };
}

/**
 * 1.15 → 1.16, only what the profile needs (spec §5): the delivery's version, and in each DatedServiceJourney every
 * `DatedServiceJourneyRef` becomes one `replacedJourneys/DatedVehicleJourneyRef`, placed after the `ServiceJourneyRef`.
 * A 1.16 file comes back as the same string; everything else is byte for byte.
 * @param {string} text
 */
export function upgradeTo116(text) {
  const version = deliveryVersion(text);
  if (version === null || version.startsWith('1.16')) return text;
  // The version attribute of the PublicationDelivery start tag only
  let out = text;
  for (const m of text.matchAll(TAG)) {
    if (m[1] !== 'PublicationDelivery') continue;
    const tag = m[0].replace(/(\sversion\s*=\s*)(?:"[^"]*"|'[^']*')/, `$1"${NETEX_PROFILE}"`);
    out = text.slice(0, m.index) + tag + text.slice((m.index ?? 0) + m[0].length);
    break;
  }
  return out.replace(/(<DatedServiceJourney\b(?:[^>"']|"[^"]*"|'[^']*')*(?<!\/)>)([\s\S]*?)(<\/DatedServiceJourney>)/g, (all, open, inner, close) => {
    const refs = [...inner.matchAll(/[ \t]*<DatedServiceJourneyRef\b((?:[^>"']|"[^"]*"|'[^']*')*?)(?:\/>|>\s*<\/DatedServiceJourneyRef>)\r?\n?/g)];
    if (!refs.length) return all;
    let rest = inner;
    for (const r of refs) rest = rest.replace(r[0], '');
    const eol = inner.includes('\r\n') ? '\r\n' : '\n';
    const indentOf = (/** @type {string} */ tag) => { const m = new RegExp(`([ \\t]*)<${tag}\\b`).exec(rest); return m ? m[1] : ''; };
    const ind = indentOf('ServiceJourneyRef') || indentOf('OperatingDayRef');
    const kid = ind ? ind + (ind.includes('\t') ? '\t' : '  ') : '';
    const nl = ind || rest.includes('\n') ? eol : '';
    const block = `${ind}<replacedJourneys>${nl}${refs.map((r) => `${kid}<DatedVehicleJourneyRef${r[1].replace(/\s+$/, '')}/>`).join(nl)}${nl}${ind}</replacedJourneys>${nl}`;
    const sj = /<ServiceJourneyRef\b(?:[^>"']|"[^"]*"|'[^']*')*?(?:\/>|>[\s\S]*?<\/ServiceJourneyRef>)[ \t]*\r?\n?/.exec(rest);
    if (sj) {
      const at = (sj.index ?? 0) + sj[0].length;
      return open + rest.slice(0, at) + block + rest.slice(at) + close;
    }
    const od = new RegExp('[ \\t]*<OperatingDayRef\\b').exec(rest);
    const at = od ? (od.index ?? 0) : 0;
    return open + rest.slice(0, at) + block + rest.slice(at) + close;
  });
}
