// The import checker from the command line:
//   npm run check-import -- <dataset.zip | folder of XML> [more …] [--json <file>] [--all-skipped] [--calendars discard|dataset] [--no-via]
// Runs the NeTEx import core over every line of each dataset with the defaults and prints what imports cleanly and
// what snags. --json writes the full reports (one per dataset) to a file.
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve, basename } from 'node:path';
import { openZip } from '../../src/core/import/zip.js';
import { checkDataset, formatReport } from './report.js';

const args = process.argv.slice(2);
const ji = args.indexOf('--json');
const jsonOut = ji >= 0 ? args.splice(ji, 2)[1] : '';
const ci = args.indexOf('--calendars');
const calendars = ci >= 0 ? args.splice(ci, 2)[1] : 'discard';
const vi = args.indexOf('--no-via');
const via = !(vi >= 0 && args.splice(vi, 1));
const ai = args.indexOf('--all-skipped');
const allSkipped = ai >= 0 && !!args.splice(ai, 1);
if (!args.length || !['discard', 'dataset'].includes(calendars)) { console.log('usage: npm run check-import -- <dataset.zip | folder> [more …] [--json <file>] [--all-skipped] [--calendars discard|dataset] [--no-via]'); process.exit(2); }

/** @param {string} path @returns {import('../../src/core/import/zip.js').ImportSource} */
function sourceOf(path) {
  if (statSync(path).isDirectory()) {
    return { names: readdirSync(path).filter((f) => statSync(join(path, f)).isFile()), read: async (n) => new Uint8Array(readFileSync(join(path, n))) };
  }
  return openZip(new Uint8Array(readFileSync(path)));
}

const reports = [];
for (const arg of args) {
  const path = resolve(arg);
  const name = basename(path).replace(/\.zip$/i, '');
  let r;
  try {
    r = await checkDataset(sourceOf(path), { name, calendars: /** @type {'discard' | 'dataset'} */ (calendars), via, memory: () => process.memoryUsage().rss,
      onLine: (n, total) => { if (process.stderr.isTTY) process.stderr.write(`\r${name}: line ${n} of ${total}   `); } });
  } catch (e) {
    console.log(`== ${name}\n  Could not be read: ${/** @type {Error} */ (e).message}`);
    continue;
  }
  if (process.stderr.isTTY) process.stderr.write('\r'.padEnd(60) + '\r');
  console.log(formatReport(r, { skippedTop: allSkipped ? 1000 : 15 }));
  reports.push(r);
}
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(reports, null, 1));
