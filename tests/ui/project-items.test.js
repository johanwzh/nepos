// @vitest-environment jsdom
// The shared item model (2.8 step 2): one list of rows for the navigator now and the list view later.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadAppMarkup } from './dom-setup.js';
import { app } from '../../src/ui/state.js';
import { initShell, setPage, currentPage } from '../../src/ui/shell.js';
import { initCalendarsPage } from '../../src/ui/calendars-page.js';
import { initResourcesPage } from '../../src/ui/resources-page.js';
import { resetListStates } from '../../src/ui/list-view.js';
import { projectItems, openItem } from '../../src/ui/project-items.js';
import { projectCopy } from '../fixtures/orgs.js';

const text = (/** @type {string} */ rut, extra = '') => `#LEV;T;TST\r\n${rut}\r\n${extra}#TRA;\r\n`;
const G = 'aaaaaaaa-0000-4000-8000-000000000001', F = 'aaaaaaaa-0000-4000-8000-000000000002';
const BRANDING = { id: 'TST:Branding:b', name: 'Randsfjordferja', shortName: '', description: '', url: '', imageUrl: '' };
const day = (/** @type {number} */ n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`; };

beforeEach(() => {
  localStorage.clear();
  resetListStates();
  loadAppMarkup();
  initShell();
  initCalendarsPage(); initResourcesPage();
  Object.assign(app, { meta: { formatVersion: 1, name: 'T', codespace: 'TST' }, activeRoute: null, routeState: null, drafts: new Map(),
    brandings: [BRANDING], brandingsError: null, orgs: projectCopy(), orgsError: null, orgChanges: { changed: [], missing: [] },
    labels: [{ id: 'l1', name: 'Rush', colour: '#ff0000' }], labelsError: null,
    vehicles: [{ id: 'v1', name: 'Bus 12', colour: '#00ff00', transportMode: 'bus' }], vehiclesError: null,
    resourceDrafts: new Map(), resourceSelected: null, calendarDrafts: new Map(), calendarSelected: null,
    networks: new Map([['TST:Network:n', { id: 'TST:Network:n', name: 'Nordnett', code: 'NN', authorityId: '', colour: '' }]]),
    calendars: [
      { id: 'cal-w', name: 'Winter', ranges: [['20200101', '20200301']] },
      { id: 'cal-n', name: 'Now', ranges: [[day(-5), day(5)]] },
      { id: 'cal-f', name: 'Later', ranges: [[day(30), day(60)]] },
    ],
    routes: [
      { code: G, text: text('#RUT;-1;X20;Oslo - Gol;;13;', '#MOD;bus;expressBus\r\n'), status: 'ok', issues: [] },
      { code: F, text: text('#RUT;-1;;Ferjerute;;7;', '#MOD;water;localCarFerry\r\n#BRA;TST:Branding:b\r\n'), status: 'ok', issues: [] },
    ] });
  setPage('edit');
});

const group = (/** @type {string} */ kind) => /** @type {any} */ (projectItems().find((g) => g.kind === kind));

describe('projectItems', () => {
  it('gives the groups in the fixed order', () => {
    expect(projectItems().map((g) => g.kind)).toEqual(['line', 'calendar', 'branding', 'vehicle', 'org', 'label', 'network']);
  });

  it('has one row per line, the search text covering label, code, name and branding', () => {
    const lines = group('line').items;
    expect(lines).toHaveLength(2);
    const ferje = lines.find((/** @type {any} */ i) => i.id === F);
    expect(ferje.search.toLowerCase()).toContain('randsfjordferja');
    expect(ferje.search.toLowerCase()).toContain('ferjerute');
    expect(ferje.iconSvg).toContain('<svg');
    const gol = lines.find((/** @type {any} */ i) => i.id === G);
    expect(gol.search).toContain('X20');
    expect(gol.search).toContain('Oslo - Gol');
  });

  it('follows the list page order for the lines, the open line always present', () => {
    localStorage.setItem('nepos.lineSort', JSON.stringify({ col: 'name', dir: -1 }));
    expect(group('line').items.map((/** @type {any} */ i) => i.id)).toEqual([G, F]);
    localStorage.setItem('nepos.lineSort', JSON.stringify({ col: 'name', dir: 1 }));
    expect(group('line').items.map((/** @type {any} */ i) => i.id)).toEqual([F, G]);
    app.activeRoute = G;
    expect(group('line').items.find((/** @type {any} */ i) => i.id === G).active).toBe(true);
  });

  it('gives each calendar its state, and a draft makes it unsaved (a new draft too)', () => {
    const st = Object.fromEntries(group('calendar').items.map((/** @type {any} */ i) => [i.name, i.state]));
    expect(st).toEqual({ Winter: 'expired', Now: 'current', Later: 'future' });
    expect(group('calendar').items.every((/** @type {any} */ i) => !i.unsaved)).toBe(true);
    app.calendarDrafts.set('cal-n', { id: 'cal-n', name: 'Now 2', ranges: [[day(-5), day(5)]] });
    app.calendarDrafts.set('cal-new', { id: 'cal-new', name: 'Fresh', ranges: [] });
    const items = group('calendar').items;
    expect(items.find((/** @type {any} */ i) => i.id === 'cal-n')).toMatchObject({ name: 'Now 2', unsaved: true });
    expect(items.find((/** @type {any} */ i) => i.id === 'cal-new')).toMatchObject({ unsaved: true, state: 'expired' });
  });

  it('lists branding, vehicle, label and network rows; organisations once per role', () => {
    expect(group('branding').items.map((/** @type {any} */ i) => i.name)).toEqual(['Randsfjordferja']);
    expect(group('vehicle').items.map((/** @type {any} */ i) => i.name)).toEqual(['Bus 12']);
    expect(group('vehicle').items[0].iconSvg).toContain('<svg');
    expect(group('label').items[0].iconSvg).toContain('#ff0000');
    expect(group('network').items.map((/** @type {any} */ i) => i.name)).toEqual(['Nordnett']);
    const roles = projectCopy().reduce((/** @type {number} */ n, /** @type {any} */ c) => n + (c.authority ? 1 : 0) + (c.operator ? 1 : 0), 0);
    expect(group('org').items).toHaveLength(roles);
    expect(roles).toBeGreaterThan(0);
  });

  it('marks an unsaved branding draft, and a organisation gone from the register as one error', () => {
    app.resourceDrafts.set('b:TST:Branding:b', { ...BRANDING, name: 'Renamed' });
    expect(group('branding').items[0]).toMatchObject({ name: 'Renamed', unsaved: true });
    const orgId = group('org').items[0].id;
    app.orgChanges = { changed: [], missing: [orgId.slice(2)] };
    expect(group('org').items.find((/** @type {any} */ i) => i.id === orgId)).toMatchObject({ errors: 1, warnings: 0 });
  });

  it('an empty calendar is a warning; the others have no issues', () => {
    app.calendars.push({ id: 'cal-e', name: 'Empty', ranges: [] });
    const items = group('calendar').items;
    expect(items.find((/** @type {any} */ i) => i.id === 'cal-e')).toMatchObject({ errors: 0, warnings: 1 });
    expect(items.find((/** @type {any} */ i) => i.id === 'cal-n')).toMatchObject({ errors: 0, warnings: 0 });
  });
});

describe('openItem', () => {
  it('opens a calendar and a branding in the Editor', () => {
    openItem(group('calendar').items.find((/** @type {any} */ i) => i.id === 'cal-n'));
    expect(app.calendarSelected).toBe('cal-n');
    expect(currentPage()).toBe('edit');
    expect(app.editorKind).toBe('calendar');
    setPage('edit');
    openItem(group('branding').items[0]);
    expect(app.resourceSelected).toBe('b:TST:Branding:b');
    expect(currentPage()).toBe('edit');
    expect(app.editorKind).toBe('resource');
  });

  it('opens a network in its dialog', () => {
    openItem(group('network').items[0]);
    expect(document.querySelector('dialog[open], .dialog, dialog')).not.toBe(null);
    expect(currentPage()).toBe('edit');
    vi.restoreAllMocks();
  });
});
