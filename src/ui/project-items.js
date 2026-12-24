// The shared item model (2.8 step 2, backlog 88): every thing in the project that the user opens and edits,
// as one kind of row. The navigator reads it now; the list view (2.8 part H) will reuse it. Pure reading:
// nothing here changes the project except openItem, which opens an item where it is edited.
import { app } from './state.js';
import { showInEditor } from './editor-host.js';
import { t } from '../i18n/strings.js';
import { selectRoute } from './route-editor.js';
import { lineRows, sortLines, loadLineSort, justCreatedLines } from './line-rows.js';
import { lineOrder } from './line-table.js';
import { modeIconSvg } from './mode-icons.js';
import { BRANDING_ICON, ORG_ICON, NETWORK_ICON, CAL_GLYPH } from './kind-icons.js';
import { calendarState, normalizeRanges } from '../core/calendars.js';
import { calendarOrder, current as currentCalendar, today } from './calendars-page.js';
import { allResources, navName } from './resources-page.js';
import { allNetworks } from './networks.js';
import { itemChipHtml } from './components.js';

/** @typedef {'line'|'calendar'|'branding'|'vehicle'|'org'|'label'|'network'} ItemKind */
/**
 * @typedef {{ kind: ItemKind, id: string, name: string, search: string, iconSvg: string,
 *   state?: 'expired'|'current'|'future', unsaved: boolean, errors: number, warnings: number,
 *   notExported?: boolean, active: boolean, title?: string, chipHtml?: string }} Item
 */

/** The groups, most used first (spec §8d). */
export const ITEM_KINDS = /** @type {ItemKind[]} */ (['line', 'calendar', 'branding', 'vehicle', 'org', 'label', 'network']);

/** @param {string} s */
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** A small calendar glyph (the marker's colour comes from CSS, by the row's state). */

/**
 * The lines as the Lines page shows them (its filter and order), so the navigator steps through the same set;
 * the open line is always there. Before the list has been shown: every line, by code.
 * @returns {import('./line-rows.js').LineRow[]}
 */
export function lineRowsInOrder() {
  const all = lineRows();
  const order = lineOrder().filter((code) => all.some((r) => r.code === code));
  if (!order.length) return sortLines(all, loadLineSort());
  for (const code of justCreatedLines) { if (order.includes(code)) justCreatedLines.delete(code); else if (all.some((r) => r.code === code)) order.push(code); else justCreatedLines.delete(code); }
  if (app.activeRoute && !order.includes(app.activeRoute) && all.some((r) => r.code === app.activeRoute)) order.unshift(app.activeRoute);
  return order.map((code) => /** @type {any} */ (all.find((r) => r.code === code)));
}

/** @returns {Item[]} */
function lineItems() {
  return lineRowsInOrder().map((r) => {
    const errors = r.damaged ? 1 : r.errors;
    const warnings = r.damaged ? 0 : r.warnings;
    const problems = errors + warnings;
    return {
      kind: 'line', id: r.code, name: r.label,
      search: [r.label, r.publicCode, r.name, r.brand].filter(Boolean).join(' '),
      iconSvg: modeIconSvg(r.mode, r.submode),
      unsaved: r.unsaved, errors, warnings, notExported: !r.exported, active: app.activeRoute === r.code && app.editorKind === 'line',
      title: [r.name || r.label, r.publicCode, r.sharesIdsWith.length ? `${r.code}.txt · ${t('ltSharedIds', r.sharesIdsWith.map((c) => `${c}.txt`).join(', '))}` : '', r.unsaved ? t('unsavedTip') : '', r.damaged ? t('statusDamaged') : '',
        problems && !r.damaged ? t('checkSummary', r.errors, r.warnings) : ''].filter(Boolean).join(' · '),
    };
  });
}

/** @returns {Item[]} */
function calendarItems() {
  const now = today();
  const ids = calendarOrder();
  const seen = new Set(ids);
  // a new draft is always listed, even when the Calendars page has filtered it away
  for (const id of app.calendarDrafts.keys()) if (!seen.has(id)) ids.push(id);
  /** @type {Item[]} */
  const out = [];
  for (const id of ids) {
    const cal = currentCalendar(id);
    if (!cal) continue;
    const state = calendarState(cal, now);
    const empty = !normalizeRanges(cal.ranges).length;
    const name = cal.name || t('tableSetUnnamed');
    out.push({
      kind: 'calendar', id, name, search: name, iconSvg: CAL_GLYPH, state, unsaved: app.calendarDrafts.has(id),
      errors: 0, warnings: empty ? 1 : 0, active: app.editorKind === 'calendar' && app.calendarSelected === id,
      title: [name, t(state === 'expired' ? 'navCalExpired' : state === 'future' ? 'navCalFuture' : 'navCalCurrent'), empty ? t('calStatusEmpty') : ''].filter(Boolean).join(' · '),
    });
  }
  return out;
}

/** @param {string} a @param {string} b */
const byName = (a, b) => a.localeCompare(b, 'nb');

/**
 * Brandings, vehicles, labels and organisation roles: the rows the Resources group builds.
 * @param {'branding'|'vehicle'|'label'|'org'} kind @returns {Item[]}
 */
function resourceItems(kind) {
  return allResources().filter((r) => r.kind === kind).map((r) => {
    const name = navName(r);
    /** @type {string} */
    let iconSvg = r.kind === 'branding' ? BRANDING_ICON : r.kind === 'org' ? ORG_ICON : '';
    if (r.kind === 'vehicle') iconSvg = modeIconSvg(/** @type {any} */ (r.tag).transportMode ?? '');
    else if (r.kind === 'label') iconSvg = `<span class="nav-swatch nav-swatch-label" style="background:${esc(r.tag.colour)}"></span>`;
    const gone = r.kind === 'org' && r.gone;
    const chipHtml = r.kind === 'vehicle' ? itemChipHtml('vehicle', { name: r.tag.name, shortCode: /** @type {any} */ (r.tag).shortCode, colour: r.tag.colour }, { size: 'sm', link: false }) : undefined;
    return /** @type {Item} */ ({
      kind, id: r.id, name, search: name, iconSvg, chipHtml, unsaved: r.unsaved, errors: gone ? 1 : 0, warnings: 0, active: app.editorKind === 'resource' && app.resourceSelected === r.id,
      title: [name, r.unsaved ? t('unsavedTip') : '', gone ? t('orgGone') : ''].filter(Boolean).join(' · '),
    });
  }).sort((a, b) => byName(a.name, b.name));
}

/** @returns {Item[]} */
function networkItems() {
  const all = new Map(allNetworks());
  for (const [id, d] of app.networkDrafts) all.set(id, d); // a new network not applied yet is listed too
  return [...all.values()].map((n0) => {
    const n = app.networkDrafts.get(n0.id) ?? n0;
    const name = n.name || n.code || t('tableSetUnnamed');
    const unsaved = app.networkDrafts.has(n.id);
    return /** @type {Item} */ ({ kind: 'network', id: n.id, name, search: [name, n.code].filter(Boolean).join(' '), iconSvg: NETWORK_ICON, chipHtml: itemChipHtml('network', { name: n.name, code: n.code, colour: n.colour }, { size: 'sm', link: false }), unsaved, errors: 0, warnings: 0, active: app.editorKind === 'network' && app.networkSelected === n.id, title: [name, unsaved ? t('unsavedTip') : ''].filter(Boolean).join(' · ') });
  }).sort((a, b) => byName(a.name, b.name));
}

/** @returns {{ kind: ItemKind, items: Item[] }[]} groups in the fixed order (spec §8d) */
export function projectItems() {
  if (!app.meta) return ITEM_KINDS.map((kind) => ({ kind, items: [] }));
  return [
    { kind: /** @type {ItemKind} */ ('line'), items: lineItems() },
    { kind: 'calendar', items: calendarItems() },
    { kind: 'branding', items: resourceItems('branding') },
    { kind: 'vehicle', items: resourceItems('vehicle') },
    { kind: 'org', items: resourceItems('org') },
    { kind: 'label', items: resourceItems('label') },
    { kind: 'network', items: networkItems() },
  ];
}

/**
 * Open an item in the Editor (a network in its dialog).
 * @param {Item} item
 */
export function openItem(item) {
  if (item.kind === 'line') { void selectRoute(item.id).then(() => showInEditor('line')); return; }
  if (item.kind === 'calendar') { showInEditor('calendar', item.id); return; }
  if (item.kind === 'network') { showInEditor('network', item.id); return; }
  showInEditor('resource', item.id);
}
