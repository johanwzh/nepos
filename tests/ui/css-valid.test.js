// The production build minifies the CSS with lightningcss, which is strict:
// a stray rule body (2.8.0, after a selector was deleted) broke the deploy while
// the dev server and jsdom accepted it. Parse every stylesheet the way the build does.
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { transform } from 'lightningcss';

const dir = new URL('../../src/ui/', import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith('.css'));

describe('stylesheets', () => {
  it('finds the stylesheets', () => expect(files.length).toBeGreaterThan(0));
  for (const f of files) {
    it(`${f} parses and minifies as the production build does`, () => {
      const code = readFileSync(new URL(f, dir));
      expect(() => transform({ filename: f, code, minify: true })).not.toThrow();
    });
  }
});
