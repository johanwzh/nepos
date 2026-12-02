// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

// The stop search box is not inside any dialog the shared input style covers, so it must set its own colours
// (it was a white box with white text in dark mode, user 2026-12-02).
describe('stop search input colours', () => {
  it('uses the theme colours for background and text', () => {
    const css = readFileSync(new URL('../../src/ui/nepos2.css', import.meta.url), 'utf8');
    const rule = [...css.matchAll(/(^|\})\s*([^{}]*\.ss-q[^{}]*)\{([^}]*)\}/g)].map((m) => m[3]).join(' ');
    expect(rule).toMatch(/background:\s*var\(--bg-raised\)/);
    expect(rule).toMatch(/color:\s*var\(--text\)/);
  });
});
