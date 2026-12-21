// Turn marks and direction arrows for the Routing map (backlog 164, spec work/specs/2026-12-21-route-turns-arrows-design.md).
// Pure (no DOM, no MapLibre): the pattern's legs are joined into one path in stop order, resampled every STEP_M metres on a
// flat projection, and then (1) the places where the route runs back on itself (red) or turns very sharply (orange) are
// found, and (2) arrows are placed along the path, sparse on straights, closer in bends, thinned by zoom level.
// The thresholds are a first go (the user: "give something a go and judge the result later"): tune them here, nowhere else.
import { bearing, turnAngle } from './geometry.js';

/** @typedef {import('./geometry.js').LonLat} LonLat */
/** @typedef {{ coords: LonLat[], joins: number[] }} MarkPath */
/** @typedef {{ kind: 'uturn' | 'sharp', side: 1 | -1, at: LonLat, coords: LonLat[] }} TurnMark */
/** @typedef {{ at: LonLat, bearing: number, z: number }} ArrowPoint */

/** Resampling step along the path, metres. */
export const STEP_M = 5;
/** U-turn: the heading change of the two arms (which start BACK_W_M from the turn and reach BACK_LEN_M out), degrees. */
export const BACK_DEG = 150;
/** U-turn: the arms start this far from the turn point, metres. */
export const BACK_W_M = 15;
/** U-turn: the path must run back along itself over this length, metres. */
export const BACK_LEN_M = 60;
/** U-turn: and stay at most this far from itself (divided roads), metres. */
export const BACK_GAP_M = 20;
/** Sharp turn: the heading change over chords of SHARP_W_M, degrees. */
export const SHARP_DEG = 130;
export const SHARP_W_M = 20;
/** Sharp turns this close (along the path) to a leg join, a stop, are not marked: a quay spike is not an error. */
export const STOP_IGNORE_M = 30;
/** Marks closer than this along the path become one. */
export const MERGE_M = 40;
/** The stretch outlined by a mark: this far each way, metres. */
export const MARK_M = 40;
/** An arrow comes every max(ARROW_MIN_PX, ARROW_MAX_PX − twist°) screen pixels. */
export const ARROW_MIN_PX = 50;
export const ARROW_MAX_PX = 140;
/** The zoom levels arrows are placed for, coarse first. */
export const ARROW_ZOOMS = [10, 11, 12, 13, 14, 15, 16, 17, 18];

const M_LON = 111320, M_LAT = 110540, RAD = Math.PI / 180;

/**
 * The legs joined into one path in stop order: a leg's first point is dropped when it is the previous leg's last, empty legs
 * are skipped, `joins` are the metres along the path at each leg boundary.
 * @param {LonLat[][]} legs @returns {MarkPath}
 */
export function pathOf(legs) {
  /** @type {LonLat[]} */
  const coords = [];
  /** @type {number[]} */
  /** the coordinate each join sits at */
  const at = [];
  for (const leg of legs) {
    if (!leg.length) continue;
    let from = 0;
    const last = coords[coords.length - 1];
    if (last && Math.abs(last[0] - leg[0][0]) < 1e-9 && Math.abs(last[1] - leg[0][1]) < 1e-9) from = 1;
    if (coords.length) at.push(coords.length - 1);
    for (let i = from; i < leg.length; i++) coords.push(leg[i]);
  }
  // measured like `resample` measures, on one projection for the whole path, so joins and samples agree on a long path too
  const { cum } = flatten(coords);
  return { coords, joins: at.map((i) => cum[i]) };
}

/** The coordinates on a flat projection at their mean latitude, from the first one, and the metres along them. @param {LonLat[]} coords */
function flatten(coords) {
  const meanLat = coords.reduce((sum, c) => sum + c[1], 0) / (coords.length || 1);
  const kx = M_LON * Math.cos(meanLat * RAD);
  const [lon0, lat0] = coords[0] ?? [0, 0];
  /** @type {[number, number][]} */
  const pts = coords.map((c) => [(c[0] - lon0) * kx, (c[1] - lat0) * M_LAT]);
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { pts, cum };
}

/** Metres on the ground per screen pixel of a 512 px tile map at this latitude and zoom. @param {number} lat @param {number} z */
export function metresPerPixel(lat, z) {
  return (40075016.686 * Math.cos(lat * RAD)) / (512 * 2 ** z);
}

/**
 * Points every `step` metres along the path, plus its last point. `xy` are metres from the first point on a flat projection
 * at the mean latitude, `ll` the same points as [lon, lat], `along` the metres along the path.
 * @param {LonLat[]} coords @param {number} step
 * @returns {{ xy: [number, number][], ll: LonLat[], along: number[] }}
 */
export function resample(coords, step) {
  /** @type {[number, number][]} */
  const xy = [];
  /** @type {LonLat[]} */
  const ll = [];
  /** @type {number[]} */
  const along = [];
  if (!coords.length) return { xy, ll, along };
  const { pts, cum } = flatten(coords);
  const total = cum[cum.length - 1];
  const put = (/** @type {number} */ d, /** @type {number} */ seg, /** @type {number} */ f) => {
    const a = coords[seg], b = coords[seg + 1] ?? a;
    xy.push([pts[seg][0] + ((pts[seg + 1] ?? pts[seg])[0] - pts[seg][0]) * f, pts[seg][1] + ((pts[seg + 1] ?? pts[seg])[1] - pts[seg][1]) * f]);
    ll.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
    along.push(d);
  };
  if (total === 0) { put(0, 0, 0); return { xy, ll, along }; }
  let seg = 0;
  for (let d = 0; d < total - 1e-6; d += step) {
    while (seg < pts.length - 2 && cum[seg + 1] < d) seg++;
    const len = cum[seg + 1] - cum[seg];
    put(d, seg, len > 0 ? (d - cum[seg]) / len : 0);
  }
  put(total, pts.length - 2, 1);
  return { xy, ll, along };
}

/** Compass bearing of a flat vector, 0 = north. @param {[number, number]} a @param {[number, number]} b */
const flatBearing = (a, b) => (Math.atan2(b[0] - a[0], b[1] - a[1]) / RAD + 360) % 360;

/** True when the heading changes by at least `deg` (90 < deg ≤ 180) from the vector a→b to c→d: a dot product, no angles. @param {[number, number]} a @param {[number, number]} b @param {[number, number]} c @param {[number, number]} d @param {number} deg */
function turnsBy(a, b, c, d, deg) {
  const ux = b[0] - a[0], uy = b[1] - a[1], vx = d[0] - c[0], vy = d[1] - c[1];
  const len = Math.sqrt((ux * ux + uy * uy) * (vx * vx + vy * vy));
  return len > 0 && ux * vx + uy * vy <= Math.cos(deg * RAD) * len;
}

/** turnMarks and arrowPoints both resample the path they are given: once per path object. @type {WeakMap<MarkPath, ReturnType<typeof resample>>} */
const resampled = new WeakMap();
/** @param {MarkPath} path */
function samples(path) {
  let r = resampled.get(path);
  if (!r) { r = resample(path.coords, STEP_M); resampled.set(path, r); }
  return r;
}

/**
 * Where the route runs back on itself (red, `uturn`) or turns very sharply (orange, `sharp`), on the whole path. `side` is the
 * outside of the turn seen along the direction of travel: 1 = right (a left turn), −1 = left. `coords` is the stretch to
 * outline, MARK_M each way; `at` the turn point.
 *
 * A U-turn is a fold: the path at a−s and a+s stays within BACK_GAP_M of itself for s = 10 … BACK_LEN_M, and the two arms
 * (from BACK_W_M to BACK_LEN_M out on each side) point opposite ways (≥ BACK_DEG). The arms are measured out of the fold, not
 * the chords touching the turn point: chords of 15 m cannot change by 150° at a fold 10 m wide, and the spec wants divided
 * roads up to 20 m apart. Among candidates of one fold the tightest wins. A sharp turn is a heading change over SHARP_W_M
 * chords, away from the joins between legs (a quay spike is not an error).
 * @param {MarkPath} path @returns {TurnMark[]}
 */
export function turnMarks(path) {
  const r = samples(path);
  const n = r.xy.length;
  if (n < 3) return [];
  const k = (/** @type {number} */ m) => Math.max(1, Math.round(m / STEP_M));
  const kw = k(BACK_W_M), kl = k(BACK_LEN_M), ks = k(SHARP_W_M);
  /** @type {{ i: number, kind: 'uturn' | 'sharp', side: 1 | -1, score: number }[]} */
  const cands = [];
  for (let a = 0; a < n; a++) {
    // near the start or end of the path the arms are as long as there is path (at least a little more than BACK_W_M)
    const kk = Math.min(kl, a, n - 1 - a);
    if (kk >= kw + 2) {
      if (turnsBy(r.xy[a - kk], r.xy[a - kw], r.xy[a + kw], r.xy[a + kk], BACK_DEG)) {
        let gaps = 0, back = true;
        for (let s = 2; s <= kk && back; s += 2) {
          const g = Math.hypot(r.xy[a + s][0] - r.xy[a - s][0], r.xy[a + s][1] - r.xy[a - s][1]);
          if (g > BACK_GAP_M) back = false; else gaps += g;
        }
        if (back) {
          // the side: where the way back lies from the way out; on the very same line it is the right
          const ax = r.xy[a - kw], bx = r.xy[a + kw], ux = r.xy[a][0] - r.xy[a - kw][0], uy = r.xy[a][1] - r.xy[a - kw][1];
          const cross = ux * (bx[1] - ax[1]) - uy * (bx[0] - ax[0]);
          cands.push({ i: a, kind: 'uturn', side: cross < -0.5 ? -1 : 1, score: -gaps });
          continue;
        }
      }
    }
    if (a - ks >= 0 && a + ks <= n - 1 && turnsBy(r.xy[a - ks], r.xy[a], r.xy[a], r.xy[a + ks], SHARP_DEG) && !path.joins.some((j) => Math.abs(r.along[a] - j) <= STOP_IGNORE_M)) {
      const change = turnAngle(flatBearing(r.xy[a - ks], r.xy[a]), flatBearing(r.xy[a], r.xy[a + ks]));
      const u = [r.xy[a][0] - r.xy[a - ks][0], r.xy[a][1] - r.xy[a - ks][1]], v = [r.xy[a + ks][0] - r.xy[a][0], r.xy[a + ks][1] - r.xy[a][1]];
      const cross = u[0] * v[1] - u[1] * v[0];
      cands.push({ i: a, kind: 'sharp', side: cross < 0 ? -1 : 1, score: change });
    }
  }
  // the strongest of candidates closer than MERGE_M: a U-turn beats a sharp turn, then the tightest / sharpest
  cands.sort((x, y) => (x.kind === y.kind ? y.score - x.score || x.i - y.i : x.kind === 'uturn' ? -1 : 1));
  /** @type {typeof cands} */
  const kept = [];
  for (const c of cands) if (!kept.some((o) => Math.abs(r.along[o.i] - r.along[c.i]) < MERGE_M)) kept.push(c);
  kept.sort((x, y) => x.i - y.i);
  return kept.map((c) => {
    const lo = r.along[c.i] - MARK_M, hi = r.along[c.i] + MARK_M;
    const coords = r.ll.filter((_, j) => r.along[j] >= lo && r.along[j] <= hi);
    return { kind: c.kind, side: c.side, at: r.ll[c.i], coords: coords.length >= 2 ? coords : [r.ll[Math.max(0, c.i - 1)], r.ll[Math.min(n - 1, c.i + 1)]] };
  });
}

/**
 * Direction arrows along the whole path, sorted along it. Spacing is in screen pixels, turned into metres per zoom level: the
 * next arrow comes after max(ARROW_MIN_PX, ARROW_MAX_PX − twist°) pixels, where twist is the summed heading change since the last
 * arrow. Levels go coarse first; arrows of a coarser level stay and a finer level only fills the gaps (counting restarts at
 * every arrow), so arrows never jump when zooming in. `z` is the level an arrow was placed at: it shows from that zoom up.
 * The first arrow of the coarsest level sits at half a gap from the start. A new arrow keeps a gap (less one resampling step)
 * from the next arrow and from the end.
 * @param {MarkPath} path @param {number[]} [zooms] @returns {ArrowPoint[]}
 */
export function arrowPoints(path, zooms = ARROW_ZOOMS) {
  const r = samples(path);
  const n = r.xy.length;
  if (n < 2) return [];
  const meanLat = path.coords.reduce((s, c) => s + c[1], 0) / path.coords.length;
  /** the heading change at each point, between its two 5 m segments */
  const twist = new Float64Array(n);
  for (let i = 1; i < n - 1; i++) {
    const ux = r.xy[i][0] - r.xy[i - 1][0], uy = r.xy[i][1] - r.xy[i - 1][1], vx = r.xy[i + 1][0] - r.xy[i][0], vy = r.xy[i + 1][1] - r.xy[i][1];
    twist[i] = Math.abs(Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)) / RAD;
  }
  /** @type {Map<number, number>} */
  const placed = new Map();
  const end = r.along[n - 1];
  zooms.forEach((z, level) => {
    const mpp = metresPerPixel(meanLat, z);
    const fixed = [...placed.keys()].sort((x, y) => x - y);
    let p = 0, last = -1, h = 0;
    for (let i = 0; i < n; i++) {
      if (p < fixed.length && fixed[p] === i) { last = i; h = 0; p++; continue; }
      h += twist[i];
      const gap = Math.max(ARROW_MIN_PX, ARROW_MAX_PX - h) * mpp;
      const first = level === 0 && last < 0;
      const need = first ? gap / 2 : gap;
      const next = p < fixed.length ? r.along[fixed[p]] - r.along[i] : Infinity;
      if (r.along[i] - (last < 0 ? 0 : r.along[last]) >= need && next >= need - STEP_M && end - r.along[i] >= need - STEP_M) {
        placed.set(i, z); last = i; h = 0;
      }
    }
  });
  return [...placed.entries()].sort((x, y) => x[0] - y[0]).map(([i, z]) => ({
    at: r.ll[i],
    bearing: i === 0 ? bearing(r.ll[0], r.ll[1]) : i === n - 1 ? bearing(r.ll[n - 2], r.ll[n - 1]) : bearing(r.ll[i - 1], r.ll[i + 1]),
    z,
  }));
}
