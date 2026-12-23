// The shared list frame for the groups of the Lists tab: lines, calendars, resources and the rest (list pages, decided 2026-10-16):
// - a left pane (a toolkit, resizable) with "Finn" (search, filters) above and "Verktøy" (actions)
//   below a clear line; the only thing above the list itself is the row of sortable column headers;
// - each row is a record line, and — where a calendar is involved — a timeline band under it across
//   the whole width, with a validity strip at the left edge;
// - selection by click, Shift-click and Ctrl-click (no checkboxes); double-click or Enter edits;
//   arrows, Shift+arrows, Ctrl+A, Delete and Ctrl+C (the rows as plain text) work as usual;
// - the state (search, filters, sort, selection, scroll) lasts the session: a page reload resets it.
import { unsavedState } from './components.js';
import { t, getLang } from '../i18n/strings.js';
import { validityBar, todayYmd } from './validity-bar.js';
import { pick } from './selection.js';
import { addDays } from '../core/calendars.js';

/**
 * @typedef {{ key: string, label: () => string, cell: (row: any) => string, text?: (row: any) => string,
 *             sort?: (row: any) => string | number, width?: string }} Column  cell is HTML
 * @typedef {{ id: string, label: () => string, enabled?: (sel: string[]) => boolean, run: (sel: string[]) => void, danger?: boolean }} Tool
 * @typedef {{ id: string, rows: () => any[], rowId: (row: any) => string, columns: Column[],
 *             band?: (row: any) => string[], rowClass?: (row: any) => string, today?: () => string,
 *             renderFinders?: (box: HTMLElement, state: Record<string, any>, changed: () => void) => void,
 *             matches?: (row: any, state: Record<string, any>) => boolean, search?: (row: any) => string[],
 *             tools: Tool[], renderExtraTools?: (box: HTMLElement, sel: string[]) => void,
 *             onEdit: (id: string) => void, onDelete?: (ids: string[]) => void, empty?: () => string,
 *             defaultSort?: { col: string, dir: 1 | -1 }, footer?: ListFooter }} ListSpec
 * @typedef {{ count: () => number, save: () => Promise<unknown>, discard: () => void, kind: () => string }} ListFooter
 *   the bar under the list (2.5): save or throw away this list's own unsaved changes
 */

/** Days before the end that count as "ends soon" (the amber strip). */
export const ENDING_DAYS = 30;

/**
 * Where a set of valid days stands today: none, future (starts later), expired, ending (within
 * ENDING_DAYS), valid.
 * @param {string[]} days sorted YYYYMMDD @param {string} today
 */
export function validityOf(days, today) {
  if (!days.length) return 'none';
  const first = days[0], last = days[days.length - 1];
  if (last < today) return 'expired';
  if (first > today) return 'future';
  if (last <= addDays(today, ENDING_DAYS)) return 'ending';
  return 'valid';
}

/** @type {Map<string, { sort: { col: string, dir: 1 | -1 } | null, finder: Record<string, any>, sel: Set<string>, anchor: string | null, scroll: number }>} */
const states = new Map();
let paneWidth = 200;

/** Forget every list's state (a page reload does this; tests too). */
export function resetListStates() {
  states.clear();
  paneWidth = 200;
}

/** @param {string} s */
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * @param {HTMLElement} root
 * @param {ListSpec} spec
 */
export function createListView(root, spec) {
  if (!states.has(spec.id)) states.set(spec.id, { sort: null, finder: {}, sel: new Set(), anchor: null, scroll: 0 });
  const st = /** @type {NonNullable<ReturnType<typeof states.get>>} */ (states.get(spec.id));
  /** @type {string[]} */ let shown = [];
  /** @type {any[]} */ let shownRows = [];
  const today = spec.today ?? todayYmd;
  const grid = spec.columns.map((c) => c.width ?? 'minmax(0, 1fr)').join(' ');

  function build() {
    root.innerHTML = `<div class="lv">
      <aside class="lv-pane" style="width:${paneWidth}px">
        <div class="lv-find"><div class="lv-h">${esc(t('lvFind'))}</div><div class="lv-finders"></div></div>
        <div class="lv-split"></div>
        <div class="lv-tools"><div class="lv-h">${esc(t('lvTools'))}</div><div class="lv-toolbox"></div><div class="lv-extra"></div><div class="lv-count"></div></div>
        <div class="lv-resize" title="${esc(t('lvResize'))}"></div>
      </aside>
      <section class="lv-main" tabindex="0">
        <div class="lv-head" style="grid-template-columns:${grid}"></div>
        <div class="lv-body"></div>
        ${spec.footer ? `<div class="lv-foot"><span class="ef-spacer"></span><span class="lv-foot-state ef-state"></span>
          <button class="lv-foot-discard ef-discard">${esc(t('lvDiscardAll'))}</button><button class="lv-foot-save ef-save-btn">${esc(t('lvSaveAll'))}</button></div>` : ''}
      </section>
    </div>`;
    root.dataset.lv = spec.id;
    root.dataset.lvLang = getLang(); // a language switch rebuilds the labels
    const finders = /** @type {HTMLElement} */ (root.querySelector('.lv-finders'));
    spec.renderFinders?.(finders, st.finder, () => { st.scroll = 0; render(); });
    const toolbox = /** @type {HTMLElement} */ (root.querySelector('.lv-toolbox'));
    for (const tool of spec.tools) {
      const b = document.createElement('button');
      b.id = tool.id;
      b.className = `lv-tool${tool.danger ? ' danger' : ''}`;
      b.textContent = tool.label();
      b.addEventListener('click', () => tool.run(selected()));
      toolbox.appendChild(b);
    }
    const head = /** @type {HTMLElement} */ (root.querySelector('.lv-head'));
    head.innerHTML = spec.columns.map((c) => (c.sort ? `<span data-col="${c.key}">${esc(c.label())}</span>` : `<span>${esc(c.label())}</span>`)).join('');
    head.querySelectorAll('[data-col]').forEach((h) => h.addEventListener('click', () => {
      const col = /** @type {string} */ (/** @type {HTMLElement} */ (h).dataset.col);
      const cur = st.sort ?? spec.defaultSort ?? { col: spec.columns.find((c) => c.sort)?.key ?? '', dir: /** @type {1} */ (1) };
      st.sort = { col, dir: cur.col === col ? /** @type {1 | -1} */ (-cur.dir) : 1 };
      render();
    }));
    const body = /** @type {HTMLElement} */ (root.querySelector('.lv-body'));
    const main = /** @type {HTMLElement} */ (root.querySelector('.lv-main'));
    body.addEventListener('click', (e) => {
      const row = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('.lv-row'));
      if (!row || /** @type {HTMLElement} */ (e.target).closest('a, button, input, select')) return;
      ({ selected: st.sel, anchor: st.anchor } = pick({ selected: st.sel, anchor: st.anchor }, shown, /** @type {string} */ (row.dataset.id),
        { shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey }));
      main.focus({ preventScroll: true });
      showSelection(); // the rows stay in place, so a double-click lands on the same row
    });
    body.addEventListener('dblclick', (e) => {
      const row = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('.lv-row'));
      if (row && !/** @type {HTMLElement} */ (e.target).closest('a, button, input, select')) spec.onEdit(/** @type {string} */ (row.dataset.id));
    });
    body.addEventListener('scroll', () => { st.scroll = body.scrollTop; });
    const foot = spec.footer;
    if (foot) {
      root.querySelector('.lv-foot-save')?.addEventListener('click', () => { void foot.save().then(() => render()); });
      root.querySelector('.lv-foot-discard')?.addEventListener('click', () => {
        const n = foot.count();
        if (!n || !confirm(t('lvDiscardConfirm', n, foot.kind()))) return;
        foot.discard();
        render();
      });
    }
    root.addEventListener('keydown', onKey);
    // the toolkit's width can be tweaked
    const pane = /** @type {HTMLElement} */ (root.querySelector('.lv-pane'));
    root.querySelector('.lv-resize')?.addEventListener('mousedown', (e) => {
      const me = /** @type {MouseEvent} */ (e);
      me.preventDefault();
      const x0 = me.clientX, w0 = pane.offsetWidth || paneWidth;
      const move = (/** @type {MouseEvent} */ ev) => { paneWidth = Math.max(160, Math.min(420, w0 + ev.clientX - x0)); pane.style.width = `${paneWidth}px`; };
      const up = () => { document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up); };
      document.addEventListener('mousemove', move);
      document.addEventListener('mouseup', up);
    });
  }

  /** @param {KeyboardEvent} e */
  function onKey(e) {
    const tag = /** @type {HTMLElement} */ (e.target).tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || document.querySelector('dialog[open]')) return;
    // Enter or Space on a button or a link is that button's own (review 53, E-13): New, a fold arrow, a tool
    if ((tag === 'BUTTON' || tag === 'A') && (e.key === 'Enter' || e.key === ' ')) return;
    const ctrl = e.ctrlKey || e.metaKey;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!shown.length) return;
      e.preventDefault();
      const cur = st.anchor && shown.includes(st.anchor) ? shown.indexOf(st.anchor) : -1;
      const next = Math.max(0, Math.min(shown.length - 1, cur + (e.key === 'ArrowDown' ? 1 : -1)));
      if (e.shiftKey && cur >= 0) {
        st.sel.add(shown[next]);
        st.anchor = shown[next];
      } else {
        st.sel = new Set([shown[next]]);
        st.anchor = shown[next];
      }
      showSelection();
      /** @type {any} */ ([...root.querySelectorAll('.lv-body .lv-row')].find((r) => /** @type {HTMLElement} */ (r).dataset.id === shown[next]))?.scrollIntoView?.({ block: 'nearest' });
    } else if (ctrl && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      st.sel = new Set(shown);
      showSelection();
    } else if (ctrl && e.key.toLowerCase() === 'c') {
      e.preventDefault();
      void copySelected();
    } else if (e.key === 'Enter' && st.anchor && st.sel.has(st.anchor)) {
      e.preventDefault();
      spec.onEdit(st.anchor);
    } else if (e.key === 'Delete' && st.sel.size && spec.onDelete) {
      e.preventDefault();
      spec.onDelete(selected());
    }
  }

  /** The selected rows as plain text (tab between columns, a header line), for pasting anywhere. */
  async function copySelected() {
    const rows = shownRows.filter((r) => st.sel.has(spec.rowId(r)));
    if (!rows.length) return;
    const cols = spec.columns.filter((c) => c.text);
    const text = [cols.map((c) => c.label()).join('\t'), ...rows.map((r) => cols.map((c) => /** @type {any} */ (c).text(r)).join('\t'))].join('\n');
    try { await navigator.clipboard.writeText(text); } catch { /* nothing copied */ }
  }

  /** The selected ids, in the order shown. */
  function selected() {
    return shown.filter((id) => st.sel.has(id));
  }

  function render() {
    if (root.dataset.lv !== spec.id || root.dataset.lvLang !== getLang() || !root.querySelector('.lv-body')) build();
    const all = spec.rows();
    const ids = new Set(all.map(spec.rowId));
    st.sel = new Set([...st.sel].filter((id) => ids.has(id))); // items can go away
    const sort = st.sort ?? spec.defaultSort ?? { col: spec.columns.find((c) => c.sort)?.key ?? '', dir: 1 };
    const col = spec.columns.find((c) => c.key === sort.col && c.sort);
    const now = today();
    shownRows = all.filter((r) => !spec.matches || spec.matches(r, st.finder));
    if (col?.sort) {
      const key = col.sort;
      shownRows.sort((a, b) => {
        const x = key(a), y = key(b);
        return sort.dir * (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'nb', { numeric: true }));
      });
    }
    shown = shownRows.map(spec.rowId);
    root.querySelectorAll('.lv-head [data-col]').forEach((h) => {
      const c = /** @type {HTMLElement} */ (h).dataset.col;
      h.classList.toggle('sorted', c === sort.col);
      h.setAttribute('data-dir', c === sort.col ? String(sort.dir) : '');
    });
    const body = /** @type {HTMLElement} */ (root.querySelector('.lv-body'));
    body.innerHTML = shownRows.map((r) => {
      const id = spec.rowId(r);
      const days = spec.band ? spec.band(r) : null;
      const state = days ? `lv-${validityOf(days, now)}` : 'lv-noband';
      return `<div class="lv-row ${state} ${spec.rowClass?.(r) ?? ''}" data-id="${esc(id)}">
        <div class="lv-rec" style="grid-template-columns:${grid}">${spec.columns.map((c) => `<span class="lv-c lv-c-${c.key}">${c.cell(r)}</span>`).join('')}</div>
        ${days ? `<div class="lv-band">${validityBar(days, now)}</div>` : ''}</div>`;
    }).join('') || `<div class="lv-empty">${esc(spec.empty?.() ?? t('noMatches'))}</div>`;
    body.scrollTop = st.scroll;
    showSelection();
    showFooter();
  }

  /** The bar's state: enabled while the list has unsaved changes. */
  function showFooter() {
    if (!spec.footer) return;
    const n = spec.footer.count();
    const state = root.querySelector('.lv-foot-state');
    if (state) state.innerHTML = n ? unsavedState() : '';
    for (const sel of ['.lv-foot-save', '.lv-foot-discard']) {
      const b = /** @type {HTMLButtonElement | null} */ (root.querySelector(sel));
      if (b) b.disabled = !n;
    }
    root.querySelector('.lv-foot-save')?.classList.toggle('dirty', n > 0);
  }

  /** Mark the selected rows and set the tools, without rebuilding the rows. */
  function showSelection() {
    root.querySelectorAll('.lv-body .lv-row').forEach((r) => r.classList.toggle('selected', st.sel.has(/** @type {string} */ (/** @type {HTMLElement} */ (r).dataset.id))));
    const sel = selected();
    for (const tool of spec.tools) {
      const b = /** @type {HTMLButtonElement | null} */ (root.querySelector(`#${tool.id}`));
      if (b) b.disabled = tool.enabled ? !tool.enabled(sel) : false;
    }
    const extra = /** @type {HTMLElement} */ (root.querySelector('.lv-extra'));
    if (spec.renderExtraTools) spec.renderExtraTools(extra, sel);
    /** @type {HTMLElement} */ (root.querySelector('.lv-count')).textContent = sel.length ? t('ltSelected', sel.length) : '';
  }

  return { render, selected, order: () => [...shown], select: (/** @type {string[]} */ ids) => { st.sel = new Set(ids); st.anchor = ids[0] ?? null; } };
}

// ─── One list of several groups (2.8 step 5) ────────────────────────────────
// The groups are existing list specs, in the navigator's order; each has its band (name, count, fold), its own column
// header row and its rows. The toolkit pane shows the shared search above the CURRENT group's own filters and tools;
// the current group is the one whose row was clicked last. One footer saves or discards everything.

/**
 * @typedef {{ kind: string, title: () => string, spec: ListSpec }} ListGroup
 * @typedef {{ count: () => number, save: () => Promise<unknown>, discard: () => void }} GroupedFooter
 * @typedef {{ sort: { col: string, dir: 1 | -1 } | null, finder: Record<string, any>, sel: Set<string>, anchor: string | null }} GroupState
 */

const FOLDS_KEY = 'nepos.listFolds';
/** @returns {Record<string, boolean>} */
function loadFolds() {
  try { const v = JSON.parse(localStorage.getItem(FOLDS_KEY) ?? '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}
/** @param {Record<string, boolean>} f */
function saveFolds(f) {
  try { localStorage.setItem(FOLDS_KEY, JSON.stringify(f)); } catch { /* not remembered */ }
}

/** @type {Map<string, { query: string, current: string, scroll: number, groups: Map<string, GroupState> }>} */
const groupedStates = new Map();
/** Forget the grouped lists' state (tests). */
export function resetGroupedStates() { groupedStates.clear(); }

/** Another project: clear the search, the finders and the selection of every grouped list; the sort and the folds stay (review 53, E-18). */
export function clearListFilters() {
  for (const vs of groupedStates.values()) {
    vs.query = '';
    for (const g of vs.groups.values()) { g.finder = {}; g.sel = new Set(); g.anchor = null; }
  }
}

/** Does a row match the shared search? The spec's own `search` texts, else its columns' texts. @param {ListSpec} spec @param {any} row @param {string} q */
function searchHit(spec, row, q) {
  const texts = spec.search ? spec.search(row) : spec.columns.map((c) => (c.text ? c.text(row) : ''));
  return texts.some((v) => String(v ?? '').toLowerCase().includes(q));
}

/**
 * @param {HTMLElement} root
 * @param {{ id: string, groups: ListGroup[], footer: GroupedFooter, notice?: () => string, onNew?: (btn: HTMLElement) => void }} cfg
 */
export function createGroupedListView(root, cfg) {
  if (!groupedStates.has(cfg.id)) groupedStates.set(cfg.id, { query: '', current: cfg.groups[0].kind, scroll: 0, groups: new Map() });
  const vs = /** @type {NonNullable<ReturnType<typeof groupedStates.get>>} */ (groupedStates.get(cfg.id));
  const gs = (/** @type {string} */ kind) => {
    let s = vs.groups.get(kind);
    if (!s) { s = { sort: null, finder: {}, sel: new Set(), anchor: null }; vs.groups.set(kind, s); }
    return s;
  };
  const groupOf = (/** @type {string} */ kind) => cfg.groups.find((g) => g.kind === kind) ?? cfg.groups[0];
  /** @type {Map<string, any[]>} */ const shownRows = new Map();
  /** @type {Map<string, string[]>} */ const shown = new Map();
  let paneFor = '';
  const colGrid = (/** @type {ListSpec} */ spec) => spec.columns.map((c) => c.width ?? 'minmax(0, 1fr)').join(' ');
  const searching = () => vs.query.trim() !== '';
  const cur = () => groupOf(vs.current);

  function build() {
    root.innerHTML = `<div class="lv lv-grouped">
      <aside class="lv-pane" style="width:${paneWidth}px">
        <div class="lv-find"><div class="lv-h">${esc(t('lvFind'))}</div>
          <input id="lv-search" class="lv-search" type="search" autocomplete="off" placeholder="${esc(t('lvSearchAll'))}" value="${esc(vs.query)}">
          <div class="lv-finders"></div></div>
        <div class="lv-split"></div>
        <div class="lv-tools"><div class="lv-h">${esc(t('lvTools'))}</div><div class="lv-toolbox"></div><div class="lv-extra"></div><div class="lv-count"></div></div>
        <div class="lv-resize" title="${esc(t('lvResize'))}"></div>
      </aside>
      <section class="lv-main" tabindex="0">
        <div class="lv-gbody"></div>
        <div class="lv-foot"><span class="ef-spacer"></span><span class="lv-foot-state ef-state"></span>
          <button class="lv-foot-discard ef-discard">${esc(t('lvDiscardAll'))}</button><button class="lv-foot-save ef-save-btn">${esc(t('lvSaveAll'))}</button></div>
      </section>
    </div>`;
    root.dataset.lv = cfg.id;
    root.dataset.lvLang = getLang();
    paneFor = '';
    const search = /** @type {HTMLInputElement} */ (root.querySelector('#lv-search'));
    search.addEventListener('input', () => { vs.query = search.value; vs.scroll = 0; render(); });
    search.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') { search.value = ''; vs.query = ''; render(); } });
    const body = /** @type {HTMLElement} */ (root.querySelector('.lv-gbody'));
    const main = /** @type {HTMLElement} */ (root.querySelector('.lv-main'));
    body.addEventListener('click', (e) => {
      const target = /** @type {HTMLElement} */ (e.target);
      const group = /** @type {HTMLElement | null} */ (target.closest('.lv-group'));
      if (!group) return;
      const kind = /** @type {string} */ (group.dataset.kind);
      if (target.closest('.lv-ghdr')) { // the band: this group becomes current; the fold toggles (not while searching)
        setCurrent(kind);
        if (!searching()) { const f = loadFolds(); f[kind] = !f[kind]; saveFolds(f); }
        render();
        return;
      }
      const col = /** @type {HTMLElement | null} */ (target.closest('.lv-head [data-col]'));
      if (col) {
        const spec = groupOf(kind).spec, st = gs(kind);
        const c = /** @type {string} */ (col.dataset.col);
        const now = st.sort ?? spec.defaultSort ?? { col: spec.columns.find((x) => x.sort)?.key ?? '', dir: /** @type {1} */ (1) };
        st.sort = { col: c, dir: now.col === c ? /** @type {1 | -1} */ (-now.dir) : 1 };
        render();
        return;
      }
      const row = /** @type {HTMLElement | null} */ (target.closest('.lv-row'));
      if (!row || target.closest('a, button, input, select')) return;
      setCurrent(kind);
      const st = gs(kind);
      ({ selected: st.sel, anchor: st.anchor } = pick({ selected: st.sel, anchor: st.anchor }, shown.get(kind) ?? [], /** @type {string} */ (row.dataset.id),
        { shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey }));
      main.focus({ preventScroll: true });
      showSelection();
    });
    body.addEventListener('dblclick', (e) => {
      const target = /** @type {HTMLElement} */ (e.target);
      const row = /** @type {HTMLElement | null} */ (target.closest('.lv-row'));
      const group = /** @type {HTMLElement | null} */ (target.closest('.lv-group'));
      if (row && group && !target.closest('a, button, input, select')) groupOf(/** @type {string} */ (group.dataset.kind)).spec.onEdit(/** @type {string} */ (row.dataset.id));
    });
    body.addEventListener('scroll', () => { vs.scroll = body.scrollTop; });
    root.querySelector('.lv-foot-save')?.addEventListener('click', () => { void cfg.footer.save().then(() => render()); });
    root.querySelector('.lv-foot-discard')?.addEventListener('click', () => {
      const n = cfg.footer.count();
      if (!n || !confirm(t('lvDiscardAllConfirm', n))) return;
      cfg.footer.discard();
      render();
    });
    root.addEventListener('keydown', onKey);
    const pane = /** @type {HTMLElement} */ (root.querySelector('.lv-pane'));
    root.querySelector('.lv-resize')?.addEventListener('mousedown', (e) => {
      const me = /** @type {MouseEvent} */ (e);
      me.preventDefault();
      const x0 = me.clientX, w0 = pane.offsetWidth || paneWidth;
      const move = (/** @type {MouseEvent} */ ev) => { paneWidth = Math.max(160, Math.min(420, w0 + ev.clientX - x0)); pane.style.width = `${paneWidth}px`; };
      const up = () => { document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up); };
      document.addEventListener('mousemove', move);
      document.addEventListener('mouseup', up);
    });
  }

  /** Make a group current: the old one's selection goes. @param {string} kind */
  function setCurrent(kind) {
    if (kind === vs.current) return;
    const old = gs(vs.current);
    old.sel = new Set();
    old.anchor = null;
    vs.current = kind;
    showSelection();
  }

  /** The current group's finders and tools in the toolkit pane (rebuilt when the group changes). */
  function buildPane() {
    const g = cur();
    paneFor = g.kind;
    const finders = /** @type {HTMLElement} */ (root.querySelector('.lv-finders'));
    finders.innerHTML = '';
    g.spec.renderFinders?.(finders, gs(g.kind).finder, () => { vs.scroll = 0; render(); });
    const toolbox = /** @type {HTMLElement} */ (root.querySelector('.lv-toolbox'));
    toolbox.innerHTML = '';
    if (cfg.onNew) { // New, whatever the group: the navigator's menu
      const n = document.createElement('button');
      n.id = 'lv-new';
      n.className = 'lv-tool';
      n.textContent = `+ ${t('navNew')}`;
      n.addEventListener('click', () => cfg.onNew?.(n));
      toolbox.appendChild(n);
    }
    for (const tool of g.spec.tools) {
      const b = document.createElement('button');
      b.id = tool.id;
      b.className = `lv-tool${tool.danger ? ' danger' : ''}`;
      b.textContent = tool.label();
      b.addEventListener('click', () => tool.run(selected()));
      toolbox.appendChild(b);
    }
  }

  /** @param {KeyboardEvent} e */
  function onKey(e) {
    const tag = /** @type {HTMLElement} */ (e.target).tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || document.querySelector('dialog[open]')) return;
    // Enter or Space on a button or a link is that button's own (review 53, E-13): New, a fold arrow, a tool
    if ((tag === 'BUTTON' || tag === 'A') && (e.key === 'Enter' || e.key === ' ')) return;
    const g = cur(), st = gs(g.kind), ids = shown.get(g.kind) ?? [];
    const ctrl = e.ctrlKey || e.metaKey;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!ids.length) return;
      e.preventDefault();
      const at = st.anchor && ids.includes(st.anchor) ? ids.indexOf(st.anchor) : -1;
      const next = Math.max(0, Math.min(ids.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)));
      if (e.shiftKey && at >= 0) st.sel.add(ids[next]); else st.sel = new Set([ids[next]]);
      st.anchor = ids[next];
      showSelection();
      /** @type {any} */ ([...root.querySelectorAll(`.lv-group[data-kind="${g.kind}"] .lv-row`)].find((r) => /** @type {HTMLElement} */ (r).dataset.id === ids[next]))?.scrollIntoView?.({ block: 'nearest' });
    } else if (ctrl && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      st.sel = new Set(ids);
      showSelection();
    } else if (ctrl && e.key.toLowerCase() === 'c') {
      e.preventDefault();
      void copySelected();
    } else if (e.key === 'Enter' && st.anchor && st.sel.has(st.anchor) && ids.includes(st.anchor)) {
      e.preventDefault();
      g.spec.onEdit(st.anchor);
    } else if (e.key === 'Delete' && selected().length && g.spec.onDelete) {
      e.preventDefault();
      g.spec.onDelete(selected());
    }
  }

  async function copySelected() {
    const g = cur(), st = gs(g.kind);
    const rows = (shownRows.get(g.kind) ?? []).filter((r) => st.sel.has(g.spec.rowId(r)));
    if (!rows.length) return;
    const cols = g.spec.columns.filter((c) => c.text);
    const text = [cols.map((c) => c.label()).join('\t'), ...rows.map((r) => cols.map((c) => /** @type {any} */ (c).text(r)).join('\t'))].join('\n');
    try { await navigator.clipboard.writeText(text); } catch { /* nothing copied */ }
  }

  /** The current group's selected ids, in the order shown. */
  function selected() {
    const st = gs(vs.current);
    return (shown.get(vs.current) ?? []).filter((id) => st.sel.has(id));
  }

  function render() {
    if (root.dataset.lv !== cfg.id || root.dataset.lvLang !== getLang() || !root.querySelector('.lv-gbody')) build();
    const folds = loadFolds();
    const now = todayYmd();
    const q = vs.query.trim().toLowerCase();
    let html = '';
    for (const g of cfg.groups) {
      const st = gs(g.kind), spec = g.spec;
      const all = spec.rows();
      const ids = new Set(all.map(spec.rowId));
      st.sel = new Set([...st.sel].filter((id) => ids.has(id))); // items can go away
      let rows = all.filter((r) => (!spec.matches || spec.matches(r, st.finder)) && (!q || searchHit(spec, r, q)));
      const sort = st.sort ?? spec.defaultSort ?? { col: spec.columns.find((c) => c.sort)?.key ?? '', dir: 1 };
      const col = spec.columns.find((c) => c.key === sort.col && c.sort);
      if (col?.sort) {
        const key = col.sort;
        rows = [...rows].sort((a, b) => {
          const x = key(a), y = key(b);
          return sort.dir * (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'nb', { numeric: true }));
        });
      }
      if (q && !rows.length) { shownRows.set(g.kind, rows); shown.set(g.kind, []); continue; } // a search hides groups without matches
      const folded = !q && !!folds[g.kind];
      // a folded group has no rows on screen, so none for the keys, the tools and the count (review 53, E-13)
      shownRows.set(g.kind, folded ? [] : rows);
      shown.set(g.kind, folded ? [] : rows.map(spec.rowId));
      const grid = colGrid(spec);
      const head = spec.columns.map((c) => (c.sort ? `<span data-col="${c.key}" class="${c.key === sort.col ? 'sorted' : ''}" data-dir="${c.key === sort.col ? sort.dir : ''}">${esc(c.label())}</span>` : `<span>${esc(c.label())}</span>`)).join('');
      const rowsHtml = rows.map((r) => {
        const id = spec.rowId(r);
        const days = spec.band ? spec.band(r) : null;
        const state = days ? `lv-${validityOf(days, now)}` : 'lv-noband';
        return `<div class="lv-row ${state} ${spec.rowClass?.(r) ?? ''}" data-id="${esc(id)}">
          <div class="lv-rec" style="grid-template-columns:${grid}">${spec.columns.map((c) => `<span class="lv-c lv-c-${c.key}">${c.cell(r)}</span>`).join('')}</div>
          ${days ? `<div class="lv-band">${validityBar(days, now)}</div>` : ''}</div>`;
      }).join('');
      html += `<div class="lv-group${folded ? ' folded' : ''}${g.kind === vs.current ? ' current' : ''}" data-kind="${esc(g.kind)}">
        <div class="lv-ghdr"><span class="lv-gname">${esc(g.title())}</span><span class="lv-gcount">${rows.length}</span><button type="button" class="lv-gfold" title="${esc(t('navFold'))}">${folded ? '▲' : '▼'}</button></div>
        ${folded ? '' : `<div class="lv-head" style="grid-template-columns:${grid}">${head}</div><div class="lv-rows">${rowsHtml || `<div class="lv-empty">${esc(spec.empty?.() ?? t('noMatches'))}</div>`}</div>`}</div>`;
    }
    const body = /** @type {HTMLElement} */ (root.querySelector('.lv-gbody'));
    const notice = cfg.notice?.() ?? '';
    body.innerHTML = (notice ? `<p class="assets-status bad lv-notice">${esc(notice)}</p>` : '') + (html || `<div class="lv-empty">${esc(t('noMatches'))}</div>`);
    body.scrollTop = vs.scroll;
    const search = /** @type {HTMLInputElement | null} */ (root.querySelector('#lv-search'));
    if (search && search.value !== vs.query && document.activeElement !== search) search.value = vs.query; // cleared for another project
    if (paneFor !== vs.current) buildPane();
    showSelection();
    showFooter();
  }

  function showFooter() {
    const n = cfg.footer.count();
    const state = root.querySelector('.lv-foot-state');
    if (state) state.innerHTML = n ? unsavedState() : '';
    for (const sel of ['.lv-foot-save', '.lv-foot-discard']) {
      const b = /** @type {HTMLButtonElement | null} */ (root.querySelector(sel));
      if (b) b.disabled = !n;
    }
    root.querySelector('.lv-foot-save')?.classList.toggle('dirty', n > 0);
  }

  function showSelection() {
    if (paneFor !== vs.current && root.querySelector('.lv-gbody')) buildPane();
    for (const g of cfg.groups) {
      const st = gs(g.kind);
      root.querySelectorAll(`.lv-group[data-kind="${g.kind}"] .lv-row`).forEach((r) => r.classList.toggle('selected', st.sel.has(/** @type {string} */ (/** @type {HTMLElement} */ (r).dataset.id))));
    }
    root.querySelectorAll('.lv-group').forEach((el) => el.classList.toggle('current', /** @type {HTMLElement} */ (el).dataset.kind === vs.current));
    const sel = selected();
    for (const tool of cur().spec.tools) {
      const b = /** @type {HTMLButtonElement | null} */ (root.querySelector(`#${tool.id}`));
      if (b) b.disabled = tool.enabled ? !tool.enabled(sel) : false;
    }
    const extra = /** @type {HTMLElement | null} */ (root.querySelector('.lv-extra'));
    if (extra) { extra.innerHTML = ''; cur().spec.renderExtraTools?.(extra, sel); }
    const count = root.querySelector('.lv-count');
    if (count) count.textContent = sel.length ? t('ltSelected', sel.length) : '';
  }

  return {
    render,
    selected,
    current: () => vs.current,
    selectedOf: (/** @type {string} */ kind) => (shown.get(kind) ?? []).filter((id) => gs(kind).sel.has(id)),
    order: (/** @type {string} */ kind) => [...(shown.get(kind) ?? [])],
    select: (/** @type {string} */ kind, /** @type {string[]} */ ids) => { setCurrent(kind); const st = gs(kind); st.sel = new Set(ids); st.anchor = ids[0] ?? null; },
    /** Make a group current, unfolded and scrolled to. @param {string} kind */
    focusGroup(kind) {
      vs.current = groupOf(kind).kind;
      const f = loadFolds(); if (f[kind]) { f[kind] = false; saveFolds(f); }
      paneFor = '';
      render();
      /** @type {any} */ (root.querySelector(`.lv-group[data-kind="${kind}"]`))?.scrollIntoView?.({ block: 'start' });
    },
    refreshFinders: () => { paneFor = ''; buildPane(); showSelection(); },
  };
}
