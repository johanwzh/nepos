// @vitest-environment jsdom
// Networks and groups of lines on the Lines list (backlog 132).
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadAppMarkup } from './dom-setup.js';

// the group controls are hidden (features.js); these tests cover the code that waits behind the flag
vi.mock('../../src/ui/features.js', async (orig) => ({ .../** @type {any} */ (await orig()), GROUPS_UI: true }));
import { app } from '../../src/ui/state.js';
import { initShell, setPage } from '../../src/ui/shell.js';
import { initNavigator } from '../../src/ui/navigator.js';
import { initProjectUi, openFs } from '../../src/ui/project-ui.js';
import { initGrid } from '../../src/ui/grid.js';
import { initFootnoteEditor } from '../../src/ui/footnote-editor.js';
import { initRouteEditor } from '../../src/ui/route-editor.js';
import { initLineTable, changeAuthority } from '../../src/ui/line-table.js';
import { resetListStates, resetGroupedStates } from '../../src/ui/list-view.js';
import { saveNetwork } from '../../src/ui/networks.js';
import { initListsPage } from '../../src/ui/lists-page.js';
import { createMemoryFs, readText } from '../../src/project/fs.js';
import { createProject } from '../../src/project/create.js';
import { writeRoute } from '../../src/project/routes.js';
import { writeCalendars } from '../../src/project/calendars-store.js';

const route = (/** @type {string} */ pub, /** @type {string} */ name, auth = 'TST:Authority:1') => [
  '#LEV;Test;TST', `#RUT;-1;${pub};${name};;1;`, '#EKS;1', '#OFF;1', `#SEK;${auth};Ruter;1;0;0;0`, '#SEK;TST:Operator:2;B;0;1;0;0', '#CUR;neposcoin;1', '#TRA;A - B',
  '#PER;;;;;;', '#KAL;cal-new', '#TAB;0;;;;', '#TUR;0;D;0;0;0;0',
  '#TRL;0;NSR:Quay:1;A;34;0;-1;-1;34;-1', '#TRC;0;0700;0;0;0;0;0',
  '#TRL;1;NSR:Quay:2;B;34;0;-1;-1;34;-1', '#TRC;0;0710;0;0;0;0;0',
].join('\r\n') + '\r\n';

const rows = () => /** @type {HTMLElement[]} */ ([...document.querySelectorAll('#lists-root [data-kind="line"] .lv-row')]);
const rowOf = (/** @type {string} */ id) => /** @type {HTMLElement} */ (rows().find((r) => r.dataset.id === id));
const btn = (/** @type {string} */ id) => /** @type {HTMLButtonElement} */ (document.getElementById(id));
const click = (/** @type {HTMLElement} */ el) => el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
const chips = (/** @type {string} */ id, /** @type {string} */ kind) => [...rowOf(id).querySelectorAll(kind === 'net' ? '.ic-network' : '.nt-chip.grp')].map((c) => c.textContent);
const type = (/** @type {string} */ id, /** @type {string} */ v) => { const el = /** @type {HTMLInputElement} */ (document.getElementById(id)); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
const company = (/** @type {string} */ id, name = 'Ruter') => /** @type {any} */ ({ organisationId: id, name, legalName: '', tradingName: '', companyNumber: '', authority: { id, version: '1', contact: { email: '', phone: '', url: '' }, alias: '' }, operator: null });
const NET = '9a1b2c3d-0000-4000-8000-000000000001';

let wired = false;
/** @type {import('../../src/project/fs.js').ProjectFs} */ let fs;
beforeEach(async () => {
  resetListStates(); resetGroupedStates();
  loadAppMarkup();
  initShell();
  setPage('edit');
  initNavigator();
  await initProjectUi({ restoreLast: false });
  if (!wired) { initGrid(); initFootnoteEditor(); wired = true; }
  initRouteEditor();
  initLineTable(); initListsPage();
  window.confirm = vi.fn(() => true);
  fs = createMemoryFs();
  await createProject(fs, { name: 'Test', codespace: 'TST' });
  await writeCalendars(fs, [{ id: 'cal-new', name: 'Ny', ranges: [['20990101', '20991231']] }]);
  await writeRoute(fs, 'a', route('10', 'Bergen'));
  await writeRoute(fs, 'b', route('2', 'Alta'));
  await writeRoute(fs, 'c', route('33', 'Drammen', 'TST:Authority:2'));
  await openFs(fs);
  /** @type {any} */ (document.getElementById('check-dlg')).close();
  app.orgs = [company('TST:Authority:1'), company('TST:Authority:2', 'Skyss')];
  app.networks = new Map();
  setPage('lists');
});

describe('networks on the Lines list', () => {
  it('a new network from the tools goes on the selected lines and shows as a chip in the Authority column', () => {
    click(rowOf('a'));
    click(btn('lt-new-net'));
    type('nt-name', 'Bybane'); type('nt-code', 'BB');
    click(btn('nt-save')); setPage('lists');
    expect(chips('a', 'net')).toEqual(['BB']);
    expect(chips('b', 'net')).toEqual([]);
    expect(/** @type {any} */ (app.drafts.get('a')).network).toMatchObject({ name: 'Bybane', code: 'BB', authorityId: 'TST:Authority:1' });
  });

  it('the OK button waits for a name and a short code; a used code is warned about', () => {
    click(rowOf('a')); click(btn('lt-new-net'));
    expect(btn('nt-save').disabled).toBe(true);
    type('nt-name', 'Bybane'); type('nt-code', 'BB');
    expect(btn('nt-save').disabled).toBe(false);
    click(btn('nt-save')); setPage('lists');
    click(rowOf('b')); click(btn('lt-new-net'));
    type('nt-name', 'Annen'); type('nt-code', 'bb');
    expect(/** @type {HTMLElement} */ (document.getElementById('nt-dup')).hidden).toBe(false);
    click(btn('nt-discard'));
  });

  it('a chip opens the same dialog to edit or delete; deleting takes the network off its lines', () => {
    click(rowOf('a')); click(btn('lt-new-net'));
    type('nt-name', 'Bybane'); type('nt-code', 'BB'); click(btn('nt-save')); setPage('lists');
    click(/** @type {HTMLElement} */ (rowOf('a').querySelector('.ic-network')));
    expect(/** @type {HTMLInputElement} */ (document.getElementById('nt-name')).value).toBe('Bybane');
    type('nt-code', 'BYB'); click(btn('nt-save')); setPage('lists');
    expect(chips('a', 'net')).toEqual(['BYB']);
    click(/** @type {HTMLElement} */ (rowOf('a').querySelector('.ic-network')));
    click(btn('nt-del'));
    expect(window.confirm).toHaveBeenCalled();
    setPage('lists');
    expect(chips('a', 'net')).toEqual([]);
  });

  it('a network only takes lines of its own Authority', () => {
    click(rowOf('a')); click(btn('lt-new-net'));
    type('nt-name', 'Bybane'); type('nt-code', 'BB'); click(btn('nt-save')); setPage('lists');
    click(rowOf('c'));
    const pick = /** @type {HTMLSelectElement} */ (document.getElementById('lt-set-net'));
    pick.value = [...pick.options].find((o) => o.textContent?.includes('BB'))?.value ?? '';
    pick.dispatchEvent(new Event('change', { bubbles: true }));
    expect(chips('c', 'net')).toEqual([]);
    // the picker only offers Networks of the selected lines' Authority
    expect([...pick.options].some((o) => o.textContent?.includes('BB'))).toBe(false);
  });

  it('changing the Authority asks whether the network moves too; no marks the line invalid, yes moves the network', () => {
    app.networks.set(NET, { id: NET, name: 'Bybane', code: 'BB', authorityId: 'TST:Authority:1', colour: '' });
    click(rowOf('a')); click(btn('lt-new-net')); click(btn('nt-discard')); setPage('lists');
    const apply = /** @type {HTMLSelectElement} */ (document.getElementById('lt-set-net'));
    apply.value = NET; apply.dispatchEvent(new Event('change', { bubbles: true }));
    expect(chips('a', 'net')).toEqual(['BB']);
    window.confirm = vi.fn(() => false);
    changeAuthority(['a'], company('TST:Authority:2', 'Skyss'));
    expect(window.confirm).toHaveBeenCalled();
    expect(rowOf('a').querySelector('.ic-bad')).not.toBeNull();
    expect(/** @type {any} */ (document.getElementById('msg-dlg')).open).toBe(true);
    window.confirm = vi.fn(() => true);
    changeAuthority(['a'], company('TST:Authority:1'));
    expect(rowOf('a').querySelector('.ic-bad')).toBeNull();
    changeAuthority(['a'], company('TST:Authority:2', 'Skyss'));
    expect(rowOf('a').querySelector('.ic-bad')).toBeNull();
    expect(/** @type {any} */ (app.drafts.get('a')).network.authorityId).toBe('TST:Authority:2');
  });
});

describe('groups of lines on the Lines list', () => {
  it('a new group gets the selected lines, shows its code in the name column and is saved at once', async () => {
    click(rowOf('a')); rowOf('b').dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
    click(btn('lt-new-grp'));
    type('nt-name', 'Nattlinjer'); type('nt-code', 'NATT'); type('nt-pog', 'Night lines');
    expect(document.getElementById('nt-pog-as')?.textContent).toContain('nightLines');
    click(btn('nt-ok'));
    expect(chips('a', 'grp')).toEqual(['NATT']);
    expect(chips('b', 'grp')).toEqual(['NATT']);
    expect(chips('c', 'grp')).toEqual([]);
    await new Promise((r) => setTimeout(r, 30));
    const saved = JSON.parse(/** @type {string} */ (await readText(fs, 'data/groups-of-lines.json')));
    expect(saved).toEqual([expect.objectContaining({ name: 'Nattlinjer', code: 'NATT', pog: 'nightLines', lines: expect.arrayContaining(['a', 'b']) })]);
  });

  it('a line can be in several groups, and leave one', () => {
    for (const [n, c] of [['Natt', 'N'], ['Ekspress', 'E']]) {
      click(rowOf('a')); click(btn('lt-new-grp')); type('nt-name', n); type('nt-code', c); click(btn('nt-ok'));
    }
    expect(chips('a', 'grp')).toEqual(['N', 'E']);
    const rem = /** @type {HTMLSelectElement} */ (document.getElementById('lt-rem-grp'));
    rem.value = app.groups[0].id; rem.dispatchEvent(new Event('change', { bubbles: true }));
    expect(chips('a', 'grp')).toEqual(['E']);
  });
});

describe('the Networks group of the Lists tab', () => {
  const group = () => /** @type {HTMLElement} */ (document.querySelector('#lists-root .lv-group[data-kind="network"]'));
  const netRows = () => /** @type {HTMLElement[]} */ ([...group().querySelectorAll('.lv-row')]);
  const bybane = () => ({ id: NET, name: 'Bybane', code: 'BB', authorityId: 'TST:Authority:1', colour: '#336699' });

  it('is the last group, with each network, its authority and how many lines carry it', () => {
    app.networks = new Map([[NET, bybane()]]);
    setPage('edit'); setPage('lists');
    expect([...document.querySelectorAll('#lists-root .lv-group')].map((g) => /** @type {HTMLElement} */ (g).dataset.kind).pop()).toBe('network');
    expect(group().querySelector('.lv-gcount')?.textContent).toBe('1');
    expect(netRows()).toHaveLength(1);
    expect(netRows()[0].querySelector('.lv-c-name')?.textContent).toContain('Bybane');
    expect(netRows()[0].querySelector('.lv-c-authority')?.textContent).toBeTruthy();
    expect(netRows()[0].querySelector('.lv-c-lines')?.textContent).toBe('0');
  });

  it('opens the network in the Editor on a double-click, and Edit does the same', () => {
    app.networks = new Map([[NET, bybane()]]);
    setPage('edit'); setPage('lists');
    netRows()[0].dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(app.editorKind).toBe('network');
    expect(/** @type {HTMLInputElement} */ (document.getElementById('nt-name')).value).toBe('Bybane');
    setPage('lists');
    app.editorKind = 'line';
    click(netRows()[0]);
    click(btn('nw-edit'));
    expect(app.editorKind).toBe('network');
  });

  it('deletes a network after asking', () => {
    app.networks = new Map([[NET, bybane()]]);
    setPage('edit'); setPage('lists');
    click(netRows()[0]);
    click(btn('nw-del'));
    expect(window.confirm).toHaveBeenCalledTimes(1);
    expect(app.networks.size).toBe(0);
    expect(netRows()).toHaveLength(0);
  });
});

describe('the network editor in the Editor (2.8 step 6)', () => {
  const bybane = () => ({ id: NET, name: 'Bybane', code: 'BB', authorityId: 'TST:Authority:1', colour: '#336699' });

  it('opens from the navigator, a line chip and the New menu; a new network is an unsaved draft until applied', () => {
    app.networks = new Map([[NET, bybane()]]);
    click(rowOf('a')); click(btn('lt-new-net')); // a draft in the Editor
    expect(app.editorKind).toBe('network');
    expect(app.networkDrafts.size).toBe(1);
    expect(document.querySelector('#nt-save')).not.toBeNull();
    expect(/** @type {HTMLButtonElement} */ (btn('nt-save')).disabled).toBe(true);
    click(btn('nt-discard'));
    expect(app.networkDrafts.size).toBe(0);
    expect(app.editorKind).toBe('line');
    // the New menu
    click(btn('nav-new'));
    /** @type {HTMLElement} */ (document.querySelector('.nav-new-menu [data-kind="network"]')).click();
    expect(app.editorKind).toBe('network');
    expect(app.networkDrafts.size).toBe(1);
    click(btn('nt-discard'));
    // the network of a line, from its chip
    app.drafts.clear();
    click(rowOf('a')); click(btn('lt-new-net'));
    type('nt-name', 'Bybane2'); type('nt-code', 'B2'); click(btn('nt-save')); setPage('lists');
    click(/** @type {HTMLElement} */ (rowOf('a').querySelector('.ic-network')));
    expect(app.editorKind).toBe('network');
    expect(/** @type {HTMLInputElement} */ (document.getElementById('nt-name')).value).toBe('Bybane2');
  });

  it('an edit is an unapplied draft with the unsaved dot; Apply puts it on the lines, Discard drops it', () => {
    app.networks = new Map([[NET, bybane()]]);
    app.networkSelected = NET; app.editorKind = 'network';
    setPage('edit');
    expect(/** @type {HTMLButtonElement} */ (btn('nt-save')).disabled).toBe(true); // nothing changed: nothing to save
    expect(btn('nt-save').textContent).toBe('Lagret');
    type('nt-code', 'BYB');
    expect(/** @type {HTMLButtonElement} */ (btn('nt-save')).disabled).toBe(false);
    expect(btn('nt-save').textContent).toBe('Lagre');
    expect(app.networkDrafts.get(NET)).toMatchObject({ code: 'BYB' });
    expect(document.querySelector('#edit-other .n-unsaved')).not.toBeNull();
    click(btn('nt-discard'));
    expect(app.networkDrafts.size).toBe(0);
    expect(/** @type {HTMLInputElement} */ (document.getElementById('nt-code')).value).toBe('BB');
    type('nt-code', 'BYB'); click(btn('nt-save'));
    expect(app.networks.get(NET)?.code).toBe('BYB');
    expect(app.networkDrafts.size).toBe(0);
  });

  it('has no colour field: an old colour is kept when the network is saved, a new network has none', () => {
    app.networks = new Map([[NET, bybane()]]);
    app.networkSelected = NET; app.editorKind = 'network';
    setPage('edit');
    expect(document.querySelector('#edit-other #nt-colour, #edit-other .re-swatch')).toBeNull();
    type('nt-code', 'BYB'); click(btn('nt-save'));
    expect(app.networks.get(NET)?.colour).toBe('#336699');
    click(rowOf('a')); click(btn('lt-new-net'));
    type('nt-name', 'Ny'); type('nt-code', 'NY'); click(btn('nt-save'));
    expect([...app.networks.values()].find((n) => n.code === 'NY')?.colour).toBe('');
  });

  it('lists the lines that carry the network; a click opens the line', async () => {
    app.networks = new Map([[NET, bybane()]]);
    setPage('lists'); click(rowOf('a'));
    const pick = /** @type {HTMLSelectElement} */ (document.getElementById('lt-set-net'));
    pick.value = NET; pick.dispatchEvent(new Event('change', { bubbles: true }));
    app.networkSelected = NET; app.editorKind = 'network';
    setPage('edit');
    const lines = [...document.querySelectorAll('#edit-other .used-by-row .ic-line')];
    expect(lines).toHaveLength(1);
    expect(/** @type {HTMLElement} */ (lines[0]).dataset.id).toBe('a');
    /** @type {HTMLElement} */ (lines[0]).click();
    await vi.waitFor(() => expect(app.editorKind).toBe('line'));
    expect(app.activeRoute).toBe('a');
  });

  it('says so when no line carries the network, and Delete asks and returns to the line', () => {
    app.networks = new Map([[NET, bybane()]]);
    app.networkSelected = NET; app.editorKind = 'network';
    setPage('edit');
    expect(document.querySelector('#edit-other .used-by')?.textContent).toContain('Ikke brukt av noen linje');
    click(btn('nt-del'));
    expect(window.confirm).toHaveBeenCalled();
    expect(app.networks.size).toBe(0);
    expect(app.editorKind).toBe('line');
  });

  it('the navigator lists a draft with the unsaved dot', () => {
    click(rowOf('a')); click(btn('lt-new-net'));
    type('nt-name', 'Ny'); type('nt-code', 'NY');
    const row = [...document.querySelectorAll('.nav-row, .nav-item')].find((r) => /** @type {HTMLElement} */ (r).dataset.kind === 'network');
    expect(row?.querySelector('.n-unsaved')).not.toBeNull();
    expect(row).toBeDefined();
  });
});

describe('the Networks group has a Code column with the pill (2.8.1 step 7b)', () => {
  it('shows the network chip in the Code column', () => {
    saveNetwork({ id: 'n1', name: 'Bybane', code: 'BB', authorityId: 'TST:Authority:1', colour: '#2e8b57' }, ['a']);
    setPage('lists');
    expect(document.querySelector('#lists-root [data-kind="network"] .lv-row .lv-c-code .ic-network')?.textContent).toBe('BB');
  });
});
