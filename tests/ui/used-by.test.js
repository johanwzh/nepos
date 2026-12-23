// @vitest-environment jsdom
// "Used by" and deleting (review 51, backlog 153): the count looks at the lines as they are now (unsaved edits too) and at compound
// trains; a label, vehicle or rider category is never deleted without a question; a deleted network leaves no draft behind.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadAppMarkup, flush } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell, setPage } from '../../src/ui/shell.js';
import { initResourcesPage, allResources } from '../../src/ui/resources-page.js';
import { resetListStates, resetGroupedStates } from '../../src/ui/list-view.js';
import { initListsPage } from '../../src/ui/lists-page.js';
import { initFaresPage } from '../../src/ui/fares-page.js';
import { createMemoryFs, readText } from '../../src/project/fs.js';
import { writeOrgs } from '../../src/project/orgs-store.js';
import { writeBrandings } from '../../src/project/brandings-store.js';
import { writeLabels } from '../../src/project/labels-store.js';
import { writeVehicles, newVehicle } from '../../src/project/vehicles-store.js';
import { writeFares } from '../../src/project/fares-store.js';
import { parseERN } from '../../src/core/ern/parse.js';
import { sample } from '../fixtures/sample-project.js';
import { projectCopy } from '../fixtures/orgs.js';
import { newProduct, defaultCategories } from '../../src/core/fares.js';
import { saveNetwork, deleteNetwork } from '../../src/ui/networks.js';
import { useFromState, useFromText } from '../../src/ui/line-use.js';
import { serializeERN } from '../../src/core/ern/serialize.js';

/** @type {any} */ let fs;
const settle = async () => { for (let i = 0; i < 6; i++) await flush(); };
const LABEL = { id: 'l1', name: 'Rush', colour: '#336699' };
const UNUSED = { id: 'l2', name: 'Ubrukt', colour: '#996633' };
const cats = defaultCategories({ adult: 'Voksen', child: 'Barn', senior: 'Honnør' });
const tog1 = { ...newVehicle(0, 'TST'), id: 'v1', name: 'Tog 1' };
const dobbelt = { ...newVehicle(1, 'TST'), id: 'v2', name: 'Dobbelt', vehicleKind: /** @type {'compoundTrain'} */ ('compoundTrain'), trains: [{ vehicleId: 'v1', reversed: false }] };
const press = (key) => document.querySelector('.lv-main')?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
const pickRow = (kind, name) => { const r = [...document.querySelectorAll(`.lv-group[data-kind="${kind}"] .lv-row`)].find((x) => x.textContent.includes(name)); /** @type {HTMLElement} */ (r).click(); };

beforeEach(async () => {
  resetListStates(); resetGroupedStates(); loadAppMarkup(); initShell(); initResourcesPage(); initListsPage(); initFaresPage();
  fs = createMemoryFs();
  await writeOrgs(fs, projectCopy()); await writeBrandings(fs, []); await writeLabels(fs, [LABEL, UNUSED]); await writeVehicles(fs, [tog1, dobbelt]);
  const fares = { categories: cats, products: [{ ...newProduct('Enkel', cats), id: 'p1' }] };
  await writeFares(fs, fares);
  Object.assign(app, { fs, meta: { formatVersion: 1, name: 'X', codespace: 'TST' }, orgs: projectCopy(), orgsError: null, brandings: [], brandingsError: null,
    labels: [{ ...LABEL }, { ...UNUSED }], labelsError: null, vehicles: [{ ...tog1 }, { ...dobbelt }], vehiclesError: null, resourceSelected: null, resourceDrafts: new Map(),
    fares, faresError: null, fareDrafts: new Map(), fareSelected: null, networkDrafts: new Map(), networks: new Map(), routes: [], drafts: new Map(), activeRoute: null, routeState: null,
    orgChanges: { changed: [], missing: [] } });
  window.confirm = vi.fn(() => true); window.alert = vi.fn();
  setPage('lists');
});

describe('Used by looks at the lines as they are now', () => {
  it('a label on a column of a line with unsaved edits counts', () => {
    const rs = parseERN(sample.routes[1].text);
    const g = Object.values(rs.grids)[0]; g.labelRow = true; g.cols[0].label = 'Rush';
    app.routes = [{ code: '20', text: sample.routes[1].text, status: 'ok', issues: [] }]; app.drafts.set('20', rs);
    expect(allResources().find((r) => r.name === 'Rush')?.used).toBe(1);
  });
  it('a vehicle on a column of the open line counts', () => {
    const rs = parseERN(sample.routes[1].text);
    app.routes = [{ code: '20', text: sample.routes[1].text, status: 'ok', issues: [] }]; app.activeRoute = '20'; app.routeState = rs; app.dirty = true;
    const g = Object.values(rs.grids)[0]; g.vehicleRow = true; g.cols[0].vehicle = 'Tog 1';
    expect(allResources().find((r) => r.name === 'Tog 1')?.used).toBeGreaterThanOrEqual(1);
    app.dirty = false; app.activeRoute = null; app.routeState = null;
  });
  it('a vehicle that is part of a compound train counts as used by it', () => {
    expect(/** @type {any} */ (allResources().find((r) => r.name === 'Tog 1'))?.compounds).toEqual(['Dobbelt']);
  });
});

describe('reading the use of a line from its state agrees with reading its saved text (review of A)', () => {
  it('organisations, brand, set operator, labels and vehicles are the same either way', () => {
    const rs = parseERN(sample.routes[1].text);
    rs.brandingId = 'TST:Branding:1';
    const g = Object.values(rs.grids)[0]; g.labelRow = true; g.cols[0].label = 'Rush'; g.vehicleRow = true; g.cols[0].vehicle = 'Tog 1';
    rs.tableSets[0].operator = 'TST:Operator:9';
    const text = serializeERN(rs, '20', { delivery: { name: 'X', codespace: 'TST' }, orgs: [] });
    const a = useFromState(rs), b = useFromText(text);
    expect([...a.ids].sort()).toEqual([...b.ids].sort());
    expect([...a.labels]).toEqual([...b.labels]); expect([...a.labels]).toEqual(['Rush']);
    expect([...a.vehicles]).toEqual([...b.vehicles]); expect([...a.vehicles]).toEqual(['Tog 1']);
    expect(a.ids.has('TST:Branding:1')).toBe(true); expect(a.ids.has('TST:Operator:9')).toBe(true);
  });
});

describe('nothing is deleted without a question', () => {
  it('an unused label: asked, and "no" keeps it', async () => {
    window.confirm = vi.fn(() => false);
    pickRow('label', 'Ubrukt'); press('Delete'); await settle();
    expect(window.confirm).toHaveBeenCalledTimes(1); expect(String(/** @type {any} */ (window.confirm).mock.calls[0][0])).toContain('Ubrukt');
    expect(app.labels.map((l) => l.name)).toContain('Ubrukt');
  });
  it('an unused label: "yes" deletes it', async () => {
    pickRow('label', 'Ubrukt'); press('Delete'); await settle();
    expect(window.confirm).toHaveBeenCalledTimes(1); expect(app.labels.map((l) => l.name)).toEqual(['Rush']);
  });
  it('a vehicle that is part of a compound train: the question names the train', async () => {
    window.confirm = vi.fn(() => false);
    pickRow('vehicle', 'Tog 1'); press('Delete'); await settle();
    expect(window.confirm).toHaveBeenCalledTimes(1); expect(String(/** @type {any} */ (window.confirm).mock.calls[0][0])).toContain('Dobbelt');
    expect(app.vehicles.map((v) => v.name)).toContain('Tog 1');
  });
  it('a rider category not in use: asked first', async () => {
    window.confirm = vi.fn(() => false);
    const unused = { id: 'x9', name: 'Student', userType: 'student', minAge: null, maxAge: null };
    app.fares = { ...app.fares, categories: [...cats, unused] }; app.fareSelected = 'c:x9'; setPage('edit'); setPage('fares'); await settle();
    /** @type {HTMLButtonElement} */ (document.querySelector('#fares-body .ce-del')).click(); await settle();
    expect(window.confirm).toHaveBeenCalledTimes(1); expect(app.fares.categories.map((c) => c.name)).toContain('Student');
  });
});

describe('a deleted network leaves no draft behind (E-23)', () => {
  it('deleteNetwork drops the draft too', () => {
    saveNetwork({ id: 'n1', name: 'Bybane', code: 'B2', authorityId: 'a', colour: '' });
    app.networkDrafts.set('n1', { id: 'n1', name: 'Bybane 2', code: 'B2', authorityId: 'a', colour: '' });
    deleteNetwork('n1');
    expect(app.networkDrafts.size).toBe(0); expect(app.networks.has('n1')).toBe(false);
  });
});
