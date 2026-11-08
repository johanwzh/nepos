// Dialog text must never be grey by default: grey (--text-m) reads as disabled (seen twice: backlog 83 and 132).
// An input also inherits its label's colour (styles.css: `color: inherit`). Grey is for hints (.n2-hint) only.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../src/ui/nepos2.css', import.meta.url), 'utf8');

/** The declarations of the rule that starts a line with this selector. @param {string} selector */
function rule(selector) {
  const at = css.split('\n').findIndex((l) => l.startsWith(`${selector} {`));
  if (at < 0) return '';
  const rest = css.split('\n').slice(at).join('\n');
  return rest.slice(rest.indexOf('{') + 1, rest.indexOf('}'));
}

describe('dialog colours', () => {
  it('a dialog label is in the normal text colour', () => {
    expect(rule('.n2-dialog label')).toContain('color: var(--text);');
  });
  it('a dialog field is in the normal text colour', () => {
    expect(rule('.n2-dialog :is(input, select, textarea)')).toContain('color: var(--text);');
  });
});

describe('the organisation list inside a dialog', () => {
  it('its section headers and second lines are in the normal text colour too', () => {
    expect(rule('.n2-dialog .org-pick-pop :is(.org-pick-section, .org-pick-row small)')).toContain('color: var(--text);');
  });
});
