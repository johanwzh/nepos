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
