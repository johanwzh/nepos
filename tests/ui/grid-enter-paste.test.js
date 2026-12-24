// @vitest-environment jsdom
// Enter never opens a time and never deletes one (review 43); on a selected time it steps the marker down a row (2026-12-23);
// a paste is never undone by a half-open edit (review 10, backlog 153).
import { describe, it, expect, beforeEach } from 'vitest';
import { setup, load43, click, press, type, paste, td, dc, times } from './grid-driver.js';

beforeEach(() => { setup(); load43(); });
const editing = () => document.querySelectorAll('#tbl .is-edit').length;

describe('Enter never opens a time and never deletes one', () => {
  it('Enter on a selected time opens nothing, and a second Enter changes nothing', () => {
    click(td(1, 1)); press('Enter');
    expect(editing()).toBe(0); expect(times()[1]).toBe('0800 0810 0820 0830');
    press('Enter'); press('ArrowDown'); click(td(0, 0));
    expect(times()[1]).toBe('0800 0810 0820 0830');
  });
  it('a time typed and then erased with Backspace: Enter leaves the old time', () => {
    click(td(1, 1)); type('0915'); for (let i = 0; i < 4; i++) press('Backspace');
    press('Enter');
    expect(times()[1]).toBe('0800 0810 0820 0830');
  });
  it('a typed time is confirmed by Enter, and the selection moves down', () => {
    click(td(1, 1)); type('0815'); press('Enter');
    expect(times()[1]).toBe('0800 0815 0820 0830'); expect(td(2, 1).classList.contains('is-anchor')).toBe(true);
  });
  it('Enter on a focused button is left to the button', () => {
    click(td(1, 1));
    const b = document.createElement('button'); document.body.appendChild(b); b.focus();
    expect(press('Enter')).toBe(true); // not cancelled: the button gets its click
    b.remove();
  });
  it('Delete and Backspace on a selected time still clear it', () => {
    click(td(1, 1)); press('Delete'); expect(times()[1]).toBe('0800 - 0820 0830');
  });
});

// Enter on a selected time moves the marker one row down, as ArrowDown does (user 2026-12-23, backlog 153)
describe('Enter on a selected time moves the marker one row down, like ArrowDown', () => {
  const anchor = () => { const a = /** @type {HTMLElement | null} */ (document.querySelector('#tbl td.is-anchor')); return a ? `${a.dataset.r},${a.dataset.c}` : null; };
  const range = () => [...document.querySelectorAll('#tbl td.in-range')].map((x) => `${/** @type {HTMLElement} */ (x).dataset.r},${/** @type {HTMLElement} */ (x).dataset.c}`).sort();
  /** A fresh grid: click the cell (r, c), press the keys, and say where the marker, the range and the times are. */
  const after = (r, c, keys) => { setup(); load43(); click(td(r, c)); keys(); return { anchor: anchor(), range: range(), times: times(), editing: editing() }; };

  it('one row down, and nothing is opened, changed or deleted', () => {
    const was = times();
    click(td(1, 1)); expect(anchor()).toBe('1,1');
    press('Enter');
    expect(anchor()).toBe('2,1');
    expect(editing()).toBe(0); expect(times()).toEqual(was);
    press('Enter'); expect(anchor()).toBe('3,1'); expect(times()).toEqual(was);
  });
  it('on the last row it does what ArrowDown does there', () => {
    const arrow = after(3, 1, () => press('ArrowDown'));
    const enter = after(3, 1, () => press('Enter'));
    expect(enter).toEqual(arrow);
    expect(enter.anchor).toBe('3,1'); expect(enter.editing).toBe(0);
  });
  it('with a range selected it does what ArrowDown does: the range collapses under the cell below the first', () => {
    const shiftDown = () => { press('ArrowDown', { shiftKey: true }); press('ArrowDown', { shiftKey: true }); };
    const arrow = after(0, 1, () => { shiftDown(); press('ArrowDown'); });
    const enter = after(0, 1, () => { shiftDown(); press('Enter'); });
    expect(enter).toEqual(arrow);
    expect(enter.anchor).toBe('1,1'); expect(enter.range).toEqual([]);
  });
  it('one Enter after typing a time moves one row, not two', () => {
    click(td(1, 1)); type('0815'); press('Enter');
    expect(times()[1]).toBe('0800 0815 0820 0830');
    expect(anchor()).toBe('2,1');
  });
  it('typing a time and Enter on the last row stays on the last row, as ArrowDown there', () => {
    const arrow = after(3, 1, () => { type('0845'); press('ArrowDown'); });
    const enter = after(3, 1, () => { type('0845'); press('Enter'); });
    expect(enter).toEqual(arrow);
    expect(enter.anchor).toBe('3,1'); expect(enter.times[1]).toBe('0800 0810 0820 0845');
  });
  // (changed 24 December 2026, point 4b: Shift+Enter is now a step up; Ctrl and Alt still are no move)
  it('Enter with Ctrl or Alt held is not a move', () => {
    for (const mod of ['ctrlKey', 'altKey']) {
      const r = after(1, 1, () => press('Enter', { [mod]: true }));
      expect(r.anchor).toBe('1,1'); expect(r.editing).toBe(0); expect(r.times[1]).toBe('0800 0810 0820 0830');
    }
  });
  it('the other rows keep their Enter: the day code and the trip number open for typing', () => {
    setup(); load43(); click(dc(1)); press('Enter');
    expect(document.querySelector('#tbl .dc-edit')).not.toBeNull();
  });
});

// Enter now steps the marker down a row, so a paste after Enter lands one row lower than the cell that was clicked
describe('a paste after Enter or a typed digit is kept', () => {
  it('Enter, Ctrl+V, an arrow key: the pasted time stays', () => {
    click(td(1, 1)); press('Enter'); press('v', { ctrlKey: true }); paste('1234'); press('ArrowDown');
    expect(times()[1]).toBe('0800 0810 1234 0830');
  });
  it('a digit typed, then a paste, then a click: the paste wins and the digit is dropped', () => {
    click(td(1, 1)); type('0915'); paste('1234'); click(td(0, 0));
    expect(times()[1]).toBe('0800 1234 0820 0830');
  });
  it('a block pasted after Enter keeps its first cell', () => {
    click(td(1, 1)); press('Enter'); paste('1234\n1244'); press('Enter');
    expect(times()[1]).toBe('0800 0810 1234 1244');
  });
  it('Escape after a paste keeps it', () => {
    click(td(1, 1)); press('Enter'); paste('1234'); press('Escape');
    expect(times()[1]).toBe('0800 0810 1234 0830');
  });
});

describe('a paste that has cells that are not times (review 41)', () => {
  const msg = () => document.getElementById('msg-text')?.textContent ?? '';
  it('07.05 from a spreadsheet is read as 07:05', () => {
    click(td(0, 0)); paste('07.05');
    expect(times()[0].split(' ')[0]).toBe('0705');
    expect(document.getElementById('msg-dlg')?.hasAttribute('open')).toBeFalsy();
  });
  it('cells that are not times keep their old time, and one message says how many', () => {
    click(td(0, 0)); paste('5\n45\n0120\n0130');
    expect(times()[0]).toBe('0700 0710 0120 0130'); // the first two are skipped: old times stay
    expect(msg()).toContain('2');
  });
});

// A paste where nothing is a time says so too, as a mixed paste does (click test 41, backlog 153)
describe('a paste where no cell is a time', () => {
  const msg = () => document.getElementById('msg-text')?.textContent ?? '';
  const shown = () => document.getElementById('msg-dlg')?.hasAttribute('open');
  it('one cell of text: the cell keeps its time and the message says 1 cell is not a time', () => {
    click(td(1, 1)); paste('abc');
    expect(times()[1]).toBe('0800 0810 0820 0830');
    expect(shown()).toBe(true);
    expect(msg()).toBe('1 innlimt celle er ikke et klokkeslett og beholder tiden den hadde.');
  });
  it('a block of text and numbers that are not times: one message with the number of cells, nothing changes', () => {
    const before = times();
    click(td(0, 0)); paste('abc\t5\n45\tx');
    expect(times()).toEqual(before);
    expect(msg()).toBe('4 innlimte celler er ikke klokkeslett og beholder tiden de hadde.');
  });
});
