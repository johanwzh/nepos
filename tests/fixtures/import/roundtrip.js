// Helpers for import round trips: a line's trips as comparable facts, independent of IDs and of how Nepos lays them out.
import { listLines } from '../../../src/core/import/dataset.js';
import { readShared, readLine } from '../../../src/core/import/read.js';
import { textOf } from '../../../src/core/import/zip.js';

/**
 * Each trip as one string: its trip number, note, own submode, served stops (quay, times, rules, sign, note) and dates.
 * A stop it passes without stopping is left out (Nepos does not export it); an arrival equal to the departure counts as none.
 * @param {import('../../../src/core/import/lines.js').ImportTrip[]} trips
 * @param {(t: import('../../../src/core/import/lines.js').ImportTrip) => string[]} [datesOf] default: the trip's own dates
 */
export function tripFacts(trips, datesOf = (t) => t.dates) {
  return trips.map((t) => {
    const calls = t.calls.filter((c) => c.alight || c.board).map((c, i, all) => {
      const arr = c.arr && (!c.dep || c.arr.t !== c.dep.t || c.arr.off !== c.dep.off) ? `${c.arr.off}+${c.arr.t}` : '';
      const dep = c.dep ? `${c.dep.off}+${c.dep.t}` : '';
      const first = i === 0, last = i === all.length - 1;
      return [c.quay || c.name, first ? '' : arr, last ? '' : dep || (last ? '' : arr), first || c.alight, last || c.board, c.request, c.sign ? `${c.sign.text}/${c.sign.vias.join(',')}` : '', c.note].join('~');
    });
    return JSON.stringify([t.tripNo, t.note, t.ownSubmode, calls, datesOf(t)]);
  }).sort();
}

/**
 * Read every line of a set of NeTEx files (name → text).
 * @param {import('../../../src/core/import/zip.js').ImportSource} source
 */
export async function readAll(source) {
  const list = await listLines(source);
  const shared = readShared(await Promise.all(list.shared.map(async (n) => textOf(await source.read(n)))));
  const lines = [];
  for (const h of list.lines) lines.push(readLine(shared, textOf(await source.read(h.file)), h.file));
  return { list, shared, lines };
}
