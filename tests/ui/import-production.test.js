// @vitest-environment jsdom
// The Import tab ships in 2.7: a production build shows it too (user 2026-11-12, backlog 98).
import { describe, it, expect, afterEach, vi } from 'vitest';
import { loadAppMarkup } from './dom-setup.js';

const press = (/** @type {string} */ key, opts = {}) => document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...opts }));

/** The UI modules as a production build has them. */
async function prod() {
  vi.stubEnv('DEV', false);
  vi.resetModules();
  loadAppMarkup();
  const shell = await import('../../src/ui/shell.js');
  const page = await import('../../src/ui/import-page.js');
  const help = await import('../../src/ui/help.js');
  const { app } = await import('../../src/ui/state.js');
  shell.initShell();
  page.initImportPage();
  app.meta = { formatVersion: 1, name: 'X', codespace: 'TST' };
  shell.refreshAll();
  return { shell, help };
}

afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

describe('the Import tab in a production build', () => {
  it('is shown, and Alt+7 opens it (after Fares and Resources)', async () => {
    const { shell } = await prod();
    const tab = /** @type {HTMLElement} */ (document.querySelector('.tab[data-page="import"]'));
    expect(tab.hidden).toBe(false);
    shell.setPage('lines');
    press('7', { altKey: true });
    expect(shell.currentPage()).toBe('import');
  });

  it('the keyboard shortcuts leave Alt+9 out', async () => {
    const { help } = await prod();
    help.showShortcuts();
    const keys = [...document.querySelectorAll('#help-body kbd')].map((k) => k.textContent);
    expect(keys).toContain('Alt+L');
    expect(keys).not.toContain('Alt+9');
  });
});
