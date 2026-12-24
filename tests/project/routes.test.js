import { describe, it, expect } from 'vitest';
import { createMemoryFs } from '../../src/project/fs.js';
import { listRoutes, readRoute, writeRoute, routeSavedAt } from '../../src/project/routes.js';
import { encodeWin1252, decodeWin1252 } from '../../src/core/ern/win1252.js';

const now = new Date(2026, 9, 13, 12, 0, 0);

describe('route files', () => {
  it('lists route codes, numbers in numeric order', async () => {
    const fs = createMemoryFs({
      'data/routes/9.txt': '', 'data/routes/10.txt': '', 'data/routes/64.txt': '',
      'data/routes/Ø-ekspress.txt': '', 'data/routes/A1.txt': '', 'data/routes/notes.md': '',
    });
    expect(await listRoutes(fs)).toEqual(['9', '10', '64', 'A1', 'Ø-ekspress']);
  });

  it('lists nothing when there is no routes folder', async () => {
    expect(await listRoutes(createMemoryFs())).toEqual([]);
  });

  it('reads Windows-1252 and writes it back the same way', async () => {
    const fs = createMemoryFs({ 'data/routes/10.txt': encodeWin1252('#RUT;-1;10;Florø – Bergen;;6;\r\n') });
    expect(await readRoute(fs, '10')).toBe('#RUT;-1;10;Florø – Bergen;;6;\r\n');
    await writeRoute(fs, '20', 'Æ€', { now });
    expect([...(await fs.readBytes('data/routes/20.txt'))]).toEqual([0xc6, 0x80]);
    expect(await readRoute(fs, 'missing')).toBe(null);
  });

  it('backs up the previous version before overwriting', async () => {
    const fs = createMemoryFs({ 'data/routes/10.txt': encodeWin1252('original') });
    await writeRoute(fs, '10', 'new', { now });
    expect(decodeWin1252(await fs.readBytes('data/backups/10.2026-10-13T120000.txt'))).toBe('original');
    expect(await readRoute(fs, '10')).toBe('new');
  });

  it('does not back up a route that did not exist', async () => {
    const fs = createMemoryFs();
    await writeRoute(fs, '10', 'first', { now });
    expect(fs.paths()).toEqual(['data/routes/10.txt']);
  });

  it('keeps the original when the same route is saved twice in one second', async () => {
    const fs = createMemoryFs({ 'data/routes/10.txt': encodeWin1252('original') });
    await writeRoute(fs, '10', 'second', { now });
    await writeRoute(fs, '10', 'third', { now });
    expect(decodeWin1252(await fs.readBytes('data/backups/10.2026-10-13T120000.txt'))).toBe('original');
    expect(decodeWin1252(await fs.readBytes('data/backups/10.2026-10-13T120000-2.txt'))).toBe('second');
    expect(await readRoute(fs, '10')).toBe('third');
  });

  it('saving the same text again writes nothing and makes no backup (review 6)', async () => {
    const fs = createMemoryFs({ 'data/routes/10.txt': encodeWin1252('same') });
    for (let i = 0; i < 12; i++) await writeRoute(fs, '10', 'same', { now: new Date(2026, 9, 13, 12, 0, i) });
    expect(fs.paths()).toEqual(['data/routes/10.txt']);
  });

  it('twelve presses of Ctrl+S after one real change leave the older versions in place (review 6)', async () => {
    const fs = createMemoryFs({ 'data/routes/10.txt': encodeWin1252('v1') });
    await writeRoute(fs, '10', 'v2', { now: new Date(2026, 9, 13, 12, 0, 0) });
    await writeRoute(fs, '10', 'v3', { now: new Date(2026, 9, 13, 12, 0, 5) });
    for (let i = 0; i < 12; i++) await writeRoute(fs, '10', 'v3', { now: new Date(2026, 9, 13, 12, 1, i) });
    const backups = fs.paths().filter((p) => p.startsWith('data/backups/'));
    expect(backups).toHaveLength(2);
    expect(decodeWin1252(await fs.readBytes(backups[0]))).toBe('v1');
  });

  it('a change that only shows after encoding still counts as a change', async () => {
    const fs = createMemoryFs({ 'data/routes/10.txt': encodeWin1252('Cahput') });
    await writeRoute(fs, '10', 'Čahput', { now }); // saved as "?ahput": different from the old file
    expect(fs.paths().filter((p) => p.startsWith('data/backups/'))).toHaveLength(1);
  });
});

describe('writing a line with a letter in two parts (review 1)', () => {
  it('writeRoute saves "A" + a ring above as the one letter \u00C5', async () => {
    const fs = createMemoryFs();
    await writeRoute(fs, '9', '#LEV;T;TST\r\n#RUT;-1;1;A\u030Asen;;6;\r\n');
    expect(await readRoute(fs, '9')).toContain('\u00C5sen');
  });
});

describe('when a line file was last saved (point 14)', () => {
  it('is the time the folder gives, null for a missing file, and null when the folder cannot say', async () => {
    const fs = createMemoryFs();
    await writeRoute(fs, '9', '#LEV;T;TST\r\n#RUT;-1;1;A;;6;\r\n');
    expect(Math.abs(/** @type {number} */ (await routeSavedAt(fs, '9')) - Date.now())).toBeLessThan(5000);
    expect(await routeSavedAt(fs, 'nope')).toBe(null);
    const old = /** @type {any} */ ({ ...fs, modified: undefined });
    expect(await routeSavedAt(old, '9')).toBe(null);
    expect(await routeSavedAt(/** @type {any} */ ({ modified: async () => { throw new Error('x'); } }), '9')).toBe(null);
  });
});
