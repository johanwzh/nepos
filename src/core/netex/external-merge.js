// Merging external datasets into the delivery (backlog 163, spec §3 and §4). Works on the finished text of Nepos's shared file
// and the datasets' common files: items are cut out as offsets and placed verbatim, never re-serialised. Pure.
import { children, findFrames, normalise, idsWithin, refsWithin } from './xml-slice.js';
import { ANTU_EXEMPT, scanLines, scanIds, datesOf } from './external.js';
import { exportOrgId } from '../orgs.js';
import { mergeRecords, recordName } from './org-merge.js';

/** The elements two sources may both hold with different information, and still be merged field by field when the user asks (part 2, spec §4). */
export const MERGEABLE = new Set(['Authority', 'Operator']);

/**
 * The first three fields (children, by local name) in which two items of one element differ, for the text of an `ext-conflict`.
 * @param {string} aText @param {number} aStart @param {number} aEnd @param {string} bText @param {number} bStart @param {number} bEnd
 */
function differingFields(aText, aStart, aEnd, bText, bStart, bEnd) {
  const a = children(aText, aStart, aEnd)[0];
  const b = children(bText, bStart, bEnd)[0];
  if (!a || !b || a.local !== b.local) return [];
  /** @param {string} text @param {import('./xml-slice.js').XmlChild} root */
  const byName = (text, root) => {
    /** @type {Map<string, string>} */
    const m = new Map();
    for (const k of children(text, root.innerStart, root.innerEnd)) m.set(k.local, `${m.get(k.local) ?? ''}${normalise(text, k.start, k.end)}`);
    return m;
  };
  const x = byName(aText, a), y = byName(bText, b);
  return [...new Set([...x.keys(), ...y.keys()])].filter((k) => x.get(k) !== y.get(k)).slice(0, 3);
}

/**
 * The containers of a frame, in the order the NeTEx 1.16 XSD gives them (appending to a container keeps the file valid:
 * the children of a container are a choice). Extracted from `references/NeTEx-1.16/xsd`: `ServiceFrameGroup` in
 * `netex_part_2/part2_frames/netex_serviceFrame_version.xsd`, `ResourceFrameGroup` in
 * `netex_framework/netex_frames/netex_resourceFrame_version.xsd`, `ServiceCalendarFrameGroup` in
 * `netex_framework/netex_reusableComponents/netex_serviceCalendar_version.xsd`, `SiteFrameGroup` in
 * `netex_part_1/part1_frames/netex_siteFrame_version.xsd`, groups expanded. Only these containers are known.
 * @type {Record<string, string[]>}
 */
export const CONTAINER_ORDER = {
  ResourceFrame: ['dataSources', 'responsibilityRoles', 'responsibilitySets', 'typesOfValue', 'contacts', 'organisations', 'groupsOfOperators', 'operationalContexts',
    'controlCentres', 'openModes', 'modesOfOperation', 'equipments', 'siteFacilitySets', 'serviceFacilitySets', 'vehicleTypes', 'vehicleModels', 'vehicleEquipmentProfiles',
    'vehicleModelProfiles', 'vehicles', 'schematicMaps', 'groupsOfEntities', 'zones', 'blacklists', 'whitelists'],
  ServiceFrame: ['Network', 'additionalNetworks', 'directions', 'routePoints', 'routeLinks', 'routes', 'flexiblePointProperties', 'flexibleLinkProperties', 'commonSections',
    'generalSections', 'groupsOfLinks', 'groupsOfPoints', 'lines', 'groupsOfLines', 'destinationDisplays', 'lineNetworks', 'scheduledStopPoints', 'serviceLinks',
    'servicePatterns', 'stopAreas', 'connections', 'tariffZones', 'stopAssignments', 'timingPoints', 'timingLinks', 'timingPatterns', 'journeyPatterns',
    'transferRestrictions', 'routingConstraintZones', 'serviceExclusions', 'timeDemandTypes', 'timeDemandTypeAssignments', 'timingLinkGroups', 'notices',
    'noticeAssignments', 'logicalDisplays', 'displayAssignments', 'passengerInformationEquipments'],
  ServiceCalendarFrame: ['ServiceCalendar', 'dayTypes', 'timebands', 'groupOfTimebands', 'operatingDays', 'operatingPeriods', 'dayTypeAssignments'],
  SiteFrame: ['countries', 'topographicPlaces', 'addresses', 'accesses', 'groupsOfStopPlaces', 'stopPlaces', 'flexibleStopPlaces', 'pointsOfInterest', 'parkings',
    'navigationPaths', 'pathLinks', 'pathJunctions', 'checkConstraints', 'checkConstraintDelays', 'checkConstraintThroughputs', 'pointOfInterestClassifications',
    'pointOfInterestClassificationHierarchies', 'tariffZones', 'groupsOfTariffZones', 'siteFacilitySets'],
};

/**
 * @typedef {import('./external.js').ExternalIssue} ExternalIssue
 * @typedef {{ dataset: string, file: string, kind: string, container: string, id: string | undefined, text: string, ids: { id: string, el: string, version: string | undefined }[],
 *   range: [number, number], src: string, dup?: boolean, norm?: string }} GuestItem
 * @typedef {{ dataset: string, id: string, el: string, name: string, merged: boolean, rows: import('./org-merge.js').MergeRow[] }} InBoth
 */

/** @param {GuestItem} it */
const normOf = (it) => (it.norm ??= normalise(it.src, it.range[0], it.range[1]));

/** The whitespace back from `pos`, so a deletion takes the line break and indentation with the item. @param {string} text @param {number} pos */
const wsBefore = (text, pos) => { let p = pos; while (p > 0 && /\s/.test(text[p - 1])) p--; return p; };
/** The indentation of the line `pos` is on, when only whitespace precedes it there. @param {string} text @param {number} pos */
const indentAt = (text, pos) => { const ls = text.lastIndexOf('\n', pos - 1) + 1; const s = text.slice(ls, pos); return /^[ \t]*$/.test(s) ? s : null; };

/** `TimeZone` and `DefaultLocationSystem` are the Nordic defaults: dropped without a word. @param {string} text @param {import('./xml-slice.js').XmlChild} el */
function droppedDefaults(text, el) {
  /** @type {string[]} */
  const out = [];
  /** @param {number} s @param {number} e */
  const walk = (s, e) => {
    for (const c of children(text, s, e)) {
      const kids = children(text, c.innerStart, c.innerEnd);
      if (kids.length) { walk(c.innerStart, c.innerEnd); continue; }
      const value = text.slice(c.innerStart, c.innerEnd).trim() || c.attrs.get('ref') || '';
      if (c.local === 'TimeZone' && value === 'Europe/Oslo') continue;
      if (c.local === 'DefaultLocationSystem' && ['4326', 'EPSG:4326', 'WGS84'].includes(value)) continue;
      out.push(`${c.local} ${value}`.trim());
    }
  };
  walk(el.innerStart, el.innerEnd);
  return out;
}

/** @param {string} d YYYY-MM-DD or YYYY-MM-DDT… */
const dateOnly = (d) => d.slice(0, 10);

/**
 * Merge the datasets' common files into Nepos's shared file (spec §4). An Authority or Operator that both Nepos and a dataset hold,
 * with different information, is merged field by field when the dataset's `merge` has an entry for its id (part 2); until then it is an
 * `ext-merge` error. `merge[id]` holds the user's picks per clashing field.
 * @param {{ shared: string, datasets: { name: string, commons: { name: string, text: string }[], period?: { from: string, to: string } | null,
 *   merge?: Record<string, Record<string, string>> }[], today?: string }} input
 * @returns {{ text: string | null, issues: ExternalIssue[], merged: { dataset: string, ids: string[] }[], shared: InBoth[] }}
 */
export function mergeShared({ shared, datasets }) {
  /** @type {ExternalIssue[]} */
  const issues = [];
  /** @type {InBoth[]} */
  const inBoth = [];
  /** @param {string} code @param {string} detail @param {string} dataset */
  const error = (code, detail, dataset) => { issues.push({ level: 'error', code, dataset, detail }); };

  // ── Nepos's own frames ──
  const own = findFrames(shared);
  /** @type {Map<string, { el: import('./xml-slice.js').XmlChild, kids: import('./xml-slice.js').XmlChild[], containers: Map<string, { el: import('./xml-slice.js').XmlChild, items: { el: import('./xml-slice.js').XmlChild, dropped: boolean, norm?: string }[] }>, network: { el: import('./xml-slice.js').XmlChild, dropped: boolean, norm?: string } | null }>} */
  const neposFrames = new Map();
  /** @type {Map<string, { el: import('./xml-slice.js').XmlChild, dropped: boolean, norm?: string }>} */
  const neposIds = new Map();
  for (const f of own.frames) {
    const order = CONTAINER_ORDER[f.local];
    if (!order) continue;
    const kids = children(shared, f.innerStart, f.innerEnd);
    const entry = { el: f, kids, containers: new Map(), network: /** @type {any} */ (null) };
    for (const k of kids) {
      if (f.local === 'ServiceFrame' && k.local === 'Network') {
        entry.network = { el: k, dropped: false };
        for (const i of idsWithin(shared, k.start, k.end)) neposIds.set(i.id, entry.network);
      } else if (order.includes(k.local) && k.local !== 'Network') {
        const items = children(shared, k.innerStart, k.innerEnd).map((el) => ({ el, dropped: false }));
        entry.containers.set(k.local, { el: k, items });
        for (const it of items) for (const i of idsWithin(shared, it.el.start, it.el.end)) neposIds.set(i.id, it);
      }
    }
    neposFrames.set(f.local, entry);
  }

  // ── The datasets' common files, cut into items ──
  /** @type {GuestItem[]} */
  const guestItems = [];
  /** @type {Map<string, { startTag: string, containers: Map<string, GuestItem[]> }>} */
  const guestKinds = new Map();
  /** @type {{ text: string, dataset: string, kind: string }[]} */
  const wholes = [];
  /** @type {string[]} */
  const codespaces = [];
  /** @type {Map<string, string>} */
  const guestCodespaceText = new Map();
  /** @type {{ from: string, to: string }[]} */
  const periods = [];
  for (const ds of datasets) {
    const dsDates = ds.commons.flatMap((c) => datesOf(c.text)).sort();
    const period = ds.period ?? (dsDates.length ? { from: dsDates[0], to: dsDates[dsDates.length - 1] } : null);
    if (period) periods.push(period);
    for (const file of ds.commons) {
      const text = file.text;
      const fr = findFrames(text);
      if (!fr.dataObjects || !fr.frames.length) { error('ext-not-netex', file.name, ds.name); continue; }
      for (const comp of fr.composites) {
        if (comp.frameDefaults) {
          const dropped = droppedDefaults(text, comp.frameDefaults);
          if (dropped.length) issues.push({ level: 'warning', code: 'ext-defaults', dataset: ds.name, detail: dropped.join(', ') });
        }
        if (comp.codespaces) {
          for (const cs of children(text, comp.codespaces.innerStart, comp.codespaces.innerEnd)) {
            const xmlns = /<Xmlns>\s*([^<\s]+)\s*<\/Xmlns>/.exec(text.slice(cs.innerStart, cs.innerEnd))?.[1];
            if (xmlns && !guestCodespaceText.has(xmlns)) { guestCodespaceText.set(xmlns, text.slice(cs.start, cs.end)); codespaces.push(xmlns); }
          }
        }
      }
      for (const f of fr.frames) {
        const order = CONTAINER_ORDER[f.local];
        if (!order) {
          // Another frame kind: its containers are not known, so it goes in whole, one of a kind
          if (neposFrames.has(f.local) || wholes.some((w) => w.kind === f.local)) error('ext-unsupported', `${f.local} (${file.name})`, ds.name);
          else wholes.push({ text: text.slice(f.start, f.end), dataset: ds.name, kind: f.local });
          continue;
        }
        let kind = guestKinds.get(f.local);
        if (!kind) { kind = { startTag: text.slice(f.start, f.innerStart), containers: new Map() }; guestKinds.set(f.local, kind); }
        for (const k of children(text, f.innerStart, f.innerEnd)) {
          /** @param {string} container @param {import('./xml-slice.js').XmlChild[]} els */
          const put = (container, els) => {
            for (const el of els) {
              const ids = idsWithin(text, el.start, el.end);
              /** @type {GuestItem} */
              const item = { dataset: ds.name, file: file.name, kind: f.local, container, id: el.attrs.get('id'), text: text.slice(el.start, el.end), ids, range: [el.start, el.end], src: text };
              guestItems.push(item);
              const list = kind?.containers.get(container) ?? [];
              list.push(item);
              kind?.containers.set(container, list);
            }
          };
          if (f.local === 'ServiceFrame' && k.local === 'Network') put('additionalNetworks', [k]);
          else if (f.local === 'ServiceCalendarFrame' && k.local === 'ServiceCalendar') {
            if (kind.containers.get('ServiceCalendar')?.length || neposFrames.get('ServiceCalendarFrame')?.kids.some((x) => x.local === 'ServiceCalendar')) error('ext-unsupported', `ServiceCalendar (${file.name})`, ds.name);
            else put('ServiceCalendar', [k]);
          } else if (order.includes(k.local) && k.local !== 'Network' && k.local !== 'ServiceCalendar') put(k.local, children(text, k.innerStart, k.innerEnd));
          else error('ext-unsupported', `${k.local} (${file.name})`, ds.name);
        }
      }
    }
  }
  // Items are copied verbatim into Nepos's file, which declares only what its root declares: a prefix declared on the dataset's
  // own root (xsi:, siri: …) would come out unbound (review of 163)
  const rootTag = /<PublicationDelivery\b[^>]*>/.exec(shared)?.[0] ?? '';
  const bound = new Set(['xml', 'xmlns', ...[...rootTag.matchAll(/\sxmlns:([\w.-]+)\s*=/g)].map((m) => m[1])]);
  /** @param {string} text @param {string} file @param {string} dataset */
  const checkPrefixes = (text, file, dataset) => {
    /** @type {Set<string>} */
    const own = new Set([...text.matchAll(/\sxmlns:([\w.-]+)\s*=/g)].map((m) => m[1]));
    /** @type {Set<string>} */
    const bad = new Set();
    for (const tag of text.matchAll(/<\/?([A-Za-z_][\w.:-]*)((?:\s+[^<>]*?)?)\/?>/g)) {
      const names = [tag[1], ...[...tag[2].replace(/"[^"]*"|'[^']*'/g, '""').matchAll(/\s([A-Za-z_][\w.-]*):[A-Za-z_][\w.-]*\s*=/g)].map((m) => `${m[1]}:`)];
      for (const n of names) {
        const p = n.endsWith(':') ? n.slice(0, -1) : n.includes(':') ? n.slice(0, n.indexOf(':')) : '';
        if (p && !bound.has(p) && !own.has(p)) bad.add(p);
      }
    }
    for (const p of bad) error('ext-unsupported', `the prefix ${p}: is not declared in the delivery (${file})`, dataset);
  };
  for (const it of guestItems) checkPrefixes(it.text, it.file, it.dataset);
  for (const w of wholes) checkPrefixes(w.text, w.kind, w.dataset);
  if (issues.some((i) => i.level === 'error')) return { text: null, issues, merged: [], shared: inBoth };

  // ── An Authority or Operator that Nepos and a dataset both hold, with different information (part 2) ──
  // Same data: nothing here, the copy is dealt with as part 1 does. Different data: merged field by field when the dataset's
  // `merge` has an entry for the id and every clash has its pick; otherwise the delivery waits (`ext-merge`).
  /** @type {Map<string, { n: { el: import('./xml-slice.js').XmlChild, dropped: boolean, norm?: string }, text: string }>} merged id → the record as it stands */
  const mergedRecords = new Map();
  /** @type {Map<string, GuestItem[]>} copies equal to Nepos's record, from datasets before the first merge of the id */
  const equalSoFar = new Map();
  /** @type {Map<string, GuestItem>} dataset and id → the copy that was merged */
  const mergedFrom = new Map();
  for (const it of guestItems) {
    const own = it.ids[0];
    if (!it.id || it.ids.length !== 1 || own.id !== it.id || !MERGEABLE.has(own.el)) continue;
    const n = neposIds.get(it.id);
    if (!n || n.el.local !== own.el || n.el.attrs.get('id') !== it.id || idsWithin(shared, n.el.start, n.el.end).length !== 1) continue;
    const key = `${it.dataset}\u0000${it.id}`;
    const first = mergedFrom.get(key);
    if (first) { if (normOf(first) === normOf(it)) it.dup = true; continue; }
    const rec = mergedRecords.get(it.id);
    const curText = rec ? rec.text : shared.slice(n.el.start, n.el.end);
    const curNorm = rec ? normalise(rec.text, 0, rec.text.length) : (n.norm ??= normalise(shared, n.el.start, n.el.end));
    if (normOf(it) === curNorm) {
      if (rec) it.dup = true; else equalSoFar.set(it.id, [...(equalSoFar.get(it.id) ?? []), it]);
      continue;
    }
    // the user's picks for this record; anything else in the file (a hand edit) is no merge
    const stored = datasets.find((d) => d.name === it.dataset)?.merge?.[it.id];
    const entry = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : null;
    const ls = shared.lastIndexOf('\n', n.el.start - 1) + 1;
    const lead = /^[ \t]*$/.test(shared.slice(ls, n.el.start)) ? shared.slice(ls, n.el.start) : '';
    const res = mergeRecords(`${lead}${curText}`, it.text, entry ? /** @type {any} */ (entry) : {});
    // Whatever comes of it, the copy has been dealt with: it must not also be compared with Nepos's record below (a second, empty error)
    it.dup = true;
    if (res.unknown) { error('ext-conflict', `${it.id} (Nepos, ${it.file}; ${res.unknown})`, it.dataset); continue; }
    const name = recordName(curText) || recordName(it.text);
    const label = name ? `${name} (${it.id})` : it.id;
    if (!entry || res.text === null) {
      error('ext-merge', label, it.dataset);
      inBoth.push({ dataset: it.dataset, id: it.id, el: own.el, name, merged: false, rows: res.rows });
      continue;
    }
    inBoth.push({ dataset: it.dataset, id: it.id, el: own.el, name, merged: true, rows: res.rows });
    mergedRecords.set(it.id, { n, text: res.text });
    mergedFrom.set(key, it);
    for (const e of equalSoFar.get(it.id) ?? []) e.dup = true;
    equalSoFar.delete(it.id);
  }
  // Their references to a merged record: the merged record has Nepos's version, so a version that differs goes
  if (mergedRecords.size) {
    /** @param {string} text */
    const strip = (text) => {
      let out = text;
      for (const r of refsWithin(text, 0, text.length).reverse()) {
        const m = mergedRecords.get(r.ref);
        if (!m || r.version === undefined || r.version === 'any' || r.version === m.n.el.attrs.get('version')) continue;
        out = out.slice(0, r.start) + out.slice(r.start, r.end).replace(/\sversion\s*=\s*(?:"[^"]*"|'[^']*')/, '') + out.slice(r.end);
      }
      return out;
    };
    for (const it of guestItems) if (!it.dup) it.text = strip(it.text);
    for (const w of wholes) w.text = strip(w.text);
  }

  // ── Duplicates among the datasets: the first copy stays ──
  /** @type {Map<string, GuestItem>} */
  const guestIds = new Map();
  /** @param {string} id @param {GuestItem} a @param {GuestItem} b */
  const conflict = (id, a, b) => {
    const f = a.id === id && b.id === id ? differingFields(a.src, a.range[0], a.range[1], b.src, b.range[0], b.range[1]) : [];
    error('ext-conflict', `${id} (${a.file}, ${b.file}${f.length ? `; ${f.join(', ')}` : ''})`, b.dataset);
  };
  for (const it of guestItems) {
    if (it.dup) continue;
    /** @type {GuestItem | null} */
    let dupOf = null;
    let clash = false;
    for (const { id } of it.ids) {
      const o = guestIds.get(id);
      if (!o || o === it) continue;
      if (normOf(o) === normOf(it)) dupOf = o; else { conflict(id, o, it); clash = true; break; }
    }
    if (clash) continue;
    if (dupOf) it.dup = true;
    else for (const { id } of it.ids) guestIds.set(id, it);
  }
  // ── Duplicates with Nepos's items: the dataset's copy wins, Nepos's is left out ──
  /** @type {Map<string, string | undefined>} replaced id → the version of the copy that stays */
  const replaced = new Map();
  for (const it of guestItems) {
    if (it.dup) continue;
    for (const { id, version } of it.ids) {
      const n = neposIds.get(id);
      if (!n) continue;
      n.norm ??= normalise(shared, n.el.start, n.el.end);
      if (n.norm === normOf(it)) {
        n.dropped = true;
        for (const i of idsWithin(shared, n.el.start, n.el.end)) replaced.set(i.id, it.ids.find((x) => x.id === i.id)?.version ?? version);
      } else {
        const f = it.id === id && n.el.attrs.get('id') === id ? differingFields(shared, n.el.start, n.el.end, it.src, it.range[0], it.range[1]) : [];
        error('ext-conflict', `${id} (Nepos, ${it.file}${f.length ? `; ${f.join(', ')}` : ''})`, it.dataset);
      }
    }
  }
  const mainNet = neposFrames.get('ServiceFrame')?.network;
  if (mainNet?.dropped) error('ext-conflict', "Nepos's own Network cannot be replaced", guestItems.find((i) => !i.dup)?.dataset ?? '');
  if (issues.some((i) => i.level === 'error')) return { text: null, issues, merged: [], shared: inBoth };

  // ── Placing: edits on Nepos's text, applied from the back ──
  /** @type {{ start: number, end: number, text: string, seq: number }[]} */
  const edits = [];
  /** @param {number} start @param {number} end @param {string} text */
  const edit = (start, end, text) => edits.push({ start, end, text, seq: edits.length });
  const frameIndentOf = (/** @type {import('./xml-slice.js').XmlChild} */ f) => indentAt(shared, f.start) ?? '    ';
  /** @param {string} indent @param {GuestItem[]} items */
  const itemsText = (indent, items) => items.map((i) => `\n${indent}${i.text}`).join('');

  for (const [kind, g] of guestKinds) {
    const order = /** @type {string[]} */ (CONTAINER_ORDER[kind]);
    const nf = neposFrames.get(kind);
    if (!nf) continue;
    const fIndent = frameIndentOf(nf.el);
    for (const name of order) {
      const add = (g.containers.get(name) ?? []).filter((i) => !i.dup);
      const existing = nf.containers.get(name);
      if (name === 'ServiceCalendar') {
        if (!add.length) continue;
        const later = nf.kids.find((k) => order.indexOf(k.local) > order.indexOf(name));
        const ind = (later && indentAt(shared, later.start)) ?? `${fIndent}  `;
        if (later) edit(later.start, later.start, `${add[0].text}\n${ind}`);
        else edit(nf.kids.length ? nf.kids[nf.kids.length - 1].end : nf.el.innerStart, nf.kids.length ? nf.kids[nf.kids.length - 1].end : nf.el.innerStart, `\n${ind}${add[0].text}`);
        continue;
      }
      if (existing) {
        const kept = existing.items.filter((i) => !i.dropped);
        if (!kept.length && !add.length && existing.items.length) { edit(wsBefore(shared, existing.el.start), existing.el.end, ''); continue; }
        for (const i of existing.items) if (i.dropped) edit(wsBefore(shared, i.el.start), i.el.end, '');
        if (add.length) {
          const ind = (existing.items[0] && indentAt(shared, existing.items[0].el.start)) ?? `${indentAt(shared, existing.el.start) ?? `${fIndent}  `}  `;
          const at = kept.length ? kept[kept.length - 1].el.end : existing.el.innerStart;
          edit(at, at, itemsText(ind, add));
        }
      } else if (add.length) {
        const later = nf.kids.find((k) => order.indexOf(k.local) > order.indexOf(name));
        const sibling = later ?? nf.kids[nf.kids.length - 1];
        const cind = (sibling && indentAt(shared, sibling.start)) ?? `${fIndent}  `;
        const block = `<${name}>${itemsText(`${cind}  `, add)}\n${cind}</${name}>`;
        if (later) edit(later.start, later.start, `${block}\n${cind}`);
        else { const at = sibling ? sibling.end : nf.el.innerStart; edit(at, at, `\n${cind}${block}`); }
      }
    }
  }
  // A frame kind Nepos's file lacks: the datasets' items in a frame of their own, after Nepos's frames
  /** @type {string[]} */
  const newFrames = [];
  for (const [kind, g] of guestKinds) {
    if (neposFrames.has(kind)) continue;
    const order = /** @type {string[]} */ (CONTAINER_ORDER[kind]);
    const ind = '    ';
    let body = '';
    for (const name of order) {
      const add = (g.containers.get(name) ?? []).filter((i) => !i.dup);
      if (!add.length) continue;
      body += name === 'ServiceCalendar' ? `\n${ind}  ${add[0].text}` : `\n${ind}  <${name}>${itemsText(`${ind}    `, add)}\n${ind}  </${name}>`;
    }
    if (body) newFrames.push(`${ind}${g.startTag}${body}\n${ind}</${kind}>`);
  }
  for (const w of wholes) newFrames.push(`    ${w.text}`);
  const comp = own.composites[0];
  const lastFrame = own.frames[own.frames.length - 1];
  if (newFrames.length) {
    if (!comp?.frames || !lastFrame) { error('ext-unsupported', 'the shared file has no frames', datasets[0]?.name ?? ''); return { text: null, issues, merged: [], shared: inBoth }; }
    edit(lastFrame.end, lastFrame.end, `\n${newFrames.join('\n')}`);
  }
  // Nepos's refs with a version to an item the dataset's copy replaced: the version goes when it differs
  if (replaced.size) {
    for (const nf of neposFrames.values()) {
      const els = [...nf.containers.values()].flatMap((c) => c.items.filter((i) => !i.dropped && ![...mergedRecords.values()].some((m) => m.n === i)).map((i) => i.el));
      if (nf.network && !nf.network.dropped) els.push(nf.network.el);
      for (const el of els) {
        for (const r of refsWithin(shared, el.start, el.end)) {
          if (r.version === undefined || !replaced.has(r.ref) || replaced.get(r.ref) === r.version) continue;
          edit(r.start, r.end, shared.slice(r.start, r.end).replace(/\sversion\s*=\s*(?:"[^"]*"|'[^']*')/, ''));
        }
      }
    }
  }
  // A merged organisation: Nepos's record is replaced by the merged text (the same place, the same indentation)
  for (const m of mergedRecords.values()) edit(m.n.el.start, m.n.el.end, m.text);
  // The CompositeFrame: codespaces by Xmlns, validity widened to the datasets' periods
  if (comp?.codespaces && codespaces.length) {
    const have = new Set(children(shared, comp.codespaces.innerStart, comp.codespaces.innerEnd).map((c) => /<Xmlns>\s*([^<\s]+)\s*<\/Xmlns>/.exec(shared.slice(c.innerStart, c.innerEnd))?.[1]));
    const add = codespaces.filter((x) => !have.has(x));
    if (add.length) {
      const kids = children(shared, comp.codespaces.innerStart, comp.codespaces.innerEnd);
      const last = kids[kids.length - 1];
      const ind = (last && indentAt(shared, last.start)) ?? '    ';
      edit(last ? last.end : comp.codespaces.innerStart, last ? last.end : comp.codespaces.innerStart, add.map((x) => `\n${ind}${guestCodespaceText.get(x)}`).join(''));
    }
  }
  if (comp?.validityConditions && periods.length) {
    const v = comp.validityConditions;
    const slice = shared.slice(v.start, v.end);
    for (const [tag, pick] of /** @type {const} */ ([['FromDate', (/** @type {string} */ a, /** @type {string} */ b) => (b < a ? b : a)], ['ToDate', (/** @type {string} */ a, /** @type {string} */ b) => (b > a ? b : a)]])) {
      const m = new RegExp(`(<${tag}>\\s*)(\\d{4}-\\d\\d-\\d\\d)([^<]*)(</${tag}>)`).exec(slice);
      if (!m) continue;
      let day = m[2];
      for (const p of periods) day = pick(day, dateOnly(tag === 'FromDate' ? p.from : p.to));
      if (day !== m[2]) edit(v.start + (m.index ?? 0) + m[1].length, v.start + (m.index ?? 0) + m[1].length + m[2].length + m[3].length, `${day}T00:00:00`);
    }
  }

  // From the back; insertions at one offset land in the order they were made (the later one is applied first)
  edits.sort((a, b) => b.start - a.start || b.end - a.end || b.seq - a.seq);
  let text = shared;
  for (const e of edits) text = text.slice(0, e.start) + e.text + text.slice(e.end);

  // ── Checks on the result ──
  const resultIds = idsWithin(text, 0, text.length);
  /** @type {Map<string, string | undefined>} */
  const versionOf = new Map();
  const seenId = new Set();
  const lastDataset = datasets[datasets.length - 1]?.name ?? '';
  for (const i of resultIds) {
    if (seenId.has(i.id)) error('ext-conflict', `${i.id} (twice in the merged shared file)`, lastDataset);
    seenId.add(i.id);
    versionOf.set(i.id, i.version);
  }
  for (const r of refsWithin(text, 0, text.length)) {
    if (r.version === undefined || r.version === 'any' || !versionOf.has(r.ref)) continue;
    const v = versionOf.get(r.ref);
    if (v !== undefined && v !== r.version) error('ext-conflict', `${r.ref} version ${r.version}, the item is version ${v}`, lastDataset);
  }
  /** @type {Map<string, string>} */
  const quayOf = new Map();
  const rf = findFrames(text);
  for (const f of rf.frames) {
    if (f.local !== 'ServiceFrame') continue;
    for (const c of children(text, f.innerStart, f.innerEnd)) {
      if (c.local !== 'stopAssignments') continue;
      for (const a of children(text, c.innerStart, c.innerEnd)) {
        const kids = children(text, a.innerStart, a.innerEnd);
        const ssp = kids.find((k) => k.local === 'ScheduledStopPointRef')?.attrs.get('ref');
        const quay = kids.find((k) => k.local === 'QuayRef')?.attrs.get('ref');
        if (!ssp || !quay) continue;
        const was = quayOf.get(ssp);
        if (was !== undefined && was !== quay) error('ext-conflict', `${ssp} has the Quays ${was} and ${quay}`, lastDataset);
        quayOf.set(ssp, quay);
      }
    }
  }
  const merged = datasets.map((ds) => ({ dataset: ds.name, ids: guestItems.filter((i) => i.dataset === ds.name && i.id).map((i) => /** @type {string} */ (i.id)) }));
  if (issues.some((i) => i.level === 'error')) return { text: null, issues, merged: [], shared: inBoth };
  return { text, issues, merged, shared: inBoth };
}

/** The nth try of a file name: `x.xml` (1), `x-2.xml`, `x-3.xml` … @param {string} name @param {number} n */
export function numberedName(name, n) {
  if (n <= 1) return name;
  const dot = name.lastIndexOf('.');
  return dot < 0 ? `${name}-${n}` : `${name.slice(0, dot)}-${n}${name.slice(dot)}`;
}

/** A name that is free. @param {string} name @param {Set<string>} taken */
function freeName(name, taken) {
  for (let n = 1; ; n++) if (!taken.has(numberedName(name, n))) return numberedName(name, n);
}

/**
 * The names the datasets' line files get in the delivery: their own, or `-2`, `-3` … when a Nepos file or an earlier dataset
 * already has it (spec §3.6). The export and the probe both use this.
 * @param {string[]} ownNames the names of Nepos's files
 * @param {{ name: string, lineFiles: string[] }[]} datasets
 * @returns {{ dataset: string, file: string, name: string }[]}
 */
export function lineFileNames(ownNames, datasets) {
  const taken = new Set(ownNames);
  /** @type {{ dataset: string, file: string, name: string }[]} */
  const out = [];
  for (const ds of datasets) for (const file of ds.lineFiles) {
    const name = freeName(file, taken);
    taken.add(name);
    out.push({ dataset: ds.name, file, name });
  }
  return out;
}

/**
 * Checks between Nepos's files and the datasets' (spec §3.1–3.3): clashes, the same company twice, the same public code.
 * @param {{ own: { name: string, xml: string }[], datasets: import('./external.js').ExternalDataset[], orgs?: import('../orgs.js').Company[],
 *   orgMode?: 'codespace' | 'nog', codespace?: string }} input
 * @returns {{ issues: ExternalIssue[] }}
 */
export function planFiles({ own, datasets, orgs = [], orgMode = 'codespace', codespace = '' }) {
  /** @type {ExternalIssue[]} */
  const issues = [];
  /** @type {Map<string, Map<string, { first: string, n: number, level: 'error' | 'warning' }>>} dataset → code → group */
  const groups = new Map();
  /** @param {string} dataset @param {string} code @param {string} detail @param {'error' | 'warning'} [level] */
  const note = (dataset, code, detail, level = 'error') => {
    const m = groups.get(dataset) ?? new Map();
    groups.set(dataset, m);
    const g = m.get(code);
    if (g) g.n++; else m.set(code, { first: detail, n: 1, level });
  };

  /** @type {Map<string, { el: string, file: string, common: boolean, shared: boolean }[]>} */
  const neposIds = new Map();
  /** @type {import('./external.js').ExternalLine[]} */
  const neposLines = [];
  const sharedName = own.find((f) => /^_.*-shared\.xml$/.test(f.name))?.name ?? own[0]?.name;
  for (const f of own) {
    const common = f.name.startsWith('_');
    for (const { id, el } of scanIds(f.xml)) {
      const list = neposIds.get(id) ?? [];
      list.push({ el, file: f.name, common, shared: f.name === sharedName });
      neposIds.set(id, list);
    }
    if (!common) neposLines.push(...scanLines(f.xml, f.name));
  }
  const neposLineIds = new Map(neposLines.map((l) => [l.id, l]));
  /** @type {Map<string, { dataset: string, el: string, file: string, common: boolean }[]>} */
  const earlier = new Map();
  for (const ds of datasets) {
    for (const l of ds.lines) if (neposLineIds.has(l.id)) note(ds.name, 'ext-line-clash', `${l.id} (${neposLineIds.get(l.id)?.file})`);
    for (const f of ds.files) {
      for (const { id, el } of ds.fileIds.get(f.name) ?? []) {
        if (neposLineIds.has(id) && ds.lines.some((l) => l.id === id)) continue; // reported as a line clash
        for (const n of neposIds.get(id) ?? []) {
          if (f.common && n.shared) continue; // the merge (spec §4)
          if (ANTU_EXEMPT.has(el) && (!f.common || !n.common)) continue;
          note(ds.name, 'ext-clash', `${id} (${n.file}, ${f.name})`);
        }
        for (const o of earlier.get(id) ?? []) {
          if (f.common && o.common) continue; // two datasets' shared data merge
          if (ANTU_EXEMPT.has(el) && (!f.common || !o.common)) continue;
          note(ds.name, 'ext-clash-datasets', `${id} (${o.dataset}, ${ds.name})`);
        }
      }
    }
    for (const f of ds.files) for (const { id, el } of ds.fileIds.get(f.name) ?? []) {
      const list = earlier.get(id) ?? [];
      list.push({ dataset: ds.name, el, file: f.name, common: f.common });
      earlier.set(id, list);
    }
    // The same line number in Nepos and in the dataset (spec §3.3)
    for (const l of ds.lines) {
      const hit = l.publicCode ? neposLines.find((n) => n.publicCode === l.publicCode) : null;
      if (hit) note(ds.name, 'ext-public-code', `${l.publicCode} (${hit.id} / ${l.id})`, 'warning');
    }
    // The same company under two ids (spec §3.2)
    const cs = codespace || own[0]?.name.replace(/^_/, '').split('-')[0] || '';
    for (const company of orgs) for (const role of /** @type {const} */ (['authority', 'operator'])) {
      const entry = company[role];
      if (!entry?.incoming?.length) continue;
      const out = exportOrgId(entry, role, orgMode, cs);
      for (const inc of entry.incoming) {
        const el = role === 'authority' ? 'Authority' : 'Operator';
        // one warning per role, so not grouped
        if (inc !== out && ds.ids.get(inc)?.el === el) issues.push({ level: 'warning', code: 'ext-same-org', dataset: ds.name, detail: `${company.name}: ${out} (Nepos) / ${inc}` });
      }
    }
  }
  for (const [dataset, m] of groups) for (const [code, g] of m) issues.push({ level: g.level, code, dataset, detail: g.n > 1 ? `${g.first} (+${g.n - 1})` : g.first });
  return { issues };
}
