// Features held back from the production release while they wait on something outside Nepos; a dev build has them all.

/** Knutepunkt (interchanges, 2.6): until Antu handles them (VisitNumber, other codespaces; user 2026-11-01). */
export const HUBS = Boolean(import.meta.env.DEV);

/**
 * GroupOfLines in the export (backlog 132): Entur's Antu has no rule that accepts a LineRef from a group in the shared file
 * to a line file (NETEX_ID_5 "unresolved reference"; Sweden's Antu has an ignorer, Norway's has not). Until Entur accepts it,
 * groups stay in the project and are not written in production. A dev build has them (user 2026-11-06).
 */
export const GROUPS_EXPORT = Boolean(import.meta.env.DEV);

/** The NeTEx import (the Import tab): shown in every build from 2.7 (user 2026-11-12, backlog 98). */
export const IMPORT = true;

/** GroupOfLines in the UI (backlog 132): hidden for everyone, dev builds too, while the design is reassessed (user 2026-11-06). Tests switch it on. */
export const GROUPS_UI = false;

/** Fare products and price matrices (backlog 125): the Fares tab, the editor's fares view and the Kr column. */
export const FARES = true;

/**
 * External NeTEx datasets in the export (backlog 163): the Export page's "External datasets" section and the merge. Dev builds
 * only until the Antu test of a delivery with a second source has been done; on for everyone is decided at the release.
 */
export const EXTERNAL = Boolean(import.meta.env.DEV);
