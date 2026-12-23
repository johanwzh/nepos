// @vitest-environment jsdom
// The small popup helper (review 53, E-20 and New-1): a popup under a button closes on a press outside (not on its own button, whose
// click toggles it), on Escape (the focus goes back to the button), and a press inside it never uses up the outside listener.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { watchPopup, closePopup } from '../../src/ui/popup.js';
import { toggleNewMenu } from '../../src/ui/new-menu.js';
import { toggleCalendarPop } from '../../src/ui/calendar-pop.js';
import { app } from '../../src/ui/state.js';

const press = (/** @type {Element} */ el) => el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
const esc = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));

/** @type {HTMLButtonElement} */ let btn;
beforeEach(() => {
  document.body.innerHTML = '<button id="b">Open</button><p id="elsewhere">x</p>';
  btn = /** @type {HTMLButtonElement} */ (document.getElementById('b'));
  closePopup('t');
});

describe('watchPopup', () => {
  /** A popup with one inner element. */
  const open = (onClose = vi.fn()) => {
    const el = document.createElement('div'); el.id = 'pop'; el.innerHTML = '<span id="inside">in</span>';
    document.body.appendChild(el);
    watchPopup('t', { el, anchor: () => btn, onClose });
    return { el, onClose };
  };

  it('closes on a press outside, but not on a press inside or on its own button', () => {
    const { onClose } = open();
    press(document.getElementById('inside') ?? document.body);
    press(btn);
    expect(document.getElementById('pop')).not.toBeNull();
    press(document.getElementById('elsewhere') ?? document.body);
    expect(document.getElementById('pop')).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('a press inside does not use up the listener: the next press outside still closes it (New-1)', () => {
    open();
    press(document.getElementById('inside') ?? document.body);
    press(document.getElementById('inside') ?? document.body);
    press(document.getElementById('elsewhere') ?? document.body);
    expect(document.getElementById('pop')).toBeNull();
  });

  it('Escape closes it and the focus goes back to the button', () => {
    open();
    esc();
    expect(document.getElementById('pop')).toBeNull();
    expect(document.activeElement).toBe(btn);
  });

  it('opening it again under the same key replaces the old one without closing it by hand', () => {
    const first = open();
    const second = open();
    expect(first.onClose).not.toHaveBeenCalled();
    press(document.getElementById('elsewhere') ?? document.body);
    expect(second.onClose).toHaveBeenCalledTimes(1);
    expect(first.onClose).not.toHaveBeenCalled();
  });
});

describe('the New menu', () => {
  beforeEach(() => { app.meta = /** @type {any} */ ({ name: 'X', codespace: 'TST' }); });
  it('closes with its own button, with Escape, and after a press inside that chose nothing (E-20, New-1)', () => {
    btn.addEventListener('click', () => toggleNewMenu(btn, 'below'));
    btn.click();
    expect(document.querySelector('.nav-new-menu')).not.toBeNull();
    press(btn); btn.click(); // a real click on the button: mousedown, then click
    expect(document.querySelector('.nav-new-menu')).toBeNull();
    btn.click();
    esc();
    expect(document.querySelector('.nav-new-menu')).toBeNull();
    btn.click();
    const menu = /** @type {HTMLElement} */ (document.querySelector('.nav-new-menu'));
    press(menu); // its edge: nothing chosen
    press(document.getElementById('elsewhere') ?? document.body);
    expect(document.querySelector('.nav-new-menu')).toBeNull();
  });
});

describe('the calendar list on Fares', () => {
  it('closes on Escape', () => {
    app.calendars = [{ id: 'c1', name: 'Vinter', ranges: [] }];
    toggleCalendarPop('b', [], () => {});
    expect(document.getElementById('cal-pop')).not.toBeNull();
    esc();
    expect(document.getElementById('cal-pop')).toBeNull();
    toggleCalendarPop('b', [], () => {});
    press(document.getElementById('elsewhere') ?? document.body);
    expect(document.getElementById('cal-pop')).toBeNull();
  });
});
