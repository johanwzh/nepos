// Unsaved fare edits (backlog 125; the shape of calendar-drafts.js): kept in app.fareDrafts, keyed p:<product id> or
// c:<category id>, until saved. Lines and the editor's fares view read currentFares(): the saved fares with the drafts in.
import { app } from './state.js';
import { runAction } from './shell.js';
import { writeFares } from '../project/fares-store.js';
import { quayInfo } from './quays.js';

/** @typedef {import('../core/fares.js').Fares} Fares */
/** @typedef {import('../core/fares.js').FareProduct} FareProduct */
/** @typedef {import('../core/fares.js').RiderCategory} RiderCategory */

export const unsavedFareCount = () => app.fareDrafts.size;

/** @returns {Fares} */
export function currentFares() {
  const { categories, products } = app.fares;
  /** @type {RiderCategory[]} */
  const cats = categories.map((c) => app.fareDrafts.get(`c:${c.id}`)?.value ?? c);
  /** @type {FareProduct[]} */
  const prods = products.map((p) => app.fareDrafts.get(`p:${p.id}`)?.value ?? p);
  for (const [key, d] of app.fareDrafts) {
    if (d.kind === 'category' && !categories.some((c) => `c:${c.id}` === key)) cats.push(d.value);
    if (d.kind === 'product' && !products.some((p) => `p:${p.id}` === key)) prods.push(d.value);
  }
  return { ...app.fares, categories: cats, products: prods };
}

/** @param {string} id */
export const currentProduct = (id) => currentFares().products.find((p) => p.id === id) ?? null;
/** @param {string} id */
export const currentCategory = (id) => currentFares().categories.find((c) => c.id === id) ?? null;
/** @param {FareProduct} p */
export const setProductDraft = (p) => { app.fareDrafts.set(`p:${p.id}`, { kind: 'product', value: p }); };
/** @param {RiderCategory} c */
export const setCategoryDraft = (c) => { app.fareDrafts.set(`c:${c.id}`, { kind: 'category', value: c }); };

/** Where a stop is: its stop place (the quay register), else its name (a square matrix compares stops by place). @param {{ stopId: string, name: string }} s */
export const stopPlaceOf = (s) => quayInfo.get(s.stopId)?.stopPlaceId ?? quayInfo.get(s.stopId)?.stopPlaceName ?? s.name;

/** Save every fare edit: unnamed products and categories are dropped. @returns {Promise<boolean>} */
export async function saveAllFares() {
  const fs = app.fs;
  if (!app.fareDrafts.size) return true;
  if (!fs || app.faresError) return false;
  const merged = currentFares();
  const next = { ...merged, categories: merged.categories.filter((c) => c.name.trim()), products: merged.products.filter((p) => p.name.trim()) };
  const ok = await runAction(() => writeFares(fs, next));
  if (!ok) return false;
  app.fares = next;
  app.fareDrafts.clear();
  return true;
}

/** Throw away every unsaved fare edit (the caller has asked). */
export function discardAllFares() {
  app.fareDrafts.clear();
}

/** Write fares at once (a delete); the drafts of what is gone go too. @param {Fares} next @param {string[]} [goneKeys] */
export async function writeFaresNow(next, goneKeys = []) {
  const fs = app.fs;
  if (!fs || app.faresError) return false;
  const ok = await runAction(() => writeFares(fs, next));
  if (!ok) return false;
  app.fares = next;
  for (const k of goneKeys) app.fareDrafts.delete(k);
  return true;
}
