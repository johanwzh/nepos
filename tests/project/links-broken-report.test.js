// A links file that cannot be read is moved to data/backups and the line starts without routes (as before); the reader now says
// which line's file it was and where it is kept, so the opening can tell the user (click test 40, backlog 153).
import { describe, it, expect } from 'vitest';
import { createMemoryFs } from '../../src/project/fs.js';
import { readAllLinks, readLineLinks, emptyLineLinks } from '../../src/project/links-store.js';

describe('a broken links file is reported', () => {
  it('readAllLinks names the line and the backup path; the other lines are read; the broken one starts empty', async () => {
    const fs = createMemoryFs({ 'data/links/L1.json': '{ not json', 'data/links/L2.json': JSON.stringify(emptyLineLinks('L2')) });
    /** @type {{ code: string, backup: string }[]} */ const broken = [];
    const all = await readAllLinks(fs, { onBroken: (b) => broken.push(b) });
    expect(broken).toHaveLength(1);
    expect(broken[0].code).toBe('L1');
    expect(broken[0].backup).toMatch(/^data\/backups\/links-L1\..+\.broken\.json$/);
    expect(fs.paths()).toContain(broken[0].backup);
    expect(fs.paths()).not.toContain('data/links/L1.json');
    expect([...all.keys()].sort()).toEqual(['L1', 'L2']);
    expect(all.get('L1')).toEqual(emptyLineLinks('L1'));
  });
  it('a readable file reports nothing, and the callback is optional', async () => {
    const fs = createMemoryFs({ 'data/links/L1.json': JSON.stringify(emptyLineLinks('L1')) });
    let called = 0;
    await readAllLinks(fs, { onBroken: () => { called++; } });
    expect(called).toBe(0);
    await expect(readAllLinks(createMemoryFs({ 'data/links/L1.json': '{ not json' }))).resolves.toBeInstanceOf(Map);
  });
  it('readLineLinks reports the same way', async () => {
    const fs = createMemoryFs({ 'data/links/L1.json': '{"version":1,"links":[]}' });
    /** @type {any[]} */ const broken = [];
    await readLineLinks(fs, 'L1', { onBroken: (b) => broken.push(b) });
    expect(broken.map((b) => b.code)).toEqual(['L1']);
  });
});
