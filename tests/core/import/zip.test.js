import { describe, it, expect } from 'vitest';
import { openZip, textOf } from '../../../src/core/import/zip.js';
import { buildZip, buildZipCompressed } from '../../../src/core/zip.js';

const enc = (/** @type {string} */ s) => new TextEncoder().encode(s);

describe('reading a zip', () => {
  it('lists the files and reads stored and deflated entries', async () => {
    const files = [{ name: '_TST_shared_data.xml', data: enc('<a>shared ø</a>') }, { name: 'dir/line.xml', data: enc('<b>' + 'x'.repeat(5000) + '</b>') }];
    for (const bytes of [buildZip(files), await buildZipCompressed(files)]) {
      const zip = openZip(bytes);
      expect(zip.names).toEqual(['_TST_shared_data.xml', 'dir/line.xml']);
      expect(textOf(await zip.read('_TST_shared_data.xml'))).toBe('<a>shared ø</a>');
      expect(textOf(await zip.read('dir/line.xml'))).toHaveLength(5007);
    }
  });

  it('says plainly when the bytes are not a zip', () => {
    expect(() => openZip(enc('hello'))).toThrow(/not a zip/);
  });

  it('refuses an unknown file name', async () => {
    const zip = openZip(buildZip([{ name: 'a.xml', data: enc('<a/>') }]));
    await expect(zip.read('b.xml')).rejects.toThrow(/b\.xml/);
  });

  it('decodes text with a byte order mark', () => {
    expect(textOf(new Uint8Array([0xef, 0xbb, 0xbf, 0x3c, 0x61, 0x2f, 0x3e]))).toBe('<a/>');
  });
});
