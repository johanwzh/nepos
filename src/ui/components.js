// The component inventory (2.8 part J), starting with the unsaved dot. Spec §10.
import { t } from '../i18n/strings.js';

/** The one sign of unsaved content: a solid dot in Nepos blue, put right after the name (CSS: .n-unsaved). */
export function unsavedDot() {
  const tip = t('unsavedTip').replace(/"/g, '&quot;');
  return `<span class="n-unsaved" title="${tip}"></span>`;
}

/** @param {string} s */
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** A name with the dot right after it when unsaved (HTML). @param {string} name @param {boolean} unsaved */
export function nameWithDot(name, unsaved) {
  return `${esc(name)}${unsaved ? unsavedDot() : ''}`;
}

/** "Unsaved changes" with the dot in front (HTML): the footers and the status strip. */
export function unsavedState() {
  return `${unsavedDot()}${esc(t('unsaved'))}`;
}
