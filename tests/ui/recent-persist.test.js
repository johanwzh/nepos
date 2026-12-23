import { describe, it, expect, vi, afterEach } from 'vitest';
import { keepRecentFolders } from '../../src/ui/recent-folders.js';

// Backlog 149: Chrome may evict a site's storage (the remembered folders) unless the site asks to
// keep it. Nepos asks once at startup, and never fails if the browser has no such API.
function stubStorage(storage) {
  Object.defineProperty(navigator, 'storage', { value: storage, configurable: true });
}

afterEach(() => { Reflect.deleteProperty(navigator, 'storage'); });

describe('keepRecentFolders', () => {
  it('asks the browser to keep the storage when it is not persistent yet', async () => {
    const persist = vi.fn(async () => true);
    stubStorage({ persisted: async () => false, persist });
    expect(await keepRecentFolders()).toBe(true);
    expect(persist).toHaveBeenCalledOnce();
  });

  it('does not ask again when the storage is already persistent', async () => {
    const persist = vi.fn(async () => true);
    stubStorage({ persisted: async () => true, persist });
    expect(await keepRecentFolders()).toBe(true);
    expect(persist).not.toHaveBeenCalled();
  });

  it('reports a refusal without failing', async () => {
    stubStorage({ persisted: async () => false, persist: async () => false });
    expect(await keepRecentFolders()).toBe(false);
  });

  it('copes with a browser that has no storage API, or one that throws', async () => {
    expect(await keepRecentFolders()).toBe(false);
    stubStorage({ persisted: async () => { throw new Error('nope'); }, persist: async () => true });
    expect(await keepRecentFolders()).toBe(false);
  });
});

describe('remembering folders at the same moment', () => {
  it('keeps every folder (the list is read and written one change at a time)', async () => {
    const { setRecentStore, rememberFolder, loadRecentFolders, clearRecentFolders } = await import('../../src/ui/recent-folders.js');
    const data = new Map();
    const slow = () => new Promise((r) => setTimeout(r, 5));
    setRecentStore({ get: async (k) => { await slow(); return data.get(k) ?? null; }, put: async (k, v) => { await slow(); data.set(k, v); } });
    await clearRecentFolders();
    await Promise.all(['a', 'b', 'c'].map((name) => rememberFolder({ name })));
    expect((await loadRecentFolders()).map((f) => f.name).sort()).toEqual(['a', 'b', 'c']);
  });
});

describe('two folders with the same name (review 71, A-16)', () => {
  /** A fake folder handle: two are the same folder only when they are the same object. @param {string} name */
  const folder = (name) => { const h = { name, isSameEntry: async (/** @type {any} */ o) => o === h }; return h; };
  async function fresh() {
    const m = await import('../../src/ui/recent-folders.js');
    const data = new Map();
    m.setRecentStore({ get: async (k) => data.get(k) ?? null, put: async (k, v) => { data.set(k, v); } });
    await m.clearRecentFolders();
    return m;
  }

  it('are both kept; opening one again moves only that one to the top', async () => {
    const { rememberFolder, loadRecentFolders } = await fresh();
    const a = folder('Rutedata'), b = folder('Rutedata');
    await rememberFolder(a);
    await rememberFolder(b);
    expect((await loadRecentFolders()).map((f) => f.handle)).toEqual([b, a]);
    await rememberFolder(a);
    expect((await loadRecentFolders()).map((f) => f.handle)).toEqual([a, b]);
  });

  it('forgetting one leaves the other', async () => {
    const { rememberFolder, forgetFolder, loadRecentFolders } = await fresh();
    const a = folder('Rutedata'), b = folder('Rutedata');
    await rememberFolder(a);
    await rememberFolder(b);
    await forgetFolder(a);
    expect((await loadRecentFolders()).map((f) => f.handle)).toEqual([b]);
  });

  it('handles that cannot be compared still go by name', async () => {
    const { rememberFolder, loadRecentFolders } = await fresh();
    await rememberFolder({ name: 'x' });
    await rememberFolder({ name: 'x' });
    expect(await loadRecentFolders()).toHaveLength(1);
  });
});
