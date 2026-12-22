import { collectNeTExData } from './collect.js';
import { genSharedXml } from './shared.js';
import { genLineXml } from './line.js';
import { genFaresXml } from './fares.js';
import { upgradeTo116 } from './external.js';
import { planFiles, mergeShared, lineFileNames } from './external-merge.js';

/**
 * Build all NeTEx files for a project: the shared file first, then one file per line.
 * File names follow the Entur delivery convention: _CS-shared.xml and CS-Line-<id>.xml,
 * where CS is the codespace in upper case.
 * @param {{ codespace: string, deliveryName: string, routes: { code: string, rs: any }[],
 *           orgs: import('../orgs.js').Company[], orgMode?: 'codespace' | 'nog',
 *           brandings?: import('../../project/brandings-store.js').Branding[],
 *           calendars?: import('../calendars.js').Calendar[], timestamp?: string,
 *           fares?: import('../fares.js').Fares | null, stopPlaceOf?: (s: { stopId: string, name: string }) => string,
 *           links?: Map<string, import('../../project/links-store.js').LineLinks>, quayInfo?: Map<string, any>, vehicles?: any[], groups?: import('../networks.js').Group[] }} input
 * @returns {{ name: string, xml: string }[]}
 */
export function buildNeTExFiles({ codespace, deliveryName, routes, orgs, orgMode = 'codespace', brandings = [], calendars = [], timestamp, links, quayInfo, vehicles = [], groups = [], fares = null, stopPlaceOf }) {
  const data = collectNeTExData({ codespace, routes, orgs, orgMode, brandings, calendars, links, quayInfo, vehicles, groups });
  const CS = data.cs.toUpperCase();
  // The line files first: they register the ServiceLinks the shared file then writes (it still comes first)
  const lines = data.routes.map(({ code, rs }) => ({ name: `${CS}-Line-${code}.xml`, xml: genLineXml(code, rs, data, { timestamp }) }));
  const files = [{ name: `_${CS}-shared.xml`, xml: genSharedXml(data, { deliveryName, timestamp }) }, ...lines];
  // Opt-in: fare products, last in the delivery
  const faresXml = fares ? genFaresXml({ fares, data, calendars, timestamp, stopPlaceOf }) : null;
  if (faresXml) files.push({ name: '_fares.xml', xml: faresXml });
  return files;
}

/**
 * The delivery with external datasets (backlog 163): Nepos's files exactly as buildNeTExFiles writes them, the datasets'
 * shared data merged into the shared file and their line files added (upgraded to 1.16). With no dataset this is
 * buildNeTExFiles and nothing else runs (spec §0). Any error gives no files, only the issues. `inBoth`: the organisations Nepos and a dataset
 * both hold with different information, merged or not (part 2); it is there once the merge has run.
 * @param {Parameters<typeof buildNeTExFiles>[0]} input
 * @param {import('./external.js').ExternalDataset[]} datasets the exported datasets
 * @param {{ orgs?: import('../orgs.js').Company[], today?: string }} [opts]
 * @returns {{ files: { name: string, xml: string }[], issues: import('./external.js').ExternalIssue[], inBoth?: import('./external-merge.js').InBoth[] }}
 */
export function buildDelivery(input, datasets, { orgs = input.orgs, today = '' } = {}) {
  const files = buildNeTExFiles(input);
  if (!datasets.length) return { files, issues: [] };
  const own = datasets.flatMap((d) => d.issues.filter((i) => i.level === 'error'));
  if (own.length) return { files: [], issues: own };
  const plan = planFiles({ own: files, datasets, orgs, orgMode: input.orgMode, codespace: input.codespace });
  if (plan.issues.some((i) => i.level === 'error')) return { files: [], issues: plan.issues };
  const merge = mergeShared({ shared: files[0].xml, today, datasets: datasets.map((d) => ({ name: d.name, commons: d.files.filter((f) => f.common).map((f) => ({ name: f.name, text: f.text })), period: d.period, merge: d.merge })) });
  const issues = [...plan.issues, ...merge.issues];
  if (merge.text === null || issues.some((i) => i.level === 'error')) return { files: [], issues, inBoth: merge.shared };
  const names = lineFileNames(files.map((f) => f.name), datasets.map((d) => ({ name: d.name, lineFiles: d.files.filter((f) => !f.common).map((f) => f.name) })));
  const out = [{ name: files[0].name, xml: merge.text }, ...files.slice(1)];
  for (const n of names) {
    const f = /** @type {import('./external.js').ExternalFile} */ (datasets.find((d) => d.name === n.dataset)?.files.find((x) => x.name === n.file));
    out.push({ name: n.name, xml: upgradeTo116(f.text) });
  }
  return { files: out, issues, inBoth: merge.shared };
}
