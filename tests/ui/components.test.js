// @vitest-environment jsdom
// The unsaved dot (2.8 step 3, part J's first component): one solid dot, right after the name, everywhere.
import { describe, it, expect } from 'vitest';
import { setLang } from '../../src/i18n/strings.js';
import { unsavedDot } from '../../src/ui/components.js';

describe('unsavedDot', () => {
  it('is one n-unsaved span with the tooltip, in both languages', () => {
    setLang('en');
    const host = document.createElement('div');
    host.innerHTML = unsavedDot();
    const dot = /** @type {HTMLElement} */ (host.firstElementChild);
    expect(dot.className).toBe('n-unsaved');
    expect(dot.title).toBe('Not saved');
    expect(dot.textContent).toBe('');
    setLang('no');
    host.innerHTML = unsavedDot();
    expect(/** @type {HTMLElement} */ (host.firstElementChild).title).toBe('Ikke lagret');
  });
});

describe('where the dot shows', () => {
  it('the editor footer and the status strip use the component, with the dot in front of the words', async () => {
    const { nameWithDot, unsavedState } = await import('../../src/ui/components.js');
    setLang('no');
    const host = document.createElement('div');
    host.innerHTML = unsavedState();
    expect(host.firstElementChild?.className).toBe('n-unsaved');
    expect(host.textContent).toBe('Ulagrede endringer');
    host.innerHTML = nameWithDot('A<b>', true);
    expect(host.textContent).toBe('A<b>');
    expect(host.lastElementChild?.className).toBe('n-unsaved');
    host.innerHTML = nameWithDot('A', false);
    expect(host.querySelector('.n-unsaved')).toBe(null);
  });
});
