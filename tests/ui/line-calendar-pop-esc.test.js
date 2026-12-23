// @vitest-environment jsdom
// The timetable's calendars live on the table set (user decision 2026-10-16): a row of chips under
// the table-set tabs, picked from a multi-choice list. The save state lives in the footer.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadAppMarkup, flush } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell, setPage } from '../../src/ui/shell.js';
import { initNavigator } from '../../src/ui/navigator.js';
import { initProjectUi, openFs } from '../../src/ui/project-ui.js';
import { initGrid } from '../../src/ui/grid.js';
import { initFootnoteEditor } from '../../src/ui/footnote-editor.js';
import { initRouteEditor, selectRoute } from '../../src/ui/route-editor.js';
import { createMemoryFs } from '../../src/project/fs.js';
import { createProject } from '../../src/project/create.js';
import { writeRoute, readRoute } from '../../src/project/routes.js';
import { writeCalendars } from '../../src/project/calendars-store.js';
import { sample } from '../fixtures/sample-project.js';
import { parseERN } from '../../src/core/ern/parse.js';
import { serializeERN } from '../../src/core/ern/serialize.js';

const ONE_PERIOD = [
  '#LEV;Test;TST', '#RUT;-1;7;A - B;;1;', '#SEK;-1;;0;0;0;0', '#CUR;neposcoin;1', '#TRA;A - B',
  '#PER;;;;;;', '#KAL;c1', '#TAB;0;;;;', '#TUR;0;D;0;0;0;0',
  '#TRL;0;NSR:Quay:1;A;34;0;-1;-1;34;-1', '#TRC;0;0700;0;0;0;0;0',
  '#TRL;1;NSR:Quay:2;B;34;0;-1;-1;34;-1', '#TRC;0;0710;0;0;0;0;0',
].join('\r\n') + '\r\n';
const TWO_PERIODS = serializeERN(parseERN(sample.routes[1].text), '20', { delivery: { name: 'Test', codespace: 'TST' }, orgs: sample.orgs });

const press = (/** @type {string} */ key) => document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
const typeKeys = (/** @type {string} */ s) => [...s].forEach(press);
const $ = (/** @type {string} */ id) => /** @type {any} */ (document.getElementById(id));
const chips = () => [...document.querySelectorAll('#cal-bar .ic-calendar')].map((c) => c.textContent?.replace('×', '').trim());
const per = () => app.routeState.periods.find((/** @type {any} */ p) => p.id === app.routeState.activePer);

/** @type {any} */
let fs;
let wired = false;
beforeEach(async () => {
  loadAppMarkup();
  initShell();
  setPage('edit');
  initNavigator();
  await initProjectUi({ restoreLast: false });
  if (!wired) { initGrid(); initFootnoteEditor(); wired = true; }
  initRouteEditor();
  window.confirm = vi.fn(() => true);
  fs = createMemoryFs();
  await createProject(fs, { name: 'Test', codespace: 'TST' });
  await writeCalendars(fs, [{ id: 'c1', name: 'Vinter', ranges: [['20260101', '20260630']] }, { id: 'c2', name: 'Sommer', ranges: [['20260701', '20260815']] }]);
  await writeRoute(fs, '7', ONE_PERIOD);
  await writeRoute(fs, '20', TWO_PERIODS);
  await openFs(fs);
  $('check-dlg').close();
});


const esc = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
const pop = () => document.getElementById('cal-pop');
const mousedown = (/** @type {Element} */ el) => el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));

describe('the line\'s calendar list ("Velg…"), click test 53 E-20 (backlog 153)', () => {
  it('closes on Esc, and the focus goes back to its button', async () => {
    await selectRoute('7');
    $('cal-add').click();
    expect(pop()).not.toBeNull();
    esc();
    expect(pop()).toBeNull();
    expect(document.activeElement).toBe($('cal-add'));
  });
  it('that Esc is the list\'s only: nothing else on the page hears it; the next Esc is heard again', async () => {
    await selectRoute('7');
    const heard = vi.fn();
    document.addEventListener('keydown', heard);
    try {
      $('cal-add').click();
      esc();
      expect(heard).not.toHaveBeenCalled();
      esc();
      expect(heard).toHaveBeenCalledTimes(1);
    } finally { document.removeEventListener('keydown', heard); }
  });
  it('still closes on Esc after a calendar was ticked (the chips were drawn again under it)', async () => {
    await selectRoute('7');
    $('cal-add').click();
    const box = /** @type {HTMLInputElement} */ (document.querySelector('#cal-pop input[value="c2"]'));
    box.checked = true; box.dispatchEvent(new Event('change', { bubbles: true }));
    expect(pop()).not.toBeNull();
    esc();
    expect(pop()).toBeNull();
    expect(document.activeElement).toBe($('cal-add'));
  });
  it('a press outside closes it, a press inside or on its button does not; the button opens it again after Esc', async () => {
    await selectRoute('7');
    $('cal-add').click();
    mousedown(/** @type {Element} */ (document.querySelector('#cal-pop .cal-pop-row')));
    expect(pop()).not.toBeNull();
    mousedown(document.body);
    expect(pop()).toBeNull();
    $('cal-add').click(); expect(pop()).not.toBeNull();
    esc(); expect(pop()).toBeNull();
    $('cal-add').click(); expect(pop()).not.toBeNull(); // a clean start after Esc
    $('cal-add').click(); expect(pop()).toBeNull(); // the button toggles
  });
});
