// A settled line draft as a Nepos route state (what parseERN gives and serializeERN writes), and the line's links from the
// dataset's ServiceLinks (status 'imported': exported as they are, shown as a warning until re-routed or kept). Pure.
import { setGrid, setCalendars } from './lines.js';
import { isSettled, hasFork, setRows } from './tree.js';
import { lookup } from './read.js';
import { ernCodeFor } from '../modes.js';
import { profileFor } from '../../routing/profiles.js';
import { encodePolyline, haversineM } from '../../routing/geometry.js';

/**
 * Stack every fork's branches left to right where the trips' stop order allows it (else right to left): what the user
 * does by hand for branches whose order does not matter. Used by the checker and the round trip; the screen leaves forks
 * to the user. Returns whether the set is settled.
 * @param {import('./tree.js').Tree} tree @param {import('./tree.js').TreeSet} set
 */
export function stackBranches(tree, set) {
  /** @param {import('./tree.js').Column} col @returns {boolean} changed */
  const pass = (col) => {
    let changed = false;
    for (let i = 0; i < col.length; i++) {
      const it = col[i];
      if (!('cols' in it)) continue;
      for (const c of it.cols) if (pass(c)) changed = true;
      if (it.cols.some(hasFork)) continue;
      for (const order of [it.cols, [...it.cols].reverse()]) {
        const before = [...col];
        col.splice(i, 1, ...order.flat());
        if (!setRows(tree, set).broken.length) { changed = true; break; }
        col.splice(0, col.length, ...before);
      }
    }
    return changed;
  };
  while (hasFork(set.layout) && pass(set.layout)) { /* again, outer forks may now be plain */ }
  return isSettled(tree, set);
}

/**
 * @typedef {{ transform?: import('./lines.js').Transform, ignoreTripNo?: boolean, orgId?: (incomingId: string) => string, orgName?: (id: string) => string,
 *   network?: import('../networks.js').Network | null, brandingId?: string, stopName?: (quay: string) => string | undefined,
 *   quayPosition?: (quay: string) => [number, number] | undefined, setName?: (set: import('./tree.js').TreeSet) => string }} RouteStateContext
 *   orgId: the Nepos role ID an incoming organisation is attached to ('' when none: the incoming ID is kept and the export
 *   check will stop it); setName: the name a table set is written with (default: the draft's)
 */

/**
 * @param {import('./lines.js').LineDraft} draft @param {RouteStateContext} [ctx]
 * @returns {{ rs: any, links: Record<string, import('../link-state.js').SavedLink>, unsettled: number[], linkStats: { pairs: number, imported: number, missing: number } }}
 *   unsettled: sets left out because they still have a fork
 */
export function toRouteState(draft, ctx = {}) {
  const { transform = 'merge', ignoreTripNo = false, orgId = () => '', orgName = () => '', network = null, brandingId = '', stopName } = ctx;
  const line = draft.line;
  const mapped = (/** @type {string} */ id) => (id ? orgId(id) || id : '');
  const net = lookup(draft.ld.scope, 'networks', line.network) ?? lookup(draft.ld.scope, 'networks', lookup(draft.ld.scope, 'groups', line.network)?.network ?? '');
  const sek = [];
  if (net?.authority) sek.push({ orgId: mapped(net.authority), isAuthority: true, isOperator: false, name: orgName(mapped(net.authority)) || lookup(draft.ld.scope, 'orgs', net.authority)?.name || '' });
  if (line.operator) sek.push({ orgId: mapped(line.operator), isAuthority: false, isOperator: true, name: orgName(mapped(line.operator)) || lookup(draft.ld.scope, 'orgs', line.operator)?.name || '' });
  const rs = {
    routeName: line.name, publicCode: line.publicCode, privateCode: line.privateCode, mode: line.mode, submode: line.submode, brandingId,
    exported: true, isPublic: !line.restricted, transportMode: ernCodeFor(line.mode, line.submode, 6), kom: draft.kom, komOther: [], sek, network,
    tableSets: /** @type {any[]} */ ([]), periods: /** @type {any[]} */ ([]), activeSet: /** @type {number | null} */ (null), activePer: /** @type {number | null} */ (null),
    nextId: 1, grids: /** @type {Record<string, any>} */ ({}),
  };
  /** @type {number[]} */
  const unsettled = [];
  /** @type {Set<string>} */
  const placed = new Set();
  for (const set of draft.tree.sets) {
    if (!isSettled(draft.tree, set)) { unsettled.push(set.id); continue; }
    const { grid, columns } = setGrid(draft, set, transform, { stopName, ignoreTripNo });
    const ts = { id: rs.nextId++, name: ctx.setName?.(set) ?? set.name, uid: null, direction: set.direction, numbering: null, submode: set.submode, operator: mapped(set.operator) };
    const per = { id: rs.nextId++, setId: ts.id, calendarIds: setCalendars(draft, set).map((c) => c.id) };
    rs.tableSets.push(ts);
    rs.periods.push(per);
    rs.grids[`${per.id}:${ts.id}`] = grid;
    for (const c of columns) for (const i of c.instances) placed.add(/** @type {any} */ (draft.instances.get(i)).trip.id);
  }
  rs.activeSet = rs.tableSets[0]?.id ?? null;
  rs.activePer = rs.periods[0]?.id ?? null;
  const { links, stats } = importedLinks(draft, ctx, placed);
  return { rs, links, unsettled, linkStats: stats };
}

/**
 * The line's links for each pair of served stops next to each other (a stop the trip only passes is not one: the leg goes from the
 * served stop before it to the served stop after it, as linkPairs reads the line later), from the trip's pattern's ServiceLinks (or a
 * ServiceLink between the same stop points), keyed fromQuay|toQuay|profile. The first link found for a pair wins.
 * @param {import('./lines.js').LineDraft} draft @param {RouteStateContext} ctx @param {Set<string>} trips the trips imported
 */
export function importedLinks(draft, ctx, trips) {
  const profile = profileFor(draft.line.mode, draft.line.submode);
  /** @type {Record<string, import('../link-state.js').SavedLink>} */
  const links = {};
  const stats = { pairs: 0, imported: 0, missing: 0 };
  if (!profile) return { links, stats };
  /** @type {Map<string, import('./read.js').ServiceLink> | null} */
  let bySsp = null;
  const findBySsp = (/** @type {string} */ a, /** @type {string} */ b) => {
    if (!bySsp) {
      bySsp = new Map();
      for (let s = /** @type {import('./read.js').Scope | null} */ (draft.ld.scope); s; s = s.parent) for (const l of s.links.values()) if (!bySsp.has(`${l.from}|${l.to}`)) bySsp.set(`${l.from}|${l.to}`, l);
    }
    return bySsp.get(`${a}|${b}`);
  };
  /** @type {Set<string>} */
  const seen = new Set();
  for (const t of draft.trips) {
    if (!trips.has(t.id)) continue;
    const jp = draft.ld.patterns.get(t.pattern);
    // the served calls; `i` stays the call's place in the pattern, which is where the pattern's links are
    const served = t.calls.map((c, i) => ({ c, i })).filter(({ c }) => c.alight || c.board);
    for (let n = 0; n + 1 < served.length; n++) {
      const { c: a, i } = served[n], { c: b } = served[n + 1];
      if (!a.quay || !b.quay || a.quay === b.quay) continue;
      const key = `${a.quay}|${b.quay}|${profile}`;
      if (seen.has(key)) continue;
      seen.add(key);
      stats.pairs++;
      const ref = jp?.links[i];
      // the pattern's link for this place; when it does not run between these two served stops (it ends at a passed stop), the
      // file's own link between them is the one
      let l = ref ? lookup(draft.ld.scope, 'links', ref) : undefined;
      if (!l || l.from !== a.ssp || l.to !== b.ssp) l = findBySsp(a.ssp, b.ssp);
      if (!l || l.coords.length < 2 || l.from !== a.ssp || l.to !== b.ssp) { stats.missing++; continue; }
      let dist = l.distance;
      if (dist == null) { dist = 0; for (let k = 1; k < l.coords.length; k++) dist += haversineM(/** @type {any} */ (l.coords[k - 1]), /** @type {any} */ (l.coords[k])); }
      links[key] = { polyline: encodePolyline(/** @type {any} */ (l.coords), 6), precision: 6, distanceM: dist, status: 'imported',
        from: ctx.quayPosition?.(a.quay) ?? /** @type {[number, number]} */ (l.coords[0]), to: ctx.quayPosition?.(b.quay) ?? /** @type {[number, number]} */ (l.coords[l.coords.length - 1]) };
      stats.imported++;
    }
  }
  return { links, stats };
}
