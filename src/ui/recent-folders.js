// Recently opened project folders, for "Åpne nylig" and "Reopen" (navigation spec §6). Folder
// handles are the only thing Nepos keeps in the browser's IndexedDB; every access may fail (private
// windows, tests) and then the list is simply empty.
const DB_NAME = 'nepos2';
const STORE = 'kv';
const KEY = 'recentFolders';
const OLD_KEY = 'lastFolder';
const MAX = 8;

/**
 * @param {IDBTransactionMode} mode
 * @param {(store: IDBObjectStore) => IDBRequest} action
 */
function run(mode, action) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const request = action(req.result.transaction(STORE, mode).objectStore(STORE));
      request.onsuccess = () => resolve(request.result ?? null);
      request.onerror = () => reject(request.error);
    };
  });
}

/** @typedef {{ get(key: string): Promise<any>, put(key: string, value: any): Promise<void> }} RecentStore */

/** @type {RecentStore} */
let store = {
  get: (key) => run('readonly', (s) => s.get(key)),
  put: async (key, value) => { await run('readwrite', (s) => s.put(value, key)); },
};

/** Replace where the list is kept (tests; jsdom has no IndexedDB). @param {RecentStore} s */
export function setRecentStore(s) {
  store = s;
}

/**
 * Ask the browser to keep this site's storage. Without it Chrome may evict the remembered folders
 * when the disk runs low or the site is not used for a while (backlog 149). A refusal is fine: it
 * only costs a click next time.
 * @returns {Promise<boolean>} whether the storage is persistent
 */
export async function keepRecentFolders() {
  try {
    const s = navigator.storage;
    if (!s?.persist || !s.persisted) return false;
    return (await s.persisted()) || (await s.persist());
  } catch {
    return false;
  }
}

/** @returns {Promise<{ name: string, handle: any }[]>} newest first */
export async function loadRecentFolders() {
  try {
    const list = /** @type {any[] | null} */ (await store.get(KEY));
    if (Array.isArray(list)) return list;
    const old = await store.get(OLD_KEY); // the single folder older builds kept
    return old ? [{ name: /** @type {any} */ (old).name, handle: old }] : [];
  } catch {
    return [];
  }
}

/** @param {{ name: string, handle: any }[]} list */
async function save(list) {
  try {
    await store.put(KEY, list.slice(0, MAX));
    await store.put(OLD_KEY, null); // the old single entry must not come back
  } catch {
    // Not remembering the folder only costs a click next time.
  }
}

/** Changes to the list run one at a time: each reads the list, so two at once would lose one. */
let queue = Promise.resolve();
/** @param {() => Promise<void>} fn */
function change(fn) {
  const run = queue.then(fn);
  queue = run.catch(() => {});
  return run;
}

/**
 * Whether two handles are the same folder. Two folders can share a name ("Rutedata" in two places), so the browser's own
 * comparison is used; handles that cannot be compared (no `isSameEntry`) go by name. @param {any} a @param {any} b
 */
export async function sameFolder(a, b) {
  if (a === b) return true;
  try {
    if (typeof a?.isSameEntry === 'function') return !!(await a.isSameEntry(b));
  } catch { /* fall back to the name */ }
  return a?.name === b?.name && typeof b?.isSameEntry !== 'function';
}

/** The list without this folder. @param {{ name: string, handle: any }[]} list @param {any} handle */
async function without(list, handle) {
  const keep = await Promise.all(list.map(async (f) => !(await sameFolder(f.handle, handle))));
  return list.filter((_, i) => keep[i]);
}

/** @param {any} handle */
export function rememberFolder(handle) {
  return change(async () => {
    const list = await without(await loadRecentFolders(), handle);
    await save([{ name: handle.name, handle }, ...list]);
  });
}

/** Take one folder off the list (it was moved, deleted, or access is refused). @param {any} handle */
export function forgetFolder(handle) {
  return change(async () => save(await without(await loadRecentFolders(), handle)));
}

export function clearRecentFolders() {
  return change(() => save([]));
}
