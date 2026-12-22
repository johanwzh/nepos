// Nepos has the tabs Tasks, Editor, Lists, Fares, Import, Export and Analysis (2.8). Resources, Calendars and Lines are no
// longer pages of their own: they are groups on the Lists tab, opened in the Editor. A text must not send the user to a
// page that is gone (user 2026-12-22, after the validation report; the report's own texts: check-texts.test.js).
import { describe, it, expect, afterEach } from 'vitest';
import { STRINGS, setLang } from '../../src/i18n/strings.js';

afterEach(() => setLang('no'));

/** Every text of a value: a string, a function's result for some sample arguments, the texts inside lists and objects. @param {any} v @returns {string[]} */
function texts(v) {
  if (typeof v === 'string') return [v];
  if (typeof v === 'function') {
    for (const args of [['SAMPLE'], [2, 'SAMPLE'], ['2|SAMPLE'], [2]]) {
      try { const r = v(...args); if (typeof r === 'string') return [r]; } catch { /* try the next sample */ }
    }
    return [];
  }
  if (v && typeof v === 'object') return Object.values(v).flatMap(texts);
  return [];
}
/** @param {'en' | 'no'} lang @returns {[string, string][]} */
const all = (lang) => Object.entries(STRINGS[lang]).flatMap(([key, v]) => texts(v).map((s) => /** @type {[string, string]} */ ([key, s])));

describe('no text names a page that is gone', () => {
  const gone = /\bResources\b|\bRessurser\b|Ressurser-siden|Calendars page|Kalendere-siden|Lines page|Linjer-siden|Lines list/;
  for (const lang of /** @type {const} */ (['en', 'no'])) {
    it(`${lang}: no Resources, Calendars or Lines page`, () => {
      const bad = all(lang).filter(([, s]) => gone.test(s)).map(([k, s]) => `${k}: ${s}`);
      expect(bad).toEqual([]);
    });
  }
});

describe('where a text points into the Lists tab it names the real tab and group', () => {
  /** key → the group it must name */
  const WHERE = {
    noCalendarsYet: 'navGCalendar', impSetNoSaved: 'navGCalendar', labelsNoneYet: 'navGLabel', vehiclesNoneYet: 'navGVehicle',
    impOrgIntro: 'navGOrg', 'impIss_branding-unmatched': 'navGBranding',
  };
  for (const lang of /** @type {const} */ (['en', 'no'])) {
    for (const [key, group] of Object.entries(WHERE)) {
      it(`${lang}: ${key}`, () => {
        const S = /** @type {Record<string, any>} */ (STRINGS[lang]);
        expect(texts(S[key])[0]).toContain(`${S.tabLists} → ${S[group]}`);
      });
    }
    it(`${lang}: the Import organisation step's button and badge say Organisations`, () => {
      const S = /** @type {Record<string, any>} */ (STRINGS[lang]);
      expect(S.impOrgResources).toContain(S.navGOrg);
      expect(S.impOrgKnown).toContain(S.navGOrg);
    });
  }
});
