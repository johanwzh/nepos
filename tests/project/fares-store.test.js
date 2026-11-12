// Fares (backlog 125): data/fares.json is read forgivingly, written with a backup, and comes with the project when it opens.
import { describe, it, expect } from 'vitest';
import { createMemoryFs, readText } from '../../src/project/fs.js';
import { readFares, writeFares } from '../../src/project/fares-store.js';
import { createProject } from '../../src/project/create.js';
import { openProject } from '../../src/project/open.js';
import { defaultCategories, newProduct } from '../../src/core/fares.js';

const enc = (/** @type {string} */ s) => new TextEncoder().encode(s);

describe('fares store (backlog 125)', () => {
  it('a project without the file has no fares; broken JSON or a non-object is unreadable', async () => {
    const fs = createMemoryFs();
    expect(await readFares(fs)).toEqual({ fares: { categories: [], products: [] }, error: null });
    await fs.writeBytes('data/fares.json', enc('{nope'));
    expect((await readFares(fs)).error).toBe('unreadable');
    await fs.writeBytes('data/fares.json', enc('[1]'));
    expect((await readFares(fs)).error).toBe('unreadable');
  });

  it('writes and reads back, keeping a field this Nepos does not know', async () => {
    const fs = createMemoryFs();
    const cats = defaultCategories({ adult: 'Voksen', child: 'Barn', senior: 'Honnør' });
    const p = { ...newProduct('Enkelt', cats), prices: { 'a>b': 50 } };
    await writeFares(fs, /** @type {any} */ ({ categories: cats, products: [p], future: { x: 1 } }));
    const back = await readFares(fs);
    expect(back.error).toBeNull();
    expect(back.fares).toMatchObject({ categories: cats, products: [p], future: { x: 1 } });
    expect(JSON.parse(/** @type {string} */ (await readText(fs, 'data/fares.json'))).products[0].name).toBe('Enkelt');
  });

  it('a second, different write keeps a backup of the first', async () => {
    const fs = createMemoryFs();
    await writeFares(fs, { categories: [], products: [newProduct('A', [])] });
    await writeFares(fs, { categories: [], products: [newProduct('B', [])] }, { now: new Date('2026-11-12T10:00:00Z') });
    const files = await fs.list('data/backups');
    expect(files.some((f) => /fares\./.test(f.name))).toBe(true);
  });

  it('comes with the project when it opens', async () => {
    const fs = createMemoryFs();
    await createProject(fs, { name: 'T', codespace: 'TST' });
    const p = newProduct('Enkelt', defaultCategories({ adult: 'V', child: 'B', senior: 'H' }));
    await writeFares(fs, { categories: [], products: [p] });
    const o = await openProject(fs);
    expect(o.ok && o.fares.products.map((x) => x.name)).toEqual(['Enkelt']);
    expect(o.ok && o.faresError).toBeNull();
  });
});
