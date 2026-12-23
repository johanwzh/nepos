// @vitest-environment jsdom
// The Line transformer: one line of an import batch, where the user arranges the journey patterns into table sets by
// dragging blocks of stops (one stop line per table set; black stops all the set's trips share, coloured blocks with
// their number of trips, branches side by side under a fork), chooses how trips become columns, and looks over the
// rest. Drawn on a made-up line whose patterns branch like a busy town line; one test runs on a real dataset when it is
// in the workspace beside the repository.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { loadAppMarkup } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell, setPage, refreshAll } from '../../src/ui/shell.js';
import { initProjectUi, openFs } from '../../src/ui/project-ui.js';
import { initNavigator } from '../../src/ui/navigator.js';
import { initGrid } from '../../src/ui/grid.js';
import { initRouteEditor } from '../../src/ui/route-editor.js';
import { initImportPage, openImportLine } from '../../src/ui/import-page.js';
import { imp, resetImport, attachOrg, transformOf, calendarsChangeAsks, draftOf, changeCalendars, markArranged } from '../../src/ui/import-state.js';
import { colourAt, textOn } from '../../src/ui/import-board.js';
import { flatten } from '../../src/core/import/tree.js';
import { setLang } from '../../src/i18n/strings.js';
import { resetListStates } from '../../src/ui/list-view.js';
import { setQuayLookup, clearQuays } from '../../src/ui/quays.js';
import { createMemoryFs } from '../../src/project/fs.js';
import { createProject } from '../../src/project/create.js';
import { parseERN } from '../../src/core/ern/parse.js';
import { decodeWin1252 } from '../../src/core/ern/win1252.js';
import { buildZip } from '../../src/core/zip.js';
import { openZip } from '../../src/core/import/index.js';
import { branchesZip, DRAWING } from '../fixtures/import/branches.js';
import { registerCompanies } from '../fixtures/orgs.js';

const LINE = 'TST:Line:7';
/** @type {any} */ let fs;
const body = () => /** @type {HTMLElement} */ (document.getElementById('import-body'));
const q = (/** @type {string} */ sel) => /** @type {HTMLElement} */ (body().querySelector(sel));
const all = (/** @type {string} */ sel, root = body()) => /** @type {HTMLElement[]} */ ([...root.querySelectorAll(sel)]);
const text = (/** @type {string} */ sel) => q(sel)?.textContent ?? '';
// A real timer, not dom-setup's setImmediate: the import board lights a hit with a setTimeout of its own (import-board.js)
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const settle = async () => { for (let i = 0; i < 6; i++) await flush(); };
const fire = (/** @type {Element} */ el, /** @type {string} */ type) => el.dispatchEvent(new Event(type, { bubbles: true, cancelable: true }));
/** Every quay is known to Nepos's stop data, named "Holdeplass <number>". */
const placeName = (/** @type {string} */ quay) => `Holdeplass ${quay.slice('NSR:Quay:'.length)}`;

/** Pick a zip, tick its line(s), Start import. @param {Uint8Array} bytes @param {(name: string) => boolean} [which] */
async function startBatch(bytes, which = () => true) {
  const input = /** @type {HTMLInputElement} */ (q('#imp-file'));
  Object.defineProperty(input, 'files', { value: [new File([/** @type {Uint8Array<ArrayBuffer>} */ (bytes)], 'tst-netex.zip')], configurable: true });
  input.dispatchEvent(new Event('change'));
  await settle();
  for (const row of all('.lv-row').filter((r) => which(r.querySelector('.lv-c-name')?.textContent ?? ''))) {
    const box = /** @type {HTMLInputElement} */ (row.querySelector('.imp-tick'));
    if (box.disabled) continue;
    box.checked = true;
    box.dispatchEvent(new Event('change', { bubbles: true }));
  }
  /** @type {HTMLButtonElement} */ (q('#imp-start')).click();
  await settle();
  // most of these tests are about the dataset's own dates
  if (imp.batch) { imp.batch.calendarMode = 'dataset'; refreshAll(); await settle(); }
}

/** The branching line, its organisations found, open in the transformer. */
async function openBranches() {
  await startBatch(branchesZip());
  const [auth, bus] = registerCompanies();
  attachOrg('TST:Authority:1', 'authority', auth);
  attachOrg('TST:Operator:1', 'operator', bus);
  openImportLine(LINE);
  await settle();
}

/** A table set's box by its name. @param {string} name */
const setBox = (name) => /** @type {HTMLElement} */ (all('.imp-ts').find((s) => s.querySelector('.imp-ts-head b')?.textContent === name));
const setNames = () => all('.imp-ts .imp-ts-head b').map((b) => b.textContent);
/** The block starting at a block of the drawing (A, B, C, D). @param {string} letter @param {HTMLElement} [root] */
const block = (letter, root = body()) => /** @type {HTMLElement} */ (all('.imp-blk', root).find((b) => b.querySelector('.imp-sname')?.textContent === placeName(DRAWING[letter])));
/** The first stop of each block in a column, in order. @param {Element} col */
const columnStops = (col) => [...col.children].filter((c) => c.classList.contains('imp-blk')).map((b) => b.querySelector('.imp-sname')?.textContent);
/** The names of a set's stops as drawn, top to bottom. @param {HTMLElement} box */
const drawnStops = (box) => all('.imp-sname', box).map((s) => s.textContent);

/** Drag a block onto a target: dragstart, the gaps light up, drop. @param {HTMLElement} from @param {HTMLElement} to */
async function drag(from, to) {
  fire(from, 'dragstart');
  await settle();
  expect(to.classList.contains('imp-live')).toBe(true);
  fire(to, 'dragover');
  fire(to, 'drop');
  fire(from, 'dragend');
  await settle();
}

/** Click every "Stack in this order" of a set until it has no fork left. @param {string} name */
async function stackAll(name) {
  for (let i = 0; i < 20; i++) {
    const btn = /** @type {HTMLButtonElement | undefined} */ (all('.imp-stack', setBox(name))[0]);
    if (!btn) return;
    expect(btn.disabled).toBe(false);
    btn.click();
    await settle();
  }
}

beforeEach(async () => {
  resetListStates();
  resetImport();
  clearQuays();
  loadAppMarkup();
  initShell();
  initNavigator();
  initProjectUi();
  initGrid();
  initRouteEditor();
  initImportPage();
  window.confirm = vi.fn(() => true);
  setQuayLookup(async (ids) => new Map(ids.map((id) => [id, { quayId: id, publicCode: '', stopPlaceId: 'NSR:StopPlace:1', stopPlaceName: placeName(id), mode: 'bus', lon: 10, lat: 59 }])));
  fs = createMemoryFs();
  await createProject(fs, { name: 'Test', codespace: 'TST' });
  await openFs(fs);
  /** @type {any} */ (document.getElementById('check-dlg'))?.close();
  app.orgRegister = { companies: registerCompanies(), fetchedAt: '2026-11-01T00:00:00Z' };
  await settle();
  setPage('import');
});

describe('the compact Line transformer page', () => {
  it('puts the line info and the checks side by side at the top, then the Optimise table options, then the table sets', async () => {
    await openBranches();
    const top = q('.imp-tf-top');
    expect(top.querySelector('.imp-tf-info .imp-facts')).not.toBeNull();
    expect(top.querySelector('.imp-tf-checks .imp-check')).not.toBeNull();
    const order = [...q('.imp-line').children].map((c) => c.className.split(' ')[1] ?? c.className);
    expect(order).toEqual(['imp-tf-top', 'imp-tf-opts', 'imp-board-host']);
    // the Optimise table choices sit in one row, with the column counts beside them
    expect(all('.imp-tf-opts .imp-tf-opt')).toHaveLength(3);
    expect(q('.imp-tf-opts .imp-tf-table')).not.toBeNull();
    expect(q('.imp-board-host .imp-board')).not.toBeNull();
  });

  it('has drop gaps and buttons big enough to hit', () => {
    const css = readFileSync(join(resolve(__dirname, '../../src/ui'), 'nepos2.css'), 'utf8');
    /** The height of a rule, by its exact selector. @param {string} selector */
    const height = (selector) => {
      const rule = css.split('\n').find((l) => l.startsWith(`${selector} {`)) ?? '';
      return Number(/height: (\d+)px/.exec(rule)?.[1]);
    };
    expect(height('.imp-gap')).toBeGreaterThanOrEqual(8);
    expect(height('.imp-board-drag .imp-gap.imp-live')).toBeGreaterThanOrEqual(28);
    expect(height('.imp-gap.imp-over')).toBeGreaterThanOrEqual(40);
    for (const selector of ['.imp-stack', '.imp-order-ok']) {
      const rule = css.split('\n').find((l) => l.startsWith(`${selector} {`)) ?? '';
      expect(Number(/padding: (\d+)px/.exec(rule)?.[1])).toBeGreaterThanOrEqual(5);
    }
  });
});

describe('the Line transformer', () => {
  it('draws one stop line per table set: black shared stops, coloured blocks with their trips, branches side by side', async () => {
    await openBranches();
    expect(text('.imp-line-head')).toContain('Nordby – Sørhavn');
    expect(all('.imp-line h3').map((h) => h.textContent)).toEqual(['Linje', 'Kontroll', 'Optimaliser tabell', 'Tabellsett']);
    expect(setNames()).toEqual(['Tur', 'Retur']);
    const out = setBox('Tur');
    expect(out.querySelector('.imp-ts-meta')?.textContent).toContain('24 turer');
    expect(out.querySelector('.imp-ts-state')?.textContent).toBe('Greiner som må stables');
    // the drawing: a fork of A (then B or C) and D, between black stops all trips share
    expect(all('.imp-blk.imp-black', out).length).toBeGreaterThan(0);
    const fork = /** @type {HTMLElement} */ (out.querySelector(':scope > .imp-col > .imp-forkw > .imp-fork'));
    expect([...fork.children].map(columnStops)).toEqual([[placeName(DRAWING.A)], [placeName(DRAWING.D)]]);
    expect(block('B').querySelector('.imp-trips')?.textContent).toBe('12 turer');
    expect(block('B').style.getPropertyValue('--c')).not.toBe(block('C').style.getPropertyValue('--c'));
    // long blocks are shortened; a click shows every stop
    const more = /** @type {HTMLElement} */ (out.querySelector('.imp-more'));
    expect(more.textContent).toMatch(/… \d+ stopp …/);
    const before = drawnStops(out).length;
    more.click();
    await settle();
    expect(drawnStops(setBox('Tur')).length).toBeGreaterThan(before);
    // a line with a fork must be fixed
    expect(text('.imp-line-head .imp-status')).toBe('Må utbedres');
  });

  it('lights only the gaps the trips\' stop order allows, and the other set, "Merge in here" and the new-set box', async () => {
    await openBranches();
    const B = block('B');
    fire(B, 'dragstart');
    await settle();
    const out = setBox('Tur'), inb = setBox('Retur');
    const outGaps = all(':scope > .imp-col > .imp-gap', out);
    expect(outGaps[0].classList.contains('imp-live')).toBe(false); // B's trips pass the shared stops first
    expect(/** @type {HTMLElement} */ (B.nextElementSibling).classList.contains('imp-live')).toBe(false); // where it is already
    expect(all('.imp-gap', inb).every((g) => g.classList.contains('imp-live'))).toBe(true); // stacked there as their own rows
    expect(out.querySelector('.imp-merge')?.classList.contains('imp-live')).toBe(false);
    expect(inb.querySelector('.imp-merge')?.classList.contains('imp-live')).toBe(true);
    expect(q('.imp-newset').classList.contains('imp-live')).toBe(true);
    fire(B, 'dragend');
    await settle();
    expect(all('.imp-live')).toEqual([]);
  });

  it('stacks B under A by dragging, the rest with "Stack in this order"; the line turns green and imports', async () => {
    await openBranches();
    await drag(block('B'), /** @type {HTMLElement} */ (block('A').nextElementSibling));
    expect(imp.batch?.arranged.has(LINE)).toBe(true);
    expect(calendarsChangeAsks()).toBe(true);
    const fork = /** @type {HTMLElement} */ (setBox('Tur').querySelector('.imp-fork'));
    expect([...fork.children].map(columnStops)).toEqual([[placeName(DRAWING.A), placeName(DRAWING.B), placeName(DRAWING.C)], [placeName(DRAWING.D)]]);
    await stackAll('Tur');
    expect(setBox('Tur').querySelector('.imp-fork')).toBeNull();
    expect(setBox('Tur').querySelector('.imp-ts-state')?.textContent).toBe('✓ Radrekkefølgen er klar');
    expect(text('.imp-line-head .imp-status')).toBe('Må utbedres'); // the inbound set still forks
    await stackAll('Retur');
    expect(text('.imp-line-head .imp-status')).toBe('Klar');
    expect(text('#imp-nav')).toContain('Klar (1)');
    expect(/** @type {HTMLButtonElement} */ (q('#imp-import')).disabled).toBe(false);
    /** @type {HTMLButtonElement} */ (q('#imp-import')).click();
    await settle();
    const [file] = await fs.list('data/routes');
    const rs = parseERN(decodeWin1252(/** @type {Uint8Array} */ (await fs.readBytes(`data/routes/${file.name}`))));
    expect(rs.tableSets.map((/** @type {any} */ s) => s.name)).toEqual(['Tur', 'Retur']);
    const grid = rs.grids[`${rs.periods[0].id}:${rs.tableSets[0].id}`];
    const row = (/** @type {string} */ letter) => grid.stops.findIndex((/** @type {any} */ s) => s.stopId === DRAWING[letter]);
    expect(row('A')).toBeLessThan(row('B'));
    expect(row('B')).toBeLessThan(row('C'));
    expect(row('C')).toBeLessThan(row('D'));
    expect(grid.cols).toHaveLength(18); // Merge identical, the batch's choice
  });

  it('moves the school trips to a new table set, and inbound trips onto outbound give an A–B–B–A table', async () => {
    await openBranches();
    const colour = block('B').style.getPropertyValue('--c');
    await drag(block('B'), q('.imp-newset'));
    expect(setNames()).toEqual(['Tur', 'Retur', 'Tur 2']);
    expect(setBox('Tur 2').querySelector('.imp-ts-meta')?.textContent).toContain('12 turer');
    expect(setBox('Tur').querySelector('.imp-ts-meta')?.textContent).toContain('12 turer');
    expect(block('B', setBox('Tur')) ?? null).toBeNull();
    // stacked into another set, a block keeps its colour
    const school = /** @type {HTMLElement} */ (all('.imp-blk.imp-black', setBox('Tur 2')).at(-1)); // the stops all its trips share
    expect(all('.imp-sname', school).map((s) => s.textContent)).toContain(placeName(DRAWING.B));
    await drag(school, /** @type {HTMLElement} */ (all(':scope > .imp-col > .imp-gap', setBox('Tur')).at(-1)));
    expect(setNames()).toEqual(['Tur', 'Retur']);
    const back = all('.imp-blk', setBox('Tur')).find((b) => all('.imp-sname', b).some((s) => s.textContent === placeName(DRAWING.B)));
    expect(back?.style.getPropertyValue('--c')).toBe(colour);
    // every inbound trip under the outbound ones: the inbound set goes
    const inbound = /** @type {HTMLElement} */ (all('.imp-blk.imp-black', setBox('Retur')).at(-1));
    await drag(inbound, /** @type {HTMLElement} */ (all(':scope > .imp-col > .imp-gap', setBox('Tur')).at(-1)));
    expect(setNames()).toEqual(['Tur']);
    expect(setBox('Tur').querySelector('.imp-ts-meta')?.textContent).toContain('32 turer');
    await stackAll('Tur');
    const stops = drawnStops(setBox('Tur'));
    expect([stops[0], stops.at(-1)]).toEqual([placeName('NSR:Quay:9000'), placeName('NSR:Quay:9000')]);
    expect(text('.imp-line-head .imp-status')).toBe('Klar');
  });

  it('merges a block\'s trips into another set with "Merge in here"', async () => {
    await openBranches();
    await drag(block('B'), /** @type {HTMLElement} */ (setBox('Retur').querySelector('.imp-merge')));
    expect(setBox('Retur').querySelector('.imp-ts-meta')?.textContent).toContain('20 turer');
    expect(setBox('Tur').querySelector('.imp-ts-meta')?.textContent).toContain('12 turer');
  });

  it('shows the columns each Transform gives per table set, keeps the line\'s own choice, and says when trip numbers keep trips apart', async () => {
    await openBranches();
    const rows = () => all('.imp-tf-table tbody tr').map((r) => [...r.children].map((c) => c.textContent));
    expect(rows()).toEqual([['Tur', 'Stable greinene først'], ['Retur', 'Stable greinene først']]);
    await stackAll('Tur');
    await stackAll('Retur');
    expect(all('.imp-tf-table thead th').map((h) => h.textContent)).toEqual(['Tabellsett', 'Som de er', 'Slå sammen like', 'Slå sammen dagkoder']);
    expect(rows()).toEqual([['Tur', '24', '18', '12'], ['Retur', '8', '8', '8']]);
    expect(q('.imp-tf-table tbody td.on')?.textContent).toBe('18');
    expect(text('.imp-tf-note')).toContain('Retur: turnumrene er ulike');
    expect(text('.imp-tf-note')).toContain('4 kolonner');
    const join = /** @type {HTMLInputElement} */ (q('input[name="imp-tf"][value="join"]'));
    join.checked = true;
    join.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
    expect(transformOf(LINE)).toBe('join');
    expect(/** @type {HTMLInputElement} */ (q('input[name="imp-tf"][value="join"]')).checked).toBe(true);
    expect(q('.imp-tf-table tbody td.on')?.textContent).toBe('12');
    /** @type {HTMLButtonElement} */ (q('#imp-import')).click();
    await settle();
    const [file] = await fs.list('data/routes');
    const rs = parseERN(decodeWin1252(/** @type {Uint8Array} */ (await fs.readBytes(`data/routes/${file.name}`))));
    expect(rs.periods.map((/** @type {any} */ p) => rs.grids[`${p.id}:${p.setId}`].cols.length)).toEqual([12, 8]);
  });

  it('lists the line\'s signs, notices, trip numbers and drawn routes in the Check', async () => {
    await openBranches();
    const check = /** @type {HTMLElement} */ (q('.imp-check'));
    expect(check.textContent).toContain('Ingen destinasjonsskilt.');
    expect(check.textContent).toContain('Ingen merknader.');
    expect(check.textContent).toContain('32 av 32 turer har turnummer (101 – 410).');
    expect(check.textContent).toMatch(/3 av \d+ stopp-par har en tegnet rute fra datasettet/);
    expect(check.textContent).toMatch(/\d+ stopp-par uten: rut dem i Ruting etter import\./);
  });

  it('a redraw during a drag (stop names arriving) keeps the gaps lit, and the drop lands', async () => {
    await openBranches();
    const B = block('B');
    fire(B, 'dragstart');
    await settle();
    refreshAll();
    await settle();
    const gap = /** @type {HTMLElement} */ (block('A').nextElementSibling);
    expect(gap.classList.contains('imp-live')).toBe(true);
    expect(block('B').classList.contains('imp-dragging')).toBe(true);
    fire(gap, 'dragover');
    fire(gap, 'drop');
    fire(B, 'dragend');
    await settle();
    const fork = /** @type {HTMLElement} */ (setBox('Tur').querySelector('.imp-fork'));
    expect(columnStops(fork.children[0])).toEqual([placeName(DRAWING.A), placeName(DRAWING.B), placeName(DRAWING.C)]);
  });

  it('keeps a set\'s name when all its trips go to a new set', async () => {
    await openBranches();
    await drag(/** @type {HTMLElement} */ (all('.imp-blk.imp-black', setBox('Tur'))[0]), q('.imp-newset'));
    expect(setNames()).toEqual(['Retur', 'Tur']);
  });

  it('a guessed order can be taken as right: the mark goes, and so does the line\'s amber', async () => {
    await openBranches();
    await stackAll('Tur');
    await stackAll('Retur');
    // as the merge marks an order it had to guess
    const draft = /** @type {NonNullable<ReturnType<typeof draftOf>>} */ (draftOf(LINE));
    for (const b of flatten(draft.tree.sets[1].layout)) /** @type {any} */ (draft.tree.blocks.get(b)).warn = true;
    markArranged(LINE); // the board does this when the user arranges
    refreshAll();
    await settle();
    expect(setBox('Retur').querySelector('.imp-ts-state .imp-amber')?.textContent).toBe('Nepos har gjettet en del av rekkefølgen: sjekk den');
    expect(all('.imp-guessed', setBox('Retur'))).toHaveLength(1);
    expect(text('.imp-line-head .imp-status')).toBe('Klar, å se på');
    /** @type {HTMLButtonElement} */ (setBox('Retur').querySelector('.imp-order-ok')).click();
    await settle();
    expect(setBox('Retur').querySelector('.imp-guessed')).toBeNull();
    expect(setBox('Retur').querySelector('.imp-ts-state')?.textContent).toBe('✓ Radrekkefølgen er klar');
    expect(text('.imp-line-head .imp-status')).toBe('Klar');
    expect(imp.batch?.arranged.has(LINE)).toBe(true);
  });

  it('switching the language keeps the arranged table sets, named in the new language', async () => {
    await openBranches();
    await drag(block('B'), q('.imp-newset'));
    try {
      app.settings.lang = 'en';
      setLang('en');
      refreshAll();
      await settle();
      expect(setNames()).toEqual(['Outbound', 'Inbound', 'Outbound 2']);
      expect(imp.batch?.arranged.has(LINE)).toBe(true);
    } finally {
      app.settings.lang = 'no';
      setLang('no');
      refreshAll();
      await settle();
    }
    expect(setNames()).toEqual(['Tur', 'Retur', 'Tur 2']);
  });

  it('a saved calendar changed elsewhere builds an arranged line again, and the transformer says so', async () => {
    await openBranches();
    const saved = { id: 'cal-saved', name: 'Januar', ranges: /** @type {[string, string][]} */ ([['20260105', '20260201']]) };
    app.calendars = [saved];
    changeCalendars((b) => { b.newCals = []; b.savedCals = [saved.id]; });
    refreshAll();
    await settle();
    await drag(block('B'), q('.imp-newset'));
    expect(q('.imp-rebuilt')).toBeNull();
    // the calendar is changed on the Calendars page
    app.calendars = [{ ...saved, ranges: [['20260105', '20260125']] }];
    refreshAll();
    await settle();
    expect(setNames()).toEqual(['Tur', 'Retur']);
    expect(text('.imp-rebuilt')).toContain('Ordne dem igjen');
    expect(imp.batch?.arranged.has(LINE)).toBe(false);
    // arranging again: the note goes
    await stackAll('Tur');
    expect(q('.imp-rebuilt')).toBeNull();
  });

  it('the transformer and the Calendars step keep where they are scrolled to when the batch is drawn again', async () => {
    await openBranches();
    const view = /** @type {HTMLElement} */ (document.getElementById('imp-view'));
    let top = 0;
    Object.defineProperty(view, 'scrollTop', { get: () => top, set: (v) => { top = v; }, configurable: true });
    top = 300;
    refreshAll();
    await settle();
    expect(top).toBe(300);
    /** @type {HTMLElement} */ (q('#imp-nav [data-step="calendars"]')).click();
    await settle();
    expect(top).toBe(0); // another view starts at the top
    top = 300;
    refreshAll();
    await settle();
    expect(top).toBe(300);
  });

  it('gives each group of trips its own colour beyond the palette, with dark badge text on a light colour', () => {
    const colours = Array.from({ length: 30 }, (_, i) => colourAt(i));
    expect(new Set(colours).size).toBe(30);
    expect(textOn('#eab308')).toBe('#111');
    expect(textOn('#2563eb')).toBe('#fff');
    expect(textOn(colourAt(20))).toBe('#fff');
  });

  it('the navigation pane jumps to the table set with a fork', async () => {
    await openBranches();
    const issue = /** @type {HTMLElement} */ (all('#imp-nav .imp-nav-issue').find((el) => el.textContent?.startsWith('Tur:')));
    issue.click();
    await settle();
    expect(q('.imp-hit')).toBe(setBox('Tur'));
  });
});

// Read from the zip as Entur delivers it (the test used to look for an unpacked folder that is not there, so it never ran; review 79)
const TEL = join(resolve(__dirname, '../../../..'), 'references', 'import-data-examples', 'rb_tel-aggregated-netex.zip');

describe.skipIf(!existsSync(TEL))('the Line transformer on a real dataset', () => {
  it('stacks the busiest line\'s branches with the buttons: 503 outbound trips become 197 columns with Merge identical', async () => {
    const tel = openZip(new Uint8Array(readFileSync(TEL)));
    const names = tel.names.filter((n) => n.startsWith('_') || n.includes('_M1_'));
    await startBatch(buildZip(await Promise.all(names.map(async (name) => ({ name, data: await tel.read(name) })))));
    const b = /** @type {NonNullable<typeof imp.batch>} */ (imp.batch);
    b.newCals = [{ id: 'all', name: 'Hele perioden', ranges: [['20261104', '20270321']] }];
    b.savedCals = [];
    refreshAll();
    openImportLine(b.lines[0].line.id);
    await settle();
    expect(setNames()).toEqual(['Tur', 'Retur']);
    await stackAll('Tur');
    await stackAll('Retur');
    const rows = all('.imp-tf-table tbody tr').map((r) => [...r.children].map((c) => c.textContent));
    expect(rows.map((r) => r.slice(0, 3))).toEqual([['Tur', '503', '197'], ['Retur', '492', '189']]);
  }, 120_000);
});
