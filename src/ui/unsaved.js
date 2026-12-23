// The one list of "what is unsaved" (review 2, backlog 153). Leaving the project, the export check, "Save all changes",
// "Discard all changes", the Edit menu, the Lists page and the browser's own close-tab guard all ask this module, so they
// count, save and discard the same things: lines, calendars, fares, resources (brands, labels, vehicles, organisations)
// and networks that were typed but not applied yet.
import { app } from './state.js';
import { t } from '../i18n/strings.js';
import { refreshAll, showMessage } from './shell.js';
import { unsavedCodes } from './drafts.js';
import { unsavedCalendarCount, saveAllCalendars, discardAllCalendars } from './calendar-drafts.js';
import { unsavedFareCount, saveAllFares, discardAllFares } from './fare-drafts.js';
import { unsavedResourceCount, saveAllResources, discardAllResources } from './resources-page.js';
import { unsavedNetworkCount, saveNetworkDrafts, discardNetworkDrafts } from './networks.js';
import { fareViewDirty, applyFareViewEdits, discardFareViewEdits } from './fare-view.js';
import { saveAllRoutes, discardLineChanges, storeGrid, commitFocusedField } from './route-editor.js';

/** How many things are unsaved, of every kind (the open line and parked lines count one each). */
export function unsavedTotal() {
  return unsavedCodes().length + unsavedCalendarCount() + unsavedFareCount() + unsavedResourceCount() + unsavedNetworkCount() + (fareViewDirty() ? 1 : 0);
}

/**
 * Save everything that is unsaved: networks first (applying one edits lines), then lines, calendars, fares and resources.
 * Everything that can be saved is saved; false when anything is left (the message of the step that failed says why).
 * @param {HTMLButtonElement | null} [trigger]
 * @returns {Promise<boolean>}
 */
export async function saveEverything(trigger = null) {
  commitFocusedField(); // a value still being typed (a price, the line's name) goes in first
  let ok = saveNetworkDrafts();
  if (!(await saveAllRoutes(trigger))) ok = false;
  if ((await saveAllCalendars()) === false) ok = false;
  applyFareViewEdits(); // prices typed in the timetable's Fares view and not applied: they become a fare edit, which is saved next
  if (unsavedFareCount() && (await saveAllFares()) === false) ok = false; // not for the starting categories of a visit alone
  if ((await saveAllResources()) === false) ok = false;
  refreshAll();
  if (!ok && !(/** @type {HTMLDialogElement | null} */ (document.getElementById('msg-dlg'))?.open)) { // a failed write has said why; a nameless draft has not
    const left = unsavedCalendarCount() + unsavedFareCount() + unsavedResourceCount() + unsavedNetworkCount();
    if (left) showMessage(t('unsavedLeft', left));
  }
  return ok;
}

/** Throw away everything that is unsaved (the caller has asked); the open line is read again from its file. */
export function discardEverything() {
  discardNetworkDrafts();
  discardAllCalendars();
  discardAllFares();
  discardFareViewEdits();
  discardAllResources();
  discardLineChanges();
}

/** "Discard all changes": ask, then throw everything away. */
export function discardAllChanges() {
  const n = unsavedTotal();
  if (!n || !confirm(t('discardAllConfirm', n))) return;
  discardEverything();
}

/**
 * Ask to save what is unsaved before something that would lose it. Resolves false when the user wants to stay,
 * or when something could not be saved.
 * @param {string} [reason] 'export' words the question for an export
 */
export async function confirmLeave(reason) {
  if (app.routeState) storeGrid(); // a half-typed time or name counts as a change
  const n = unsavedTotal();
  if (!n) return true;
  if (!confirm(t(reason === 'export' ? 'saveAllBeforeExport' : 'saveAllBeforeLeave', n))) return false;
  return saveEverything();
}
