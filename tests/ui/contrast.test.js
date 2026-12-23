// Small grey and coloured text must be readable in both themes (review 55, E-24): WCAG contrast of the text variables on
// the panel and the raised background is at least 4.5, the status colours are defined for both themes, and no style
// writes one of the old hard-coded text colours (they had no dark variant).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (/** @type {string} */ f) => readFileSync(new URL(`../../src/ui/${f}`, import.meta.url), 'utf8');
const styles = read('styles.css'), nepos2 = read('nepos2.css');

/** The variables of the first block that starts with `selector {`. @param {string} selector @returns {Record<string, string>} */
function vars(selector) {
  const at = styles.indexOf(`${selector} {`);
  if (at < 0) throw new Error(`no ${selector} block`);
  const body = styles.slice(at, styles.indexOf('\n}', at));
  /** @type {Record<string, string>} */ const out = {};
  for (const m of body.matchAll(/(--[\w-]+):\s*([^;]+);/g)) out[m[1]] = m[2].trim();
  return out;
}
const light = vars(':root');
const dark = { ...light, ...vars('[data-theme="dark"]') };

/** @param {string} hex */
function luminance(hex) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
/** @param {string} a @param {string} b */
function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const TEXT = ['--text-m', '--text-f', '--danger', '--warn', '--ok', '--muted'];
describe('small text is readable in both themes (review 55)', () => {
  for (const [theme, v] of /** @type {const} */ ([['light', light], ['dark', dark]])) {
    for (const name of TEXT) {
      it(`${theme}: ${name} is at least 4.5 : 1 on the panel and on the raised background`, () => {
        expect(v[name], `${name} is defined`).toMatch(/^#[0-9a-f]{6}$/i);
        for (const bg of ['--bg-panel', '--bg-raised']) {
          expect(contrast(v[name], v[bg]), `${name} on ${bg}`).toBeGreaterThanOrEqual(4.5);
        }
      });
    }
  }
  it('the status colours are defined for the dark theme too, not left to the light fallbacks', () => {
    const own = vars('[data-theme="dark"]');
    for (const name of ['--danger', '--warn', '--ok', '--muted', '--text-f']) expect(own[name], name).toBeDefined();
  });
  it('no style writes the old hard-coded text colours (#b26a00, #c62828, #2e7d32): they use the variables', () => {
    const bad = [['styles.css', styles], ['nepos2.css', nepos2]].flatMap(([file, css]) =>
      css.split('\n').map((line, i) => [`${file}:${i + 1}`, line]).filter(([, line]) => /(^|[;{\s])color:\s*#(b26a00|c62828|2e7d32)\b/i.test(line)).map(([at, line]) => `${at} ${line.trim()}`));
    expect(bad).toEqual([]);
  });
});
