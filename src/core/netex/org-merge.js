// Merging two records of one organisation (backlog 163 part 2, spec §4 "Merging an organisation"). Nepos's record and the
// dataset's record of the same Authority or Operator are put together field by field: what only one side has is filled in,
// the user picks a value only where both have one and they differ. The result is text built from the fields' own text, in the
// XSD's order, with Nepos's start tag and indentation. Nothing is parsed into a model and written back. Pure.
import { children, normalise } from './xml-slice.js';

/** The submode of a transport organisation is one element out of this choice (`AllSubmodeChoiceGroup`), between `PrimaryMode` and `ModeOfOperationRef`. */
export const SUBMODES = ['AirSubmode', 'BusSubmode', 'CoachSubmode', 'FunicularSubmode', 'MetroSubmode', 'TramSubmode', 'TelecabinSubmode', 'RailSubmode',
  'WaterSubmode', 'SnowAndIceSubmode', 'TaxiSubmode', 'SelfDriveSubmode'];
/** The fields of an `Authority` or `Operator` in the NeTEx 1.16 XSD's order (they are the same list for both): `OrganisationGroup`, then
 *  `TransportOrganisationGroup`, then (Authority only) `AuthorityGroup`. */
export const FIELD_ORDER = ['validityConditions', 'ValidBetween', 'alternativeTexts', 'keyList', 'Extensions', 'BrandingRef', 'PublicCode', 'PrivateCode',
  'CompanyNumber', 'ExternalOperatorRef', 'Name', 'ShortName', 'LegalName', 'TradingName', 'alternativeNames', 'Description', 'Remarks', 'Locale',
  'ContactDetails', 'PrivateContactDetails', 'OrganisationType', 'typesOfOrganisation', 'Status', 'ValidityPeriod', 'parts', 'ownResponsibilitySets',
  'delegatedResponsibilitySets', 'delegatedFrom', 'relatedOrganisations', 'CountryRef', 'Address', 'PrimaryMode', ...SUBMODES, 'ModeOfOperationRef',
  'OperatorActivities', 'CustomerServiceContactDetails', 'departments', 'otherModes', 'authorityTypes'];
/** The parts of `ContactDetails`, `PrivateContactDetails` and `CustomerServiceContactDetails` (`ContactStructure`), in the XSD's order. */
export const CONTACT_ORDER = ['ContactPerson', 'Email', 'Phone', 'Fax', 'Url', 'FurtherDetails', 'ContactRef'];
/** Validity limits: no limit means "always", so they are not information to fill in (spec §4). */
export const LIMITS = new Set(['validityConditions', 'ValidBetween', 'ValidityPeriod']);
/** Fields made of contact parts: compared and merged part by part, named `Field / Part`. */
export const NESTED = new Set(['ContactDetails', 'PrivateContactDetails', 'CustomerServiceContactDetails']);
/** Start-tag attributes that may differ: producers number and date things differently. */
const IGNORED_ATTRS = new Set(['id', 'version', 'created', 'changed', 'order']);

/**
 * @typedef {{ from: string | null, to: string | null }} Limit
 * @typedef {{ field: string, nepos: string | null, dataset: string | null, result: string | null, kind: 'filled' | 'limit' | 'clash',
 *   pick: 'nepos' | 'dataset' | null, limit?: { nepos: Limit | null, dataset: Limit | null, result: Limit | null } }} MergeRow
 * @typedef {import('./xml-slice.js').XmlChild} XmlChild
 * @typedef {{ text: string, by: Map<string, XmlChild[]> }} Side
 */

/** @param {string} name */
const localOf = (name) => name.slice(name.indexOf(':') + 1);
/** @param {string} s */
const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
/** The indentation of the line `pos` is on, when only whitespace precedes it there. @param {string} text @param {number} pos */
const indentAt = (text, pos) => { const ls = text.lastIndexOf('\n', pos - 1) + 1; const s = text.slice(ls, pos); return /^[ \t]*$/.test(s) ? s : null; };

/** A field element counts when it holds text, children or an attribute (a `…Ref`). @param {string} text @param {XmlChild} el */
const present = (text, el) => el.attrs.size > 0 || !!text.slice(el.innerStart, el.innerEnd).trim();

/** The children of an element, by local name, document order kept. @param {string} text @param {XmlChild[]} kids @returns {Side} */
function sideOf(text, kids) {
  /** @type {Map<string, XmlChild[]>} */
  const by = new Map();
  for (const k of kids) {
    if (!present(text, k)) continue;
    const list = by.get(k.local) ?? [];
    list.push(k);
    by.set(k.local, list);
  }
  return { text, by };
}

/** The text of the leaves of an element, a `…Ref` as its `ref`: what the user sees. @param {string} text @param {XmlChild} el @returns {string[]} */
function leaves(text, el) {
  const kids = children(text, el.innerStart, el.innerEnd);
  if (!kids.length) { const v = text.slice(el.innerStart, el.innerEnd).trim() || el.attrs.get('ref') || ''; return v ? [decode(v)] : []; }
  return kids.flatMap((k) => leaves(text, k));
}
/** @param {string} text @param {XmlChild[]} els */
const valueOf = (text, els) => els.flatMap((e) => leaves(text, e)).join(', ');
/** @param {string} text @param {XmlChild[]} els */
const normOf = (text, els) => els.map((e) => normalise(text, e.start, e.end)).join('');
/** @param {Side} side @param {XmlChild[]} els */
const slices = (side, els) => els.map((e) => side.text.slice(e.start, e.end));

/** The start and end tag of an element as written; a self-closing one becomes an open and a close tag. @param {string} text @param {XmlChild} el @returns {[string, string]} */
function openClose(text, el) {
  const open = text.slice(el.start, el.innerStart);
  if (el.innerStart === el.innerEnd && open.endsWith('/>')) return [`${open.slice(0, -2).replace(/\s+$/, '')}>`, `</${el.name}>`];
  return [open, text.slice(el.innerEnd, el.end)];
}

/** `FromDate` and `ToDate` of a validity limit's text. @param {string} text @param {XmlChild[]} els @returns {Limit} */
function limitOf(text, els) {
  const s = els.map((e) => text.slice(e.start, e.end)).join('');
  /** @param {string} tag */
  const pick = (tag) => decode(new RegExp(`<(?:[\\w.-]+:)?${tag}\\b[^>]*>([^<]*)</`).exec(s)?.[1]?.trim() ?? '') || null;
  return { from: pick('FromDate'), to: pick('ToDate') };
}

/**
 * One `ValidBetween` on each side, each with only FromDate and ToDate: the widest of the two (spec §4). Null when the two are not
 * of that simple kind (then they are a clash like any other pair).
 * @param {Side} o @param {XmlChild} oe @param {Side} g @param {XmlChild} ge @param {string} ind
 * @returns {{ text: string | null, result: Limit | null } | null}
 */
function widen(o, oe, g, ge, ind) {
  /** @param {Side} side @param {XmlChild} el */
  const parts = (side, el) => {
    const kids = children(side.text, el.innerStart, el.innerEnd);
    if (kids.some((k) => k.local !== 'FromDate' && k.local !== 'ToDate') || kids.filter((k) => k.local === 'FromDate').length > 1 || kids.filter((k) => k.local === 'ToDate').length > 1) return null;
    /** @param {string} tag */
    const one = (tag) => { const k = kids.find((x) => x.local === tag); return k ? { val: side.text.slice(k.innerStart, k.innerEnd).trim(), slice: side.text.slice(k.start, k.end) } : null; };
    return { from: one('FromDate'), to: one('ToDate') };
  };
  const a = parts(o, oe), b = parts(g, ge);
  if (!a || !b) return null;
  // an end one side leaves open stays open; otherwise the earlier from, the later to (Nepos's on a tie)
  const from = a.from && b.from ? (b.from.val.slice(0, 10) < a.from.val.slice(0, 10) ? b.from : a.from) : null;
  const to = a.to && b.to ? (b.to.val.slice(0, 10) > a.to.val.slice(0, 10) ? b.to : a.to) : null;
  if (!from && !to) return { text: null, result: null };
  const [open, close] = openClose(o.text, oe);
  const lines = [from, to].filter(Boolean).map((x) => `\n${ind}  ${/** @type {NonNullable<typeof x>} */ (x).slice}`).join('');
  return { text: `${open}${lines}\n${ind}${close}`, result: { from: from ? decode(from.val) : null, to: to ? decode(to.val) : null } };
}

/**
 * The fields of one level (the record, or a `ContactDetails`): rows for what differs, the text parts for the merged record.
 * @param {string[]} order @param {Side | null} o @param {Side | null} g @param {string} prefix @param {Record<string, string>} picks @param {string} ind
 * @returns {{ rows: MergeRow[], out: string[], blocked: boolean, unknown: string | null }}
 */
function level(order, o, g, prefix, picks, ind) {
  /** @type {MergeRow[]} */
  const rows = [];
  /** @type {string[]} */
  const out = [];
  let blocked = false;
  /** @type {string | null} */
  let unknown = null;
  for (const side of [o, g]) for (const name of side?.by.keys() ?? []) if (!order.includes(name)) unknown ??= `${prefix}${name}`;
  // the submode is a choice: two different ones cannot both go into the record
  if (!unknown && prefix === '') {
    const modes = new Set(SUBMODES.filter((m) => o?.by.has(m) || g?.by.has(m)));
    if (modes.size > 1) unknown = [...modes][1];
  }
  if (unknown) return { rows, out, blocked: true, unknown };
  /** @param {string} field @returns {'nepos' | 'dataset' | null} */
  const pickOf = (field) => (picks[field] === 'nepos' || picks[field] === 'dataset' ? picks[field] : null);
  for (const name of order) {
    const oe = o?.by.get(name) ?? [];
    const ge = g?.by.get(name) ?? [];
    if (!oe.length && !ge.length) continue;
    const field = `${prefix}${name}`;
    if (o && g && oe.length && ge.length && normOf(o.text, oe) === normOf(g.text, ge)) { out.push(...slices(o, oe)); continue; }
    if (NESTED.has(name) && prefix === '' && oe.length <= 1 && ge.length <= 1) {
      const sub = level(CONTACT_ORDER, o && oe[0] ? sideOf(o.text, children(o.text, oe[0].innerStart, oe[0].innerEnd)) : null,
        g && ge[0] ? sideOf(g.text, children(g.text, ge[0].innerStart, ge[0].innerEnd)) : null, `${name} / `, picks, `${ind}  `);
      rows.push(...sub.rows);
      unknown ??= sub.unknown;
      blocked ||= sub.blocked;
      if (sub.out.length) {
        const from = oe[0] ? /** @type {[Side, XmlChild]} */ ([/** @type {Side} */ (o), oe[0]]) : /** @type {[Side, XmlChild]} */ ([/** @type {Side} */ (g), ge[0]]);
        const [open, close] = openClose(from[0].text, from[1]);
        out.push(`${open}${sub.out.map((l) => `\n${ind}  ${l}`).join('')}\n${ind}${close}`);
      }
      continue;
    }
    const ov = oe.length && o ? valueOf(o.text, oe) : null;
    const gv = ge.length && g ? valueOf(g.text, ge) : null;
    if (o && g && oe.length && ge.length) {
      if (name === 'ValidBetween') {
        const w = widen(o, oe[0], g, ge[0], ind);
        if (w && oe.length === 1 && ge.length === 1) {
          rows.push({ field, nepos: ov, dataset: gv, result: w.result ? [w.result.from, w.result.to].filter(Boolean).join(', ') : null, kind: 'limit', pick: null,
            limit: { nepos: limitOf(o.text, oe), dataset: limitOf(g.text, ge), result: w.result } });
          if (w.text) out.push(w.text);
          continue;
        }
      }
      const pick = pickOf(field);
      rows.push({ field, nepos: ov, dataset: gv, result: pick ? (pick === 'nepos' ? ov : gv) : null, kind: 'clash', pick });
      if (!pick) blocked = true;
      else out.push(...(pick === 'nepos' ? slices(o, oe) : slices(g, ge)));
      continue;
    }
    // on one side only
    if (LIMITS.has(name)) {
      rows.push({ field, nepos: ov, dataset: gv, result: null, kind: 'limit', pick: null,
        limit: { nepos: oe.length && o ? limitOf(o.text, oe) : null, dataset: ge.length && g ? limitOf(g.text, ge) : null, result: null } });
      continue;
    }
    rows.push({ field, nepos: ov, dataset: gv, result: ov ?? gv, kind: 'filled', pick: null });
    out.push(...(oe.length && o ? slices(o, oe) : slices(/** @type {Side} */ (g), ge)));
  }
  return { rows, out, blocked, unknown };
}

/** The first start-tag attribute that differs between two records (beyond the ignored ones), or null. @param {XmlChild} a @param {XmlChild} b */
function differingAttribute(a, b) {
  const keys = new Set([...a.attrs.keys(), ...b.attrs.keys()]);
  for (const k of keys) {
    if (k === 'xmlns' || k.startsWith('xmlns:') || IGNORED_ATTRS.has(localOf(k))) continue;
    if (a.attrs.get(k) !== b.attrs.get(k)) return k;
  }
  return null;
}

/**
 * Merge Nepos's record and the dataset's record of one organisation.
 * @param {string} ownText the text of Nepos's `Authority` or `Operator`
 * @param {string} guestText the dataset's
 * @param {Record<string, 'nepos' | 'dataset'>} [picks] the user's pick per clashing field (`ContactDetails / Url` for a contact part)
 * @returns {{ text: string | null, rows: MergeRow[], unknown: string | null }} `text` is null while a clash has no pick or `unknown` is set;
 *   `unknown`: a field outside the lists or a start-tag attribute that differs (the caller reports it as `ext-conflict`)
 */
export function mergeRecords(ownText, guestText, picks = {}) {
  const oRoot = children(ownText)[0];
  const gRoot = children(guestText)[0];
  if (!oRoot || !gRoot) return { text: null, rows: [], unknown: 'record' };
  const attr = differingAttribute(oRoot, gRoot);
  if (attr) return { text: null, rows: [], unknown: attr };
  // The merged record has Nepos's start tag: a prefix the dataset's record declares on itself would be left undeclared in its fields
  const prefixed = [...gRoot.attrs.keys()].find((k) => k.startsWith('xmlns:'));
  if (prefixed) return { text: null, rows: [], unknown: prefixed };
  const o = sideOf(ownText, children(ownText, oRoot.innerStart, oRoot.innerEnd));
  const g = sideOf(guestText, children(guestText, gRoot.innerStart, gRoot.innerEnd));
  const rootInd = indentAt(ownText, oRoot.start) ?? '';
  const first = children(ownText, oRoot.innerStart, oRoot.innerEnd)[0];
  const ind = (first && indentAt(ownText, first.start)) ?? `${rootInd}  `;
  const r = level(FIELD_ORDER, o, g, '', picks, ind);
  if (r.unknown) return { text: null, rows: [], unknown: r.unknown };
  if (r.blocked) return { text: null, rows: r.rows, unknown: null };
  const [open, close] = openClose(ownText, oRoot);
  return { text: `${open}${r.out.map((l) => `\n${ind}${l}`).join('')}\n${rootInd}${close}`, rows: r.rows, unknown: null };
}

/** The `Name` of a record, for messages ('' when it has none). @param {string} text */
export function recordName(text) {
  const root = children(text)[0];
  if (!root) return '';
  const name = children(text, root.innerStart, root.innerEnd).find((k) => k.local === 'Name');
  return name ? valueOf(text, [name]) : '';
}
