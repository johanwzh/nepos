// The New menu (navigator and Lists tab): one entry per kind of thing a project holds, so anything can be made from
// either place (2.8 step 5).
import { app } from './state.js';
import { setPage } from './shell.js';
import { t } from '../i18n/strings.js';
import { newRoute } from './route-editor.js';
import { newDraft } from './calendars-page.js';
import { newBrandingDraft, newTagDraft } from './resources-page.js';
import { newNetworkDraft } from './network-editor.js';
import { watchPopup, closePopup } from './popup.js';

/** @returns {{ kind: string, label: string, enabled: boolean, run: () => void }[]} */
export function newEntries() {
  return [
    { kind: 'line', label: t('navNewLine'), enabled: true, run: () => { void newRoute().then(() => setPage('edit')); } },
    { kind: 'calendar', label: t('navNewCalendar'), enabled: !app.calendarsError, run: () => newDraft() },
    { kind: 'branding', label: t('navNewBranding'), enabled: !app.brandingsError, run: () => newBrandingDraft() },
    { kind: 'vehicle', label: t('navNewVehicle'), enabled: !app.vehiclesError, run: () => newTagDraft('vehicle') },
    { kind: 'compound', label: t('compoundAdd').replace(/^\+\s*/, ''), enabled: !app.vehiclesError, run: () => newTagDraft('vehicle', { vehicleKind: 'compoundTrain', trains: [{ vehicleId: '', reversed: false }] }) },
    { kind: 'label', label: t('navNewLabel'), enabled: !app.labelsError, run: () => newTagDraft('label') },
    { kind: 'network', label: t('navNewNetwork'), enabled: true, run: () => newNetworkDraft() },
  ];
}

export function closeNewMenu() { closePopup('new-menu'); document.querySelector('.nav-new-menu')?.remove(); }

/** Open (or close) the menu at a button: above it (the navigator's button is at the bottom of its pane) or below it. @param {HTMLElement} btn @param {'above' | 'below'} [side] */
export function toggleNewMenu(btn, side = 'above') {
  if (document.querySelector('.nav-new-menu')) { closeNewMenu(); return; }
  closePopup('new-menu'); // a menu removed from the page by hand leaves its watcher behind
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
  // closes on a press outside (its own button toggles it), on Escape, and a press inside that chooses nothing leaves it open (review 53, E-20)
  watchPopup('new-menu', { el: menu, anchor: () => btn });
}
