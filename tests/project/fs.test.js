import { describe, it, expect } from 'vitest';
import { createMemoryFs, createHandleFs, isFileLockError, readText, writeText, writeJson } from '../../src/project/fs.js';
import { FakeDir } from './fake-handle.js';

const implementations = {
  memory: () => createMemoryFs(),
  handle: () => createHandleFs(new FakeDir()),
};

for (const [label, make] of Object.entries(implementations)) {
  describe(`ProjectFs (${label})`, () => {
    it('returns null for a missing file', async () => {
      expect(await make().readBytes('data/nope.txt')).toBe(null);
    });

    it('says when a file was last saved (milliseconds), and null for a missing file (point 14: which of two line files is the newer)', async () => {
      const fs = make();
      expect(await fs.modified('data/nope.txt')).toBe(null);
      const before = Date.now();
      await fs.writeBytes('data/routes/10.txt', new Uint8Array([1]));
      const t = /** @type {number} */ (await fs.modified('data/routes/10.txt'));
      expect(t).toBeGreaterThanOrEqual(before - 1000);
      expect(t).toBeLessThanOrEqual(Date.now() + 1000);
    });

    it('writes into folders that do not exist yet and reads the bytes back', async () => {
      const fs = make();
      await fs.writeBytes('data/routes/10.txt', new Uint8Array([1, 2, 3]));
      expect([...(await fs.readBytes('data/routes/10.txt'))]).toEqual([1, 2, 3]);
    });

    it('replaces a file completely on rewrite', async () => {
      const fs = make();
      await fs.writeBytes('a.txt', new Uint8Array([1, 2, 3, 4]));
      await fs.writeBytes('a.txt', new Uint8Array([9]));
      expect([...(await fs.readBytes('a.txt'))]).toEqual([9]);
    });

    it('lists the direct children of a folder, sorted', async () => {
      const fs = make();
      await fs.writeBytes('data/routes/20.txt', new Uint8Array());
      await fs.writeBytes('data/routes/10.txt', new Uint8Array());
      await fs.writeBytes('data/orgs.json', new Uint8Array());
      expect(await fs.list('data')).toEqual([
        { name: 'orgs.json', kind: 'file' },
        { name: 'routes', kind: 'directory' },
      ]);
      expect((await fs.list('data/routes')).map((e) => e.name)).toEqual(['10.txt', '20.txt']);
    });

    it('lists a missing folder as empty and an empty project folder as empty', async () => {
      const fs = make();
      expect(await fs.list('data/backups')).toEqual([]);
      expect(await fs.list('')).toEqual([]);
    });

    it('creates empty folders with mkdir', async () => {
      const fs = make();
      await fs.mkdir('data/backups');
      expect(await fs.list('data')).toEqual([{ name: 'backups', kind: 'directory' }]);
      expect(await fs.list('data/backups')).toEqual([]);
    });

    it('reads and writes text and JSON as UTF-8', async () => {
      const fs = make();
      await writeText(fs, 'private/note.txt', 'Florø – ok');
      expect(await readText(fs, 'private/note.txt')).toBe('Florø – ok');
      await writeJson(fs, 'data/x.json', { a: 1 });
      expect(await readText(fs, 'data/x.json')).toBe('{\n  "a": 1\n}\n');
      expect(await readText(fs, 'missing.json')).toBe(null);
    });

    it('removes a file and ignores removing a missing one', async () => {
      const fs = make();
      await fs.writeBytes('data/routes/10.txt', new Uint8Array([1]));
      await fs.remove('data/routes/10.txt');
      expect(await fs.readBytes('data/routes/10.txt')).toBe(null);
      await fs.remove('data/routes/10.txt');
      await fs.remove('nowhere/x.txt');
    });
  });
}

describe('writing through the folder handle (user test 2026-10-15: Ctrl+S failed)', () => {
  /** Like Chrome: closing a writable fails when the file changed after it was opened. */
  function strictFile(/** @type {any} */ file, { failOnce = false } = {}) {
    let version = 0;
    let fail = failOnce;
    file.createWritable = async () => {
      const start = version;
      let pending = new Uint8Array();
      return {
        write: async (/** @type {Uint8Array} */ b) => { pending = new Uint8Array(b); await new Promise((r) => setTimeout(r, 5)); },
        close: async () => {
          if (fail) { fail = false; throw new DOMException('state changed', 'InvalidStateError'); }
          if (version !== start) throw new DOMException('state changed', 'InvalidStateError');
          version++;
          file.data = pending;
        },
      };
    };
  }

  it('writes one file at a time, so two saves of the same file both succeed', async () => {
    const root = new FakeDir();
    const fs = createHandleFs(root);
    await writeText(fs, 'data/orgs.json', 'first');
    strictFile((await (await root.getDirectoryHandle('data')).getFileHandle('orgs.json')));
    await Promise.all([writeText(fs, 'data/orgs.json', 'a'), writeText(fs, 'data/orgs.json', 'b')]);
    expect(await readText(fs, 'data/orgs.json')).toBe('b');
  });

  it('tries again once when the file changed underneath (a sync tool, another tab)', async () => {
    const root = new FakeDir();
    const fs = createHandleFs(root);
    await writeText(fs, 'data/x.txt', 'first');
    strictFile((await (await root.getDirectoryHandle('data')).getFileHandle('x.txt')), { failOnce: true });
    await writeText(fs, 'data/x.txt', 'second');
    expect(await readText(fs, 'data/x.txt')).toBe('second');
  });

  /**
   * A file whose writes fail the way Chrome reports a locked file, a set number of times.
   * @param {any} file
   * @param {{ failures: number, where: 'open' | 'write' | 'close', name?: string }} opts
   */
  function failingFile(file, { failures, where, name = 'NoModificationAllowedError' }) {
    let left = failures;
    const state = { aborted: 0, opened: 0 };
    const fail = () => { if (left > 0) { left--; throw new DOMException('locked', name); } };
    file.createWritable = async () => {
      state.opened++;
      if (where === 'open') fail();
      let pending = new Uint8Array();
      return {
        write: async (/** @type {Uint8Array} */ b) => { if (where === 'write') fail(); pending = new Uint8Array(b); },
        close: async () => { if (where === 'close') fail(); file.data = pending; },
        abort: async () => { state.aborted++; },
      };
    };
    return state;
  }

  /** @param {string} path */
  async function fileAt(/** @type {FakeDir} */ root, path) {
    const fs = createHandleFs(root, { retryDelayMs: 0 });
    await writeText(fs, path, 'first');
    const [dir, name] = path.split('/');
    return { fs, file: await (await root.getDirectoryHandle(dir)).getFileHandle(name) };
  }

  it('cancels a write that failed, so the file is not left locked', async () => {
    const root = new FakeDir();
    const { fs, file } = await fileAt(root, 'data/x.txt');
    const state = failingFile(file, { failures: 1, where: 'write', name: 'NotReadableError' });
    await expect(writeText(fs, 'data/x.txt', 'second')).rejects.toThrow('locked');
    expect(state.aborted).toBe(1);
    expect(await readText(fs, 'data/x.txt')).toBe('first');
  });

  it('cancels a write whose close failed before trying again', async () => {
    const root = new FakeDir();
    const { fs, file } = await fileAt(root, 'data/x.txt');
    const state = failingFile(file, { failures: 1, where: 'close', name: 'InvalidStateError' });
    await writeText(fs, 'data/x.txt', 'second');
    expect(state.aborted).toBe(1);
    expect(await readText(fs, 'data/x.txt')).toBe('second');
  });

  it('tries again once when the file is locked (a sync service holding it)', async () => {
    const root = new FakeDir();
    const { fs, file } = await fileAt(root, 'data/x.txt');
    const state = failingFile(file, { failures: 1, where: 'open' });
    await writeText(fs, 'data/x.txt', 'second');
    expect(state.opened).toBe(2);
    expect(await readText(fs, 'data/x.txt')).toBe('second');
  });

  it('gives up after the second try and passes the error on', async () => {
    const root = new FakeDir();
    const { fs, file } = await fileAt(root, 'data/x.txt');
    const state = failingFile(file, { failures: 2, where: 'open' });
    await expect(writeText(fs, 'data/x.txt', 'second')).rejects.toMatchObject({ name: 'NoModificationAllowedError' });
    expect(state.opened).toBe(2);
  });
});

describe('isFileLockError', () => {
  it('knows the errors Chrome gives when something else holds or changed the file', () => {
    expect(isFileLockError(new DOMException('x', 'NoModificationAllowedError'))).toBe(true);
    expect(isFileLockError(new DOMException('x', 'InvalidStateError'))).toBe(true);
  });

  it('leaves other errors alone', () => {
    expect(isFileLockError(new DOMException('x', 'NotFoundError'))).toBe(false);
    expect(isFileLockError(new DOMException('x', 'QuotaExceededError'))).toBe(false);
    expect(isFileLockError(new Error('disk full'))).toBe(false);
    expect(isFileLockError(null)).toBe(false);
  });
});

describe('a first write that fails leaves no empty file behind (review 40 / A-14)', () => {
  it('a new file whose write fails is removed again', async () => {
    const root = new FakeDir();
    const data = await root.getDirectoryHandle('data', { create: true });
    const open = data.getFileHandle.bind(data);
    data.getFileHandle = async (/** @type {string} */ name, /** @type {any} */ opts) => {
      const f = await open(name, opts);
      if (opts?.create && !f.patched) {
        f.patched = true;
        f.createWritable = async () => ({ write: async () => { throw new DOMException('disk full', 'QuotaExceededError'); }, close: async () => {}, abort: async () => {} });
      }
      return f;
    };
    const fs = createHandleFs(root, { retryDelayMs: 0 });
    await expect(writeText(fs, 'data/labels.json', '[]')).rejects.toThrow('disk full');
    expect(await readText(fs, 'data/labels.json')).toBeNull();
    expect(data.children.size).toBe(0);
  });
  it('a new file that could not even be opened for writing (a lock) is removed again (review of A)', async () => {
    const root = new FakeDir();
    const data = await root.getDirectoryHandle('data', { create: true });
    const open = data.getFileHandle.bind(data);
    data.getFileHandle = async (/** @type {string} */ name, /** @type {any} */ opts) => {
      const f = await open(name, opts);
      if (opts?.create && !f.patched) { f.patched = true; f.createWritable = async () => { throw new DOMException('locked', 'NoModificationAllowedError'); }; }
      return f;
    };
    const fs = createHandleFs(root, { retryDelayMs: 0 });
    await expect(writeText(fs, 'data/labels.json', '[]')).rejects.toThrow('locked');
    expect(data.children.size).toBe(0);
  });
  it('an existing file whose write fails is left as it was', async () => {
    const root = new FakeDir();
    const fs = createHandleFs(root, { retryDelayMs: 0 });
    await writeText(fs, 'data/x.json', 'old');
    const file = await (await root.getDirectoryHandle('data')).getFileHandle('x.json');
    file.createWritable = async () => ({ write: async () => { throw new DOMException('disk full', 'QuotaExceededError'); }, close: async () => {}, abort: async () => {} });
    await expect(writeText(fs, 'data/x.json', 'new')).rejects.toThrow('disk full');
    expect(await readText(fs, 'data/x.json')).toBe('old');
  });
});
