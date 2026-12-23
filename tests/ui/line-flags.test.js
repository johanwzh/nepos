// @vitest-environment jsdom
// The Public / Exported switches on the Lines list write the file at once (review 20, backlog 153). A line changed on disk behind the
// app (another tab, a colleague through a synced folder) keeps that change: the switch goes on the file as it is now.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadAppMarkup } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell } from '../../src/ui/shell.js';
import { toggleLineFlag } from '../../src/ui/line-flags.js';
import { createMemoryFs } from '../../src/project/fs.js';
import { createProject } from '../../src/project/create.js';
import { writeRoute, readRoute } from '../../src/project/routes.js';
import { checkRouteFile } from '../../src/core/integrity/check.js';
import { parseERN } from '../../src/core/ern/parse.js';
import { miniErn } from '../fixtures/mini-line.js';

/** @type {any} */ let fs;
const withName = (/** @type {string} */ name) => miniErn().replace('Alfa - Delta', name);
/** The project as the app loaded it: line 31 saved as `text`. @param {string} text */
async function load(text) {
  await writeRoute(fs, '31', text);
  app.fs = fs;
  app.routes = [{ code: '31', text, ...checkRouteFile(text) }];
  app.drafts = new Map(); app.activeRoute = null; app.routeState = null;
}
const backups = async () => (await fs.list('data/backups')).length;

beforeEach(async () => {
  loadAppMarkup(); initShell(); window.confirm = vi.fn(() => true);
  fs = createMemoryFs(); await createProject(fs, { name: 'T', codespace: 'TST' });
});

describe('switching a line on the list', () => {
  it('sets the flag and nothing else, with no backup (as before)', async () => {
    await load(withName('Alfa - Delta'));
    const before = await backups();
    expect(await toggleLineFlag(['31'], 'exported', false)).toEqual({ edited: ['31'], skipped: [] });
    expect(parseERN(await readRoute(fs, '31')).exported).toBe(false);
    expect(await backups()).toBe(before);
  });
  it('a line changed on disk behind the app keeps that change', async () => {
    await load(withName('Alfa - Delta'));
    await writeRoute(fs, '31', withName('Navn fra en kollega'), { backup: false }); // another tab, behind this one
    await toggleLineFlag(['31'], 'exported', false);
    const disk = parseERN(await readRoute(fs, '31'));
    expect(disk.routeName).toBe('Navn fra en kollega'); expect(disk.exported).toBe(false);
    expect(parseERN(/** @type {any} */ (app.routes[0]).text).routeName).toBe('Navn fra en kollega'); // the app follows the file
  });
  it('a line that is damaged on disk is left alone and named', async () => {
    await load(withName('Alfa - Delta'));
    const broken = withName('Alfa - Delta') + '#TRC;9;nonsense\r\n';
    await writeRoute(fs, '31', broken, { backup: false });
    expect(checkRouteFile(broken).status).toBe('damaged');
    expect(await toggleLineFlag(['31'], 'exported', false)).toEqual({ edited: [], skipped: ['31'] });
    expect(await readRoute(fs, '31')).toBe(broken);
  });
  it('a letter the file cannot hold does not make the line look changed', async () => {
    const text = withName('Čáhput');
    await load(text); // saved: the file has "?áhput", the app still has the text it saved
    await toggleLineFlag(['31'], 'isPublic', false);
    expect(parseERN(await readRoute(fs, '31')).isPublic).toBe(false);
    expect(parseERN(/** @type {any} */ (app.routes[0]).text).routeName).toBe('Čáhput');
  });
  it('a line whose file has gone is written from what the app has', async () => {
    await load(withName('Alfa - Delta'));
    await fs.remove('data/routes/31.txt');
    await toggleLineFlag(['31'], 'exported', false);
    expect(parseERN(await readRoute(fs, '31')).exported).toBe(false);
  });
});
