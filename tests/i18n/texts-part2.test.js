// Point 15, part 2, items 1, 2, 3 and 6 (user 2026-12-25: "the rest is fine"): the tab is called Editor; the hovercraft text no longer reads backwards;
// the table set's submode text is shorter; English texts use " " where Norwegian uses « ».
import { describe, it, expect } from 'vitest';
import { STRINGS, t, setLang } from '../../src/i18n/strings.js';

describe('Import texts name the tab by its name, Editor', () => {
  it('no Norwegian text says "i Redigering"', () => {
    const bad = Object.entries(STRINGS.no).filter(([, v]) => typeof v === 'string' && /\bi Redigering\b/.test(v)).map(([k]) => k);
    expect(bad).toEqual([]);
    setLang('no');
    expect(t('impNotImported')).toBe('Korrespondanser, bestillingsregler og kjøretøy importeres ikke. Legg dem til i Editor etterpå.');
    expect(t('impIss_mode-refused', 'hovercraft')).toBe('Entur godtar ikke transportmiddelet «hovercraft»: velg et annet i Editor etter importen (eksporten stopper til da)');
    expect(t('impIss_no-mode')).toBe('Linjen har ikke noe transportmiddel: velg et i Editor etter importen (eksporten venter på det)');
  });
});

describe('the transport mode Nepos does not know', () => {
  it('Norwegian: says what is wrong, then what follows from it', () => {
    setLang('no');
    expect(t('impIss_bad-mode', 'hovercraft')).toBe('Nepos kjenner ikke transportmiddelet «hovercraft», så linjen kan ikke importeres.');
  });
  it('English: the same order', () => {
    setLang('en');
    expect(t('impIss_bad-mode', 'hovercraft')).toBe('Nepos does not know the transport mode "hovercraft", so the line cannot be imported.');
    setLang('no');
  });
});

describe('the table set\'s own submode that Entur does not list', () => {
  it('Norwegian', () => {
    setLang('no');
    expect(t('chk:set-submode-refused', 'skolebuss')).toBe('Tabellsettets undertype «skolebuss» står ikke på Enturs liste. Entur tar imot filen, men gir en advarsel. Velg en annen under «Rediger…» på tabellsettet.');
  });
  it('English', () => {
    setLang('en');
    expect(t('chk:set-submode-refused', 'skolebuss')).toBe('The table set\'s submode "skolebuss" is not on Entur\'s list. Entur takes the file but gives a warning. Choose another in the table set\'s Edit dialog.');
    setLang('no');
  });
});

describe('English texts use " " (Norwegian uses « »)', () => {
  it('no English text has « or »', () => {
    const bad = Object.entries(STRINGS.en).filter(([, v]) => {
      if (typeof v === 'string') return /[«»]/.test(v);
      if (typeof v === 'function') { try { return /[«»]/.test(String(v('a', 'b', 'c'))); } catch { return false; } }
      return false;
    }).map(([k]) => k);
    expect(bad).toEqual([]);
  });
  it('the ones that had them', () => {
    setLang('en');
    expect(t('chk:mode-refused', 'hovercraft')).toBe('Entur does not accept the transport mode "hovercraft": choose another with the mode button.');
    expect(t('chk:submode-refused', 'x')).toBe('Entur does not accept the submode "x": choose another with the mode button.');
    expect(t('impProblemLineTwice', 'L1')).toBe('Two of the lines you ticked have the same line ID ("L1"). Import one of them at a time.');
    expect(t('impIss_set-submode', 'Trip', 'x')).toContain('has the submode "x"');
    setLang('no');
  });
});
