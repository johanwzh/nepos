// @vitest-environment jsdom
// The speed profile under the timetable (user test 2026-10-16): the selected trip's legs as arcs
// whose height is the straight-line speed, placed by running time across the full width; capped
// arcs; the selected row ringed; a click selects a row.
import { describe, it, expect, beforeEach } from 'vitest';
import { loadAppMarkup, flush } from './dom-setup.js';
import { initShell, setPage, refreshAll } from '../../src/ui/shell.js';
import { initRouteList } from '../../src/ui/route-list.js';
import { initProjectUi, openFs } from '../../src/ui/project-ui.js';
import { initGrid, selectedRowIndex } from '../../src/ui/grid.js';
import { initFootnoteEditor } from '../../src/ui/footnote-editor.js';
import { initRouteEditor, selectRoute } from '../../src/ui/route-editor.js';
import { setQuayLookup, quayInfo } from '../../src/ui/quays.js';
import { initSpeedStrip } from '../../src/ui/speed-strip.js';
import { createMemoryFs } from '../../src/project/fs.js';
import { createProject } from '../../src/project/create.js';
import { writeRoute } from '../../src/project/routes.js';
import { app } from '../../src/ui/state.js';

// A (0700) → B (0702, 1.1 km) → C (0712, 1.1 km) → D (0713, 54 km: far too fast)
const ROUTE = [
  '#LEV;Test;TST', '#RUT;-1;61;Fart;;1;', '#SEK;-1;;0;0;0;0', '#CUR;neposcoin;1', '#TRA;61',
  '#PER;;;;;;', '#TAB;0;;;;', '#TUR;0;D;0;0;0;0',
  '#TRL;0;NSR:Quay:1;A;34;0;-1;-1;34;-1', '#TRC;0;0700;0;0;0;0;0',
  '#TRL;1;NSR:Quay:2;B;34;0;-1;-1;34;-1', '#TRC;0;0702;0;0;0;0;0',
  '#TRL;2;NSR:Quay:3;C;34;0;-1;-1;34;-1', '#TRC;0;0712;0;0;0;0;0',
  '#TRL;3;NSR:Quay:4;D;34;0;-1;-1;34;-1', '#TRC;0;0713;0;0;0;0;0',
].join('\r\n') + '\r\n';
const POS = /** @type {Record<string, [number, number]>} */ ({ 'NSR:Quay:1': [60, 10], 'NSR:Quay:2': [60.01, 10], 'NSR:Quay:3': [60.02, 10], 'NSR:Quay:4': [60.5, 10] });

const settle = async () => { for (let i = 0; i < 6; i++) await flush(); };
const strip = () => /** @type {HTMLElement} */ (document.getElementById('speed-strip'));
const timeCell = (/** @type {number} */ r) => /** @type {HTMLElement} */ (document.querySelector(`[data-r="${r}"][data-c="0"]`));

let wired = false;
beforeEach(async () => {
  loadAppMarkup();
  initShell();
  setPage('edit');
  initRouteList();
  await initProjectUi({ restoreLast: false });
  if (!wired) { initGrid(); initFootnoteEditor(); wired = true; }
  initRouteEditor();
  initSpeedStrip();
  setQuayLookup(async (ids) => new Map(ids.map((id) => [id, POS[id] ? { quayId: id, publicCode: '', stopPlaceId: `SP${id}`, stopPlaceName: id, mode: 'bus', lat: POS[id][0], lon: POS[id][1] } : null])));
  const fs = createMemoryFs();
  await createProject(fs, { name: 'Test', codespace: 'TST' });
  await writeRoute(fs, '61', ROUTE);
  await openFs(fs);
  /** @type {any} */ (document.getElementById('check-dlg')).close();
  await selectRoute('61');
  await settle();
  timeCell(0).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
  document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
});

describe('the speed profile under the timetable', () => {
  it('says so when the trip has too few stops with a known position', async () => {
    for (const id of Object.keys(POS)) quayInfo.set(id, null); // NSR knows none of them
    refreshAll();
    expect(strip().textContent).toContain('posisjon');
  });

  it('draws the trip\'s stops as dots and each leg as an arc, placed by running time', () => {
    const dots = [...strip().querySelectorAll('.sp-dot')];
    expect(dots.map((d) => /** @type {any} */ (d).dataset.ri)).toEqual(['0', '1', '2', '3']);
    const xs = dots.map((d) => Number(d.getAttribute('cx')));
    // 2 of 13 minutes, then 12 of 13: B sits at about 15 % of the width, C at about 92 %
    const span = xs[3] - xs[0];
    expect(Math.round(((xs[1] - xs[0]) / span) * 100)).toBe(15);
    expect(Math.round(((xs[2] - xs[0]) / span) * 100)).toBe(92);
    const legs = [...strip().querySelectorAll('.sp-leg')];
    expect(legs.map((l) => l.getAttribute('class'))).toEqual(['sp-leg ok', 'sp-leg ok', 'sp-leg over']);
    // no numbers drawn over the arcs until hovered; no tooltips on the legs (2.5)
    expect(strip().querySelector('.sp-num')).toBeNull();
    expect(strip().querySelector('.sp-leg title')).toBeNull();
  });

  it('caps an extreme arc instead of drawing it over the screen', () => {
    const over = /** @type {Element} */ (strip().querySelectorAll('.sp-leg')[2]);
    expect(over.getAttribute('data-capped')).toBe('1');
    expect(strip().querySelector('.sp-cap')).toBeNull(); // red is enough: no mark above it
  });

  it('rings the selected row\'s stop, and a click on a leg selects the row it arrives at', () => {
    timeCell(2).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    expect(strip().querySelector('.sp-here')?.getAttribute('data-ri')).toBe('2');
    strip().querySelectorAll('.sp-leg')[0].dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(selectedRowIndex()).toBe(1);
  });
});

describe('the speed strip, 2.5: the trip’s average, possible-speed bands, the number on hover', () => {
  // the highest point of each quadratic arc in a path: halfway between its ends' line and its control point
  const minY = (/** @type {Element} */ el) => {
    const ys = (el.getAttribute('d') ?? '').split(/[^\d.-]+/).filter(Boolean).map(Number).filter((_, i) => i % 2 === 1);
    return Math.min(...ys.map((y) => (ys[0] + y) / 2));
  };

  it('no max-speed line; a line at the trip’s average, labelled', () => {
    expect(strip().querySelector('.sp-limit')).toBeNull();
    // 55.6 km in 13 minutes
    expect(strip().querySelector('.sp-avg-t')?.textContent).toBe('⌀ 257 km/t');
    expect(strip().querySelector('.sp-avg')).not.toBeNull();
    // in the top right corner, wherever the line is (user 2026-10-30: it got mashed up by the arcs at the end)
    expect(strip().querySelector('.sp-avg-t')?.getAttribute('y')).toBe('10');
  });

  it('a band round each arc; capped inside the strip', () => {
    expect(strip().querySelectorAll('.sp-band').length).toBe(3);
    for (const b of strip().querySelectorAll('.sp-band')) expect(minY(b)).toBeGreaterThanOrEqual(0);
  });

  it('hover shows just the number; details in the status strip; leaving goes back to the trip facts', () => {
    const leg = /** @type {Element} */ (strip().querySelectorAll('.sp-leg')[0]);
    leg.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect(strip().querySelector('.sp-num')?.textContent).toBe('33');
    expect(document.getElementById('sb-info')?.textContent).toBe('A → B · 1,1 km luftlinje · 2 min · 22–33 km/t');
    strip().dispatchEvent(new MouseEvent('mouseleave'));
    expect(strip().querySelector('.sp-num')).toBeNull();
    expect(document.getElementById('sb-info')?.textContent).toBe('4 stopp · 13 min'); // back to the cursor's trip
  });
});

describe('the speed strip, 2.6: routed legs (user 2026-10-31)', () => {
  /** A routed A → B of 3 km; quayMoved: B has moved since it was routed. @param {boolean} [quayMoved] */
  const route = (quayMoved = false) => {
    app.lineLinks.set('61', { version: 1, line: '61', snaps: {}, links: { 'NSR:Quay:1|NSR:Quay:2|bus': {
      polyline: '', distanceM: 3000, status: 'OK', from: [10, 60], to: quayMoved ? [10.1, 60.01] : [10, 60.01] } } });
    refreshAll();
  };
  const hover = () => {
    strip().querySelectorAll('.sp-leg')[0].dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    return [strip().querySelector('.sp-num')?.textContent, document.getElementById('sb-info')?.textContent];
  };

  it('a routed leg on a bus line is measured along the road', () => {
    route();
    expect(hover()).toEqual(['90', 'A → B · 3 km langs veien · 2 min · 60–90 km/t']);
  });

  it('a tram line measures its tram route, never a bus route on the same stops (final review C1)', () => {
    app.routeState.mode = 'tram';
    route();
    expect(hover()[1]).toContain('luftlinje');
    const ll = /** @type {any} */ (app.lineLinks.get('61'));
    ll.links = { 'NSR:Quay:1|NSR:Quay:2|tram': ll.links['NSR:Quay:1|NSR:Quay:2|bus'] };
    refreshAll();
    expect(hover()[0]).toBe('90');
  });

  it('a leg whose stop has moved since it was routed stays a straight line', () => {
    route(true);
    expect(hover()).toEqual(['33', 'A → B · 1,1 km luftlinje · 2 min · 22–33 km/t']);
  });
});
