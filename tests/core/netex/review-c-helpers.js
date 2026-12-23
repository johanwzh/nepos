// Small line files and exports for the Batch C tests (review 153): the export of a few trips, with the project's checks beside it.
import { parseERN } from '../../../src/core/ern/parse.js';
import { checkForExport } from '../../../src/core/export-check.js';
import { buildNeTExFiles } from '../../../src/core/netex/export.js';
import { probeExport } from '../../../tools/probe-export/checks.js';
import { projectCopy, registerCompanies } from '../../fixtures/orgs.js';

export const ORGS = projectCopy().map((/** @type {any} */ c, /** @type {number} */ n) => ({ ...c,
  authority: c.authority && { ...c.authority, alias: `TST:Authority:${n + 1}` },
  operator: c.operator && { ...c.operator, alias: `TST:Operator:${n + 1}` } }));

export const Q = ['NSR:Quay:1', 'NSR:Quay:2', 'NSR:Quay:3', 'NSR:Quay:4'];
export const U = [1, 2, 3, 4].map((n) => `5f0c2e1a-1111-4aaa-8bbb-00000000000${n}`);
/** @type {import('../../../src/core/calendars.js').Calendar[]} */
export const CAL = [{ id: 'h1', name: 'Uke', ranges: [['20260105', '20260118']] }];
export const quayInfo = new Map(Q.map((q, i) => [q, { quayId: q, publicCode: 'A', stopPlaceId: `NSR:StopPlace:${i}`, stopPlaceName: q, mode: 'bus', lat: 0, lon: 0 }]));

/**
 * A line file. rows: the quay (index in Q) of each row; cols: { t: a time per row ('' = none), m: a mask per row, dc: day code,
 * ix: [row, target column, target row, mask bit (1024 guaranteed, 2048 stay seated)] }; extra: records at the end.
 * @param {{ rows: number[], cols: { t: string[], m?: number[], dc?: string, ix?: number[] }[], extra?: string[], uid?: boolean, code?: string, name?: string, dwell?: number[] }} o
 */
export function ern({ rows, cols, extra = [], uid = true, code = '50', name = `Linje ${code}` }) {
  const o = ['#LEV;T;TST', `#RUT;-1;${code};${name};;1;`, '#SEK;NOG:Authority:aaaaaaaaaa1;Eksempel fylkeskommune;1;0;0;0', '#SEK;NOG:Operator:bbbbbbbbbb2;Eksempel Buss AS;0;1;0;0',
    '#DST;1;Oslo;', '#TRA;Tur', '#PER;;;;;;', '#KAL;h1', '#TAB;0;;;;'];
  cols.forEach((c, i) => { o.push(`#TUR;${i};${c.dc ?? 'D'};0;0;0;0`); if (uid) o.push(`#UID;${U[i]}`); });
  rows.forEach((q, r) => {
    o.push(`#TRL;${r};${Q[q]};S${q};0;-1;-1;-1;0;-1`);
    cols.forEach((c, i) => {
      if (!c.t[r]) return;
      const ix = c.ix?.[0] === r ? c.ix : null;
      o.push(`#TRC;${i};${c.t[r]};0;0;${ix ? ix[1] - i : 0};${ix ? ix[2] - r : 0};${(c.m?.[r] ?? 0) | (ix ? ix[3] : 0)}`);
    });
  });
  cols.forEach((c, i) => o.push(`#DSK;${i};${c.t.findIndex(Boolean)};;1`));
  return [...o, ...extra].join('\r\n') + '\r\n';
}

/**
 * The export of line files, the export check's issues, and the probe's errors.
 * @param {string | string[]} texts @param {{ calendars?: any[], tweak?: (rs: any) => void }} [opt]
 */
export function run(texts, { calendars = CAL, tweak } = {}) {
  const list = /** @type {string[]} */ ([]).concat(texts);
  const routes = list.map((text, i) => ({ code: `${50 + i}`, text, rs: parseERN(text), status: 'ok' }));
  if (tweak) routes.forEach((r) => tweak(r.rs));
  const orgs = ORGS;
  const issues = checkForExport({ routes: /** @type {any} */ (routes), orgs, register: registerCompanies(), orgMode: 'codespace', codespace: 'TST', brandings: [], calendars, orgsProblem: '', quayInfo: /** @type {any} */ (quayInfo) });
  const files = buildNeTExFiles({ codespace: 'TST', deliveryName: 'T', routes: /** @type {any} */ (routes), orgs, calendars, timestamp: '2026-01-01T00:00:00' });
  const lineFiles = files.filter((f) => f.name.includes('-Line-'));
  const probe = probeExport({ files: new Map(files.map((f) => [f.name, f.xml])), project: { codespace: 'TST', routes: routes.map((r) => ({ code: r.code, text: r.text })), calendars, orgs, orgMode: 'codespace' } });
  return { files, line: lineFiles[0]?.xml ?? '', lines: lineFiles.map((f) => f.xml), shared: files.find((f) => /-shared\.xml$/.test(f.name))?.xml ?? '', issues, probe };
}
