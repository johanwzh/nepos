// The validation report's texts (`chk:` keys, shown on Export, in the Analysis home list and the problem navigator).
// 2026-12-22 (user, seen in English mode): a text said "in Ressurser" (Norwegian, and the Resources tab is gone: the
// resources are groups on the Lists tab, opened in the Editor), and the hub texts began with the Norwegian "Knutepunkt".
import { describe, it, expect, afterEach } from 'vitest';
import { STRINGS, t, setLang } from '../../src/i18n/strings.js';

afterEach(() => setLang('no'));

/** A detail each text can be rendered with: most take one value, some a '|'-joined list. */
const DETAIL = {
  'hub-stale': '2|Hub A', 'hub-missing-feeder': 'Hub A|L1', 'link-missing': '2|1', 'link-imported': '2',
  'vehicle-limit': 'Bus 1|height|3.50|3.20|Road 1|Stop A|Stop B|2', 'vehicle-limit-close': 'Bus 1|height|3.50|3.20|Road 1|Stop A|Stop B|2',
};
/** @type {(lang: 'no' | 'en') => [string, string][]} every report text of a language, rendered */
const rendered = (lang) => {
  setLang(lang);
  return Object.keys(STRINGS[lang]).filter((k) => k.startsWith('chk:')).map((k) => /** @type {[string, string]} */ ([k.slice(4), String(t(k, /** @type {Record<string, string>} */ (DETAIL)[k.slice(4)] ?? 'SAMPLE'))]));
};

describe('the validation report texts', () => {
  it('there are texts to check, in both languages', () => {
    expect(rendered('en').length).toBeGreaterThan(100);
    expect(rendered('no').length).toBe(rendered('en').length);
  });

  it('English texts have no Norwegian in them', () => {
    const norwegian = /[æøåÆØÅ]|\b(ressurser|knutepunkt|linjer?|kalendere?|tabellsett|merkevare\w*|organisasjon(er)?|eksport\w*|rediger|mangler|finnes|ikke|åpne|velg)\b/i;
    const bad = rendered('en').filter(([, text]) => norwegian.test(text)).map(([code, text]) => `${code}: ${text}`);
    expect(bad).toEqual([]);
  });

  it('no text sends the user to the Resources page or the Lines list: those are gone (Lists tab, groups)', () => {
    const stale = /\bresources?\b|ressurs|Lines list|fra Linjer\b/i;
    for (const lang of /** @type {const} */ (['en', 'no'])) {
      const bad = rendered(lang).filter(([, text]) => stale.test(text)).map(([code, text]) => `${lang} ${code}: ${text}`);
      expect(bad).toEqual([]);
    }
  });

  for (const lang of /** @type {const} */ (['en', 'no'])) {
    const S = STRINGS[lang];
    it(`${lang}: where a text points into the Lists tab it names the real tab and group`, () => {
      const text = (/** @type {string} */ code) => String(rendered(lang).find(([c]) => c === code)?.[1]);
      const org = `${S.tabLists} → ${S.navGOrg}`;
      expect(text('org-alias-missing')).toContain(org);
      expect(text('org-alias-missing')).toContain(S.orgAliasLabel);
      expect(text('org-not-in-project')).toContain(org);
      expect(text('org-not-in-project')).toContain(S.rsRefresh);
      expect(text('network-copies-differ')).toContain(`${S.tabLists} → ${S.navGNetwork}`);
    });
  }

  it('English hub texts say Hub, as the English UI does', () => {
    const hubs = rendered('en').filter(([code]) => code.startsWith('hub-'));
    expect(hubs.length).toBe(3);
    for (const [code, text] of hubs) expect(text, code).toMatch(/^Hub /);
  });

  it('Norwegian network text uses the UI word for Authority (Autoritet), not "myndighet"', () => {
    const text = String(rendered('no').find(([c]) => c === 'network-authority-mismatch')?.[1]);
    expect(text.toLowerCase()).not.toContain('myndighet');
    expect(text.toLowerCase()).toContain(STRINGS.no.ntAuthority.toLowerCase());
  });
});
