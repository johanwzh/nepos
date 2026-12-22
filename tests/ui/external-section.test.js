// @vitest-environment jsdom
// External datasets (backlog 163): added and managed under Project settings → Ta med eksterne datasett, confirmed and merged on the Export page.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadAppMarkup, flush } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell, setPage, openProjectSettings } from '../../src/ui/shell.js';
import { initNavigator } from '../../src/ui/navigator.js';
import { initProjectUi, openFs } from '../../src/ui/project-ui.js';
import { initExportPage } from '../../src/ui/export-page.js';
import { refreshExternal } from '../../src/ui/external-section.js';
import { setQuayLookup } from '../../src/ui/quays.js';
import { createMemoryFs, readText } from '../../src/project/fs.js';
import { createProject } from '../../src/project/create.js';
import { writeRoute } from '../../src/project/routes.js';
import { writeOrgs } from '../../src/project/orgs-store.js';
import { writeCalendars } from '../../src/project/calendars-store.js';
import { buildZip } from '../../src/core/zip.js';
import { projectCopy, registerCompanies } from '../fixtures/orgs.js';
import { nplanZip, nplanDataset } from '../fixtures/external/nplan.js';

const line = [
  '#LEV;Test;TST', '#RUT;-1;50;A - B;;1;', '#SEK;NOG:Authority:aaaaaaaaaa1;Eksempel fylkeskommune;1;0;0;0', '#SEK;NOG:Operator:bbbbbbbbbb2;Eksempel Buss AS;0;1;0;0', '#CUR;neposcoin;1', '#DST;1;B;', '#TRA;Tur',
  '#PER;;;;;;', '#KAL;cal-vinter', '#TAB;0;;;;', '#TUR;0;D;0;0;0;0',
  '#TRL;0;NSR:Quay:7203;A;34;0;-1;-1;34;-1', '#TRC;0;0700;0;0;0;0;0', '#TRL;1;NSR:Quay:11972;B;34;0;-1;-1;34;-1', '#TRC;0;0710;0;0;0;0;0', '#DSK;0;0;;1',
].join('\r\n') + '\r\n';
// the check of the datasets lets the browser draw first (a frame), so wait for it to finish
const settle = async () => {
  for (let i = 0; i < 12; i++) await flush();
  for (let i = 0; i < 60 && app.externalCheck?.state === 'checking'; i++) await new Promise((r) => setTimeout(r, 5));
  for (let i = 0; i < 3; i++) await flush();
};
const enc = (/** @type {string} */ s) => new TextEncoder().encode(s);
/** @type {any} */
let fs;
const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));
const text = (/** @type {Element | null | undefined} */ e) => (e?.textContent ?? '').replace(/\s+/g, ' ').trim();

/** Nepos's export ids for the two companies the test project uses (their aliases, in codespace mode). */
const AUTH = 'TST:Authority:1';
const OPER = 'TST:Operator:2';
/**
 * A dataset whose Authority and Operator are the project's two companies, with the records given.
 * @param {{ authority?: string, operator?: string, extra?: any }} [o]
 */
function orgZip(o = {}) {
  const d = nplanDataset({ authorityId: AUTH, operatorId: OPER, ...o.extra });
  d.files[0].text = d.files[0].text
    .replace(/<Authority [\s\S]*?<\/Authority>/, `<Authority version="1" id="${AUTH}">${o.authority ?? '<PrivateCode>100</PrivateCode><Name>Eksempel fylkeskommune</Name><OrganisationType>authority</OrganisationType>'}</Authority>`)
    .replace(/<Operator [\s\S]*?<\/Operator>/, `<Operator version="1" id="${OPER}">${o.operator ?? '<Name>Eksempel Buss AS</Name><OrganisationType>operator</OrganisationType>'}</Operator>`);
  return buildZip(d.files.map((f) => ({ name: f.name, data: enc(f.text) })));
}
const CLASH = '<Name>Eksempel fylkeskommune</Name><LegalName>Fylkeskommunen</LegalName><OrganisationType>authority</OrganisationType>';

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

/** @param {Record<string, Uint8Array | string>} [files] @param {{ line?: string }} [o] */
async function open(files = {}, o = {}) {
  fs = createMemoryFs();
  await createProject(fs, { name: 'Test', codespace: 'TST' });
  if (o.line) {
    await writeOrgs(fs, projectCopy().map((c, n) => ({ ...c, authority: c.authority && { ...c.authority, alias: `TST:Authority:${n + 1}` }, operator: c.operator && { ...c.operator, alias: `TST:Operator:${n + 1}` } })));
    await writeCalendars(fs, [{ id: 'cal-vinter', name: 'Vinter', ranges: [['20261102', '20261115']] }]);
    await writeRoute(fs, '50', o.line);
  }
  for (const [p, b] of Object.entries(files)) await fs.writeBytes(p, typeof b === 'string' ? enc(b) : b);
  await openFs(fs);
  if (o.line) app.orgRegister = { companies: registerCompanies(), fetchedAt: '2026-10-14T12:00:00Z' };
  /** @type {any} */ (document.getElementById('check-dlg')).close();
  await settle();
  app.settings.exportAsZip = false;
  setPage('export');
  await settle();
}
/** A project with a line of its own, and the extra files. @param {Record<string, Uint8Array | string>} files @param {string} [ern] */
const openWithLine = (files, ern = line) => open(files, { line: ern });
const exportedFiles = async () => {
  const dirs = await fs.list('exports');
  return dirs.length ? (await fs.list(`exports/${dirs[0].name}`)).map((/** @type {any} */ f) => f.name) : [];
};
const sharedExport = async () => { const dir = (await fs.list('exports'))[0].name; return /** @type {string} */ (await readText(fs, `exports/${dir}/_TST-shared.xml`)); };
const stored = async () => JSON.parse(/** @type {string} */ (await readText(fs, 'data/external-datasets.json')));
const rowsOf = (/** @type {Element} */ box) => [...box.querySelectorAll('tr')].map((tr) => [...tr.children].map((c) => text(c)));
const roleAuth = 'Autoritet', roleOper = 'Operatør';

/** Project settings with the group opened. */
async function openGroup() {
  openProjectSettings();
  await settle();
  const g = /** @type {HTMLDetailsElement} */ ($('settings-external'));
  g.open = true;
  return g;
}

describe('with no dataset', () => {
  it('the Export page has nothing about datasets', async () => {
    await open();
    expect($('ext-datasets').hidden).toBe(true);
    expect(text($('page-export').querySelector('.exp-section:not([hidden])'))).not.toContain('Eksterne datasett');
    expect($('page-export').querySelector('#ext-file, [data-ext-switch], [data-ext-remove]')).toBeNull();
  });

  it('Project settings has the group, closed, with the help and Add dataset…', async () => {
    await open();
    openProjectSettings();
    await settle();
    const g = /** @type {HTMLDetailsElement} */ ($('settings-external'));
    expect(g.hidden).toBe(false);
    expect(g.open).toBe(false);
    expect(g.tagName).toBe('DETAILS');
    expect(text(g.querySelector('summary'))).toBe('Ta med eksterne datasett');
    expect(text(g)).toContain('Datasettet må ha samme codespace som prosjektet (TST).');
    expect(text(g)).toContain('Endringer her lagres med en gang.');
    expect(text(g)).toContain('Legg til datasett…');
    // the last group of the dialog
    expect($('settings-entur').compareDocumentPosition(g) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(g.nextElementSibling?.classList.contains('pop-actions')).toBe(true);
  });

  it('is closed each time the dialog opens, also after it was left open', async () => {
    await open();
    const g = await openGroup();
    expect(g.open).toBe(true);
    /** @type {any} */ ($('settings-dlg')).close();
    openProjectSettings();
    expect(g.open).toBe(false);
  });
});

describe('Project settings → Ta med eksterne datasett', () => {
  it("lists a dataset with the switch, the zip's own status and Remove, and nothing else about it", async () => {
    await open({ 'data/external/nplan.zip': nplanZip() });
    const g = await openGroup();
    const row = /** @type {HTMLElement} */ (g.querySelector('.ext-row'));
    expect(text(row)).toContain('nplan.zip');
    expect(text(row)).toContain('Tas med i eksporten');
    expect(text(row)).toContain('Lest, med merknader'); // 1.15: upgraded
    expect(text(row)).not.toContain('Sentrum - Flyplassen');
    expect(text(row)).not.toContain('02.11.2026');
    expect(row.querySelector('[data-ext-remove]')).not.toBeNull();
  });

  it("a zip that reads without a note says 'Lest uten feil'", async () => {
    // the fixture's days are in November 2026: read on 1 November it has not ended
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 1));
    try {
      await open({ 'data/external/nplan.zip': orgZip({ extra: { version: '1.16:NO-NeTEx-networktimetable:1.6' } }) });
      expect(text((await openGroup()).querySelector('.ext-row'))).toContain('Lest uten feil');
    } finally {
      vi.useRealTimers();
    }
  });

  it('the status goes under the file name, and Remove stays in the first line', async () => {
    await open({ 'data/external/nplan.zip': nplanZip() });
    const head = /** @type {HTMLElement} */ ((await openGroup()).querySelector('.ext-head'));
    const title = /** @type {HTMLElement} */ (head.querySelector('.ext-title'));
    expect(title.firstElementChild?.classList.contains('ext-name')).toBe(true);
    expect(title.querySelector('.ext-status')).not.toBeNull();
    expect([...head.children].map((c) => c.className.split(' ')[0])).toEqual(['lv-switch', 'ext-state', 'ext-title', 'pop-btn']);
    expect(head.lastElementChild?.hasAttribute('data-ext-remove')).toBe(true);
  });

  it('the switch is saved at once; Cancel does not undo it', async () => {
    await open({ 'data/external/nplan.zip': nplanZip() });
    const g = await openGroup();
    const sw = /** @type {HTMLElement} */ (g.querySelector('[data-ext-switch]'));
    expect(sw.getAttribute('aria-checked')).toBe('true');
    sw.click();
    await settle();
    expect(await stored()).toEqual({ datasets: { 'nplan.zip': { exported: false } } });
    expect(g.querySelector('[data-ext-switch]')?.getAttribute('aria-checked')).toBe('false');
    expect(text(g.querySelector('.ext-row'))).toContain('Tas ikke med i eksporten');
    $('pop-cancel').click();
    await settle();
    expect(await stored()).toEqual({ datasets: { 'nplan.zip': { exported: false } } });
  });

  it('Remove asks, then moves the zip to the backups', async () => {
    await open({ 'data/external/nplan.zip': nplanZip() });
    const g = await openGroup();
    /** @type {HTMLElement} */ (g.querySelector('[data-ext-remove]')).click();
    await settle();
    expect(window.confirm).toHaveBeenCalled();
    expect(await fs.readBytes('data/external/nplan.zip')).toBeNull();
    expect((await fs.list('data/backups/external')).length).toBe(1);
    expect(g.querySelector('.ext-row')).toBeNull();
  });

  it('Add dataset… copies the zip into the project at once and lists it', async () => {
    await open();
    const g = await openGroup();
    const input = /** @type {HTMLInputElement} */ ($('ext-file'));
    expect(g.contains(input)).toBe(true);
    Object.defineProperty(input, 'files', { value: [new File([/** @type {any} */ (nplanZip())], 'added.zip')], configurable: true });
    input.dispatchEvent(new Event('change'));
    await settle();
    expect(await fs.readBytes('data/external/added.zip')).not.toBeNull();
    expect(text(g.querySelector('.ext-row'))).toContain('added.zip');
  });

  it('Add dataset… with the name of a zip the project holds asks first and backs the old one up, also before the list was read (review of 163 part 2)', async () => {
    await open({ 'data/external/nplan.zip': nplanZip() });
    const g = await openGroup();
    app.external = []; // Project settings was opened straight after the project, the zips not read yet
    const input = /** @type {HTMLInputElement} */ ($('ext-file'));
    Object.defineProperty(input, 'files', { value: [new File([/** @type {any} */ (nplanZip())], 'nplan.zip')], configurable: true });
    input.dispatchEvent(new Event('change'));
    await settle();
    expect(window.confirm).toHaveBeenCalled();
    expect((await fs.list('data/backups/external')).length).toBe(1);
    expect(g.querySelectorAll('.ext-row').length).toBe(1);
  });

  it('answering No to the replace question keeps the zip and writes nothing', async () => {
    await open({ 'data/external/nplan.zip': nplanZip() });
    await openGroup();
    app.external = [];
    window.confirm = vi.fn(() => false);
    const before = await fs.readBytes('data/external/nplan.zip');
    const input = /** @type {HTMLInputElement} */ ($('ext-file'));
    Object.defineProperty(input, 'files', { value: [new File([/** @type {any} */ (new Uint8Array([1, 2, 3]))], 'nplan.zip')], configurable: true });
    input.dispatchEvent(new Event('change'));
    await settle();
    expect(await fs.readBytes('data/external/nplan.zip')).toEqual(before);
    expect(await fs.list('data/backups/external').catch(() => [])).toEqual([]);
  });

  it('the Reading… text in the dialog is not the grey description (user rule: dialog text is never grey)', async () => {
    await open();
    openProjectSettings();
    await settle();
    app.externalFs = null;
    const pending = refreshExternal();
    const p = $('ext-manage').querySelector('p');
    expect(p?.textContent).toBeTruthy();
    expect(p?.classList.contains('exp-desc')).toBe(false);
    await pending;
  });

  it('a zip in another codespace is Må utbedres, with the codespace text', async () => {
    await open({ 'data/external/abc.zip': nplanZip({ codespace: 'ABC' }) });
    const row = /** @type {HTMLElement} */ ((await openGroup()).querySelector('.ext-row'));
    expect(text(row)).toContain('Må utbedres');
    expect(text(row)).toContain('Datasettet har ID-er i et annet codespace enn prosjektet');
    expect(text(row)).toContain('Bare data i prosjektets eget codespace kan tas med.');
  });

  it('a long file name does not push Remove off the first line', async () => {
    const name = `${'a-very-long-name-'.repeat(8)}.zip`;
    await open({ [`data/external/${name}`]: nplanZip() });
    const head = /** @type {HTMLElement} */ ((await openGroup()).querySelector('.ext-head'));
    expect(head.querySelector('[data-ext-remove]')).not.toBeNull();
    expect(head.querySelector('.ext-name')?.textContent).toContain(name);
  });
});

describe('the Export page, read only', () => {
  it('shows the dataset with its version, period, lines and notes, and no Add, switch or Remove', async () => {
    await open({ 'data/external/nplan.zip': nplanZip() });
    const box = $('ext-datasets');
    expect(box.hidden).toBe(false);
    expect(text(box)).toContain('Eksterne datasett');
    expect(text(box)).toContain('Sendes i samme leveranse som linjene i prosjektet.');
    const row = /** @type {HTMLElement} */ (box.querySelector('.ext-row'));
    expect(text(row)).toContain('nplan.zip');
    expect(text(row)).toContain('NeTEx 1.15 → 1.16');
    expect(text(row)).toContain('02.11.2026 – 15.11.2026');
    expect(text(row)).toContain('1 linje');
    expect(text(row)).toContain('Sentrum - Flyplassen');
    expect(box.querySelector('#ext-file, [data-ext-switch], [data-ext-remove], .ext-add')).toBeNull();
  });

  it('its status is the check together with the lines: Klart, med merknader', async () => {
    await openWithLine({ 'data/external/nplan.zip': nplanZip({ authorityId: 'TST:Authority:77', operatorId: 'TST:Operator:77' }) });
    expect(text($('ext-datasets').querySelector('.ext-status'))).toContain('Klart, med merknader');
    expect(/** @type {any} */ (app).externalCheck.state).toBe('done');
  });

  it('while it checks it says Kontrollerer…', async () => {
    await openWithLine({ 'data/external/nplan.zip': nplanZip({ authorityId: 'TST:Authority:77', operatorId: 'TST:Operator:77' }) });
    expect(/** @type {any} */ (app).externalCheck?.state).toBe('done');
    /** @type {any} */ (app).externalCheck = { fs: app.fs, state: 'checking', issues: [], inBoth: [] };
    setPage('edit');
    setPage('export');
    expect(text($('ext-datasets').querySelector('.ext-status'))).toContain('Kontrollerer…');
  });

  it('errors on a line of the project: the dataset is not checked with them yet', async () => {
    const bad = line.replace('#KAL;cal-vinter', '#KAL;cal-finnes-ikke');
    await openWithLine({ 'data/external/nplan.zip': nplanZip() }, bad);
    expect(/** @type {any} */ (app).externalCheck.state).toBe('lines-first');
    expect(text($('ext-datasets').querySelector('.ext-status'))).toContain('Ikke kontrollert sammen med linjene ennå: utbedre feilene under Kontroll først');
  });

  it("a dataset's own errors show on the Export page too", async () => {
    await openWithLine({ 'data/external/abc.zip': nplanZip({ codespace: 'ABC' }) });
    expect(text($('ext-datasets').querySelector('.ext-status'))).toContain('Må utbedres');
    expect(text($('ext-datasets'))).toContain('Datasettet har ID-er i et annet codespace');
  });

  it('a dataset switched off is listed as Tas ikke med i eksporten, not checked, and its conflicts do not block the export', async () => {
    await openWithLine({ 'data/external/nplan.zip': nplanZip({ lineId: 'TST:Line:50' }), 'data/external-datasets.json': '{"datasets":{"nplan.zip":{"exported":false}}}' });
    const row = /** @type {HTMLElement} */ ($('ext-datasets').querySelector('.ext-row'));
    expect(text(row)).toContain('Tas ikke med i eksporten');
    expect(row.querySelector('.ext-merge')).toBeNull();
    $('btn-netex').click();
    await settle();
    expect((await exportedFiles()).sort()).toEqual(['TST-Line-50.xml', '_TST-shared.xml']);
  });
});

describe('an organisation that is in both', () => {
  it('without a clash: asks to merge, shows what goes into the export, and the export waits', async () => {
    await openWithLine({ 'data/external/nplan.zip': orgZip() });
    const box = $('ext-datasets');
    expect(text(box.querySelector('.ext-status'))).toContain('Finnes begge steder: slå sammen opplysningene');
    const merge = /** @type {HTMLDetailsElement} */ (box.querySelector('details.ext-merge'));
    expect(merge.open).toBe(true);
    expect(text(merge)).toContain('Disse finnes både i Nepos og i datasettet, med ulike opplysninger. Eksporten trenger én av hver.');
    expect(text(merge)).toContain(`${roleAuth} Eksempel fylkeskommune (${AUTH})`);
    expect(text(merge)).toContain(`${roleOper} Eksempel Buss AS (${OPER})`);
    const rows = rowsOf(merge);
    expect(rows).toContainEqual(['Felt', 'Nepos', 'Datasett', 'I eksporten']);
    expect(rows).toContainEqual(['PrivateCode', '–', '100', '100']);
    expect(rows).toContainEqual(['CompanyNumber', '991609407', '–', '991609407']);
    expect(merge.querySelectorAll('input[type="radio"]').length).toBe(0);
    $('btn-netex').click();
    await settle();
    expect(await exportedFiles()).toEqual([]);
    expect(await readText(fs, 'data/external-datasets.json')).toBeNull();
    expect(text($('val-results'))).toContain('finnes både i Nepos og i datasettet');
  });

  it('Slå sammen opplysningene saves the merge, closes the block, and the export has one merged record', async () => {
    await openWithLine({ 'data/external/nplan.zip': orgZip() });
    const box = $('ext-datasets');
    /** @type {HTMLElement} */ (box.querySelector('.ext-merge-btn')).click();
    await settle();
    expect(await stored()).toEqual({ datasets: { 'nplan.zip': { merge: { [AUTH]: {}, [OPER]: {} } } } });
    const merge = /** @type {HTMLDetailsElement} */ (box.querySelector('details.ext-merge'));
    expect(merge.open).toBe(false);
    expect(text(merge.querySelector('summary'))).toContain(`Slått sammen fra begge: ${roleAuth} Eksempel fylkeskommune, ${roleOper} Eksempel Buss AS`);
    expect(box.querySelector('.ext-merge-btn')).toBeNull();
    expect(text(box.querySelector('.ext-status'))).toContain('Klart, med merknader');
    $('btn-netex').click();
    await settle();
    const shared = await sharedExport();
    expect(shared.match(new RegExp(`id="${AUTH}"`, 'g'))?.length).toBe(1);
    expect(shared).toContain('<PrivateCode>100</PrivateCode>');
    expect(shared).toContain('<CompanyNumber>991609407</CompanyNumber>');
    expect((await exportedFiles()).some((/** @type {string} */ n) => n.includes('Line-7'))).toBe(true);
  });

  it('a merge survives closing and opening the project, and is not asked again', async () => {
    await openWithLine({ 'data/external/nplan.zip': orgZip() });
    /** @type {HTMLElement} */ ($('ext-datasets').querySelector('.ext-merge-btn')).click();
    await settle();
    await openFs(fs);
    /** @type {any} */ (document.getElementById('check-dlg')).close();
    setPage('edit');
    setPage('export');
    await settle();
    expect($('ext-datasets').querySelector('.ext-merge-btn')).toBeNull();
    expect(text($('ext-datasets').querySelector('.ext-status'))).toContain('Klart, med merknader');
    expect(/** @type {HTMLDetailsElement} */ ($('ext-datasets').querySelector('details.ext-merge')).open).toBe(false);
  });

  describe('with a clash', () => {
    const open2 = () => openWithLine({ 'data/external/nplan.zip': orgZip({ authority: CLASH }) });
    const radio = (/** @type {string} */ field, /** @type {string} */ side) => /** @type {HTMLInputElement} */ ($('ext-datasets').querySelector(`input[type="radio"][data-pick-field="${field}"][value="${side}"]`));

    it('has a radio button at each value, nothing preselected, and Velg én in the last column', async () => {
      await open2();
      const box = $('ext-datasets');
      expect(box.querySelectorAll('input[type="radio"]').length).toBe(2);
      expect([...box.querySelectorAll('input[type="radio"]')].some((r) => /** @type {HTMLInputElement} */ (r).checked)).toBe(false);
      expect(rowsOf(box)).toContainEqual(['LegalName', 'EKSEMPEL FYLKESKOMMUNE', 'Fylkeskommunen', 'Velg én']);
      // a real label for each
      expect(radio('LegalName', 'nepos').closest('label')).not.toBeNull();
      expect(radio('LegalName', 'dataset').closest('label')?.textContent).toContain('Fylkeskommunen');
      // the two radios of one field share a name, and another organisation's would not
      expect(radio('LegalName', 'nepos').name).toBe(radio('LegalName', 'dataset').name);
    });

    it('the button asks for the pick and saves nothing; after the pick it merges', async () => {
      await open2();
      const box = $('ext-datasets');
      /** @type {HTMLElement} */ (box.querySelector('.ext-merge-btn')).click();
      await settle();
      expect(text(box.querySelector('.ext-pickfirst'))).toBe('Velg en verdi for: LegalName');
      expect(await readText(fs, 'data/external-datasets.json')).toBeNull();
      radio('LegalName', 'dataset').click();
      await settle();
      expect(rowsOf(box)).toContainEqual(['LegalName', 'EKSEMPEL FYLKESKOMMUNE', 'Fylkeskommunen', 'Fylkeskommunen']);
      expect(await readText(fs, 'data/external-datasets.json')).toBeNull(); // a pick before the merge is not saved by itself
      /** @type {HTMLElement} */ (box.querySelector('.ext-merge-btn')).click();
      await settle();
      expect((await stored()).datasets['nplan.zip'].merge).toEqual({ [AUTH]: { LegalName: 'dataset' }, [OPER]: {} });
      expect(box.querySelector('.ext-pickfirst')).toBeNull();
      $('btn-netex').click();
      await settle();
      expect(await sharedExport()).toContain('<LegalName>Fylkeskommunen</LegalName>');
    });

    it('another pick afterwards is saved at once and used by the next export', async () => {
      await open2();
      const box = $('ext-datasets');
      radio('LegalName', 'dataset').click();
      await settle();
      /** @type {HTMLElement} */ (box.querySelector('.ext-merge-btn')).click();
      await settle();
      const merge = /** @type {HTMLDetailsElement} */ (box.querySelector('details.ext-merge'));
      merge.open = true;
      merge.dispatchEvent(new Event('toggle'));
      expect(radio('LegalName', 'dataset').checked).toBe(true);
      radio('LegalName', 'nepos').click();
      await settle();
      expect((await stored()).datasets['nplan.zip'].merge[AUTH]).toEqual({ LegalName: 'nepos' });
      expect(radio('LegalName', 'nepos').checked).toBe(true);
      $('btn-netex').click();
      await settle();
      const shared = await sharedExport();
      expect(shared).toContain('<LegalName>EKSEMPEL FYLKESKOMMUNE</LegalName>');
      expect(shared).not.toContain('Fylkeskommunen');
    });
  });

  describe('review of 163 part 2', () => {
    const open2 = () => openWithLine({ 'data/external/nplan.zip': orgZip({ authority: CLASH }) });
    const radio = (/** @type {string} */ field, /** @type {string} */ side) => /** @type {HTMLInputElement} */ ($('ext-datasets').querySelector(`input[type="radio"][data-pick-field="${field}"][value="${side}"]`));

    it("a pick made in one project and not merged is not there in another project that has the same zip", async () => {
      await open2();
      radio('LegalName', 'dataset').click();
      await settle();
      expect(radio('LegalName', 'dataset').checked).toBe(true);
      setPage('tasks'); // opening a project lands on Tasks
      await open2(); // another project (a new folder), the same zip name and organisation
      expect(radio('LegalName', 'dataset').checked).toBe(false);
      expect(radio('LegalName', 'nepos').checked).toBe(false);
      expect(rowsOf($('ext-datasets'))).toContainEqual(['LegalName', 'EKSEMPEL FYLKESKOMMUNE', 'Fylkeskommunen', 'Velg én']);
    });

    it('a zip that is replaced starts its merge block without the picks made for the old one', async () => {
      await open2();
      radio('LegalName', 'dataset').click();
      await settle();
      const g = await openGroup();
      const input = /** @type {HTMLInputElement} */ ($('ext-file'));
      Object.defineProperty(input, 'files', { value: [new File([/** @type {any} */ (orgZip({ authority: CLASH }))], 'nplan.zip')], configurable: true });
      input.dispatchEvent(new Event('change'));
      await settle();
      expect(g.querySelector('.ext-row')).not.toBeNull();
      expect(radio('LegalName', 'dataset').checked).toBe(false);
    });

    it("a new clash in a zip that was merged before asks only for the new field: the earlier pick stays", async () => {
      const both = '<Name>Annet navn</Name><LegalName>Fylkeskommunen</LegalName><OrganisationType>authority</OrganisationType>';
      const kept = JSON.stringify({ datasets: { 'nplan.zip': { merge: { [AUTH]: { LegalName: 'nepos' }, [OPER]: {} } } } });
      await openWithLine({ 'data/external/nplan.zip': orgZip({ authority: both }), 'data/external-datasets.json': kept });
      const box = $('ext-datasets');
      expect(radio('LegalName', 'nepos').checked).toBe(true);
      expect(radio('Name', 'nepos').checked).toBe(false);
      expect(radio('Name', 'dataset').checked).toBe(false);
      /** @type {HTMLElement} */ (box.querySelector('.ext-merge-btn')).click();
      await settle();
      expect(text(box.querySelector('.ext-pickfirst'))).toBe('Velg en verdi for: Name');
      radio('Name', 'dataset').click();
      await settle();
      /** @type {HTMLElement} */ (box.querySelector('.ext-merge-btn')).click();
      await settle();
      expect((await stored()).datasets['nplan.zip'].merge).toEqual({ [AUTH]: { LegalName: 'nepos', Name: 'dataset' }, [OPER]: {} });
    });
  });

  it('a value with < in it is shown as text, never as markup', async () => {
    const evil = '<Name>Eksempel fylkeskommune</Name><LegalName>X &lt;img src=x onerror=alert(1)&gt;</LegalName><OrganisationType>authority</OrganisationType>';
    await openWithLine({ 'data/external/nplan.zip': orgZip({ authority: evil }) });
    const box = $('ext-datasets');
    expect(box.querySelector('.ext-merge img')).toBeNull();
    expect(text(box.querySelector('.ext-merge'))).toContain('X <img src=x onerror=alert(1)>');
  });

  it('a limit row says no limit and the dates as dd.mm.yyyy', async () => {
    const withLimit = '<ValidBetween><FromDate>2026-12-06T00:00:00</FromDate></ValidBetween><PrivateCode>100</PrivateCode><Name>Eksempel fylkeskommune</Name><OrganisationType>authority</OrganisationType>';
    await openWithLine({ 'data/external/nplan.zip': orgZip({ authority: withLimit }) });
    expect(rowsOf($('ext-datasets'))).toContainEqual(['ValidBetween', 'ingen grense', 'fra 06.12.2026', 'ingen grense']);
  });
});

describe('exporting with a dataset', () => {
  it("its line file is in the delivery, its shared data in Nepos's shared file", async () => {
    await openWithLine({ 'data/external/nplan.zip': nplanZip({ authorityId: 'TST:Authority:77', operatorId: 'TST:Operator:77' }) });
    $('btn-netex').click();
    await settle();
    const names = await exportedFiles();
    expect(names).toContain('TST_TST-Line-7_7_Ekstern.xml');
    expect(names).toContain('TST-Line-50.xml');
    expect(names.some((/** @type {string} */ n) => n.includes('flexible_shared'))).toBe(false);
    expect(await sharedExport()).toContain('TST:Network:1');
    expect(text($('val-results'))).toContain('nplan.zip'); // its note shows the dataset
  });

  it('a dataset switched to Not exported is left out and not even read', async () => {
    await openWithLine({ 'data/external/nplan.zip': nplanZip(), 'data/external-datasets.json': '{"datasets":{"nplan.zip":{"exported":false}}}' });
    const read = vi.spyOn(fs, 'readBytes');
    $('btn-netex').click();
    await settle();
    expect((await exportedFiles()).sort()).toEqual(['TST-Line-50.xml', '_TST-shared.xml']);
    expect(read.mock.calls.some(([p]) => String(p).endsWith('nplan.zip'))).toBe(false);
  });

  it('a dataset that is not NeTEx blocks the export and says why', async () => {
    await openWithLine({ 'data/external/bad.zip': enc('not a zip') });
    $('btn-netex').click();
    await settle();
    expect(await exportedFiles()).toEqual([]);
    expect(text($('val-results'))).toContain('bad.zip');
    expect(text($('export-status'))).toContain('feilene');
  });
});
