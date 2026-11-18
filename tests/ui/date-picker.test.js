// @vitest-environment jsdom
// The Dates dialog's third mode, Cancelled (backlog 144): its own mark, never both removed and cancelled.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { loadAppMarkup } from './dom-setup.js';
import { openDatePicker } from '../../src/ui/date-picker.js';
import { closeFloatBox } from '../../src/ui/float-box.js';
import { t } from '../../src/i18n/strings.js';

beforeEach(() => loadAppMarkup());
afterEach(() => closeFloatBox());

const days = () => [...document.querySelectorAll('.yv-day')].map((c) => /** @type {HTMLElement} */ (c));
const [A, B] = (() => { const n = new Date(); const p = (/** @type {number} */ x) => String(x).padStart(2, '0'); const ym = `${n.getFullYear()}${p(n.getMonth() + 1)}`; return [`${ym}10`, `${ym}11`]; })();
const dayEl = (/** @type {string} */ d) => /** @type {HTMLElement} */ (days().find((c) => c.dataset.date === d));
const click = (/** @type {string} */ d) => { dayEl(d).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 })); document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })); };
const mode = (/** @type {string} */ m) => /** @type {HTMLElement} */ (document.querySelector(`.dp-mode[data-mode="${m}"]`)).click();
const apply = () => /** @type {HTMLElement} */ (document.querySelector('.fb-apply')).click();
/** @param {any} extra */
const open = (extra = {}) => { const onApply = vi.fn(); openDatePicker({ x: 10, y: 10, title: 'D', base: [], dates: [], onApply, ...extra }); return onApply; };

describe('the Cancelled mode', () => {
  it('is not there without withCancel, nor for a single time (removeOnly)', () => {
    open();
    expect(document.querySelector('.dp-mode[data-mode="cancel"]')).toBeNull();
    closeFloatBox();
    open({ withCancel: true, removeOnly: true });
    expect(document.querySelector('.dp-mode[data-mode="cancel"]')).toBeNull();
  });

  it('is the third mode button, named from the strings', () => {
    open({ withCancel: true });
    const btns = [...document.querySelectorAll('.dp-mode')];
    expect(btns).toHaveLength(3);
    expect(btns[2].textContent).toBe(t('dpCancel'));
    expect(document.querySelector('.dp-legend .dp-cancelled')).not.toBeNull();
  });

  it('gives onApply the cancelled days as ranges', () => {
    const onApply = open({ withCancel: true });
    mode('cancel'); click(A); click(B); apply();
    expect(onApply).toHaveBeenCalledWith([], [{ from: A, to: B }]);
  });

  it('draws the cancelled days it starts with', () => {
    open({ withCancel: true, cancelled: [{ from: A, to: A }] });
    expect(dayEl(A).classList.contains('dp-cancelled')).toBe(true);
    expect(dayEl(B).classList.contains('dp-cancelled')).toBe(false);
  });

  it('keeps a day either removed or cancelled: the last mode wins', () => {
    const onApply = open({ withCancel: true });
    mode('remove'); click(A); mode('cancel'); click(A); apply();
    expect(onApply).toHaveBeenCalledWith([], [{ from: A, to: A }]);
    closeFloatBox();
    const again = open({ withCancel: true });
    mode('cancel'); click(A); mode('remove'); click(A); apply();
    expect(again).toHaveBeenCalledWith([{ from: A, to: A, on: false }], []);
  });

  it('lets an added day also be cancelled', () => {
    const onApply = open({ withCancel: true });
    mode('add'); click(A); mode('cancel'); click(A); apply();
    expect(onApply).toHaveBeenCalledWith([{ from: A, to: A, on: true }], [{ from: A, to: A }]);
  });

  it('passes an empty list when nothing is cancelled', () => {
    const onApply = open({ withCancel: true });
    apply();
    expect(onApply).toHaveBeenCalledWith([], []);
  });
});
