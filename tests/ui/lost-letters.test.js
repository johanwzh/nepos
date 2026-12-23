// @vitest-environment jsdom
// Letters the line file cannot hold (č đ ŋ ŧ, arrows) are no longer saved as "?" without a word (review 1, backlog 153): saving asks first,
// naming the letters and where they are; a letter typed in two parts is saved as the one letter. The file format is not changed.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadAppMarkup, flush } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell, setPage } from '../../src/ui/shell.js';
import { initNavigator } from '../../src/ui/navigator.js';
import { initProjectUi, openFs } from '../../src/ui/project-ui.js';
import { initGrid } from '../../src/ui/grid.js';
import { initFootnoteEditor } from '../../src/ui/footnote-editor.js';
import { initRouteEditor, selectRoute, saveRoute, saveRoutes } from '../../src/ui/route-editor.js';
import { unsavedCodes } from '../../src/ui/drafts.js';
import { duplicateLines } from '../../src/ui/line-batch.js';
import { createMemoryFs } from '../../src/project/fs.js';
import { createProject } from '../../src/project/create.js';
import { writeRoute, readRoute, listRoutes } from '../../src/project/routes.js';
import { miniErn } from '../fixtures/mini-line.js';

const settle = async () => { for (let i = 0; i < 8; i++) await flush(); };
let fs, wired = false;
beforeEach(async () => {
  loadAppMarkup(); initShell(); setPage('edit'); initNavigator(); await initProjectUi({ restoreLast: false });
  if (!wired) { initGrid(); initFootnoteEditor(); wired = true; }
  initRouteEditor();
  window.confirm = vi.fn(() => true); window.alert = vi.fn();
  fs = createMemoryFs(); await createProject(fs, { name: 'Test', codespace: 'TST' });
  await writeRoute(fs, '31', miniErn()); await openFs(fs);
  /** @type {HTMLDialogElement} */ (document.getElementById('check-dlg')).close();
  await selectRoute('31');
});
const askText = () => String(/** @type {any} */ (window.confirm).mock.calls.at(-1)?.[0] ?? '');
/** Type a line name the way the header field does. @param {string} v */
const typeName = (v) => { const n = /** @type {HTMLInputElement} */ (document.getElementById('rh-name')); n.focus(); n.value = v; n.dispatchEvent(new Event('input', { bubbles: true })); n.dispatchEvent(new Event('change', { bubbles: true })); };

describe('saving a line with letters the file cannot hold', () => {
  it('asks first, naming the letter and the text it is in', async () => {
    typeName('Čáhput');
    await saveRoute(); await settle();
    expect(window.confirm).toHaveBeenCalledTimes(1);
    expect(askText()).toContain('Č'); expect(askText()).toContain('Čáhput');
  });
  it('"no" writes nothing and the line stays unsaved', async () => {
    const before = await readRoute(fs, '31');
    window.confirm = vi.fn(() => false);
    typeName('Čáhput');
    expect(await saveRoute()).toBe(false); await settle();
    expect(await readRoute(fs, '31')).toBe(before); expect(app.dirty).toBe(true);
  });
  it('"yes" saves as before (the letter is "?" in the file)', async () => {
    typeName('Čáhput');
    expect(await saveRoute()).toBe(true);
    expect(await readRoute(fs, '31')).toContain('?áhput');
    // the project holds the text as the file does, so the export check does not call the file "changed on disk" (review of A)
    expect(app.routes.find((r) => r.code === '31')?.text).toBe(await readRoute(fs, '31'));
  });
  it('Save all keeps the text of a parked line as the file holds it too', async () => {
    const rs = structuredClone(app.routeState); rs.routeName = 'Oslo → Bergen';
    app.routeState = null; app.activeRoute = null; app.dirty = false; app.drafts.set('31', rs);
    expect(await saveRoutes(['31'])).toBe(true);
    expect(app.routes.find((r) => r.code === '31')?.text).toBe(await readRoute(fs, '31'));
  });
  it('a letter and its accent typed as two characters is saved as the one letter, with no question', async () => {
    typeName('A\u030Asen');
    expect(await saveRoute()).toBe(true);
    expect(window.confirm).not.toHaveBeenCalled();
    expect(await readRoute(fs, '31')).toContain('Åsen');
  });
  it('letters the file can hold (š ž æ ø å) are saved without a question', async () => {
    typeName('Šibenik Ž Ærø');
    expect(await saveRoute()).toBe(true);
    expect(window.confirm).not.toHaveBeenCalled();
  });
});

describe('Save all and Copy line', () => {
  it('a parked line with such a letter is asked about once, and left unsaved on "no"', async () => {
    const rs = structuredClone(app.routeState); rs.routeName = 'Oslo → Bergen';
    app.routeState = null; app.activeRoute = null; app.dirty = false; app.drafts.set('31', rs);
    window.confirm = vi.fn(() => false);
    expect(await saveRoutes(['31'])).toBe(false);
    expect(window.confirm).toHaveBeenCalledTimes(1);
    expect(askText()).toContain('→');
    expect(app.drafts.has('31')).toBe(true);
    expect(document.getElementById('msg-dlg')?.hasAttribute('open')).toBeFalsy(); // declined is not "could not save"
  });
  it('Copy line asks too, and "no" makes no copy', async () => {
    app.routeState.routeName = 'Čáhput'; app.dirty = true;
    window.confirm = vi.fn(() => false);
    await duplicateLines(['31']);
    expect(window.confirm).toHaveBeenCalledTimes(1);
    expect(await listRoutes(fs)).toEqual(['31']);
  });
});

describe('Save all with several lines that hold such letters (click test 1, backlog 153)', () => {
  /** Line 31 is open with a letter the file cannot hold; line 32 is parked with another. */
  const twoLines = async () => {
    await writeRoute(fs, '32', miniErn()); await openFs(fs);
    /** @type {HTMLDialogElement} */ (document.getElementById('check-dlg')).close();
    await selectRoute('32'); typeName('Oslo → Bergen');
    await selectRoute('31'); typeName('Čáhput');
    expect(unsavedCodes().sort()).toEqual(['31', '32']);
  };
  it('asks once for both, naming both lines, and "no" writes neither', async () => {
    await twoLines();
    const before = [await readRoute(fs, '31'), await readRoute(fs, '32')];
    window.confirm = vi.fn(() => false);
    expect(await saveRoutes(unsavedCodes())).toBe(false); await settle();
    expect(window.confirm).toHaveBeenCalledTimes(1);
    expect(askText()).toContain('Čáhput'); expect(askText()).toContain('→');
    expect([await readRoute(fs, '31'), await readRoute(fs, '32')]).toEqual(before);
    expect(app.dirty).toBe(true); expect(app.drafts.has('32')).toBe(true);
    expect(document.getElementById('msg-dlg')?.hasAttribute('open')).toBeFalsy(); // declined is not "could not save"
  });
  it('"yes" to the one question saves both lines, with no second question', async () => {
    await twoLines();
    expect(await saveRoutes(unsavedCodes())).toBe(true); await settle();
    expect(window.confirm).toHaveBeenCalledTimes(1);
    expect(await readRoute(fs, '31')).toContain('?áhput');
    expect(await readRoute(fs, '32')).toContain('Oslo ? Bergen');
    expect(app.dirty).toBe(false); expect(app.drafts.has('32')).toBe(false);
  });
  it('the open line alone is asked about once, as before (Ctrl+S)', async () => {
    typeName('Čáhput');
    expect(await saveRoutes(unsavedCodes())).toBe(true);
    expect(window.confirm).toHaveBeenCalledTimes(1);
  });
});
