// What the status strip says about the trip under the cursor (2.8): the stops it serves and how long it takes. Pure.
// A stop counts when its cell has a time; a passed ('|') or empty cell does not, and a waiting stop's arrival row,
// whose departure row below has a time too, is the same stop (counted once, at the departure row). A trip that ends before it starts
// has no duration (null): the strip says the stops only (review 57, G-6).
import { cellMinutes, minuteClock } from './call-minutes.js';

/** @param {any} cell */
const timed = (cell) => !!cell?.time && cell.time !== '|';

/**
 * @param {{ stops: any[] }} grid
 * @param {{ cells: any[] }} col
 * @returns {{ stops: number, minutes: number | null } | null} null when the trip has no time at all
 */
export function tripFacts(grid, col) {
  let stops = 0;
  /** @type {number | null} */ let first = null;
  let last = 0;
  const clock = minuteClock();
  for (let ri = 0; ri < grid.stops.length; ri++) {
    const cell = col.cells?.[ri];
    if (!timed(cell)) continue;
    if (!(grid.stops[ri].isDwellArr && timed(col.cells[ri + 1]))) stops++;
    const at = clock(cellMinutes(cell));
    if (first === null) first = at;
    last = at;
  }
  return first === null ? null : { stops, minutes: last >= first ? last - first : null };
}
