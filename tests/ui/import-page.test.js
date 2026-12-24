// @vitest-environment jsdom
// The Import tab: pick a NeTEx zip, tick its lines, Start import, then the batch — the Import Lines list with the
// Calendars and Organisations steps, a line's own view, the navigation pane — and Import, which writes the line, its
// links, the new calendar and the organisations with their incoming IDs in one go. Nothing is written before.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadAppMarkup, flush } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell, setPage, currentPage, refreshAll, beforeLeave } from '../../src/ui/shell.js';
import { initProjectUi, openFs, closeProject } from '../../src/ui/project-ui.js';
import { initNavigator } from '../../src/ui/navigator.js';
import { initGrid } from '../../src/ui/grid.js';
import { initRouteEditor } from '../../src/ui/route-editor.js';
import { initImportPage } from '../../src/ui/import-page.js';
import { imp, resetImport, startBatch } from '../../src/ui/import-state.js';
import { resetListStates } from '../../src/ui/list-view.js';
import { setQuayLookup, clearQuays } from '../../src/ui/quays.js';
import { createMemoryFs, readText } from '../../src/project/fs.js';
import { createProject } from '../../src/project/create.js';
import { writeCalendars } from '../../src/project/calendars-store.js';
import { parseERN } from '../../src/core/ern/parse.js';
import { decodeWin1252 } from '../../src/core/ern/win1252.js';
import { buildZip } from '../../src/core/zip.js';
import { simpleZip, SIMPLE_SHARED } from '../fixtures/import/simple.js';
import { lineXml } from '../fixtures/import/netex.js';
import { registerCompanies } from '../fixtures/orgs.js';

/** @type {any} */ let fs;
const body = () => /** @type {HTMLElement} */ (document.getElementById('import-body'));
const q = (/** @type {string} */ sel) => /** @type {HTMLElement} */ (body().querySelector(sel));
const all = (/** @type {string} */ sel) => /** @type {HTMLElement[]} */ ([...body().querySelectorAll(sel)]);
const text = (/** @type {string} */ sel) => q(sel)?.textContent ?? '';
const button = (/** @type {string} */ sel) => /** @type {HTMLButtonElement} */ (q(sel));
const settle = async () => { for (let i = 0; i < 6; i++) await flush(); };
const press = (/** @type {string} */ key, opts = {}) => document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...opts }));
const POS = /** @type {Record<string, [number, number]>} */ ({ 'NSR:Quay:1': [10.1, 59.1], 'NSR:Quay:2': [10.2, 59.2], 'NSR:Quay:3': [10.3, 59.3] });

/** Pick a file in the Import tab's file field. @param {Uint8Array} bytes @param {string} name */
async function pick(bytes, name = 'tst-netex.zip') {
  const input = /** @type {HTMLInputElement} */ (q('#imp-file'));
  Object.defineProperty(input, 'files', { value: [new File([/** @type {Uint8Array<ArrayBuffer>} */ (bytes)], name)], configurable: true });
  input.dispatchEvent(new Event('change'));
  await settle();
}

/** The ticked line → Start import → the batch (using the dataset's dates unless told otherwise: most tests are about that flow). @param {'discard' | 'saved' | 'dataset'} [mode] */
async function startWithLine(mode = 'dataset') {
  await pick(simpleZip());
  const box = /** @type {HTMLInputElement} */ (all('.lv-row').find((r) => r.textContent?.includes('Alfa – Gamma'))?.querySelector('.imp-tick'));
  box.checked = true;
  box.dispatchEvent(new Event('change', { bubbles: true }));
  button('#imp-start').click();
  await settle();
  if (mode !== 'discard' && imp.batch) { imp.batch.calendarMode = mode; refreshAll(); await settle(); }
}

/** Pick an organisation in a picker of the Organisations step. @param {number} row @param {string} name */
async function pickOrg(row, name) {
  /** @type {HTMLButtonElement} */ (all('.imp-org-row')[row].querySelector('.org-pick-btn')).click();
  const hit = /** @type {HTMLElement} */ ([...document.querySelectorAll('.org-pick-pop .org-pick-row')].find((r) => r.querySelector('b')?.textContent === name));
  hit.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  await settle();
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
  setQuayLookup(async (ids) => new Map(ids.map((id) => [id, POS[id] ? { quayId: id, publicCode: '', stopPlaceId: 'NSR:StopPlace:1', stopPlaceName: `Plass ${id.slice(9)}`, mode: 'bus', lon: POS[id][0], lat: POS[id][1] } : null])));
  fs = createMemoryFs();
  await createProject(fs, { name: 'Test', codespace: 'TST' });
  await writeCalendars(fs, [{ id: 'cal-saved', name: 'Hele året', ranges: [['20260101', '20261231']] }]);
  await openFs(fs);
  /** @type {any} */ (document.getElementById('check-dlg'))?.close();
  app.orgRegister = { companies: registerCompanies(), fetchedAt: '2026-11-01T00:00:00Z' };
  await settle();
  setPage('import');
});

describe('an imported line is in the line list of the Editor at once (user 2026-12-24)', () => {
  it('after the Lists tab was last shown without it, the navigator still lists the imported line', async () => {
    const { lineRowsInOrder } = await import('../../src/ui/project-items.js');
    const { initListsPage } = await import('../../src/ui/lists-page.js');
    initListsPage();
    const OLD = 'aaaaaaaa-0000-4000-8000-0000000000aa';
    const oldText = '#LEV;T;TST\r\n#RUT;-1;X1;Gammel;;6;\r\n#TRA;\r\n';
    app.routes = [{ code: OLD, text: oldText, status: 'ok', issues: [] }];
    setPage('lists'); refreshAll(); await settle(); // the list's last view holds only the old line
    setPage('import');
    await startWithLine();
    /** @type {HTMLElement} */ (all('#imp-nav .imp-nav-issue').find((el) => el.textContent?.includes('TST:Operator:1'))).click();
    await settle();
    await pickOrg(0, 'Eksempel fylkeskommune');
    await pickOrg(1, 'Eksempel Buss AS');
    button('#imp-import').click();
    await settle();
    const mine = app.routes.map((r) => r.code).filter((c) => c !== OLD);
    expect(mine).toHaveLength(1);
    expect(lineRowsInOrder().map((r) => r.code)).toContain(mine[0]);
  });
});

describe('the Import tab', () => {
  it('is a main tab, Alt+5 (left of Export), that starts by asking for a zip', () => {
    const tab = /** @type {HTMLElement} */ (document.querySelector('.tab[data-page="import"]'));
    expect(tab.hidden).toBe(false);
    setPage('lists');
    press('5', { altKey: true });
    expect(currentPage()).toBe('import');
    expect(text('h2')).toBe('Importer et NeTEx-datasett');
    expect(q('#imp-file')).not.toBeNull();
  });

  it('says calmly when the file is not a zip, or holds no line files', async () => {
    await pick(new TextEncoder().encode('hello'), 'notes.txt');
    expect(text('.imp-problem')).toBe('Den filen er ikke en zip. Velg en NeTEx-zip.');
    await pick(buildZip([{ name: '_TST_shared_data.xml', data: new TextEncoder().encode('<a/>') }]));
    expect(text('.imp-problem')).toContain('ingen linjefiler');
  });

  it('lists the lines like the Lines list; a FlexibleLine is greyed out and cannot be ticked', async () => {
    await pick(simpleZip());
    expect(text('.imp-file')).toBe('tst-netex.zip · TST · 2 linjer, 1 fleksible (støttes ikke ennå)');
    const rows = all('.lv-row');
    expect(rows.map((r) => r.querySelector('.lv-c-name')?.textContent)).toEqual(['Alfa – Gamma', 'Bestillingstur']);
    expect(rows[0].querySelector('.lv-c-trips')?.textContent).toBe('3');
    expect(rows[1].classList.contains('imp-off')).toBe(true);
    expect(/** @type {HTMLInputElement} */ (rows[1].querySelector('.imp-tick')).disabled).toBe(true);
    expect(rows[1].textContent).toContain('Fleksibel: støttes ikke ennå');
    expect(button('#imp-start').disabled).toBe(true);
    // Tick all leaves the flexible one out
    /** @type {HTMLButtonElement} */ (document.getElementById('imp-tick-all')).click();
    expect(text('.imp-foot-state')).toBe('1 linje valgt');
    expect(button('#imp-start').disabled).toBe(false);
  });

  it('goes from the zip to Import, and writes the line, its links, the calendar and the organisations', async () => {
    await startWithLine();
    // the batch: one line, red until its organisations are found
    expect(all('#imp-batch .lv-row')).toHaveLength(1);
    expect(text('#imp-batch .lv-c-status')).toBe('Må utbedres · 2');
    expect(button('#imp-import').disabled).toBe(true);
    const steps = all('.imp-step');
    expect(steps.map((s) => s.querySelector('b')?.textContent)).toEqual(['Importinnstillinger', 'Kalendere', 'Organisasjoner']);
    expect(steps[1].textContent).toContain('1 kalender');
    expect(steps[1].querySelector('.imp-green')).not.toBeNull();
    expect(steps[2].textContent).toContain('0 av 2 funnet i Nepos');
    expect(steps[2].querySelector('.imp-red')).not.toBeNull();
    // the navigation pane: the line under "must be fixed", with its issues; an organisation issue leads to its step
    expect(text('#imp-nav')).toContain('Må utbedres (1)');
    expect(text('#imp-nav')).toContain('TST:Operator:1 har ingen organisasjon i Nepos');
    /** @type {HTMLElement} */ (all('#imp-nav .imp-nav-issue').find((el) => el.textContent?.includes('TST:Operator:1'))).click();
    await settle();
    expect(text('.imp-band-title')).toBe('Organisasjoner');
    expect(all('.imp-org-row').map((r) => r.querySelector('b')?.textContent)).toEqual(['Eksempel fylke', 'Eksempel Buss']);
    await pickOrg(0, 'Eksempel fylkeskommune');
    await pickOrg(1, 'Eksempel Buss AS');
    expect(text('.imp-st-line')).toBe('Alle organisasjonene har sin organisasjon i Nepos.');
    expect(button('#imp-import').disabled).toBe(false);
    // the calendar step: the suggested calendar, renamed
    /** @type {HTMLElement} */ (q('#imp-nav [data-step="calendars"]')).click();
    await settle();
    expect(all('.imp-cal-row').map((r) => r.querySelector('b')?.textContent)).toEqual(['05.01.2026–01.02.2026']);
    const name = /** @type {HTMLInputElement} */ (q('.imp-cal-name'));
    name.value = 'Vinter 2026';
    name.dispatchEvent(new Event('change'));
    await settle();
    expect(all('.imp-cal-row').map((r) => r.querySelector('b')?.textContent)).toEqual(['Vinter 2026']);
    // the line's own view
    /** @type {HTMLElement} */ (q('#imp-nav [data-line="TST:Line:1"]')).click();
    await settle();
    expect(text('.imp-line-head')).toContain('Alfa – Gamma');
    expect(all('.imp-ts .imp-ts-head b').map((b) => b.textContent)).toEqual(['Tur', 'Retur']);
    expect(text('.imp-facts')).toContain('Eksempel Buss AS');
    expect(text('.imp-facts')).toContain('Eksempelnettet → et nytt nettverk');
    expect(text('.imp-line')).toContain('Ingenting å rette opp eller se på.');
    // nothing written yet
    expect(JSON.parse(/** @type {string} */ (await readText(fs, 'data/orgs.json'))).companies).toEqual([]);
    expect(await fs.list('data/routes')).toEqual([]);
    // Import
    button('#imp-import').click();
    await settle();
    const codes = (await fs.list('data/routes')).map((/** @type {{ name: string }} */ e) => e.name.replace(/\.txt$/, ''));
    expect(codes).toHaveLength(1);
    const code = codes[0];
    expect(code).toMatch(/^[0-9a-f-]{36}$/);
    const rs = parseERN(decodeWin1252(/** @type {Uint8Array} */ (await fs.readBytes(`data/routes/${code}.txt`))));
    expect(rs).toMatchObject({ routeName: 'Alfa – Gamma', publicCode: '1', privateCode: '9001', mode: 'bus' });
    expect(rs.sek.map((/** @type {any} */ s) => s.orgId)).toEqual(['NOG:Authority:aaaaaaaaaa1', 'NOG:Operator:bbbbbbbbbb2']);
    expect(rs.network).toMatchObject({ name: 'Eksempelnettet', code: '1', authorityId: 'NOG:Authority:aaaaaaaaaa1' });
    const cals = JSON.parse(/** @type {string} */ (await readText(fs, 'data/calendars.json')));
    const vinter = cals.find((/** @type {any} */ c) => c.name === 'Vinter 2026');
    expect(cals.map((/** @type {any} */ c) => c.name)).toEqual(['Hele året', 'Vinter 2026']);
    expect(rs.periods.map((/** @type {any} */ p) => p.calendarIds)).toEqual([[vinter.id], [vinter.id]]);
    // the rows are named from Nepos's stop data
    const grid = rs.grids[`${rs.periods[0].id}:${rs.tableSets[0].id}`];
    expect(grid.stops.map((/** @type {any} */ s) => [s.stopId, s.name])).toEqual([['NSR:Quay:1', 'Plass 1'], ['NSR:Quay:2', 'Plass 2'], ['NSR:Quay:3', 'Plass 3']]);
    const orgs = JSON.parse(/** @type {string} */ (await readText(fs, 'data/orgs.json')));
    expect(orgs.companies.map((/** @type {any} */ c) => [c.name, c.authority?.incoming ?? null, c.operator?.incoming ?? null])).toEqual([
      ['Eksempel Buss AS', null, ['TST:Operator:1']], ['Eksempel fylkeskommune', ['TST:Authority:1'], null]]);
    const links = JSON.parse(/** @type {string} */ (await readText(fs, `data/links/${code}.json`)));
    expect(Object.keys(links.links).sort()).toEqual(['NSR:Quay:1|NSR:Quay:2|bus', 'NSR:Quay:2|NSR:Quay:1|bus', 'NSR:Quay:2|NSR:Quay:3|bus', 'NSR:Quay:3|NSR:Quay:2|bus']);
    expect(links.links['NSR:Quay:1|NSR:Quay:2|bus']).toMatchObject({ status: 'imported', distanceM: 1000, from: POS['NSR:Quay:1'] });
    // the app follows: the line is in the project; the batch is closed and the line list says so
    expect(app.routes.map((r) => r.code)).toContain(code);
    expect(app.lineLinks.get(code)?.links['NSR:Quay:1|NSR:Quay:2|bus'].status).toBe('imported');
    expect(imp.batch).toBeNull();
    expect(text('.imp-notice')).toBe('1 linje importert: finn den under Lister.');
    expect(all('.lv-row')[0].textContent).toContain('Importert');
  });

  it('a line left out does not count; with none left there is nothing to import', async () => {
    await startWithLine();
    /** @type {HTMLButtonElement} */ (q('#imp-batch .imp-switch')).click();
    await settle();
    expect(q('#imp-batch .imp-switch').getAttribute('aria-checked')).toBe('false');
    expect(text('#imp-batch .lv-c-status')).toBe('Utelates');
    expect(text('.imp-foot-state')).toBe('Ingen linjer å importere: alle er utelatt');
    expect(button('#imp-import').disabled).toBe(true);
    expect(text('#imp-nav')).toContain('Utelates (1)');
  });

  it('the calendar step: a saved calendar can be used instead; a date in two calendars is red', async () => {
    await startWithLine();
    /** @type {HTMLElement} */ (q('[data-go="calendars"]')).click();
    await settle();
    const saved = /** @type {HTMLInputElement} */ (q('[data-saved="cal-saved"]'));
    saved.checked = true;
    saved.dispatchEvent(new Event('change'));
    await settle();
    expect(text('.imp-st-line')).toContain('20 datoer er i to kalendere');
    expect(all('.imp-cal-date.imp-red')).toHaveLength(20);
    // take the suggestion away: the saved calendar alone
    /** @type {HTMLElement} */ (all('.imp-cal-row').find((r) => r.classList.contains('new'))).click();
    await settle();
    /** @type {HTMLButtonElement} */ (q('.imp-cal-del')).click();
    await settle();
    expect(all('.imp-cal-row').map((r) => r.querySelector('b')?.textContent)).toEqual(['Hele året']);
    expect(text('.imp-st-line')).toBe('Hver turdato har nøyaktig én kalender.');
  });

  it('the calendar step: dates without a calendar get one, new or an existing new one', async () => {
    await startWithLine();
    /** @type {HTMLElement} */ (q('[data-go="calendars"]')).click();
    await settle();
    /** @type {HTMLButtonElement} */ (q('.imp-cal-del')).click();
    await settle();
    expect(text('.imp-st-line')).toContain('Importen har ingen kalendere');
    expect(all('.imp-cal-date')).toHaveLength(20);
    /** @type {HTMLButtonElement} */ (q('[data-newfor="20260105"]')).click();
    await settle();
    expect(all('.imp-cal-row').map((r) => r.querySelector('b')?.textContent)).toEqual(['05.01.2026']);
    expect(all('.imp-cal-date')).toHaveLength(19);
    const add = /** @type {HTMLSelectElement} */ (q('[data-addto="20260106"]'));
    add.value = /** @type {HTMLOptionElement} */ (add.options[1]).value;
    add.dispatchEvent(new Event('change'));
    await settle();
    expect(all('.imp-cal-date')).toHaveLength(18);
    expect(text('.imp-st-line')).toContain('18 datoer med turer, men uten kalender');
    // nothing is red for the dates left: the trips have a date in the calendar
    expect(q('.imp-st-line .imp-red')).toBeNull();
  });

  it('stays in memory across tabs, picks up organisations changed in Resources, and warns before the page closes', async () => {
    await startWithLine();
    setPage('lists');
    setPage('import');
    expect(all('#imp-batch .lv-row')).toHaveLength(1);
    // an organisation that carries the incoming ID (as saved in Resources) is found at once
    app.orgs = registerCompanies().slice(0, 2).map((c) => ({ ...c,
      authority: c.authority && { ...c.authority, alias: '', incoming: ['TST:Authority:1'] }, operator: c.operator && { ...c.operator, alias: '', incoming: ['TST:Operator:1'] } }));
    refreshAll();
    expect(text('#imp-batch .lv-c-status')).toBe('Klar');
    const leave = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(leave);
    expect(leave.defaultPrevented).toBe(true);
    // Discard asks once, writes nothing, and the page may close again
    button('#imp-discard').click();
    expect(window.confirm).toHaveBeenCalledTimes(1);
    expect(imp.batch).toBeNull();
    const again = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(again);
    expect(again.defaultPrevented).toBe(false);
    expect(await fs.list('data/routes')).toEqual([]);
  });

  it('will not import while the organisation or calendar file cannot be read (it would be written over)', async () => {
    await startWithLine();
    /** @type {HTMLElement} */ (q('[data-go="orgs"]')).click();
    await settle();
    await pickOrg(0, 'Eksempel fylkeskommune');
    await pickOrg(1, 'Eksempel Buss AS');
    expect(button('#imp-import').disabled).toBe(false);
    for (const key of /** @type {const} */ (['orgsError', 'calendarsError'])) {
      app[key] = 'unreadable';
      refreshAll();
      expect(button('#imp-import').disabled).toBe(true);
      expect(text('.imp-foot-state')).toBe('Importen venter: organisasjons- eller kalenderfilen kan ikke leses. Se Prosjektkontroll.');
      app[key] = null;
      refreshAll();
      expect(button('#imp-import').disabled).toBe(false);
    }
  });

  it('a failed Import never writes a line twice: a line written before the failure is done, also when tried again', async () => {
    await startWithLine();
    /** @type {HTMLElement} */ (q('[data-go="orgs"]')).click();
    await settle();
    await pickOrg(0, 'Eksempel fylkeskommune');
    await pickOrg(1, 'Eksempel Buss AS');
    const write = fs.writeBytes.bind(fs);
    let fail = true;
    fs.writeBytes = async (/** @type {string} */ path, /** @type {Uint8Array} */ bytes) => {
      if (fail && path.startsWith('data/links/')) { fail = false; throw new Error('disk full'); }
      return write(path, bytes);
    };
    button('#imp-import').click();
    await settle();
    expect(/** @type {HTMLElement} */ (document.getElementById('msg-text')).textContent).toContain('disk full');
    expect(await fs.list('data/routes')).toHaveLength(1);
    expect(imp.batch).not.toBeNull();
    /** @type {HTMLElement} */ (q('[data-go="list"]')).click();
    await settle();
    // the written line is done: it says so, and cannot be switched back
    expect(text('#imp-batch .lv-c-status')).toBe('Importert');
    expect(/** @type {HTMLButtonElement} */ (q('#imp-batch .imp-switch')).disabled).toBe(true);
    // Import stays on, but only for the routes that were not written (review 61, C-20: it used to go grey and the routes were lost)
    expect(button('#imp-import').disabled).toBe(false);
    /** @type {HTMLButtonElement} */ (q('#imp-batch .imp-switch')).click();
    await settle();
    expect(await fs.list('data/routes')).toHaveLength(1);
    button('#imp-import').click();
    await settle();
    expect(await fs.list('data/routes')).toHaveLength(1);
    expect(await fs.list('data/links')).toHaveLength(1);
    expect(app.routes.filter((r) => r.text.includes('Alfa – Gamma'))).toHaveLength(1);
  });

  it('a second batch from the same dataset uses the calendar the first one wrote, not a copy of it', async () => {
    await startWithLine();
    /** @type {HTMLElement} */ (q('[data-go="orgs"]')).click();
    await settle();
    await pickOrg(0, 'Eksempel fylkeskommune');
    await pickOrg(1, 'Eksempel Buss AS');
    button('#imp-import').click();
    await settle();
    const box = /** @type {HTMLInputElement} */ (all('.lv-row')[0].querySelector('.imp-tick'));
    box.checked = true;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    button('#imp-start').click();
    await settle();
    /** @type {NonNullable<typeof imp.batch>} */ (imp.batch).calendarMode = 'dataset';
    refreshAll();
    await settle();
    /** @type {HTMLElement} */ (q('[data-go="calendars"]')).click();
    await settle();
    expect(all('.imp-cal-row').map((r) => [r.querySelector('b')?.textContent, r.classList.contains('new')])).toEqual([['05.01.2026–01.02.2026', false]]);
    expect(/** @type {HTMLInputElement} */ (all('[data-saved]').find((b) => b.closest('label')?.textContent?.includes('05.01.2026–01.02.2026')))?.checked).toBe(true);
  });

  it('a calendar name being typed is kept when a day is clicked', async () => {
    await startWithLine();
    /** @type {HTMLElement} */ (q('[data-go="calendars"]')).click();
    await settle();
    const name = /** @type {HTMLInputElement} */ (q('.imp-cal-name'));
    name.value = 'Vinter';
    const day = /** @type {HTMLElement} */ (q('.yv-day[data-date="20260203"]'));
    day.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    await settle();
    expect(/** @type {HTMLInputElement} */ (q('.imp-cal-name')).value).toBe('Vinter');
    expect(all('.imp-cal-row').map((r) => r.querySelector('b')?.textContent)).toEqual(['Vinter']);
    expect(q('.imp-cal-row span')?.textContent).toBe('05.01.2026 – 03.02.2026');
  });

  it('closing the dataset while the lines are being read leaves nothing behind', async () => {
    await pick(simpleZip());
    /** @type {HTMLButtonElement} */ (document.getElementById('imp-tick-all')).click();
    button('#imp-start').click();
    expect(button('#imp-forget').disabled).toBe(true);
    const pending = startBatch();
    resetImport();
    await pending;
    await settle();
    expect(imp.batch).toBeNull();
    expect(imp.stage).toBe('pick');
  });

  it('leaving the project asks once, even when the page was set up again, and keeps the batch until the project really changes', async () => {
    initImportPage();
    await startWithLine();
    expect(await beforeLeave()).toBe(true);
    expect(window.confirm).toHaveBeenCalledTimes(1);
    // the user then cancelled the folder picker: the project and the batch are as they were
    refreshAll();
    expect(imp.batch).not.toBeNull();
    const leave = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(leave);
    expect(leave.defaultPrevented).toBe(true);
  });

  it('closing the project with an import open asks first; No keeps both', async () => {
    await startWithLine();
    window.confirm = vi.fn(() => false);
    await closeProject();
    expect(app.meta).not.toBeNull();
    expect(imp.batch).not.toBeNull();
    window.confirm = vi.fn(() => true);
    await closeProject();
    expect(app.meta).toBeNull();
    expect(imp.batch).toBeNull();
  });
});

describe('the import settings', () => {
  /** Organisations found, so the batch can be imported. */
  async function orgsDone() {
    if (!q('[data-go="orgs"]')) { /** @type {HTMLElement} */ (q('[data-go="list"]')).click(); await settle(); }
    /** @type {HTMLElement} */ (q('[data-go="orgs"]')).click();
    await settle();
    await pickOrg(0, 'Eksempel fylkeskommune');
    await pickOrg(1, 'Eksempel Buss AS');
    /** @type {HTMLElement} */ (q('[data-go="list"]')).click();
    await settle();
  }
  const written = async () => {
    const code = (await fs.list('data/routes'))[0].name.replace(/\.txt$/, '');
    return parseERN(decodeWin1252(/** @type {Uint8Array} */ (await fs.readBytes(`data/routes/${code}.txt`))));
  };
  /** Click a settings choice. @param {string} sel */
  const choose = async (sel) => { /** @type {HTMLInputElement} */ (q(sel)).click(); await settle(); };

  it('discard calendars by default: no Calendars step, the line comes in with no calendar and no own dates', async () => {
    await startWithLine('discard');
    expect(all('.imp-step').map((s) => s.querySelector('b')?.textContent)).toEqual(['Importinnstillinger', 'Organisasjoner']);
    expect(text('.imp-step')).toContain('Kalendere forkastes');
    expect(text('#imp-nav')).not.toContain('Kalendere');
    await orgsDone();
    expect(button('#imp-import').disabled).toBe(false);
    button('#imp-import').click();
    await settle();
    const rs = await written();
    expect(rs.periods.map((/** @type {any} */ p) => p.calendarIds)).toEqual([[], []]);
    expect(JSON.parse(/** @type {string} */ (await readText(fs, 'data/calendars.json'))).map((/** @type {any} */ c) => c.name)).toEqual(['Hele året']);
    const grid = rs.grids[`${rs.periods[0].id}:${rs.tableSets[0].id}`];
    expect(grid.cols.every((/** @type {any} */ c) => !c.dates.length)).toBe(true);
  });

  it('apply saved calendars: red until one is ticked; then every table set gets it', async () => {
    await startWithLine('discard');
    /** @type {HTMLElement} */ (q('[data-go="settings"]')).click();
    await settle();
    await choose('input[name="imp-cal-mode"][value="saved"]');
    expect(text('.imp-st-line')).toContain('Kryss av for minst én lagret kalender');
    await orgsDone();
    expect(button('#imp-import').disabled).toBe(true);
    /** @type {HTMLElement} */ (q('[data-go="settings"]')).click();
    await settle();
    const box = /** @type {HTMLInputElement} */ (q('[data-saved="cal-saved"]'));
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    await settle();
    expect(q('.imp-st-line')).toBeNull();
    await orgsDone();
    button('#imp-import').click();
    await settle();
    expect((await written()).periods.map((/** @type {any} */ p) => p.calendarIds)).toEqual([['cal-saved'], ['cal-saved']]);
  });

  it('Optimise table and Ignore trip numbers are set once for the batch, and a line may choose its own', async () => {
    await startWithLine('discard');
    /** @type {HTMLElement} */ (q('[data-go="settings"]')).click();
    await settle();
    expect(text('h3')).toBeTruthy();
    await choose('#imp-set-ignore');
    expect(imp.batch?.ignoreTripNo).toBe(true);
    await choose('input[name="imp-set-tf"][value="join"]');
    expect(imp.batch?.transform).toBe('join');
    // the line follows the batch, and a choice in its own view wins
    /** @type {HTMLElement} */ (q('[data-go="list"]')).click();
    await settle();
    expect(text('.imp-step')).toContain('uten turnumre');
    /** @type {HTMLElement} */ (q('#imp-nav [data-line="TST:Line:1"]')).click();
    await settle();
    expect(text('.imp-line')).toContain('Optimaliser tabell');
    expect(/** @type {HTMLInputElement} */ (q('.imp-tf-ignore')).checked).toBe(true);
    await choose('.imp-tf-ignore');
    expect(imp.batch?.ignores.get('TST:Line:1')).toBe(false);
    expect(/** @type {HTMLInputElement} */ (q('.imp-tf-ignore')).checked).toBe(false);
  });

  it('changing a setting that builds the lines again asks first when a line was arranged', async () => {
    await startWithLine('discard');
    imp.batch?.arranged.add('TST:Line:1');
    /** @type {HTMLElement} */ (q('[data-go="settings"]')).click();
    await settle();
    window.confirm = vi.fn(() => false);
    await choose('#imp-set-via');
    expect(window.confirm).toHaveBeenCalled();
    expect(imp.batch?.via).toBe(true);
    window.confirm = vi.fn(() => true);
    await choose('#imp-set-via');
    expect(imp.batch?.via).toBe(false);
  });
});

describe('Import safety', () => {
  async function ready() {
    await startWithLine('discard');
    /** @type {HTMLElement} */ (q('[data-go="orgs"]')).click();
    await settle();
    await pickOrg(0, 'Eksempel fylkeskommune');
    await pickOrg(1, 'Eksempel Buss AS');
    /** @type {HTMLElement} */ (q('[data-go="list"]')).click();
    await settle();
  }
  /** Hold the writes of ERN files until released. */
  function holdWrites() {
    const real = fs.writeBytes.bind(fs);
    /** @type {() => void} */ let release = () => {};
    const gate = new Promise((r) => { release = /** @type {() => void} */ (r); });
    let writes = 0;
    fs.writeBytes = async (/** @type {string} */ path, /** @type {Uint8Array} */ bytes) => {
      if (path.startsWith('data/routes/')) { writes++; await gate; }
      return real(path, bytes);
    };
    return { release, writes: () => writes };
  }

  it('shows progress while writing, disables Import and Discard, and cannot start a second write', async () => {
    await ready();
    const held = holdWrites();
    button('#imp-import').click();
    await settle();
    expect(imp.writing).toEqual({ done: 0, total: 1 });
    expect(text('.imp-foot-state')).toBe('Skriver linje 1 av 1 …');
    expect(button('#imp-import').disabled).toBe(true);
    expect(button('#imp-discard').disabled).toBe(true);
    // a redraw in the middle of it (the stop data arrives, say) keeps them disabled
    refreshAll();
    expect(button('#imp-import').disabled).toBe(true);
    expect(button('#imp-discard').disabled).toBe(true);
    // a second click, even from a script, starts nothing
    button('#imp-import').disabled = false;
    button('#imp-import').click();
    await settle();
    expect(held.writes()).toBe(1);
    held.release();
    await settle();
    expect(await fs.list('data/routes')).toHaveLength(1);
    expect(imp.writing).toBeNull();
    expect(imp.batch).toBeNull();
  });

  it('asks before another tab is opened while writing, and goes on when the user agrees', async () => {
    await ready();
    const held = holdWrites();
    button('#imp-import').click();
    await settle();
    window.confirm = vi.fn(() => false);
    document.querySelector('.tab[data-page="lists"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(window.confirm).toHaveBeenCalledTimes(1);
    expect(currentPage()).toBe('import');
    window.confirm = vi.fn(() => true);
    document.querySelector('.tab[data-page="lists"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(currentPage()).toBe('lists');
    held.release();
    await settle();
    expect(await fs.list('data/routes')).toHaveLength(1);
  });

  it('warns before the page is closed while writing', async () => {
    await ready();
    const held = holdWrites();
    button('#imp-import').click();
    await settle();
    const e = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
    held.release();
    await settle();
  });

  it('marks a line that is already in the project amber', async () => {
    await ready();
    button('#imp-import').click();
    await settle();
    // the same dataset again: the line is in the project now
    const box = /** @type {HTMLInputElement} */ (all('.lv-row')[0].querySelector('.imp-tick'));
    box.checked = true;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    button('#imp-start').click();
    await settle();
    expect(text('#imp-batch .lv-c-status')).toContain('Klar');
    expect(text('#imp-batch .lv-c-status')).toContain('1 å se på');
    /** @type {HTMLElement} */ (q('#imp-batch .lv-row')).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await settle();
    expect(text('.imp-issues')).toContain('Linjen ligger allerede i prosjektet');
    expect(button('#imp-import').disabled).toBe(false);
  });
});

describe('review D: the import page and closing the project', () => {
  async function ready() {
    await startWithLine('discard');
    /** @type {HTMLElement} */ (q('[data-go="orgs"]')).click();
    await settle();
    await pickOrg(0, 'Eksempel fylkeskommune');
    await pickOrg(1, 'Eksempel Buss AS');
    /** @type {HTMLElement} */ (q('[data-go="list"]')).click();
    await settle();
  }
  /** Hold the writes of ERN files until released. */
  function holdWrites() {
    const real = fs.writeBytes.bind(fs);
    /** @type {() => void} */ let release = () => {};
    const gate = new Promise((r) => { release = /** @type {() => void} */ (r); });
    fs.writeBytes = async (/** @type {string} */ path, /** @type {Uint8Array} */ bytes) => {
      if (path.startsWith('data/routes/')) await gate;
      return real(path, bytes);
    };
    return { release };
  }

  it('18: the first page says that interchanges, booking rules and vehicles are not imported', () => {
    expect(text('.imp-pick')).toContain('Korrespondanser, bestillingsregler og kjøretøy importeres ikke. Legg dem til i Redigering etterpå.');
  });

  it('19: the calendar hints say that dates are not kept and that a day code can be worked out from them', async () => {
    await startWithLine('discard');
    /** @type {HTMLElement} */ (q('[data-go="settings"]')).click();
    await settle();
    expect(text('.imp-tf-hint, .imp-hint')).not.toContain('Ingen datoer brukes');
    // the wording of point 15 C (user 2026-12-25); it was 'Datasettets datoer beholdes ikke … én eller to datoer'
    expect(body().textContent).toContain('Datoene i datasettet tas ikke med. Alle turer importeres, men uten kalender: den legger du til etterpå. Turer som bare har datoer, får en dagkode ut fra ukedagene de oftest går. En tur som går én enkelt fredag, blir da en tur hver fredag. Slike turer får et varsel.');
  });

  it('25 (C-7): closing the project while Import writes is refused with a message; nothing lands in another project', async () => {
    await ready();
    const held = holdWrites();
    button('#imp-import').click();
    await settle();
    expect(imp.writing).not.toBeNull();
    await closeProject();
    expect(app.fs).toBe(fs); // still open
    expect(/** @type {HTMLElement} */ (document.getElementById('msg-text')).textContent).toContain('Importen skriver fortsatt');
    held.release();
    await settle();
    expect(await fs.list('data/routes')).toHaveLength(1);
    expect(imp.batch).toBeNull();
  });

  it('review 25: an export, which leaves the project open, is not refused with the “close the project” message while Import writes', async () => {
    await ready();
    const held = holdWrites();
    button('#imp-import').click();
    await settle();
    expect(imp.writing).not.toBeNull();
    /** @type {HTMLElement} */ (document.getElementById('msg-text')).textContent = '';
    expect(await beforeLeave('export')).toBe(true);
    expect(/** @type {HTMLElement} */ (document.getElementById('msg-text')).textContent).toBe('');
    held.release();
    await settle();
  });

  it('25 (C-7): the app state follows the writes only while the project is still the one that was open', async () => {
    await ready();
    const held = holdWrites();
    button('#imp-import').click();
    await settle();
    // something opens another project behind the import (the guard cannot stop a script)
    const other = createMemoryFs();
    await createProject(other, { name: 'Annet', codespace: 'ANN' });
    app.fs = other;
    app.routes = [];
    held.release();
    await settle();
    expect(app.routes).toEqual([]);
    expect(app.lineLinks.size).toBe(0);
    expect(imp.batch).toBeNull();
  });

  it('25 (C-8): a file that is still being read when the project is closed starts no import in the next project', async () => {
    const bytes = simpleZip();
    const file = new File([/** @type {Uint8Array<ArrayBuffer>} */ (bytes)], 'late.zip');
    /** @type {() => void} */ let release = () => {};
    const gate = new Promise((r) => { release = /** @type {() => void} */ (r); });
    Object.defineProperty(file, 'arrayBuffer', { value: async () => { await gate; return /** @type {ArrayBuffer} */ (bytes.buffer); } });
    const input = /** @type {HTMLInputElement} */ (q('#imp-file'));
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change'));
    await settle();
    expect(imp.stage).toBe('reading');
    // another project is opened (project A closed) before the file arrives
    const other = createMemoryFs();
    await createProject(other, { name: 'Annet', codespace: 'ANN' });
    app.fs = other;
    refreshAll();
    release();
    await settle();
    expect(imp.stage).toBe('pick');
    expect(imp.list).toBeNull();
    expect(imp.source).toBeNull();
  });

  it('25 (C-8): the same when the project changes while the zip’s lines are being listed', async () => {
    const { openDataset } = await import('../../src/ui/import-state.js');
    const other = createMemoryFs();
    await createProject(other, { name: 'Annet', codespace: 'ANN' });
    let n = 0;
    await openDataset(simpleZip(), 'x.zip', () => { if (!n++) app.fs = other; });
    expect(imp.stage).toBe('pick');
    expect(imp.list).toBeNull();
    expect(imp.fs).toBeNull();
  });

  it('24 (C-5): two files with one Line ID stop with a message that names it; nothing is started', async () => {
    const enc = new TextEncoder();
    const mk = (/** @type {string} */ id, /** @type {string[]} */ times) => lineXml({ line: { id: 'TST:Line:1', name: 'Alfa – Gamma', publicCode: '1', operator: 'TST:Operator:1', network: 'TST:Network:1' },
      routes: [{ id: 'TST:Route:1', direction: 'outbound' }],
      patterns: [{ id: 'TST:JourneyPattern:1', route: 'TST:Route:1', points: ['TST:ScheduledStopPoint:1', 'TST:ScheduledStopPoint:2', 'TST:ScheduledStopPoint:3'] }],
      trips: [{ id, pattern: 'TST:JourneyPattern:1', dayTypes: ['TST:DayType:wd'], times }] });
    const zip = buildZip([{ name: '_TST_shared_data.xml', data: enc.encode(SIMPLE_SHARED) },
      { name: 'TST_TST-Line-1_a.xml', data: enc.encode(mk('TST:ServiceJourney:a', ['07:00:00', '07:10:00', '07:20:00'])) },
      { name: 'TST_TST-Line-1_b.xml', data: enc.encode(mk('TST:ServiceJourney:b', ['17:00:00', '17:10:00', '17:20:00'])) }]);
    await pick(zip);
    for (let i = 0; i < 2; i++) { // the list is drawn again after each tick
      const box = /** @type {HTMLInputElement} */ (all('.lv-row')[i].querySelector('.imp-tick'));
      box.checked = true;
      box.dispatchEvent(new Event('change', { bubbles: true }));
    }
    expect(imp.ticked.size).toBe(2);
    button('#imp-start').click();
    await settle();
    expect(imp.batch).toBeNull();
    expect(imp.stage).toBe('choose');
    expect(text('.imp-notice')).toContain('TST:Line:1');
    expect(text('.imp-notice')).toContain('samme linje');
    // review: the message goes when the ticks change (it said something that is no longer true)
    const one = /** @type {HTMLInputElement} */ (all('.lv-row')[1].querySelector('.imp-tick'));
    one.checked = false;
    one.dispatchEvent(new Event('change', { bubbles: true }));
    expect(text('.imp-notice')).not.toContain('samme linje');
  });

  it('review 61: discarding while routes are left says so before it throws them away', async () => {
    await ready();
    const write = fs.writeBytes.bind(fs);
    fs.writeBytes = async (/** @type {string} */ path, /** @type {Uint8Array} */ bytes) => {
      if (path.startsWith('data/links/')) throw new Error('disk full');
      return write(path, bytes);
    };
    button('#imp-import').click();
    await settle();
    expect(imp.batch?.pendingLinks.size).toBe(1);
    const ask = vi.fn(() => false);
    window.confirm = ask;
    button('#imp-discard').click();
    expect(ask).toHaveBeenCalledTimes(1);
    expect(/** @type {any} */ (ask.mock.calls[0])[0]).toContain('Rutene til 1 linje');
    expect(imp.batch).not.toBeNull(); // the user said no
  });

  it('61 (C-20): when the routes cannot be written the line is kept as written, Import stays on for the routes, and the next try writes only them', async () => {
    await ready();
    const write = fs.writeBytes.bind(fs);
    let fail = true;
    const wrote = /** @type {string[]} */ ([]);
    fs.writeBytes = async (/** @type {string} */ path, /** @type {Uint8Array} */ bytes) => {
      wrote.push(path);
      if (fail && path.startsWith('data/links/')) { fail = false; throw new Error('disk full'); }
      return write(path, bytes);
    };
    button('#imp-import').click();
    await settle();
    expect(/** @type {HTMLElement} */ (document.getElementById('msg-text')).textContent).toContain('disk full');
    expect(await fs.list('data/routes')).toHaveLength(1);
    expect(await fs.list('data/links')).toHaveLength(0);
    expect(imp.batch).not.toBeNull();
    expect(button('#imp-import').disabled).toBe(false);
    expect(text('.imp-foot-state')).toBe('Rutene til 1 linje er ikke skrevet ennå. Importer skriver dem.');
    const before = wrote.length;
    button('#imp-import').click();
    await settle();
    // the retry writes the routes only: not the calendars or the organisations again
    expect(wrote.slice(before).every((p) => p.startsWith('data/links/'))).toBe(true);
    expect(wrote.length).toBeGreaterThan(before);
    expect(await fs.list('data/routes')).toHaveLength(1); // the line is not written again
    expect(await fs.list('data/links')).toHaveLength(1);
    expect(app.lineLinks.size).toBe(1);
    expect(app.routes.filter((r) => r.text.includes('Alfa – Gamma'))).toHaveLength(1);
    expect(imp.batch).toBeNull();
    expect(text('.imp-notice')).toContain('1 linje');
  });
});
