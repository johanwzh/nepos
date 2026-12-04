import { describe, it, expect } from 'vitest';
import { inkOn } from '../../src/core/colour.js';

describe('inkOn', () => {
  it('is black on light colours and white on dark ones', () => {
    expect(inkOn('#f2d200')).toBe('#000000');
    expect(inkOn('#ffffff')).toBe('#000000');
    expect(inkOn('#1a237e')).toBe('#ffffff');
    expect(inkOn('#c62828')).toBe('#ffffff');
    expect(inkOn('#000000')).toBe('#ffffff');
  });
  it('is white for anything that is not #rrggbb', () => {
    expect(inkOn('')).toBe('#ffffff');
    expect(inkOn('red')).toBe('#ffffff');
    expect(inkOn(/** @type {any} */ (undefined))).toBe('#ffffff');
  });
});
