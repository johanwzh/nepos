// @vitest-environment jsdom
// The blue status bar follows the item the Editor shows while it is typed in: a name typed in a brand, label, vehicle, organisation or
// network editor says "Ulagrede endringer" at once, not "Lagret" (click test 52 E-11, backlog 153). The calendar's are in calendars-page.test.js.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadAppMarkup } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell, setPage } from '../../src/ui/shell.js';
import { showInEditor } from '../../src/ui/editor-host.js';
import { initResourcesPage } from '../../src/ui/resources-page.js';
import { initNetworkEditor } from '../../src/ui/network-editor.js';
import { resetListStates, resetGroupedStates } from '../../src/ui/list-view.js';
import { initListsPage } from '../../src/ui/lists-page.js';
import { createMemoryFs } from '../../src/project/fs.js';
import { newLabel } from '../../src/project/labels-store.js';
import { newVehicle } from '../../src/project/vehicles-store.js';
import { projectCopy } from '../fixtures/orgs.js';

const BRANDING = { id: 'TST:Branding:x', name: 'Ekspressen', shortName: '', description: '', url: 'https://ex.no', imageUrl: '' };
const bar = () => document.getElementById('sb-save')?.textContent ?? '';
/** Type into a field of the editor shown, as a user does: an input event, no change, no Tab. @param {string} sel @param {string} value */
const type = (sel, value) => {
  const i = /** @type {HTMLInputElement} */ (document.querySelector(`#edit-other ${sel}`));
  i.value = value; i.dispatchEvent(new Event('input', { bubbles: true }));
};
const label = { ...newLabel(0), id: 'lab1', name: 'Rask' };
const vehicle = { ...newVehicle(0), id: 'veh1', name: 'Bybuss' };

beforeEach(() => {
  resetListStates(); resetGroupedStates();
  loadAppMarkup(); initShell(); initResourcesPage(); initNetworkEditor(); initListsPage();
  const orgs = projectCopy();
  Object.assign(app, { fs: createMemoryFs(), meta: { formatVersion: 1, name: 'X', codespace: 'TST' }, orgs, orgsError: null,
    brandings: [{ ...BRANDING }], brandingsError: null, labels: [{ ...label }], labelsError: null, vehicles: [{ ...vehicle }], vehiclesError: null,
    networks: new Map([['net1', { id: 'net1', name: 'Nett', code: 'N1', authorityId: 'NOG:Authority:aaaaaaaaaa1' }]]), networksError: null, networkDrafts: new Map(),
    resourceSelected: null, resourceDrafts: new Map(), routes: [], drafts: new Map(), calendarDrafts: new Map(), activeRoute: null, routeState: null, editorKind: 'line' });
  window.confirm = vi.fn(() => true);
  setPage('edit');
});

describe('the status bar while the Editor item is typed in', () => {
  it('a brand', () => {
    showInEditor('resource', `b:${BRANDING.id}`);
    expect(bar()).toBe('Lagret');
    type('#re-name', 'Ekspressen 2');
    expect(bar()).toBe('Ulagrede endringer');
  });
  it('a label', () => {
    showInEditor('resource', `l:${label.id}`);
    expect(bar()).toBe('Lagret');
    type('#re-name', 'Raskere');
    expect(bar()).toBe('Ulagrede endringer');
  });
  it('a vehicle', () => {
    showInEditor('resource', `v:${vehicle.id}`);
    expect(bar()).toBe('Lagret');
    type('#re-name', 'Bybuss 2');
    expect(bar()).toBe('Ulagrede endringer');
  });
  it('a vehicle\'s other fields too (short code)', () => {
    showInEditor('resource', `v:${vehicle.id}`);
    expect(bar()).toBe('Lagret');
    type('#re-shortCode', 'BB');
    expect(bar()).toBe('Ulagrede endringer');
  });
  it('an organisation (its export alias)', () => {
    showInEditor('resource', 'o:NOG:Operator:bbbbbbbbbb2');
    expect(bar()).toBe('Lagret');
    type('.re-alias', 'nyttalias');
    expect(bar()).toBe('Ulagrede endringer');
  });
  it('a network', () => {
    showInEditor('network', 'net1');
    expect(bar()).toBe('Lagret');
    type('#nt-name', 'Nett 2');
    expect(bar()).toBe('Ulagrede endringer');
  });
});
