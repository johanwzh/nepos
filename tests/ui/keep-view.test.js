// @vitest-environment jsdom
// Redrawing a page keeps its scroll and the focused field (review 53, E-21).
import { describe, it, expect, beforeEach } from 'vitest';
import { keepView } from '../../src/ui/keep-view.js';

/** @type {HTMLElement} */ let root;
const draw = () => {
  root.innerHTML = '<div class="main" style="overflow:auto"><input id="a"><input id="b"></div><div class="list"></div>';
};
beforeEach(() => { document.body.innerHTML = '<div id="root"></div>'; root = /** @type {HTMLElement} */ (document.getElementById('root')); draw(); });

describe('keepView', () => {
  it('puts the scroll of the named elements back after the redraw', () => {
    /** @type {HTMLElement} */ (root.querySelector('.main')).scrollTop = 80;
    keepView(root, ['.main', '.list'], draw);
    expect(/** @type {HTMLElement} */ (root.querySelector('.main')).scrollTop).toBe(80);
  });
  it('puts the focus (and the cursor of a text field) back on the field with the same id', () => {
    const a = /** @type {HTMLInputElement} */ (root.querySelector('#a'));
    a.value = 'hello'; a.focus(); a.setSelectionRange(2, 3);
    keepView(root, ['.main'], () => { draw(); /** @type {HTMLInputElement} */ (root.querySelector('#a')).value = 'hello'; });
    expect(document.activeElement?.id).toBe('a');
    expect(/** @type {HTMLInputElement} */ (document.activeElement).selectionStart).toBe(2);
  });
  it('keeps nothing when the caller says it is another item', () => {
    /** @type {HTMLElement} */ (root.querySelector('.main')).scrollTop = 80;
    keepView(root, ['.main'], draw, { keepIf: () => false });
    expect(/** @type {HTMLElement} */ (root.querySelector('.main')).scrollTop).toBe(0);
  });
});
