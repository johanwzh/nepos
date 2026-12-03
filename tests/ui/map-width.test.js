// @vitest-environment jsdom
// The map pane can be made much wider (most of the window, leaving room for the timetable) and
// keeps its width in this browser (user test 2026-10-16).
import { describe, it, expect, beforeEach } from 'vitest';
import { loadAppMarkup } from './dom-setup.js';
import { initShell, setPage } from '../../src/ui/shell.js';

const panel = () => /** @type {HTMLElement} */ (document.getElementById('panel-map'));
function drag(/** @type {number} */ from, /** @type {number} */ to) {
  document.getElementById('rh-map')?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: from }));
  document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: to }));
  document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
}
function start() {
  loadAppMarkup();
  initShell();
  setPage('edit');
  /** @type {HTMLElement} */ (document.getElementById('map-strip')).click();
}

beforeEach(() => {
  try { localStorage.removeItem('nepos.mapWidth'); } catch { /* none */ }
  Object.defineProperty(window, 'innerWidth', { value: 1600, configurable: true });
  start();
});

describe('the map pane width', () => {
  it('can be dragged far wider than before, leaving 400 px for the timetable beside the navigator', () => {
    const w0 = parseInt(panel().style.width, 10);
    drag(1500, 1500 - (900 - w0)); // the map is right of the sheet: dragging LEFT widens it
    expect(panel().style.width).toBe('900px');
    drag(1500, -2000);
    expect(panel().style.width).toBe('1020px'); // 1600 - 400 for the sheet - 180 for the navigator
    drag(1500, 1500 + 5000);
    expect(panel().style.width).toBe('120px');
  });

  it('remembers its width', () => {
    const w0 = parseInt(panel().style.width, 10);
    drag(1500, 1500 - (700 - w0));
    expect(localStorage.getItem('nepos.mapWidth')).toBe('700');
    start();
    expect(panel().style.width).toBe('700px');
  });
});

describe('the navigator width', () => {
  it('widens when dragged right (it is left of the sheet)', () => {
    const nav = /** @type {HTMLElement} */ (document.getElementById('panel-nav'));
    const w0 = parseInt(nav.style.width, 10);
    document.getElementById('rh-nav')?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 100 }));
    document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 160 }));
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    expect(parseInt(nav.style.width, 10)).toBe(w0 + 60);
  });
});
