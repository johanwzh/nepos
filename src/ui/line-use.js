// What each line uses, as it is now (review 51, backlog 153): the organisations and brands it names, and the labels and vehicles on its
// columns. A line with unsaved edits (the open one, a parked one) is read from its state, which holds those edits; any other line from
// its saved text. Reading the state is cheap: a Lists page draws `allResources()` several times, and a bulk edit can park every line.
import { app } from './state.js';
import { lineState } from './line-info.js';
import { tableSetOperatorIds } from '../core/set-own.js';

/**
 * @typedef {{ code: string, ids: Set<string>, labels: Set<string>, vehicles: Set<string> }} LineUse
 *   ids: organisation and brand IDs (#SEK, #MRK, a table set's own operator)
 */

/** The labels (flag 256) and vehicles (512) of a line's saved text: the #TTC cells of the label and vehicle rows. @param {string} text */
export function useFromText(text) {
  /** @type {Set<string>} */ const labels = new Set(), vehicles = new Set();
  for (const m of text.matchAll(/^[ \t]*#TTC;[^;\r\n]*;[^;\r\n]*;[^;\r\n]*;([^;\r\n]*);(\d+)\s*$/gm)) {
    if (Number(m[2]) === 256) labels.add(m[1]); else if (Number(m[2]) === 512) vehicles.add(m[1]);
  }
  const ids = new Set([...[...text.matchAll(/^[ \t]*#(?:SEK|MRK|BRA);([^;\r\n]*)/gm)].map((m) => m[1].trim()), ...tableSetOperatorIds(text)]);
  return { ids, labels, vehicles };
}

/** The same from a line's state, the way the file would hold it. @param {any} rs */
export function useFromState(rs) {
  /** @type {Set<string>} */ const ids = new Set(), labels = new Set(), vehicles = new Set();
  if (rs.brandingId) ids.add(String(rs.brandingId).trim());
  for (const s of rs.sek ?? []) ids.add(String(s.orgId ?? '').trim());
  for (const set of rs.tableSets ?? []) {
    const op = String(set.operator ?? '').trim();
    if (op) ids.add(op);
    for (const per of (rs.periods ?? []).filter((/** @type {any} */ p) => p.setId === set.id)) {
      const grid = rs.grids?.[`${per.id}:${set.id}`];
      if (!grid) continue;
      for (const col of grid.cols ?? []) {
        if (grid.labelRow && col.label) labels.add(col.label);
        if (grid.vehicleRow && col.vehicle) vehicles.add(col.vehicle);
      }
    }
  }
  return { ids, labels, vehicles };
}

/**
 * What every line uses now. @returns {LineUse[]}
 */
export function liveLineUse() {
  return app.routes.map((r) => {
    const live = r.status !== 'damaged' && ((r.code === app.activeRoute && app.dirty) || app.drafts.has(r.code));
    const rs = live ? lineState(r.code) : null;
    return { code: r.code, ...(rs ? useFromState(rs) : useFromText(r.text)) };
  });
}
