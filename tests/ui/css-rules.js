// Helper for the tests that pin a stylesheet rule (jsdom has no layout, so the look itself is checked in a browser): the declarations of the
// rule whose selector is exactly `selector` (the last such rule wins, as in the cascade), comments removed.
import { readFileSync } from 'node:fs';

const FILES = ['../../src/ui/styles.css', '../../src/ui/nepos2.css'];
const css = FILES.map((f) => readFileSync(new URL(f, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')).join('\n');

/** @param {string} selector @returns {string} the declarations, '' when no rule has exactly this selector */
export function ruleOf(selector) {
  const all = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].trim().replace(/\s+/g, ' ') === selector);
  return all.length ? all[all.length - 1][2] : '';
}

/** One declaration's value in a rule ('' when absent). @param {string} selector @param {string} prop */
export function declOf(selector, prop) {
  const m = new RegExp(`(?:^|;|\\s)${prop}\\s*:\\s*([^;]+)`).exec(ruleOf(selector));
  return m ? m[1].trim() : '';
}
