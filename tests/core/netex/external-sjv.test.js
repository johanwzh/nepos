// The real dataset (backlog 163, Task 9.4): references/SJV-oslo-stockholm-netex-20261221122211.zip, a 1.16 dataset from a converter
// (single-quoted XML declaration, `version` before `id`, 122 OperatingDays). references/ is not in the repo: skipped without it.
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { openZip } from '../../../src/core/import/zip.js';
import { readExternal, scanIds } from '../../../src/core/netex/external.js';
import { buildDelivery } from '../../../src/core/netex/export.js';
import { parseERN } from '../../../src/core/ern/parse.js';
import { probeExport } from '../../../tools/probe-export/checks.js';
import { probeErn } from '../../fixtures/export-inputs.js';

const ZIP = new URL('../../../../../references/SJV-oslo-stockholm-netex-20261221122211.zip', import.meta.url);
const has = existsSync(ZIP);

async function dataset() {
  const zip = openZip(new Uint8Array(readFileSync(ZIP)));
  const entries = [];
  for (const n of zip.names.filter((x) => x.endsWith('.xml'))) entries.push({ name: n, bytes: await zip.read(n) });
  return readExternal('SJV.zip', entries, 'SJV', '2026-12-21');
}

describe.skipIf(!has)('the real SJV dataset', () => {
  it('reads clean: 1.16, one line, 122 OperatingDays, the period of the timetable', async () => {
    const d = await dataset();
    expect(d.issues).toEqual([]);
    expect(d.lines).toMatchObject([{ id: 'SJV:Line:70', publicCode: '70', name: 'Oslo-Stockholm' }]);
    expect(d.period).toEqual({ from: '2026-12-03', to: '2027-04-04' });
    expect([...d.ids.keys()].filter((i) => i.startsWith('SJV:OperatingDay:'))).toHaveLength(122);
  });

  it("splices into a small SJV project: the days merge once, its Network is an additional one, one defaults warning", async () => {
    const d = await dataset();
    const calendars = [{ id: 'cal-1', name: 'Vinter', ranges: [['20261203', '20261215']] }];
    const text = probeErn.replace('#KAL;cal-1', '#KAL;cal-1');
    const input = { codespace: 'SJV', deliveryName: 'SJ', routes: [{ code: '50', rs: parseERN(text) }], orgs: [], calendars, timestamp: '2026-12-21T00:00:00' };
    const r = buildDelivery(/** @type {any} */ (input), [d], { today: '2026-12-21' });
    expect(r.issues.map((i) => i.code)).toEqual(['ext-defaults']);
    const shared = r.files[0].xml;
    const ids = scanIds(shared).map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.filter((i) => i.startsWith('SJV:OperatingDay:'))).toHaveLength(122 + 0); // Nepos's 13 days are all within the dataset's
    expect(shared).toMatch(/<additionalNetworks>[\s\S]*SJV:Network:9010100000000000[\s\S]*<\/additionalNetworks>/);
    expect(shared).toContain('<routePoints>');
    expect(r.files.map((f) => f.name)).toEqual(['_SJV-shared.xml', 'SJV-Line-50.xml', 'SJV_SJV-Line-70_Oslo-Stockholm.xml']);
    const files = new Map(r.files.map((f) => [f.name, f.xml]));
    const zipFiles = new Map(d.files.map((f) => [f.name, f.text]));
    const { errors } = probeExport({ files, project: { codespace: 'SJV', routes: [{ code: '50', text }], calendars, external: [{ name: 'SJV.zip', exported: true, files: zipFiles }] } });
    expect(errors).toEqual([]);
  });
});
