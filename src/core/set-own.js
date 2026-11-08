// A table set's own submode and operator. A set may differ from its line in the submode (a school-bus set on a local-bus
// line) and in the operator, never in the mode. Stored on #TRA fields 8 (submode, a NeTEx submode of the line's mode)
// and 9 (operator, a full organisation ID); empty = the line's. Pure.
import { TRANSMODEL_MODES, offeredModes } from './modes.js';
import { profileFor } from '../routing/profiles.js';

/** @typedef {{ submode: string, operator: string }} SetOwn */

/** The values from #TRA fields 8–9 (both optional). @param {(string | undefined)[]} f @returns {SetOwn} */
export function readSetOwn(f) {
  return { submode: (f[0] ?? '').trim(), operator: (f[1] ?? '').trim() };
}

/** The #TRA fields 8–9 as written (both empty: none; trailing empty fields are left off by the caller). @param {{ submode?: string, operator?: string }} set @returns {string[]} */
export function setOwnFields(set) {
  const sub = (set.submode ?? '').trim(), op = (set.operator ?? '').trim();
  return sub || op ? [sub, op] : [];
}

/** The table sets' own operator IDs in a line file's text (#TRA field 9), for counting which organisations a project uses. @param {string} text @returns {string[]} */
export function tableSetOperatorIds(text) {
  return [...text.matchAll(/^[ \t]*#TRA;(?:[^;\r\n]*;){9}([^;\r\n]*)/gm)].map((m) => m[1].trim()).filter(Boolean);
}

/**
 * The submodes a table set of a line may carry instead of the line's: those of the line's mode that route the same way
 * (a water taxi is a ferry, the other taxis go by road). The Nordic profile's submodes, plus the set's own when it is
 * outside it. @param {string} mode the line's mode @param {string} submode the line's submode @param {string} [own] the set's current submode
 * @returns {string[]}
 */
export function setSubmodeChoices(mode, submode, own = '') {
  const profile = profileFor(mode, submode);
  const offered = offeredModes(mode, own).find((m) => m.mode === mode)?.submodes ?? [];
  return offered.filter((s) => profileFor(mode, s) === profile);
}

/**
 * What is wrong with a table set's own submode: it must be a submode of the line's mode and route the same way as the
 * line's. null: nothing, or none set. @param {string} mode the line's mode @param {string} submode the line's submode @param {string} own the set's submode
 * @returns {'not-of-mode' | 'other-profile' | null}
 */
export function setSubmodeProblem(mode, submode, own) {
  if (!own) return null;
  if (!TRANSMODEL_MODES.find((m) => m.mode === mode)?.submodes.includes(own)) return 'not-of-mode';
  return profileFor(mode, own) === profileFor(mode, submode) ? null : 'other-profile';
}
