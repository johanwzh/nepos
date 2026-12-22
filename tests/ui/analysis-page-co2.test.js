// @vitest-environment jsdom
// Analyse (backlog 110, spec 2026-12-21): the CO₂ estimate on the page, with a small FILLED factor table swapped in
// (the shipped consumption figures were filled 2026-12-22; the last tests below use them). The block, its
// Not calculated rows, the children column and the two exports.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { loadAppMarkup, flush } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell, setPage } from '../../src/ui/shell.js';
import { initProjectUi, openFs } from '../../src/ui/project-ui.js';
import { initGrid } from '../../src/ui/grid.js';
import { initFootnoteEditor } from '../../src/ui/footnote-editor.js';
import { initRouteEditor } from '../../src/ui/route-editor.js';
import { initDashboardPage } from '../../src/ui/dashboard-page.js';
import { initAnalysisPage } from '../../src/ui/analysis-page.js';
import { setQuayLookup } from '../../src/ui/quays.js';
import { createMemoryFs } from '../../src/project/fs.js';
import { createProject } from '../../src/project/create.js';
import { writeRoute } from '../../src/project/routes.js';
import { writeCalendars } from '../../src/project/calendars-store.js';
import { writeOrgs } from '../../src/project/orgs-store.js';
import { writeVehicles } from '../../src/project/vehicles-store.js';
import { writeLineLinks } from '../../src/project/links-store.js';
import { setCo2TablesForTest } from '../../src/core/analysis/emissions.js';
import { projectCopy, registerCompanies } from '../fixtures/orgs.js';

const day = (/** @type {number} */ n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`; };
/** A bus line A–B on the calendar's 10 days; `vehicle`: the name of the vehicle on its trip. */
const route = (/** @type {string} */ code, vehicle = '') => [
  '#LEV;Test;TST', `#RUT;-1;${code};A - B;;1;`, '#SEK;NOG:Authority:aaaaaaaaaa1;F;1;0;0;0', '#SEK;NOG:Operator:bbbbbbbbbb2;B;0;1;0;0', '#DST;1;B;', '#TRA;A - B',
  '#PER;;;;;;', '#KAL;cal-1', '#TAB;0;;;;', '#TUR;0;D;0;0;0;0', '#UID;5f0c2e1a-1111-4aaa-8bbb-00000000000a',
  ...(vehicle ? ['#TTL;-1;0;;10;Kjøretøy;2', `#TTC;0;;10;${vehicle};512`] : []),
  '#TRL;0;NSR:Quay:1;A;34;0;-1;-1;34;-1', '#TRC;0;0700;0;0;0;0;0', '#TRL;1;NSR:Quay:2;B;34;0;-1;-1;34;-1', '#TRC;0;0710;0;0;0;0;0', '#DSK;0;0;;1',
].join('\r\n') + '\r\n';
const settle = async () => { for (let i = 0; i < 8; i++) await flush(); };
const page = () => /** @type {HTMLElement} */ (document.getElementById('home-analyse'));
const click = (/** @type {Element | null} */ el) => /** @type {HTMLElement} */ (el).dispatchEvent(new MouseEvent('click', { bubbles: true }));
const blockOf = (/** @type {string} */ head) => /** @type {HTMLElement | undefined} */ ([...page().querySelectorAll('.an-block')].find((b) => b.querySelector('h4')?.textContent?.startsWith(head)));
const rowsOf = (/** @type {Element} */ b) => [...b.querySelectorAll('tr')].map((tr) => [...tr.querySelectorAll('th, td')].map((c) => c.textContent?.trim() ?? ''));
/** @type {any} */
let fs;

const src = { source: 'Test', url: 'https://example.test', year: 2024, retrieved: '2026-12-21' };
/** 40 l/100 km × 2.5 kg/l = 1000 g/km for a standard diesel bus. */
const FILLED = {
  fuel: [{ fuel: 'diesel', unit: /** @type {const} */ ('l'), kgCo2PerUnit: 2.5, ...src }],
  consumption: [{ mode: 'bus', fuel: 'diesel', size: /** @type {const} */ ('standard'), per100km: 40, unit: /** @type {const} */ ('l'), ...src, source: 'Test consumption study', year: 2023 }],
};
const vehicle = (/** @type {any} */ o = {}) => ({ id: 'v', name: 'D1', colour: '#2e8b57', shortCode: '', transportMode: 'bus', fuelType: 'diesel', lowFloor: true, seats: 50, length: null, width: null, height: null, ...o });
const quayNo = (/** @type {string} */ id) => Number(id.split(':').pop());
/** A routed link A–B of 10 km, at the positions the quay lookup below gives the two Quays. */
const link10 = { polyline: '', precision: 6, distanceM: 10000, seconds: 600, ferryM: 0, roads: [], flags: [], via: [], status: 'OK', from: [10, 60.01], to: [10, 60.02] };

/** Lines: 50 has a diesel bus (D1), 60 has no vehicle; both routed. With `coach`, line 70 has a diesel coach (C1) too. @param {boolean} [coach] */
async function open(coach = false) {
  setQuayLookup(async (ids) => new Map(ids.map((id) => [id, { quayId: id, publicCode: '', stopPlaceId: `NSR:StopPlace:${quayNo(id)}`, stopPlaceName: id, mode: 'bus', lat: 60 + quayNo(id) * 0.01, lon: 10 }])));
  fs = createMemoryFs();
  await createProject(fs, { name: 'Test', codespace: 'TST' });
  await writeCalendars(fs, [{ id: 'cal-1', name: 'Høst', ranges: [[day(-5), day(4)]] }]);
  await writeOrgs(fs, projectCopy().map((c, n) => ({ ...c, authority: c.authority && { ...c.authority, alias: `TST:Authority:${n + 1}` }, operator: c.operator && { ...c.operator, alias: `TST:Operator:${n + 1}` } })));
  await writeVehicles(fs, [vehicle(), ...(coach ? [vehicle({ id: 'c', name: 'C1', transportMode: 'coach' })] : [])]);
  await writeRoute(fs, '50', route('50', 'D1'));
  await writeRoute(fs, '60', route('60'));
  if (coach) await writeRoute(fs, '70', route('70', 'C1'));
  for (const code of coach ? ['50', '60', '70'] : ['50', '60']) await writeLineLinks(fs, code, { version: 1, line: code, links: { 'NSR:Quay:1|NSR:Quay:2|bus': /** @type {any} */ (link10) }, snaps: {} });
  await openFs(fs, { landing: true });
  app.orgRegister = { companies: registerCompanies(), fetchedAt: new Date().toISOString() };
  setPage('lists'); setPage('home');
  /** @type {any} */ (document.getElementById('check-dlg')).close();
  await settle();
}
const toAnalyse = async () => { setPage('home'); click(document.querySelector('#home-tabs [data-sub="stats"]')); await settle(); const top = page().querySelector('.an-node[data-node="project"]'); if (top) { click(top); await settle(); } };

let wired = false;
beforeEach(async () => {
  try { localStorage.removeItem('nepos.analyse'); } catch { /* none */ }
  loadAppMarkup();
  initShell();
  setPage('edit');
  await initProjectUi({ restoreLast: false });
  if (!wired) { initGrid(); initFootnoteEditor(); wired = true; }
  initRouteEditor();
  initDashboardPage();
  initAnalysisPage();
});
afterEach(() => setCo2TablesForTest(null));

describe('Analyse: the CO₂ estimate', () => {
  it('with a filled table: the block after Per drivstoff with the row, the sum and what is left out', async () => {
    setCo2TablesForTest(FILLED);
    await open();
    await toAnalyse();
    const heads = [...page().querySelectorAll('.an-block h4 > span:first-child')].map((h) => h.textContent);
    expect(heads.indexOf('CO₂ fra eksosen')).toBe(heads.indexOf('Per drivstoff') + 1);
    const b = /** @type {HTMLElement} */ (blockOf('CO₂ fra eksosen'));
    expect(b.querySelector('h4')?.textContent).toContain('grovt anslag');
    const rows = rowsOf(b);
    expect(rows[0]).toEqual(['', 'km', 'g/km', 't CO₂']);
    // line 50: 10 departures × 10 km at 1 000 g/km = 100 km, 100 kg = 0,1 t
    expect(rows[1]).toEqual(['Buss · Diesel · standard, 25–55 seter', '100', '1 000', '0,1']);
    expect(rows[2]).toEqual(['Sum (beregnede turer)', '100', '', '0,1']);
    expect(b.querySelector('tr.an-sum')?.textContent).toContain('Sum (beregnede turer)');
    // line 60 has no vehicle: its 10 departures are left out, with the reason, grey
    const notCalc = rows.slice(3);
    expect(notCalc[0]).toEqual(['Ikke beregnet', 'Avganger']);
    expect(notCalc[1]).toEqual(['tur uten kjøretøy', '10']);
    expect(b.querySelectorAll('tr.an-unk').length).toBe(1);
    expect(b.textContent).toContain('Grovt anslag: bare CO₂ fra eksosen');
    expect(b.textContent).toContain('Kilde: Miljødirektoratet. Tallene er bare veiledende, ikke eksakte verdier.');
    expect(b.textContent).toContain('Andre kilder: Test consumption study (2023)');
  });

  it('the children table gets a t CO₂ column', async () => {
    setCo2TablesForTest(FILLED);
    await open();
    await toAnalyse();
    const kids = /** @type {HTMLElement} */ (blockOf('Under'));
    const rows = rowsOf(kids);
    expect(rows[0]).toEqual(['', 'Avganger', 'km', 'Timer', 't CO₂']);
    expect(rows[1].slice(1)).toEqual(['20', '200', '3', '0,1']); // the authority: both lines' departures and km, the CO₂ of line 50 only
    expect(rows[rows.length - 1].slice(1)).toEqual(['20', '200', '3', '0,1']);
    // down at the operator the children are the lines
    click(page().querySelectorAll('.an-node')[2]);
    await settle();
    const lines = rowsOf(/** @type {HTMLElement} */ (blockOf('Under')));
    expect(lines.slice(1, 3).map((r) => r[r.length - 1]).sort()).toEqual(['0,0', '0,1']);
  });

  it('Kopier som ren tekst has the block and the column; Last ned som Excel has a CO₂ sheet', async () => {
    setCo2TablesForTest(FILLED);
    await open();
    await toAnalyse();
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    click(page().querySelector('.an-text'));
    await settle();
    const text = /** @type {string} */ (/** @type {any} */ (writeText.mock.calls[0])[0]);
    expect(text).toContain('CO₂ fra eksosen (grovt anslag)');
    expect(text).toContain('Buss · Diesel · standard, 25–55 seter');
    expect(text).toContain('Sum (beregnede turer)');
    expect(text).toContain('tur uten kjøretøy');
    expect(text).toContain('Kilde: Miljødirektoratet.');
    expect(text).toContain('Test consumption study (2023)');
    expect(text.split('\n').find((l) => l.includes('Avganger') && l.includes('t CO₂'))).toBeTruthy();
    click(page().querySelector('.an-xlsx'));
    await settle();
    const [name] = (await fs.list('analyse')).map((/** @type {any} */ e) => e.name);
    const bytes = /** @type {Uint8Array} */ (await fs.readBytes(`analyse/${name}`));
    const raw = new TextDecoder('latin1').decode(bytes) + new TextDecoder().decode(bytes);
    expect(raw).toContain('CO₂ fra eksosen');
    expect(raw).toContain('tur uten kjøretøy');
  });

  // premise changed 2026-12-22: the shipped consumption numbers are filled, so "hidden" is now tested with an empty table
  it('with no consumption row filled there is no block and no column', async () => {
    setCo2TablesForTest({ fuel: FILLED.fuel, consumption: [] });
    await open();
    await toAnalyse();
    expect(blockOf('CO₂')).toBeUndefined();
    expect(rowsOf(/** @type {HTMLElement} */ (blockOf('Under')))[0]).toEqual(['', 'Avganger', 'km', 'Timer']);
    expect(page().textContent).not.toContain('t CO₂');
  });

  it('with the shipped tables: the block shows a standard diesel bus at 1 011 g/km, and Other sources lists each source once on one line', async () => {
    await open(true);
    await toAnalyse();
    const b = /** @type {HTMLElement} */ (blockOf('CO₂ fra eksosen'));
    expect(b).toBeDefined();
    const rows = rowsOf(b);
    expect(rows[1]).toEqual(['Buss · Diesel · standard, 25–55 seter', '100', '1 011', '0,1']); // 38 l × 2,66 kg/l
    expect(rows[2][0]).toBe('Langdistansebuss · Diesel · standard, 25–55 seter'); // 28 l × 2,66 kg/l = 745 g/km
    expect(rows[2].slice(2)).toEqual(['745', '0,1']);
    const notes = [...b.querySelectorAll('.an-note')].map((n) => n.textContent ?? '');
    const sources = notes.filter((n) => n.includes('Andre kilder'));
    expect(sources).toHaveLength(1);
    expect(sources[0]).toContain('Kilde: Miljødirektoratet.');
    expect(sources[0]).toContain('Andre kilder: SSB, Energibruk i transport (HBEFA 4.2) · Spritmonitor.de (MAN Lion\'s Coach)');
  });

  it('English texts exist for every CO₂ string', async () => {
    const { t, setLang } = await import('../../src/i18n/strings.js');
    for (const lang of /** @type {const} */ (['en', 'no'])) {
      setLang(lang);
      for (const k of ['anCo2Head', 'anCo2Note', 'anCo2Tonnes', 'anCo2GPerKm', 'anCo2Calculated', 'anCo2NotCalc', 'anCo2Why_km', 'anCo2Why_vehicle', 'anCo2Why_mode', 'anCo2Why_fuel',
        'anCo2Why_seats', 'anCo2Why_factor', 'anCo2Size_small', 'anCo2Size_standard', 'anCo2Size_large', 'anCo2Legend', 'anCo2Source', 'anCo2Sources']) {
        expect(t(k), `${lang} ${k}`).not.toBe(k);
        expect(t(k), `${lang} ${k}`).toBeTruthy();
      }
    }
    setLang('no');
  });
});
