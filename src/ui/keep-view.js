// A redraw that replaces a page's elements keeps what the user was looking at (review 53, E-21): the scroll of the scrolling
// elements and the focused field (found again by its id, with its cursor). Calendar, resource and fare editors are drawn again on
// every tick and choice; without this the page jumped to the top and the focus fell to the page.

/**
 * Run `redraw`, then put the scroll and the focus back.
 * @param {HTMLElement} root the element whose content is drawn again
 * @param {string[]} selectors the scrolling elements inside it (each selector's matches in order)
 * @param {() => void} redraw
 * @param {{ keepIf?: () => boolean }} [opts] keepIf: asked after the redraw; false when another item is shown (it starts at the top)
 */
export function keepView(root, selectors, redraw, { keepIf = () => true } = {}) {
  const scrolls = selectors.map((sel) => [...root.querySelectorAll(sel)].map((e) => e.scrollTop));
  const active = document.activeElement;
  const focusId = active && active !== document.body && root.contains(active) ? active.id : '';
  const cursor = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement ? [active.selectionStart, active.selectionEnd] : null;
  redraw();
  if (!keepIf()) return;
  selectors.forEach((sel, i) => root.querySelectorAll(sel).forEach((e, n) => { if (scrolls[i][n]) e.scrollTop = scrolls[i][n]; }));
  if (focusId) {
    const again = /** @type {HTMLElement | null} */ (document.getElementById(focusId));
    if (again && root.contains(again) && document.activeElement !== again) {
      again.focus({ preventScroll: true });
      if (cursor && cursor[0] != null && (again instanceof HTMLInputElement || again instanceof HTMLTextAreaElement)) { try { again.setSelectionRange(cursor[0], cursor[1]); } catch { /* a type without a cursor */ } }
    }
  }
}
