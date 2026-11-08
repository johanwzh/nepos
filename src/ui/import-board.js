// The Line transformer's table sets (import design §7): one stop line per table set, side by side. Black stops are those
// every trip of the set shares; a coloured block holds stops only some of its trips use, with their number of trips, and
// keeps its colour wherever it goes (the colour belongs to its trips). Branches the merge could not order sit side by
// side under a fork, which can be stacked in the order shown with one click. Every block can be dragged: onto a lit gap
// (in its own set: move it there; in another set: its trips are stacked there as their own rows), onto "Merge in here"
// (Nepos merges its trips into that set) or onto the dashed box (a new set with its trips). Only gaps the trips' stop
// order and the target set's submode and operator allow light up. The tree operations are the core's (tree.js).
import { t } from '../i18n/strings.js';
import { validGaps, tryMove, stackFork, orderChecked, moveToSet, newSetFrom, fitsSet, setRows, hasFork, hasWarnBlock } from '../core/import/tree.js';
import { setCalendars } from '../core/import/lines.js';
import { modeIconSvg } from './mode-icons.js';

/** @typedef {import('../core/import/lines.js').LineDraft} LineDraft */
/** @typedef {import('../core/import/tree.js').Tree} Tree */
/** @typedef {import('../core/import/tree.js').TreeSet} TreeSet */
/** @typedef {import('../core/import/tree.js').Column} Column */
/**
 * @typedef {{ draft: LineDraft, setName: (set: TreeSet) => string, stopName: (key: string) => string, issueOf: (set: TreeSet) => number | null,
 *   changed: () => void, redraw: () => void }} BoardContext
 *   stopName: a stop key's name; issueOf: the index of the set's issue (fork, stop order, order to check), for the navigation
 *   pane; changed: the user arranged the table sets; redraw: only the view changed (a block shown whole)
 */

/** Block colours: distinct, readable as a line on white and on the dark theme. */
const PALETTE = ['#16a34a', '#2563eb', '#dc2626', '#eab308', '#9333ea', '#0891b2', '#ea580c', '#db2777', '#65a30d', '#4f46e5', '#0d9488', '#a16207'];
/** Blocks with more stops than this show their first and last two. */
const SHORT = 7;

/** @param {any} s */
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Per tree: each group of trips' colour (by its patterns), kept wherever its blocks go. @type {WeakMap<Tree, Map<string, number>>} */
const colours = new WeakMap();
/** Per tree: the blocks shown with every stop. @type {WeakMap<Tree, Set<number>>} */
const opened = new WeakMap();

/**
 * The drag going on: the block, and where it may go (worked out once when it starts).
 * @type {{ tree: Tree, setId: number, blockId: number, gaps: Set<string>, sets: Set<number> } | null}
 */
let drag = null;

/** @param {number} setId @param {number[]} path @param {number} index */
const gapKey = (setId, path, index) => `${setId}|${path.join(',')}|${index}`;
/** @param {string | undefined} s @returns {number[]} */
const pathOf = (s) => (s ? s.split(',').map(Number) : []);

/** The i-th group's colour: the palette, then hues spread by the golden angle (never the same twice). @param {number} i */
export function colourAt(i) {
  return i < PALETTE.length ? PALETTE[i] : `hsl(${Math.round(((i - PALETTE.length) * 137.508 + 20) % 360)} 62% 40%)`;
}

/** Text that reads on a colour: dark on light ones (the yellow), white on the rest. @param {string} colour */
export function textOn(colour) {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(colour);
  if (!m) return '#fff';
  const lin = (/** @type {string} */ h) => { const c = parseInt(h, 16) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin(m[1]) + 0.7152 * lin(m[2]) + 0.0722 * lin(m[3]) > 0.3 ? '#111' : '#fff';
}

/** A group of trips' colour. @param {Tree} tree @param {string[]} pids */
function colourOf(tree, pids) {
  let map = colours.get(tree);
  if (!map) colours.set(tree, (map = new Map()));
  const key = [...pids].sort().join();
  let i = map.get(key);
  if (i === undefined) map.set(key, (i = map.size));
  return colourAt(i);
}

/** The trips of some patterns. @param {Tree} tree @param {string[]} pids */
const tripsOf = (tree, pids) => pids.reduce((n, p) => n + (tree.pats.get(p)?.trips ?? 0), 0);

/**
 * Draw the table sets into `host` (its content is replaced).
 * @param {HTMLElement} host @param {BoardContext} ctx
 */
export function renderBoard(host, ctx) {
  const board = document.createElement('div');
  board.className = 'imp-board';
  board.innerHTML = ctx.draft.tree.sets.map((set) => setHtml(ctx, set)).join('')
    + `<div class="imp-newset" data-drop="new">${esc(t('impBoardNew'))}</div>`;
  wire(board, ctx);
  host.replaceChildren(board);
  // drawn again while a block is being dragged (stop names arrived): the drag goes on, so its targets light up again
  if (drag?.tree === ctx.draft.tree) light(board, drag);
}

/**
 * Light up where the dragged block may go, and dim the block itself.
 * @param {HTMLElement} board @param {NonNullable<typeof drag>} d
 */
function light(board, d) {
  board.classList.add('imp-board-drag');
  board.querySelector(`.imp-blk[data-block="${d.blockId}"]`)?.classList.add('imp-dragging');
  for (const g of /** @type {NodeListOf<HTMLElement>} */ (board.querySelectorAll('.imp-gap'))) {
    g.classList.toggle('imp-live', d.gaps.has(gapKey(Number(g.dataset.set), pathOf(g.dataset.path), Number(g.dataset.index))));
  }
  for (const m of /** @type {NodeListOf<HTMLElement>} */ (board.querySelectorAll('.imp-merge'))) m.classList.toggle('imp-live', d.sets.has(Number(m.dataset.set)));
  board.querySelector('.imp-newset')?.classList.add('imp-live');
}

/** @param {BoardContext} ctx @param {TreeSet} set */
function setHtml(ctx, set) {
  const { draft } = ctx;
  const tree = draft.tree;
  const fork = hasFork(set.layout);
  const broken = fork ? 0 : tripsOf(tree, setRows(tree, set).broken);
  const state = fork ? `<span class="imp-red">${esc(t('impBoardFork'))}</span>`
    : broken ? `<span class="imp-red">${esc(t('impBoardBroken', broken))}</span>`
      : hasWarnBlock(tree, set) ? `<span class="imp-amber">${esc(t('impBoardGuess'))}</span> <button class="imp-order-ok" data-set="${set.id}">${esc(t('impBoardOrderOk'))}</button>`
        : `<span class="imp-ok">${esc(t('impBoardSettled'))}</span>`;
  const cals = setCalendars(draft, set).map((c) => c.name || t('impCalUnnamed')).join(' + ');
  const issue = ctx.issueOf(set);
  return `<div class="imp-ts${fork || broken ? ' imp-ts-red' : ''}" data-set="${set.id}"${issue != null ? ` data-issue="${issue}"` : ''}>
    <div class="imp-ts-head">${set.submode ? `<span class="lt-mode">${modeIconSvg(draft.line.mode, set.submode)}</span>` : ''}<b>${esc(ctx.setName(set))}</b></div>
    <div class="imp-ts-meta">${esc(t('impBoardTrips', tripsOf(tree, set.pids)))}${cals ? ` · ${esc(cals)}` : ''}</div>
    <div class="imp-ts-state">${state}</div>
    <div class="imp-merge" data-drop="merge" data-set="${set.id}">${esc(t('impBoardMerge'))}</div>
    ${colHtml(ctx, set, set.layout, [])}
  </div>`;
}

/** A column: gaps between its blocks and forks. @param {BoardContext} ctx @param {TreeSet} set @param {Column} col @param {number[]} path */
function colHtml(ctx, set, col, path) {
  const tree = ctx.draft.tree;
  const gap = (/** @type {number} */ i) => `<div class="imp-gap" data-drop="gap" data-set="${set.id}" data-path="${path.join(',')}" data-index="${i}"></div>`;
  let html = '<div class="imp-col">';
  let guessed = false;
  col.forEach((it, i) => {
    html += gap(i);
    if ('cols' in it) {
      guessed = false;
      const ok = stackFork(tree, set.id, path, i, false);
      html += `<div class="imp-forkw"><div class="imp-fork-h"><span>${esc(t('impBoardBranches'))}</span>`
        + `<button class="imp-stack" data-set="${set.id}" data-path="${path.join(',')}" data-index="${i}"${ok ? '' : ` disabled title="${esc(t('impBoardStackNo'))}"`}>${esc(t('impBoardStack'))}</button></div>`
        + `<div class="imp-fork">${it.cols.map((c, ci) => colHtml(ctx, set, c, [...path, i, ci])).join('')}</div></div>`;
      return;
    }
    const warn = !!tree.blocks.get(it.b)?.warn;
    // one note above each run of blocks in a guessed order
    if (warn && !guessed) html += `<div class="imp-guessed">${esc(t('impBoardGuessed'))}</div>`;
    guessed = warn;
    html += blockHtml(ctx, set, it.b);
  });
  return `${html}${gap(col.length)}</div>`;
}

/** @param {BoardContext} ctx @param {TreeSet} set @param {number} id */
function blockHtml(ctx, set, id) {
  const tree = ctx.draft.tree;
  const b = tree.blocks.get(id);
  if (!b) return '';
  const black = !b.warn && set.pids.every((p) => b.pids.includes(p));
  const colour = black ? 'var(--text)' : colourOf(tree, b.pids);
  const ink = black ? 'var(--bg-panel)' : textOn(colour);
  const badge = `<span class="imp-trips">${esc(t('impBoardTrips', tripsOf(tree, b.pids)))}</span>`;
  const stop = (/** @type {string} */ key, first = false) => `<div class="imp-stop"><span class="imp-sdot"></span><span class="imp-sname">${esc(ctx.stopName(key))}</span>${first ? badge : ''}</div>`;
  const k = b.keys;
  const stops = k.length > SHORT && !opened.get(tree)?.has(id)
    ? `${stop(k[0], true)}${stop(k[1])}<div class="imp-stop imp-more" data-open="${id}"><span class="imp-sdot"></span><span>${esc(t('impBoardMore', k.length - 4))}</span></div>${stop(k[k.length - 2])}${stop(k[k.length - 1])}`
    : k.map((key, i) => stop(key, i === 0)).join('');
  return `<div class="imp-blk${black ? ' imp-black' : ''}${b.warn ? ' imp-warn' : ''}" draggable="true" data-set="${set.id}" data-block="${id}" style="--c: ${colour}; --ink: ${ink}" title="${esc(t('impBoardDrag'))}">${stops}</div>`;
}

/**
 * A name for a new set from another: its name with the next free number ("Outbound 2"), or its own name when every one
 * of its trips moves (the set goes). @param {Tree} tree @param {number} fromId @param {number} blockId
 */
function newName(tree, fromId, blockId) {
  const from = tree.sets.find((s) => s.id === fromId);
  const moving = tree.blocks.get(blockId)?.pids ?? [];
  if (from && from.pids.every((p) => moving.includes(p))) return from.name;
  const base = (from?.name ?? t('impSetDefault')).replace(/ \d+$/, '');
  const taken = new Set(tree.sets.map((s) => s.name));
  let n = 2;
  while (taken.has(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}

/** Drag and drop, the fork buttons and the shortened blocks. @param {HTMLElement} board @param {BoardContext} ctx */
function wire(board, ctx) {
  const tree = ctx.draft.tree;
  const clear = () => {
    board.classList.remove('imp-board-drag');
    for (const el of board.querySelectorAll('.imp-live, .imp-over, .imp-dragging')) el.classList.remove('imp-live', 'imp-over', 'imp-dragging');
  };
  board.addEventListener('dragstart', (e) => {
    const el = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest?.('.imp-blk'));
    if (!el) return;
    const setId = Number(el.dataset.set), blockId = Number(el.dataset.block);
    const pids = tree.blocks.get(blockId)?.pids ?? [];
    const d = {
      tree, setId, blockId,
      gaps: new Set(validGaps(tree, setId, blockId).map((g) => gapKey(g.setId, g.path, g.index))),
      sets: new Set(tree.sets.filter((s) => s.id !== setId && fitsSet(tree, pids, s)).map((s) => s.id)),
    };
    drag = d;
    if (e.dataTransfer) { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(blockId)); }
    // after the browser has taken its picture of the block: changing the page under it at once would end the drag
    setTimeout(() => { if (drag === d && board.isConnected) light(board, d); });
  });
  board.addEventListener('dragover', (e) => {
    if (drag?.tree !== tree) return;
    const target = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest?.('.imp-live'));
    if (!target) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    for (const o of board.querySelectorAll('.imp-over')) if (o !== target) o.classList.remove('imp-over');
    target.classList.add('imp-over');
  });
  board.addEventListener('dragleave', (e) => {
    const target = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest?.('.imp-over'));
    if (target && !target.contains(/** @type {Node | null} */ (/** @type {DragEvent} */ (e).relatedTarget))) target.classList.remove('imp-over');
  });
  board.addEventListener('drop', (e) => {
    const d = drag;
    if (d?.tree !== tree) return;
    const target = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest?.('.imp-live'));
    if (!target) return;
    e.preventDefault();
    drag = null;
    const to = Number(target.dataset.set);
    let done = false;
    if (target.dataset.drop === 'gap') {
      const path = pathOf(target.dataset.path), index = Number(target.dataset.index);
      done = to === d.setId ? tryMove(tree, d.setId, d.blockId, path, index, true) : moveToSet(tree, d.setId, d.blockId, to, path, index);
    } else if (target.dataset.drop === 'merge') done = moveToSet(tree, d.setId, d.blockId, to, null);
    else if (target.dataset.drop === 'new') done = !!newSetFrom(tree, d.setId, d.blockId, newName(tree, d.setId, d.blockId));
    if (done) ctx.changed(); else { clear(); ctx.redraw(); }
  });
  board.addEventListener('dragend', () => {
    if (drag?.tree !== tree) return;
    drag = null;
    clear();
  });
  board.addEventListener('click', (e) => {
    const el = /** @type {HTMLElement} */ (e.target);
    const more = /** @type {HTMLElement | null} */ (el.closest('.imp-more'));
    if (more) {
      let set = opened.get(tree);
      if (!set) opened.set(tree, (set = new Set()));
      set.add(Number(more.dataset.open));
      ctx.redraw();
      return;
    }
    const stack = /** @type {HTMLButtonElement | null} */ (el.closest('.imp-stack'));
    if (stack && !stack.disabled && stackFork(tree, Number(stack.dataset.set), pathOf(stack.dataset.path), Number(stack.dataset.index), true)) { ctx.changed(); return; }
    const ok = /** @type {HTMLElement | null} */ (el.closest('.imp-order-ok'));
    if (ok && orderChecked(tree, Number(ok.dataset.set))) ctx.changed();
  });
}
