// The question before a line file is written with letters it cannot hold (review 1, backlog 153): č đ ŋ ŧ, arrows and the like
// would be saved as "?". The user cancels (and fixes the text) or goes on. The file format is not changed.
import { t } from '../i18n/strings.js';
import { lostLetters } from '../core/ern/win1252.js';

/**
 * The lines (of the texts about to be written) that have letters the file cannot hold, one list line each.
 * @param {{ label: string, text: string }[]} items
 * @returns {string[]}
 */
export function lostLetterLines(items) {
  /** @type {string[]} */ const out = [];
  for (const { label, text } of items) {
    const lost = lostLetters(text);
    if (lost.length) out.push(`• ${label}: ${lost.map((l) => t('lostLetterIn', l.char, l.field, l.count)).join(', ')}`);
  }
  return out;
}

/**
 * Ask whether to go on when any of the texts has letters the file cannot hold; true when there are none, or the user goes on.
 * @param {{ label: string, text: string }[]} items
 * @returns {boolean}
 */
export function confirmLostLetters(items) {
  const lines = lostLetterLines(items);
  return !lines.length || confirm(t('lostLettersAsk', lines.join('\n')));
}
