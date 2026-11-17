// The calendar list of the Fares page: the same popup as the timetable's calendar bar (cal-pop): a list of every calendar with a
// tick box under the button, ticking adds or removes at once and the list stays open; a click outside closes it.
import { app } from './state.js';
import { t } from '../i18n/strings.js';
import { byDate } from '../core/calendars.js';

/** @type {HTMLElement | null} */
let pop = null;
let anchorId = '';

export function closeCalendarPop() {
  pop?.remove();
  pop = null;
  document.removeEventListener('mousedown', outside, true);
}

/** @param {MouseEvent} e */
function outside(e) {
  const target = /** @type {HTMLElement} */ (e.target);
  if (pop && !pop.contains(target) && target.id !== anchorId) closeCalendarPop();
}

/** Under the button (looked up by id, so it survives a redraw of the page), measured now and once more after layout. */
function place() {
  const go = () => {
    const btn = document.getElementById(anchorId);
    if (!pop || !btn) return;
    const r = btn.getBoundingClientRect();
    pop.style.left = `${r.left}px`;
    pop.style.top = `${r.bottom + 2}px`;
  };
  go();
  requestAnimationFrame(go);
}

/**
 * Open the list under the button with this id, or close it when it is open. `ids` are the ticked calendars.
 * @param {string} buttonId @param {string[]} ids @param {(id: string, on: boolean) => void} onToggle
 */
export function toggleCalendarPop(buttonId, ids, onToggle) {
  if (pop) { closeCalendarPop(); return; }
  anchorId = buttonId;
  pop = document.createElement('div');
  pop.id = 'cal-pop';
  pop.className = 'cal-pop';
  const cals = byDate(app.calendars);
  if (!cals.length) {
    const none = document.createElement('div');
    none.className = 'cal-pop-none';
    none.textContent = t('noCalendarsYet');
    pop.appendChild(none);
  }
  for (const c of cals) {
    const row = document.createElement('label');
    row.className = 'cal-pop-row';
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.value = c.id;
    box.checked = ids.includes(c.id);
    row.append(box, document.createTextNode(` ${c.name || '—'}`));
    pop.appendChild(row);
  }
  pop.addEventListener('change', (e) => {
    const box = /** @type {HTMLInputElement} */ (e.target);
    onToggle(box.value, box.checked);
  });
  document.body.appendChild(pop);
  place();
  document.addEventListener('mousedown', outside, true);
}
