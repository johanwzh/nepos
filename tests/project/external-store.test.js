// The project's external datasets (backlog 163, Task 6).
import { describe, it, expect, vi } from 'vitest';
import { createMemoryFs, readText } from '../../src/project/fs.js';
import { loadExternal, readExternalSettings, setExternalExported, setExternalMerge, addExternal, removeExternal, backupExternal } from '../../src/project/external-store.js';
import { nplanZip, nplanDataset } from '../fixtures/external/nplan.js';
import { buildZip } from '../../src/core/zip.js';

const enc = (/** @type {string} */ s) => new TextEncoder().encode(s);
const spy = (/** @type {any} */ fs) => { const reads = /** @type {string[]} */ ([]); const orig = fs.readBytes; fs.readBytes = vi.fn(async (/** @type {string} */ p) => { reads.push(p); return orig(p); }); return reads; };

describe('loading the external datasets', () => {
  it('a project without data/external gives nothing and reads nothing', async () => {
    const fs = createMemoryFs({ 'data/nepos-project.json': '{}' });
    const reads = spy(fs);
    expect(await loadExternal(fs, 'TST', '2026-11-01')).toEqual([]);
    expect(await loadExternal(fs, 'TST', '2026-11-01', { onlyExported: true })).toEqual([]);
    expect(reads).toEqual([]);
  });
  it('an empty folder, and an unreadable settings file with no zips, give nothing and throw nothing', async () => {
    const fs = createMemoryFs({ 'data/external/readme.txt': 'x', 'data/external-datasets.json': '{not json' });
    const reads = spy(fs);
    expect(await loadExternal(fs, 'TST', '2026-11-01', { onlyExported: true })).toEqual([]);
    expect(reads).toEqual([]);
  });
  it('reads each zip, sorted by name; a zip with no entry is exported', async () => {
    const fs = createMemoryFs({ 'data/external/b.zip': await nplanZip(), 'data/external/a.zip': await nplanZip() });
    const list = await loadExternal(fs, 'TST', '2026-11-01');
    expect(list.map((e) => [e.name, e.exported, e.dataset?.lines.length])).toEqual([['a.zip', true, 1], ['b.zip', true, 1]]);
  });
  it('a dataset switched to Not exported is not read at export, but is in the list', async () => {
    const fs = createMemoryFs({ 'data/external/a.zip': await nplanZip(), 'data/external/b.zip': await nplanZip() });
    await setExternalExported(fs, 'b.zip', false);
    const reads = spy(fs);
    const list = await loadExternal(fs, 'TST', '2026-11-01', { onlyExported: true });
    expect(list.map((e) => [e.name, e.exported, e.dataset === null])).toEqual([['a.zip', true, false], ['b.zip', false, true]]);
    expect(reads.filter((p) => p.endsWith('b.zip'))).toEqual([]);
    expect((await loadExternal(fs, 'TST', '2026-11-01'))[1].dataset).not.toBeNull();
  });
  it('an unreadable settings file counts every zip as exported and says so', async () => {
    const fs = createMemoryFs({ 'data/external/a.zip': await nplanZip(), 'data/external-datasets.json': '{not json' });
    expect((await loadExternal(fs, 'TST', '2026-11-01'))[0].exported).toBe(true);
    expect((await readExternalSettings(fs)).unreadable).toBe(true);
  });
  it('a zip that cannot be read is a dataset with ext-unreadable, never a throw', async () => {
    const fs = createMemoryFs({ 'data/external/bad.zip': enc('this is not a zip') });
    const [e] = await loadExternal(fs, 'TST', '2026-11-01');
    expect(e.dataset?.issues.map((i) => i.code)).toEqual(['ext-unreadable']);
  });
});

describe('the merge of organisations both sides have (part 2)', () => {
  const stored = async (/** @type {any} */ fs) => JSON.parse(/** @type {string} */ (await readText(fs, 'data/external-datasets.json')));
  it('a dataset carries its stored picks, or {} when it has none', async () => {
    const fs = createMemoryFs({ 'data/external/a.zip': await nplanZip(), 'data/external/b.zip': await nplanZip() });
    expect((await loadExternal(fs, 'TST', '2026-11-01')).map((e) => e.dataset?.merge)).toEqual([{}, {}]);
    await setExternalMerge(fs, 'a.zip', { 'TST:Authority:1': { LegalName: 'dataset' } });
    const list = await loadExternal(fs, 'TST', '2026-11-01');
    expect(list[0].dataset?.merge).toEqual({ 'TST:Authority:1': { LegalName: 'dataset' } });
    expect(list[1].dataset?.merge).toEqual({});
  });
  it('a stored merge that is not an object is {}', async () => {
    for (const bad of ['"x"', '[1]', 'null', '7']) {
      const fs = createMemoryFs({ 'data/external/a.zip': await nplanZip(), 'data/external-datasets.json': `{"datasets":{"a.zip":{"exported":true,"merge":${bad}}}}` });
      expect((await loadExternal(fs, 'TST', '2026-11-01'))[0].dataset?.merge).toEqual({});
    }
  });
  it('merging adds to what is stored: other ids, the switch and other datasets stay; the same id gets its new picks', async () => {
    const fs = createMemoryFs({ 'data/external/a.zip': await nplanZip() });
    await setExternalExported(fs, 'a.zip', false);
    await setExternalMerge(fs, 'a.zip', { 'TST:Authority:1': {} });
    await setExternalMerge(fs, 'a.zip', { 'TST:Operator:1': { Name: 'nepos' } });
    expect(await stored(fs)).toEqual({ datasets: { 'a.zip': { exported: false, merge: { 'TST:Authority:1': {}, 'TST:Operator:1': { Name: 'nepos' } } } } });
    await setExternalMerge(fs, 'a.zip', { 'TST:Operator:1': { Name: 'dataset', LegalName: 'nepos' } });
    expect((await stored(fs)).datasets['a.zip'].merge).toEqual({ 'TST:Authority:1': {}, 'TST:Operator:1': { Name: 'dataset', LegalName: 'nepos' } });
    await setExternalExported(fs, 'a.zip', true);
    expect((await stored(fs)).datasets['a.zip']).toEqual({ exported: true, merge: { 'TST:Authority:1': {}, 'TST:Operator:1': { Name: 'dataset', LegalName: 'nepos' } } });
  });
  it('a dataset with no entry yet gets one holding only the merge (it stays exported)', async () => {
    const fs = createMemoryFs({ 'data/external/a.zip': await nplanZip() });
    await setExternalMerge(fs, 'a.zip', { 'TST:Authority:1': {} });
    expect(await stored(fs)).toEqual({ datasets: { 'a.zip': { merge: { 'TST:Authority:1': {} } } } });
    expect((await loadExternal(fs, 'TST', '2026-11-01'))[0].exported).toBe(true);
  });
  it('removing the zip forgets its merge with the rest of its entry', async () => {
    const fs = createMemoryFs({ 'data/external/a.zip': enc('one') });
    await setExternalMerge(fs, 'a.zip', { 'TST:Authority:1': {} });
    await removeExternal(fs, 'a.zip', new Date(2026, 11, 21, 12, 0, 0));
    expect(await stored(fs)).toEqual({ datasets: {} });
  });
});

describe('adding and removing', () => {
  it('the switch is saved in data/external-datasets.json', async () => {
    const fs = createMemoryFs();
    await setExternalExported(fs, 'a.zip', false);
    expect(JSON.parse(/** @type {string} */ (await readText(fs, 'data/external-datasets.json')))).toEqual({ datasets: { 'a.zip': { exported: false } } });
  });
  it('adds a zip under its own name', async () => {
    const fs = createMemoryFs();
    expect(await addExternal(fs, 'C:\\x\\my.zip', await nplanZip())).toBe('my.zip');
    expect(await fs.readBytes('data/external/my.zip')).not.toBeNull();
  });
  it('removing moves the zip to data/backups/external and forgets its setting; the same name twice keeps both', async () => {
    const fs = createMemoryFs({ 'data/external/a.zip': enc('one') });
    await setExternalExported(fs, 'a.zip', false);
    const now = new Date(2026, 11, 21, 12, 0, 0);
    await removeExternal(fs, 'a.zip', now);
    expect(await fs.readBytes('data/external/a.zip')).toBeNull();
    expect(new TextDecoder().decode(/** @type {Uint8Array} */ (await fs.readBytes('data/backups/external/2026-12-21T120000-a.zip')))).toBe('one');
    expect(JSON.parse(/** @type {string} */ (await readText(fs, 'data/external-datasets.json')))).toEqual({ datasets: {} });
    await addExternal(fs, 'a.zip', enc('two'));
    await removeExternal(fs, 'a.zip', now);
    expect(new TextDecoder().decode(/** @type {Uint8Array} */ (await fs.readBytes('data/backups/external/2026-12-21T120000-a-2.zip')))).toBe('two');
  });
  it('replacing backs the old one up first', async () => {
    const fs = createMemoryFs({ 'data/external/a.zip': enc('old') });
    await backupExternal(fs, 'a.zip', new Date(2026, 11, 21, 12, 0, 0));
    expect(await fs.readBytes('data/backups/external/2026-12-21T120000-a.zip')).not.toBeNull();
    expect(await fs.readBytes('data/external/a.zip')).not.toBeNull();
  });
});

describe('macOS junk in a zip (review of 163)', () => {
  it('__MACOSX/ folders and ._ files are not entries of the dataset', async () => {
    const d = nplanDataset();
    const junk = new Uint8Array([0, 5, 22, 7, 0, 2, 0, 0, 77, 97, 99, 32, 79, 83, 32, 88, 0xff, 0xfe]);
    const bytes = buildZip([
      ...d.files.map((f) => ({ name: f.name, data: enc(f.text) })),
      { name: `__MACOSX/${d.files[0].name}`, data: junk }, { name: `__MACOSX/._${d.files[1].name}`, data: junk }, { name: `._${d.files[1].name}`, data: junk }, { name: `sub/._${d.files[0].name}`, data: junk },
    ]);
    const fs = createMemoryFs({ 'data/external/mac.zip': bytes });
    const [e] = await loadExternal(fs, 'TST', '2026-11-01');
    expect(e.dataset?.issues.filter((i) => i.level === 'error')).toEqual([]);
    expect(e.dataset?.files.map((f) => f.name).sort()).toEqual(d.files.map((f) => f.name).sort());
  });
});
