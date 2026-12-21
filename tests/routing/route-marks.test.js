// Turn marks and direction arrows on the Routing map (backlog 164, spec 2026-12-21): pure detection on the whole
// pattern's path. Lines are built in metres and converted to [lon, lat] around 60°N.
import { describe, it, expect } from 'vitest';
import { pathOf, resample, turnMarks, arrowPoints, metresPerPixel, STEP_M, ARROW_ZOOMS } from '../../src/routing/route-marks.js';
import { haversineM } from '../../src/routing/geometry.js';

/** @typedef {[number, number]} LonLat */
/** Metres east and north of (10°E, 60°N) → [lon, lat]. @param {[number, number]} p @returns {LonLat} */
const toLonLat = ([x, y]) => [10 + x / (111320 * Math.cos((60 * Math.PI) / 180)), 60 + y / 110540];
/** A leg of points in metres. @param {[number, number][]} pts */
const leg = (pts) => pts.map(toLonLat);
/** A straight run from `a` to `b`, a point every 25 m (a router's line has plenty). @param {[number, number]} a @param {[number, number]} b @returns {[number, number][]} */
const run = (a, b) => {
  const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 25));
  return Array.from({ length: n + 1 }, (_, i) => /** @type {[number, number]} */ ([a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n]));
};
/** Several runs joined (the shared corner points once). @param {[number, number][]} corners */
const poly = (corners) => corners.slice(1).flatMap((c, i) => run(corners[i], c).slice(i ? 1 : 0));
/** The path of one leg through these corners. @param {[number, number][]} corners */
const pathOfCorners = (corners) => pathOf([leg(poly(corners))]);
const distM = (/** @type {LonLat} */ a, /** @type {LonLat} */ b) => haversineM(a, b);

describe('pathOf', () => {
  it('joins the legs, drops the duplicate point at a join, and says where the joins are', () => {
    const a = leg([[0, 0], [100, 0]]), b = leg([[100, 0], [100, 50]]);
    const p = pathOf([a, b]);
    expect(p.coords).toHaveLength(3);
    expect(p.joins).toHaveLength(1);
    expect(p.joins[0]).toBeCloseTo(100, 0);
  });
  it('skips empty legs and keeps a point that is not the same as the last', () => {
    const p = pathOf([leg([[0, 0], [100, 0]]), [], leg([[110, 0], [200, 0]])]);
    expect(p.coords).toHaveLength(4);
    expect(p.joins).toHaveLength(1);
  });
  it('nothing, or one leg: no joins', () => {
    expect(pathOf([])).toEqual({ coords: [], joins: [] });
    expect(pathOf([leg([[0, 0], [10, 0]])]).joins).toEqual([]);
  });
});

describe('resample', () => {
  it('a point every step along the path, the last point too, with the metres along', () => {
    const r = resample(leg([[0, 0], [100, 0], [100, 53]]), STEP_M);
    expect(r.xy[0]).toEqual([0, 0]);
    expect(r.along[1]).toBeCloseTo(STEP_M, 3);
    expect(r.along[r.along.length - 1]).toBeCloseTo(153, 0);
    expect(r.ll).toHaveLength(r.xy.length);
    expect(distM(r.ll[0], toLonLat([0, 0]))).toBeLessThan(0.5);
  });
});

describe('turn marks', () => {
  it('a straight kilometre has none', () => {
    expect(turnMarks(pathOfCorners([[0, 0], [1000, 0]]))).toEqual([]);
  });

  it('out and back on a parallel road 10 m away: one U-turn at the far end; the outside is the right of a right turn', () => {
    const marks = turnMarks(pathOfCorners([[0, 0], [300, 0], [300, -10], [0, -10]]));
    expect(marks).toHaveLength(1);
    expect(marks[0].kind).toBe('uturn');
    expect(marks[0].side).toBe(-1);
    expect(distM(marks[0].at, toLonLat([300, -5]))).toBeLessThan(15);
    // the stretch outlined: about 40 m each way of the turn
    expect(marks[0].coords.length).toBeGreaterThan(8);
    expect(marks[0].coords.length).toBeLessThanOrEqual(2 * 8 + 1);
  });

  it('the same with the return to the north: a left turn, the outside is on the right (side +1)', () => {
    const marks = turnMarks(pathOfCorners([[0, 0], [300, 0], [300, 10], [0, 10]]));
    expect(marks.map((m) => [m.kind, m.side])).toEqual([['uturn', 1]]);
  });

  it('back on exactly the same line: one U-turn', () => {
    const marks = turnMarks(pathOfCorners([[0, 0], [300, 0], [0, 0]]));
    expect(marks).toHaveLength(1);
    expect(marks[0].kind).toBe('uturn');
    expect(marks[0].side).toBe(1);
  });

  it('a hairpin whose legs are 30 m apart is not a U-turn', () => {
    const arc = Array.from({ length: 17 }, (_, i) => /** @type {[number, number]} */ ([300 + 15 * Math.sin((i / 16) * Math.PI), 15 - 15 * Math.cos((i / 16) * Math.PI)]));
    expect(turnMarks(pathOfCorners([[0, 0], [300, 0], ...arc.slice(1, -1), [300, 30], [0, 30]]))).toEqual([]);
  });

  it('a 90° corner has none', () => {
    expect(turnMarks(pathOfCorners([[0, 0], [200, 0], [200, 200]]))).toEqual([]);
  });

  // a corner turning left by 140° at (200, 0): the new heading is 310°
  const sharpAt = /** @type {[number, number]} */ ([200 + 200 * Math.sin((310 * Math.PI) / 180), 200 * Math.cos((310 * Math.PI) / 180)]);

  it('a 140° corner far from any join is one sharp turn, its side by its direction', () => {
    const marks = turnMarks(pathOfCorners([[0, 0], [200, 0], sharpAt]));
    expect(marks).toHaveLength(1);
    expect(marks[0].kind).toBe('sharp');
    expect(marks[0].side).toBe(1); // a left turn: the outside is the right
    expect(distM(marks[0].at, toLonLat([200, 0]))).toBeLessThan(10);
    const right = turnMarks(pathOfCorners([[0, 0], [200, 0], [sharpAt[0], -sharpAt[1]]]));
    expect(right.map((m) => [m.kind, m.side])).toEqual([['sharp', -1]]);
  });

  it('the same corner 20 m from a join: none; 50 m from it: one', () => {
    const near = pathOf([leg(poly([[0, 0], [180, 0]])), leg(poly([[180, 0], [200, 0], sharpAt]))]);
    expect(turnMarks(near)).toEqual([]);
    const far = pathOf([leg(poly([[0, 0], [150, 0]])), leg(poly([[150, 0], [200, 0], sharpAt]))]);
    expect(turnMarks(far).map((m) => m.kind)).toEqual(['sharp']);
  });

  it('a stop spike (a leg ends at a quay 8 m off the road and the next one comes back) is not a mark', () => {
    const a = leg(poly([[0, 0], [300, 0], [300, 8]]));
    const b = leg(poly([[300, 8], [300, 0], [600, 0]]));
    expect(turnMarks(pathOf([a, b]))).toEqual([]);
  });

  it('a wrong stop up a side road: the route goes up it and comes back: one U-turn at the end of the road', () => {
    const a = leg(poly([[0, 0], [300, 0], [300, 150]]));
    const b = leg(poly([[300, 150], [300, 0], [600, 0]]));
    const marks = turnMarks(pathOf([a, b]));
    expect(marks).toHaveLength(1);
    expect(marks[0].kind).toBe('uturn');
    expect(distM(marks[0].at, toLonLat([300, 150]))).toBeLessThan(15);
  });

  it('two sharp corners 30 m apart are one mark', () => {
    const first = /** @type {[number, number]} */ ([200 + 30 * Math.sin((310 * Math.PI) / 180), 30 * Math.cos((310 * Math.PI) / 180)]);
    const marks = turnMarks(pathOfCorners([[0, 0], [200, 0], first, [first[0] + 200, first[1]]]));
    expect(marks).toHaveLength(1);
  });

  it('an empty path and a one-point path give nothing', () => {
    expect(turnMarks(pathOf([]))).toEqual([]);
    expect(turnMarks(pathOf([leg([[0, 0]])]))).toEqual([]);
  });
});

describe('metres per pixel', () => {
  it('at 60°N and zoom 14 it is about 2.39 m', () => {
    expect(metresPerPixel(60, 14)).toBeCloseTo(2.389, 2);
  });
});

describe('direction arrows', () => {
  const straight = pathOfCorners([[0, 0], [2000, 0]]);
  const along = (/** @type {{ at: LonLat }[]} */ arrows) => arrows.map((a) => distM(toLonLat([0, 0]), a.at));

  it('on an eastbound line they point east', () => {
    const arrows = arrowPoints(straight);
    expect(arrows.length).toBeGreaterThan(3);
    for (const a of arrows) expect(a.bearing).toBeCloseTo(90, 0);
  });

  it('the arrows placed by zoom 14 are about 140 px apart, evenly, along a straight line', () => {
    const upTo14 = arrowPoints(straight).filter((a) => a.z <= 14);
    const d = along(upTo14);
    const gap = 140 * metresPerPixel(60, 14);
    expect(d.length).toBeGreaterThan(2);
    for (let i = 1; i < d.length; i++) expect(Math.abs(d[i] - d[i - 1] - gap)).toBeLessThanOrEqual(STEP_M + 0.5);
  });

  it('a finer zoom has more arrows, and the coarser ones stay exactly where they were', () => {
    const all = arrowPoints(straight);
    expect(all.filter((a) => a.z <= 16).length).toBeGreaterThan(all.filter((a) => a.z <= 14).length);
    const coarse = arrowPoints(straight, ARROW_ZOOMS.filter((z) => z <= 14));
    expect(coarse).toEqual(all.filter((a) => a.z <= 14));
    // every arrow knows the level it was placed at, and they come in order along the path
    expect(all.every((a) => ARROW_ZOOMS.includes(a.z))).toBe(true);
    const d = along(all);
    expect([...d].sort((a, b) => a - b)).toEqual(d);
  });

  it('a twisty line of the same length gets more arrows than a straight one', () => {
    const corners = /** @type {[number, number][]} */ (Array.from({ length: 21 }, (_, i) => [i * 100, i % 2 ? 60 : 0]));
    const zig = pathOfCorners(corners);
    const len = (/** @type {ReturnType<typeof pathOf>} */ p) => p.coords.slice(1).reduce((n, c, i) => n + distM(p.coords[i], c), 0);
    expect(len(zig)).toBeGreaterThan(len(straight));
    // per metre: the zigzag has more
    const per = (/** @type {ReturnType<typeof pathOf>} */ p) => arrowPoints(p).filter((a) => a.z <= 14).length / len(p);
    expect(per(zig)).toBeGreaterThan(per(straight));
  });

  it('an empty path and a one-point path give nothing', () => {
    expect(arrowPoints(pathOf([]))).toEqual([]);
    expect(arrowPoints(pathOf([leg([[0, 0]])]))).toEqual([]);
  });
});

describe('review fixes (2026-12-21)', () => {
  it('a corner 20 m before a join is "at a stop" however long and far from its first point the path is', () => {
    // 40 km north, 30 km east, then a 140 degree corner and 20 m more: the leg ends there and the next goes straight on
    const dir = [Math.sin((310 * Math.PI) / 180), Math.cos((310 * Math.PI) / 180)];
    const end = /** @type {[number, number]} */ ([29980 + 20 * dir[0], 40000 + 20 * dir[1]]);
    const far = /** @type {[number, number]} */ ([end[0] + 200 * dir[0], end[1] + 200 * dir[1]]);
    const a = leg(poly([[0, 0], [0, 40000], [29980, 40000], end]));
    const b = leg(poly([end, far]));
    expect(turnMarks(pathOf([a, b]))).toEqual([]);
  });

  it('a fold within 60 m of the start of the path is still a U-turn (the window shrinks)', () => {
    const marks = turnMarks(pathOfCorners([[0, 0], [40, 0], [40, -10], [-200, -10]]));
    expect(marks.map((m) => m.kind)).toEqual(['uturn']);
  });
});
