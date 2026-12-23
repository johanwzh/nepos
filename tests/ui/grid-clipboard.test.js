// @vitest-environment jsdom
// Copy and cut (review 42, backlog 153): Caps Lock, a slow clipboard and a refused one.
import { describe, it, expect, beforeEach } from 'vitest';
import { setup, load43, click, press, td, times, tick } from './grid-driver.js';

beforeEach(() => { setup(); load43(); });
const BEFORE = '0800 0810 0820 0830';
/** @param {(s: string) => Promise<void>} writeText */
const clipboard = (writeText) => Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });

describe('Caps Lock', () => {
  it('Ctrl+C copies and Ctrl+X cuts with Caps Lock on (the key is C and X)', async () => {
    const wrote = /** @type {string[]} */ ([]);
    clipboard(async (s) => { wrote.push(s); });
    click(td(1, 1)); press('C', { ctrlKey: true }); await tick(5);
    expect(wrote).toEqual(['0810']);
    press('X', { ctrlKey: true }); await tick(5);
    expect(wrote).toEqual(['0810', '0810']); expect(times()[1]).toBe('0800 - 0820 0830');
  });
  it('the same with Caps Lock off', async () => {
    const wrote = /** @type {string[]} */ ([]);
    clipboard(async (s) => { wrote.push(s); });
    click(td(1, 1)); press('x', { ctrlKey: true }); await tick(5);
    expect(wrote).toEqual(['0810']); expect(times()[1]).toBe('0800 - 0820 0830');
  });
});

describe('cut clears only what was copied', () => {
  it('a slow clipboard and a move in between: the cell that was cut is cleared, not the one selected now', async () => {
    /** @type {() => void} */ let done = () => {};
    clipboard(() => new Promise((res) => { done = () => res(); }));
    click(td(1, 1)); press('x', { ctrlKey: true }); press('ArrowRight');
    done(); await tick(5);
    expect(times()[1]).toBe('0800 - 0820 0830'); expect(times()[2]).toBe('0900 0910 0920 0930');
  });
  it('a refused clipboard: nothing is cleared', async () => {
    clipboard(async () => { throw new Error('NotAllowed'); });
    click(td(1, 1)); press('x', { ctrlKey: true }); await tick(5);
    expect(times()[1]).toBe(BEFORE);
  });
});
