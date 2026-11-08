import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { build, common, topo, newTree, addSet, findBlock, tryMove, moveToSet, newSetFrom, validGaps, setRows, isSettled, hasFork, flatten, hasWarnBlock, stackFork, orderChecked } from '../../../src/core/import/tree.js';

const fx = JSON.parse(readFileSync(new URL('../../fixtures/import/pattern-lines.json', import.meta.url), 'utf8'));

/** @param {string[]} stops */
const keysOf = (stops) => { /** @type {Record<string, number>} */ const occ = {}; return stops.map((q) => `${q}#${(occ[q] = (occ[q] ?? 0) + 1)}`); };

/** A tree of one line's patterns in a direction, as one set. @param {number} li @param {string} dir */
function lineTree(li, dir) {
  const tree = newTree();
  const pats = fx.lines[li].patterns.filter((/** @type {any} */ p) => p.dir === dir);
  for (const p of pats) tree.pats.set(p.id, { keys: keysOf(p.stops), own: '|', trips: p.trips });
  const set = addSet(tree, { name: dir, direction: dir }, pats.map((/** @type {any} */ p) => p.id));
  return { tree, set };
}

/** The layout as letters: the drawing's blocks by their first stop, '*' for others. @param {any} tree @param {any[]} col @returns {any[]} */
function shape(tree, col) {
  const names = Object.fromEntries(Object.entries(fx.drawing).map(([k, v]) => [`${v}#1`, k]));
  return col.map((it) => ('cols' in it ? { fork: it.cols.map((/** @type {any[]} */ c) => shape(tree, c)) } : names[tree.blocks.get(it.b).keys[0]] ?? '*'));
}

/** @param {any} tree @param {string} letter */
const blockOf = (tree, letter) => [...tree.blocks].find(([, b]) => b.keys[0] === `${fx.drawing[letter]}#1`)?.[0];

describe('the merge', () => {
  it('finds the stops every pattern shares in a common order', () => {
    expect(common([{ pid: 'a', keys: ['1', '2', '3', '4'] }, { pid: 'b', keys: ['1', '3', '2', '4'] }])).toEqual(['1', '2', '4']);
  });

  it('gives identical patterns one block', () => {
    expect(build([{ pid: 'a', keys: ['1', '2'] }, { pid: 'b', keys: ['1', '2'] }])).toEqual([{ seg: ['1', '2'], pids: ['a', 'b'] }]);
  });

  it('puts a stop only some patterns have in a block of its own between the shared ones', () => {
    expect(build([{ pid: 'a', keys: ['1', '2', '3'] }, { pid: 'b', keys: ['1', '3'] }]))
      .toEqual([{ seg: ['1'], pids: ['a', 'b'] }, { seg: ['2'], pids: ['a'] }, { seg: ['3'], pids: ['a', 'b'] }]);
  });

  it('forks where patterns go different ways between shared stops', () => {
    expect(build([{ pid: 'a', keys: ['1', 'x', '9'] }, { pid: 'b', keys: ['1', 'y', '9'] }]))
      .toEqual([{ seg: ['1'], pids: ['a', 'b'] }, { fork: [[{ seg: ['x'], pids: ['a'] }], [{ seg: ['y'], pids: ['b'] }]] }, { seg: ['9'], pids: ['a', 'b'] }]);
  });

  it('gives a stop two rows when patterns pass it in other orders', () => {
    expect(build([{ pid: 'a', keys: ['x', 'y'] }, { pid: 'b', keys: ['y', 'x'] }]))
      .toEqual([{ seg: ['y'], pids: ['b'] }, { seg: ['x'], pids: ['a', 'b'] }, { seg: ['y'], pids: ['a'] }]);
  });

  it('falls back to one order that holds every pattern, cut by the patterns that use each stop, marked for checking', () => {
    const seqs = [{ pid: 'a', keys: ['p', 'x', 'y'] }, { pid: 'b', keys: ['q', 'y', 'x'] }, { pid: 'c', keys: ['r'] }];
    const b = /** @type {any[]} */ (build(seqs));
    expect(b.every((it) => it.warn)).toBe(true);
    const order = b.flatMap((it) => it.seg);
    for (const s of seqs) {
      let at = 0;
      for (const k of s.keys) { at = b.findIndex((it, i) => i >= at && it.seg.includes(k) && it.pids.includes(s.pid)); expect(at).toBeGreaterThanOrEqual(0); }
    }
    expect(order.filter((k) => k === 'x').length + order.filter((k) => k === 'y').length).toBe(3); // one stop gets two rows
    expect(topo([{ pid: 'a', keys: ['1', '2'] }, { pid: 'b', keys: ['2', '1'] }])).toEqual(['1', '2']);
  });

  it('keeps every pattern in order in a line whose patterns share no stop at all', () => {
    const tree = newTree();
    const seqs = { a: ['1', '2', '3', '4'], b: ['0', '1', '2', '9'], c: ['2', '3', '4', '5'], d: ['8', '2', '7'] };
    for (const [k, v] of Object.entries(seqs)) tree.pats.set(k, { keys: v, own: '|', trips: 1 });
    const set = addSet(tree, { name: 'x' }, Object.keys(seqs));
    expect(setRows(tree, set).broken).toEqual([]);
  });
});

describe('the tree of a line with branches (the hand drawing)', () => {
  it('draws the outbound direction as the drawing: a fork of A (then B or C) and D, between shared stops', () => {
    const { tree, set } = lineTree(0, 'outbound');
    expect(shape(tree, set.layout)).toEqual(['*', '*', { fork: [['A', { fork: [['C'], ['B']] }], ['D']] }, '*']);
    expect(tree.blocks.get(flatten(set.layout)[1])?.tone).toBe(0); // shared by every pattern: drawn black
    expect(isSettled(tree, set)).toBe(false);
  });

  it('stacks B under A, then D below them, and is settled', () => {
    const { tree, set } = lineTree(0, 'outbound');
    const B = /** @type {number} */ (blockOf(tree, 'B')), D = /** @type {number} */ (blockOf(tree, 'D'));
    const a = /** @type {any} */ (findBlock(set.layout, /** @type {number} */ (blockOf(tree, 'A'))));
    expect(tryMove(tree, set.id, B, a.path, a.index + 1, true)).toBe(true);
    expect(shape(tree, set.layout)).toEqual(['*', '*', { fork: [['A', 'B', 'C'], ['D']] }, '*']);
    // D may not go above the shared stops (its trips pass them first), but may go below the A branch
    expect(tryMove(tree, set.id, D, [], 0, false)).toBe(false);
    const fork = set.layout.findIndex((it) => 'cols' in it);
    expect(tryMove(tree, set.id, D, [fork, 0], 3, true)).toBe(true);
    expect(shape(tree, set.layout)).toEqual(['*', '*', 'A', 'B', 'C', 'D', '*']);
    expect(hasFork(set.layout)).toBe(false);
    expect(isSettled(tree, set)).toBe(true);
    const { rows, rowsOf, broken } = setRows(tree, set);
    expect(broken).toEqual([]);
    for (const [pid, at] of rowsOf) {
      expect(at.map((r) => rows[r].key)).toEqual(tree.pats.get(pid)?.keys);
      expect(at.every((r, i) => i === 0 || r > at[i - 1])).toBe(true);
    }
  });

  it('builds the inbound direction and the other lines without the fallback', () => {
    for (const [li, dir] of /** @type {[number, string][]} */ ([[0, 'inbound'], [1, 'outbound'], [1, 'inbound'], [2, 'outbound'], [2, 'inbound'], [3, 'outbound'], [3, 'inbound']])) {
      const { tree, set } = lineTree(li, dir);
      expect(hasWarnBlock(tree, set)).toBe(false);
      expect(setRows(tree, set).broken).toEqual([]);
    }
  });
});

describe('moving trips between table sets', () => {
  /** Two sets: outbound and inbound of the first line, plus a set with another submode. */
  function twoSets() {
    const tree = newTree();
    const out = fx.lines[0].patterns.filter((/** @type {any} */ p) => p.dir === 'outbound');
    const inb = fx.lines[0].patterns.filter((/** @type {any} */ p) => p.dir === 'inbound');
    for (const p of [...out, ...inb]) tree.pats.set(p.id, { keys: keysOf(p.stops), own: '|', trips: p.trips });
    tree.pats.set('school', { keys: keysOf(out[0].stops.slice(0, 5)), own: 'schoolBus|', trips: 3 });
    const a = addSet(tree, { name: 'Outbound', direction: 'outbound' }, out.map((/** @type {any} */ p) => p.id));
    const b = addSet(tree, { name: 'Inbound', direction: 'inbound' }, inb.map((/** @type {any} */ p) => p.id));
    const c = addSet(tree, { name: 'School bus', direction: 'outbound', submode: 'schoolBus' }, ['school']);
    return { tree, a, b, c };
  }

  it('stacks a block\'s trips as their own rows in another set (outbound then inbound: A–B–B–A)', () => {
    const { tree, a, b } = twoSets();
    const blk = flatten(b.layout)[0]; // the first stops of some inbound trips
    const moved = [...(tree.blocks.get(blk)?.pids ?? [])];
    expect(moveToSet(tree, b.id, blk, a.id, [], a.layout.length)).toBe(true);
    expect(a.pids).toEqual(expect.arrayContaining(moved));
    expect(tree.sets.includes(b)).toBe(true); // the other inbound trips stay
    expect(setRows(tree, a).broken).toEqual([]);
  });

  it('merges a block\'s trips into another set\'s tree, and a set left empty goes', () => {
    const { tree, a, b } = twoSets();
    const all = flatten(b.layout).find((id) => tree.blocks.get(id)?.tone === 0);
    expect(moveToSet(tree, b.id, /** @type {number} */ (all), a.id, null)).toBe(true);
    expect(tree.sets.map((s) => s.name)).toEqual(['Outbound', 'School bus']);
    expect(a.pids).toHaveLength(10);
  });

  it('keeps trips out of a set with another submode or operator', () => {
    const { tree, a, c } = twoSets();
    const blk = flatten(c.layout)[0];
    expect(moveToSet(tree, c.id, blk, a.id, [], 0)).toBe(false);
    expect(validGaps(tree, c.id, blk).every((g) => g.setId === c.id)).toBe(true);
    expect(validGaps(tree, a.id, flatten(a.layout)[0]).some((g) => g.setId === c.id)).toBe(false);
  });

  it('starts a new set with a block\'s trips, with their own submode and the direction they had', () => {
    const { tree, a } = twoSets();
    const D = /** @type {number} */ (blockOf(tree, 'D'));
    const pids = [...(tree.blocks.get(D)?.pids ?? [])];
    const set = newSetFrom(tree, a.id, D, 'New');
    expect(set?.pids).toEqual(pids);
    expect(set?.direction).toBe('outbound');
    expect(a.pids.some((p) => pids.includes(p))).toBe(false);
    expect(setRows(tree, a).broken).toEqual([]);
  });

  it('stacks one fork\'s branches in the order shown, its inner forks too, when the trips\' stop order allows it', () => {
    const { tree, set } = lineTree(0, 'outbound');
    const fork = set.layout.findIndex((it) => 'cols' in it);
    const inner = /** @type {any} */ (set.layout[fork]).cols[0].findIndex((/** @type {any} */ it) => 'cols' in it);
    // the inner fork alone: C then B, under A; the outer fork stays
    expect(stackFork(tree, set.id, [fork, 0], inner, true)).toBe(true);
    expect(shape(tree, set.layout)).toEqual(['*', '*', { fork: [['A', 'C', 'B'], ['D']] }, '*']);
    // a look first changes nothing
    expect(stackFork(tree, set.id, [], fork, false)).toBe(true);
    expect(hasFork(set.layout)).toBe(true);
    expect(stackFork(tree, set.id, [], fork, true)).toBe(true);
    expect(shape(tree, set.layout)).toEqual(['*', '*', 'A', 'C', 'B', 'D', '*']);
    expect(isSettled(tree, set)).toBe(true);
    // not a fork
    expect(stackFork(tree, set.id, [], 0, true)).toBe(false);
  });

  it('will not stack a fork in an order its trips cannot run', () => {
    const tree = newTree();
    // pattern a runs x then y, but the fork shows y's branch first
    tree.pats.set('a', { keys: ['x', 'y'], own: '|', trips: 1 });
    const set = addSet(tree, { name: 's' }, ['a']);
    tree.blocks.set(91, { keys: ['y'], pids: ['a'], tone: 1, warn: false });
    tree.blocks.set(92, { keys: ['x'], pids: ['a'], tone: 2, warn: false });
    set.layout = [{ cols: [[{ b: 91 }], [{ b: 92 }]] }];
    const before = JSON.stringify(set.layout);
    expect(stackFork(tree, set.id, [], 0, false)).toBe(false);
    expect(stackFork(tree, set.id, [], 0, true)).toBe(false);
    expect(JSON.stringify(set.layout)).toBe(before);
  });

  it('takes a guessed order as checked: its blocks are no longer marked, in that set only', () => {
    const tree = newTree();
    for (const [k, v] of Object.entries({ a: ['p', 'x', 'y'], b: ['q', 'y', 'x'], c: ['r'] })) tree.pats.set(k, { keys: v, own: '|', trips: 1 });
    const s1 = addSet(tree, { name: 'one' }, ['a', 'b', 'c']);
    for (const [k, v] of Object.entries({ d: ['p', 'x', 'y'], e: ['q', 'y', 'x'], f: ['r'] })) tree.pats.set(k, { keys: v, own: '|', trips: 1 });
    const s2 = addSet(tree, { name: 'two' }, ['d', 'e', 'f']);
    expect(hasWarnBlock(tree, s1) && hasWarnBlock(tree, s2)).toBe(true);
    expect(orderChecked(tree, s1.id)).toBe(true);
    expect(hasWarnBlock(tree, s1)).toBe(false);
    expect(hasWarnBlock(tree, s2)).toBe(true);
    expect(orderChecked(tree, s1.id)).toBe(false); // nothing left to check
  });

  it('offers the gaps in the block\'s own set that keep its trips\' stop order', () => {
    const { tree, a } = twoSets();
    const B = /** @type {number} */ (blockOf(tree, 'B'));
    const own = validGaps(tree, a.id, B).filter((g) => g.setId === a.id);
    expect(own.length).toBeGreaterThan(0);
    for (const g of own) expect(tryMove(tree, a.id, B, g.path, g.index, false)).toBe(true);
    expect(own.some((g) => g.path.length === 0 && g.index === 0)).toBe(false);
  });
});
