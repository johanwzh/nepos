import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';

const DOC = 'docs/ern/ern-format.md';

describe('ERN documentation', () => {
  it('exists', () => {
    expect(existsSync(DOC)).toBe(true);
  });

  it('keeps the deprecated records in their own file, which the main document links to', () => {
    expect(existsSync('docs/ern/ern-format-deprecated.md')).toBe(true);
    expect(readFileSync(DOC, 'utf8')).toContain('(ern-format-deprecated.md)');
  });

  it('contains no email addresses or author credits', () => {
    const text = readFileSync(DOC, 'utf8');
    expect(text).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.-]+/);
    expect(text).not.toMatch(/authored by/i);
  });

  it('documents the Nepos conventions and the glossary', () => {
    const text = readFileSync(DOC, 'utf8');
    for (const heading of [
      '## Nepos conventions',
      '## Record names',
      '### #LEV',
      '### #VAL',
      '### #SEK',
    ]) {
      expect(text).toContain(heading);
    }
  });
});
