// @vitest-environment jsdom
// External datasets ship in 2.8.3: a production build has the Project settings group and the Export page section too
// (the Antu test of a delivery with a second source passed; user 2026-12-22, backlog 163).
import { describe, it, expect, afterEach, vi } from 'vitest';
import { loadAppMarkup } from './dom-setup.js';

/** The UI modules as a production build has them. */
async function prod() {
  vi.stubEnv('DEV', false);
  vi.resetModules();
  loadAppMarkup();
  const features = await import('../../src/ui/features.js');
  const shell = await import('../../src/ui/shell.js');
  const { app } = await import('../../src/ui/state.js');
  shell.initShell();
  app.meta = { formatVersion: 1, name: 'X', codespace: 'TST' };
  shell.openProjectSettings();
  return { features };
}

afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

describe('external datasets in a production build', () => {
  it('the flag is on', async () => {
    const { features } = await prod();
    expect(features.EXTERNAL).toBe(true);
  });

  it('Project settings has the group', async () => {
    await prod();
    const g = /** @type {HTMLElement} */ (document.getElementById('settings-external'));
    expect(g.hidden).toBe(false);
  });
});
