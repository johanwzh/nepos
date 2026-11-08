// Organisations and networks of an import batch (import design §11). Each incoming operator and authority is matched to a
// Nepos organisation that carries its ID as an incoming ID (or is that organisation: its own ID or its alias). Attaching
// one stores the incoming ID on the organisation's role, so the next import matches by itself. Networks match by name.
// Pure.
import { lookup } from './read.js';

/** @typedef {import('../orgs.js').Company} Company */
/** @typedef {{ id: string, role: 'operator' | 'authority', name: string, legalName: string, companyNumber: string, lines: string[], known: boolean }} IncomingOrg
 *  known: the dataset describes it (else only referred to) */

/** @type {('authority' | 'operator')[]} */
const ROLES = ['authority', 'operator'];

/**
 * The Nepos organisation role an incoming ID belongs to.
 * @param {Company[]} companies @param {string} incomingId
 * @returns {{ company: Company, role: 'authority' | 'operator', entry: import('../orgs.js').OrgRoleEntry } | null}
 */
export function matchOrg(companies, incomingId) {
  for (const by of /** @type {const} */ (['incoming', 'id', 'alias'])) {
    for (const company of companies) for (const role of ROLES) {
      const entry = company[role];
      if (!entry) continue;
      const hit = by === 'incoming' ? entry.incoming?.includes(incomingId) : by === 'id' ? entry.id === incomingId : !!entry.alias?.trim() && entry.alias.trim() === incomingId;
      if (hit) return { company, role, entry };
    }
  }
  return null;
}

/** @param {Company[]} companies @param {(entry: import('../orgs.js').OrgRoleEntry) => import('../orgs.js').OrgRoleEntry} fn */
const mapEntries = (companies, fn) => companies.map((c) => {
  /** @type {Company} */
  const next = { ...c };
  for (const role of ROLES) { const e = c[role]; if (e) next[role] = fn(e); }
  return next;
});

/**
 * The organisations with an incoming ID on the role `roleId`, taken off any other role that had it.
 * @param {Company[]} companies @param {string} roleId a Nepos role ID (NOG:Operator:…) @param {string} incomingId
 */
export function attachIncoming(companies, roleId, incomingId) {
  return mapEntries(companies, (e) => {
    const list = (e.incoming ?? []).filter((x) => x !== incomingId);
    if (e.id === roleId) list.push(incomingId);
    return e.id === roleId || e.incoming?.includes(incomingId) ? { ...e, incoming: list } : e;
  });
}

/** The organisations without that incoming ID on that role. @param {Company[]} companies @param {string} roleId @param {string} incomingId */
export function detachIncoming(companies, roleId, incomingId) {
  return mapEntries(companies, (e) => (e.id === roleId && e.incoming?.includes(incomingId) ? { ...e, incoming: e.incoming.filter((x) => x !== incomingId) } : e));
}

/** The network a line belongs to: its RepresentedByGroupRef, a Network or a GroupOfLines in one. @param {import('./read.js').LineData} ld */
export function lineNetwork(ld) {
  const ref = ld.line.network;
  return lookup(ld.scope, 'networks', ref) ?? lookup(ld.scope, 'networks', lookup(ld.scope, 'groups', ref)?.network ?? '') ?? null;
}

/**
 * Every operator and authority the batch's lines use (the line's operator, its trips' own operators, its network's
 * authority), each once, authorities first, then by ID.
 * @param {import('./read.js').LineData[]} lines
 * @returns {IncomingOrg[]}
 */
export function incomingOrgs(lines) {
  /** @type {Map<string, IncomingOrg>} */
  const out = new Map();
  const use = (/** @type {import('./read.js').LineData} */ ld, /** @type {string} */ id, /** @type {'operator' | 'authority'} */ role) => {
    if (!id) return;
    let o = out.get(id);
    if (!o) {
      const known = lookup(ld.scope, 'orgs', id);
      o = { id, role: known?.role ?? role, name: known?.name ?? '', legalName: known?.legalName ?? '', companyNumber: known?.companyNumber ?? '', lines: [], known: !!known };
      out.set(id, o);
    }
    if (!o.lines.includes(ld.line.id)) o.lines.push(ld.line.id);
  };
  for (const ld of lines) {
    use(ld, lineNetwork(ld)?.authority ?? '', 'authority');
    use(ld, ld.line.operator, 'operator');
    for (const t of ld.trips) use(ld, t.operator, 'operator');
  }
  return [...out.values()].sort((a, b) => (a.role === b.role ? a.id.localeCompare(b.id) : a.role === 'authority' ? -1 : 1));
}

/** @param {string} s */
const norm = (s) => s.trim().toLocaleLowerCase('nb').replace(/\s+/g, ' ');

/**
 * A Nepos network with the incoming network's name, or null (then the import creates one).
 * @param {{ name: string }} incoming @param {import('../networks.js').Network[]} networks
 */
export function matchNetwork(incoming, networks) {
  return networks.find((n) => norm(n.name) === norm(incoming.name)) ?? null;
}
