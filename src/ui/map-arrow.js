// The direction arrow of the Routing map (backlog 164): a white triangle with a dark edge, apex up, as raw RGBA for
// map.addImage (pixelRatio 2, so 20 px is 10 css px). Fixed colours (no SDF); the outer edge is antialiased in alpha only,
// over black, so it looks the same whether the map reads the pixels as premultiplied or not. Pure: no DOM.

const WHITE = [255, 255, 255, 255], EDGE_ALPHA = 191; // rgba(0,0,0,0.75)

/** @param {number} px @returns {{ width: number, height: number, data: Uint8Array }} */
export function arrowImage(px = 20) {
  const data = new Uint8Array(px * px * 4);
  const apex = [px / 2, px * 0.1], left = [px * 0.1, px * 0.9], right = [px * 0.9, px * 0.9];
  const edge = Math.max(1, px / 10);
  /** Distance from a point to the inside of a side (positive inside) of the triangle (apex, left, right). @param {number} x @param {number} y */
  const inside = (x, y) => {
    const d = (/** @type {number[]} */ a, /** @type {number[]} */ b) => ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / Math.hypot(b[0] - a[0], b[1] - a[1]);
    // the triangle runs apex → right → left: the interior is on the right of each side
    return Math.min(d(apex, right), d(right, left), d(left, apex));
  };
  const N = 4;
  for (let y = 0; y < px; y++) for (let x = 0; x < px; x++) {
    let fill = 0, rim = 0;
    for (let sy = 0; sy < N; sy++) for (let sx = 0; sx < N; sx++) {
      const m = inside(x + (sx + 0.5) / N, y + (sy + 0.5) / N);
      if (m >= edge) fill++; else if (m >= 0) rim++;
    }
    // premultiplied sum of the white fill and the 75 % black rim, then back to straight RGBA
    const a = (fill * WHITE[3] + rim * EDGE_ALPHA) / (N * N);
    if (a <= 0) continue;
    const i = (y * px + x) * 4;
    const c = ((fill * 255) / (N * N)) / (a / 255);
    data[i] = data[i + 1] = data[i + 2] = Math.min(255, Math.round(c));
    data[i + 3] = Math.round(a);
  }
  return { width: px, height: px, data };
}
