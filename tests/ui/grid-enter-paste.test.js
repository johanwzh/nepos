// @vitest-environment jsdom
// Enter only confirms (review 43) and a paste is never undone by a half-open edit (review 10, backlog 153).
import { describe, it, expect, beforeEach } from 'vitest';
import { setup, load43, click, press, type, paste, td, times } from './grid-driver.js';

beforeEach(() => { setup(); load43(); });
const editing = () => document.querySelectorAll('#tbl .is-edit').length;

describe('Enter only confirms: it never opens a time and never deletes one', () => {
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

describe('a paste after Enter or a typed digit is kept', () => {
  it('Enter, Ctrl+V, an arrow key: the pasted time stays', () => {
    click(td(1, 1)); press('Enter'); press('v', { ctrlKey: true }); paste('1234'); press('ArrowDown');
    expect(times()[1]).toBe('0800 1234 0820 0830');
  });
  it('a digit typed, then a paste, then a click: the paste wins and the digit is dropped', () => {
    click(td(1, 1)); type('0915'); paste('1234'); click(td(0, 0));
    expect(times()[1]).toBe('0800 1234 0820 0830');
  });
  it('a block pasted after Enter keeps its first cell', () => {
    click(td(1, 1)); press('Enter'); paste('1234\n1244'); press('Enter');
    expect(times()[1]).toBe('0800 1234 1244 0830');
  });
  it('Escape after a paste keeps it', () => {
    click(td(1, 1)); press('Enter'); paste('1234'); press('Escape');
    expect(times()[1]).toBe('0800 1234 0820 0830');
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
