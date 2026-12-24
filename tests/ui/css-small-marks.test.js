// Point 1 of the user's 15 (backlog 153): the small marks. The a / p / x after a time are #cc0000 in the light theme (kept) and
// readable in the dark one (#cc0000 is 2.9:1 on dark: #ff7070, the dark --danger); the counts in the Analysis tree are .85 opaque, not .6.
import { describe, it, expect } from 'vitest';
import { declOf, ruleOf } from './css-rules.js';

describe('the small marks (point 1)', () => {
  it('a, p and x after a time: red in light, a lighter red in dark', () => {
    expect(declOf('.g-sfx-a, .g-sfx-p, .g-sfx-x', 'color')).toBe('#cc0000');
    expect(declOf('[data-theme="dark"] .g-sfx-a, [data-theme="dark"] .g-sfx-p, [data-theme="dark"] .g-sfx-x', 'color')).toBe('#ff7070');
  });
  it('the counts in the Analysis tree are .85 opaque', () => {
    expect(declOf('.an-n', 'opacity')).toBe('.85');
    expect(ruleOf('.an-n')).toContain('font-size: 11px');
  });
});
