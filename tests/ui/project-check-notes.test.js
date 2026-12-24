// @vitest-environment jsdom
// The mild remarks of the file check (review 65): a file Nepos opens fine but does not keep everything of (vehicle signs, other
// languages) says so in the project check, last, as hints, with a text in both languages for every note code.
import { describe, it, expect, beforeEach } from 'vitest';
import { loadAppMarkup, flush } from './dom-setup.js';
import { initShell, setPage } from '../../src/ui/shell.js';
import { initNavigator } from '../../src/ui/navigator.js';
import { initProjectUi, openFs, showProjectCheck } from '../../src/ui/project-ui.js';
import { createMemoryFs } from '../../src/project/fs.js';
import { createProject } from '../../src/project/create.js';
import { writeRoute } from '../../src/project/routes.js';
import { miniErn } from '../fixtures/mini-line.js';
import { STRINGS } from '../../src/i18n/strings.js';

const settle = async () => { for (let i = 0; i < 8; i++) await flush(); };
const dlg = () => /** @type {HTMLDialogElement} */ (document.getElementById('check-dlg'));
const body = () => document.getElementById('check-body')?.textContent ?? '';

beforeEach(async () => {
  loadAppMarkup(); initShell(); setPage('edit'); initNavigator(); await initProjectUi({ restoreLast: false });
  const fs = createMemoryFs(); await createProject(fs, { name: 'Test', codespace: 'TST' });
  await writeRoute(fs, '31', miniErn({ extra: ['#DSS;1;FLORØ;;'] }));
  await writeRoute(fs, '32', miniErn());
  await openFs(fs); await settle();
  if (dlg().open) dlg().close();
});

describe('the project check shows the file check\'s notes', () => {
  it('a file with a vehicle sign: its note is in the check, under the file, and no other file is named', async () => {
    showProjectCheck({ always: true });
    expect(body()).toContain('Skilt på kjøretøyet (#DSS) tas ikke vare på');
    expect(body()).toContain('31');
    expect(body()).not.toContain('32');
    expect(dlg().querySelector('.n2-hint')).not.toBeNull();
  });
  it('the heading over the notes is "Å se på" (a "merknad" is also the note passengers see; point 15 B, user 2026-12-25)', () => {
    showProjectCheck({ always: true });
    const heads = [...dlg().querySelectorAll('.n2-file-head')].map((h) => h.textContent);
    expect(heads).toContain('Å se på');
    expect(heads).not.toContain('Merknader');
    expect(STRINGS.en.checkRemarks).toBe('To look at');
  });
  it('notes alone do not open the check by themselves on opening a project', () => {
    expect(dlg().open).toBe(false);
  });
});

describe('every note code has a text in both languages', () => {
  it('sign-not-kept, destination-language-not-kept, destination-via-loop, no-periods', () => {
    for (const code of ['sign-not-kept', 'destination-language-not-kept', 'destination-via-loop', 'no-periods']) {
      for (const lang of /** @type {const} */ (['en', 'no'])) expect(STRINGS[lang][`issue:${code}`], `${lang} ${code}`).toBeTruthy();
    }
  });
});
