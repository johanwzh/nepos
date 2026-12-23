// The small popup helper (review 53, E-20): a popup opened under a button stays until a press outside it (not on its own button: its
// click toggles it), Escape (the focus goes back to the button), or the caller closes it. One place for the New menu, the calendar list
// on Fares and the product list in the Fares view. The listeners are never `once`: a press inside the popup that chooses nothing must
// not use up the outside listener (New-1).

/** @type {Map<string, { stop: () => void, close: () => void }>} the open popups by key: one of each kind at a time */
const open = new Map();

/**
 * Watch a popup that is in the page. Opening again under the same key replaces the old watcher (the old element is the caller's to remove).
 * @param {string} key
 * @param {{ el: HTMLElement, anchor?: () => HTMLElement | null, onClose?: () => void }} opts
 *   anchor: the button that opens it (looked up when pressed: a redraw may have made a new one); onClose: after the popup was closed here
 * @returns {() => void} close it
 */
export function watchPopup(key, { el, anchor, onClose }) {
  open.get(key)?.stop();
  /** @param {MouseEvent} e */
  const down = (e) => {
    const target = /** @type {Node} */ (e.target);
    if (el.contains(target)) return;
    const a = anchor?.();
    if (a && (a === target || a.contains(target))) return;
    close();
  };
  /** @param {KeyboardEvent} e */
  const key_ = (e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    close(true);
  };
  const stop = () => {
    document.removeEventListener('mousedown', down, true);
    document.removeEventListener('keydown', key_, true);
    if (open.get(key)?.stop === stop) open.delete(key);
  };
  /** @param {boolean} [giveFocusBack] */
  function close(giveFocusBack = false) {
    stop();
    el.remove();
    if (giveFocusBack) anchor?.()?.focus?.();
    onClose?.();
  }
  document.addEventListener('mousedown', down, true);
  document.addEventListener('keydown', key_, true);
  open.set(key, { stop, close: () => close() });
  return () => close();
}

/** Stop watching the popup with this key without closing it or calling onClose (the caller is drawing it away). @param {string} key */
export function forgetPopup(key) {
  open.get(key)?.stop();
}

/** Close the popup with this key, if it is open. @param {string} key */
export function closePopup(key) {
  open.get(key)?.close();
}
