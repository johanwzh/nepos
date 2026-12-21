// @vitest-environment jsdom
// The External datasets section of the Export page (backlog 163, Task 7).
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadAppMarkup, flush } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell, setPage } from '../../src/ui/shell.js';
import { initNavigator } from '../../src/ui/navigator.js';
import { initProjectUi, openFs } from '../../src/ui/project-ui.js';
import { initExportPage } from '../../src/ui/export-page.js';
import { setQuayLookup } from '../../src/ui/quays.js';
import { createMemoryFs, readText } from '../../src/project/fs.js';
import { createProject } from '../../src/project/create.js';
import { writeRoute } from '../../src/project/routes.js';
import { writeOrgs } from '../../src/project/orgs-store.js';
import { writeCalendars } from '../../src/project/calendars-store.js';
import { projectCopy, registerCompanies } from '../fixtures/orgs.js';
import { nplanZip } from '../fixtures/external/nplan.js';

const line = [
  '#LEV;Test;TST', '#RUT;-1;50;A - B;;1;', '#SEK;NOG:Authority:aaaaaaaaaa1;Eksempel fylkeskommune;1;0;0;0', '#SEK;NOG:Operator:bbbbbbbbbb2;Eksempel Buss AS;0;1;0;0', '#CUR;neposcoin;1', '#DST;1;B;', '#TRA;Tur',
  '#PER;;;;;;', '#KAL;cal-vinter', '#TAB;0;;;;', '#TUR;0;D;0;0;0;0',
  '#TRL;0;NSR:Quay:7203;A;34;0;-1;-1;34;-1', '#TRC;0;0700;0;0;0;0;0', '#TRL;1;NSR:Quay:11972;B;34;0;-1;-1;34;-1', '#TRC;0;0710;0;0;0;0;0', '#DSK;0;0;;1',
].join('\r\n') + '\r\n';
const settle = async () => { for (let i = 0; i < 10; i++) await flush(); };
/** @type {any} */
let fs;

beforeEach(async () => {
  loadAppMarkup();
  initShell();
  setPage('edit');
  initNavigator();
  await initProjectUi({ restoreLast: false });
  initExportPage();
  window.confirm = vi.fn(() => true);
  setQuayLookup(async (/** @type {string[]} */ ids) => new Map(ids.map((id) => [id, { quayId: id, publicCode: 'A', stopPlaceId: 'NSR:StopPlace:1', stopPlaceName: 'X', mode: 'bus', lat: 0, lon: 0 }])));
});

/** @param {Record<string, Uint8Array | string>} [files] */
async function open(files = {}) {
  fs = createMemoryFs();
  await createProject(fs, { name: 'Test', codespace: 'TST' });
  for (const [p, b] of Object.entries(files)) await fs.writeBytes(p, typeof b === 'string' ? new TextEncoder().encode(b) : b);
  await openFs(fs);
  /** @type {any} */ (document.getElementById('check-dlg')).close();
  await settle();
  setPage('export');
  await settle();
}

describe('External datasets on the Export page', () => {
  it('with no dataset shows the title, the help and Add dataset, nothing else', async () => {
    await open();
    const box = /** @type {HTMLElement} */ (document.getElementById('ext-datasets'));
    expect(box.hidden).toBe(false);
    expect(document.getElementById('ext-list')?.children.length).toBe(0);
    expect(box.textContent).toContain('Eksterne datasett');
    expect(box.textContent).toContain('Legg til datasett…');
  });

  it('lists a dataset of the project with its status, version, period and lines', async () => {
    await open({ 'data/external/nplan.zip': nplanZip() });
    const row = /** @type {HTMLElement} */ (document.querySelector('.ext-row'));
    expect(row.textContent).toContain('nplan.zip');
    expect(row.textContent).toContain('Klart, med merknader'); // 1.15: upgraded
    expect(row.textContent).toContain('NeTEx 1.15 → 1.16');
    expect(row.textContent).toContain('02.11.2026 – 15.11.2026');
    expect(row.textContent).toContain('1 linje');
    expect(row.textContent).toContain('Sentrum - Flyplassen');
  });

  it('the switch is saved at once in data/external-datasets.json', async () => {
    await open({ 'data/external/nplan.zip': nplanZip() });
    const sw = /** @type {HTMLElement} */ (document.querySelector('[data-ext-switch]'));
    expect(sw.getAttribute('aria-checked')).toBe('true');
    sw.click();
    await settle();
    expect(JSON.parse(/** @type {string} */ (await readText(fs, 'data/external-datasets.json')))).toEqual({ datasets: { 'nplan.zip': { exported: false } } });
    expect(document.querySelector('[data-ext-switch]')?.getAttribute('aria-checked')).toBe('false');
    expect(document.querySelector('.ext-row')?.textContent).toContain('Eksporteres ikke');
  });

  it('Remove asks, then moves the zip to the backups', async () => {
    await open({ 'data/external/nplan.zip': nplanZip() });
    /** @type {HTMLElement} */ (document.querySelector('[data-ext-remove]')).click();
    await settle();
    expect(await fs.readBytes('data/external/nplan.zip')).toBeNull();
    expect((await fs.list('data/backups/external')).length).toBe(1);
    expect(document.querySelector('.ext-row')).toBeNull();
  });

  /** Open a project with one line of its own (the export page's test line) and the given extra files. @param {Record<string, Uint8Array | string>} files */
  async function openWithLine(files) {
    fs = createMemoryFs();
    await createProject(fs, { name: 'Test', codespace: 'TST' });
    await writeOrgs(fs, projectCopy().map((c, n) => ({ ...c, authority: c.authority && { ...c.authority, alias: `TST:Authority:${n + 1}` }, operator: c.operator && { ...c.operator, alias: `TST:Operator:${n + 1}` } })));
    await writeCalendars(fs, [{ id: 'cal-vinter', name: 'Vinter', ranges: [['20261102', '20261115']] }]);
    await writeRoute(fs, '50', line);
    for (const [p, b] of Object.entries(files)) await fs.writeBytes(p, typeof b === 'string' ? new TextEncoder().encode(b) : b);
    await openFs(fs);
    app.orgRegister = { companies: registerCompanies(), fetchedAt: '2026-10-14T12:00:00Z' };
    /** @type {any} */ (document.getElementById('check-dlg')).close();
    await settle();
    app.settings.exportAsZip = false;
    setPage('export');
    await settle();
  }
  const exportedFiles = async () => {
    const dirs = await fs.list('exports');
    return dirs.length ? (await fs.list(`exports/${dirs[0].name}`)).map((/** @type {any} */ f) => f.name) : [];
  };

  it("exports with the dataset: its line file is in the delivery, its shared data in Nepos's shared file", async () => {
    await openWithLine({ 'data/external/nplan.zip': nplanZip({ authorityId: 'TST:Authority:77', operatorId: 'TST:Operator:77' }) });
    document.getElementById('btn-netex')?.click();
    await settle();
    const names = await exportedFiles();
    expect(names).toContain('TST_TST-Line-7_7_Ekstern.xml');
    expect(names).toContain('TST-Line-50.xml');
    expect(names.some((/** @type {string} */ n) => n.includes('flexible_shared'))).toBe(false);
    const dir = (await fs.list('exports'))[0].name;
    expect(await readText(fs, `exports/${dir}/_TST-shared.xml`)).toContain('TST:Network:1');
    expect(document.getElementById('val-results')?.textContent).toContain('nplan.zip'); // its note shows the dataset
  });

  it('a dataset switched to Not exported is left out and not even read', async () => {
    await openWithLine({ 'data/external/nplan.zip': nplanZip(), 'data/external-datasets.json': '{"datasets":{"nplan.zip":{"exported":false}}}' });
    const read = vi.spyOn(fs, 'readBytes');
    document.getElementById('btn-netex')?.click();
    await settle();
    expect((await exportedFiles()).sort()).toEqual(['TST-Line-50.xml', '_TST-shared.xml']);
    expect(read.mock.calls.some(([p]) => String(p).endsWith('nplan.zip'))).toBe(false);
  });

  it('a dataset that is not NeTEx blocks the export and says why', async () => {
    await openWithLine({ 'data/external/bad.zip': new TextEncoder().encode('not a zip') });
    document.getElementById('btn-netex')?.click();
    await settle();
    expect(await exportedFiles()).toEqual([]);
    expect(document.getElementById('val-results')?.textContent).toContain('bad.zip');
    expect(document.getElementById('export-status')?.textContent).toContain('feilene');
  });
});
