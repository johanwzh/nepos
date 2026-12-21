// The direction arrow's image for the Routing map (backlog 164): a white triangle with a dark edge, pointing up.
import { describe, it, expect } from 'vitest';
import { arrowImage } from '../../src/ui/map-arrow.js';

describe('arrowImage', () => {
  const img = arrowImage(20);
  /** @param {number} x @param {number} y */
  const px = (x, y) => Array.from(img.data.slice((y * img.width + x) * 4, (y * img.width + x) * 4 + 4));

  it('is px × px RGBA', () => {
    expect([img.width, img.height, img.data.length]).toEqual([20, 20, 20 * 20 * 4]);
    expect(arrowImage().width).toBe(20);
  });

  it('is opaque white in the middle of the triangle', () => {
    expect(px(10, 12)).toEqual([255, 255, 255, 255]);
  });

  it('is transparent in the corners and beside the apex', () => {
    for (const [x, y] of [[0, 0], [19, 0], [0, 19], [19, 19], [3, 3], [16, 3]]) expect(px(x, y)[3], `${x},${y}`).toBe(0);
  });

  it('has a dark edge: along the base, and along a side', () => {
    const base = px(10, 17); // the last row of the triangle
    expect(base[3]).toBeGreaterThan(100);
    expect(base[0]).toBeLessThan(100);
    // walking in from the left on the row of the centre pixel: transparent, then dark, then white
    const row = Array.from({ length: 20 }, (_, x) => px(x, 12));
    const firstSolid = row.findIndex((p) => p[3] > 0);
    expect(row[firstSolid][0]).toBeLessThan(100);
    expect(row.some((p) => p[0] === 255 && p[3] === 255)).toBe(true);
  });

  it('is symmetric left to right', () => {
    for (const y of [5, 10, 15]) for (let x = 0; x < 10; x++) expect(px(x, y)).toEqual(px(19 - x, y));
  });
});
