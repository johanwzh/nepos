// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadAppMarkup, flush } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell, setPage } from '../../src/ui/shell.js';
import { initNavigator } from '../../src/ui/navigator.js';
import { initProjectUi, openFs } from '../../src/ui/project-ui.js';
import { initGrid } from '../../src/ui/grid.js';
import { initFootnoteEditor } from '../../src/ui/footnote-editor.js';
import { initRouteEditor, selectRoute } from '../../src/ui/route-editor.js';
import { initExportPage } from '../../src/ui/export-page.js';
import { setQuayLookup } from '../../src/ui/quays.js';
import { createMemoryFs, readText } from '../../src/project/fs.js';
import { createProject } from '../../src/project/create.js';
import { writeRoute } from '../../src/project/routes.js';
import { writeOrgs } from '../../src/project/orgs-store.js';
import { writeCalendars } from '../../src/project/calendars-store.js';
import { projectCopy, registerCompanies } from '../fixtures/orgs.js';
import { routeAllLegs } from '../fixtures/links.js';

/** @param {string} secondStopId */
const route = (secondStopId) => [
  '#LEV;Test;TST', '#RUT;-1;50;Jernbanetorget - Oslo bussterminal;;1;',
  '#SEK;NOG:Authority:aaaaaaaaaa1;Eksempel fylkeskommune;1;0;0;0', '#SEK;NOG:Operator:bbbbbbbbbb2;Eksempel Buss AS;0;1;0;0', '#CUR;neposcoin;1', '#DST;1;Oslo;', '#TRA;Tur',
  '#PER;;;;;;', '#KAL;cal-vinter', '#TAB;0;;;;', '#TUR;0;DX67;0;0;0;0',
  '#TRL;0;NSR:Quay:7203;Jernbanetorget;34;0;-1;-1;34;-1', '#TRC;0;0700;0;0;0;0;0',
  `#TRL;1;${secondStopId};Oslo bussterminal;34;0;-1;-1;34;-1`, '#TRC;0;0710;0;0;0;0;0', '#DSK;0;0;;1',
].join('\r\n') + '\r\n';

const bus = (/** @type {string} */ id) => ({ quayId: id, publicCode: 'A', stopPlaceId: 'NSR:StopPlace:1', stopPlaceName: 'X', mode: 'bus', lat: 0, lon: 0 });
let lookups = 0;
const lookup = async (/** @type {string[]} */ ids) => { lookups++; return new Map(ids.map((id) => [id, bus(id)])); };
const press = (/** @type {string} */ key) => document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
const settle = async () => { for (let i = 0; i < 8; i++) await flush(); };
const click = async (/** @type {string} */ id) => { document.getElementById(id).click(); await settle(); };

/** @type {any} */
let fs;
let wired = false;

/** @param {string} text */
async function openProjectWith(text) {
  setQuayLookup(lookup);
  fs = createMemoryFs();
  await createProject(fs, { name: 'Test', codespace: 'TST' });
  await writeOrgs(fs, projectCopy().map((c, n) => ({ ...c, authority: c.authority && { ...c.authority, alias: `TST:Authority:${n + 1}` }, operator: c.operator && { ...c.operator, alias: `TST:Operator:${n + 1}` } })));
  await writeCalendars(fs, [{ id: 'cal-vinter', name: 'Vinter', ranges: [['20260101', '20260630']] }]);
  await writeRoute(fs, '50', text);
  await openFs(fs);
  app.orgRegister = { companies: registerCompanies(), fetchedAt: '2026-10-14T12:00:00Z' };
  /** @type {any} */ (document.getElementById('check-dlg')).close();
  await settle();
}

beforeEach(async () => {
  loadAppMarkup();
  initShell();
  setPage('edit'); // the view is module state: start every test on the edit page
  initNavigator();
  await initProjectUi({ restoreLast: false });
  initGrid();
  if (!wired) { initFootnoteEditor(); wired = true; }
  initRouteEditor();
  initExportPage();
  window.confirm = vi.fn(() => true);
  window.prompt = vi.fn(() => null);
  lookups = 0;
});

describe('export page', () => {
  it('shows the live check as soon as the page opens, with no validate button', async () => {
    await openProjectWith(route('NSR:Quay:11972'));
    setPage('export');
    await settle();
    expect(document.getElementById('btn-validate')).toBeNull();
    // Routing is on (2.6): a leg not routed yet is a warning, never an error; routing happens on the line, not here
    expect(document.getElementById('val-results').textContent).toContain('ikke rutet — åpne Ruting på linjen');
    expect(document.getElementById('btn-route-links')).toBeNull();
  });

  it('does not run the project check while another page is shown (review I5)', async () => {
    await openProjectWith(route('NSR:Quay:11972'));
    expect(document.getElementById('val-results').textContent).toBe('');
  });

  it('looks the Quays up again when the page opens', async () => {
    await openProjectWith(route('NSR:Quay:11972'));
    const before = lookups;
    setPage('export');
    await settle();
    expect(lookups).toBe(before + 1);
    setPage('edit');
  });

  it('shows unsaved changes in the live check', async () => {
    await openProjectWith(route('NSR:Quay:11972'));
    await selectRoute('50');
    app.routeState.periods[0].calendarIds = [];
    setPage('export');
    await settle();
    expect(document.getElementById('val-results').textContent).toContain('kalender');
    setPage('edit');
  });

  it('lists the errors and refuses to export', async () => {
    await openProjectWith(route('104')); // an old numeric stop ID
    await click('btn-netex');
    expect(document.getElementById('val-results').textContent).toContain('Oslo bussterminal (104)');
    expect(document.getElementById('export-status').textContent).toContain('feilene');
    expect(await fs.list('exports')).toEqual([]);
  });

  it('leaves a line that is not exported out, also when it has errors', async () => {
    await openProjectWith(route('NSR:Quay:11972'));
    await writeRoute(fs, '51', route('104').replace('#RUT;-1;50;', '#RUT;-1;51;').replace('#CUR;', '#EKS;0\r\n#CUR;'));
    /** @type {HTMLInputElement} */ (document.getElementById('chk-zip')).checked = false;
    document.getElementById('chk-zip')?.dispatchEvent(new Event('change'));
    await click('btn-netex');
    expect(document.getElementById('export-status').textContent).not.toContain('feilene');
    const [dir] = await fs.list('exports');
    expect(await fs.list(`exports/${dir.name}`)).toHaveLength(2); // shared + line 50 only
  });

  it('leaves out a damaged line that is not exported (user 2026-10-18)', async () => {
    await openProjectWith(route('NSR:Quay:11972'));
    // #KOS is not a record Nepos knows: the line is damaged, and set to "Eksporteres: nei"
    await writeRoute(fs, '51', route('NSR:Quay:11972').replace('#RUT;-1;50;', '#RUT;-1;51;').replace('#CUR;', '#EKS;0\r\n#KOS;4;x;0\r\n#CUR;'));
    /** @type {HTMLInputElement} */ (document.getElementById('chk-zip')).checked = false;
    document.getElementById('chk-zip')?.dispatchEvent(new Event('change'));
    await click('btn-netex');
    expect(document.getElementById('export-status').textContent).not.toContain('feilene');
    const [dir] = await fs.list('exports');
    expect(await fs.list(`exports/${dir.name}`)).toHaveLength(2); // shared + line 50 only
  });

  it('writes a ZIP into the project folder', async () => {
    await openProjectWith(route('NSR:Quay:11972'));
    await click('btn-netex');
    const [dir] = await fs.list('exports');
    expect((await fs.list(`exports/${dir.name}`)).map((/** @type {any} */ e) => e.name)).toEqual([`TST_${dir.name}.zip`]);
    expect(document.getElementById('export-status').textContent).toContain(`exports\\${dir.name}\\TST_${dir.name}.zip`);
  });

  it('writes loose files when ZIP is switched off, and remembers the choice', async () => {
    await openProjectWith(route('NSR:Quay:11972'));
    const zip = /** @type {HTMLInputElement} */ (document.getElementById('chk-zip'));
    expect(zip.checked).toBe(true);
    zip.checked = false;
    zip.dispatchEvent(new Event('change'));
    await settle();
    expect(JSON.parse(await readText(fs, 'private/settings.json')).exportAsZip).toBe(false);
    await click('btn-netex');
    const [dir] = await fs.list('exports');
    expect((await fs.list(`exports/${dir.name}`)).map((/** @type {any} */ e) => e.name)).toEqual(['TST-Line-50.xml', '_TST-shared.xml']);
  });

  it('networks that no line uses (data/networks.json) are kept in the project and not in the export (review 17)', async () => {
    const exportXml = async () => {
      const zip = /** @type {HTMLInputElement} */ (document.getElementById('chk-zip'));
      if (zip.checked) { zip.checked = false; zip.dispatchEvent(new Event('change')); await settle(); }
      await click('btn-netex');
      const dirs = (await fs.list('exports')).map((/** @type {any} */ e) => e.name).sort();
      const dir = dirs[dirs.length - 1];
      return Object.fromEntries(await Promise.all((await fs.list(`exports/${dir}`)).map(async (/** @type {any} */ e) => [e.name, await readText(fs, `exports/${dir}/${e.name}`)])));
    };
    await openProjectWith(route('NSR:Quay:11972'));
    const without = await exportXml();
    await fs.writeBytes('data/networks.json', new TextEncoder().encode(JSON.stringify([{ id: 'n9', name: 'Ubrukt nettverk', code: 'U9', authorityId: 'NOG:Authority:aaaaaaaaaa1', colour: '' }])));
    await openFs(fs); /** @type {any} */ (document.getElementById('check-dlg'))?.close(); await settle(); setPage('export'); await settle();
    expect([...app.networks.keys()]).toEqual(['n9']);
    await new Promise((r) => setTimeout(r, 1100)); // the export folder is named by the second
    const withFile = await exportXml();
    expect(Object.keys(withFile)).toEqual(Object.keys(without));
    for (const name of Object.keys(without)) expect(withFile[name].replace(/created="[^"]*"/g, '')).toBe(without[name].replace(/created="[^"]*"/g, ''));
    expect(Object.values(withFile).join('')).not.toContain('Ubrukt nettverk');
  });

  it('a routed line checks clean and its links go into the export as ServiceLinks (2.6)', async () => {
    await openProjectWith(route('NSR:Quay:11972'));
    routeAllLegs('50');
    setPage('export');
    await settle();
    expect(document.getElementById('val-results').textContent).toContain('Ingen problemer funnet');
    const zip = /** @type {HTMLInputElement} */ (document.getElementById('chk-zip'));
    zip.checked = false;
    zip.dispatchEvent(new Event('change'));
    await settle();
    await click('btn-netex');
    const [dir] = await fs.list('exports');
    expect(await readText(fs, `exports/${dir.name}/_TST-shared.xml`)).toContain('<serviceLinks>');
    expect(await readText(fs, `exports/${dir.name}/TST-Line-50.xml`)).toContain('<linksInSequence>');
  });

  it('asks to save unsaved changes first, and Cancel stops the export', async () => {
    await openProjectWith(route('NSR:Quay:11972'));
    await selectRoute('50');
    for (const k of '0705') press(k);
    press('Enter');
    window.confirm = vi.fn(() => false);
    await click('btn-netex');
    expect(window.confirm).toHaveBeenCalled();
    expect(app.dirty).toBe(true);
    expect(await fs.list('exports')).toEqual([]);
  });

  it('saves the open route before exporting when the user agrees', async () => {
    await openProjectWith(route('NSR:Quay:11972'));
    await selectRoute('50');
    for (const k of '0705') press(k);
    press('Enter');
    window.confirm = vi.fn(() => true);
    await click('btn-netex');
    expect(app.dirty).toBe(false);
    expect(await readText(fs, 'data/routes/50.txt')).toContain('#TRC;0;0705;');
    expect((await fs.list('exports')).length).toBe(1);
  });

  it('runs only one export at a time', async () => {
    await openProjectWith(route('NSR:Quay:11972'));
    const write = fs.writeBytes;
    /** @type {string[]} */
    const written = [];
    fs.writeBytes = async (/** @type {string} */ path, /** @type {Uint8Array} */ bytes) => { if (path.startsWith('exports/')) written.push(path); return write(path, bytes); };
    document.getElementById('btn-netex').click();
    document.getElementById('btn-netex').click();
    await settle();
    expect(written).toHaveLength(1);
  });

  it('checks the route files as they are on disk now', async () => {
    await openProjectWith(route('NSR:Quay:11972'));
    await writeRoute(fs, '50', route('104')); // changed outside Nepos after the project was opened
    await click('btn-netex');
    const text = document.getElementById('val-results').textContent;
    expect(text).toContain('Oslo bussterminal (104)');
    expect(text).toContain('endret utenfor Nepos');
  });

  it('a line file that appeared in the folder meanwhile is in the Editor list too (user 2026-12-24)', async () => {
    const { lineRowsInOrder } = await import('../../src/ui/project-items.js');
    const { initListsPage } = await import('../../src/ui/lists-page.js');
    const { refreshAll } = await import('../../src/ui/shell.js');
    await openProjectWith(route('NSR:Quay:11972'));
    initListsPage(); setPage('lists'); refreshAll(); await settle(); setPage('edit'); // the list's last view holds line 50 only
    await writeRoute(fs, '51', route('104').replace('#RUT;-1;50;', '#RUT;-1;51;')); // a file put in the folder from outside
    await click('btn-netex');
    expect(app.routes.map((r) => r.code).sort()).toEqual(['50', '51']);
    expect(lineRowsInOrder().map((r) => r.code)).toContain('51');
  });

  it('two line files with the same IDs: the message names both files, when each was saved, and the one that is probably the copy (point 14)', async () => {
    const withIds = (/** @type {string} */ t) => t.replace('#TUR;0;DX67;0;0;0;0', '#TUR;0;DX67;0;0;0;0\r\n#UID;5f0c2e1a-1111-4aaa-8bbb-000000000001');
    await openProjectWith(withIds(route('NSR:Quay:11972')));
    const own = '3f2a8c4e-1b2d-4c3e-9f10-aabbccddeeff';
    await writeRoute(fs, own, withIds(route('NSR:Quay:11972')).replace('#RUT;-1;50;', '#RUT;-1;' + own + ';'));
    await click('btn-netex');
    const text = document.getElementById('val-results').textContent;
    expect(text).toContain('ligger i to filer med samme ID-er');
    expect(text).toContain(own + '.txt (sist lagret ');
    expect(text).toMatch(/50\.txt \(sist lagret \d\d\.\d\d\.\d{4} \d\d:\d\d, trolig en kopi\)/);
  });

  it('says so when the project folder cannot be read', async () => {
    await openProjectWith(route('NSR:Quay:11972'));
    fs.list = async () => { throw new Error('folder gone'); };
    await click('btn-netex');
    expect(document.getElementById('msg-text').textContent).toContain('folder gone');
  });

  it('stops when another project is opened during the check', async () => {
    await openProjectWith(route('NSR:Quay:11972'));
    const first = fs;
    let release = () => {};
    setQuayLookup((ids) => new Promise((resolve) => { release = () => resolve(new Map(ids.map((id) => [id, bus(id)]))); }));
    document.getElementById('btn-netex').click();
    await settle();
    await openProjectWith(route('NSR:Quay:11972')); // a different project folder
    release();
    await settle();
    expect(await first.list('exports')).toEqual([]);
    expect(await fs.list('exports')).toEqual([]);
  });

  it('stores the organisation export mode in the project file', async () => {
    const nog = /** @type {HTMLInputElement} */ (document.getElementById('org-mode-nog'));
    expect(/** @type {HTMLInputElement} */ (document.getElementById('org-mode-codespace')).checked).toBe(true);
    nog.checked = true;
    nog.dispatchEvent(new Event('change'));
    await flush();
    expect(JSON.parse(await readText(fs, 'data/nepos-project.json')).orgExportMode).toBe('nog');
    expect(app.meta.orgExportMode).toBe('nog');
  });
});

describe('finding the export (user 2026-10-19)', () => {
  it('says where the export is, starting from the project folder, with no copy button', async () => {
    await openProjectWith(route('NSR:Quay:11972'));
    await click('btn-netex');
    const [dir] = await fs.list('exports');
    expect(document.getElementById('export-copy-path')).toBeNull();
    expect(document.getElementById('export-status')?.textContent).toContain(`\\exports\\${dir.name}\\TST_${dir.name}.zip`);
  });
});

describe('the problems, grouped (user 2026-10-21)', () => {
  it('shows one row per kind per line, with a count, that opens to the single problems', async () => {
    // Three trips, none with a destination: three "no destination" errors on line 50
    const text = route('NSR:Quay:11972').replace('#TUR;0;DX67;0;0;0;0', '#TUR;0;DX67;0;0;0;0\r\n#TUR;1;DX67;0;0;0;0\r\n#TUR;2;DX67;0;0;0;0')
      .replace('#TRC;0;0700;0;0;0;0;0', '#TRC;0;0700;0;0;0;0;0\r\n#TRC;1;0800;0;0;0;0;0\r\n#TRC;2;0900;0;0;0;0;0')
      .replace('#TRC;0;0710;0;0;0;0;0', '#TRC;0;0710;0;0;0;0;0\r\n#TRC;1;0810;0;0;0;0;0\r\n#TRC;2;0910;0;0;0;0;0')
      .replace('#DSK;0;0;;1\r\n', '');
    await openProjectWith(text);
    setPage('export');
    await settle();
    const results = /** @type {HTMLElement} */ (document.getElementById('val-results'));
    const groups = [...results.querySelectorAll('details.n2-group')];
    expect(groups).toHaveLength(1);
    expect(groups[0].querySelector('summary')?.textContent).toContain('×3');
    expect(groups[0].querySelectorAll(':scope > div.n2-issue')).toHaveLength(3);
  });
});

describe('the export is remembered (user 2026-10-21)', () => {
  it('a finished export records each exported line in data/exports.json', async () => {
    await openProjectWith(route('NSR:Quay:11972'));
    await click('btn-netex');
    const records = JSON.parse(/** @type {string} */ (await readText(fs, 'data/exports.json'))).lines;
    expect(Object.keys(records)).toEqual(['50']);
    expect(records['50'].hash).toMatch(/^[0-9a-f]{8}$/);
    expect(records['50'].v).toBe(2); // the fingerprint covers what the export reads, not the text alone (review 37)
    expect(app.exports['50']).toEqual(records['50']);
  });

  it('a refused export records nothing', async () => {
    await openProjectWith(route('104'));
    await click('btn-netex');
    expect(await readText(fs, 'data/exports.json')).toBeNull();
  });
});

describe('Include fares', () => {
  const withProduct = async () => {
    await openProjectWith(route('NSR:Quay:11972').replace('#TRA;Tur', '#TRA;Tur\r\n#UID;5f0c2e1a-1111-4aaa-8bbb-000000000001\r\n#TAK;p1'));
    app.fares = { categories: [{ id: 'adult', name: 'Voksen', userType: 'adult', minAge: null, maxAge: null }],
      products: [{ id: 'p1', name: 'Enkel', calendarIds: [], basis: 'pointToPoint', coverage: 'single', minutes: null, purchase: 'either', currency: 'NOK',
        baseCategoryId: 'adult', discounts: [], prices: { 'NSR:Quay:7203>NSR:Quay:11972': 40 }, mirror: {}, confirmed: {} }] };
    const zip = /** @type {HTMLInputElement} */ (document.getElementById('chk-zip'));
    zip.checked = false;
    zip.dispatchEvent(new Event('change'));
    await settle();
  };
  const names = async () => {  const [dir] = await fs.list('exports'); return (await fs.list(`exports/${dir.name}`)).map((/** @type {any} */ e) => e.name); };

  it('is saved, and with it on _fares.xml is written', async () => {
    await withProduct();
    const box = /** @type {HTMLInputElement} */ (document.getElementById('chk-fares'));
    expect(box.checked).toBe(false);
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    await settle();
    expect(JSON.parse(await readText(fs, 'private/settings.json')).exportFares).toBe(true);
    await click('btn-netex');
    expect(await names()).toContain('_fares.xml');
  });

  it('with it off no fares file is written', async () => {
    await withProduct();
    await click('btn-netex');
    expect(await names()).not.toContain('_fares.xml');
  });
});
