// What Save does for each kind of Editor content (review 52, E-11): every editor says whether the item it shows has unsaved edits
// and how to save it. The Edit menu's Save, the status bar and Ctrl+S follow the editor that is shown, not the line behind it.
// No imports from the shell: the shell reads this for its status bar.

/** @typedef {{ dirty: () => boolean, save: () => void | Promise<unknown> }} EditorSaver */
/** @typedef {'line' | 'calendar' | 'resource' | 'network'} EditorKind */

/** @type {Partial<Record<EditorKind, EditorSaver>>} */
const savers = {};

/** An editor registers its save. @param {EditorKind} kind @param {EditorSaver} saver */
export function registerSaver(kind, saver) {
  savers[kind] = saver;
}

/**
 * The saver of what the Editor shows, or null when another page is shown (the line's own save is then the one the menu uses).
 * @param {string} page @param {string} kind
 * @returns {EditorSaver | null}
 */
export function shownSaver(page, kind) {
  return page === 'edit' ? savers[/** @type {EditorKind} */ (kind)] ?? null : null;
}
