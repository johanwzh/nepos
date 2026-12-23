// Review 81 (H-10): small gaps the reviewer's trial faults found in the project files. Each test passes on the code as
// it is and would fail if the fault named in the title were put back.
import { describe, it, expect } from 'vitest';
import { createMemoryFs, readText } from '../../src/project/fs.js';
import { pruneBackups, BACKUPS_DIR } from '../../src/project/layout.js';
import { renameLineLinks } from '../../src/project/links-store.js';
import { migrateProject } from '../../src/project/format.js';
import { writeRoute } from '../../src/project/routes.js';
import { openProject } from '../../src/project/open.js';
import { createProject } from '../../src/project/create.js';

const now = new Date(2026, 9, 13, 12, 0, 0);
const enc = (/** @type {string} */ s) => new TextEncoder().encode(s);

describe('pruneBackups', () => {
  it('of backups made in the same second, the newest are kept and the oldest go (L1)', async () => {
    const stamp = '2026-10-13T120000';
    const fs = createMemoryFs({
      [`${BACKUPS_DIR}/10.${stamp}.txt`]: 'one', [`${BACKUPS_DIR}/10.${stamp}-2.txt`]: 'two',
      [`${BACKUPS_DIR}/10.${stamp}-3.txt`]: 'three', [`${BACKUPS_DIR}/10.${stamp}-4.txt`]: 'four',
    });
    expect(await pruneBackups(fs, '10', 2)).toBe(2);
    expect(fs.paths().sort()).toEqual([`${BACKUPS_DIR}/10.${stamp}-3.txt`, `${BACKUPS_DIR}/10.${stamp}-4.txt`]);
  });
});

describe('renameLineLinks', () => {
  it('a line renamed to a code that has links of its own does not overwrite them (K4)', async () => {
    const fs = createMemoryFs({ 'data/links/A.json': '{"version":1,"line":"A","links":{"k":1},"snaps":{}}', 'data/links/B.json': '{"version":1,"line":"B","links":{"b":2},"snaps":{}}' });
    await renameLineLinks(fs, 'A', 'B');
    expect(JSON.parse(/** @type {string} */ (await readText(fs, 'data/links/B.json'))).links).toEqual({ b: 2 });
    expect(await readText(fs, 'data/links/A.json')).not.toBeNull();
  });
  it('the links follow a free code and say so in their line field', async () => {
    const fs = createMemoryFs({ 'data/links/A.json': '{"version":1,"line":"A","links":{"k":1},"snaps":{}}' });
    await renameLineLinks(fs, 'A', 'C');
    expect(JSON.parse(/** @type {string} */ (await readText(fs, 'data/links/C.json')))).toMatchObject({ line: 'C', links: { k: 1 } });
    expect(await readText(fs, 'data/links/A.json')).toBeNull();
  });
});

describe('migrateProject', () => {
  it('an upgrade keeps the other fields of the project file (F2)', async () => {
    const fs = createMemoryFs({ 'data/nepos-project.json': '{"formatVersion":1}' });
    const meta = { formatVersion: 1, name: 'Mine', codespace: 'ABC', somethingNewer: { keep: true } };
    const up = await migrateProject(fs, meta, { now, target: 2, migrations: [{ from: 1, run: async () => {} }] });
    expect(up).toEqual({ ...meta, formatVersion: 2 });
    expect(JSON.parse(/** @type {string} */ (await readText(fs, 'data/nepos-project.json')))).toEqual({ ...meta, formatVersion: 2 });
  });
});

describe('writeRoute', () => {
  it('a backup that cannot be written stops the save and leaves the file as it was (R2, R5)', async () => {
    const mem = createMemoryFs({ 'data/routes/10.txt': 'old' });
    const fs = /** @type {any} */ ({ ...mem, writeBytes: async (/** @type {string} */ p, /** @type {Uint8Array} */ b) => { if (p.startsWith(BACKUPS_DIR)) throw new Error('disk full'); return mem.writeBytes(p, b); } });
    await expect(writeRoute(fs, '10', 'new text', { now })).rejects.toThrow('disk full');
    expect(await readText(mem, 'data/routes/10.txt')).toBe('old');
  });
  it('a failed write is reported to the caller (R3)', async () => {
    const mem = createMemoryFs({});
    const fs = /** @type {any} */ ({ ...mem, writeBytes: async () => { throw new Error('locked'); } });
    await expect(writeRoute(fs, '10', 'text', { now })).rejects.toThrow('locked');
  });
});

describe('openProject says which JSON file it could not read (O2, O3)', () => {
  /** @param {string} file @param {string} field */
  async function opened(file, field) {
    const fs = createMemoryFs();
    await createProject(fs, { name: 'P', codespace: 'TST' });
    await fs.writeBytes(file, enc('[{'));
    const o = /** @type {any} */ (await openProject(fs));
    expect(o.ok).toBe(true);
    return o[field];
  }
  it('fares.json', async () => { expect(await opened('data/fares.json', 'faresError')).toBe('unreadable'); });
  it('vehicles.json', async () => { expect(await opened('data/vehicles.json', 'vehiclesError')).toBe('unreadable'); });
});
