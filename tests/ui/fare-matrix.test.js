// @vitest-environment jsdom
// The price matrix renderer (backlog 125): staircase, loop, square with and without mirror, paste, peek.
import { describe, it, expect } from 'vitest';
import { renderMatrix } from '../../src/ui/fare-matrix.js';
import { newProduct, setPrice } from '../../src/core/fares.js';

const stops = (/** @type {string[]} */ ids) => ids.map((stopId) => ({ stopId, name: stopId.toUpperCase() }));
const host = () => document.createElement('div');
const inputs = (/** @type {HTMLElement} */ h) => /** @type {HTMLInputElement[]} */ ([...h.querySelectorAll('input.fm-in')]);
const prod = () => newProduct('P', []);
/** An onPrice that keeps the product, like the page does. */
const keeper = (/** @type {{ p: any }} */ box, mirror = true) => (/** @type {string} */ f, /** @type {string} */ t, /** @type {number | null} */ v, /** @type {any} */ mp) => {
  box.p = setPrice(box.p, f, t, v);
  if (mirror && mp) box.p = setPrice(box.p, mp.from, mp.to, v);
  return box.p;
};
const type = (/** @type {HTMLInputElement} */ i, /** @type {string} */ v) => { i.value = v; i.dispatchEvent(new Event('change')); };

describe('fare matrix (backlog 125)', () => {
  it('a staircase of four stops has six inputs', () => {
    const h = host();
    renderMatrix(h, { product: prod(), stops: stops(['a', 'b', 'c', 'd']) });
    expect(inputs(h)).toHaveLength(6);
    expect(h.querySelectorAll('.fm-missing')).toHaveLength(6);
  });

  it('a loop has one × cell and it is not an input', () => {
    const h = host();
    renderMatrix(h, { product: prod(), stops: stops(['a', 'b', 'a']) });
    expect([...h.querySelectorAll('td')].filter((td) => td.textContent === '×')).toHaveLength(1);
    expect(inputs(h)).toHaveLength(2);
  });

  it('typing a price reports it and clears the red', () => {
    const h = host(), box = { p: prod() };
    renderMatrix(h, { product: box.p, stops: stops(['a', 'b']), onPrice: keeper(box) });
    type(inputs(h)[0], '12,5');
    expect(box.p.prices).toEqual({ 'a>b': 12.5 });
    expect(h.querySelectorAll('.fm-missing')).toHaveLength(0);
  });

  it('a square with mirror has read-only upper cells that follow the lower ones; without mirror they are editable', () => {
    const out = stops(['a1', 'b1', 'c1']), back = stops(['c2', 'b2', 'a2']);
    const h = host(), box = { p: prod() };
    renderMatrix(h, { product: box.p, stops: out, mateStops: back, mirror: true, onPrice: keeper(box) });
    const all = inputs(h);
    expect(all).toHaveLength(6);
    expect(all.filter((i) => i.readOnly)).toHaveLength(3);
    expect(h.querySelectorAll('.fm-mirror')).toHaveLength(3);
    type(all.find((i) => i.dataset.r === '1' && i.dataset.c === '0'), '10'); // a→b outbound
    expect(box.p.prices).toEqual({ 'a1>b1': 10, 'b2>a2': 10 });
    expect(inputs(h).find((i) => i.dataset.r === '0' && i.dataset.c === '1')?.value).toBe('10');
    const h2 = host();
    renderMatrix(h2, { product: prod(), stops: out, mateStops: back, mirror: false });
    expect(inputs(h2).filter((i) => i.readOnly)).toHaveLength(0);
  });

  it('pasting a block fills from the focused cell to the right and down', () => {
    const h = host(), box = { p: prod() };
    document.body.appendChild(h);
    renderMatrix(h, { product: box.p, stops: stops(['a', 'b', 'c']), onPrice: keeper(box) });
    const first = inputs(h).find((i) => i.dataset.r === '1' && i.dataset.c === '0');
    const ev = new Event('paste', { bubbles: true, cancelable: true });
    Object.assign(ev, { clipboardData: { getData: () => '10\t\n20\t30\n' } });
    first?.dispatchEvent(ev);
    expect(box.p.prices).toEqual({ 'a>b': 10, 'a>c': 20, 'b>c': 30 });
    h.remove();
  });

  it('peek shows the discounted prices, read-only', () => {
    const h = host();
    renderMatrix(h, { product: setPrice(prod(), 'a', 'b', 25), stops: stops(['a', 'b']), peekPercent: 50 });
    expect(inputs(h)[0].value).toBe('13');
    expect(inputs(h)[0].readOnly).toBe(true);
    expect(h.querySelectorAll('.fm-peek')).toHaveLength(1);
  });
});

describe('a price as people write it (review 15)', () => {
  /** @param {string} typed @param {number | null} [before] the price that was there */
  const typeOver = (typed, before = 20) => {
    const h = host(), box = { p: before == null ? prod() : setPrice(prod(), 'a', 'b', before) };
    renderMatrix(h, { product: box.p, stops: stops(['a', 'b']), onPrice: keeper(box) });
    const i = inputs(h)[0]; type(i, typed);
    return { box, i, h };
  };
  it.each([
    ['45 kr', 45], ['45kr', 45], ['45 KR', 45], ['kr 45', 45], ['45,-', 45], ['45.-', 45], ['45 NOK', 45], ['1 200', 1200], ['1\u00a0200', 1200], ['1\u202f200', 1200],
    ['1.200', 1200], ['1.200,50', 1200.5], ['1 200,50 kr', 1200.5], ['12,5', 12.5], ['12.5', 12.5], ['0,5', 0.5], ['0.500', 0.5], ['1.5', 1.5], [' 45 ', 45], ['0', 0],
  ])('"%s" is %s', (typed, value) => {
    expect(typeOver(/** @type {string} */ (typed)).box.p.prices['a>b']).toBe(value);
  });
  it('a text that is not a price keeps the old price, shows it and marks the cell', () => {
    const { box, i } = typeOver('abc');
    expect(box.p.prices['a>b']).toBe(20);
    expect(i.value).toBe('20');
    expect(i.classList.contains('fm-bad') || i.parentElement?.classList.contains('fm-bad')).toBe(true);
  });
  it.each(['-5', '12 34 56', '1,2,3', '45 kr 3'])('"%s" is not a price either', (typed) => {
    expect(typeOver(typed).box.p.prices['a>b']).toBe(20);
  });
  it('an empty text still clears the price', () => {
    expect(typeOver('  ').box.p.prices['a>b']).toBeUndefined();
  });
  it('the mark goes when a good price is typed next', () => {
    const { box, i } = typeOver('abc'); type(i, '30');
    expect(box.p.prices['a>b']).toBe(30);
    expect(i.classList.contains('fm-bad') || i.parentElement?.classList.contains('fm-bad')).toBe(false);
  });
  it('a pasted cell that is not a price is left as it was, the others go in', () => {
    const h = host(), box = { p: setPrice(setPrice(prod(), 'a', 'b', 20), 'a', 'c', 30) };
    renderMatrix(h, { product: box.p, stops: stops(['a', 'b', 'c']), onPrice: keeper(box) });
    const first = inputs(h)[0];
    const ev = new Event('paste', { bubbles: true, cancelable: true }); /** @type {any} */ (ev).clipboardData = { getData: () => 'abc\n45 kr' };
    first.dispatchEvent(ev);
    expect(box.p.prices['a>b']).toBe(20);
    expect(box.p.prices['a>c']).toBe(45);
  });
});
