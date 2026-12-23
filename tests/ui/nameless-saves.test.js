// @vitest-environment jsdom
// A name emptied is not a delete (review 3 and 4, backlog 153): a saved fare product or rider category, a calendar, or a new
// one without a name is not written and not dropped: it stays a draft with its other edits, "Save" is off while the name is empty,
// and leaving stops.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadAppMarkup, flush } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell, setPage, beforeLeave } from '../../src/ui/shell.js';
import { initFaresPage } from '../../src/ui/fares-page.js';
import { saveAllFares } from '../../src/ui/fare-drafts.js';
import { saveAllCalendars } from '../../src/ui/calendar-drafts.js';
import { initRouteEditor } from '../../src/ui/route-editor.js';
import { createMemoryFs, readText } from '../../src/project/fs.js';
import { writeFares } from '../../src/project/fares-store.js';
import { writeCalendars } from '../../src/project/calendars-store.js';
import { newProduct, defaultCategories, setPrice } from '../../src/core/fares.js';

/** @type {any} */ let fs;
const page = () => /** @type {HTMLElement} */ (document.getElementById('fares-body'));
const q = (/** @type {string} */ sel) => /** @type {HTMLElement} */ (page().querySelector(sel));
const typeIn = (/** @type {HTMLInputElement} */ i, /** @type {string} */ v) => { i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); };
const cats = defaultCategories({ adult: 'Voksen', child: 'Barn', senior: 'Honnør' });
const settle = async () => { for (let i = 0; i < 5; i++) await flush(); };
const faresOnDisk = async () => JSON.parse(await readText(fs, 'data/fares.json'));
const CAL = { id: 'c1', name: 'Vinter', ranges: /** @type {[string, string][]} */ ([['20260101', '20260131']]) };
let prod;

beforeEach(async () => {
  bootPage();
  fs = createMemoryFs();
  prod = setPrice({ ...newProduct('Enkel', cats), id: 'p1' }, 'a', 'b', 45);
  const fares = { categories: cats, products: [prod] };
  await writeFares(fs, fares); await writeCalendars(fs, [CAL]);
  Object.assign(app, { fs, meta: { formatVersion: 1, name: 'X', codespace: 'TST' }, calendars: [{ ...CAL }], calendarDrafts: new Map(), calendarsError: null,
    fares, faresError: null, fareDrafts: new Map(), fareSelected: null, routes: [], drafts: new Map(), activeRoute: null, routeState: null });
  window.confirm = vi.fn(() => true); window.alert = vi.fn();
});
function bootPage() { loadAppMarkup(); initShell(); initFaresPage(); initRouteEditor(); }

describe('fare products and rider categories', () => {
  it('a saved product whose name is emptied keeps its prices: nothing is written, the draft stays', async () => {
    setPage('fares'); app.fareSelected = 'p:p1'; setPage('edit'); setPage('fares');
    typeIn(/** @type {HTMLInputElement} */ (q('.fr-name')), '');
    expect(/** @type {HTMLButtonElement} */ (q('.ce-save')).disabled).toBe(true);
    expect(await saveAllFares()).toBe(false);
    expect(app.fareDrafts.size).toBeGreaterThan(0);
    const f = await faresOnDisk();
    expect(f.products.map((p) => p.name)).toEqual(['Enkel']);
    expect(JSON.stringify(f.products[0].prices)).toContain('45');
  });
  it('typing a name again turns Save on', async () => {
    setPage('fares'); app.fareSelected = 'p:p1'; setPage('edit'); setPage('fares');
    typeIn(/** @type {HTMLInputElement} */ (q('.fr-name')), '');
    typeIn(/** @type {HTMLInputElement} */ (q('.fr-name')), 'Enkel 2');
    expect(/** @type {HTMLButtonElement} */ (q('.ce-save')).disabled).toBe(false);
  });
  it('a rider category without a name is not removed, also when a product uses it', async () => {
    const c = cats[0];
    app.fareDrafts.set(`c:${c.id}`, { kind: 'category', value: { ...c, name: '' } });
    expect(await saveAllFares()).toBe(false);
    expect((await faresOnDisk()).categories.map((x) => x.name)).toContain('Voksen');
    expect(app.fareDrafts.has(`c:${c.id}`)).toBe(true);
  });
  it('Save on a named item next to a nameless one: the page shows it as saved, and one message says what is left (review of A)', async () => {
    app.fareDrafts.set('p:p1', { kind: 'product', value: { ...prod, name: '' } });
    setPage('fares'); app.fareSelected = `c:${cats[1].id}`; setPage('edit'); setPage('fares');
    typeIn(/** @type {HTMLInputElement} */ (q('.fr-name')), 'Ungdom');
    expect(/** @type {HTMLButtonElement} */ (q('.ce-save')).disabled).toBe(false);
    /** @type {HTMLButtonElement} */ (q('.ce-save')).click(); await settle();
    expect((await faresOnDisk()).categories.map((x) => x.name)).toContain('Ungdom');
    expect(q('.ce-state')?.textContent ?? '').not.toContain('●'); // what was written is no longer unsaved
    expect(document.getElementById('msg-text')?.textContent).toContain('1');
    expect([...app.fareDrafts.keys()]).toEqual(['p:p1']);
  });
  it('a named edit is saved next to a nameless one', async () => {
    app.fareDrafts.set('p:p1', { kind: 'product', value: { ...prod, name: '' } });
    app.fareDrafts.set(`c:${cats[1].id}`, { kind: 'category', value: { ...cats[1], name: 'Ungdom' } });
    expect(await saveAllFares()).toBe(false);
    expect((await faresOnDisk()).categories.map((x) => x.name)).toContain('Ungdom');
    expect([...app.fareDrafts.keys()]).toEqual(['p:p1']);
  });
  it('a new product without a name is not dropped silently', async () => {
    app.fareDrafts.set('p:new', { kind: 'product', value: { ...newProduct('', cats), id: 'new' } });
    expect(await saveAllFares()).toBe(false); expect(app.fareDrafts.size).toBe(1);
  });
  it('leaving stops while a nameless draft is left', async () => {
    app.fareDrafts.set('p:p1', { kind: 'product', value: { ...prod, name: '' } });
    expect(await beforeLeave()).toBe(false); expect(app.fareDrafts.size).toBe(1);
  });
});

describe('calendars', () => {
  it('a saved calendar with its name emptied keeps its day edits as a draft', async () => {
    app.calendarDrafts.set('c1', { ...CAL, name: '', ranges: [['20260101', '20260630']] });
    expect(await saveAllCalendars()).toBe(false);
    expect(app.calendarDrafts.get('c1')?.ranges).toEqual([['20260101', '20260630']]);
    expect(app.calendars.map((c) => c.name)).toEqual(['Vinter']);
  });
  it('a new calendar without a name is not dropped; the named one is saved', async () => {
    app.calendarDrafts.set('new1', { id: 'new1', name: '', ranges: [['20270101', '20271231']] });
    app.calendarDrafts.set('new2', { id: 'new2', name: 'Sommer', ranges: [['20260601', '20260831']] });
    expect(await saveAllCalendars()).toBe(false);
    expect([...app.calendarDrafts.keys()]).toEqual(['new1']);
    expect(app.calendars.map((c) => c.name)).toEqual(['Vinter', 'Sommer']);
    expect(JSON.parse(await readText(fs, 'data/calendars.json')).map((c) => c.name)).toEqual(['Vinter', 'Sommer']);
  });
  it('leaving stops while a nameless calendar is left, and the question was only for the changes', async () => {
    app.calendarDrafts.set('new1', { id: 'new1', name: '', ranges: [['20270101', '20271231']] });
    expect(await beforeLeave()).toBe(false); expect(app.calendarDrafts.size).toBe(1);
  });
  it('all named: all saved, true', async () => {
    app.calendarDrafts.set('c1', { ...CAL, name: 'Vinter 2', ranges: [['20260101', '20260630']] });
    expect(await saveAllCalendars()).toBe(true); expect(app.calendarDrafts.size).toBe(0);
  });
});
