// @vitest-environment jsdom
// A project that cannot be read does not stop Nepos (review 40, backlog 153): the message names the file and the app stays usable.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadAppMarkup, flush } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell } from '../../src/ui/shell.js';
import { initProjectUi, openFs } from '../../src/ui/project-ui.js';
import { createMemoryFs } from '../../src/project/fs.js';
import { createProject } from '../../src/project/create.js';
import { writeRoute } from '../../src/project/routes.js';
import { readAllLinks } from '../../src/project/links-store.js';
import { sample } from '../fixtures/sample-project.js';

const msg = () => document.getElementById('msg-text')?.textContent ?? '';
beforeEach(() => { loadAppMarkup(); initShell(); window.confirm = vi.fn(() => true); window.alert = vi.fn(); });

/** @param {any} fs @param {(p: string) => boolean} bad */
const withBad = (fs, bad) => ({ ...fs, readBytes: async (/** @type {string} */ p) => { if (bad(p)) throw new DOMException('not allowed to read', 'NotReadableError'); return fs.readBytes(p); } });

describe('opening a project', () => {
  it('a links file that cannot be read: a message names it, and nothing is half-opened', async () => {
    const fs = createMemoryFs(); await createProject(fs, { name: 'Test', codespace: 'TST' });
    await writeRoute(fs, '20', sample.routes[1].text);
    await fs.writeBytes('data/links/20.json', new TextEncoder().encode('{"version":1,"line":"20","links":{},"snaps":{}}'));
    app.routes = []; app.fs = null;
    const ok = await openFs(withBad(fs, (p) => p.endsWith('links/20.json')));
    expect(ok).toBe(false);
    expect(msg()).toContain('links/20.json');
    expect(app.fs).toBeNull();
  });
  it('readAllLinks names the file it could not read', async () => {
    const fs = createMemoryFs();
    await fs.writeBytes('data/links/7.json', new TextEncoder().encode('{}'));
    await expect(readAllLinks(withBad(fs, (p) => p.endsWith('links/7.json')))).rejects.toThrow('links/7.json');
  });
  it('a line file that cannot be read still lets the project open, with the line marked damaged', async () => {
    const fs = createMemoryFs(); await createProject(fs, { name: 'Test', codespace: 'TST' });
    await writeRoute(fs, '20', sample.routes[1].text); await writeRoute(fs, '30', sample.routes[1].text);
    const ok = await openFs(withBad(fs, (p) => p.endsWith('/30.txt')));
    expect(ok).toBe(true);
    expect(app.routes.find((r) => r.code === '30')?.status).toBe('damaged');
  });
});

describe('starting the app', () => {
  it('an error while reopening the last project is shown and the start goes on', async () => {
    vi.resetModules();
    vi.doMock('../../src/ui/recent-folders.js', () => ({
      loadRecentFolders: async () => { throw new Error('the browser storage is damaged'); },
      rememberFolder: async () => {}, forgetFolder: async () => {}, keepRecentFolders: async () => {},
    }));
    vi.doMock('../../src/project/folder-access.js', () => ({ hasFolderAccess: () => true }));
    const mod = await import('../../src/ui/project-ui.js');
    loadAppMarkup();
    await expect(mod.initProjectUi({ restoreLast: true })).resolves.toBeUndefined();
    await flush();
    expect(msg()).toContain('the browser storage is damaged');
    vi.doUnmock('../../src/ui/recent-folders.js'); vi.doUnmock('../../src/project/folder-access.js');
  });
});
