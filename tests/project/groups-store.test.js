import { describe, it, expect } from 'vitest';
import { createMemoryFs, readText } from '../../src/project/fs.js';
import { readGroups, writeGroups, newGroup } from '../../src/project/groups-store.js';
import { createProject } from '../../src/project/create.js';
import { openProject } from '../../src/project/open.js';

describe('groups of lines (backlog 132)', () => {
  it('writes and reads data/groups-of-lines.json', async () => {
    const fs = createMemoryFs();
    const g = { ...newGroup('#2f6fb5'), name: 'Night', code: 'N', pog: 'nightLines', lines: ['a', 'b'] };
    await writeGroups(fs, [g]);
    expect(JSON.parse(/** @type {string} */ (await readText(fs, 'data/groups-of-lines.json')))).toEqual([g]);
    expect(await readGroups(fs)).toEqual({ groups: [g], error: null });
  });
  it('a project without the file has no groups; a broken file is unreadable', async () => {
    const fs = createMemoryFs();
    expect(await readGroups(fs)).toEqual({ groups: [], error: null });
    await fs.writeBytes('data/groups-of-lines.json', new TextEncoder().encode('{"id":1}'));
    expect((await readGroups(fs)).error).toBe('unreadable');
  });
  it('keeps a field this Nepos does not know when saved again', async () => {
    const fs = createMemoryFs();
    await fs.writeBytes('data/groups-of-lines.json', new TextEncoder().encode(JSON.stringify([{ id: 'g', name: 'X', code: 'X', pog: '', colour: '', emoji: '', lines: ['l'], future: 7 }])));
    const { groups } = await readGroups(fs);
    await writeGroups(fs, groups);
    expect(JSON.parse(/** @type {string} */ (await readText(fs, 'data/groups-of-lines.json')))[0]).toMatchObject({ id: 'g', future: 7 });
  });
  it('comes with the project when it opens', async () => {
    const fs = createMemoryFs();
    await createProject(fs, { name: 'T', codespace: 'TST' });
    await writeGroups(fs, [{ ...newGroup(), name: 'Night' }]);
    const opened = /** @type {any} */ (await openProject(fs));
    expect(opened.groups.map((/** @type {any} */ g) => g.name)).toEqual(['Night']);
    expect(opened.groupsError).toBeNull();
  });
});
