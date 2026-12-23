import { describe, it, expect, afterEach } from 'vitest';
import { STRINGS, t, setLang, getLang } from '../../src/i18n/strings.js';

afterEach(() => setLang('no'));

describe('strings', () => {
  it('has the same keys, with the same kind of value, in both languages', () => {
    const no = Object.keys(STRINGS.no).sort();
    const en = Object.keys(STRINGS.en).sort();
    expect(no).toEqual(en);
    for (const key of no) expect(typeof STRINGS.no[key], key).toBe(typeof STRINGS.en[key]);
  });

  it('defaults to Norwegian and switches to English', () => {
    expect(getLang()).toBe('no');
    expect(t('tabEdit')).toBe('Editor');
    setLang('en');
    expect(t('tabEdit')).toBe('Editor');
  });

  it('calls function values with arguments', () => {
    setLang('en');
    expect(t('integritySummary', 3, 1, 2)).toBe('3 OK, 1 can be updated, 2 need attention');
  });

  it('falls back to the key for unknown texts', () => {
    expect(t('no-such-key')).toBe('no-such-key');
  });

  it('treats any language other than en as Norwegian', () => {
    setLang('de');
    expect(getLang()).toBe('no');
  });

  it('lists the routing tool\'s keys in Hurtigtaster (2.6)', () => {
    for (const [lang, del] of /** @type {const} */ ([['no', 'Delete (Ruting)'], ['en', 'Delete (Routing)']])) {
      const keys = STRINGS[lang].helpKeys.map((/** @type {string[]} */ k) => k[0]);
      expect(keys, lang).toContain('Alt+L');
      expect(keys, lang).toContain(del);
    }
  });
});

// Review 54 (E-26 item 9, G-11 item 11): a count of one is never written with a plural.
describe('counting texts with one of something (review 54)', () => {
  /** @type {[string, any[]][]} */
  const CASES = [
    ['orgUsedBy', [1]], ['brandDeleteConfirm', ['X', 1]], ['fareDeleteConfirm', ['X', 1]], ['calReplaceDone', [1]],
    ['calDeleteAsk', ['X', 1, 'A']], ['calDeleteMany', [2, 1, 'A']], ['calDeleteMany', [1, 0, '']], ['mrTrips', [1]],
    ['checkSummary', [1, 1]], ['saveAllBeforeLeave', [1]], ['saveAllBeforeExport', [1]], ['discardAllConfirm', [1]],
  ];
  const plural = {
    en: /\b1 (lines|trips|calendars|errors|warnings|periods|table sets|changes|unsaved changes)\b|\bThese 1\b|\bthe 1 \w+ (changes|lines)\b/,
    no: /\b1 (linjer|turer|kalendere|advarsler|perioder|endringer|ulagrede endringer|tabellsettene)\b|\bDisse 1\b|\bde 1 \w+ (endringene|linjene)\b/,
  };
  for (const lang of /** @type {const} */ (['en', 'no'])) {
    for (const [key, args] of CASES) {
      it(`${lang}: ${key}(${args.join(', ')})`, () => {
        const fn = /** @type {Record<string, any>} */ (STRINGS[lang])[key];
        expect(String(fn(...args))).not.toMatch(plural[lang]);
      });
    }
  }
  it('the line list says "1 error, 1 warning" the same way as the check does (lineProblems is gone)', () => {
    expect('lineProblems' in STRINGS.en).toBe(false);
    expect('lineProblems' in STRINGS.no).toBe(false);
  });
});
