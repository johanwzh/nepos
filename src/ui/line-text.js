// A line's ERN text as Nepos writes it (the same for saving, exporting and comparing with the last export).
import { app } from './state.js';
import { serializeERN } from '../core/ern/serialize.js';
import { orgNameList } from '../core/orgs.js';
import { lineState } from './line-info.js';

/** @param {string} code @param {any} rs */
export const lineErn = (code, rs) => serializeERN(rs, code, { delivery: { name: app.meta?.name ?? '', codespace: app.meta?.codespace ?? '' }, orgs: orgNameList(app.orgs) });

/**
 * Every line's ERN text as it is now: the saved text, except the open line and the lines with unsaved edits, whose edits are in it.
 * ("Used by" counts what the lines say now, not what the files said when they were opened.)
 * @returns {{ code: string, text: string }[]}
 */
export function liveRouteTexts() {
  return app.routes.map((r) => {
    if (r.status === 'damaged' || (r.code !== app.activeRoute && !app.drafts.has(r.code))) return { code: r.code, text: r.text };
    const rs = lineState(r.code);
    return { code: r.code, text: rs ? lineErn(r.code, rs) : r.text };
  });
}
