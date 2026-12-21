// Small stroke icons for the kinds that have no mode icon (2.8 step 3): branding = a circled R (2.8.1), organisation = a building,
// network = three linked nodes. 16-unit viewBox, currentColor, like the mode icons.

/** @param {string} shape */
const svg = (shape) => `<svg class="kind-icon" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round">${shape}</svg>`;

export const BRANDING_ICON = svg('<circle cx="8" cy="8" r="6.3"/><path d="M6.2 11.2V4.9h2.1a1.7 1.7 0 0 1 0 3.4H6.2M8.4 8.3l1.6 2.9"/>');
/** A calendar (the navigator's and the calendar chip's glyph). */
export const CAL_GLYPH = '<svg class="nav-cal" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><rect x="1" y="2" width="10" height="9" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M1 5h10M3.5 1v2M8.5 1v2" stroke="currentColor" stroke-width="1.2" fill="none"/></svg>';
export const ORG_ICON = svg('<path d="M3 14V2.5h7V14M10 6h3v8M1.5 14h13M5.5 5h2M5.5 8h2M5.5 11h2"/>');
/** Routed automatically (the badge on a pattern's thumbnail, backlog 165): two circling arrows. */
export const AUTO_ICON = svg('<path d="M13 6.5A5.2 5.2 0 0 0 3.6 5M3 9.5A5.2 5.2 0 0 0 12.4 11"/><path d="M3.3 2.4v2.8h2.8M12.7 13.6v-2.8H9.9"/>');
export const NETWORK_ICON = svg('<circle cx="8" cy="3.5" r="1.7"/><circle cx="3.5" cy="12" r="1.7"/><circle cx="12.5" cy="12" r="1.7"/><path d="M7 5l-2.6 5.4M9 5l2.6 5.4M5.3 12h5.4"/>');
