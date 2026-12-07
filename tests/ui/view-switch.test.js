// @vitest-environment jsdom
// The view switch (2.8.1 step 9): Timetable | Visual | Fares | Routing | Hubs.
import { describe, it, expect, beforeEach } from 'vitest';
import { loadAppMarkup } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell } from '../../src/ui/shell.js';
import { initGrid } from '../../src/ui/grid.js';
import { newRouteState } from '../../src/ui/route-state.js';
import { initPowerTools, activeTool, setTool } from '../../src/ui/power-tools.js';
import { initViewSwitch, currentView, fillViewSwitch, goToView } from '../../src/ui/view-switch.js';
import { renderTableSetTabs } from '../../src/ui/table-set-tabs.js';
import { mareyOn } from '../../src/ui/marey-view.js';
import { fareViewOn } from '../../src/ui/fare-view.js';

const segs = () => [...document.querySelectorAll('#ts-tabs .vs-seg')].map((b) => /** @type {HTMLElement} */ (b).dataset.view);
const on = () => document.querySelector('#ts-tabs .vs-seg.on')?.getAttribute('data-view');
const seg = (/** @type {string} */ v) => /** @type {HTMLElement} */ (document.querySelector(`#ts-tabs .vs-seg[data-view="${v}"]`));
const press = (key, opts = {}) => document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...opts }));

beforeEach(() => {
  loadAppMarkup();
  initShell();
  initGrid();
  initPowerTools();
  initViewSwitch();
  setTool('');
  if (mareyOn()) goToView('timetable');
  if (fareViewOn()) goToView('timetable');
  app.routeState = newRouteState('no');
  renderTableSetTabs();
});

describe('the view switch', () => {
  it('sits at the right end of the table-set row, after a separator, with the five views; Destinations is not in it', () => {
    expect(segs()).toEqual(['timetable', 'visual', 'fares', 'route', 'hub']);
    expect(document.querySelector('#ts-tabs .vs-sep')).not.toBeNull();
    expect(document.querySelector('#ts-tabs .ts-dest-toggle')).toBeNull();
    expect(on()).toBe('timetable');
    expect(seg('timetable').textContent).toBe('Rutetabell');
  });

  it('switches between Visual, Fares, Routing, Hubs and back to Timetable, one view at a time', () => {
    seg('visual').click();
    expect([on(), mareyOn(), currentView()]).toEqual(['visual', true, 'visual']);
    seg('fares').click();
    expect([on(), mareyOn(), fareViewOn()]).toEqual(['fares', false, true]);
    seg('route').click();
    expect([on(), fareViewOn(), activeTool()]).toEqual(['route', false, 'route']);
    seg('hub').click();
    expect([on(), activeTool()]).toEqual(['hub', 'hub']);
    seg('timetable').click();
    expect([on(), activeTool(), mareyOn(), fareViewOn()]).toEqual(['timetable', '', false, false]);
  });

  it('follows the keys: Alt+L moves it, Esc moves it back', () => {
    press('l', { altKey: true });
    expect(on()).toBe('route');
    press('Escape');
    expect(on()).toBe('timetable');
  });

  it('can be put in a host of its own (the top bars of Routing and Hubs) and follows too', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    fillViewSwitch(host);
    setTool('route');
    expect(host.querySelector('.vs-seg.on')?.getAttribute('data-view')).toBe('route');
    /** @type {HTMLElement} */ (host.querySelector('.vs-seg[data-view="timetable"]')).click();
    expect(activeTool()).toBe('');
    expect(host.querySelector('.vs-seg.on')?.getAttribute('data-view')).toBe('timetable');
  });
});
