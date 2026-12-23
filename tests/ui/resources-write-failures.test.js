// @vitest-environment jsdom
// A write that fails is not shown as saved (review 7 / E-3, backlog 153): a brand, label, vehicle, organisation or
// a delete that the disk refuses leaves the draft, and the list, as they were; and a nameless draft stays a draft with all
// its other edits (review 4).
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadAppMarkup, flush } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell, setPage } from '../../src/ui/shell.js';
import { initResourcesPage, saveAllResources, newTagDraft } from '../../src/ui/resources-page.js';
import { resetListStates, resetGroupedStates } from '../../src/ui/list-view.js';
import { initListsPage } from '../../src/ui/lists-page.js';
import { createMemoryFs, readText } from '../../src/project/fs.js';
import { writeOrgs } from '../../src/project/orgs-store.js';
import { writeBrandings } from '../../src/project/brandings-store.js';
import { writeLabels } from '../../src/project/labels-store.js';
import { registerCompanies, projectCopy } from '../fixtures/orgs.js';

/** @type {any} */ let fs;
let real;
const BRAND = { id: 'TST:Branding:x', name: 'Ekspressen', shortName: '', description: '', url: 'https://ex.no', imageUrl: '' };
const BRAND2 = { id: 'TST:Branding:y', name: 'Nattbuss', shortName: '', description: '', url: '', imageUrl: '' };
const LABEL = { id: 'l1', name: 'Rush', colour: '#336699' };
const settle = async () => { for (let i = 0; i < 6; i++) await flush(); };
const failWrites = () => { fs.writeBytes = async () => { throw new Error('disk full'); }; };
const okWrites = () => { fs.writeBytes = real; };
const file = async (/** @type {string} */ p) => { const j = JSON.parse(await readText(fs, p)); return Array.isArray(j) ? j : j.brandings ?? j.labels; };

beforeEach(async () => {
  resetListStates(); resetGroupedStates(); loadAppMarkup(); initShell(); initResourcesPage(); initListsPage();
  fs = createMemoryFs(); real = fs.writeBytes;
  await writeOrgs(fs, projectCopy()); await writeBrandings(fs, [BRAND, BRAND2]); await writeLabels(fs, [LABEL]);
  Object.assign(app, { fs, meta: { formatVersion: 1, name: 'X', codespace: 'TST' }, orgs: projectCopy(), orgsError: null,
    brandings: [{ ...BRAND }, { ...BRAND2 }], brandingsError: null, labels: [{ ...LABEL }], labelsError: null, resourceSelected: null, resourceDrafts: new Map(),
    orgRegister: { companies: registerCompanies(), fetchedAt: '2026-10-14T12:40:00Z' }, orgRegisterStatus: 'ok', orgChanges: { changed: [], missing: [] }, routes: [] });
  window.confirm = vi.fn(() => true); window.alert = vi.fn();
  setPage('lists');
});

describe('a failed write leaves the draft and the list as they were', () => {
  it('a brand', async () => {
    app.resourceDrafts.set('b:TST:Branding:x', { ...BRAND, name: 'Nytt navn' });
    failWrites();
    expect(await saveAllResources()).toBe(false);
    expect(app.resourceDrafts.size).toBe(1); expect(app.brandings[0].name).toBe('Ekspressen');
    okWrites();
    expect(await saveAllResources()).toBe(true);
    expect(app.resourceDrafts.size).toBe(0); expect((await file('data/brandings.json'))[0].name).toBe('Nytt navn');
  });
  it('a new label', async () => {
    newTagDraft('label'); const [id, d] = [...app.resourceDrafts][0]; app.resourceDrafts.set(id, { ...d, name: 'Ny etikett' });
    failWrites();
    expect(await saveAllResources()).toBe(false);
    expect(app.resourceDrafts.size).toBe(1); expect(app.labels.map((l) => l.name)).toEqual(['Rush']);
    okWrites();
    expect(await saveAllResources()).toBe(true); expect(app.labels.map((l) => l.name)).toEqual(['Rush', 'Ny etikett']);
  });
  it('an organisation alias: the old alias is back in memory', async () => {
    const op = app.orgs.find((c) => c.operator)?.operator; const before = op.alias;
    app.resourceDrafts.set(`o:${op.id}`, { suffix: 'Nytt-alias' });
    failWrites();
    expect(await saveAllResources()).toBe(false);
    expect(op.alias).toBe(before); expect(app.resourceDrafts.size).toBe(1);
    okWrites();
    expect(await saveAllResources()).toBe(true); expect(op.alias).toBe('TST:Operator:Nytt-alias');
  });
  it('deleting a label from Lists', async () => {
    setPage('edit'); setPage('lists'); failWrites();
    const row = /** @type {HTMLElement} */ (document.querySelector('.lv-group[data-kind="label"] .lv-row')); row.click();
    document.querySelector('.lv-main')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true })); await settle();
    expect(app.labels.map((l) => l.name)).toEqual(['Rush']); expect((await file('data/labels.json')).map((l) => l.name)).toEqual(['Rush']);
  });
  it('deleting a brand from Lists', async () => {
    setPage('edit'); setPage('lists'); failWrites();
    const row = /** @type {HTMLElement} */ (document.querySelector('.lv-group[data-kind="branding"] .lv-row')); row.click();
    document.querySelector('.lv-main')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true })); await settle();
    expect(app.brandings).toHaveLength(2);
  });
});

describe('a draft without a name', () => {
  it('stays a draft with its other edits, and the named ones are still saved', async () => {
    app.resourceDrafts.set('b:TST:Branding:x', { ...BRAND, name: '', url: 'https://nytt.no' });
    app.resourceDrafts.set('b:TST:Branding:y', { ...BRAND2, name: 'Nattbuss 2' });
    expect(await saveAllResources()).toBe(false);
    expect([...app.resourceDrafts.keys()]).toEqual(['b:TST:Branding:x']);
    expect(app.resourceDrafts.get('b:TST:Branding:x').url).toBe('https://nytt.no');
    expect(app.brandings.map((b) => b.name)).toEqual(['Ekspressen', 'Nattbuss 2']);
  });
  it('a new nameless brand is not dropped silently', async () => {
    app.resourceDrafts.set('b:new', { ...BRAND, id: 'TST:Branding:new', name: '' });
    expect(await saveAllResources()).toBe(false); expect(app.resourceDrafts.size).toBe(1);
  });
});
