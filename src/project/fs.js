// Access to the project folder. The app uses a File System Access directory handle; tests use
// an in-memory folder. Both present the same small interface, with '/'-separated paths
// relative to the project folder ('' is the folder itself).

/**
 * @typedef {{
 *   readBytes(path: string): Promise<Uint8Array | null>,
 *   writeBytes(path: string, bytes: Uint8Array): Promise<void>,
 *   list(dirPath: string): Promise<{ name: string, kind: 'file' | 'directory' }[]>,
 *   mkdir(dirPath: string): Promise<void>,
 *   remove(path: string): Promise<void>,
 *   modified(path: string): Promise<number | null>,
 * }} ProjectFs
 * modified: when the file was last saved (milliseconds since 1970), null for a missing file
 */

const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder('utf-8');

/** @param {string} path */
const parts = (path) => path.split('/').filter(Boolean);

/**
 * @param {{ name: string }} a
 * @param {{ name: string }} b
 */
const byName = (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

/**
 * The file as text; null when there is none, or when it has no bytes at all (a first write that failed used to leave an empty
 * file, which is no data and no valid JSON: it counts as missing).
 * @param {ProjectFs} fs
 * @param {string} path
 * @returns {Promise<string | null>}
 */
export async function readText(fs, path) {
  const bytes = await fs.readBytes(path);
  return bytes === null || bytes.length === 0 ? null : utf8Decoder.decode(bytes);
}

/**
 * @param {ProjectFs} fs
 * @param {string} path
 * @param {string} text
 */
export async function writeText(fs, path, text) {
  await fs.writeBytes(path, utf8Encoder.encode(text));
}

/**
 * @param {ProjectFs} fs
 * @param {string} path
 * @param {any} value
 */
export async function writeJson(fs, path, value) {
  await writeText(fs, path, JSON.stringify(value, null, 2) + '\n');
}

/**
 * In-memory project folder, for tests.
 * @param {Record<string, string | Uint8Array>} [files] initial files by path
 */
export function createMemoryFs(files = {}) {
  /** @type {Map<string, Uint8Array>} */
  const store = new Map();
  /** @type {Set<string>} */
  const dirs = new Set(['']);
  /** @type {Map<string, number>} when each file was last written */
  const saved = new Map();
  /** @param {string} dirPath */
  const addDir = (dirPath) => {
    const p = parts(dirPath);
    for (let i = 0; i <= p.length; i++) dirs.add(p.slice(0, i).join('/'));
  };
  /** @param {string} filePath */
  const addParentDirs = (filePath) => addDir(parts(filePath).slice(0, -1).join('/'));

  for (const [path, content] of Object.entries(files)) {
    store.set(path, typeof content === 'string' ? utf8Encoder.encode(content) : new Uint8Array(content));
    saved.set(path, Date.now());
    addParentDirs(path);
  }

  return {
    /** @param {string} path */
    async readBytes(path) {
      const bytes = store.get(parts(path).join('/'));
      return bytes ? new Uint8Array(bytes) : null;
    },
    /**
     * @param {string} path
     * @param {Uint8Array} bytes
     */
    async writeBytes(path, bytes) {
      const key = parts(path).join('/');
      store.set(key, new Uint8Array(bytes));
      saved.set(key, Date.now());
      addParentDirs(key);
    },
    /** @param {string} path */
    async modified(path) {
      const key = parts(path).join('/');
      return store.has(key) ? saved.get(key) ?? null : null;
    },
    /** @param {string} dirPath */
    async mkdir(dirPath) {
      addDir(dirPath);
    },
    /** @param {string} path */
    async remove(path) {
      store.delete(parts(path).join('/'));
      saved.delete(parts(path).join('/'));
    },
    /** @param {string} dirPath */
    async list(dirPath) {
      const dir = parts(dirPath).join('/');
      if (!dirs.has(dir)) return [];
      const prefix = dir ? `${dir}/` : '';
      /** @type {{ name: string, kind: 'file' | 'directory' }[]} */
      const out = [];
      for (const key of store.keys()) {
        if (key.startsWith(prefix) && !key.slice(prefix.length).includes('/')) out.push({ name: key.slice(prefix.length), kind: 'file' });
      }
      for (const d of dirs) {
        if (d && d.startsWith(prefix) && !d.slice(prefix.length).includes('/')) out.push({ name: d.slice(prefix.length), kind: 'directory' });
      }
      return out.sort(byName);
    },
    /** Every file path, sorted — for test assertions. */
    paths() {
      return [...store.keys()].sort();
    },
  };
}

/** @param {any} e */
const isMissing = (e) => e?.name === 'NotFoundError' || e?.name === 'TypeMismatchError';

/**
 * Whether a write failed because something else held or changed the file: another tab, or a
 * sync service (iCloud on a Mac locks files while it syncs them).
 * @param {any} e
 */
export const isFileLockError = (e) => e?.name === 'NoModificationAllowedError' || e?.name === 'InvalidStateError';

/**
 * Project folder backed by a File System Access directory handle.
 * @param {any} root FileSystemDirectoryHandle chosen by the user
 * @param {{ retryDelayMs?: number }} [opts] how long to wait before trying a locked file again
 * @returns {ProjectFs}
 */
export function createHandleFs(root, { retryDelayMs = 300 } = {}) {
  /**
   * @param {string[]} segments
   * @param {boolean} create
   */
  async function dirHandle(segments, create) {
    let handle = root;
    for (const s of segments) handle = await handle.getDirectoryHandle(s, { create });
    return handle;
  }

  /** @type {Map<string, Promise<void>>} the write in progress per file */
  const writing = new Map();

  /** @param {string} path @param {Uint8Array} bytes */
  async function writeOnce(path, bytes) {
    const p = parts(path);
    const name = p.pop();
    const dir = await dirHandle(p, true);
    // A file that is new here: if its first write fails it must not stay behind empty (an empty file is a broken one)
    const isNew = await dir.getFileHandle(/** @type {string} */ (name)).then(() => false, (/** @type {any} */ e) => { if (isMissing(e)) return true; throw e; });
    const handle = await dir.getFileHandle(/** @type {string} */ (name), { create: true });
    /** @type {any} */
    let writable = null;
    try {
      writable = await handle.createWritable(); // a lock can refuse here, before any write
      await writable.write(bytes);
      await writable.close();
    } catch (e) {
      // Cancel the half-done write: Chrome then drops its temporary .crswap file and the lock at
      // once, instead of keeping the file locked for the saves that follow.
      try { await writable?.abort?.(); } catch { /* the write already failed; keep that error */ }
      if (isNew) { try { await dir.removeEntry(/** @type {string} */ (name)); } catch { /* keep the write's error */ } }
      throw e;
    }
  }

  return {
    async readBytes(path) {
      const p = parts(path);
      const name = p.pop();
      try {
        const dir = await dirHandle(p, false);
        const file = await (await dir.getFileHandle(name)).getFile();
        return new Uint8Array(await file.arrayBuffer());
      } catch (e) {
        if (isMissing(e)) return null;
        throw e;
      }
    },
    async modified(path) {
      const p = parts(path);
      const name = p.pop();
      try {
        const dir = await dirHandle(p, false);
        return (await (await dir.getFileHandle(name)).getFile()).lastModified ?? null;
      } catch (e) {
        if (isMissing(e)) return null;
        throw e;
      }
    },
    async writeBytes(path, bytes) {
      const key = parts(path).join('/');
      // One write per file at a time: Chrome fails a write whose file changed after it was opened
      // (InvalidStateError) — two saves of orgs.json at once, or a sync tool touching the file.
      // A file a sync service holds fails with NoModificationAllowedError; the pause lets it let go.
      const previous = writing.get(key) ?? Promise.resolve();
      const run = previous.catch(() => {}).then(async () => {
        try {
          await writeOnce(path, bytes);
        } catch (e) {
          if (!isFileLockError(e)) throw e;
          if (retryDelayMs > 0) await new Promise((r) => setTimeout(r, retryDelayMs));
          await writeOnce(path, bytes); // once more, with a fresh handle
        }
      });
      writing.set(key, run);
      try {
        await run;
      } finally {
        if (writing.get(key) === run) writing.delete(key);
      }
    },
    async mkdir(dirPath) {
      await dirHandle(parts(dirPath), true);
    },
    async remove(path) {
      const p = parts(path);
      const name = p.pop();
      try {
        await (await dirHandle(p, false)).removeEntry(name);
      } catch (e) {
        if (!isMissing(e)) throw e;
      }
    },
    async list(dirPath) {
      let dir;
      try {
        dir = await dirHandle(parts(dirPath), false);
      } catch (e) {
        if (isMissing(e)) return [];
        throw e;
      }
      /** @type {{ name: string, kind: 'file' | 'directory' }[]} */
      const out = [];
      for await (const [name, handle] of dir.entries()) out.push({ name, kind: handle.kind });
      return out.sort(byName);
    },
  };
}
