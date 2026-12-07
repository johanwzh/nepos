// The view switch (2.8.1 step 9): Timetable | Visual | Fares | Routing | Hubs, top right of the table-set row and in
// the top bar of Routing and Hubs (which take over the work area), so "Timetable" is always the way back. Exactly one
// segment is on. Each segment closes the view that is open the way its own close does, then opens its own.
import { t } from '../i18n/strings.js';
import { activeTool, setTool, onToolChange, toolUnavailable } from './power-tools.js';
import { mareyOn, toggleMarey } from './marey-view.js';
import { fareViewOn, toggleFareView } from './fare-view.js';
import { FARES, HUBS } from './features.js';

/** @typedef {'timetable' | 'visual' | 'fares' | 'route' | 'hub'} View */

/** The view shown now. @returns {View} */
export function currentView() {
  const tool = activeTool();
  if (tool === 'route') return 'route';
  if (tool === 'hub') return 'hub';
  if (mareyOn()) return 'visual';
  if (fareViewOn()) return 'fares';
  return 'timetable';
}

/** Leave the view that is open; false when it refused (unsaved legs, unapplied fare edits). @param {View} view */
function leave(view) {
  if (view === 'timetable') return true;
  if (view === 'visual') toggleMarey();
  else if (view === 'fares') toggleFareView();
  else if (view === 'route' || view === 'hub') setTool('');
  return currentView() !== view;
}

/** Go to a view (leaving the current one first). @param {View} to */
export function goToView(to) {
  const from = currentView();
  if (from === to) return;
  if (!leave(from)) return;
  if (to === 'visual') toggleMarey();
  else if (to === 'fares') toggleFareView();
  else if (to === 'route' || to === 'hub') setTool(to);
  refreshViewSwitches();
}

/** @returns {{ view: View, label: string, key: string }[]} */
const segments = () => [
  { view: 'timetable', label: t('viewTimetable'), key: '' },
  { view: 'visual', label: t('mrToggle'), key: 'Alt+V' },
  ...(FARES ? [{ view: /** @type {View} */ ('fares'), label: t('fareToggle'), key: '' }] : []),
  { view: 'route', label: t('ptRoute'), key: 'Alt+L' },
  ...(HUBS ? [{ view: /** @type {View} */ ('hub'), label: t('ptHub'), key: 'Alt+K' }] : []),
];

/** Fill a host with the switch. @param {HTMLElement} host */
export function fillViewSwitch(host) {
  const now = currentView();
  host.classList.add('vs-host');
  host.replaceChildren();
  const box = document.createElement('div');
  box.className = 'view-switch';
  box.setAttribute('role', 'group');
  for (const s of segments()) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `vs-seg${s.view === now ? ' on' : ''}`;
    b.dataset.view = s.view;
    b.textContent = s.label;
    const tool = s.view === 'route' || s.view === 'hub' ? s.view : '';
    const why = tool ? toolUnavailable(tool) : null;
    if (tool) b.dataset.tool = tool;
    if (why != null) { b.disabled = true; b.title = why; } else if (s.key) b.title = s.key;
    b.addEventListener('click', () => goToView(s.view));
    box.appendChild(b);
  }
  host.appendChild(box);
}

/** Redraw every switch (the table-set row's and the ones in Routing and Hubs). */
export function refreshViewSwitches() {
  for (const host of document.querySelectorAll('.vs-host')) fillViewSwitch(/** @type {HTMLElement} */ (host));
}

let wired = false;
export function initViewSwitch() {
  if (wired) return;
  wired = true;
  onToolChange(() => refreshViewSwitches());
  document.addEventListener('nepos-view', () => refreshViewSwitches()); // Visual and Fares announce themselves
}
