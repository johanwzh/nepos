// Analyse (spec 2026-10-31): the tree project → authority → operator; every node gets the same receipt.
import { describe, it, expect } from 'vitest';
import { analysisTree, findNode } from '../../src/core/analysis/tree.js';

const row = (/** @type {string} */ code, /** @type {string} */ authorityId, /** @type {string} */ authority, /** @type {string} */ operatorId, /** @type {string} */ operator) => ({ code, authorityId, authority, operatorId, operator });
const OPTS = { projectName: 'Hele prosjektet', unknownAuthority: 'Ukjent oppdragsgiver', unknownOperator: 'Ukjent operatør' };

describe('the analysis tree: a table set with its own operator (review 57, G-4)', () => {
  it('a line stands under its own operator and under the operator of a table set; the nodes know whose trips they count', () => {
    const r = { ...row('1', 'A:Authority:1', 'Innlandet', 'O:Operator:1', 'Vy Buss'), setOperators: [{ id: 'O:Operator:2', name: 'Boreal' }, { id: 'O:Operator:1', name: 'Vy Buss' }] };
    const tree = analysisTree([r, row('2', 'A:Authority:1', 'Innlandet', 'O:Operator:2', 'Boreal')], OPTS);
    const ops = tree.children[0].children;
    expect(ops.map((o) => [o.name, o.operatorId, o.lines])).toEqual([['Boreal', 'O:Operator:2', ['1', '2']], ['Vy Buss', 'O:Operator:1', ['1']]]);
    expect(ops[0].lineOperator).toEqual({ 1: 'O:Operator:1', 2: 'O:Operator:2' });
    expect(tree.children[0].lines).toEqual(['1', '2']); // the authority holds the line once
    expect(tree.lines).toEqual(['1', '2']);
  });
  it('a line whose own operator is unknown and whose sets all have one stands under Ukjent too (with no trips of its own: the page hides it)', () => {
    const r = { ...row('1', 'A:Authority:1', 'Innlandet', '', ''), setOperators: [{ id: 'O:Operator:2', name: 'Boreal' }] };
    const ops = analysisTree([r], OPTS).children[0].children;
    expect(ops.map((o) => [o.name, o.unknown])).toEqual([['Boreal', false], ['Ukjent operatør', true]]);
  });
});

describe('the analysis tree', () => {
  it('authorities hold their operators; an operator under two authorities appears under each; Ukjent last and only when used', () => {
    const tree = analysisTree([
      row('1', 'A:Authority:2', 'Østfold', 'O:Operator:1', 'Vy Buss'),
      row('2', 'A:Authority:1', 'Innlandet', 'O:Operator:1', 'Vy Buss'),
      row('3', 'A:Authority:1', 'Innlandet', 'O:Operator:2', 'Boreal'),
      row('4', 'A:Authority:1', 'Innlandet', '', ''),
      row('5', '', '', 'O:Operator:2', 'Boreal'),
    ], OPTS);
    expect(tree).toMatchObject({ id: 'project', kind: 'project', name: 'Hele prosjektet', lines: ['1', '2', '3', '4', '5'] });
    expect(tree.children.map((c) => [c.id, c.name, c.lines])).toEqual([
      ['authority:A:Authority:1', 'Innlandet', ['2', '3', '4']],
      ['authority:A:Authority:2', 'Østfold', ['1']],
      ['authority:', 'Ukjent oppdragsgiver', ['5']],
    ]);
    const inn = tree.children[0];
    expect(inn.children.map((c) => [c.id, c.name, c.unknown, c.lines])).toEqual([
      ['authority:A:Authority:1/operator:O:Operator:2', 'Boreal', false, ['3']],
      ['authority:A:Authority:1/operator:O:Operator:1', 'Vy Buss', false, ['2']],
      ['authority:A:Authority:1/operator:', 'Ukjent operatør', true, ['4']],
    ]);
    expect(tree.children[1].children.map((c) => c.id)).toEqual(['authority:A:Authority:2/operator:O:Operator:1']);
    expect(tree.children[2].unknown).toBe(true);
    expect(findNode(tree, 'authority:A:Authority:1/operator:O:Operator:1')?.lines).toEqual(['2']);
    expect(findNode(tree, 'nope')).toBeNull();
  });

  it('no Ukjent nodes when every line has an authority and an operator', () => {
    const tree = analysisTree([row('1', 'A:Authority:1', 'Innlandet', 'O:Operator:1', 'Vy')], OPTS);
    expect(tree.children.map((c) => c.id)).toEqual(['authority:A:Authority:1']);
    expect(tree.children[0].children.map((c) => c.id)).toEqual(['authority:A:Authority:1/operator:O:Operator:1']);
  });
});
