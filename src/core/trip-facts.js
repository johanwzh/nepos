// What the status strip says about the trip under the cursor (2.8): the stops it serves and how long it takes. Pure.
// A stop counts when its cell has a time; a passed ('|') or empty cell does not, and a waiting stop's arrival row,
// whose departure row below has a time too, is the same stop (counted once, at the departure row).

/** @param {any} cell */
const timed = (cell) => !!cell?.time && cell.time !== '|';

/**
 * @param {{ stops: any[] }} grid
 * @param {{ cells: any[] }} col
 * @returns {{ stops: number, minutes: number } | null} null when the trip has no time at all
 */
export function tripFacts(grid, col) {
  let stops = 0;
  /** @type {number | null} */ let first = null;
  let last = 0;
  for (let ri = 0; ri < grid.stops.length; ri++) {
    const cell = col.cells?.[ri];
    if (!timed(cell)) continue;
    if (!(grid.stops[ri].isDwellArr && timed(col.cells[ri + 1]))) stops++;
    let at = (cell.dayOffset || 0) * 1440 + Number(cell.time.slice(0, 2)) * 60 + Number(cell.time.slice(2, 4));
    if (first === null) { first = at; last = at; continue; }
    while (at < last) at += 1440; // the clock wrapped round midnight
    last = at;
  }
  return first === null ? null : { stops, minutes: last - first };
}
