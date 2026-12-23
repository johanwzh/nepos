// The Editor's content (2.8 step 4, part G): one place that shows the open line, a calendar or a resource editor.
// The line's parts are only hidden while another kind shows: app.routeState and the grid stay as they are, so going
// back finds the line as it was left (same table set, scroll, selection).
import { app } from './state.js';
import { setPage, currentPage, onRefresh, updateStatusBar } from './shell.js';
import { registerSaver } from './editor-saver.js';
import { keepView } from './keep-view.js';

/** @typedef {'line' | 'calendar' | 'resource' | 'network'} EditorKind */
const KINDS = /** @type {EditorKind[]} */ (['line', 'calendar', 'resource', 'network']);

/** @type {Partial<Record<EditorKind, (host: HTMLElement) => boolean>>} true when it drew an editor (false: the item is gone) */
const renderers = {};
/** @type {(() => void)[]} */
const listeners = [];

/**
 * An editor registers how it draws into the Editor's content area, and what Save does for its item (the menu, Ctrl+S and the status bar follow it).
 * @param {'calendar' | 'resource' | 'network'} kind @param {(host: HTMLElement) => boolean} fn @param {import('./editor-saver.js').EditorSaver} [saver]
 */
export function registerEditor(kind, fn, saver) {
  renderers[kind] = fn;
  if (saver) registerSaver(kind, saver);
  onRefresh(renderEditorContent);
}

/** @type {(() => void)[]} */
const lineBackListeners = [];

/** Run when the Editor comes back to the open line from another kind: the line's header and calendar bar were not drawn while it was hidden. @param {() => void} fn */
export function onLineShownAgain(fn) {
  if (!lineBackListeners.includes(fn)) lineBackListeners.push(fn);
}

/** The kind the Editor showed last time it drew. @type {EditorKind} */
let lastKind = 'line';

/** Run after the Editor's content changed (the navigator marks the shown item). @param {() => void} fn */
export function onEditorShown(fn) {
  if (!listeners.includes(fn)) listeners.push(fn);
}

/** Is the open line what the Editor shows now? The line's keys and tools act only then. */
export const editingLine = () => currentPage() === 'edit' && app.editorKind === 'line';

/**
 * Show an item in the Editor and go there. For 'line' the open line is shown again as it was.
 * @param {EditorKind} kind @param {string | null} [id]
 */
export function showInEditor(kind, id = null) {
  if (kind === 'calendar') { app.calendarSelected = id; app.calendarMonth = ''; }
  else if (kind === 'resource') app.resourceSelected = id;
  else if (kind === 'network') app.networkSelected = id;
  app.editorKind = kind;
  if (currentPage() !== 'edit') setPage('edit'); // its refreshers draw the content
  else renderEditorContent();
}

/** Draw the Editor's content again (a change inside an editor); nothing when another page is shown. */
export function redrawEditor() {
  if (currentPage() === 'edit' && app.editorKind !== 'line') renderEditorContent();
}

/** The item the Editor shows, with its kind. @param {EditorKind} kind */
const itemOf = (kind) => `${kind}:${kind === 'calendar' ? app.calendarSelected : kind === 'resource' ? app.resourceSelected : kind === 'network' ? app.networkSelected : ''}`;
/** The item drawn last time, so a redraw of the same one keeps its scroll. */
let drawnItem = '';

/** Show the kind in `app.editorKind`; an editor whose item is gone sends the Editor back to the line. */
export function renderEditorContent() {
  const host = document.getElementById('edit-other');
  if (!host) return;
  let kind = app.meta ? app.editorKind : 'line';
  if (currentPage() === 'edit' && kind !== 'line') {
    const drawing = kind;
    // the scroll and the focus stay when the same item is drawn again after a tick or a choice (review 53, E-21)
    const was = drawnItem;
    keepView(host, ['.ce-main', '.re-main', '.fr-zone-list'], () => {
      host.replaceChildren();
      if (!renderers[kind]?.(host)) kind = 'line';
    }, { keepIf: () => itemOf(drawing) === was && /** @type {EditorKind} */ (kind) !== 'line' });
    drawnItem = /** @type {EditorKind} */ (kind) === 'line' ? '' : itemOf(drawing);
  }
  if (kind === 'line') host.replaceChildren();
  app.editorKind = kind;
  host.hidden = kind === 'line';
  for (const k of KINDS) document.body.classList.toggle(`edit-kind-${k}`, k === kind);
  const cameBack = kind === 'line' && lastKind !== 'line';
  lastKind = kind;
  if (cameBack) for (const fn of lineBackListeners) fn(); // names and flags changed in the other editor (review 52, E-12)
  for (const fn of listeners) fn();
  updateStatusBar(); // saved or unsaved follows the item shown
}
