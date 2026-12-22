// @vitest-environment jsdom
// Import asks for a missing transport submode (backlog 155): the line is red until the user picks one, in the line's own view or, for
// several lines of one mode, with the batch list's tool. Nepos never picks it.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadAppMarkup, flush } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell, setPage, refreshAll } from '../../src/ui/shell.js';
import { initProjectUi, openFs } from '../../src/ui/project-ui.js';
import { initNavigator } from '../../src/ui/navigator.js';
import { initGrid } from '../../src/ui/grid.js';
import { initRouteEditor } from '../../src/ui/route-editor.js';
import { initImportPage } from '../../src/ui/import-page.js';
import { imp, resetImport } from '../../src/ui/import-state.js';
import { resetListStates } from '../../src/ui/list-view.js';
import { setQuayLookup, clearQuays } from '../../src/ui/quays.js';
import { createMemoryFs } from '../../src/project/fs.js';
import { createProject } from '../../src/project/create.js';
import { writeCalendars } from '../../src/project/calendars-store.js';
import { parseERN } from '../../src/core/ern/parse.js';
import { decodeWin1252 } from '../../src/core/ern/win1252.js';
import { buildZip } from '../../src/core/zip.js';
import { lineXml } from '../fixtures/import/netex.js';
import { SIMPLE_SHARED } from '../fixtures/import/simple.js';
import { registerCompanies } from '../fixtures/orgs.js';

/** @type {any} */ let fs;
const body = () => /** @type {HTMLElement} */ (document.getElementById('import-body'));
const q = (/** @type {string} */ sel) => /** @type {HTMLElement} */ (body().querySelector(sel));
const all = (/** @type {string} */ sel) => /** @type {HTMLElement[]} */ ([...body().querySelectorAll(sel)]);
const text = (/** @type {string} */ sel) => q(sel)?.textContent ?? '';
const button = (/** @type {string} */ sel) => /** @type {HTMLButtonElement} */ (q(sel));
const settle = async () => { for (let i = 0; i < 6; i++) await flush(); };
const POS = /** @type {Record<string, [number, number]>} */ ({ 'NSR:Quay:1': [10.1, 59.1], 'NSR:Quay:2': [10.2, 59.2], 'NSR:Quay:3': [10.3, 59.3] });
const SSP = (/** @type {number} */ n) => `TST:ScheduledStopPoint:${n}`;

/** One line of the dataset: the same two patterns and a trip each way, its own ids. @param {string} n @param {string} mode @param {string} submode */
function line(n, mode, submode) {
  return lineXml({
    line: { id: `TST:Line:${n}`, name: `Linje ${n}`, publicCode: n, privateCode: `90${n}`, operator: 'TST:Operator:1', network: 'TST:Network:1', mode, submode },
    routes: [{ id: `TST:Route:${n}`, direction: 'outbound' }],
    patterns: [{ id: `TST:JourneyPattern:${n}`, route: `TST:Route:${n}`, points: [SSP(1), SSP(2), SSP(3)] }],
    trips: [{ id: `TST:ServiceJourney:${n}`, pattern: `TST:JourneyPattern:${n}`, tripNo: `${n}01`, dayTypes: ['TST:DayType:wd'], times: ['07:00:00', '07:10:00', ['07:20:00', null]] }],
  });
}
/** The dataset: bus 1 and 2 with no submode, rail 3 with none, bus 4 with a rail submode, bus 5 with a good one, lift 6 (no submodes exist). */
function zip() {
  const enc = new TextEncoder();
  const files = {
    '_TST_shared_data.xml': SIMPLE_SHARED,
    'TST_Line-1.xml': line('1', 'bus', ''), 'TST_Line-2.xml': line('2', 'bus', ''), 'TST_Line-3.xml': line('3', 'rail', ''),
    'TST_Line-4.xml': line('4', 'bus', 'regionalRail'), 'TST_Line-5.xml': line('5', 'bus', 'expressBus'), 'TST_Line-6.xml': line('6', 'lift', ''),
  };
  return buildZip(Object.entries(files).map(([name, t]) => ({ name, data: enc.encode(t) })));
}

/** Pick the zip and start a batch of these lines (by number). @param {string[]} nums */
async function start(nums) {
  const input = /** @type {HTMLInputElement} */ (q('#imp-file'));
  Object.defineProperty(input, 'files', { value: [new File([/** @type {Uint8Array<ArrayBuffer>} */ (zip())], 'tst-netex.zip')], configurable: true });
  input.dispatchEvent(new Event('change'));
  await settle();
  for (const n of nums) { // the list is drawn again after each tick
    const box = /** @type {HTMLInputElement} */ (all('.lv-row').find((r) => r.textContent?.includes(`Linje ${n}`))?.querySelector('.imp-tick'));
    box.checked = true;
    box.dispatchEvent(new Event('change', { bubbles: true }));
  }
  button('#imp-start').click();
  await settle();
}
/** Pick an organisation in a picker of the Organisations step. @param {number} row @param {string} name */
async function pickOrg(row, name) {
  /** @type {HTMLButtonElement} */ (all('.imp-org-row')[row].querySelector('.org-pick-btn')).click();
  const hit = /** @type {HTMLElement} */ ([...document.querySelectorAll('.org-pick-pop .org-pick-row')].find((r) => r.querySelector('b')?.textContent === name));
  hit.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  await settle();
}
const rowOf = (/** @type {string} */ n) => /** @type {HTMLElement} */ (all('#imp-batch .lv-row').find((r) => r.textContent?.includes(`Linje ${n}`)));
const select = async (/** @type {string[]} */ nums) => {
  nums.forEach((n, i) => rowOf(n).dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: i > 0 })));
  await settle();
};
/** Open the mode menu's choice with this submode. @param {string} sub */
async function menuPick(sub) {
  const row = /** @type {HTMLElement} */ (document.querySelector(`.mode-menu .mode-sub[data-sub="${sub}"]`));
  row.click();
  await settle();
}

beforeEach(async () => {
  resetListStates();
  resetImport();
  clearQuays();
  loadAppMarkup();
  initShell();
  initNavigator();
  initProjectUi();
  initGrid();
  initRouteEditor();
  initImportPage();
  window.confirm = vi.fn(() => true);
  setQuayLookup(async (ids) => new Map(ids.map((id) => [id, POS[id] ? { quayId: id, publicCode: '', stopPlaceId: 'NSR:StopPlace:1', stopPlaceName: `Plass ${id.slice(9)}`, mode: 'bus', lon: POS[id][0], lat: POS[id][1] } : null])));
  fs = createMemoryFs();
  await createProject(fs, { name: 'Test', codespace: 'TST' });
  await writeCalendars(fs, [{ id: 'cal-saved', name: 'Hele året', ranges: [['20260101', '20261231']] }]);
  await openFs(fs);
  /** @type {any} */ (document.getElementById('check-dlg'))?.close();
  app.orgRegister = { companies: registerCompanies(), fetchedAt: '2026-11-01T00:00:00Z' };
  await settle();
  setPage('import');
});

/** Attach both organisations, so a line's only red issue is the submode. */
async function fixOrgs() {
  /** @type {HTMLElement} */ (q('[data-go="orgs"]')).click();
  await settle();
  await pickOrg(0, 'Eksempel fylkeskommune');
  await pickOrg(1, 'Eksempel Buss AS');
  /** @type {HTMLElement} */ (q('[data-go="list"]')).click();
  await settle();
}

describe('a line with no submode', () => {
  it('is red in the list and the pane, says what is missing, and blocks Import', async () => {
    await start(['1', '5']);
    await fixOrgs();
    expect(rowOf('1').textContent).toContain('Må utbedres');
    expect(rowOf('5').textContent).not.toContain('Må utbedres');
    expect(text('#imp-nav')).toContain('Linje 1');
    expect(text('#imp-nav')).toContain('Linjen har transportmiddelet Buss, men ingen undertype');
    expect(button('#imp-import').disabled).toBe(true);
  });

  it("the line's own view asks for it, and the pick is the mode's own submodes only", async () => {
    await start(['1']);
    await fixOrgs();
    rowOf('1').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await settle();
    const btn = button('.imp-submode-btn');
    expect(btn).not.toBeNull();
    expect(btn.textContent).toContain('Velg undertype');
    expect(text('.imp-line .imp-issues')).toContain('ingen undertype');
    btn.click();
    const subs = [...document.querySelectorAll('.mode-menu .mode-sub')].map((r) => /** @type {HTMLElement} */ (r).dataset.sub);
    expect(subs).toContain('localBus');
    expect(subs).toContain('expressBus');
    expect(subs).not.toContain('regionalRail');
    expect(document.querySelector('.mode-menu .mode-item')).toBeNull(); // no list of modes: the line's mode is not changed here
    await menuPick('expressBus');
    expect(text('.imp-facts')).toContain('Buss · Ekspressbuss');
    expect(button('.imp-submode-btn').textContent).toContain('Endre undertype'); // the pick stays changeable
    expect(text('.imp-line .imp-issues')).not.toContain('ingen undertype');
    expect(text('.imp-line .imp-status')).not.toContain('Må utbedres');
    expect(button('#imp-import').disabled).toBe(false);
  });

  it('the first choice of the menu is no submode: it keeps the line red and writes nothing', async () => {
    await start(['1']);
    await fixOrgs();
    rowOf('1').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await settle();
    button('.imp-submode-btn').click();
    await menuPick('');
    expect(text('.imp-line .imp-issues')).toContain('ingen undertype');
    expect(button('#imp-import').disabled).toBe(true);
  });

  it('is imported with the submode the user picked, and with none of its own guessed', async () => {
    await start(['1', '5']);
    await fixOrgs();
    rowOf('1').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await settle();
    button('.imp-submode-btn').click();
    await menuPick('nightBus');
    button('#imp-import').click();
    await settle();
    const files = (await fs.list('data/routes')).map((/** @type {{ name: string }} */ e) => e.name);
    const rs = await Promise.all(files.map(async (/** @type {string} */ n) => parseERN(decodeWin1252(/** @type {Uint8Array} */ (await fs.readBytes(`data/routes/${n}`))))));
    expect(rs.map((r) => [r.publicCode, r.mode, r.submode]).sort()).toEqual([['1', 'bus', 'nightBus'], ['5', 'bus', 'expressBus']]);
  });

  it('several lines of one mode get theirs at once from the list: select them, Velg undertype…, pick', async () => {
    await start(['1', '2', '5']);
    await fixOrgs();
    expect(button('#imp-set-submode').disabled).toBe(true); // nothing selected
    await select(['1', '2']);
    expect(button('#imp-set-submode').disabled).toBe(false);
    button('#imp-set-submode').click();
    await menuPick('localBus');
    expect(rowOf('1').textContent).not.toContain('Må utbedres');
    expect(rowOf('2').textContent).not.toContain('Må utbedres');
    expect(button('#imp-import').disabled).toBe(false);
    button('#imp-import').click();
    await settle();
    const files = (await fs.list('data/routes')).map((/** @type {{ name: string }} */ e) => e.name);
    const rs = await Promise.all(files.map(async (/** @type {string} */ n) => parseERN(decodeWin1252(/** @type {Uint8Array} */ (await fs.readBytes(`data/routes/${n}`))))));
    expect(rs.map((r) => [r.publicCode, r.submode]).sort()).toEqual([['1', 'localBus'], ['2', 'localBus'], ['5', 'expressBus']]);
  });

  it('lines of different modes cannot be set at once: the tool is off and says why', async () => {
    await start(['1', '3']);
    await fixOrgs();
    await select(['1', '3']);
    expect(button('#imp-set-submode').disabled).toBe(true);
    expect(button('#imp-set-submode').title).toContain('samme transportmiddel');
    // one mode at a time
    await select(['3']);
    expect(button('#imp-set-submode').disabled).toBe(false);
    button('#imp-set-submode').click();
    const subs = [...document.querySelectorAll('.mode-menu .mode-sub')].map((r) => /** @type {HTMLElement} */ (r).dataset.sub);
    expect(subs).toContain('regionalRail');
    expect(subs).not.toContain('localBus');
  });

  it('the tool also changes a submode the dataset had, if the user asks (the lines picked are the user\'s lines)', async () => {
    await start(['5']);
    await fixOrgs();
    await select(['5']);
    expect(button('#imp-set-submode').disabled).toBe(false);
  });
});

describe('a line with a submode that is not its mode\'s', () => {
  it("is red, says which submode and mode, and is fixed the same way", async () => {
    await start(['4']);
    await fixOrgs();
    expect(rowOf('4').textContent).toContain('Må utbedres');
    expect(text('#imp-nav')).toContain('regionalRail');
    expect(text('#imp-nav')).toContain('Buss');
    rowOf('4').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await settle();
    button('.imp-submode-btn').click();
    await menuPick('regionalBus');
    expect(text('.imp-facts')).toContain('Buss · Regionbuss');
    expect(button('#imp-import').disabled).toBe(false);
  });
});

describe('a line that needs nothing', () => {
  it('a line with a submode of its mode is green, and its Mode row is plain text', async () => {
    await start(['5']);
    await fixOrgs();
    rowOf('5').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await settle();
    expect(q('.imp-submode-btn')).toBeNull();
    expect(text('.imp-facts')).toContain('Buss · Ekspressbuss');
    expect(button('#imp-import').disabled).toBe(false);
  });

  it('a mode with no submodes (lift) is not asked for one', async () => {
    await start(['6']);
    await fixOrgs();
    expect(rowOf('6').textContent).not.toContain('Må utbedres');
    rowOf('6').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await settle();
    expect(q('.imp-submode-btn')).toBeNull();
    /** @type {HTMLElement} */ (q('[data-go="list"]')).click();
    await settle();
    await select(['6']);
    expect(button('#imp-set-submode').disabled).toBe(true);
  });
});

describe('the batch state', () => {
  it('a line an earlier Import has written is left alone by the tool', async () => {
    await start(['1', '2']);
    await fixOrgs();
    /** @type {any} */ (imp.batch).written.add('TST:Line:1');
    refreshAll();
    await settle();
    await select(['1', '2']);
    button('#imp-set-submode').click();
    await menuPick('localBus');
    expect(imp.batch?.lines.map((ld) => ld.line.submode)).toEqual(['', 'localBus']);
  });


  it('a pick is in the batch only: nothing is written before Import', async () => {
    await start(['1']);
    await fixOrgs();
    await select(['1']);
    button('#imp-set-submode').click();
    await menuPick('localBus');
    expect(await fs.list('data/routes')).toEqual([]);
    expect(imp.batch?.lines[0].line.submode).toBe('localBus');
  });
});
