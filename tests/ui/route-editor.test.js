// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadAppMarkup, flush } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell, refreshAll } from '../../src/ui/shell.js';
import { initRouteList } from '../../src/ui/route-list.js';
import { initProjectUi, openFs } from '../../src/ui/project-ui.js';
import { initGrid, grid, setStopOnRow } from '../../src/ui/grid.js';
import { initFootnoteEditor } from '../../src/ui/footnote-editor.js';
import { initRouteEditor, selectRoute, newRoute } from '../../src/ui/route-editor.js';
import { createMemoryFs, readText } from '../../src/project/fs.js';
import { createProject } from '../../src/project/create.js';
import { writeRoute, readRoute } from '../../src/project/routes.js';
import { writeOrgs } from '../../src/project/orgs-store.js';
import { sample } from '../fixtures/sample-project.js';
import { projectCopy, registerCompanies } from '../fixtures/orgs.js';
import { parseERN } from '../../src/core/ern/parse.js';
import { serializeERN } from '../../src/core/ern/serialize.js';

const press = (key, opts = {}) => document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...opts }));
const typeKeys = (s) => [...s].forEach((k) => press(k));
const route20 = serializeERN(parseERN(sample.routes[1].text), '20', { delivery: { name: 'Test', codespace: 'TST' }, orgs: sample.orgs });
const damaged30 = route20.replace(';20;', ';30;').replace('#TRA;Florø - Eikefjord\r\n', '#TRA;Florø - Eikefjord\r\n#KOS;4;x;0\r\n');

/** @type {any} */
let fs;
let wired = false;

beforeEach(async () => {
  loadAppMarkup();
  initShell();
  initRouteList();
  await initProjectUi({ restoreLast: false });
  if (!wired) { initGrid(); initFootnoteEditor(); wired = true; }
  initRouteEditor();
  window.confirm = vi.fn(() => true);
  window.prompt = vi.fn(() => null);
  fs = createMemoryFs();
  await createProject(fs, { name: 'Test', codespace: 'TST' });
  await writeOrgs(fs, projectCopy());
  await writeRoute(fs, '20', route20);
  await writeRoute(fs, '30', damaged30);
  await openFs(fs);
  /** @type {any} */ (document.getElementById('check-dlg')).close();
});

describe('route editor', () => {
  it('opens a route in the grid with its header', async () => {
    await selectRoute('20');
    expect(document.getElementById('tbl').textContent).toContain('Florø skysstasjon');
    expect(document.querySelector('[data-r="0"][data-c="0"]').textContent).toBe('0700');
    expect(/** @type {HTMLInputElement} */ (document.getElementById('rh-name')).value).toBe('Florø - Eikefjord');
    expect(document.getElementById('grid-ph').style.display).toBe('none');
  });

  it('edits a time and saves it to the file', async () => {
    await selectRoute('20');
    typeKeys('0800');
    press('Enter');
    expect(app.dirty).toBe(true);
    document.getElementById('ef-save').click();
    await flush();
    expect(await readRoute(fs, '20')).toContain('#TRC;0;0800;');
    expect(app.dirty).toBe(false);
    expect(document.getElementById('sb-save').textContent).toBe('Lagret');
  });

  it('saves with Ctrl+S', async () => {
    await selectRoute('20');
    typeKeys('0805');
    press('Enter');
    press('s', { ctrlKey: true });
    await flush();
    expect(await readRoute(fs, '20')).toContain('#TRC;0;0805;');
  });

  it('opens a damaged route read-only', async () => {
    await selectRoute('30');
    typeKeys('0800');
    press('Enter');
    expect(app.dirty).toBe(false);
    expect(document.getElementById('ef-save')).toBe(null);
    expect(document.getElementById('grid-status').textContent).toContain('Skrivebeskyttet');
    expect(await readRoute(fs, '30')).toBe(damaged30);
  });

  it('switches lines without asking, keeping the unsaved edits with their line', async () => {
    await selectRoute('20');
    typeKeys('0810');
    press('Enter');
    window.confirm = vi.fn(() => false);
    expect(await selectRoute('30')).toBe(true);
    expect(window.confirm).not.toHaveBeenCalled();
    expect(await selectRoute('20')).toBe(true);
    expect(app.dirty).toBe(true);
    expect(cellTime(0, 0)).toBe('0810');
  });

  it('creates a new route with a UUID as its ID and opens it', async () => {
    await newRoute(); // "Ny linje" in the Linjer menu
    await flush();
    expect(app.activeRoute).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(await readRoute(fs, /** @type {string} */ (app.activeRoute))).toContain('#RUT;-1;;');
    expect(app.routeState.mode).toBe('');
  });

});

const cellTime = (r, c) => document.querySelector(`[data-r="${r}"][data-c="${c}"]`)?.textContent;

describe('route editor — review fixes', () => {
  it('keeps edits made while a save is running as unsaved', async () => {
    await selectRoute('20');
    typeKeys('0800');
    press('Enter');
    /** @type {(value?: any) => void} */
    let release = () => {};
    const write = fs.writeBytes;
    fs.writeBytes = async (p, b) => { await new Promise((r) => { release = r; }); return write(p, b); };
    document.getElementById('ef-save').click();
    press('ArrowUp');
    typeKeys('0915');
    press('Enter');
    fs.writeBytes = write;
    release();
    await flush();
    await flush();
    expect(await readRoute(fs, '20')).toContain('#TRC;0;0800;');
    expect(app.dirty).toBe(true);
  });

  it('F7 opens the note box for the cell: text only, Ctrl+Enter applies, and it is saved as #FOT', async () => {
    await selectRoute('20');
    press('F7');
    const box = /** @type {HTMLElement} */ (document.querySelector('.float-box'));
    expect(box.querySelector('.note-text')).not.toBeNull();
    expect(box.textContent).not.toContain('unntak'); // no date exceptions here any more
    const text = /** @type {HTMLTextAreaElement} */ (box.querySelector('.note-text'));
    text.value = 'Bytt buss';
    text.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }));
    expect(document.querySelector('.float-box')).toBeNull();
    expect(grid.cols[0].cells[0].note).toBe('Bytt buss');
    document.getElementById('ef-save').click();
    await flush();
    expect(await readRoute(fs, '20')).toContain('#FOT;0;0;Bytt buss;nob');
  });

  it('refuses to save a route that would be damaged, and says so', async () => {
    await selectRoute('20');
    grid.cols[0].dates = [{ from: '2026', to: '2026', on: false }]; // not a date: the file would be damaged
    const before = await readRoute(fs, '20');
    typeKeys('0800');
    press('Enter');
    document.getElementById('ef-save').click();
    await flush();
    expect(await readRoute(fs, '20')).toBe(before);
    expect(app.dirty).toBe(true);
    expect(/** @type {HTMLDialogElement} */ (document.getElementById('msg-dlg')).open).toBe(true);
  });

  it('closes the note editor when another route opens', async () => {
    await selectRoute('20');
    press('F7');
    expect(document.querySelector('.float-box')).not.toBeNull();
    await selectRoute('30');
    expect(document.querySelector('.float-box')).toBeNull();
  });

  it('keeps a half-typed time when switching lines', async () => {
    await selectRoute('20');
    typeKeys('0930');
    expect(await selectRoute('30')).toBe(true);
    expect(await selectRoute('20')).toBe(true);
    expect(cellTime(0, 0)).toBe('0930');
    expect(app.dirty).toBe(true);
  });

  it('keeps a half-typed time when switching period', async () => {
    await selectRoute('20');
    typeKeys('0930');
    const choose = (/** @type {number} */ id) => {
      const sel = /** @type {HTMLSelectElement} */ (document.getElementById('sel-period')); // redrawn on every switch
      sel.value = String(id);
      sel.dispatchEvent(new Event('change'));
    };
    choose(app.routeState.periods[1].id);
    choose(app.routeState.periods[0].id);
    expect(cellTime(0, 0)).toBe('0930');
  });

});

describe('organisation pickers', () => {
  beforeEach(async () => {
    const sek = ['#SEK;NOG:Authority:aaaaaaaaaa1;Eksempel fylkeskommune;1;0;0;0', '#SEK;NOG:Operator:bbbbbbbbbb2;Eksempel Buss AS;0;1;0;0', '#SEK;TST:Operator:9;Gammel;0;1;0;0'].join('\r\n') + '\r\n';
    const text = route20.replace(/^#SEK;.*\r\n/gm, '').replace('#TRA;', sek + '#TRA;').replace(';20;', ';70;');
    await writeRoute(fs, '70', text);
    await openFs(fs);
    /** @type {any} */ (document.getElementById('check-dlg')).close();
    app.orgRegister = { companies: registerCompanies(), fetchedAt: 'x' };
    await selectRoute('70');
  });

  it('picking an operator replaces every operator on the line and adds the company to the project copy', async () => {
    // route has two operators: NOG:Operator:bbbbbbbbbb2 and TST:Operator:9
    document.getElementById('ef-pick-operator')?.querySelector('.org-pick-btn')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const input = /** @type {HTMLInputElement} */ (document.querySelector('.org-pick-pop .org-pick-search'));
    input.value = 'Fjord';
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await flush();
    expect(app.routeState.sek.filter((/** @type {any} */ s) => s.isOperator).map((/** @type {any} */ s) => s.orgId)).toEqual(['NOG:Operator:ddddddddd4']);
    expect(app.dirty).toBe(true);
    expect(JSON.parse(await readText(fs, 'data/orgs.json')).companies.map((/** @type {any} */ c) => c.name)).toContain('Fjord AS');
  });

  it('offers to remove extra organisations of a role', async () => {
    // same two-operator route
    expect(document.querySelector('.ef-org-extra')?.textContent).toContain('2 operatører');
    /** @type {HTMLElement} */ (document.querySelector('.ef-org-extra-x')).click();
    expect(app.routeState.sek.filter((/** @type {any} */ s) => s.isOperator)).toHaveLength(1);
  });

  it('marks an organisation that is not in the register', async () => {
    // same two-operator route, but the first operator removed from the register
    app.orgRegister = { companies: registerCompanies().filter((c) => c.name !== 'Eksempel Buss AS'), fetchedAt: 'x' };
    refreshAll();
    expect(document.getElementById('ef-pick-operator')?.classList.contains('invalid')).toBe(true);
  });

  it('never overwrites an unreadable organisation file when picking', async () => {
    app.orgsError = 'unreadable';
    const before = await readText(fs, 'data/orgs.json');
    // pick Fjord AS as operator as in the first test
    document.getElementById('ef-pick-operator')?.querySelector('.org-pick-btn')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const input = /** @type {HTMLInputElement} */ (document.querySelector('.org-pick-pop .org-pick-search'));
    input.value = 'Fjord';
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await flush();
    expect(await readText(fs, 'data/orgs.json')).toBe(before);
  });
});
describe('line header', () => {
  it('shows the mode as an icon and changes mode and submode through the menu', async () => {
    await selectRoute('20');
    const tile = /** @type {HTMLElement} */ (document.getElementById('rh-mode-tile'));
    expect(tile.querySelector('svg.mode-icon')).not.toBe(null);
    tile.click();
    /** @type {HTMLElement} */ (document.querySelector('.mode-menu .mode-item[data-mode="coach"]')).click();
    /** @type {HTMLElement} */ (document.querySelector('.mode-menu .mode-sub[data-sub="nationalCoach"]')).click();
    expect([app.routeState.mode, app.routeState.submode]).toEqual(['coach', 'nationalCoach']);
    expect(app.dirty).toBe(true);
    expect(document.getElementById('rh-mode-tile')?.title).toContain('Langdistansebuss');
  });

  it('edits public code, private code and branding', async () => {
    app.brandings = [{ id: 'TST:Branding:b', name: 'Kystekspressen', shortName: '', description: '', url: '', imageUrl: '' }];
    await selectRoute('20');
    const set = (/** @type {string} */ id, /** @type {string} */ v) => { const el = /** @type {any} */ (document.getElementById(id)); el.value = v; el.dispatchEvent(new Event('change')); };
    set('rh-public', 'X20');
    set('rh-private', '1008');
    set('rh-branding', 'TST:Branding:b');
    expect([app.routeState.publicCode, app.routeState.privateCode, app.routeState.brandingId]).toEqual(['X20', '1008', 'TST:Branding:b']);
  });

  it('puts the organisation pickers in the header, not the footer', async () => {
    await selectRoute('20');
    expect(document.getElementById('rh-orgs')?.querySelector('#ef-pick-operator')).not.toBe(null);
    expect(document.getElementById('edit-footer')?.querySelector('.org-pick')).toBe(null);
  });

  it('disables every header control on a read-only route', async () => {
    await selectRoute('30');
    for (const id of ['rh-name', 'rh-public', 'rh-private', 'rh-branding', 'rh-mode-tile']) {
      expect(/** @type {any} */ (document.getElementById(id)).disabled, id).toBe(true);
    }
  });
});


describe('the line name (user test 2026-10-16)', () => {
  const name = () => /** @type {HTMLInputElement} */ (document.getElementById('rh-name'));

  it('is blank with no example text, and outlined in red after a save while empty', async () => {
    await selectRoute('20');
    expect(name().placeholder).toBe('');
    expect(name().classList.contains('missing')).toBe(false);
    name().value = '';
    name().dispatchEvent(new Event('change'));
    document.getElementById('ef-save')?.click();
    await flush(); await flush();
    expect(name().classList.contains('missing')).toBe(true);
    name().value = 'Florø – Eikefjord';
    name().dispatchEvent(new Event('change'));
    expect(name().classList.contains('missing')).toBe(false);
  });

  it('offers, on right-click, a name made from the bold stops', async () => {
    await selectRoute('20');
    grid.stops.forEach((s) => { s.bold = false; });
    const last = grid.stops.length - 1;
    grid.stops[0].bold = true;
    grid.stops[last].bold = true;
    name().dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
    const item = /** @type {HTMLElement} */ (document.querySelector('.map-ctx button'));
    expect(item.textContent).toBe('Lag navn fra rutetabellen');
    item.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    // a plain hyphen, no spaces: what anyone can type (user test 2026-10-17)
    expect(app.routeState.routeName).toBe(`${grid.stops[0].name}-${grid.stops[last].name}`);
    expect(name().value).toBe(app.routeState.routeName);
    expect(app.dirty).toBe(true);
  });

  it('also offers Copy line ID, which copies the file name (the UUID) to the clipboard', async () => {
    await selectRoute('20');
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    name().dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
    const items = [...document.querySelectorAll('.map-ctx button')];
    expect(items.map((b) => b.textContent)).toEqual(['Lag navn fra rutetabellen', 'Kopier linje-ID']);
    items[1].dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    expect(writeText).toHaveBeenCalledWith('20');
    expect(document.querySelector('.map-ctx')).toBeNull();
  });
});

describe('the status strip (2.8): context → info', () => {
  const info = () => document.getElementById('sb-info')?.textContent;

  it('shows the stops and duration of the trip column under the cursor, and no project, line count or ID', async () => {
    await selectRoute('20');
    expect(info()).toMatch(/^\d+ stopp · (\d+ t )?\d+ min$/);
    for (const id of ['sb-proj', 'sb-nroutes', 'sb-route']) expect(document.getElementById(id)).toBeNull();
    expect(document.getElementById('sb-save')?.textContent).toBe('Lagret');
  });

  it('clears when the cursor leaves the trip columns', async () => {
    await selectRoute('20');
    expect(info()).not.toBe('');
    press('ArrowLeft'); // from the first trip column into the stop column
    expect(info()).toBe('');
    press('ArrowRight'); // back to a time
    expect(info()).not.toBe('');
  });
});

describe('the first stop sets the line\'s mode (user 2026-10-18)', () => {
  const quay = (id, mode) => ({ quayId: id, publicCode: '1', stopPlaceId: 'NSR:StopPlace:1', stopPlaceName: id, mode, lat: 0, lon: 0 });

  it('gives a new line the mode of its first stop, without a submode', async () => {
    await newRoute();
    await flush();
    setStopOnRow(0, { quayId: 'NSR:Quay:1', name: 'Oslo S', info: quay('NSR:Quay:1', 'rail') });
    expect(app.routeState.mode).toBe('rail');
    expect(app.routeState.submode).toBe('');
    setStopOnRow(1, { quayId: 'NSR:Quay:2', name: 'Bussterminalen', info: quay('NSR:Quay:2', 'bus') });
    expect(app.routeState.mode).toBe('rail'); // only while the mode is not set
  });

  it('leaves a line that has a mode alone', async () => {
    await selectRoute('20');
    const before = app.routeState.mode;
    expect(before).toBeTruthy();
    setStopOnRow(0, { quayId: 'NSR:Quay:9', name: 'X', info: quay('NSR:Quay:9', before === 'rail' ? 'bus' : 'rail') });
    expect(app.routeState.mode).toBe(before);
  });
});

describe('small fixes 2026-10-18', () => {
  it('has a "new line" button in the line navigator, after the lines (38)', async () => {
    const list = /** @type {HTMLElement} */ (document.getElementById('route-list'));
    const add = /** @type {HTMLElement} */ (list.querySelector('.rl-add'));
    expect(add).not.toBeNull();
    expect(list.lastElementChild).toBe(add);
    const before = app.routes.length;
    add.click();
    await flush(); await flush();
    expect(app.routes.length).toBe(before + 1);
    expect(app.activeRoute).toMatch(/^[0-9a-f]{8}-/);
  });
});

describe('notes are one line (45)', () => {
  it('uses a one-line field, and Enter applies', async () => {
    await selectRoute('20');
    press('F7');
    const text = /** @type {HTMLInputElement} */ (document.querySelector('.float-box .note-text'));
    expect(text.tagName).toBe('INPUT');
    text.value = 'Bytt buss';
    text.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(document.querySelector('.float-box')).toBeNull();
    expect(grid.cols[0].cells[0].note).toBe('Bytt buss');
  });
});
