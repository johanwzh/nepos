// Features held back from the production release while they wait on something outside Nepos; a dev build has them all.

/** Knutepunkt (interchanges, 2.6): until Antu handles them (VisitNumber, other codespaces; user 2026-11-01). */
export const HUBS = Boolean(import.meta.env.DEV);

/**
 * GroupOfLines in the export (backlog 132): Entur's Antu has no rule that accepts a LineRef from a group in the shared file
 * to a line file (NETEX_ID_5 "unresolved reference"; Sweden's Antu has an ignorer, Norway's has not). Until Entur accepts it,
 * groups stay in the project and are not written in production. A dev build has them (user 2026-11-06).
 */
export const GROUPS_EXPORT = Boolean(import.meta.env.DEV);

/** The NeTEx import (the Import tab): held back until its whole flow is built, the Line transformer included. */
export const IMPORT = Boolean(import.meta.env.DEV);

/** GroupOfLines in the UI (backlog 132): hidden for everyone, dev builds too, while the design is reassessed (user 2026-11-06). Tests switch it on. */
export const GROUPS_UI = false;

/** Fare products and price matrices (backlog 125): the Fares tab, the editor's fares view and the Kr column. */
export const FARES = true;
