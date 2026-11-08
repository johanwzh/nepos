// The pattern tree of an import (import design §7): each table set holds a layout of blocks, a block being stops that the
// same trips share. Stops all of a set's patterns share, in an order that suits all of them, are anchors; between
// anchors, patterns are grouped by where they start or end into branches (a fork), and a set with a fork left is not yet
// settled. The user stacks branches and moves blocks between sets; every move keeps each trip's stops in their own
// order. Pure; the functions change the tree they are given, as the screen does.
//
// Stop keys: a quay (or stop point) and its occurrence in the pattern, "NSR:Quay:1#1", so a stop visited twice is two keys.

/**
 * @typedef {{ keys: string[], own: string, trips: number }} Pat own: the trips' submode and operator, 'submode|operator'
 * @typedef {{ b: number }} BlockItem
 * @typedef {{ cols: Column[] }} ForkItem
 * @typedef {(BlockItem | ForkItem)[]} Column
 * @typedef {{ keys: string[], pids: string[], tone: number, warn: boolean }} Block tone: 0 = every pattern of the set
 *   (drawn black), 1, 2, … a colour per set of patterns; warn: patterns that disagree on the stop order, put in one order to check by hand
 * @typedef {{ id: number, name: string, direction: string, submode: string, operator: string, pids: string[], layout: Column, used: number }} TreeSet
 * @typedef {{ pats: Map<string, Pat>, sets: TreeSet[], blocks: Map<number, Block>, nextSet: number, nextBlock: number }} Tree
 * @typedef {{ pid: string, keys: string[] }} Seq
 * @typedef {{ seg: string[], pids: string[], warn?: boolean } | { fork: Built[] }} BuiltItem
 * @typedef {BuiltItem[]} Built
 */

/** The anchors: keys every sequence has, in an order consistent with all of them. @param {Seq[]} seqs */
export function common(seqs) {
  const c = seqs[0].keys.filter((k) => seqs.every((s) => s.keys.includes(k)));
  /** @type {string[]} */ const out = [];
  let last = seqs.map(() => -1);
  for (const k of c) {
    const idx = seqs.map((s) => s.keys.indexOf(k));
    if (idx.every((v, i) => v > last[i])) { out.push(k); last = idx; }
  }
  return out;
}

/** Every key once, in an order that follows the sequences where it can (a loop cannot be ordered). @param {Seq[]} seqs */
export function topo(seqs) {
  /** @type {string[]} */ const nodes = [];
  /** @type {Map<string, Set<string>>} */ const succ = new Map();
  /** @type {Map<string, number>} */ const indeg = new Map();
  for (const s of seqs) for (const k of s.keys) if (!succ.has(k)) { nodes.push(k); succ.set(k, new Set()); indeg.set(k, 0); }
  for (const s of seqs) s.keys.forEach((k, i) => {
    const n = s.keys[i + 1];
    const out = /** @type {Set<string>} */ (succ.get(k));
    if (n && !out.has(n)) { out.add(n); indeg.set(n, /** @type {number} */ (indeg.get(n)) + 1); }
  });
  const ready = nodes.filter((n) => !indeg.get(n)), out = [];
  while (ready.length) {
    const n = /** @type {string} */ (ready.shift());
    out.push(n);
    for (const m of /** @type {Set<string>} */ (succ.get(n))) { const d = /** @type {number} */ (indeg.get(m)) - 1; indeg.set(m, d); if (!d) ready.push(m); }
  }
  const placed = new Set(out);
  return [...out, ...nodes.filter((n) => !placed.has(n))];
}

/**
 * Branches: the pieces grouped by where they start (lifting out the stops they meet again at the end), or by where they end
 * (lifting out the stops they share at the start). Used only when no stop ends up in two branches.
 * @param {Seq[]} seqs @param {boolean} byFirst
 */
export function tryGroup(seqs, byFirst) {
  /** @type {Map<string, Seq[]>} */
  const groups = new Map();
  for (const s of seqs) { const k = byFirst ? s.keys[0] : s.keys[s.keys.length - 1]; groups.set(k, [...(groups.get(k) ?? []), s]); }
  const gs = [...groups.values()];
  if (gs.length < 2) return null;
  const reps = gs.map((g) => g.reduce((a, b) => (b.keys.length > a.keys.length ? b : a)).keys);
  const at = (/** @type {string[]} */ l, /** @type {number} */ n) => (byFirst ? l[l.length - 1 - n] : l[n]);
  let n = 0;
  while (reps.every((l) => l.length > n + 1 && at(l, n) === at(reps[0], n))) n++;
  let lift = n ? (byFirst ? reps[0].slice(-n) : reps[0].slice(0, n)) : [];
  const has = (/** @type {Seq} */ s) => lift.length > 0 && (byFirst ? s.keys.slice(-lift.length) : s.keys.slice(0, lift.length)).join() === lift.join();
  const liftSet = new Set(lift);
  if (seqs.some((s) => !has(s) && s.keys.some((k) => liftSet.has(k)))) lift = [];
  const trimmed = gs.map((g) => g.map((s) => ({ pid: s.pid, keys: has(s) ? (byFirst ? s.keys.slice(0, -lift.length) : s.keys.slice(lift.length)) : s.keys })));
  /** @type {Map<string, number>} */
  const owner = new Map();
  for (let i = 0; i < trimmed.length; i++) for (const s of trimmed[i]) for (const k of s.keys) {
    if (owner.has(k) && owner.get(k) !== i) return null;
    owner.set(k, i);
  }
  const liftPids = [...new Set(seqs.filter((s) => liftSet.has(s.keys[byFirst ? s.keys.length - 1 : 0])).map((s) => s.pid))];
  return { trimmed, lift, liftPids, byFirst };
}

/**
 * The merge: where the sequences agree, and where they branch. Makes no other choices.
 * @param {Seq[]} input @param {number} [depth]
 * @returns {Built}
 */
export function build(input, depth = 0) {
  const seqs = input.filter((s) => s.keys.length);
  if (!seqs.length) return [];
  const pidsAll = [...new Set(seqs.map((s) => s.pid))];
  const fallback = () => fallbackOrder(seqs);
  if (depth > 40) return fallback();
  const distinct = new Set(seqs.map((s) => s.keys.join('>')));
  if (distinct.size === 1) return [{ seg: [...seqs[0].keys], pids: pidsAll }];
  const anchors = common(seqs);
  /** @type {Built} */
  const col = [];
  if (anchors.length) {
    /** @type {Seq[][]} */
    const gaps = anchors.map(() => /** @type {Seq[]} */ ([])).concat([[]]);
    for (const s of seqs) {
      let start = 0;
      anchors.forEach((a, i) => { const p = s.keys.indexOf(a); gaps[i].push({ pid: s.pid, keys: s.keys.slice(start, p) }); start = p + 1; });
      gaps[anchors.length].push({ pid: s.pid, keys: s.keys.slice(start) });
    }
    gaps.forEach((g, i) => { col.push(...build(g, depth + 1)); if (i < anchors.length) col.push({ seg: [anchors[i]], pids: pidsAll }); });
  } else {
    const g = tryGroup(seqs, true) || tryGroup(seqs, false);
    if (!g) return fallback();
    /** @type {BuiltItem} */
    const fork = { fork: g.trimmed.map((t) => build(t, depth + 1)) };
    const lifted = g.lift.length ? { seg: [...g.lift], pids: g.liftPids } : null;
    if (g.byFirst) { col.push(fork); if (lifted) col.push(lifted); } else { if (lifted) col.push(lifted); col.push(fork); }
  }
  /** @type {Built} */
  const out = [];
  for (const it of col) {
    const prev = out[out.length - 1];
    if ('seg' in it && prev && 'seg' in prev && !it.warn && !prev.warn && [...prev.pids].sort().join() === [...it.pids].sort().join()) prev.seg.push(...it.seg);
    else out.push('seg' in it ? { ...it, seg: [...it.seg] } : it);
  }
  return out;
}

/**
 * The shortest sequence that holds both in order (a stop the two pass in other orders gets two places).
 * @param {string[]} a @param {string[]} b
 */
function mergeTwo(a, b) {
  const n = a.length, m = b.length;
  /** @type {Int32Array[]} lcs[i][j]: the longest common subsequence of a[i..] and b[j..] */
  const lcs = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  const out = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { out.push(a[i]); i++; j++; } else if (lcs[i + 1][j] >= lcs[i][j + 1]) out.push(a[i++]); else out.push(b[j++]);
  }
  return [...out, ...a.slice(i), ...b.slice(j)];
}

/**
 * When the merge finds no shared stop and no branches: one order that holds every pattern (a stop may get two rows), cut
 * into blocks by the patterns that use each stop, all marked for the user to check.
 * @param {Seq[]} seqs @returns {Built}
 */
export function fallbackOrder(seqs) {
  const order = [...seqs].sort((x, y) => y.keys.length - x.keys.length).reduce((acc, s) => mergeTwo(acc, s.keys), /** @type {string[]} */ ([]));
  /** @type {Set<string>[]} the patterns at each place */
  const users = order.map(() => new Set());
  for (const s of seqs) {
    let at = 0;
    for (const k of s.keys) { while (order[at] !== k) at++; users[at++].add(s.pid); }
  }
  /** @type {Built} */
  const out = [];
  order.forEach((k, i) => {
    if (!users[i].size) return;
    const pids = [...users[i]].sort();
    const prev = out[out.length - 1];
    if (prev && 'seg' in prev && prev.pids.join() === pids.join()) prev.seg.push(k);
    else out.push({ seg: [k], pids, warn: true });
  });
  return out;
}

/** @returns {Tree} */
export function newTree() {
  return { pats: new Map(), sets: [], blocks: new Map(), nextSet: 1, nextBlock: 1 };
}

/** The blocks of a merge, registered in the tree. @param {Tree} tree @param {Built} built @param {string[]} pidsAll @param {TreeSet} set @returns {Column} */
function layoutFrom(tree, built, pidsAll, set) {
  /** @type {Map<string, number>} */
  const tones = new Map();
  const conv = (/** @type {Built} */ col, /** @type {boolean} */ inFork) => col.map((it) => {
    if ('fork' in it) return /** @type {ForkItem} */ ({ cols: it.fork.map((c) => conv(c, true)) });
    const all = !inFork && it.pids.length === pidsAll.length;
    const key = [...it.pids].sort().join();
    if (!it.warn && !all && !tones.has(key)) tones.set(key, set.used + tones.size + 1);
    const id = tree.nextBlock++;
    tree.blocks.set(id, { keys: it.seg, pids: it.pids, tone: it.warn || all ? 0 : /** @type {number} */ (tones.get(key)), warn: !!it.warn });
    return /** @type {BlockItem} */ ({ b: id });
  });
  const out = conv(built, false);
  set.used += tones.size;
  return out;
}

/** @param {Tree} tree @param {string[]} pids */
const seqsOf = (tree, pids) => pids.map((pid) => ({ pid, keys: /** @type {Pat} */ (tree.pats.get(pid)).keys }));

/**
 * A new table set holding these patterns, merged.
 * @param {Tree} tree @param {{ name: string, direction?: string, submode?: string, operator?: string }} props @param {string[]} pids
 */
export function addSet(tree, props, pids) {
  /** @type {TreeSet} */
  const set = { id: tree.nextSet++, name: props.name, direction: props.direction ?? '', submode: props.submode ?? '', operator: props.operator ?? '', pids: [...pids], layout: [], used: 0 };
  set.layout = layoutFrom(tree, build(seqsOf(tree, pids)), pids, set);
  tree.sets.push(set);
  return set;
}

/** @param {Column} layout @param {(number | string)[]} path */
const colAt = (layout, path) => { let c = layout; for (let k = 0; k < path.length; k += 2) c = /** @type {ForkItem} */ (c[/** @type {number} */ (path[k])]).cols[/** @type {number} */ (path[k + 1])]; return c; };

/** Where a block is: the path to its column and its index there. @param {Column} layout @param {number} id @param {number[]} [path] @returns {{ path: number[], index: number } | null} */
export function findBlock(layout, id, path = []) {
  for (let i = 0; i < layout.length; i++) {
    const it = layout[i];
    if ('b' in it && it.b === id) return { path, index: i };
    if ('cols' in it) for (let c = 0; c < it.cols.length; c++) { const r = findBlock(it.cols[c], id, [...path, i, c]); if (r) return r; }
  }
  return null;
}

/** Empty branches go, a fork with one branch left becomes plain stops. @param {Column} col */
function cleanup(col) {
  for (let i = col.length - 1; i >= 0; i--) {
    const it = col[i];
    if (!('cols' in it)) continue;
    it.cols.forEach(cleanup);
    it.cols = it.cols.filter((c) => c.length);
    if (!it.cols.length) col.splice(i, 1);
    else if (it.cols.length === 1) col.splice(i, 1, ...it.cols[0]);
  }
}

/** The blocks in row order: depth first, branches left to right. @param {Column} col @param {number[]} [out] */
export function flatten(col, out = []) {
  for (const it of col) { if ('cols' in it) it.cols.forEach((c) => flatten(c, out)); else out.push(it.b); }
  return out;
}

/** @param {Column} col */
export const hasFork = (col) => col.some((it) => 'cols' in it);

/** Every pattern's stops fit the layout's rows in order. @param {Tree} tree @param {Column} layout @param {string[]} pids */
function orderOk(tree, layout, pids) {
  return !layoutRows(tree, layout, pids).broken.length;
}

/** @param {Tree} tree @param {number} id */
const setOf = (tree, id) => /** @type {TreeSet} */ (tree.sets.find((s) => s.id === id));
/** @param {Column} layout */
const copy = (layout) => /** @type {Column} */ (JSON.parse(JSON.stringify(layout)));

/**
 * Move a block to a gap in its own set. On a copy unless `commit`: whether the trips' stop order allows it.
 * @param {Tree} tree @param {number} setId @param {number} blockId @param {number[]} gapPath @param {number} gapIndex @param {boolean} commit
 */
export function tryMove(tree, setId, blockId, gapPath, gapIndex, commit) {
  if (commit && !tryMove(tree, setId, blockId, gapPath, gapIndex, false)) return false;
  const set = setOf(tree, setId);
  const lay = commit ? set.layout : copy(set.layout);
  const from = findBlock(lay, blockId);
  if (!from) return false;
  if (from.path.join() === gapPath.join() && (gapIndex === from.index || gapIndex === from.index + 1)) return false;
  const orig = colAt(lay, from.path)[from.index];
  colAt(lay, gapPath).splice(gapIndex, 0, { b: blockId });
  const drop = (/** @type {Column} */ col) => {
    const i = col.indexOf(orig);
    if (i >= 0) { col.splice(i, 1); return true; }
    return col.some((it) => 'cols' in it && it.cols.some(drop));
  };
  drop(lay);
  cleanup(lay);
  return orderOk(tree, lay, set.pids);
}

/**
 * Stack one fork's branches in the order shown: left to right, the forks inside them too (row order). On a copy unless
 * `commit`: whether the trips' stop order allows it.
 * @param {Tree} tree @param {number} setId @param {number[]} path the column the fork is in @param {number} index its place there @param {boolean} commit
 */
export function stackFork(tree, setId, path, index, commit) {
  if (commit && !stackFork(tree, setId, path, index, false)) return false;
  const set = setOf(tree, setId);
  const lay = commit ? set.layout : copy(set.layout);
  const col = colAt(lay, path);
  const it = col?.[index];
  if (!it || !('cols' in it)) return false;
  col.splice(index, 1, ...flatten([it]).map((b) => ({ b })));
  return orderOk(tree, lay, set.pids);
}

/** Trips leave a set: their patterns are taken out of every block. @param {Tree} tree @param {TreeSet} set @param {string[]} pids */
function removePids(tree, set, pids) {
  set.pids = set.pids.filter((p) => !pids.includes(p));
  const strip = (/** @type {Column} */ col) => {
    for (let i = col.length - 1; i >= 0; i--) {
      const it = col[i];
      if ('cols' in it) { it.cols.forEach(strip); continue; }
      const b = /** @type {Block} */ (tree.blocks.get(it.b));
      b.pids = b.pids.filter((p) => !pids.includes(p));
      if (!b.pids.length) { col.splice(i, 1); tree.blocks.delete(it.b); }
    }
  };
  strip(set.layout);
  cleanup(set.layout);
}

/** May these patterns go into that set: the same submode and operator. @param {Tree} tree @param {string[]} pids @param {TreeSet} set */
export function fitsSet(tree, pids, set) {
  return pids.every((p) => tree.pats.get(p)?.own === `${set.submode}|${set.operator}`);
}

/**
 * A block's trips go to another set: stacked as their own rows at a gap (gapPath given), or merged into its tree (gapPath
 * null). The source set goes when it is left empty.
 * @param {Tree} tree @param {number} fromId @param {number} blockId @param {number} toId @param {number[] | null} gapPath @param {number} [gapIndex]
 */
export function moveToSet(tree, fromId, blockId, toId, gapPath, gapIndex = 0) {
  const from = setOf(tree, fromId), to = setOf(tree, toId);
  const pids = [...(tree.blocks.get(blockId)?.pids ?? [])];
  if (from === to || !pids.length) return false;
  if (!fitsSet(tree, pids, to)) return false;
  removePids(tree, from, pids);
  if (gapPath) {
    to.pids.push(...pids);
    const part = layoutFrom(tree, build(seqsOf(tree, pids)), pids, to);
    colAt(to.layout, gapPath).splice(gapIndex, 0, ...part);
  } else {
    const all = [...to.pids, ...pids];
    for (const b of flatten(to.layout)) tree.blocks.delete(b);
    to.pids = all;
    to.used = 0;
    to.layout = layoutFrom(tree, build(seqsOf(tree, all)), all, to);
  }
  tree.sets = tree.sets.filter((s) => s.pids.length);
  return true;
}

/**
 * A block's trips start a new set (the dashed box), with their own submode and operator and the direction of the set they
 * leave. @param {Tree} tree @param {number} fromId @param {number} blockId @param {string} name
 */
export function newSetFrom(tree, fromId, blockId, name) {
  const from = setOf(tree, fromId);
  const pids = [...(tree.blocks.get(blockId)?.pids ?? [])];
  if (!pids.length) return null;
  const [submode, operator] = /** @type {Pat} */ (tree.pats.get(pids[0])).own.split('|');
  removePids(tree, from, pids);
  const set = addSet(tree, { name, direction: from.direction, submode, operator }, pids);
  tree.sets = tree.sets.filter((s) => s.pids.length);
  return set;
}

/**
 * The gaps a block may be dropped on while it is dragged: in its own set where the stop order allows it, in other sets with
 * its trips' submode and operator.
 * @param {Tree} tree @param {number} setId @param {number} blockId
 * @returns {{ setId: number, path: number[], index: number }[]}
 */
export function validGaps(tree, setId, blockId) {
  const pids = tree.blocks.get(blockId)?.pids ?? [];
  /** @type {{ setId: number, path: number[], index: number }[]} */
  const out = [];
  for (const set of tree.sets) {
    const mine = set.id === setId;
    if (!mine && !fitsSet(tree, pids, set)) continue;
    const walk = (/** @type {Column} */ col, /** @type {number[]} */ path) => {
      for (let i = 0; i <= col.length; i++) {
        if (!mine || tryMove(tree, setId, blockId, path, i, false)) out.push({ setId: set.id, path, index: i });
        const it = col[i];
        if (it && 'cols' in it) it.cols.forEach((c, ci) => walk(c, [...path, i, ci]));
      }
    };
    walk(set.layout, []);
  }
  return out;
}

/**
 * A set's rows: each block's stops in row order, and for each pattern the row of each of its stops (a pattern's stops are
 * matched in order to the rows of its blocks). `broken`: patterns whose stops the rows cannot hold in order.
 * @param {Tree} tree @param {TreeSet} set
 * @returns {{ rows: { key: string, block: number }[], rowsOf: Map<string, number[]>, broken: string[] }}
 */
export function setRows(tree, set) {
  return layoutRows(tree, set.layout, set.pids);
}

/** setRows for any layout. @param {Tree} tree @param {Column} layout @param {string[]} pids */
function layoutRows(tree, layout, pids) {
  /** @type {{ key: string, block: number }[]} */
  const rows = [];
  for (const b of flatten(layout)) for (const key of /** @type {Block} */ (tree.blocks.get(b)).keys) rows.push({ key, block: b });
  /** @type {Map<string, number[]>} */
  const rowsOf = new Map();
  /** @type {string[]} */
  const broken = [];
  for (const p of pids) {
    const keys = /** @type {Pat} */ (tree.pats.get(p)).keys;
    /** @type {number[]} */
    const at = [];
    let r = 0;
    for (const k of keys) {
      while (r < rows.length && !(rows[r].key === k && tree.blocks.get(rows[r].block)?.pids.includes(p))) r++;
      if (r >= rows.length) break;
      at.push(r++);
    }
    if (at.length === keys.length) rowsOf.set(p, at); else broken.push(p);
  }
  return { rows, rowsOf, broken };
}

/** Settled: no fork left, and every pattern's stops fit the rows in order. @param {Tree} tree @param {TreeSet} set */
export function isSettled(tree, set) {
  return !hasFork(set.layout) && !setRows(tree, set).broken.length;
}

/**
 * The user has checked a set's guessed order (as it is now, after any moves): its blocks are no longer marked. Returns
 * whether there was anything to check. @param {Tree} tree @param {number} setId
 */
export function orderChecked(tree, setId) {
  let any = false;
  for (const id of flatten(setOf(tree, setId).layout)) {
    const b = tree.blocks.get(id);
    if (b?.warn) { b.warn = false; any = true; }
  }
  return any;
}

/** Whether a set's merge needed the fallback order (patterns that disagree, a loop). @param {Tree} tree @param {TreeSet} set */
export function hasWarnBlock(tree, set) {
  return flatten(set.layout).some((b) => tree.blocks.get(b)?.warn);
}
