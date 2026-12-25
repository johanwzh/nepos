// Two small Import layout faults the user saw (point 15 notes, 2026-12-25). jsdom has no layout: the rules are pinned here and the look was checked in a browser.
// NOT here: the batch list at 1130 px (Name / Authority / Operator get almost no width: the list area is only ~630 px there, see the report).
import { describe, it, expect } from 'vitest';
import { declOf } from './css-rules.js';

describe('Import settings: the names of the choices stay on one line, and the texts beside them line up', () => {
  it('the name has a fixed width and does not wrap', () => {
    expect(declOf('.imp-tf-opt b', 'flex')).toBe('none');
    expect(declOf('.imp-tf-opt b', 'width')).toBe('200px');
  });
  it('the text beside it takes the rest and wraps within it', () => {
    expect(declOf('.imp-tf-opt .imp-hint', 'flex')).toBe('1');
    expect(declOf('.imp-tf-opt .imp-hint', 'min-width')).toBe('0');
  });
});

describe('a tool button with a long text wraps inside its box (Fjern krysset på de markerte)', () => {
  it('the height is a minimum, not fixed', () => {
    expect(declOf('.lv-tool', 'height')).toBe('');
    expect(declOf('.lv-tool', 'min-height')).toBe('30px');
    expect(declOf('.lv-tool', 'line-height')).toBe('1.25');
  });
});
