// Unsaved calendar edits (calendars page spec §4): kept in app.calendarDrafts until saved, so lines,
// the timeline and the export use the saved calendars meanwhile. Leaving the project asks about
// these as it does about unsaved lines.
import { app } from './state.js';
import { runAction } from './shell.js';
import { writeCalendars } from '../project/calendars-store.js';

/** New calendars saved since the Lists tab last drew: the navigator keeps listing them (backlog 161). */
export const justSaved = new Set();

export const unsavedCalendarCount = () => app.calendarDrafts.size;

/**
 * Save every calendar with a name. One without a name (new or saved) is not written and not dropped: it stays a draft with all its
 * other edits. @returns {Promise<boolean>} false when a draft is left (it needs a name, or the write failed)
 */
export async function saveAllCalendars() {
  const fs = app.fs;
  if (!app.calendarDrafts.size) return true;
  if (!fs || app.calendarsError) return false;
  const drafts = [...app.calendarDrafts.values()].filter((d) => d.name.trim());
  if (!drafts.length) return false;
  const next = [...app.calendars.map((c) => drafts.find((d) => d.id === c.id) ?? c), ...drafts.filter((d) => !app.calendars.some((c) => c.id === d.id))];
  const ok = await runAction(() => writeCalendars(fs, next.filter((c) => c.name.trim())));
  if (!ok) return false;
  for (const d of drafts) if (!app.calendars.some((c) => c.id === d.id)) justSaved.add(d.id);
  app.calendars = next;
  for (const d of drafts) app.calendarDrafts.delete(d.id);
  return app.calendarDrafts.size === 0;
}

/** Throw away every unsaved calendar edit (the caller has asked). */
export function discardAllCalendars() {
  app.calendarDrafts.clear();
}
