// The Lists tab (2.8 step 5): the lines, calendars, brandings, vehicles, organisations, labels and networks in one list,
// grouped like the navigator. Each group is the list it was on its own tab (list-view.js, createGroupedListView);
// this module puts them together, adds the Networks group, and is how the rest of the app opens a list: openList().
import { app } from './state.js';
import { $, onRefresh, onLinesChanged, setPage, currentPage } from './shell.js';
import { t } from '../i18n/strings.js';
import { toggleNewMenu } from './new-menu.js';
import { createGroupedListView, clearListFilters } from './list-view.js';
import { lineGroup } from './line-table.js';
import { calendarGroup } from './calendars-page.js';
import { resourceGroups } from './resources-page.js';
import { unsavedTotal, saveEverything, discardEverything } from './unsaved.js';
import { allNetworks, linesOfNetwork, deleteNetwork, authorityName } from './networks.js';
import { showInEditor } from './editor-host.js';
import { initNetworkEditor } from './network-editor.js';
import { unsavedDot, itemChipHtml } from './components.js';

/** @param {string} s */
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** @type {ReturnType<typeof createGroupedListView> | null} */
let view = null;

/** @param {string} id */
function editNetwork(id) {
  showInEditor('network', id);
}

/** @param {string[]} ids */
function deleteNetworks(ids) {
  for (const id of ids) {
    const n = allNetworks().get(id);
    if (!n) continue;
    if (!confirm(t('ntDeleteNetwork', n.name || n.code, linesOfNetwork(id).length))) continue;
    deleteNetwork(id);
  }
  renderLists();
}

/** The Networks group: the lines' Networks, and those no line uses (kept in data/networks.json, not exported). */
function networkGroup() {
  return {
    kind: 'network',
    title: () => t('navGNetwork'),
    spec: /** @type {import('./list-view.js').ListSpec} */ ({
      id: 'networks',
      defaultSort: { col: 'name', dir: 1 },
      rows: () => [...allNetworks().values()],
      rowId: (n) => n.id,
      columns: [
        { key: 'name', label: () => t('ltCol_name'), width: 'minmax(0, 2fr)', sort: (n) => n.name, cell: (n) => `${esc(n.name || t('tableSetUnnamed'))}${app.networkDrafts.has(n.id) ? unsavedDot() : ''}${n.code ? ` <span class="lv-sub">${esc(n.code)}</span>` : ''}${linesOfNetwork(n.id).length ? '' : ` <span class="lv-tag none" title="${esc(t('ntUnusedNote'))}">${esc(t('calStatusUnused'))}</span>`}`, text: (n) => n.name },
        { key: 'code', label: () => t('ltCol_code'), width: '90px', sort: (n) => n.code, cell: (n) => itemChipHtml('network', { name: n.name, code: n.code, colour: n.colour }, { size: 'sm', link: false }), text: (n) => n.code },
        { key: 'authority', label: () => t('ntAuthority'), width: 'minmax(0, 1.5fr)', sort: (n) => authorityName(n.authorityId), cell: (n) => esc(authorityName(n.authorityId)), text: (n) => authorityName(n.authorityId) },
        { key: 'lines', label: () => t('calColLines'), width: '90px', sort: (n) => linesOfNetwork(n.id).length, cell: (n) => String(linesOfNetwork(n.id).length), text: (n) => String(linesOfNetwork(n.id).length) },
      ],
      search: (n) => [n.name, n.code, authorityName(n.authorityId)],
      tools: [
        { id: 'nw-edit', label: () => t('lvEdit'), enabled: (sel) => sel.length === 1, run: (sel) => editNetwork(sel[0]) },
        { id: 'nw-del', label: () => t('ltDelete'), danger: true, enabled: (sel) => sel.length > 0, run: deleteNetworks },
      ],
      onEdit: editNetwork,
      onDelete: deleteNetworks,
      empty: () => t(allNetworks().size ? 'noMatches' : 'ntNone'),
    }),
  };
}

/** The groups, in the navigator's order: Lines, Calendars, Brandings, Vehicles, Organisations, Labels, Networks. */
function groups() {
  const [branding, vehicle, org, label] = resourceGroups();
  return [
    { kind: 'line', title: () => t('navGLine'), spec: lineGroup() },
    { kind: 'calendar', title: () => t('navGCalendar'), spec: calendarGroup() },
    branding, vehicle, org, label,
    networkGroup(),
  ];
}


/** The project the list was last drawn for: another one clears the search, the finders and the selection (review 53, E-18). @type {any} */
let drawnFor;

/** Draw the list when its tab is shown. */
export function renderLists() {
  const el = document.getElementById('lists-root');
  if (!el || !view) return;
  el.hidden = !app.meta;
  if (el.hidden || currentPage() !== 'lists') return;
  const anotherProject = drawnFor !== undefined && app.fs !== drawnFor;
  if (anotherProject) { clearListFilters(); app.linesFilterCal = null; }
  drawnFor = app.fs;
  view.render();
  if (anotherProject) view.refreshFinders();
}

/** The ids of a group in the order and filter the list shows them (the navigator follows it); empty before the list was shown. @param {string} kind */
export const listOrder = (kind) => (view ? view.order(kind) : []);
/** Select rows of a group (it becomes the current one). @param {string} kind @param {string[]} ids */
export const listSelect = (kind, ids) => { view?.select(kind, ids); };
/** The selected rows of a group (none when another group is the current one). @param {string} kind */
export const listSelected = (kind) => (view ? view.selectedOf(kind) : []);

/**
 * Open the Lists tab at a group: it becomes the current one, unfolded and scrolled to.
 * @param {string} kind a navigator ItemKind @param {{ filter?: { calendar?: string | null } }} [opts]
 */
export function openList(kind, opts = {}) {
  if (opts.filter && 'calendar' in opts.filter) app.linesFilterCal = opts.filter.calendar ?? null;
  setPage('lists');
  if (!view) return;
  view.focusGroup(kind);
  view.refreshFinders();
}

let keysWired = false;
export function initListsPage() {
  const el = $('lists-root');
  el.innerHTML = '';
  delete el.dataset.lv;
  drawnFor = undefined;
  view = createGroupedListView(el, {
    id: 'lists',
    groups: groups(),
    onNew: (btn) => toggleNewMenu(btn, 'below'),
    notice: () => [app.orgsError ? t('orgsUnreadable') : '', app.brandingsError ? t('brandsUnreadable') : '', app.calendarsError ? t('calsUnreadable') : ''].filter(Boolean).join(' '),
    footer: {
      count: unsavedTotal,
      save: async () => { await saveEverything(); },
      discard: discardEverything,
    },
  });
  initNetworkEditor();
  onRefresh(renderLists);
  onLinesChanged(renderLists);
  if (keysWired) return;
  keysWired = true;
  // Ctrl+S on the list saves everything that is unsaved (as the footer's Save all)
  document.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.key.toLowerCase() !== 's' || currentPage() !== 'lists' || document.querySelector('dialog[open]')) return;
    e.preventDefault();
    void (async () => { await saveEverything(); renderLists(); })();
  }, true);
}
