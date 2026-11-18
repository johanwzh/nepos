// Notes on a column or a cell (spreadsheet tools spec, 2026-10-17): text only, the same thing at every
// level (the line's note is the "Legg til en merknad" bar). Apply (or Ctrl+Enter), Fjern, Esc. Date
// changes are not here any more: they have their own date picker (date-picker.js).
import { app } from './state.js';
import { t } from '../i18n/strings.js';
import { markDirty } from './shell.js';
import { grid, render, selectedTimes, openDates, openDatesOnTimes, editDayOffset, editMaxWait, editXOnSelection, editTripBooking } from './grid.js';
import { openFloatBox, closeFloatBox } from './float-box.js';
import { normalizeBooking } from '../core/booking.js';
import { noteMarks } from '../core/note-letters.js';

const $ = (/** @type {string} */ id) => /** @type {any} */ (document.getElementById(id));

/** The column or cell a note belongs to. @param {'col' | 'cell'} type @param {number} ri @param {number} ci */
function holder(type, ri, ci) {
  return type === 'col' ? grid.cols[ci] ?? null : grid.cols[ci]?.cells[ri] ?? null;
}

/** A booking in words, every field it has (booking spec 2026-10-22). @param {any} booking @param {string} label */
export function bookingSummary(booking, label) {
  const b = normalizeBooking(booking);
  if (!b) return '';
  const parts = [
    b.phone && `${t('bkPhone')} ${b.phone}`, b.email && `${t('bkEmail')} ${b.email}`, b.url && `${t('bkUrl')} ${b.url}`, b.details,
    b.access && t(`bk:${b.access}`), b.bookWhen && t(`bk:${b.bookWhen}`),
    b.methods && b.methods.map((m) => t(`bk:${m}`)).join(', '),
    b.buyWhen && `${t('bkBuyWhen')}: ${b.buyWhen.map((m) => t(`bk:${m}`)).join(', ')}`,
    b.latest && `${t('bkLatest')} ${b.latest.slice(0, 2)}:${b.latest.slice(2)}`,
    b.minAhead && `${t('bkMinAhead')} ${b.minAhead}`, b.maxAhead && `${t('bkMaxAhead')} ${b.maxAhead}`, b.note,
  ].filter(Boolean);
  return `${label}: ${parts.join(' · ')}`;
}

/** The dates on a time or a trip in a few words. @param {any[]} dates */
const datesText = (dates, cancelled = []) => `${t('fnDatesLabel')}: ${t('datesSummary', dates.filter((d) => d.on).length, dates.filter((d) => !d.on).length, cancelled.length)}`;

/**
 * The one box under the grid (backlog 116 and 119): the table's note letters, each once, in letter order, with its note and
 * dates, then a, p and x when the table uses them, each explained once. What belongs to the selected time is marked; a
 * click on a letter's note or dates edits it (on the selected times). Then what else the selected time says — the trip's
 * note, day offset, interchange wait, booking — as rows without a letter, that wrap to a second row; the grid itself has
 * no hover texts (booking spec 2026-10-22).
 * @param {{ type: 'col' | 'cell', ri: number, ci: number } | null} where
 * @param {ReturnType<typeof noteMarks>} [marks] the table's letters, when the caller has them already
 */
export function updateFnPreview(where = null, marks = noteMarks(grid)) {
  const el = $('fn-preview');
  if (!el) return;
  const active = grid.active;
  const col = where && active ? grid.cols[where.ci] : null;
  const cell = where?.type === 'cell' ? col?.cells[where.ri] : null;
  const can = !grid.readOnly;
  /** @type {{ letter: string, text: string, dates: any[] | null, own: boolean, note?: () => void, dateClick?: () => void }[]} */
  const rows = [];
  const own = where?.type === 'cell' ? marks.letters.get(`${where.ci}:${where.ri}`) : undefined;
  if (active) for (const e of marks.legend) {
    rows.push({
      letter: e.letter, text: e.note, dates: e.dates.length ? e.dates : null, own: e.letter === own,
      note: can ? () => editLetter(e.letter, e.note) : undefined,
      dateClick: can && e.dates.length ? () => editLetterDates(e.letter, e.dates) : undefined,
    });
  }
  // a, p and x: one row each, when some time of the table has it
  if (active) {
    const timed = grid.cols.filter((c) => !c.virt).flatMap((c) => c.cells ?? []);
    for (const [k, text, used] of /** @type {[string, string, (c: any) => boolean][]} */ ([
      ['a', t('fnAlight'), (c) => c.suffix === 'a'], ['p', t('fnBoard'), (c) => c.suffix === 'p'], ['x', t('xwReq'), (c) => !!c.req],
    ])) if (timed.some((c) => c && used(c))) rows.push({ letter: k, text, dates: null, own: !!cell && used(cell) });
  }
  /** @type {{ text: string, click?: () => void }[]} */
  const info = [];
  if (where && active && col) {
    const at = where;
    if (!cell?.note && col.note) info.push({ text: `${t('fnTripNote')}: ${col.note}`, click: can ? () => openFnEditor('col', 0, at.ci) : undefined });
    if (where.type === 'col' && (col.dates?.length || col.cancelled?.length)) info.push({ text: datesText(col.dates ?? [], col.cancelled), click: can ? () => openDates('col', 0, at.ci) : undefined });
    // The day offset is drawn as a line in the grid; the total is said here (backlog 78)
    if (cell?.time && cell.time !== '|' && cell.dayOffset > 0) info.push({ text: t('fnDayOffset', cell.dayOffset), click: can ? () => editDayOffset(at.ri, at.ci) : undefined });
    if (cell?.interchange?.type === 'guaranteed' && cell.interchange.maxWait != null) info.push({ text: t('fnWait', cell.interchange.maxWait), click: can ? () => editMaxWait(at.ri, at.ci) : undefined });
    if (cell?.booking) info.push({ text: bookingSummary(cell.booking, t('bkTitle')), click: can ? () => editXOnSelection() : undefined });
    else if (col.booking) info.push({ text: bookingSummary(col.booking, t('bkTrip')), click: can ? () => editTripBooking(at.ci) : undefined });
    else if (app.routeState?.booking) info.push({ text: bookingSummary(app.routeState.booking, t('bkLine')) });
  }
  const shown = info.filter((i) => i.text);
  el.replaceChildren();
  if (!rows.length && !shown.length) { el.classList.remove('visible'); return; }
  if (rows.length) {
    const list = document.createElement('div');
    list.className = 'fn-legend';
    for (const r of rows) {
      const item = document.createElement('span');
      item.className = 'fn-leg' + (r.own ? ' is-sel' : '');
      const l = document.createElement('b');
      l.className = 'fn-leg-l' + (r.note ? ' is-click' : '');
      l.textContent = r.letter;
      if (r.note) l.onclick = r.note;
      item.append(l, ' ');
      if (r.text) {
        const txt = document.createElement('span');
        txt.className = 'fn-leg-t' + (r.note ? ' is-click' : '');
        txt.textContent = r.text;
        if (r.note) txt.onclick = r.note;
        item.append(txt);
      }
      if (r.dates) {
        const d = document.createElement('span');
        d.className = 'fn-leg-d' + (r.dateClick ? ' is-click' : '');
        d.textContent = datesText(r.dates);
        if (r.dateClick) d.onclick = r.dateClick;
        item.append(r.text ? ' · ' : '', d);
      }
      list.append(item);
    }
    el.append(list);
  }
  if (shown.length) {
    const list = document.createElement('div');
    list.className = 'fn-info-list';
    for (const i of shown) {
      const item = document.createElement('span');
      item.className = 'fn-info' + (i.click ? ' is-click' : '');
      item.textContent = i.text;
      if (i.click) item.onclick = i.click;
      list.append(item);
    }
    el.append(list);
  }
  el.classList.add('visible');
}

/**
 * The times a letter row works on: the selected times, else every time that carries the letter (a stop, a day code
 * or nothing selected).
 * @param {string} letter
 */
function targetsOf(letter) {
  const sel = selectedTimes();
  if (sel.length) return sel;
  return [...noteMarks(grid).letters].filter(([, l]) => l === letter).map(([k]) => { const [ci, ri] = k.split(':').map(Number); return { ri, ci }; });
}

/** A click on a letter's note: the note editor, on the selected times (backlog 119). @param {string} letter @param {string} note */
function editLetter(letter, note) {
  const at = targetsOf(letter);
  if (at.length) openFnEditor('cell', at[0].ri, at[0].ci, at, { startText: note });
}

/** A click on a letter's dates: the date picker, on the selected times. @param {string} letter @param {any[]} dates */
function editLetterDates(letter, dates) {
  const at = targetsOf(letter);
  if (at.length) openDatesOnTimes(at, dates);
}

/**
 * The note box for a column or a cell with a time; with `cells`, one note for all those cells at once (user
 * 2026-10-18: a note on the selected cells).
 * @param {'col' | 'cell'} type
 * @param {number} ri
 * @param {number} ci
 * @param {{ ri: number, ci: number }[]} [cells] every cell the note goes on (the first is ri, ci)
 * @param {{ startText: string }} [row] opened from a letter's row in the note box: it starts with that row's note, and saving
 *   it puts it on every one of the cells, also those that had another note or none (backlog 119)
 */
export function openFnEditor(type, ri, ci, cells, row) {
  if (!app.routeState || grid.readOnly) return;
  const ats = (cells?.length ? cells : [{ ri, ci }]).map((c) => holder(type, c.ri, c.ci)).filter(Boolean);
  const at = ats[0];
  if (!at) return; // notes attach to columns and to cells with a time
  // Several cells: their note when they all have the same one, else empty
  // Unchanged text changes nothing, so mixed notes on several cells are only replaced when something is typed
  const shared = row ? row.startText : ats.every((/** @type {any} */ x) => (x.note ?? '') === (at.note ?? '')) ? at.note ?? '' : '';
  // From a row, the row's note is the starting point: unchanged it is still added to the cells that lack it
  const changed = (/** @type {string} */ v) => (row ? v !== shared || (v !== '' && ats.some((/** @type {any} */ x) => (x.note ?? '') !== v)) : v !== shared);
  const body = document.createElement('div');
  body.className = 'note-box';
  body.innerHTML = `<input type="text" class="note-text">
    <button class="note-remove"${ats.some((/** @type {any} */ x) => x.note) ? '' : ' hidden'}></button>`;
  // One line: a note becomes a NeTEx Notice text (user 2026-10-18)
  const text = /** @type {HTMLInputElement} */ (body.querySelector('.note-text'));
  const value = () => text.value.replace(/\s*[\r\n]+\s*/g, ' ').trim();
  text.value = shared;
  text.placeholder = t('noteHint');
  const remove = /** @type {HTMLButtonElement} */ (body.querySelector('.note-remove'));
  remove.textContent = t('noteRemove');
  const anchor = /** @type {HTMLElement | null} */ (document.querySelector(type === 'col' ? `.g-dc-cell[data-ci="${ci}"]` : `[data-r="${ri}"][data-c="${ci}"]`));
  const r = anchor?.getBoundingClientRect();
  const set = (/** @type {string} */ v) => { for (const x of ats) x.note = v; markDirty(); render(); updateFnPreview({ type, ri, ci }); };
  const box = openFloatBox({
    x: r?.left ?? 200, y: (r?.bottom ?? 160) + 4, title: ats.length > 1 ? t('noteTitleCells', ats.length) : t(type === 'col' ? 'noteTitleCol' : 'noteTitleCell'), body, cls: 'note-float',
    onApply: () => { if (changed(value())) set(value()); },
  });
  remove.addEventListener('click', () => { box.close(); set(''); });
  text.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) { e.preventDefault(); if (changed(value())) set(value()); box.close(); } });
  text.focus();
}

export function closeFnEditor() { closeFloatBox(); }

export function initFootnoteEditor() { /* the note box is built when asked for */ }
