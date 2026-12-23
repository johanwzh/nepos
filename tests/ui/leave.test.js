// @vitest-environment jsdom
// Saving and leaving with unsaved work: a failed save is not shown as saved, leaving asks, and "Yes" saves everything that is unsaved
// (review 77, backlog 153). Each test holds a fault in place that the older tests let through when it was put into the code on purpose.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadAppMarkup, flush } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell, beforeLeave } from '../../src/ui/shell.js';
import { initNavigator } from '../../src/ui/navigator.js';
import { initProjectUi, openFs } from '../../src/ui/project-ui.js';
import { initGrid, gridData } from '../../src/ui/grid.js';
import { initFootnoteEditor } from '../../src/ui/footnote-editor.js';
import { initRouteEditor, selectRoute, saveRoute, saveAllRoutes } from '../../src/ui/route-editor.js';
import { createMemoryFs, readText } from '../../src/project/fs.js';
import { createProject } from '../../src/project/create.js';
import { writeRoute, readRoute } from '../../src/project/routes.js';
import { sample } from '../fixtures/sample-project.js';
import { parseERN } from '../../src/core/ern/parse.js';
import { serializeERN } from '../../src/core/ern/serialize.js';

const press = (key, opts = {}) => document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...opts }));
const typeKeys = (s) => [...s].forEach((k) => press(k));
const down = (el, o = {}) => el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, ...o }));
const route20 = serializeERN(parseERN(sample.routes[1].text), '20', { delivery: { name: 'Test', codespace: 'TST' } });
let fs, real, wired = false;
beforeEach(async () => {
  loadAppMarkup(); initShell(); initNavigator(); await initProjectUi({ restoreLast: false });
  if (!wired) { initGrid(); initFootnoteEditor(); wired = true; }
  initRouteEditor(); window.confirm = vi.fn(() => true);
  fs = createMemoryFs(); real = fs.writeBytes;
  await createProject(fs, { name: 'Test', codespace: 'TST' });
  await writeRoute(fs, '20', route20); await writeRoute(fs, '21', route20);
  await openFs(fs); /** @type {HTMLDialogElement} */ (document.getElementById('check-dlg')).close();
});
/** Writing to a path that contains `part` fails, as a full disk or a sync service would. */
const failOn = (part) => { fs.writeBytes = async (p, b) => { if (p.includes(part)) throw new Error('disk full'); return real.call(fs, p, b); }; };
const cal = { id: '11111111-0000-4000-8000-000000000009', name: 'Ny kalender', ranges: /** @type {[string, string][]} */ ([['20260101', '20260102']]) };
const calDraft = () => app.calendarDrafts.set(cal.id, cal);
const cat = () => app.fareDrafts.set('c:x1', { kind: 'category', value: { id: 'x1', name: 'Honnør', userType: 'senior', minAge: 67, maxAge: null } });

describe('leaving with unsaved work', () => {
  it('a second save while the first is writing does not write again', async () => {
    await selectRoute('20'); typeKeys('0811'); press('Enter');
    let n = 0; fs.writeBytes = async (p, b) => { if (p === 'data/routes/20.txt') n++; await flush(); return real.call(fs, p, b); };
    await Promise.all([saveRoute(), saveRoute()]);
    expect(n).toBe(1);
  });
  it('a save that fails leaves the open line unsaved', async () => {
    await selectRoute('20'); typeKeys('0811'); press('Enter'); failOn('data/routes/20.txt');
    expect(await saveRoute()).toBe(false); expect(app.dirty).toBe(true);
  });
  it('yes when leaving saves a calendar edit too', async () => {
    calDraft(); expect(await beforeLeave()).toBe(true);
    expect(await readText(fs, 'data/calendars.json')).toContain('Ny kalender');
  });
  it('yes when leaving saves a fare edit too', async () => {
    cat(); expect(await beforeLeave()).toBe(true);
    expect(await readText(fs, 'data/fares.json')).toContain('Honnør');
  });
  it('leaving stops when a line could not be saved', async () => {
    await selectRoute('20'); typeKeys('0811'); press('Enter'); failOn('data/routes/20.txt');
    expect(await beforeLeave()).toBe(false);
  });
  it('a parked line that cannot be saved stays unsaved', async () => {
    await selectRoute('20'); typeKeys('0811'); press('Enter'); await selectRoute('21'); failOn('data/routes/20.txt');
    expect(await saveAllRoutes()).toBe(false); expect(app.drafts.has('20')).toBe(true);
  });
  it('a parked line that would be damaged is not written', async () => {
    await selectRoute('20'); typeKeys('0811'); press('Enter'); await selectRoute('21');
    const rs = app.drafts.get('20'); Object.values(rs.grids)[0].cols[0].dates = [{ from: '2026', to: '2026', on: false }];
    const before = await readRoute(fs, '20'); const ok = await saveAllRoutes();
    expect(ok).toBe(false); expect(await readRoute(fs, '20')).toBe(before);
  });
  it('leaving with only a calendar edit asks', async () => {
    calDraft(); window.confirm = vi.fn(() => false);
    expect(await beforeLeave()).toBe(false); expect(window.confirm).toHaveBeenCalledTimes(1);
  });
  it('a day code half typed when Ctrl+S is pressed is saved', async () => {
    await selectRoute('20'); down(document.querySelector('.g-dc-cell[data-ci="0"]')); press('6');
    await saveRoute(); expect(gridData().cols[0].dayCode).toBe('6'); expect(await readRoute(fs, '20')).toContain('#TUR;0;6;');
  });
});
