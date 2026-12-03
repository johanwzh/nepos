// The New menu (navigator and Lists tab): one entry per kind of thing a project holds, so anything can be made from
// either place (2.8 step 5).
import { app } from './state.js';
import { $, notifyLinesChanged, setPage } from './shell.js';
import { t } from '../i18n/strings.js';
import { newRoute } from './route-editor.js';
import { newDraft } from './calendars-page.js';
import { newBrandingDraft, newTagDraft } from './resources-page.js';
import { openNetworkOrGroupDialog } from './networks.js';

/** @returns {{ kind: string, label: string, enabled: boolean, run: () => void }[]} */
export function newEntries() {
  return [
    { kind: 'line', label: t('navNewLine'), enabled: true, run: () => { void newRoute().then(() => setPage('edit')); } },
    { kind: 'calendar', label: t('navNewCalendar'), enabled: !app.calendarsError, run: () => newDraft() },
    { kind: 'branding', label: t('navNewBranding'), enabled: !app.brandingsError, run: () => newBrandingDraft() },
    { kind: 'vehicle', label: t('navNewVehicle'), enabled: !app.vehiclesError, run: () => newTagDraft('vehicle') },
    { kind: 'compound', label: t('compoundAdd').replace(/^\+\s*/, ''), enabled: !app.vehiclesError, run: () => newTagDraft('vehicle', { vehicleKind: 'compoundTrain', trains: [{ vehicleId: '', reversed: false }] }) },
    { kind: 'label', label: t('navNewLabel'), enabled: !app.labelsError, run: () => newTagDraft('label') },
    { kind: 'network', label: t('navNewNetwork'), enabled: true, run: () => openNetworkOrGroupDialog('net', null, { onDone: notifyLinesChanged }) },
  ];
}

export function closeNewMenu() { document.querySelector('.nav-new-menu')?.remove(); }

/** Open (or close) the menu at a button: above it (the navigator's button is at the bottom of its pane) or below it. @param {HTMLElement} btn @param {'above' | 'below'} [side] */
export function toggleNewMenu(btn, side = 'above') {
  if (document.querySelector('.nav-new-menu')) { closeNewMenu(); return; }
  if (!app.meta) return;
  const menu = document.createElement('div');
  menu.className = 'map-ctx nav-new-menu';
  for (const e of newEntries()) {
    const b = document.createElement('button');
    b.textContent = e.label;
    b.dataset.kind = e.kind;
    b.disabled = !e.enabled;
    b.addEventListener('click', () => { closeNewMenu(); e.run(); });
    menu.appendChild(b);
  }
  document.body.appendChild(menu);
  const r = btn.getBoundingClientRect();
  menu.style.left = `${Math.round(r.left)}px`;
  menu.style.top = side === 'above' ? `${Math.max(8, Math.round(r.top - menu.offsetHeight - 2))}px` : `${Math.round(r.bottom + 2)}px`;
  setTimeout(() => document.addEventListener('mousedown', (ev) => { if (!menu.contains(/** @type {Node} */ (ev.target))) menu.remove(); }, { once: true }), 0);
}
