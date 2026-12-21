// The export probe on a delivery with external datasets (backlog 163, spec §7).
import { describe, it, expect } from 'vitest';
import { probeExport } from '../../tools/probe-export/checks.js';
import { buildNeTExFiles, buildDelivery } from '../../src/core/netex/export.js';
import { readExternal } from '../../src/core/netex/external.js';
import { nplanDataset } from '../fixtures/external/nplan.js';
import { probeInput, probeErn, probeCalendars } from '../fixtures/export-inputs.js';

const raw = (/** @type {any} */ o) => nplanDataset(o);
const read = (/** @type {any} */ d, name = 'nplan.zip') => readExternal(name, d.files, 'TST', '2026-11-01');
/** @param {any} [o] @param {{ exported?: boolean }} [ext] */
function setup(o, ext = {}) {
  const d = raw(o);
  const r = buildDelivery(probeInput(), [read(d)], { today: '2026-11-01' });
  expect(r.files.length).toBeGreaterThan(0);
  const files = new Map(r.files.map((f) => [f.name, f.xml]));
  const external = [{ name: 'nplan.zip', exported: ext.exported ?? true, files: new Map(d.files.map((f) => [f.name, f.text])) }];
  const project = { codespace: 'TST', routes: [{ code: '50', text: probeErn }], calendars: probeCalendars, external };
  return { files, project, d };
}

describe('the probe with an external dataset', () => {
  it('a merged delivery probes clean, and counts what it carries', () => {
    const { files, project } = setup();
    const { errors, stats } = probeExport({ files, project });
    expect(errors).toEqual([]);
    expect(stats.external).toHaveLength(1);
    expect(stats.external[0]).toMatchObject({ name: 'nplan.zip', lineFiles: 1, lines: 1 });
    expect(stats.external[0].merged).toBeGreaterThan(10);
    expect(stats.journeys).toBe(5); // Nepos's own trips only; the dataset's are not checked trip by trip
    expect(stats.expected).toBe(5);
  });

  it('a changed byte in a dataset line file is an error', () => {
    const { files, project } = setup();
    const name = /** @type {string} */ ([...files.keys()].find((n) => n.includes('Ekstern')));
    files.set(name, /** @type {string} */ (files.get(name)).replace('<DepartureTime>08:00:00', '<DepartureTime>08:01:00'));
    expect(probeExport({ files, project }).errors.some((e) => e.includes('its line file') && e.includes('Ekstern'))).toBe(true);
  });

  it("a dataset item missing from the shared file is an error", () => {
    const { files, project } = setup();
    const sh = /** @type {string} */ (files.get('_TST-shared.xml'));
    files.set('_TST-shared.xml', sh.replace(/<DestinationDisplay version="1" id="TST:DestinationDisplay:1">[\s\S]*?<\/DestinationDisplay>/, ''));
    expect(probeExport({ files, project }).errors.some((e) => e.includes('TST:DestinationDisplay:1') && e.includes('not in the shared file'))).toBe(true);
  });

  it('a dataset item changed in the shared file is an error', () => {
    const { files, project } = setup();
    const sh = /** @type {string} */ (files.get('_TST-shared.xml'));
    files.set('_TST-shared.xml', sh.replace('<FrontText>Sentrum</FrontText>', '<FrontText>Annet</FrontText>'));
    expect(probeExport({ files, project }).errors.some((e) => e.includes('TST:DestinationDisplay:1') && e.includes('differs'))).toBe(true);
  });

  it('a dataset common file left in the delivery is an error', () => {
    const { files, project, d } = setup();
    files.set(d.files[0].name, d.files[0].text);
    expect(probeExport({ files, project }).errors.some((e) => e.includes('is in the export as a file'))).toBe(true);
  });

  it('a Network outside additionalNetworks is an error', () => {
    const { files, project } = setup();
    const sh = /** @type {string} */ (files.get('_TST-shared.xml'));
    const net = /<Network version="1" id="TST:Network:1">[\s\S]*?<\/Network>/.exec(sh)?.[0] ?? '';
    files.set('_TST-shared.xml', sh.replace(`<additionalNetworks>\n    ${net}`, `<additionalNetworks>`).replace(net, '').replace('</additionalNetworks>', `${net}</additionalNetworks>`));
    // moved within additionalNetworks: still fine; now take it out of additionalNetworks into a destinationDisplays-free place
    const moved = /** @type {string} */ (files.get('_TST-shared.xml')).replace(net, '').replace('<destinationDisplays>', `<routes>${net}</routes><destinationDisplays>`);
    files.set('_TST-shared.xml', moved);
    expect(probeExport({ files, project }).errors.some((e) => e.includes('TST:Network:1'))).toBe(true);
  });

  it('containers of the merged shared file out of XSD order are an error (review of 163)', () => {
    const { files, project } = setup();
    expect(probeExport({ files, project }).errors).toEqual([]);
    const sh = /** @type {string} */ (files.get('_TST-shared.xml'));
    const block = /<additionalNetworks>[\s\S]*?<\/additionalNetworks>/.exec(sh)?.[0] ?? '';
    expect(block).not.toBe('');
    files.set('_TST-shared.xml', sh.replace(block, '').replace('</stopAssignments>', `</stopAssignments>${block}`));
    expect(probeExport({ files, project }).errors.some((e) => e.includes('XSD order') && e.includes('ServiceFrame'))).toBe(true);
  });

  it('a DatedServiceJourneyRef left in a line file is an error', () => {
    const { files, project } = setup();
    const name = /** @type {string} */ ([...files.keys()].find((n) => n.includes('Ekstern')));
    files.set(name, /** @type {string} */ (files.get(name)).replace('</DatedServiceJourney>', '<DatedServiceJourneyRef ref="TST:DatedServiceJourney:1" version="1"/></DatedServiceJourney>'));
    expect(probeExport({ files, project }).errors.some((e) => e.includes('DatedServiceJourneyRef'))).toBe(true);
  });

  it('a dataset switched to Not exported is not checked', () => {
    const { files, project } = setup({}, { exported: false });
    // its files are in the export but the project says the dataset is not exported: its trips then count as unknown ones
    const { stats } = probeExport({ files, project });
    expect(stats.external).toEqual([]);
  });

  it('a Nepos export without datasets probes exactly as before', () => {
    const files = new Map(buildNeTExFiles(probeInput()).map((f) => [f.name, f.xml]));
    const project = { codespace: 'TST', routes: [{ code: '50', text: probeErn }], calendars: probeCalendars };
    const a = probeExport({ files, project });
    const b = probeExport({ files, project: { ...project, external: [] } });
    expect(a.errors).toEqual([]);
    expect(b).toEqual({ ...a, stats: { ...a.stats } });
    expect(a.stats.external).toEqual([]);
  });
});

describe('the probe and version="any" (review of 163)', () => {
  it('a merged delivery with a version="any" reference probes clean', () => {
    const { files, project } = setup({});
    const sh = /** @type {string} */ (files.get('_TST-shared.xml'));
    files.set('_TST-shared.xml', sh.replace('<AuthorityRef ref="TST:Authority:1" version="1"/>', '<AuthorityRef ref="TST:Authority:1" version="any"/>'));
    expect(probeExport({ files, project }).errors.filter((e) => e.includes('is version'))).toEqual([]);
  });
});
