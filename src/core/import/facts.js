// What a line brings besides its stops and times, as it will land (import design §4.5, the transformer's Check): its
// destination signs (a "via" in a text without via stops is a warning), notices on trips and on stops, trip numbers and the
// drawn routes between stops. Counts only the trips that are imported (they have a day in the calendars). Pure.
import { importedLinks } from './route-state.js';
import { hasViaWord } from '../destinations.js';

/**
 * @typedef {{ text: string, vias: string[], trips: number, viaWord: boolean, rewrittenFrom: string }} SignFact viaWord: "via" in the text and no via stops;
 *   rewrittenFrom: the text before the via rewrite ('' when it was not rewritten)
 * @typedef {{ text: string, trips: number, stops: number }} NoticeFact trips: on trips; stops: on a trip's stop (a cell)
 * @typedef {{ signs: SignFact[], notices: NoticeFact[], unplaced: { notice: string, object: string, text: string }[],
 *   numbers: { trips: number, numbered: number, distinct: number, first: string, last: string },
 *   links: { pairs: number, imported: number, missing: number } }} LineFacts
 */

const byNumber = new Intl.Collator('en', { numeric: true }).compare;

/** @param {import('./lines.js').LineDraft} draft @returns {LineFacts} */
export function lineFacts(draft) {
  const trips = [...new Set([...draft.instances.values()].map((i) => i.trip))];
  /** @type {Map<string, SignFact>} */
  const signs = new Map();
  /** @type {Map<string, NoticeFact>} */
  const notices = new Map();
  const notice = (/** @type {string} */ text) => notices.get(text) ?? /** @type {NoticeFact} */ (notices.set(text, { text, trips: 0, stops: 0 }).get(text));
  for (const t of trips) {
    /** @type {Set<string>} */
    const mine = new Set();
    for (const c of t.calls) {
      if (c.note) notice(c.note).stops++;
      if (!c.sign) continue;
      const key = JSON.stringify([c.sign.text, c.sign.vias]);
      if (!signs.has(key)) signs.set(key, { text: c.sign.text, vias: [...c.sign.vias], trips: 0, viaWord: !c.sign.vias.length && hasViaWord(c.sign.text), rewrittenFrom: c.signFrom });
      mine.add(key);
    }
    for (const k of mine) /** @type {SignFact} */ (signs.get(k)).trips++;
    if (t.note) notice(t.note).trips++;
  }
  const numbers = trips.map((t) => t.tripNo).filter(Boolean).sort(byNumber);
  const { stats } = importedLinks(draft, {}, new Set(trips.map((t) => t.id)));
  return {
    signs: [...signs.values()].sort((a, b) => b.trips - a.trips || a.text.localeCompare(b.text)),
    notices: [...notices.values()].sort((a, b) => b.trips + b.stops - (a.trips + a.stops) || a.text.localeCompare(b.text)),
    unplaced: draft.unplacedNotices,
    numbers: { trips: trips.length, numbered: numbers.length, distinct: new Set(numbers).size, first: numbers[0] ?? '', last: numbers[numbers.length - 1] ?? '' },
    links: stats,
  };
}
