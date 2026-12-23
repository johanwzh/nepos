// @vitest-environment jsdom
// A project whose links file for one line is broken opens as before (the file moves to data/backups, the line has no routes), and now
// says so: the project check names the line, says its routes were not read, and where the file is kept (click test 40, backlog 153).
import { describe, it, expect, beforeEach } from 'vitest';
import { loadAppMarkup, flush } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell, setPage } from '../../src/ui/shell.js';
import { initNavigator } from '../../src/ui/navigator.js';
import { initProjectUi, openFs } from '../../src/ui/project-ui.js';
import { createMemoryFs } from '../../src/project/fs.js';
import { createProject } from '../../src/project/create.js';
import { writeRoute } from '../../src/project/routes.js';
import { miniErn } from '../fixtures/mini-line.js';
import { STRINGS } from '../../src/i18n/strings.js';

const settle = async () => { for (let i = 0; i < 8; i++) await flush(); };
const dlg = () => /** @type {HTMLDialogElement} */ (document.getElementById('check-dlg'));
const body = () => document.getElementById('check-body')?.textContent ?? '';
/** @type {any} */ let fs;

beforeEach(async () => {
  loadAppMarkup(); initShell(); setPage('edit'); initNavigator(); await initProjectUi({ restoreLast: false });
  fs = createMemoryFs(); await createProject(fs, { name: 'Test', codespace: 'TST' });
  await writeRoute(fs, '31', miniErn()); await writeRoute(fs, '32', miniErn());
});

describe('a broken links file', () => {
  it('opens the project check, which names the line, says the routes were not read and where the file is kept', async () => {
    await fs.writeBytes('data/links/31.json', new TextEncoder().encode('{ not json'));
    await openFs(fs); await settle();
    expect(dlg().open).toBe(true);
    const backup = fs.paths().find((p) => /^data\/backups\/links-31\..+\.broken\.json$/.test(p));
    expect(backup).toBeTruthy();
    expect(body()).toContain('Rutene for');
    expect(body()).toContain('ble ikke lest');
    expect(body()).toContain(String(backup));
    expect(body()).not.toContain('32');
    expect(app.lineLinks.get('31')?.links).toEqual({}); // the line opens without routes, as before
    expect(fs.paths()).not.toContain('data/links/31.json');
  });
  it('no broken file, no such note', async () => {
    await openFs(fs); await settle();
    expect(body()).not.toContain('ble ikke lest');
  });
  it('the text exists in both languages and names the line and the file', () => {
    for (const lang of /** @type {const} */ (['en', 'no'])) {
      const text = String(/** @type {any} */ (STRINGS[lang].linksBroken)('BUS1 Oslo', 'data/backups/links-31.x.broken.json'));
      expect(text).toContain('BUS1 Oslo'); expect(text).toContain('data/backups/links-31.x.broken.json');
    }
  });
});
