// Ressurser (list pages, decided 2026-10-16): merkevarer and organisations in one list on the shared
// frame, mixed and sorted by name. An organisation is listed once per role (Autoritet, Operatør): in
// NeTEx the role is the thing referred to, with its own ID. Each opens its own editor with the
// navigator on the right: a merkevare is edited in full (name, website); a role comes from Entur's
// register and only its export ID (alias) can be changed, after the fixed "ABC:Authority:" prefix.
// Edits wait in app.resourceDrafts until Lagre.
// The register's status and refresh live in Prosjektinnstillinger (entur-settings.js).
import { unsavedDot, unsavedState, usedByList, colourField, itemChipHtml } from './components.js';
import { showInEditor, redrawEditor, registerEditor } from './editor-host.js';
import { app } from './state.js';
import { onRefresh, currentPage, runAction } from './shell.js';
import { t } from '../i18n/strings.js';
import { renderLists } from './lists-page.js';
import { generatedAlias, aliasIssues } from '../core/orgs.js';
import { writeOrgs } from '../project/orgs-store.js';
import { writeBrandings, newBranding } from '../project/brandings-store.js';
import { writeLabels, newLabel, LABEL_COLOURS } from '../project/labels-store.js';
import { writeVehicles, newVehicle, vehicleTypeIdFor } from '../project/vehicles-store.js';
import { vehicleProblems, normalizeVehicle, withDerived, isTrainNow, vehicleExportId } from '../core/vehicles.js';
import { sourceField, vehicleBody, idRow } from './vehicle-form.js';
import { modeLabel } from '../i18n/modes.js';
import { getLang } from '../i18n/strings.js';
import { refreshRegister } from './org-register.js';
import { tableSetOperatorIds } from '../core/set-own.js';
import { liveRouteTexts } from './line-text.js';

/**
 * @typedef {import('../project/brandings-store.js').Branding} Branding
 * @typedef {import('../core/orgs.js').Company} Company
 * @typedef {import('../project/labels-store.js').Label} Label
 * @typedef {'label' | 'vehicle'} TagKind
 * @typedef {{ id: string, kind: 'branding', name: string, branding: Branding, used: number, usedBy: string[], unsaved: boolean, isNew: boolean }
 *   | { id: string, kind: TagKind, name: string, tag: Label, used: number, usedBy: string[], compounds?: string[], unsaved: boolean, isNew: boolean }
 *   | { id: string, kind: 'org', role: 'authority' | 'operator', name: string, company: Company, entry: any, used: number, usedBy: string[], unsaved: boolean, changed: boolean, gone: boolean }} Resource
 */

const ROLES = /** @type {('authority' | 'operator')[]} */ (['authority', 'operator']);

/** @param {string} tag @param {string} cls @param {string} [text] */
const el = (tag, cls, text = '') => { const e = document.createElement(tag); e.className = cls; if (text) e.textContent = text; return e; };
/** @param {string} v */
const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** A role's row: its NOG ID. @param {{ id: string }} entry */
const roleKey = (entry) => `o:${entry.id}`;
/** @param {Branding} b */
const brandKey = (b) => `b:${b.id}`;
/** @returns {Map<string, any>} */
const drafts = () => app.resourceDrafts;

// Labels (62) and vehicles (user 2026-10-20): the project's own lists, kept the same way ("tags": a name and a colour)
const TAGS = /** @type {Record<TagKind, { prefix: string, flag: number, list: () => Label[], set: (l: Label[]) => void, error: () => null | string,
  write: (fs: any, l: any[]) => Promise<void>, make: (n: number) => any, type: string, add: string, unreadable: string, deleteConfirm: string }>} */ ({
  label: { prefix: 'l:', flag: 256, list: () => app.labels ?? [], set: (l) => { app.labels = l; }, error: () => app.labelsError, write: writeLabels, make: newLabel,
    type: 'rsTypeLabel', add: 'labelAdd', unreadable: 'labelsUnreadable', deleteConfirm: 'labelDeleteConfirm' },
  vehicle: { prefix: 'v:', flag: 512, list: () => app.vehicles ?? [], set: (l) => { app.vehicles = l; }, error: () => app.vehiclesError, write: writeVehicles, make: (n) => newVehicle(n, app.meta?.codespace ?? ''),
    type: 'rsTypeVehicle', add: 'vehicleAdd', unreadable: 'vehiclesUnreadable', deleteConfirm: 'vehicleDeleteConfirm' },
});
const TAG_KINDS = /** @type {TagKind[]} */ (['label', 'vehicle']);
/** @param {TagKind} kind @param {Label} l */
const tagKey = (kind, l) => `${TAGS[kind].prefix}${l.id}`;
/** The tag kind of a row ID, if it is one. @param {string} id @returns {TagKind | null} */
const tagKindOf = (id) => TAG_KINDS.find((k) => id.startsWith(TAGS[k].prefix)) ?? null;
/** @param {Resource} r @returns {r is Resource & { kind: TagKind }} */
const isTag = (r) => r.kind === 'label' || r.kind === 'vehicle';

/** The lines (file codes) that use each name of this kind (its row's #TTC cells: flags 256 for labels, 512 for vehicles). @param {TagKind} kind */
function tagUsage(kind) {
  /** @type {Map<string, string[]>} */
  const count = new Map();
  const flag = TAGS[kind].flag;
  for (const r of liveRouteTexts()) {
    const names = new Set([...r.text.matchAll(/^[ \t]*#TTC;[^;\r\n]*;[^;\r\n]*;[^;\r\n]*;([^;\r\n]*);(\d+)\s*$/gm)].filter((m) => Number(m[2]) === flag).map((m) => m[1]));
    for (const n of names) count.set(n, [...(count.get(n) ?? []), r.code]);
  }
  return count;
}

// ─── Use ────────────────────────────────────────────────────────────────────
/** The lines (file codes) that name each ID, in #SEK (organisations; also a table set's own operator) or #MRK (brands; #BRA in older files). */
function usage() {
  /** @type {Map<string, string[]>} */
  const count = new Map();
  for (const r of liveRouteTexts()) {
    const ids = new Set([...[...r.text.matchAll(/^[ \t]*#(?:SEK|MRK|BRA);([^;\r\n]*)/gm)].map((m) => m[1].trim()), ...tableSetOperatorIds(r.text)]);
    for (const id of ids) count.set(id, [...(count.get(id) ?? []), r.code]);
  }
  return count;
}

/** The compound trains that have this vehicle among their trains. @param {string} id @returns {string[]} */
const compoundsOf = (id) => (app.vehicles ?? []).filter((v) => v.vehicleKind === 'compoundTrain' && (v.trains ?? []).some((t) => t.vehicleId === id)).map((v) => v.name);

// ─── The rows ───────────────────────────────────────────────────────────────
/** @returns {Resource[]} */
export function allResources() {
  const used = usage();
  /** @type {Resource[]} */
  const rows = [];
  const saved = new Set(app.brandings.map(brandKey));
  for (const b of app.brandings) {
    const draft = drafts().get(brandKey(b));
    const shown = draft ?? b;
    rows.push({ id: brandKey(b), kind: 'branding', name: shown.name, branding: shown, used: (used.get(b.id) ?? []).length, usedBy: used.get(b.id) ?? [], unsaved: !!draft, isNew: false });
  }
  for (const [id, d] of drafts()) {
    if (id.startsWith('b:') && !saved.has(id)) rows.push({ id, kind: 'branding', name: d.name, branding: d, used: 0, usedBy: [], unsaved: true, isNew: true });
  }
  // Column labels (62) and vehicles: the project's own, like merkevarer
  for (const kind of TAG_KINDS) {
    const tused = tagUsage(kind);
    const savedT = new Set(TAGS[kind].list().map((l) => tagKey(kind, l)));
    for (const l of TAGS[kind].list()) {
      const draft = drafts().get(tagKey(kind, l));
      const shown = draft ?? l;
      rows.push({ id: tagKey(kind, l), kind, name: shown.name, tag: shown, used: (tused.get(l.name) ?? []).length, usedBy: tused.get(l.name) ?? [], compounds: kind === 'vehicle' ? compoundsOf(l.id) : [], unsaved: !!draft, isNew: false });
    }
    for (const [id, d] of drafts()) {
      if (tagKindOf(id) === kind && !savedT.has(id)) rows.push({ id, kind, name: d.name, tag: d, used: 0, usedBy: [], unsaved: true, isNew: true });
    }
  }
  if (!app.orgsError) {
    for (const c of app.orgs) {
      const changed = app.orgChanges.changed.includes(c.organisationId || c.name);
      for (const role of ROLES) {
        const entry = c[role];
        if (!entry) continue;
        rows.push({ id: roleKey(entry), kind: 'org', role, name: c.name, company: c, entry, unsaved: drafts().has(roleKey(entry)),
          used: (used.get(entry.id) ?? []).length, usedBy: used.get(entry.id) ?? [], changed, gone: app.orgChanges.missing.includes(entry.id) });
      }
    }
  }
  return rows;
}

/** @param {string} id */
const resource = (id) => allResources().find((r) => r.id === id) ?? null;

/** @param {Resource} r */
function detail(r) {
  if (r.kind === 'branding') return r.branding.url;
  if (r.kind === 'vehicle') return vehicleDetail(/** @type {any} */ (r.tag));
  if (isTag(r)) return r.tag.colour;
  return r.company.companyNumber ? `${t('orgCompanyNumber')} ${r.company.companyNumber}` : '';
}

/** The role's alias prefix in this project: "ABC:Authority:". @param {'authority' | 'operator'} role */
const aliasPrefix = (role) => `${app.meta?.codespace ?? ''}:${role === 'authority' ? 'Authority' : 'Operator'}:`;

/** @param {Resource} r */
function exportIds(r) {
  if (r.kind === 'branding') return r.branding.id;
  if (r.kind === 'vehicle') { const v = normalizeVehicle(r.tag); return v.source !== 'project' && v.vehicleKind !== 'compoundTrain' ? v.vehicleTypeRef : vehicleExportId(v, app.meta?.codespace ?? ''); }
  if (isTag(r)) return '';
  return r.entry.alias || generatedAlias(r.entry.id, app.meta?.codespace ?? '');
}

/** @param {Resource} r */
function statusCell(r) {
  const parts = [];
  if (r.kind === 'org' && r.changed) parts.push(`<span class="lv-tag ending">${esc(t('orgChanged'))}</span>`);
  if (r.kind === 'org' && r.gone) parts.push(`<span class="lv-tag expired">${esc(t('orgGone'))}</span>`);
  if (r.unsaved) parts.push(unsavedDot());
  return parts.join(' ');
}

/** @param {Resource} r */
const typeKey = (r) => (r.kind === 'org' ? r.role : r.kind === 'vehicle' && /** @type {any} */ (r.tag).vehicleKind === 'compoundTrain' ? 'compoundTrain' : r.kind);
/** @param {Resource} r */
const typeText = (r) => t(r.kind === 'branding' ? 'rsTypeBranding' : r.kind === 'vehicle' && /** @type {any} */ (r.tag).vehicleKind === 'compoundTrain' ? 'rsTypeCompound' : isTag(r) ? TAGS[r.kind].type : r.role === 'authority' ? 'roleAuthority' : 'roleOperator');
/** The name, with the role when the company has both (the navigator). @param {Resource} r */
export const navName = (r) => (r.kind === 'org' && r.company.authority && r.company.operator ? `${r.name} · ${typeText(r)}` : r.name || t('tableSetUnnamed'));

// ─── Saving and deleting ────────────────────────────────────────────────────
/** Write brandings with the given drafts applied; unnamed ones are not saved. @param {string[]} ids */
async function saveBrandings(ids) {
  const fs = app.fs;
  if (!fs || app.brandingsError) return;
  let list = [...app.brandings];
  /** @type {string[]} */ const written = [];
  for (const id of ids) {
    const d = drafts().get(id);
    if (!d || !d.name.trim()) continue; // an unnamed one stays a draft, with all its other edits
    const at = list.findIndex((b) => brandKey(b) === id);
    if (at >= 0) list[at] = { ...d }; else list = [...list, { ...d }];
    written.push(id);
  }
  if (!written.length) return;
  if (!(await runAction(() => writeBrandings(fs, list.filter((b) => b.name.trim()))))) return; // a failed write: still a draft, the list as it was
  app.brandings = list;
  for (const id of written) drafts().delete(id);
}

/** Is this name missing, or already used by another of the same kind (a vehicle may share a label's name)?
 *  @param {TagKind} kind @param {string} id @param {string} name */
function tagNameProblem(kind, id, name, list = TAGS[kind].list(), withDrafts = true) {
  const n = name.trim();
  if (!n || n.includes(';')) return true; // ; separates ERN fields
  const same = (/** @type {string} */ other) => other.trim().toLowerCase() === n.toLowerCase();
  return list.some((l) => tagKey(kind, l) !== id && same(l.name))
    || withDrafts && [...drafts()].some(([k, d]) => tagKindOf(k) === kind && k !== id && !list.some((l) => tagKey(kind, l) === k) && same(d.name));
}

/** Write labels or vehicles with the given drafts applied; unnamed or doubled ones are not saved. @param {TagKind} kind @param {string[]} ids */
async function saveTags(kind, ids) {
  const fs = app.fs;
  const tag = TAGS[kind];
  if (!fs || tag.error() || !ids.length) return;
  let list = [...tag.list()];
  /** @type {string[]} */ const written = [];
  for (const id of ids) {
    const d = drafts().get(id);
    if (!d || tagNameProblem(kind, id, d.name, list, false) || kind === 'vehicle' && Object.keys(vehicleProblems(d)).length) continue;
    written.push(id); // checked against what is saved so far: a second new one with the same name is refused
    const at = list.findIndex((l) => tagKey(kind, l) === id);
    let saved = { ...d, name: d.name.trim() };
    if (kind === 'vehicle' && !saved.vehicleTypeId) saved.vehicleTypeId = vehicleTypeIdFor(app.meta?.codespace ?? '');
    if (kind === 'vehicle') saved = withDerived(normalizeVehicle(saved), list.map(normalizeVehicle));
    if (at >= 0) list[at] = saved; else list = [...list, saved];
  }
  if (!written.length) return;
  if (!(await runAction(() => tag.write(fs, list)))) return; // a failed write: still drafts, the list as it was
  tag.set(list);
  for (const id of written) drafts().delete(id);
}

/** Delete labels or vehicles (lines that use them keep the name, shown grey). @param {TagKind} kind @param {string[]} ids */
async function deleteTags(kind, ids) {
  const tag = TAGS[kind];
  const picked = /** @type {Resource[]} */ (ids.map(resource).filter((r) => r && r.kind === kind));
  if (!picked.length || tag.error()) return;
  const users = picked.reduce((n, r) => n + r.used, 0);
  const compounds = [...new Set(picked.flatMap((r) => /** @type {any} */ (r).compounds ?? []))].filter((n) => !picked.some((r) => r.name === n)); // a compound deleted with its parts needs no warning about them
  let ask = users ? t(tag.deleteConfirm, picked.length, users) : t('deleteUnusedAsk', picked.map((r) => r.name || t('tableSetUnnamed')).join(', '), picked.length);
  if (compounds.length) ask += ` ${t('vehicleInCompound', compounds.join(', '))}`;
  if (!confirm(ask)) return;
  const gone = new Set(picked.map((r) => r.id));
  const keep = tag.list().filter((l) => !gone.has(tagKey(kind, l)));
  const fs = app.fs;
  if (fs && !(await runAction(() => tag.write(fs, keep)))) return; // a failed write: nothing is deleted
  for (const id of gone) drafts().delete(id);
  tag.set(keep);
  if (app.resourceSelected && gone.has(app.resourceSelected)) app.resourceSelected = null;
  renderResourcesPage();
}

/** @param {TagKind} kind @param {object} [extra] fields to start with (a compound train) */
export function newTagDraft(kind, extra = {}) {
  const l = { ...TAGS[kind].make(TAGS[kind].list().length), ...extra };
  drafts().set(tagKey(kind, l), l);
  open(tagKey(kind, l));
  /** @type {HTMLInputElement | null} */ (document.querySelector('#edit-other #re-name'))?.focus();
}

/** Write the organisations with this role's alias draft applied (not when the alias is wrong). @param {string} id */
async function saveOrg(id) {
  const fs = app.fs;
  const d = drafts().get(id);
  if (!fs || d == null || app.orgsError) return;
  const nog = id.slice(2);
  const hit = app.orgs.flatMap((c) => ROLES.map((role) => ({ role, entry: c[role] }))).find((x) => x.entry?.id === nog);
  if (!hit?.entry || aliasProblem(nog, d.suffix, hit.role)) return;
  const entry = hit.entry, before = { alias: entry.alias, incoming: entry.incoming };
  entry.alias = d.suffix.trim() ? aliasPrefix(hit.role) + d.suffix.trim() : '';
  // incoming IDs the user removed (a NeTEx import adds them; they are only for matching)
  if (d.incoming) { if (d.incoming.length) entry.incoming = d.incoming; else delete entry.incoming; }
  if (!(await runAction(() => writeOrgs(fs, app.orgs)))) { // a failed write: the old alias is back and the draft stays
    if (before.alias === undefined) delete entry.alias; else entry.alias = before.alias;
    if (before.incoming === undefined) delete entry.incoming; else entry.incoming = before.incoming;
    return;
  }
  drafts().delete(id);
}

/** How many resources have unsaved edits. */
export const unsavedResourceCount = () => app.resourceDrafts.size;

/** Save every unsaved resource (Lagre alle endringer, Ctrl+Shift+S). @returns {Promise<boolean>} false when a draft is left (it needs a name, or the write failed) */
export async function saveAllResources() {
  const ids = [...drafts().keys()];
  await saveBrandings(ids.filter((id) => id.startsWith('b:')));
  for (const kind of TAG_KINDS) await saveTags(kind, ids.filter((id) => tagKindOf(id) === kind));
  for (const id of ids.filter((id) => id.startsWith('o:'))) await saveOrg(id);
  renderResourcesPage();
  return drafts().size === 0;
}

/** Throw away every unsaved resource edit (the caller has asked); a new one that was never saved goes too. */
export function discardAllResources() {
  drafts().clear();
  if (app.resourceSelected && !resource(app.resourceSelected)) app.resourceSelected = null;
  renderResourcesPage();
}

/** @param {string} id */
async function save(id) {
  const kind = tagKindOf(id);
  if (id.startsWith('b:')) await saveBrandings([id]); else if (kind) await saveTags(kind, [id]); else await saveOrg(id);
  renderResourcesPage();
}

/** Delete merkevarer (organisations come from the register: not deleted here). @param {string[]} ids */
async function deleteBrandings(ids) {
  const picked = /** @type {Resource[]} */ (ids.map(resource).filter((r) => r && r.kind === 'branding'));
  if (!picked.length || app.brandingsError) return;
  const users = picked.reduce((n, r) => n + r.used, 0);
  const ask = picked.length === 1 ? t('brandDeleteConfirm', picked[0].name, users) : t('brandDeleteMany', picked.length, users);
  if (!confirm(ask)) return;
  const gone = new Set(picked.map((r) => r.id));
  const keep = app.brandings.filter((b) => !gone.has(brandKey(b)));
  const fs = app.fs;
  if (fs && !(await runAction(() => writeBrandings(fs, keep)))) return; // a failed write: nothing is deleted
  for (const id of gone) drafts().delete(id);
  app.brandings = keep;
  if (app.resourceSelected && gone.has(app.resourceSelected)) app.resourceSelected = null;
  renderResourcesPage();
}

export function newBrandingDraft() {
  const b = newBranding(app.meta?.codespace ?? '');
  drafts().set(brandKey(b), b);
  open(brandKey(b));
  /** @type {HTMLInputElement | null} */ (document.querySelector('#edit-other #re-name'))?.focus();
}

/** Open a resource in the Editor; null leaves it for the line. @param {string | null} id */
function open(id) {
  showInEditor(id ? 'resource' : 'line', id);
}

/** Only one kind is deleted at a time: merkevarer, labels or vehicles (organisations come from the register). @param {string[]} ids */
const deletable = (ids) => ids.every((id) => id.startsWith('b:')) || TAG_KINDS.some((k) => ids.every((id) => tagKindOf(id) === k));
/** @param {string[]} ids */
function deleteSome(ids) {
  const kind = tagKindOf(ids[0] ?? '');
  void (kind ? deleteTags(kind, ids) : deleteBrandings(ids));
}

// ─── The lists (four groups of the Lists page: Brandings, Vehicles, Organisations, Labels) ─────────────────
/** @param {(r: Resource) => boolean} own */
function resourceSpec(id, own, tools, opts = {}) {
  const typeCol = { key: 'type', label: () => t('rsColType'), width: '110px', sort: typeText, cell: (/** @type {Resource} */ r) => esc(typeText(r)), text: typeText };
  return /** @type {import('./list-view.js').ListSpec} */ ({
    id,
    defaultSort: { col: 'name', dir: 1 },
    rows: () => allResources().filter(own),
    rowId: (r) => r.id,
    columns: [
      ...(opts.type ? [typeCol] : []),
      { key: 'name', label: () => t('ltCol_name'), width: 'minmax(0, 2fr)', sort: (r) => r.name,
        cell: (r) => (r.kind === 'label' ? `<span class="nav-swatch nav-swatch-label" style="background:${esc(r.tag.colour)}"></span>` : '') + esc(r.name || t('tableSetUnnamed')), text: (r) => r.name },
      ...(opts.code ? [{ key: 'code', label: () => t('ltCol_code'), width: '90px', sort: (/** @type {Resource} */ r) => (r.kind === 'vehicle' ? /** @type {any} */ (r.tag).shortCode || r.name : ''),
        cell: (/** @type {Resource} */ r) => (r.kind === 'vehicle' ? itemChipHtml('vehicle', { name: r.tag.name, shortCode: /** @type {any} */ (r.tag).shortCode, colour: r.tag.colour }, { size: 'sm', link: false }) : ''),
        text: (/** @type {Resource} */ r) => (r.kind === 'vehicle' ? /** @type {any} */ (r.tag).shortCode || r.name : '') }] : []),
      { key: 'detail', label: () => t('rsColDetail'), width: 'minmax(0, 1.5fr)', sort: detail, cell: (r) => esc(detail(r)), text: detail },
      { key: 'export', label: () => t('orgAliasLabel'), width: 'minmax(0, 1.5fr)', sort: exportIds, cell: (r) => esc(exportIds(r)), text: exportIds },
      { key: 'used', label: () => t('calColUsed'), width: '90px', sort: (r) => r.used, cell: (r) => esc(t('orgUsedBy', r.used)), text: (r) => String(r.used) },
      { key: 'status', label: () => t('ltCol_status'), width: '200px', cell: statusCell },
    ],
    search: (r) => [r.name, detail(r), exportIds(r)],
    renderFinders: opts.finder,
    matches: opts.matches,
    tools: [
      ...tools,
      { id: 'rs-edit', label: () => t('lvEdit'), enabled: (sel) => sel.length === 1, run: (sel) => open(sel[0]) },
      { id: 'rs-del', label: () => t('ltDelete'), danger: true, enabled: (sel) => sel.length > 0 && deletable(sel), run: (sel) => deleteSome(sel) },
    ],
    onEdit: (id) => open(id),
    onDelete: (ids) => { if (ids.length && deletable(ids)) deleteSome(ids); },
    empty: () => t(allResources().some(own) ? 'noMatches' : 'rsNone'),
  });
}

/** The four resource groups of the Lists page: the old Resources list split by kind (list pages, 2.8 step 5). */
export function resourceGroups() {
  const isVehicle = (/** @type {Resource} */ r) => r.kind === 'vehicle';
  const orgFinder = (/** @type {HTMLElement} */ box, /** @type {Record<string, any>} */ state, /** @type {() => void} */ changed) => {
    box.innerHTML = `<select id="rs-f-type"><option value="">${esc(t('rsAllTypes'))}</option><option value="authority">${esc(t('roleAuthority'))}</option><option value="operator">${esc(t('roleOperator'))}</option></select>`;
    const f = /** @type {HTMLSelectElement} */ (box.querySelector('#rs-f-type'));
    if (state['rs-f-type'] != null) f.value = state['rs-f-type'];
    f.addEventListener('change', () => { state['rs-f-type'] = f.value; changed(); });
  };
  const vehicleFinder = (/** @type {HTMLElement} */ box, /** @type {Record<string, any>} */ state, /** @type {() => void} */ changed) => {
    box.innerHTML = `<select id="rs-f-type"><option value="">${esc(t('rsAllTypes'))}</option><option value="vehicle">${esc(t('rsTypeVehicle'))}</option><option value="compoundTrain">${esc(t('rsTypeCompound'))}</option></select>`;
    const f = /** @type {HTMLSelectElement} */ (box.querySelector('#rs-f-type'));
    if (state['rs-f-type'] != null) f.value = state['rs-f-type'];
    f.addEventListener('change', () => { state['rs-f-type'] = f.value; changed(); });
  };
  const byType = (/** @type {Resource} */ r, /** @type {Record<string, any>} */ st) => !st['rs-f-type'] || typeKey(r) === st['rs-f-type'];
  return [
    { kind: 'branding', title: () => t('navGBranding'), spec: resourceSpec('brandings', (r) => r.kind === 'branding', []) },
    { kind: 'vehicle', title: () => t('navGVehicle'), spec: resourceSpec('vehicles', isVehicle, [], { type: true, code: true, finder: vehicleFinder, matches: byType }) },
    { kind: 'org', title: () => t('navGOrg'), spec: resourceSpec('orgs', (r) => r.kind === 'org', [
      { id: 'rs-refresh', label: () => t('rsRefresh'), enabled: () => app.orgRegisterStatus !== 'loading', run: () => { void refreshRegister(); } },
    ], { type: true, finder: orgFinder, matches: byType }) },
    { kind: 'label', title: () => t('navGLabel'), spec: resourceSpec('labels', (r) => r.kind === 'label', []) },
  ];
}

// ─── The editors (drawn into the Editor's content area, step 4) ───────────────
/**
 * The editor's footer: state, Forkast, Lagre.
 * @param {Resource} r @param {boolean} valid
 */
function footer(r, valid) {
  const foot = el('div', 'ce-foot');
  const state = el('span', 're-state ef-state'); if (r.unsaved) state.innerHTML = unsavedState();
  const discard = /** @type {HTMLButtonElement} */ (el('button', 're-discard ef-discard', t('discardLine')));
  discard.disabled = !r.unsaved;
  discard.addEventListener('click', () => {
    drafts().delete(r.id);
    if (r.kind !== 'org' && r.isNew) open(null); else renderResourcesPage();
  });
  const saveBtn = /** @type {HTMLButtonElement} */ (el('button', `re-save ef-save-btn${r.unsaved ? ' dirty' : ''}`, t(r.unsaved ? 'save' : 'savedBtn')));
  saveBtn.disabled = !r.unsaved || !valid;
  saveBtn.addEventListener('click', () => { void save(r.id); });
  foot.append(el('span', 'ef-spacer'), state, discard, saveBtn);
  return foot;
}

/** Mark the footer as changed without rebuilding the form (the field keeps its focus). @param {HTMLElement} main @param {boolean} valid */
function touched(main, valid) {
  { const st = main.querySelector('.re-state'); if (st) st.innerHTML = unsavedState(); }
  const s = /** @type {HTMLButtonElement} */ (main.querySelector('.re-save'));
  s.disabled = !valid;
  s.textContent = t('save');
  s.classList.add('dirty');
  /** @type {HTMLButtonElement} */ (main.querySelector('.re-discard')).disabled = false;
}

/** @param {HTMLElement} main @param {string} label @param {HTMLElement} field */
function row(main, label, field) {
  const line = el('div', 're-row');
  line.append(el('span', 're-label', label), field);
  main.appendChild(line);
}

/** @param {HTMLElement} main @param {Resource & { kind: 'branding' }} r */
function brandingForm(main, r) {
  main.appendChild(el('div', 're-title', `${t('rsTypeBranding')} · ${r.name || t('tableSetUnnamed')}`));
  if (app.brandingsError) main.appendChild(el('p', 'assets-status bad', t('brandsUnreadable')));
  for (const field of /** @type {('name' | 'url')[]} */ (['name', 'url'])) {
    const input = /** @type {HTMLInputElement} */ (el('input', 're-in'));
    input.id = `re-${field}`;
    input.value = r.branding[field];
    input.autocomplete = 'off';
    if (field === 'name') input.classList.toggle('invalid', !r.branding.name.trim());
    input.addEventListener('keydown', (e) => e.stopPropagation());
    input.addEventListener('input', () => {
      const d = { ...(drafts().get(r.id) ?? r.branding), [field]: input.value };
      drafts().set(r.id, d);
      const valid = !!d.name.trim();
      if (field === 'name') input.classList.toggle('invalid', !valid);
      touched(main, valid && !app.brandingsError);
    });
    row(main, t(field === 'name' ? 'brandName' : 'brandUrl'), input);
  }
  row(main, t('rsColId'), el('span', 're-static', r.branding.id));
  main.appendChild(usedByList(r.usedBy));
  main.appendChild(footer(r, !!r.branding.name.trim() && !app.brandingsError));
  if (!r.isNew) {
    const del = el('button', 're-del danger', t('ltDelete'));
    del.addEventListener('click', () => { void deleteBrandings([r.id]); });
    /** @type {HTMLElement} */ (main.querySelector('.ce-foot')).prepend(del);
  }
}

/** The list's detail for a vehicle: short code, train or compound train, mode, fuel (a register vehicle: its reference). @param {any} v */
function vehicleDetail(v) {
  v = normalizeVehicle(v);
  const compound = v.vehicleKind === 'compoundTrain';
  return [v.shortCode, compound ? t('rsTypeCompound') : isTrainNow(v) ? t('rsTypeTrain') : '', v.transportMode ? modeLabel(v.transportMode, getLang()) : '',
    !compound && v.source !== 'project' ? v.vehicleTypeRef : v.fuelType ? t(`fuel_${v.fuelType}`) : ''].filter(Boolean).join(' · ');
}

/** A label's or a vehicle's editor: name and colour (a vehicle also has its own data). @param {HTMLElement} main @param {Resource & { kind: TagKind }} r */
function tagForm(main, r) {
  const kind = r.kind, tag = TAGS[kind];
  const compound = kind === 'vehicle' && /** @type {any} */ (r.tag).vehicleKind === 'compoundTrain';
  const base = kind === 'vehicle' ? normalizeVehicle(r.tag) : r.tag;
  const heading = compound ? 'rsTypeCompound' : kind === 'vehicle' && isTrainNow(drafts().get(r.id) ?? base) ? 'rsTypeTrain' : tag.type;
  main.appendChild(el('div', 're-title', `${t(heading)} · ${r.name || t('tableSetUnnamed')}`));
  if (tag.error()) main.appendChild(el('p', 'assets-status bad', t(tag.unreadable)));
  const cur = () => drafts().get(r.id) ?? base;
  const valid = () => !tagNameProblem(kind, r.id, cur().name) && !tag.error() && (kind !== 'vehicle' || !Object.keys(vehicleProblems(cur())).length);
  /** @type {any} */
  const ctx = { main, id: r.id, cur, valid, drafts, touched, row, el, redraw: () => open(r.id), codespace: app.meta?.codespace ?? '', vehicles: (app.vehicles ?? []).map(normalizeVehicle), colourRow: () => {} };
  if (kind === 'vehicle' && !compound) sourceField(ctx);
  const name = /** @type {HTMLInputElement} */ (el('input', 're-in'));
  name.id = 're-name';
  name.value = r.tag.name;
  name.autocomplete = 'off';
  name.classList.toggle('invalid', tagNameProblem(kind, r.id, r.tag.name));
  name.addEventListener('keydown', (e) => e.stopPropagation());
  name.addEventListener('input', () => {
    drafts().set(r.id, { ...cur(), name: name.value });
    name.classList.toggle('invalid', tagNameProblem(kind, r.id, name.value));
    touched(main, valid());
  });
  row(main, t('labelName'), name);
  main.appendChild(el('div', 're-note', t('labelRenameNote')));
  // The colour: a picker and a few ready ones
  const colourRow = () => {
    const chipItem = (/** @type {string} */ c) => ({ name: cur().name, shortCode: /** @type {any} */ (cur()).shortCode, colour: c });
    const field = colourField({ kind, id: 're-colour', colour: r.tag.colour, item: chipItem, swatches: LABEL_COLOURS,
      onChange: (c) => { drafts().set(r.id, { ...cur(), colour: c }); touched(main, valid()); } });
    // the preview follows the name and the short code as they are typed (the form's own handlers have run by now)
    main.addEventListener('input', () => { field.input.value = cur().colour; field.refresh(); });
    row(main, t(kind === 'vehicle' ? 'vehColour' : 'labelColour'), field.el);
    if (kind === 'vehicle') main.appendChild(el('div', 're-note', t('vehColourNote')));
  };
  ctx.colourRow = colourRow;
  if (kind === 'vehicle') {
    vehicleBody(ctx);
    idRow(ctx, compound ? t('compoundId') : isTrainNow(cur()) ? t('vehTrainId') : t('vehTypeId'));
  } else colourRow();
  main.appendChild(usedByList(r.usedBy));
  main.appendChild(footer(r, valid()));
  if (!r.isNew) {
    const del = el('button', 're-del danger', t('ltDelete'));
    del.addEventListener('click', () => { void deleteTags(kind, [r.id]); });
    /** @type {HTMLElement} */ (main.querySelector('.ce-foot')).prepend(del);
  }
}

/**
 * Is this alias wrong? Only the part after the prefix is typed: it may hold A–Z, a–z, 0–9, - and _,
 * and no other organisation may end up with the same ID.
 * @param {string} nog @param {string} suffix @param {'authority' | 'operator'} role
 */
function aliasProblem(nog, suffix, role) {
  const typed = suffix.trim();
  if (typed && !/^[A-Za-z0-9_-]+$/.test(typed)) return t('orgAliasChars');
  const alias = typed ? aliasPrefix(role) + typed : '';
  const trial = app.orgs.map((c) => ({ ...c,
    authority: c.authority && (c.authority.id === nog ? { ...c.authority, alias } : c.authority),
    operator: c.operator && (c.operator.id === nog ? { ...c.operator, alias } : c.operator) }));
  return aliasIssues(trial, app.meta?.codespace ?? '').some((i) => i.nogId === nog && i.code === 'org-alias-duplicate') ? t('orgAliasDuplicate') : '';
}

/** The part of a saved alias after the role's prefix (an alias from another codespace keeps its own last part). @param {string} alias */
const suffixOf = (alias) => (alias ? alias.split(':').slice(2).join(':') || alias : '');

/** @param {HTMLElement} main @param {Resource & { kind: 'org' }} r */
function orgForm(main, r) {
  const c = r.company, entry = r.entry, role = r.role;
  main.appendChild(el('div', 're-title', `${typeText(r)} · ${c.name}`));
  // Everything from the register, read-only, in one place: the company, then this role's contact
  const facts = el('div', 're-facts');
  const ct = entry.contact ?? {};
  for (const [label, value] of [[t('orgCompanyNumber'), c.companyNumber], [t('rsLegalName'), c.legalName], [t('rsTradingName'), c.tradingName],
    [t('brandUrl'), ct.url], [t('rsEmail'), ct.email], [t('rsPhone'), ct.phone], [t('rsNogId'), entry.id]]) {
    if (!value) continue;
    // label and value in the form's two columns, like the fields below (read-only: the register owns them)
    const line = el('div', 're-row re-fact');
    const val = el('span', 're-static re-fact-v');
    if (label === t('brandUrl') && /^https?:\/\//i.test(String(value))) {
      const a = /** @type {HTMLAnchorElement} */ (el('a', '', String(value)));
      a.href = String(value); a.target = '_blank'; a.rel = 'noopener noreferrer';
      val.appendChild(a);
    } else val.textContent = String(value);
    line.append(el('span', 're-label', label), val);
    facts.appendChild(line);
  }
  if (r.changed) facts.appendChild(el('div', 'org-mark', t('orgChanged')));
  if (r.gone) facts.appendChild(el('div', 'org-mark bad', t('orgGone')));
  main.appendChild(facts);

  const cs = app.meta?.codespace ?? '';
  const draft = drafts().get(r.id);
  const input = /** @type {HTMLInputElement} */ (el('input', 're-alias'));
  input.dataset.nog = entry.id;
  input.value = draft ? draft.suffix : suffixOf(entry.alias ?? '');
  input.placeholder = suffixOf(generatedAlias(entry.id, cs));
  input.autocomplete = 'off';
  input.spellcheck = false;
  const msg = el('span', 'org-alias-msg');
  const check = () => { const p = aliasProblem(entry.id, input.value, role); input.classList.toggle('invalid', !!p); msg.textContent = p; return !p; };
  check();
  input.addEventListener('keydown', (e) => e.stopPropagation());
  input.addEventListener('input', () => {
    drafts().set(r.id, { ...drafts().get(r.id), suffix: input.value });
    touched(main, check() && !app.orgsError);
  });
  const field = el('span', 're-alias-field');
  field.append(el('span', 're-alias-prefix', aliasPrefix(role)), input);
  const line = el('div', 're-row');
  line.append(el('span', 're-label', t('orgAliasLabel')), field, msg);
  main.appendChild(line);
  const incoming = /** @type {string[]} */ (draft?.incoming ?? entry.incoming ?? []);
  if (incoming.length || entry.incoming?.length) {
    const row = el('div', 're-row re-incoming');
    const chips = el('span', 're-chips');
    for (const id of incoming) {
      const chip = el('span', 're-chip', id);
      const x = /** @type {HTMLButtonElement} */ (el('button', 're-chip-x', '×'));
      x.title = t('impIncomingRemove', id);
      x.addEventListener('click', () => {
        drafts().set(r.id, { suffix: input.value, incoming: incoming.filter((v) => v !== id) });
        renderResourcesPage();
      });
      chip.appendChild(x);
      chips.appendChild(chip);
    }
    row.append(el('span', 're-label', t('impIncoming')), chips, el('span', 'n2-hint', t('impIncomingHint')));
    main.appendChild(row);
  }
  main.appendChild(usedByList(r.usedBy));
  main.appendChild(footer(r, check() && !app.orgsError));
}

/** One resource's editor, as it was on the Resources page, without its own navigator. @param {HTMLElement} host @param {Resource} r */
export function renderResourceEditor(host, r) {
  const wrap = el('div', 're-editor');
  const main = el('div', 're-main');
  if (r.kind === 'branding') brandingForm(main, r); else if (isTag(r)) tagForm(main, r); else orgForm(main, r);
  wrap.append(main);
  host.appendChild(wrap);
}

// ─── The page ───────────────────────────────────────────────────────────────
/** The Lists page and the editor (when it shows a resource) are drawn again. */
export function renderResourcesPage() {
  redrawEditor();
  renderLists();
}

/** The Editor's resource editor: false when the resource is gone (deleted, or a new one thrown away). @param {HTMLElement} host */
function renderEditorHost(host) {
  const r = app.resourceSelected ? resource(app.resourceSelected) : null;
  if (!r) { app.resourceSelected = null; return false; }
  renderResourceEditor(host, r);
  return true;
}

let keysWired = false;
export function initResourcesPage() {
  onRefresh(redrawEditor);
  registerEditor('resource', renderEditorHost);
  if (keysWired) return;
  keysWired = true;
  // Ctrl+S (user 2026-10-21): in an editor it saves that resource, on the list every unsaved one (as Kalendere)
  document.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.key.toLowerCase() !== 's' || currentPage() !== 'edit' || app.editorKind !== 'resource' || document.querySelector('dialog[open]')) return;
    e.preventDefault();
    if (app.resourceSelected) void save(app.resourceSelected);
  }, true);
}
