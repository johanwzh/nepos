// @vitest-environment jsdom
// Ressurser (list pages, 2026-10-16): merkevarer and organisations in one list on the shared frame;
// each opens its own editor (merkevare: every field; organisation: only the export alias), with the
// navigator on the right. The organisation register's status lives in Prosjektinnstillinger.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadAppMarkup, flush, newVia } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell, setPage, openProjectSettings, refreshAll } from '../../src/ui/shell.js';
import { initResourcesPage } from '../../src/ui/resources-page.js';
import { resetListStates, resetGroupedStates } from '../../src/ui/list-view.js';
import { initListsPage, openList } from '../../src/ui/lists-page.js';
import { initEnturSettings } from '../../src/ui/entur-settings.js';
import { initMenus } from '../../src/ui/menus.js';
import { createMemoryFs, readText } from '../../src/project/fs.js';
import { writeOrgs } from '../../src/project/orgs-store.js';
import { writeBrandings } from '../../src/project/brandings-store.js';
import { registerCompanies, projectCopy } from '../fixtures/orgs.js';

/** @type {any} */ let fs;
const page = () => /** @type {HTMLElement} */ (document.getElementById('lists-root'));
const other = () => /** @type {HTMLElement} */ (document.getElementById('edit-other'));
// the list is on its tab; an editor is in the Editor's content area (2.8 step 4)
const q = (/** @type {string} */ sel) => /** @type {HTMLElement} */ (page().querySelector(sel) ?? other().querySelector(sel));
const rows = () => /** @type {HTMLElement[]} */ ([...page().querySelectorAll('.lv-group:is([data-kind=branding],[data-kind=vehicle],[data-kind=org],[data-kind=label]) .lv-row')]);
const names = () => rows().map((r) => r.querySelector('.lv-c-name')?.textContent);
const click = (/** @type {HTMLElement} */ el, opts = {}) => el.dispatchEvent(new MouseEvent('click', { bubbles: true, ...opts }));
const dbl = (/** @type {HTMLElement} */ el) => el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
const BRANDING = { id: 'TST:Branding:x', name: 'Ekspressen', shortName: '', description: '', url: 'https://ex.no', imageUrl: '' };

beforeEach(async () => {
  resetListStates(); resetGroupedStates();
  loadAppMarkup();
  initShell();
  initResourcesPage(); initListsPage();
  initEnturSettings();
  fs = createMemoryFs();
  await writeOrgs(fs, projectCopy());
  await writeBrandings(fs, [BRANDING]);
  Object.assign(app, { fs, meta: { formatVersion: 1, name: 'X', codespace: 'TST' }, orgs: projectCopy(), orgsError: null,
    brandings: [{ ...BRANDING }], brandingsError: null, resourceSelected: null, resourceDrafts: new Map(),
    orgRegister: { companies: registerCompanies(), fetchedAt: '2026-10-14T12:40:00Z' }, orgRegisterStatus: 'ok',
    orgChanges: { changed: [], missing: [] },
    routes: [{ code: '1', text: '#SEK;NOG:Operator:bbbbbbbbbb2;Eksempel Buss AS;0;1;0;0\r\n#BRA;TST:Branding:x\r\n', status: 'ok', issues: [] }] });
  window.confirm = vi.fn(() => true);
  setPage('lists');
});

describe('Ressurser: merkevarer and organisations in one list', () => {
  it('lists both by name on the shared frame, with a type, and no submenu', () => {
    expect(document.querySelector('.assets-nav')).toBeNull();
    // each kind is its own group, in the navigator's order: brandings, then organisations
    expect(names()).toEqual(['Ekspressen', 'Eksempel Buss AS', 'Eksempel fylkeskommune']);
    expect(rows()[0].querySelector('.lv-c-type')).toBeNull(); // a Brandings group needs no Type column
    // an organisation is listed by its role, as in NeTEx
    expect(rows()[1].querySelector('.lv-c-type')?.textContent).toBe('Operatør');
    expect(rows()[2].querySelector('.lv-c-type')?.textContent).toBe('Autoritet');
    expect(rows()[1].querySelector('.lv-band')).toBeNull(); // no calendar, no timeline
    expect(rows()[0].querySelector('.lv-c-used')?.textContent).toContain('1');
  });

  it('lists a company with both roles twice, one row per role and export ID', () => {
    app.orgs = [...projectCopy(), ...registerCompanies().slice(2).map((c) => ({ ...c, authority: c.authority && { ...c.authority, alias: '' }, operator: c.operator && { ...c.operator, alias: '' } }))];
    setPage('edit');
    setPage('lists');
    const fjord = rows().filter((r) => r.querySelector('.lv-c-name')?.textContent === 'Fjord AS');
    expect(fjord.map((r) => r.querySelector('.lv-c-type')?.textContent)).toEqual(['Autoritet', 'Operatør']);
    expect(fjord.map((r) => r.querySelector('.lv-c-export')?.textContent)).toEqual(['TST:Authority:ccccccccc3', 'TST:Operator:ddddddddd4']);
  });

  it("counts a line that has an organisation only as a table set's own operator as using it", () => {
    app.orgs = [...projectCopy(), ...registerCompanies().slice(2).map((c) => ({ ...c, authority: c.authority && { ...c.authority, alias: '' }, operator: c.operator && { ...c.operator, alias: '' } }))];
    app.routes = [{ code: '1', text: '#SEK;NOG:Operator:bbbbbbbbbb2;Eksempel Buss AS;0;1;0;0\r\n#TRA;Skole;;;;;;;;schoolBus;NOG:Operator:ddddddddd4\r\n#TRA;Rute\r\n', status: 'ok', issues: [] }];
    setPage('edit');
    setPage('lists');
    const used = (/** @type {string} */ type) => rows().find((r) => r.querySelector('.lv-c-name')?.textContent === 'Fjord AS' && r.querySelector('.lv-c-type')?.textContent === type)?.querySelector('.lv-c-used')?.textContent;
    expect(used('Operatør')).toContain('1');
    expect(used('Autoritet')).toContain('0');
  });

  it('filters the organisations on role, and one search covers every group', () => {
    openList('org');
    const type = /** @type {HTMLSelectElement} */ (q('#rs-f-type'));
    type.value = 'authority';
    type.dispatchEvent(new Event('change'));
    expect([...page().querySelectorAll('.lv-group[data-kind="org"] .lv-c-name')].map((e) => e.textContent)).toEqual(['Eksempel fylkeskommune']);
    type.value = '';
    type.dispatchEvent(new Event('change'));
    const search = /** @type {HTMLInputElement} */ (q('#lv-search'));
    search.value = 'fylke';
    search.dispatchEvent(new Event('input'));
    expect(names()).toEqual(['Eksempel fylkeskommune']);
  });

  it('deletes only merkevarer, after asking how many lines use them', async () => {
    click(rows()[1]); // an organisation
    expect(/** @type {HTMLButtonElement} */ (q('#rs-del')).disabled).toBe(true);
    click(rows()[0]); // the merkevare
    expect(/** @type {HTMLButtonElement} */ (q('#rs-del')).disabled).toBe(false);
    q('#rs-del').click();
    await flush(); await flush();
    expect(/** @type {any} */ (window.confirm).mock.calls[0][0]).toContain('1');
    expect(JSON.parse(/** @type {string} */ (await readText(fs, 'data/brandings.json')))).toEqual([]);
  });
});

describe('the merkevare editor', () => {
  it('"+ Ny merkevare" opens an unsaved one; Lagre writes it once it has a name', async () => {
    newVia('branding');
    expect(q('.re-editor')).not.toBeNull();
    const name = /** @type {HTMLInputElement} */ (q('#re-name'));
    expect(/** @type {HTMLButtonElement} */ (q('.re-save')).disabled).toBe(true);
    name.value = 'Fjordekspressen';
    name.dispatchEvent(new Event('input'));
    q('.re-save').click();
    await flush(); await flush();
    const saved = JSON.parse(/** @type {string} */ (await readText(fs, 'data/brandings.json')));
    expect(saved.map((/** @type {any} */ b) => b.name)).toEqual(['Ekspressen', 'Fjordekspressen']);
  });

  it('edits name and website in the Editor; Forkast throws the change away; it has no navigator of its own', () => {
    dbl(rows()[0]);
    const url = /** @type {HTMLInputElement} */ (q('#re-url'));
    expect(url.value).toBe('https://ex.no');
    url.value = 'https://ny.no';
    url.dispatchEvent(new Event('input'));
    expect(q('.re-state .n-unsaved')).not.toBe(null);
    expect(q('.re-state').textContent).toBe('Ulagrede endringer');
    q('.re-discard').click();
    expect(/** @type {HTMLInputElement} */ (q('#re-url')).value).toBe('https://ex.no');
    expect(other().contains(q('.re-editor'))).toBe(true);
    expect(app.editorKind).toBe('resource');
    expect(document.querySelector('#edit-other .re-nav')).toBe(null);
  });
});

describe('saving everything', () => {
  it('Ctrl+Shift+S saves the unsaved resources too', async () => {
    initMenus();
    newVia('branding');
    const name = /** @type {HTMLInputElement} */ (q('#re-name'));
    name.value = 'Kystbussen';
    name.dispatchEvent(new Event('input'));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'S', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }));
    for (let i = 0; i < 8; i++) await flush();
    const saved = JSON.parse(/** @type {string} */ (await readText(fs, 'data/brandings.json')));
    expect(saved.map((/** @type {any} */ b) => b.name)).toContain('Kystbussen');
    expect(app.resourceDrafts.size).toBe(0);
  });
});

describe('the organisation editor', () => {
  const openBus = () => dbl(/** @type {HTMLElement} */ (rows().find((r) => r.textContent?.includes('Eksempel Buss AS'))));

  it('shows the register details read-only at the top, contact included; the alias has a fixed prefix', () => {
    openBus();
    const facts = q('.re-facts').textContent;
    expect(facts).toContain('NOG:Operator:bbbbbbbbbb2');
    expect(facts).toContain('61245400');
    expect(q('.re-alias-prefix').textContent).toBe('TST:Operator:');
    const alias = /** @type {HTMLInputElement} */ (q('.re-alias[data-nog="NOG:Operator:bbbbbbbbbb2"]'));
    expect(alias.placeholder).toBe('bbbbbbbbbb2');
    expect(q('#re-name')).toBeNull(); // nothing but the alias can be edited
  });

  it('marks an alias with characters an ID cannot have and will not save it; saves a valid one with the prefix', async () => {
    openBus();
    const alias = /** @type {HTMLInputElement} */ (q('.re-alias[data-nog="NOG:Operator:bbbbbbbbbb2"]'));
    alias.value = 'feil:x';
    alias.dispatchEvent(new Event('input'));
    expect(alias.classList.contains('invalid')).toBe(true);
    expect(/** @type {HTMLButtonElement} */ (q('.re-save')).disabled).toBe(true);
    alias.value = 'buss';
    alias.dispatchEvent(new Event('input'));
    q('.re-save').click();
    await flush(); await flush();
    const saved = JSON.parse(/** @type {string} */ (await readText(fs, 'data/orgs.json')));
    expect(saved.companies.find((/** @type {any} */ c) => c.operator?.id === 'NOG:Operator:bbbbbbbbbb2').operator.alias).toBe('TST:Operator:buss');
  });

  it('shows the incoming IDs an import gave an organisation; one removed is gone when saved, the alias kept', async () => {
    const bus = /** @type {any} */ (app.orgs.find((c) => c.operator?.id === 'NOG:Operator:bbbbbbbbbb2'));
    bus.operator = { ...bus.operator, alias: 'TST:Operator:buss', incoming: ['ABC:Operator:1', 'XYZ:Operator:7'] };
    openBus();
    expect([...other().querySelectorAll('.re-incoming .re-chip')].map((c) => c.firstChild?.textContent)).toEqual(['ABC:Operator:1', 'XYZ:Operator:7']);
    expect(q('.re-incoming').textContent).toContain('Eksporteres aldri');
    click(q('.re-incoming .re-chip-x'));
    expect([...other().querySelectorAll('.re-incoming .re-chip')].map((c) => c.firstChild?.textContent)).toEqual(['XYZ:Operator:7']);
    expect(/** @type {HTMLButtonElement} */ (q('.re-save')).disabled).toBe(false);
    q('.re-save').click();
    await flush(); await flush();
    const saved = JSON.parse(/** @type {string} */ (await readText(fs, 'data/orgs.json')));
    const op = saved.companies.find((/** @type {any} */ c) => c.operator?.id === 'NOG:Operator:bbbbbbbbbb2').operator;
    expect(op.incoming).toEqual(['XYZ:Operator:7']);
    expect(op.alias).toBe('TST:Operator:buss');
  });

  it('an organisation without incoming IDs shows none', () => {
    openBus();
    expect(page().querySelector('.re-incoming')).toBeNull();
  });
});

describe('the organisation register in Prosjektinnstillinger', () => {
  it('shows the register status, a refresh button and the contact note', () => {
    openProjectSettings();
    const dlg = /** @type {HTMLElement} */ (document.getElementById('settings-dlg'));
    expect(dlg.textContent).toContain('3 selskaper');
    expect(dlg.querySelector('#org-refresh')).not.toBeNull();
    expect(dlg.querySelector('a[href="mailto:kollektivdata@entur.org"]')).not.toBeNull();
    // the road tiles for routing (2.6), read-only like the other addresses
    expect(dlg.querySelector('.set-urls')?.textContent).toContain('Kartdata for ruting');
    expect(dlg.querySelector('.set-urls')?.textContent).toContain('https://johanwzh.github.io/nepos-tiles/');
  });

  it('follows the register while the dialog is open', () => {
    openProjectSettings();
    app.orgRegisterStatus = 'loading';
    refreshAll();
    const btn = /** @type {HTMLButtonElement} */ (document.querySelector('#settings-dlg #org-refresh'));
    expect(btn.disabled).toBe(true);
  });

  it('says so in Ressurser when the organisation file cannot be read', () => {
    app.orgsError = 'unreadable';
    setPage('edit');
    setPage('lists');
    expect(page().textContent).toContain('kan ikke leses');
  });
});

describe('Ressurser: labels (62)', () => {
  it('makes a label with a name and a colour, and saves it to data/labels.json', async () => {
    app.labels = [];
    setPage('edit'); setPage('lists');
    newVia('label');
    const name = /** @type {HTMLInputElement} */ (q('#re-name'));
    name.value = 'Rush';
    name.dispatchEvent(new Event('input'));
    const colour = /** @type {HTMLInputElement} */ (q('#re-colour'));
    colour.value = '#123456';
    colour.dispatchEvent(new Event('input'));
    click(q('.re-save'));
    await flush(); await flush();
    expect(app.labels).toEqual([expect.objectContaining({ name: 'Rush', colour: '#123456' })]);
    expect(JSON.parse(/** @type {string} */ (await readText(fs, 'data/labels.json')))[0].name).toBe('Rush');
  });

  it('lists labels with their type, colour and how many lines use them', () => {
    app.labels = [{ id: 'l1', name: 'Normal', colour: '#2e8b57' }];
    app.routes = [{ code: '1', text: '#TTL;-1;0;;10;Etikett;1\r\n#TTC;0;;10;Normal;256\r\n', status: 'ok', issues: [] }];
    setPage('edit'); setPage('lists');
    const row = rows().find((r) => r.querySelector('.lv-c-name')?.textContent === 'Normal');
    expect(row?.querySelector('.lv-c-type')).toBeNull(); // a Labels group needs no Type column
    expect(row?.querySelector('.lv-c-detail')?.textContent).toBe('#2e8b57');
    expect(row?.querySelector('.lv-c-used')?.textContent).toContain('1');
  });

  it('the label form lists the lines that use it and previews the label as it is typed', () => {
    app.labels = [{ id: 'l1', name: 'Normal', colour: '#f2d200' }];
    app.routes = [{ code: '1', text: '#TTL;-1;0;;10;Etikett;1\r\n#TTC;0;;10;Normal;256\r\n', status: 'ok', issues: [] }];
    setPage('edit'); setPage('lists');
    dbl(/** @type {HTMLElement} */ (rows().find((r) => r.querySelector('.lv-c-name')?.textContent === 'Normal')));
    expect(other().querySelectorAll('.used-by-row .ic-line')).toHaveLength(1);
    const chip = () => /** @type {HTMLElement} */ (other().querySelector('.colour-preview .ic-label'));
    expect(chip().textContent).toBe('Normal');
    expect(chip().style.color).toBe('rgb(0, 0, 0)'); // yellow: black text
    const name = /** @type {HTMLInputElement} */ (q('#re-name'));
    name.value = 'Evening'; name.dispatchEvent(new Event('input', { bubbles: true }));
    expect(chip().textContent).toBe('Evening');
  });

  it('refuses a second label with the same name', () => {
    app.labels = [{ id: 'l1', name: 'Normal', colour: '#2e8b57' }];
    setPage('edit'); setPage('lists');
    newVia('label');
    const name = /** @type {HTMLInputElement} */ (q('#re-name'));
    name.value = 'Normal';
    name.dispatchEvent(new Event('input'));
    expect(name.classList.contains('invalid')).toBe(true);
    expect(/** @type {HTMLButtonElement} */ (q('.re-save')).disabled).toBe(true);
  });

  it('deletes a label', async () => {
    app.labels = [{ id: 'l1', name: 'Normal', colour: '#2e8b57' }];
    setPage('edit'); setPage('lists');
    const row = /** @type {HTMLElement} */ (rows().find((r) => r.querySelector('.lv-c-name')?.textContent === 'Normal'));
    dbl(row);
    click(q('.re-del'));
    await flush(); await flush();
    expect(app.labels).toEqual([]);
  });
});

describe('Ressurser: labels, review fixes', () => {
  it('does not save two new labels with the same name', async () => {
    app.labels = [];
    setPage('edit'); setPage('lists');
    for (let i = 0; i < 2; i++) {
      app.resourceSelected = null; setPage('edit'); setPage('lists'); // back to the list
      newVia('label');
      const name = /** @type {HTMLInputElement} */ (q('#re-name'));
      name.value = 'Rush';
      name.dispatchEvent(new Event('input'));
    }
    const { saveAllResources } = await import('../../src/ui/resources-page.js');
    await saveAllResources();
    expect(app.labels.filter((l) => l.name === 'Rush')).toHaveLength(1);
  });

  it('refuses ; in a label name (ERN fields are separated by ;)', () => {
    app.labels = [];
    setPage('edit'); setPage('lists');
    newVia('label');
    const name = /** @type {HTMLInputElement} */ (q('#re-name'));
    name.value = 'A;B';
    name.dispatchEvent(new Event('input'));
    expect(name.classList.contains('invalid')).toBe(true);
  });
});

describe('Ressurser: vehicles (user 2026-10-20)', () => {
  it('makes a vehicle with a name and a colour, and saves it to data/vehicles.json', async () => {
    app.vehicles = [];
    setPage('edit'); setPage('lists');
    newVia('vehicle');
    expect(q('.re-title').textContent).toMatch(/^Kjøretøy/);
    const name = /** @type {HTMLInputElement} */ (q('#re-name'));
    name.value = 'Buss 7';
    name.dispatchEvent(new Event('input'));
    click(q('.re-save'));
    await flush(); await flush();
    expect(app.vehicles).toEqual([expect.objectContaining({ name: 'Buss 7', colour: expect.stringMatching(/^#[0-9a-f]{6}$/) })]);
    expect(JSON.parse(/** @type {string} */ (await readText(fs, 'data/vehicles.json')))[0].name).toBe('Buss 7');
    expect(await readText(fs, 'data/labels.json')).toBeNull(); // not mixed up with the labels
  });

  it('lists vehicles with their type and how many lines use them (not counting labels of the same name)', () => {
    app.labels = [{ id: 'l1', name: 'Buss 7', colour: '#2e8b57' }];
    app.vehicles = [{ id: 'v1', name: 'Buss 7', colour: '#2f6fb5' }];
    app.routes = [{ code: '1', text: '#TTL;-1;0;;10;Kjøretøy;2\r\n#TTC;0;;10;Buss 7;512\r\n', status: 'ok', issues: [] }];
    setPage('edit'); setPage('lists');
    const inGroup = (/** @type {string} */ kind) => [...page().querySelectorAll(`.lv-group[data-kind="${kind}"] .lv-row`)].find((r) => r.querySelector('.lv-c-name')?.textContent === 'Buss 7');
    expect(inGroup('vehicle')?.querySelector('.lv-c-type')?.textContent).toBe('Kjøretøy'); // Vehicles keep their Type column
    expect(inGroup('vehicle')?.querySelector('.lv-c-used')?.textContent).toContain('1');
    expect(inGroup('label')?.querySelector('.lv-c-used')?.textContent).toContain('0');
  });

  it('a vehicle may share a label\'s name, but not another vehicle\'s', () => {
    app.labels = [{ id: 'l1', name: 'Buss 7', colour: '#2e8b57' }];
    app.vehicles = [{ id: 'v1', name: 'Buss 12', colour: '#2f6fb5' }];
    setPage('edit'); setPage('lists');
    newVia('vehicle');
    const name = /** @type {HTMLInputElement} */ (q('#re-name'));
    name.value = 'Buss 7';
    name.dispatchEvent(new Event('input'));
    expect(name.classList.contains('invalid')).toBe(false);
    name.value = 'buss 12';
    name.dispatchEvent(new Event('input'));
    expect(name.classList.contains('invalid')).toBe(true);
  });

  it('deletes a vehicle; labels and vehicles are deleted separately', async () => {
    app.labels = [{ id: 'l1', name: 'Normal', colour: '#2e8b57' }];
    app.vehicles = [{ id: 'v1', name: 'Buss 7', colour: '#2f6fb5' }];
    setPage('edit'); setPage('lists');
    const row = /** @type {HTMLElement} */ (rows().find((r) => r.querySelector('.lv-c-name')?.textContent === 'Buss 7'));
    dbl(row);
    click(q('.re-del'));
    await flush(); await flush();
    expect(app.vehicles).toEqual([]);
    expect(app.labels).toHaveLength(1);
  });
});

describe('Ressurser: a vehicle\'s own data (user 2026-10-20)', () => {
  const field = (/** @type {string} */ id) => /** @type {HTMLInputElement} */ (q(`#${id}`));
  const type = (/** @type {string} */ id, /** @type {string} */ v) => { const f = field(id); f.value = v; f.dispatchEvent(new Event('input')); f.dispatchEvent(new Event('change')); };

  it('saves short code, mode, fuel, low floor, seats, size and weight', async () => {
    app.vehicles = [];
    setPage('edit'); setPage('lists');
    newVia('vehicle');
    type('re-name', 'Buss 7');
    type('re-shortCode', 'B7');
    type('re-transportMode', 'bus');
    type('re-fuelType', 'electricity');
    field('re-lowFloor').checked = true; field('re-lowFloor').dispatchEvent(new Event('change'));
    type('re-seats', '45');
    type('re-length', '12,2');
    type('re-width', '2.55');
    type('re-height', '3.3');
    type('re-weight', '-1');
    expect(field('re-weight').classList.contains('invalid')).toBe(true);
    type('re-weight', '19,5');
    expect(field('re-weight').classList.contains('invalid')).toBe(false);
    click(q('.re-save'));
    await flush(); await flush();
    expect(app.vehicles[0]).toMatchObject({ name: 'Buss 7', shortCode: 'B7', transportMode: 'bus', fuelType: 'electricity', lowFloor: true, seats: 45,
      length: 12.2, width: 2.55, height: 3.3, weight: 19.5, source: 'project', vehicleTypeId: expect.stringMatching(/^TST:VehicleType:/) });
  });

  const radio = (/** @type {string} */ v) => { const r = field('re-source-' + v); r.checked = true; r.dispatchEvent(new Event('change')); };
  const sw = (/** @type {string} */ id, /** @type {boolean} */ on) => { const f = field(id); f.checked = on; f.dispatchEvent(new Event('change')); };
  const newVeh = () => { app.vehicles = []; setPage('edit'); setPage('lists'); newVia('vehicle'); };

  it('a register vehicle (NMR) shows only the reference; the hidden fields keep their values (108)', async () => {
    newVeh();
    type('re-name', 'Ferje 1');
    type('re-transportMode', 'water');
    type('re-seats', '120');
    radio('nmr');
    expect(q('#re-seats')).toBeNull();
    expect(q('#re-fuelType')).toBeNull();
    expect(other().textContent).toContain('NMR:VehicleType:');
    type('re-vehicleTypeRef', 'ABC-12');
    click(q('.re-save'));
    await flush(); await flush();
    expect(app.vehicles[0]).toMatchObject({ name: 'Ferje 1', source: 'nmr', vehicleTypeRef: 'NMR:VehicleType:ABC-12', seats: 120 });
  });

  it('rail offers Is train, bus does not; a train gets elements: count, passengers, PEN id, orientation, derived seats (123)', async () => {
    newVeh();
    type('re-name', 'Type 73');
    type('re-transportMode', 'bus');
    expect(q('#re-isTrain')).toBeNull();
    type('re-transportMode', 'rail');
    expect(q('#re-elCount')).toBeNull();
    sw('re-isTrain', true);
    expect(q('#re-elCount')).not.toBeNull();
    type('re-elCount', '3');
    expect(other().querySelectorAll('.re-car').length).toBe(3);
    sw('re-el-0-passengers', false);
    expect(field('re-el-0-seats').disabled).toBe(true);
    type('re-el-1-seats', '60');
    type('re-el-1-length', '25');
    type('re-el-2-source', 'pen');
    type('re-el-2-penRef', 'X1');
    expect(field('re-el-2-penRef').value).toBe('X1');
    click(q('#re-el-2-orientation'));
    expect(q('#re-el-2-orientation').textContent).toBe('→');
    click(q('.re-save'));
    await flush(); await flush();
    expect(app.vehicles[0]).toMatchObject({ isTrain: true, seats: 60, length: null });
    expect(app.vehicles[0].elements[0].passengers).toBe(false);
    expect(app.vehicles[0].elements[2]).toMatchObject({ source: 'pen', penRef: 'PEN:TrainElement:X1', orientation: 'backwards' });
  });

  it('a compound train joins two trains, the second reversed, and is listed as one (123)', async () => {
    const train = (/** @type {string} */ id, /** @type {string} */ name) => /** @type {any} */ ({ id, name, colour: '#000', transportMode: 'rail', isTrain: true, elements: [{ id: 'e' + id }] });
    app.vehicles = [train('t1', 'Tog A'), train('t2', 'Tog B')];
    setPage('edit'); setPage('lists');
    newVia('compound');
    type('re-name', 'A+B');
    type('re-ctCount', '2');
    type('re-ct-0-train', 't1');
    type('re-ct-1-train', 't2');
    click(q('#re-ct-1-orient'));
    click(q('.re-save'));
    await flush(); await flush();
    expect(app.vehicles[2]).toMatchObject({ name: 'A+B', vehicleKind: 'compoundTrain', transportMode: 'rail', trains: [{ vehicleId: 't1', reversed: false }, { vehicleId: 't2', reversed: true }] });
    app.resourceSelected = null;
    setPage('edit'); setPage('lists');
    const rowC = rows().find((r) => r.querySelector('.lv-c-name')?.textContent === 'A+B');
    expect(rowC?.querySelector('.lv-c-detail')?.textContent).toContain('Sammensatt tog');
  });

  it('says the colour is the timetable label\'s, not the vehicle\'s', () => {
    app.vehicles = [];
    setPage('edit'); setPage('lists');
    newVia('vehicle');
    expect(other().textContent).toMatch(/ikke kjøretøyets farge/);
  });

  it('will not save a wrong number', () => {
    app.vehicles = [];
    setPage('edit'); setPage('lists');
    newVia('vehicle');
    type('re-name', 'Buss 7');
    type('re-seats', '4.5');
    expect(field('re-seats').classList.contains('invalid')).toBe(true);
    expect(/** @type {HTMLButtonElement} */ (q('.re-save')).disabled).toBe(true);
  });

  it('lists a vehicle with its short code, mode and fuel', () => {
    app.vehicles = [{ id: 'v1', name: 'Buss 7', colour: '#2f6fb5', shortCode: 'B7', transportMode: 'bus', fuelType: 'electricity' }];
    setPage('edit'); setPage('lists');
    const row = rows().find((r) => r.querySelector('.lv-c-name')?.textContent === 'Buss 7');
    expect(row?.querySelector('.lv-c-detail')?.textContent).toBe('B7 · Buss · Elektrisitet');
  });
});

describe('Ressurser: Ctrl+S (user 2026-10-21)', () => {
  const ctrlS = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true }));

  it('saves the open vehicle', async () => {
    app.vehicles = [];
    setPage('edit'); setPage('lists');
    newVia('vehicle');
    const name = /** @type {HTMLInputElement} */ (q('#re-name'));
    name.value = 'Buss 7';
    name.dispatchEvent(new Event('input'));
    ctrlS();
    await flush(); await flush();
    expect(app.vehicles.map((v) => v.name)).toEqual(['Buss 7']);
  });

  it('saves an organisation\'s alias typed in the field', async () => {
    setPage('edit'); setPage('lists');
    const row = /** @type {HTMLElement} */ (rows().find((r) => r.querySelector('.lv-c-type')?.textContent === 'Operatør'));
    dbl(row);
    const alias = /** @type {HTMLInputElement} */ (q('.re-alias'));
    alias.value = 'Buss1';
    alias.dispatchEvent(new Event('input'));
    ctrlS();
    await flush(); await flush();
    expect(JSON.stringify(app.orgs)).toContain('TST:Operator:Buss1');
    expect(app.resourceDrafts.size).toBe(0);
  });
});

describe('the save / discard bar on Ressurser (2.5)', () => {
  it('is enabled with a draft, and Save empties the drafts', async () => {
    app.resourceDrafts.set('b:TST:Branding:x', { ...BRANDING, name: 'Ekspressen 2' });
    setPage('edit');
    setPage('lists');
    const save = /** @type {HTMLButtonElement} */ (q('.lv-foot-save'));
    expect(save.disabled).toBe(false);
    save.click();
    await vi.waitFor(() => expect(app.resourceDrafts.size).toBe(0));
    expect(app.brandings[0].name).toBe('Ekspressen 2');
  });

  it('Discard changes in list throws the resource drafts away', () => {
    app.resourceDrafts.set('b:TST:Branding:x', { ...BRANDING, name: 'Ekspressen 2' });
    setPage('edit');
    setPage('lists');
    q('.lv-foot-discard').click();
    expect(app.resourceDrafts.size).toBe(0);
    expect(app.brandings[0].name).toBe('Ekspressen');
  });
});

describe('Code column and swatch in the Lists (2.8.1 step 7b)', () => {
  it('the Vehicles group has a Code column with the chip; a label row has the cut-corner swatch before its name', () => {
    app.vehicles = [{ id: 'v1', name: 'Tram 2000', shortCode: 'T2', colour: '#f2d200', transportMode: 'tram' }];
    app.labels = [{ id: 'l1', name: 'Normal', colour: '#2e8b57' }];
    setPage('edit'); setPage('lists');
    const veh = /** @type {HTMLElement} */ (page().querySelector('.lv-group[data-kind="vehicle"] .lv-row'));
    expect(veh.querySelector('.lv-c-code .ic-vehicle')?.textContent).toBe('T2');
    const lab = /** @type {HTMLElement} */ (page().querySelector('.lv-group[data-kind="label"] .lv-row'));
    expect(lab.querySelector('.lv-c-name .nav-swatch-label')).not.toBe(null);
    expect(lab.querySelector('.lv-c-name')?.textContent).toBe('Normal');
  });
});

describe('form click areas (backlog 154)', () => {
  it('a form row is not a <label>: clicking beside a field does not activate it', () => {
    app.labels = [{ id: 'l1', name: 'Normal', colour: '#2e8b57' }];
    setPage('edit'); setPage('lists');
    dbl(/** @type {HTMLElement} */ (rows().find((r) => r.querySelector('.lv-c-name')?.textContent === 'Normal')));
    const rowsInForm = [...other().querySelectorAll('.re-row')];
    expect(rowsInForm.length).toBeGreaterThan(0);
    for (const r of rowsInForm) expect(r.tagName, r.textContent ?? '').not.toBe('LABEL');
  });
});
