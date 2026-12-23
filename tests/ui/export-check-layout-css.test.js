// The Export page's check list (trial 2026-12-23, backlog 153): a kind of problem with a count is a <summary> that is also an
// `.n2-issue` (a two-column grid: icon, text). Its arrow (::before) and its count are two more grid cells, so without columns of their own
// the arrow took the icon's column and the line's name was squeezed into a 16 px track. A real layout cannot be measured here (jsdom
// has none); this pins the rules that give the summary its own four columns, and each cell its column. The look was checked in a browser.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../src/ui/nepos2.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
/** The declarations of the rule with exactly this selector (the last one in the file). @param {string} selector */
const rule = (selector) => {
  const all = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].trim() === selector);
  return all.length ? all[all.length - 1][2] : '';
};

describe('the group summary on the Export page has a column for each cell', () => {
  it('four tracks: arrow, icon, text (it may shrink), count', () => {
    const cols = /grid-template-columns:\s*([^;]+);/.exec(rule('details.n2-group > summary.n2-issue'))?.[1].trim() ?? '';
    expect(cols).toMatch(/^\S+ \S+ minmax\(0, 1fr\) auto$/);
  });
  it('the arrow, the icon, the text and the count each name their column', () => {
    expect(rule('details.n2-group > summary::before')).toMatch(/grid-column:\s*1\b/);
    expect(rule('details.n2-group > summary > .n2-issue-ico')).toMatch(/grid-column:\s*2\b/);
    expect(rule('details.n2-group > summary > .n2-issue-where, details.n2-group > summary > .n2-issue-text')).toMatch(/grid-column:\s*3\b/);
    expect(rule('details.n2-group > summary > .n2-group-count')).toMatch(/grid-column:\s*4\b/);
  });
});
