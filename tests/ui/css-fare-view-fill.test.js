// Point 5 of the user's 15 (backlog 153): in the dark theme the field "Fill empty cells with" (.fv-fill) and its button (.fv-fill-btn) in the
// timetable's Fares view had no colours of their own (light text on white). They get the colours of the other fields and buttons.
import { describe, it, expect } from 'vitest';
import { declOf } from './css-rules.js';

describe('the fill field and its button in the Fares view have colours of their own', () => {
  it('the field: raised background, the text colour, a border', () => {
    expect(declOf('.fv-fill', 'background')).toBe('var(--bg-raised)');
    expect(declOf('.fv-fill', 'color')).toBe('var(--text)');
    expect(declOf('.fv-fill', 'border')).toBe('1px solid var(--border)');
    expect(declOf('.fv-fill', 'width')).toBe('70px');
  });
  it('the button: the same, and a pointer', () => {
    expect(declOf('.fv-fill-btn', 'background')).toBe('var(--bg-raised)');
    expect(declOf('.fv-fill-btn', 'color')).toBe('var(--text)');
    expect(declOf('.fv-fill-btn', 'border')).toBe('1px solid var(--border)');
    expect(declOf('.fv-fill-btn', 'cursor')).toBe('pointer');
  });
  it('a text that is not a price still turns the field red', () => {
    expect(declOf('.fv-fill.fm-bad', 'background')).toMatch(/color-mix/);
  });
});
