// Golden tests (backlog 163, Task 0): today's export, fixed before external datasets existed. With no guest dataset the
// delivery must stay byte for byte the same. The hashes are of the files with the version-carrying Description made fixed,
// so a version bump does not break them. These snapshots are never edited by hand.
import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { buildNeTExFiles, buildDelivery } from '../../../src/core/netex/export.js';
import { goldenInputs } from '../../fixtures/export-inputs.js';

/** @param {{ name: string, xml: string }[]} files */
export const fingerprint = (files) => files.map((f) => ({
  name: f.name,
  bytes: f.xml.length,
  sha256: createHash('sha256').update(f.xml.replace(/<Description>Created with Nepos [^<]*<\/Description>/g, '<Description>Created with Nepos X</Description>')).digest('hex'),
}));

describe("today's export, fixed", () => {
  for (const [name, input] of Object.entries(goldenInputs())) {
    it(`${name}: the same files, names and bytes`, () => {
      expect(fingerprint(buildNeTExFiles(input))).toMatchSnapshot();
    });
    it(`${name}: buildDelivery with no dataset is the same delivery`, () => {
      const r = buildDelivery(input, []);
      expect(r.issues).toEqual([]);
      expect(r.files).toEqual(buildNeTExFiles(input));
    });
  }
});
