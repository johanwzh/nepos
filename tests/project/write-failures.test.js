// Writing and opening in the project folder: what a failed write, a backup, a rename and an upgrade must do (review 77, backlog 153).
// Each test holds a fault in place that the older tests let through when it was put into the code on purpose.
import { describe, it, expect } from 'vitest';
import { createMemoryFs } from '../../src/project/fs.js';
import { writeRoute } from '../../src/project/routes.js';
import { pruneBackups } from '../../src/project/layout.js';
import { renameLineLinks, emptyLineLinks } from '../../src/project/links-store.js';
import { migrateProject } from '../../src/project/format.js';
import { openProject } from '../../src/project/open.js';
import { createProject } from '../../src/project/create.js';
import { encodeWin1252, decodeWin1252 } from '../../src/core/ern/win1252.js';

const now = new Date(2026, 9, 13, 12, 0, 0);

describe('writing a line', () => {
  it('a backup that cannot be written stops the save', async () => {
    const mem = createMemoryFs({ 'data/routes/1.txt': encodeWin1252('old') });
    const fs = { ...mem, writeBytes: async (p, b) => { if (p.startsWith('data/backups/')) throw new Error('disk full'); return mem.writeBytes(p, b); } };
    await expect(writeRoute(fs, '1', 'new', { now })).rejects.toThrow('disk full');
    expect(decodeWin1252(await mem.readBytes('data/routes/1.txt'))).toBe('old');
  });
  it('a write that fails is reported to the caller', async () => {
    const mem = createMemoryFs();
    const fs = { ...mem, writeBytes: async () => { throw new Error('disk full'); } };
    await expect(writeRoute(fs, '1', 'new', { now })).rejects.toThrow('disk full');
  });
  it('the backup is there before the line is written', async () => {
    const mem = createMemoryFs({ 'data/routes/1.txt': encodeWin1252('old') }); const order = [];
    const fs = { ...mem, writeBytes: async (p, b) => { order.push(p.split('/')[1]); return mem.writeBytes(p, b); } };
    await writeRoute(fs, '1', 'new', { now });
    expect(order).toEqual(['backups', 'routes']);
  });
});

describe('the project folder', () => {
  it('of two backups in the same second the older goes', async () => {
    const files = {}; for (let i = 1; i <= 11; i++) files[`data/backups/7.2026-10-24T100000${i === 1 ? '' : `-${i}`}.txt`] = String(i);
    const fs = createMemoryFs(files);
    expect(await pruneBackups(fs, '7')).toBe(1);
    expect(await fs.readBytes('data/backups/7.2026-10-24T100000.txt')).toBe(null);
    expect(await fs.readBytes('data/backups/7.2026-10-24T100000-11.txt')).not.toBe(null);
  });
  it('renaming to a line that has links keeps that line\'s links', async () => {
    const l2 = JSON.stringify({ ...emptyLineLinks('L2'), snaps: { q: 1 } });
    const fs = createMemoryFs({ 'data/links/L1.json': JSON.stringify(emptyLineLinks('L1')), 'data/links/L2.json': l2 });
    await renameLineLinks(fs, 'L1', 'L2');
    expect(new TextDecoder().decode(await fs.readBytes('data/links/L2.json'))).toBe(l2);
  });
  it('an upgrade keeps every field of the project file', async () => {
    const meta = { formatVersion: 1, name: 'X', codespace: 'ABC', orgExportMode: 'nog', later: 5 };
    const fs = createMemoryFs({ 'data/nepos-project.json': JSON.stringify(meta) });
    expect(await migrateProject(fs, meta, { now, migrations: [{ from: 1, run: async () => {} }], target: 2 })).toEqual({ ...meta, formatVersion: 2 });
  });
  for (const [file, key] of [['fares.json', 'faresError'], ['vehicles.json', 'vehiclesError']]) it(`a broken ${file} is said when the project opens`, async () => {
    const fs = createMemoryFs(); await createProject(fs, { name: 'T', codespace: 'TST' });
    await fs.writeBytes(`data/${file}`, new TextEncoder().encode('{nope'));
    const o = await openProject(fs);
    expect(o[key]).toBeTruthy();
  });
});
