// What Import writes (import design §4.6), worked out before anything is written: one ERN line file per line under a new
// UUID, its links file, the batch's new calendars that a line uses, and the organisations with the incoming IDs the user
// attached. A line's network is a project network with the incoming name and the same authority, else a new one (one per
// incoming network, shared by the batch's lines). Pure: the screen writes the result in one action.
import { toRouteState } from './route-state.js';
import { setCalendars } from './lines.js';
import { isSettled } from './tree.js';
import { matchOrg, attachIncoming, lineNetwork, matchNetwork } from './orgs.js';
import { lookup } from './read.js';
import { addToCopy, orgNameList } from '../orgs.js';
import { serializeERN } from '../ern/serialize.js';
import { fileText } from '../ern/win1252.js';

/** @typedef {import('../orgs.js').Company} Company */
/** @typedef {import('../calendars.js').Calendar} Calendar */
/** @typedef {import('../networks.js').Network} Network */
/**
 * An incoming organisation the user tied to a Nepos one in the batch's Organisations step.
 * @typedef {{ incomingId: string, role: 'authority' | 'operator', company: Company }} Attachment
 */
/**
 * @typedef {{ drafts: import('./lines.js').LineDraft[], transform?: import('./lines.js').Transform | ((draft: import('./lines.js').LineDraft) => import('./lines.js').Transform), newCalendars: Calendar[],
 *   calendars: Calendar[], ignoreTripNo?: boolean | ((draft: import('./lines.js').LineDraft) => boolean), companies: Company[], attach: Attachment[], networks: Network[], brandings: { id: string, name: string }[],
 *   delivery: { name: string, codespace: string }, uuid: () => string, stopName?: (quay: string) => string | undefined,
 *   quayPosition?: (quay: string) => [number, number] | undefined }} PlanInput
 *   transform: one for every line, or each line's own; newCalendars: the batch's own calendars (written when a line uses one);
 *   calendars: the project's; companies: the project's copy of the organisations; networks: the project's
 * @typedef {{ id: string, code: string, text: string, links: import('../../project/links-store.js').LineLinks | null, unsettled: number[] }} PlannedLine
 *   id: the incoming line; code: the new line's UUID
 */

/**
 * The Nepos organisation role of an incoming organisation: the batch's attachment first, then one the project knows by an
 * incoming ID, its own ID or its alias.
 * @param {Company[]} companies @param {Attachment[]} attach @param {string} incomingId
 * @returns {{ roleId: string, name: string, role: 'authority' | 'operator', attached: boolean } | null}
 */
export function resolveOrg(companies, attach, incomingId) {
  const a = attach.find((x) => x.incomingId === incomingId);
  const entry = a?.company[a.role];
  if (a && entry) return { roleId: entry.id, name: a.company.name, role: a.role, attached: true };
  const m = matchOrg(companies, incomingId);
  return m ? { roleId: m.entry.id, name: m.company.name, role: m.role, attached: false } : null;
}

/** The project's organisations with the batch's attachments: each company added with its role and the incoming ID. @param {Company[]} companies @param {Attachment[]} attach */
export function companiesWith(companies, attach) {
  let copy = companies;
  for (const a of attach) {
    const entry = a.company[a.role];
    if (!entry) continue;
    copy = addToCopy(copy, a.company, a.role);
    copy = attachIncoming(copy, entry.id, a.incomingId);
  }
  return copy;
}

/**
 * A table set's name with its own operator's Nepos name: a draft made while the operator was not yet found names the set
 * with the incoming ID (the last part of the name).
 * @param {import('./tree.js').TreeSet} set @param {(incomingId: string) => { name: string } | null} orgOf
 */
export function setName(set, orgOf) {
  const name = set.operator ? orgOf(set.operator)?.name : '';
  return name && set.name.endsWith(` · ${set.operator}`) ? `${set.name.slice(0, -set.operator.length)}${name}` : set.name;
}

/** A network's short code from its incoming ID: the last part, unless that is a UUID. @param {string} id */
const codeFromId = (id) => {
  const last = id.split(':').pop() ?? '';
  return /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(last) ? '' : last;
};

/**
 * @param {PlanInput} input
 * @returns {{ lines: PlannedLine[], calendars: Calendar[] | null, companies: Company[] | null, networks: Network[] }}
 *   calendars and companies: the whole list to write, or null when nothing changes; networks: the new ones
 */
export function planImport(input) {
  const { drafts, transform = 'merge', ignoreTripNo = false, newCalendars, calendars, attach, networks, brandings, delivery, uuid, stopName, quayPosition } = input;
  const companies = companiesWith(input.companies, attach);
  const orgOf = (/** @type {string} */ id) => resolveOrg(input.companies, attach, id);
  const nameOf = (/** @type {string} */ roleId) => orgNameList(companies).find((o) => o.id === roleId)?.name ?? '';
  /** @type {Map<string, Network>} incoming network → the new one */
  const created = new Map();
  /** @type {Set<string>} */
  const usedCalendars = new Set();
  /** @type {PlannedLine[]} */
  const lines = [];
  for (const draft of drafts) {
    const incoming = lineNetwork(draft.ld);
    /** @type {Network | null} */
    let network = null;
    if (incoming) {
      const authorityId = orgOf(incoming.authority)?.roleId ?? '';
      network = matchNetwork(incoming, networks.filter((n) => n.authorityId === authorityId)) ?? created.get(incoming.id) ?? null;
      if (!network) {
        network = { id: uuid(), name: incoming.name, code: codeFromId(incoming.id), authorityId, colour: '' };
        created.set(incoming.id, network);
      }
    }
    const incomingBrand = draft.line.branding ? lookup(draft.ld.scope, 'brandings', draft.line.branding) : null;
    const brand = draft.line.branding ? brandings.find((b) => b.id === draft.line.branding || (!!incomingBrand?.name && b.name.trim() === incomingBrand.name.trim())) : null;
    const { rs, links, unsettled } = toRouteState(draft, { transform: typeof transform === 'function' ? transform(draft) : transform,
      ignoreTripNo: typeof ignoreTripNo === 'function' ? ignoreTripNo(draft) : ignoreTripNo, orgId: (id) => orgOf(id)?.roleId ?? '', orgName: nameOf, network, brandingId: brand?.id ?? '',
      stopName, quayPosition, setName: (set) => setName(set, orgOf) });
    for (const set of draft.tree.sets) if (isSettled(draft.tree, set)) for (const c of setCalendars(draft, set)) usedCalendars.add(c.id);
    const code = uuid();
    lines.push({ id: draft.line.id, code, text: fileText(serializeERN(rs, code, { delivery, orgs: orgNameList(companies) })), // a letter in two parts is the one letter
      links: Object.keys(links).length ? { version: 1, line: code, links, snaps: {} } : null, unsettled });
  }
  const added = newCalendars.filter((c) => usedCalendars.has(c.id) && !calendars.some((x) => x.id === c.id));
  return {
    lines,
    calendars: added.length ? [...calendars, ...added] : null,
    companies: JSON.stringify(companies) === JSON.stringify(input.companies) ? null : companies,
    networks: [...created.values()],
  };
}
