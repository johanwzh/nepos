// @vitest-environment jsdom
// A table set's own submode and operator in its Edit dialog, and the tab: the submode menu shows only the submodes of the
// line's mode, the operator is picked like the line's, and a set that differs shows its submode's icon on the tab.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadAppMarkup, flush } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell, refreshAll } from '../../src/ui/shell.js';
import { initRouteList } from '../../src/ui/route-list.js';
import { initProjectUi, openFs } from '../../src/ui/project-ui.js';
import { initGrid } from '../../src/ui/grid.js';
import { initFootnoteEditor } from '../../src/ui/footnote-editor.js';
import { initRouteEditor, selectRoute } from '../../src/ui/route-editor.js';
import { initTableSetTabs } from '../../src/ui/table-set-tabs.js';
import { goToProblem } from '../../src/ui/problem-nav.js';
import { createMemoryFs, readText } from '../../src/project/fs.js';
import { createProject } from '../../src/project/create.js';
import { writeRoute } from '../../src/project/routes.js';
import { sample } from '../fixtures/sample-project.js';
import { registerCompanies, projectCopy } from '../fixtures/orgs.js';

let wired = false;
const tabs = () => [...document.querySelectorAll('.ts-tab')];
const dlg = () => /** @type {any} */ (document.getElementById('tse-dlg'));
const el = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));
const set0 = () => app.routeState.tableSets[0];
const openEdit = (i = 0) => tabs()[i].dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
const menuRows = () => [...document.querySelectorAll('.mode-menu .mode-sub')];
const pickSub = (/** @type {string} */ sub) => /** @type {HTMLElement} */ (menuRows().find((r) => /** @type {HTMLElement} */ (r).dataset.sub === sub)).click();
const orgRows = () => [...document.querySelectorAll('.org-pick-pop .org-pick-row')];
const pickOrg = (/** @type {string} */ name) => /** @type {HTMLElement} */ (orgRows().find((r) => r.querySelector('b')?.textContent === name)).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));

beforeEach(async () => {
  loadAppMarkup();
  initShell();
  initRouteList();
  await initProjectUi({ restoreLast: false });
  if (!wired) { initGrid(); initFootnoteEditor(); wired = true; }
  initRouteEditor();
  initTableSetTabs();
  window.confirm = vi.fn(() => true);
  const fs = createMemoryFs();
  await createProject(fs, { name: 'Test', codespace: 'TST' });
  await writeRoute(fs, '10', sample.routes[0].text);
  await openFs(fs);
  /** @type {any} */ (document.getElementById('check-dlg')).close();
  await selectRoute('10');
  // a local bus line, with the project's organisations and the register
  Object.assign(app.routeState, { mode: 'bus', submode: 'localBus' });
  Object.assign(app, { orgs: projectCopy(), orgsError: null, orgRegister: { companies: registerCompanies(), fetchedAt: 'x' }, orgRegisterStatus: 'ok' });
  refreshAll();
});

describe("a table set's own submode in its Edit dialog", () => {
  it('starts as the line\'s, named in the button, and keeps nothing on OK', () => {
    openEdit();
    expect(dlg().open).toBe(true);
    expect(el('tse-sub').textContent).toContain('Lokalbuss');
    el('tse-ok').click();
    expect(set0().submode ?? '').toBe('');
    expect(set0().operator ?? '').toBe('');
  });

  it('offers only the line\'s mode\'s submodes, with the line\'s first, inside the dialog', () => {
    openEdit();
    el('tse-sub').click();
    const menu = /** @type {HTMLElement} */ (document.querySelector('.mode-menu'));
    expect(dlg().contains(menu)).toBe(true); // a modal dialog hides what sits outside it
    expect(document.querySelectorAll('.mode-menu .mode-item')).toHaveLength(0); // no other modes
    const subs = menuRows().map((r) => /** @type {HTMLElement} */ (r).dataset.sub);
    expect(subs[0]).toBe('');
    expect(subs).toContain('schoolBus');
    expect(subs).not.toContain('nightRail');
    expect(menuRows()[0].textContent).toContain('Lokalbuss'); // "same as the line (local bus)"
  });

  it('stores the chosen submode, shows its icon and name on the tab, and Cancel stores nothing', () => {
    openEdit();
    el('tse-sub').click();
    pickSub('schoolBus');
    expect(document.querySelector('.mode-menu')).toBeNull();
    expect(el('tse-sub').textContent).toContain('Skolebuss');
    el('tse-cancel').click();
    expect(set0().submode ?? '').toBe('');
    openEdit();
    el('tse-sub').click();
    pickSub('schoolBus');
    el('tse-ok').click();
    expect(set0().submode).toBe('schoolBus');
    const icon = tabs()[0].querySelector('.ts-sub');
    expect(icon?.querySelector('svg.mode-icon')).not.toBeNull();
    expect(icon?.getAttribute('title')).toBe('Skolebuss');
    expect(tabs()[1].querySelector('.ts-sub')).toBeNull(); // the other set is the line's
  });

  it('choosing "same as the line" stores none, and the tab has no icon; the line\'s own submode is not a row of its own', () => {
    set0().submode = 'schoolBus';
    refreshAll();
    openEdit();
    expect(el('tse-sub').textContent).toContain('Skolebuss');
    el('tse-sub').click();
    expect(menuRows().map((r) => /** @type {HTMLElement} */ (r).dataset.sub)).not.toContain('localBus');
    pickSub('');
    el('tse-ok').click();
    expect(set0().submode).toBe('');
    expect(tabs()[0].querySelector('.ts-sub')).toBeNull();
  });

  it('a set that has the line\'s own submode counts as the line\'s, and is saved so', () => {
    set0().submode = 'localBus';
    refreshAll();
    expect(tabs()[0].querySelector('.ts-sub')).toBeNull();
    openEdit();
    expect(el('tse-sub').textContent).toContain('Som linjen');
    el('tse-ok').click();
    expect(set0().submode).toBe('');
  });

  it('shows the submode of an older, odd line in the list, so the user can see and change it', () => {
    set0().submode = 'postBus';
    openEdit();
    el('tse-sub').click();
    expect(menuRows().map((r) => /** @type {HTMLElement} */ (r).dataset.sub)).toContain('postBus');
  });

  it('cannot be chosen while the line has no mode, and says why', () => {
    Object.assign(app.routeState, { mode: '', submode: '' });
    openEdit();
    expect(/** @type {HTMLButtonElement} */ (el('tse-sub')).disabled).toBe(true);
  });

  it('closes the menu on Escape without closing the dialog', () => {
    openEdit();
    el('tse-sub').click();
    const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    el('tse-sub').dispatchEvent(esc);
    expect(document.querySelector('.mode-menu')).toBeNull();
    expect(esc.defaultPrevented).toBe(true); // so the browser does not close the dialog with it
    expect(dlg().open).toBe(true);
  });
});

describe("a table set's own operator in its Edit dialog", () => {
  it('names the line\'s operator as the default', () => {
    app.routeState.sek = [{ orgId: 'NOG:Operator:bbbbbbbbbb2', isAuthority: false, isOperator: true, name: 'Eksempel Buss AS' }];
    openEdit();
    expect(el('tse-op').textContent).toContain('Eksempel Buss AS');
    expect(el('tse-op-clear').hidden).toBe(true);
  });

  it('picks an operator from the project and the register, inside the dialog, and stores it on OK', async () => {
    openEdit();
    /** @type {HTMLElement} */ (el('tse-op').querySelector('.org-pick-btn')).click();
    expect(dlg().contains(document.querySelector('.org-pick-pop'))).toBe(true);
    expect(orgRows().map((r) => r.querySelector('b')?.textContent).sort()).toEqual(['Eksempel Buss AS', 'Fjord AS']); // operators only
    pickOrg('Fjord AS');
    expect(el('tse-op').textContent).toContain('Fjord AS');
    expect(el('tse-op-clear').hidden).toBe(false);
    expect(set0().operator ?? '').toBe(''); // not yet
    el('tse-ok').click();
    expect(set0().operator).toBe('NOG:Operator:ddddddddd4');
    // the project's own list gets the organisation, as when the line's operator is picked
    expect(app.orgs.map((c) => c.operator?.id)).toContain('NOG:Operator:ddddddddd4');
    await flush();
    expect(JSON.parse(/** @type {string} */ (await readText(app.fs, 'data/orgs.json'))).companies.map((/** @type {any} */ c) => c.operator?.id)).toContain('NOG:Operator:ddddddddd4');
  });

  it('Cancel after a pick changes nothing, not even the project\'s list', () => {
    openEdit();
    /** @type {HTMLElement} */ (el('tse-op').querySelector('.org-pick-btn')).click();
    pickOrg('Fjord AS');
    el('tse-cancel').click();
    expect(set0().operator ?? '').toBe('');
    expect(app.orgs.map((c) => c.operator?.id)).not.toContain('NOG:Operator:ddddddddd4');
  });

  it('goes back to the line\'s operator with the clear button', () => {
    set0().operator = 'NOG:Operator:ddddddddd4';
    openEdit();
    expect(el('tse-op').textContent).toContain('Fjord AS');
    el('tse-op-clear').click();
    expect(el('tse-op-clear').hidden).toBe(true);
    el('tse-ok').click();
    expect(set0().operator).toBe('');
  });

  it('marks an operator the register does not know', () => {
    set0().operator = 'NOG:Operator:zzzzzzzzz9';
    openEdit();
    expect(el('tse-op').querySelector('.org-pick')?.classList.contains('invalid')).toBe(true);
  });

  it('shows the set\'s operator in the tab\'s tooltip, also when the submode is the line\'s', () => {
    set0().operator = 'NOG:Operator:ddddddddd4';
    refreshAll();
    expect(tabs()[0].getAttribute('title')).toContain('Fjord AS');
    expect(tabs()[1].getAttribute('title')).toBeNull();
  });
});

describe('the problem list', () => {
  it('opens the table set\'s Edit dialog for a submode or operator problem', () => {
    for (const code of ['set-submode', 'set-operator']) {
      dlg().close?.();
      goToProblem({ level: 'error', code, route: '10', detail: 'x', where: { tableSet: set0().name, period: '', setId: set0().id } });
      expect(dlg().open, code).toBe(true);
    }
  });
});

describe('closing and read-only', () => {
  it('a menu or list left open does not stay in the dialog when it closes (the keyboard can close it without a click outside)', () => {
    // jsdom's stand-in for close() fires no close event; a browser does
    const closeDialog = () => { dlg().close(); dlg().dispatchEvent(new Event('close')); };
    openEdit();
    el('tse-sub').click();
    expect(dlg().querySelector('.mode-menu')).not.toBeNull();
    closeDialog();
    expect(document.querySelector('.mode-menu')).toBeNull();
    openEdit();
    /** @type {HTMLElement} */ (el('tse-op').querySelector('.org-pick-btn')).click();
    expect(dlg().querySelector('.org-pick-pop')).not.toBeNull();
    closeDialog();
    expect(document.querySelector('.org-pick-pop')).toBeNull();
    openEdit();
    expect(document.querySelector('.mode-menu, .org-pick-pop')).toBeNull();
  });

  it('a problem on a read-only line does not open the dialog (it could not be saved)', () => {
    /** @type {any} */ (app.routes.find((r) => r.code === '10')).status = 'damaged';
    goToProblem({ level: 'error', code: 'set-submode', route: '10', detail: 'x', where: { tableSet: set0().name, period: '', setId: set0().id } });
    expect(dlg().open).toBe(false);
  });

  it('the tab\'s tooltip leaves out an operator that is the line\'s own', () => {
    app.routeState.sek = [{ orgId: 'NOG:Operator:bbbbbbbbbb2', isAuthority: false, isOperator: true, name: 'Eksempel Buss AS' }];
    set0().operator = 'NOG:Operator:bbbbbbbbbb2';
    refreshAll();
    expect(tabs()[0].getAttribute('title')).toBeNull();
  });
});
