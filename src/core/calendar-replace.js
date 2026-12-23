// "Replace calendar in all periods" (timetable structure spec §3): the season-switch bulk edit.

/**
 * @param {string} text ERN route file
 * @param {string} oldId @param {string} newId
 * @returns {{ text: string, changed: number, sets: number }} periods changed, and in how many table sets (an old file may have
 *   several periods in one table set; the user counts table sets)
 */
export function replaceCalendarInErn(text, oldId, newId) {
  const nl = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  /** @type {string[]} */ const out = [];
  let changed = 0, setNo = 0;
  /** @type {Set<number>} */ const sets = new Set();
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim().startsWith('#TRA;')) setNo++;
    if (!lines[i].trim().startsWith('#KAL;')) { out.push(lines[i]); continue; }
    let j = i;
    /** @type {string[]} */ const run = [];
    while (j < lines.length && lines[j].trim().startsWith('#KAL;')) run.push(lines[j++].trim().slice(5));
    i = j - 1;
    if (run.includes(oldId)) {
      changed++;
      sets.add(setNo);
      const ids = [...new Set(run.map((id) => (id === oldId ? newId : id)))];
      for (const id of ids) out.push(`#KAL;${id}`);
    } else for (const id of run) out.push(`#KAL;${id}`);
  }
  return { text: out.join(nl), changed, sets: sets.size };
}

/**
 * @param {any} rs @param {string} oldId @param {string} newId
 * @param {Set<number>} [sets] gets the id of every table set that had a period changed
 * @returns {number} periods changed
 */
export function replaceCalendarInState(rs, oldId, newId, sets) {
  let changed = 0;
  for (const per of rs.periods) {
    if (!per.calendarIds.includes(oldId)) continue;
    changed++;
    sets?.add(per.setId);
    per.calendarIds = [...new Set(per.calendarIds.map((/** @type {string} */ id) => (id === oldId ? newId : id)))];
  }
  return changed;
}
