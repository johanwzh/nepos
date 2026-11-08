// Reading a zip for the import: the file list from the central directory, and each file inflated only when it is read
// (DecompressionStream, in the browser and in Node). Stored and deflated entries; no zip64, no encryption. Pure.

/**
 * A set of files to import from: a zip, or (in the checker) a folder.
 * @typedef {{ names: string[], read: (name: string) => Promise<Uint8Array> }} ImportSource
 */

/**
 * @param {Uint8Array} buf the zip's bytes
 * @returns {ImportSource}
 */
export function openZip(buf) {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('not a zip file');
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  if (count === 0xffff || p === 0xffffffff) throw new Error('zip64 files are not supported');
  /** @type {Map<string, { method: number, start: number, size: number, local: number }>} */
  const entries = new Map();
  const names = [];
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || v.getUint32(p, true) !== 0x02014b50) throw new Error('broken zip file (central directory)');
    const flags = v.getUint16(p + 8, true);
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true), extraLen = v.getUint16(p + 30, true), commentLen = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const nameBytes = buf.subarray(p + 46, p + 46 + nameLen);
    const name = (flags & 0x800 ? new TextDecoder() : new TextDecoder('windows-1252')).decode(nameBytes);
    if (!name.endsWith('/')) { entries.set(name, { method, start: -1, size, local }); names.push(name); }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return {
    names,
    async read(name) {
      const e = entries.get(name);
      if (!e) throw new Error(`${name}: not in the zip`);
      if (v.getUint32(e.local, true) !== 0x04034b50) throw new Error(`${name}: broken zip entry`);
      const start = e.local + 30 + v.getUint16(e.local + 26, true) + v.getUint16(e.local + 28, true);
      const data = buf.subarray(start, start + e.size);
      if (e.method === 0) return data;
      if (e.method === 8) return inflateRaw(data);
      throw new Error(`${name}: zip method ${e.method} is not supported`);
    },
  };
}

/** @param {Uint8Array} data @returns {Promise<Uint8Array>} */
async function inflateRaw(data) {
  // A plain stream of the bytes, not a Blob: a Blob copies them into storage that is freed late (the checker reads 1.5 GB)
  const input = new ReadableStream({ start(c) { c.enqueue(data); c.close(); } });
  const stream = input.pipeThrough(/** @type {any} */ (new DecompressionStream('deflate-raw')));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** A file's text (UTF-8, as NeTEx is; a byte order mark is dropped). @param {Uint8Array} bytes */
export function textOf(bytes) {
  return new TextDecoder('utf-8').decode(bytes);
}
