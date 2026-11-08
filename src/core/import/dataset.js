// The line list of a NeTEx dataset in the Norwegian layout: files whose name starts with `_` are shared data, every other
// XML file is a line file. Only each line file's <Line> (or <FlexibleLine>) is parsed, from the start of the file, and its
// ServiceJourneys counted in the bytes, so even the largest datasets list quickly and keep no file's text. Pure.
import { firstElement, countElementBytes, kidText, kidRef, kid } from './xml.js';
import { textOf } from './zip.js';

/**
 * @typedef {{ file: string, id: string, name: string, publicCode: string, privateCode: string, mode: string, submode: string,
 *   operator: string, network: string, trips: number, flexible: boolean }} LineHeader
 * @typedef {{ problem: null | 'not-netex' | 'no-lines', codespace: string, shared: string[], lineFiles: string[], lines: LineHeader[] }} DatasetList
 */

/** A file's base name (zips may hold folders). @param {string} name */
export const baseName = (name) => name.slice(name.lastIndexOf('/') + 1);
/** Shared data: every XML file whose name starts with `_`. @param {string} name */
export const isSharedFile = (name) => baseName(name).startsWith('_');

/** The submode inside <TransportSubmode> (its one child, whatever the mode). @param {import('./xml.js').XEl | null} el */
export function submodeOf(el) {
  const sub = kid(el, 'TransportSubmode');
  return sub?.kids[0]?.text.trim() ?? sub?.text.trim() ?? '';
}

/**
 * How much of a line file is decoded, in turn, to find its <Line>: it comes early, after the routes at most (in the
 * largest dataset within 64 kB in nine files of ten, and always within 1 MB). The whole file only when it is not there.
 */
const HEADS = [1 << 16, 1 << 20];

/**
 * @param {import('./zip.js').ImportSource} source
 * @param {{ onFile?: (done: number, total: number) => void }} [opts] onFile: after each line file
 * @returns {Promise<DatasetList>}
 */
export async function listLines(source, { onFile } = {}) {
  const xml = source.names.filter((n) => n.toLowerCase().endsWith('.xml')).sort();
  const shared = xml.filter(isSharedFile);
  const lineFiles = xml.filter((n) => !isSharedFile(n));
  /** @type {LineHeader[]} */
  const lines = [];
  if (!xml.length) return { problem: 'not-netex', codespace: '', shared, lineFiles, lines };
  for (let n = 0; n < lineFiles.length; n++) {
    const file = lineFiles[n];
    const bytes = await source.read(file);
    const names = ['Line', 'FlexibleLine'];
    let el = null;
    for (const size of [...HEADS.filter((h) => h < bytes.length), bytes.length]) if ((el = firstElement(textOf(bytes.subarray(0, size)), names))) break;
    onFile?.(n + 1, lineFiles.length);
    if (!el?.attrs.id) continue;
    lines.push({
      file, id: el.attrs.id, name: kidText(el, 'Name'), publicCode: kidText(el, 'PublicCode'), privateCode: kidText(el, 'PrivateCode'),
      mode: kidText(el, 'TransportMode'), submode: submodeOf(el), operator: kidRef(el, 'OperatorRef'), network: kidRef(el, 'RepresentedByGroupRef'),
      trips: countElementBytes(bytes, 'ServiceJourney'), flexible: el.name === 'FlexibleLine',
    });
  }
  lines.sort((a, b) => a.id.localeCompare(b.id, 'nb', { numeric: true }));
  const codespace = lines[0]?.id.split(':')[0] ?? /^_([A-Za-z]{3})_/.exec(baseName(shared[0] ?? ''))?.[1] ?? '';
  return { problem: lines.length ? null : 'no-lines', codespace, shared, lineFiles, lines };
}
