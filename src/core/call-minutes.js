// One clock for the times of a trip (review 57, G-6). A time is minutes with its day offset. A time earlier than the one before it is
// past midnight without a day offset (23:50, then 00:10) when it is more than twelve hours earlier; a smaller step back is a step
// back (10:00, then 09:50), left as it is for the checks and the strips to say. The status strip, the speed strip, Analysis and the
// visual timetable all read a trip through this. The export check keeps its own strict rule (every step back is an error).

/** The minutes of a timetable cell: the day offset and the clock. @param {{ time: string, dayOffset?: number }} cell */
export const cellMinutes = (cell) => (cell.dayOffset || 0) * 1440 + Number(cell.time.slice(0, 2)) * 60 + Number(cell.time.slice(2, 4));

/** A reader for one trip: feed it the minutes of its calls in order, it returns them with midnight carried on. */
export function minuteClock() {
  let last = -Infinity, add = 0;
  return (/** @type {number} */ m) => {
    let v = m + add;
    if (v < last - 720) { add += 1440; v += 1440; }
    last = v;
    return v;
  };
}
