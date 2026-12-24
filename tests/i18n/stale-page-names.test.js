// Nepos has the tabs Tasks, Editor, Lists, Fares, Import, Export and Analysis (2.8). Resources, Calendars and Lines are no
// longer pages of their own: they are groups on the Lists tab, opened in the Editor. A text must not send the user to a
// page that is gone (user 2026-12-22, after the validation report; the report's own texts: check-texts.test.js).
import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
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

// Review 54 (E-26, G-10, G-11): a line is a line, not a route; a table set is not a period; no key that has no handler.
describe('a line is called a line (review 54, E-26 item 7)', () => {
  const KEYS = ['validateDesc', 'noRouteOpen', 'readOnlyBar', 'saveWouldDamage', 'chk:no-period', 'chk:no-authority', 'chk:no-operator',
    'chk:no-name', 'chk:route-code', 'chk:route-no-trips', 'chk:route-changed-on-disk', 'name:invalid-code'];
  for (const lang of /** @type {const} */ (['en', 'no'])) {
    it(`${lang}: none of them says route / rute for a line`, () => {
      const S = /** @type {Record<string, any>} */ (STRINGS[lang]);
      const word = lang === 'en' ? /\broute\b/i : /\brut(e|en|er|ene|ekode|ekoden|ekoder)\b/i;
      const bad = KEYS.flatMap((k) => texts(S[k]).filter((x) => word.test(x)).map((x) => `${k}: ${x}`));
      expect(bad).toEqual([]);
    });
  }
});

describe('a table set is not called a period (review 54, G-10)', () => {
  const KEYS = ['deleteTableSetConfirm', 'removeCalendar', 'calReplaceTitle', 'calReplace', 'calReplaceDone', 'chk:no-period', 'chk:no-calendar', 'issue:no-periods'];
  for (const lang of /** @type {const} */ (['en', 'no'])) {
    it(`${lang}: the texts say table set`, () => {
      const S = /** @type {Record<string, any>} */ (STRINGS[lang]);
      const bad = KEYS.flatMap((k) => texts(S[k]).filter((x) => /\bperiod(s)?\b|\bperiod(e|er|en|ene)\b/i.test(x)).map((x) => `${k}: ${x}`));
      expect(bad).toEqual([]);
    });
  }
});

describe('no text names a key that does nothing (review 54, E-26 item 1)', () => {
  for (const lang of /** @type {const} */ (['en', 'no'])) {
    it(`${lang}: F6 (the map is Alt+M) is not mentioned`, () => {
      const bad = all(lang).filter(([, x]) => /\bF6\b/.test(x)).map(([k, x]) => `${k}: ${x}`);
      expect(bad).toEqual([]);
    });
  }
});

describe('texts that point at things by name (review 54, E-26 / G-11)', () => {
  it('the fare text names the Editor tab, the key help names every routed mode, the export switch is named as it is', () => {
    for (const lang of /** @type {const} */ (['en', 'no'])) {
      const S = /** @type {Record<string, any>} */ (STRINGS[lang]);
      expect(texts(S.fareNoTables)[0], lang).toContain(S.tabEdit);
      const alt = /** @type {[string, string][]} */ (S.helpKeys).find(([k]) => k === 'Alt+L')?.[1] ?? '';
      expect(alt, lang).toContain(lang === 'en' ? 'ferry' : 'båt');
      expect(alt, lang).toContain(lang === 'en' ? 'cable' : 'taubane');
    }
    expect(texts(STRINGS.en['chk:ext-public-code'])[0]).toContain(STRINGS.en.exportOut);
    expect(texts(STRINGS.no['chk:ext-public-code'])[0]).toContain(STRINGS.no.exportOut);
    expect(STRINGS.no.ctxNote).toContain('merknad');
  });
  it('Norwegian texts use « » and the words of the headings (Kontroll, Bestilling / stopper ved behov)', () => {
    const bad = ['chk:dest-via-text', 'chk:dest-not-on-route', 'chk:network-code-duplicate', 'chk:cell-dates-also']
      .flatMap((k) => texts(STRINGS.no[k]).filter((x) => /"/.test(x)).map((x) => `${k}: ${x}`));
    expect(bad).toEqual([]);
    expect(STRINGS.no['ps:booking']).toBe('Bestilling / stopper ved behov');
    expect(STRINGS.no.impSetViaHint).toContain('Kontrollen');
    // point 15 C (user 2026-12-25): the new wording no longer mentions the export check (it said 'eksportkontrollen')
    expect(STRINGS.no.impCalHint_discard).toContain('men uten kalender: den legger du til etterpå');
    expect(STRINGS.no.anUnknownProfile).toBe('Ukjent (ingen ruting)');
  });
});

// Review 68 (G-9): the handbook for outside builders and the release checklist name the pages as they are today.
describe('the builders\' handbook and the release checklist name no page that is gone', () => {
  const FILES = ['.claude/skills/nepos-dev/conventions.md', '.claude/skills/nepos-dev/architecture.md', '.claude/skills/nepos-dev/SKILL.md', '.claude/skills/nepos-dev/pr-checklist.md', 'docs/RELEASING.md'];
  const gone = /\bEdit timetable\b|\bManage lines\b|\*\*Calendars\*\*, \*\*Resources\*\*|`lines`, `calendars`, `assets`|Update outdated\s+files|\bResources page\b|\bCalendars page\b|\bLines page\b|npm run baseline/;
  for (const file of FILES) {
    it(file, () => {
      const text = readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
      expect(text.match(new RegExp(gone.source, 'g')) ?? []).toEqual([]);
    });
  }
  it('RELEASING.md lists every store of the project in the JSON-shape item', () => {
    const text = readFileSync(new URL('../../docs/RELEASING.md', import.meta.url), 'utf8');
    for (const store of ['fares', 'groups of lines', 'networks', 'external datasets']) expect(text).toContain(store);
  });
});
