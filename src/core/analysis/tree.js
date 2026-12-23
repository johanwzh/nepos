// Analyse (spec 2026-10-31): the project → authority → operator tree. A line belongs to the first authority and the
// first operator in its line data, as the export writes them; one without goes under an Ukjent node, listed last and
// only when it has lines. An operator under two authorities is a node under each. A table set with an operator of its own
// puts its trips under that operator (the export writes it on them): the line then stands under both operators, and an
// operator node counts only its own trips (review 57, G-4).

/**
 * An operator node also says which operator it is and, per line, the operator the line itself has: a trip counts under its table set's
 * own operator when it has one, else the line's (as the export writes it).
 * @typedef {{ id: string, kind: 'project' | 'authority' | 'operator', name: string, unknown: boolean, lines: string[], children: TreeNode[],
 *   operatorId?: string, lineOperator?: Record<string, string> }} TreeNode
 */

/** By name, Ukjent last. @param {TreeNode[]} nodes */
const sorted = (nodes) => nodes.sort((a, b) => Number(a.unknown) - Number(b.unknown) || a.name.localeCompare(b.name, 'nb'));

/**
 * @param {{ code: string, authorityId: string, authority: string, operatorId: string, operator: string, setOperators?: { id: string, name: string }[] }[]} rows the exported lines
 *   (setOperators: the own operators of its table sets, when there are any)
 * @param {{ projectName: string, unknownAuthority: string, unknownOperator: string }} names
 * @returns {TreeNode}
 */
export function analysisTree(rows, { projectName, unknownAuthority, unknownOperator }) {
  /** @type {Map<string, TreeNode>} */
  const auths = new Map();
  for (const r of rows) {
    const aId = `authority:${r.authorityId}`;
    const a = auths.get(aId) ?? { id: aId, kind: /** @type {const} */ ('authority'), name: r.authorityId ? r.authority || r.authorityId : unknownAuthority, unknown: !r.authorityId, lines: [], children: [] };
    a.lines.push(r.code);
    auths.set(aId, a);
    // under its own operator and under each operator a table set of it has
    const ops = [{ id: r.operatorId, name: r.operator }, ...(r.setOperators ?? []).filter((s) => s.id !== r.operatorId)];
    for (const op of ops) {
      const oId = `${aId}/operator:${op.id}`;
      let o = a.children.find((c) => c.id === oId);
      if (!o) { o = { id: oId, kind: 'operator', name: op.id ? op.name || op.id : unknownOperator, unknown: !op.id, lines: [], children: [], operatorId: op.id, lineOperator: {} }; a.children.push(o); }
      o.lines.push(r.code);
      /** @type {Record<string, string>} */ (o.lineOperator)[r.code] = r.operatorId;
    }
  }
  for (const a of auths.values()) sorted(a.children);
  return { id: 'project', kind: 'project', name: projectName, unknown: false, lines: rows.map((r) => r.code), children: sorted([...auths.values()]) };
}

/** @param {TreeNode} tree @param {string} id @returns {TreeNode | null} */
export function findNode(tree, id) {
  if (tree.id === id) return tree;
  for (const c of tree.children) { const hit = findNode(c, id); if (hit) return hit; }
  return null;
}
