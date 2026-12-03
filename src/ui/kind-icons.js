// Small stroke icons for the kinds that have no mode icon (2.8 step 3): branding = a tag, organisation = a building,
// network = three linked nodes. 16-unit viewBox, currentColor, like the mode icons.

/** @param {string} shape */
const svg = (shape) => `<svg class="kind-icon" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round">${shape}</svg>`;

export const BRANDING_ICON = svg('<path d="M2 2.5h6l6 6-5 5-6-6z"/><circle cx="5" cy="5.5" r="1"/>');
export const ORG_ICON = svg('<path d="M3 14V2.5h7V14M10 6h3v8M1.5 14h13M5.5 5h2M5.5 8h2M5.5 11h2"/>');
export const NETWORK_ICON = svg('<circle cx="8" cy="3.5" r="1.7"/><circle cx="3.5" cy="12" r="1.7"/><circle cx="12.5" cy="12" r="1.7"/><path d="M7 5l-2.6 5.4M9 5l2.6 5.4M5.3 12h5.4"/>');
