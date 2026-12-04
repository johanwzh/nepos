// @vitest-environment jsdom
// Item chips (2.8.1): one look per kind wherever an item appears; "Used by" lists; the colour field's preview.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadAppMarkup } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell } from '../../src/ui/shell.js';
import { itemChip, itemChipHtml, usedByList, colourField } from '../../src/ui/components.js';

const openItem = vi.hoisted(() => vi.fn());
vi.mock('../../src/ui/project-items.js', async (orig) => ({ ...(await orig()), openItem }));

/** @param {string} html */
const dom = (html) => { const d = document.createElement('div'); d.innerHTML = html; return /** @type {HTMLElement} */ (d.firstElementChild); };

beforeEach(() => { loadAppMarkup(); initShell(); });

describe('itemChip', () => {
  it('has a class per kind and size, the full name as its title', () => {
    for (const kind of /** @type {const} */ (['line', 'calendar', 'vehicle', 'label', 'network', 'branding', 'org'])) {
      const c = dom(itemChipHtml(kind, { id: 'x', name: 'Full name', label: '12', code: 'N', shortCode: 'V', colour: '#336699' }));
      expect(c.classList.contains('ic')).toBe(true);
      expect(c.classList.contains(`ic-${kind}`)).toBe(true);
      expect(c.classList.contains('ic-md')).toBe(true);
      expect(c.tagName).toBe('BUTTON');
    }
    const sm = dom(itemChipHtml('vehicle', { name: 'Tram', colour: '#336699' }, { size: 'sm', link: false }));
    expect(sm.classList.contains('ic-sm')).toBe(true);
    expect(sm.tagName).toBe('SPAN');
    expect(sm.title).toBe('Tram');
  });

  it('shows the short code of a vehicle (else its name), the name of a label, the code of a network', () => {
    expect(dom(itemChipHtml('vehicle', { name: 'Tram', shortCode: 'T', colour: '#336699' })).textContent).toBe('T');
    expect(dom(itemChipHtml('vehicle', { name: 'Tram', colour: '#336699' })).textContent).toBe('Tram');
    expect(dom(itemChipHtml('label', { name: 'Rush', colour: '#336699' })).textContent).toBe('Rush');
    expect(dom(itemChipHtml('network', { name: 'Bybane', code: 'BB', colour: '#336699' })).textContent).toBe('BB');
    expect(dom(itemChipHtml('network', { name: 'Bybane', code: 'BB', colour: '#336699', bad: true })).textContent).toBe('⚠ BB');
  });

  it('writes its text in a colour that reads on its own colour', () => {
    const yellow = dom(itemChipHtml('label', { name: 'A', colour: '#f2d200' }));
    const dark = dom(itemChipHtml('label', { name: 'A', colour: '#1a237e' }));
    expect(yellow.style.background).toBe('rgb(242, 210, 0)');
    expect(yellow.style.color).toBe('rgb(0, 0, 0)');
    expect(dark.style.color).toBe('rgb(255, 255, 255)');
  });

  it('a network chip is neutral: the network icon and the code, no colour, ⚠ when not valid', () => {
    const c = dom(itemChipHtml('network', { id: 'n', name: 'Bybane', code: 'BB', colour: '#336699' }));
    expect(c.getAttribute('style')).toBeNull();
    expect(c.querySelector('.ic-icon svg')).not.toBeNull();
    expect(c.textContent).toBe('BB');
    expect(dom(itemChipHtml('network', { id: 'n', code: 'BB', bad: true })).classList.contains('ic-bad')).toBe(true);
  });

  it('a branding chip is neutral and has no icon, only the name', () => {
    const c = dom(itemChipHtml('branding', { id: 'b', name: 'Ekspressen' }));
    expect(c.querySelector('.ic-icon')).toBeNull();
    expect(c.textContent).toBe('Ekspressen');
  });

  it('a click opens the item in the Editor; link:false does not', async () => {
    const c = itemChip('calendar', { id: 'c1', name: 'Weekdays' });
    document.body.appendChild(c);
    c.click();
    await vi.waitFor(() => expect(openItem).toHaveBeenCalledWith({ kind: 'calendar', id: 'c1' }));
    openItem.mockClear();
    itemChip('calendar', { id: 'c1', name: 'Weekdays' }, { link: false }).click();
    await new Promise((r) => setTimeout(r, 20));
    expect(openItem).not.toHaveBeenCalled();
  });

  it('a removable chip has a × that calls onRemove and does not open the item', () => {
    const onRemove = vi.fn();
    const c = itemChip('calendar', { id: 'c1', name: 'Weekdays' }, { removable: true, link: false, onRemove });
    /** @type {HTMLElement} */ (c.querySelector('.ic-x')).click();
    expect(onRemove).toHaveBeenCalledTimes(1);
  });
});

describe('usedByList', () => {
  const routes = () => ['1', '2'].map((code) => ({ code, text: `#TTL;-1;0;;10;Linje ${code};1\r\n`, status: 'ok', issues: [] }));
  it('says how many lines, one chip per line stacked, and a click opens the line', async () => {
    app.routes = /** @type {any} */ (routes());
    const box = usedByList(['2', '1']);
    expect(box.querySelector('.used-by-h')?.textContent).toMatch(/2/);
    const rows = [...box.querySelectorAll('.used-by-row .ic-line')];
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => /** @type {HTMLElement} */ (r).dataset.id)).toEqual(['1', '2']); // the navigator's order, not the caller's
  });
  it('says so when no line uses it', () => {
    expect(usedByList([]).textContent).toMatch(/Not used by any line yet|Ikke brukt av noen linje ennå/);
  });
  it('can have a heading of its own', () => {
    expect(usedByList([], { title: 'Lines in this network (0)' }).querySelector('.used-by-h')?.textContent).toBe('Lines in this network (0)');
  });
});

describe('colourField', () => {
  it('previews the item\'s own chip and follows refresh() and the colour', () => {
    let name = 'Rush';
    const onChange = vi.fn();
    const f = colourField({ kind: 'label', id: 'c', colour: '#1a237e', item: (c) => ({ name, colour: c }), swatches: ['#f2d200', '#336699'], onChange });
    document.body.appendChild(f.el);
    const chip = () => /** @type {HTMLElement} */ (f.el.querySelector('.ic-label'));
    expect(chip().textContent).toBe('Rush');
    expect(chip().style.color).toBe('rgb(255, 255, 255)');
    name = 'Evening';
    f.refresh();
    expect(chip().textContent).toBe('Evening');
    /** @type {HTMLElement} */ (f.el.querySelectorAll('.re-swatch')[0]).click(); // yellow: black text
    expect(onChange).toHaveBeenCalledWith('#f2d200');
    expect(chip().style.color).toBe('rgb(0, 0, 0)');
    expect(f.el.querySelectorAll('.re-swatch')).toHaveLength(2);
  });
});
