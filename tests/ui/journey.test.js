// @vitest-environment jsdom
// The main journeys end to end, on every line of real projects: open, (edit,) save, reopen, compare the whole file.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { loadAppMarkup, flush } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell, beforeLeave, setPage } from '../../src/ui/shell.js';
import { initNavigator } from '../../src/ui/navigator.js';
import { initProjectUi, openFs, closeProject } from '../../src/ui/project-ui.js';
import { initGrid, grid } from '../../src/ui/grid.js';
import { initFootnoteEditor } from '../../src/ui/footnote-editor.js';
import { initRouteEditor, selectRoute, saveRoute, switchPeriod } from '../../src/ui/route-editor.js';
import { createMemoryFs } from '../../src/project/fs.js';
import { readRoute } from '../../src/project/routes.js';
import { openProject } from '../../src/project/open.js';
import { parseERN } from '../../src/core/ern/parse.js';
import { serializeERN } from '../../src/core/ern/serialize.js';
import { orgNameList } from '../../src/core/orgs.js';

const filesOf = (dir, p = '') => readdirSync(path.join(dir, p), { withFileTypes: true }).flatMap((e) => { const r = p ? `${p}/${e.name}` : e.name; return e.isDirectory() ? (e.name === 'backups' || e.name === 'external' ? [] : filesOf(dir, r)) : [[r, new Uint8Array(readFileSync(path.join(dir, r)))]]; });
// Only the projects in the repository, so this also runs on GitHub
const PROJECTS = { 'format-1': 'tests/fixtures/projects/format-1/data', 'format-1-2.7': 'tests/fixtures/projects/format-1-2.7/data', 'format-1-2.7-fares': 'tests/fixtures/projects/format-1-2.7-fares/data' };
let wired = false, fs;
async function load(dir) {
  loadAppMarkup(); initShell(); initNavigator(); await initProjectUi({ restoreLast: false });
  if (!wired) { initGrid(); initFootnoteEditor(); wired = true; }
  initRouteEditor();
  window.confirm = vi.fn(() => true);
  fs = createMemoryFs();
  for (const [r, b] of filesOf(dir)) await fs.writeBytes(`data/${r}`, b);
  await openFs(fs);
  /** @type {HTMLDialogElement} */ (document.getElementById('check-dlg')).close();
}
/**
 * What saving through the editor does differently from a plain save of the file, by project. One thing, in the same line of all three: line 10
 * has a p (boarding only) on a trip's last stop, and the editor removes it when it saves (the user's rule of 2026-10-27: no a or p on the ends
 * of a trip). Anything else here is a fault.
 */
const P_ON_LAST_STOP = ['10: line 32: want #TRC;0;1215;0;0;1;0;1026 | got #TRC;0;1215;0;0;1;0;1024'];
const NAMED_EXCEPTIONS = /** @type {Record<string, string[]>} */ ({ 'format-1': P_ON_LAST_STOP, 'format-1-2.7': P_ON_LAST_STOP, 'format-1-2.7-fares': P_ON_LAST_STOP });
/** A line as the file holds it, to compare two saves: the generated trip IDs are new each time. */
const strip = (t) => t.replace(/#UID;[0-9a-f-]+/g, '#UID');
for (const [name, dir] of Object.entries(PROJECTS)) describe(name, () => {
  it('every line: open, visit every table set, save without a change: the file is what a plain save gives; reopen: the same', async () => {
    await load(dir);
    let n = 0;
    /** @type {string[]} */ const bad = [];
    for (const r of [...app.routes]) {
      if (r.status === 'damaged') continue;
      const want = serializeERN(parseERN(r.text), r.code, { delivery: { name: app.meta.name, codespace: app.meta.codespace }, orgs: orgNameList(app.orgs) });
      await selectRoute(r.code);
      for (const p of [...app.routeState.periods]) switchPeriod(p.id);
      expect(app.dirty, `${r.code} is unsaved after only looking at it`).toBe(false);
      app.dirty = true;
      expect(await saveRoute()).toBe(true);
      const got = await readRoute(fs, r.code);
      const a = strip(want).split('\r\n'), b = strip(got).split('\r\n');
      if (a.join('\n') !== b.join('\n')) bad.push(`${r.code}: line ${a.findIndex((l, k) => l !== b[k]) + 1}: want ${a.find((l, k) => l !== b[k])} | got ${b.find((l, k) => l !== a[k])}`);
      n++;
    }
    expect(n).toBeGreaterThan(0);
    expect(bad).toEqual(NAMED_EXCEPTIONS[name] ?? []);
    // Reopened from the saved files: no line has become damaged
    const again = /** @type {any} */ (await openProject(fs));
    expect(again.ok).toBe(true);
    expect(again.routes.filter((/** @type {any} */ r) => r.status === 'damaged')).toHaveLength(app.routes.filter((r) => r.status === 'damaged').length);
  }, 120000);
});

describe('two kinds of unsaved edits, then close', () => {
  it('a line and a calendar: yes saves both, the project closes', async () => {
    await load(PROJECTS['format-1']);
    const code = app.routes.find((r) => r.status !== 'damaged').code;
    await selectRoute(code);
    app.routeState.routeName = 'Endret'; app.dirty = true;
    const cal = app.calendars[0];
    app.calendarDrafts.set(cal.id, { ...cal, name: 'Ny kalender' });
    await closeProject();
    for (let i = 0; i < 5; i++) await flush();
    const o = /** @type {any} */ (await openProject(fs));
    expect(window.confirm).toHaveBeenCalledTimes(1);
    expect(o.routes.find((/** @type {any} */ r) => r.code === code).text).toContain('Endret');
    expect(o.calendars.some((/** @type {any} */ c) => c.name === 'Ny kalender')).toBe(true);
  });
});
