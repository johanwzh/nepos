// The project's own list of networks that no line uses (review 17, backlog 153): data/networks.json, optional, read and written like
// data/vehicles.json. The lines carry the networks they use (#NTV); this file only keeps the ones left over.
import { describe, it, expect } from 'vitest';
import { createMemoryFs, readText } from '../../src/project/fs.js';
import { createProject } from '../../src/project/create.js';
import { readNetworks, writeNetworks } from '../../src/project/networks-store.js';
import { openProject } from '../../src/project/open.js';

const N1 = { id: 'n1', name: 'Bybane', code: 'B2', authorityId: 'TST:Authority:1', colour: '#336699' };

describe('data/networks.json', () => {
  it('a project without the file has no kept networks and no error', async () => {
    expect(await readNetworks(createMemoryFs())).toEqual({ networks: [], error: null });
  });
  it('round-trips, and keeps a backup of the earlier version', async () => {
    const fs = createMemoryFs();
    await writeNetworks(fs, [N1]);
    await writeNetworks(fs, [N1, { ...N1, id: 'n2', name: 'Ekspress', code: 'E1' }]);
    expect((await readNetworks(fs)).networks.map((n) => n.name)).toEqual(['Bybane', 'Ekspress']);
    expect((await fs.list('data/backups')).some((/** @type {{ name: string }} */ f) => f.name.startsWith('networks.'))).toBe(true);
  });
  it('a file that is not a list of networks is unreadable, and nothing is made up from it', async () => {
    const fs = createMemoryFs({ 'data/networks.json': '{"oops":1}' });
    expect(await readNetworks(fs)).toEqual({ networks: [], error: 'unreadable' });
    const bad = createMemoryFs({ 'data/networks.json': '[{"name":"no id"}]' });
    expect((await readNetworks(bad)).error).toBe('unreadable');
    const broken = createMemoryFs({ 'data/networks.json': '[{' });
    expect((await readNetworks(broken)).error).toBe('unreadable');
  });
  it('a field this Nepos does not know is kept when the list is written again', async () => {
    const fs = createMemoryFs({ 'data/networks.json': JSON.stringify([{ ...N1, future: 'x' }]) });
    const { networks } = await readNetworks(fs);
    await writeNetworks(fs, networks);
    expect(JSON.parse(/** @type {string} */ (await readText(fs, 'data/networks.json')))[0].future).toBe('x');
  });
  it('opening a project gives the kept networks, and an unreadable file is reported without stopping it', async () => {
    const fs = createMemoryFs(); await createProject(fs, { name: 'T', codespace: 'TST' });
    await writeNetworks(fs, [N1]);
    const opened = /** @type {any} */ (await openProject(fs));
    expect(opened.networks).toEqual([N1]); expect(opened.networksError).toBeNull();
    await fs.writeBytes('data/networks.json', new TextEncoder().encode('nope'));
    const again = /** @type {any} */ (await openProject(fs));
    expect(again.ok).toBe(true); expect(again.networksError).toBe('unreadable');
  });
});
