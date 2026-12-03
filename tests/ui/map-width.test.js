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
  try { localStorage.removeItem('nepos.mapWidth'); localStorage.removeItem('nepos.navWidth'); } catch { /* none */ }
  Object.defineProperty(window, 'innerWidth', { value: 1600, configurable: true });
  start();
});

describe('the map pane width', () => {
  it('can be dragged far wider than before, leaving 400 px for the timetable beside the navigator', () => {
    const w0 = parseInt(panel().style.width, 10);
    drag(1500, 1500 - (900 - w0)); // the map is right of the sheet: dragging LEFT widens it
    expect(panel().style.width).toBe('900px');
    drag(1500, -2000);
    expect(panel().style.width).toBe('980px'); // 1600 - 400 for the sheet - 220 for the navigator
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

  it('starts at 220 px, stays between 160 and 480, and is remembered', () => {
    const nav = /** @type {HTMLElement} */ (document.getElementById('panel-nav'));
    const dragNav = (/** @type {number} */ to) => {
      document.getElementById('rh-nav')?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 300 }));
      document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: to }));
      document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    };
    expect(nav.style.width).toBe('220px');
    dragNav(-5000);
    expect(nav.style.width).toBe('160px');
    dragNav(5000);
    expect(nav.style.width).toBe('480px');
    expect(localStorage.getItem('nepos.navWidth')).toBe('480');
    start();
    expect(/** @type {HTMLElement} */ (document.getElementById('panel-nav')).style.width).toBe('480px');
  });
});
